import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import type { TransportPlace } from '@/domain/shipment/types';

import type { ApiCommandResult, ApiResult, ShipmentWorkflowApi } from './api';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((complete) => {
        resolve = complete;
    });

    return { promise, resolve };
};

const setup = async () => {
    const adapter = new PseudoBackendAdapter();
    const api = {
        createTransportPlace: vi.fn<ShipmentWorkflowApi['createTransportPlace']>((id) =>
            adapter.createTransportPlace(id)
        ),
        deleteTransportPlace: () => Promise.resolve({ ok: true as const }),
        getOrder: vi.fn<ShipmentWorkflowApi['getOrder']>((id) => adapter.getOrder(id)),
        resolveBarcode: vi.fn<ShipmentWorkflowApi['resolveBarcode']>((code) => adapter.resolveBarcode(code)),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: vi.fn<ShipmentWorkflowApi['transferContainer']>(() => adapter.transferContainer()),
        transferProduct: vi.fn<ShipmentWorkflowApi['transferProduct']>(() => adapter.transferProduct()),
    };
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder('ORD-001');
    workflow.selectProduct('P1');

    return { alerts, api, workflow };
};

it.each(['scan', 'button', 'selected', 'all'] as const)(
    'waits for approval and applies only the %s scope',
    async (trigger) => {
        const { api, workflow } = await setup();
        const lines = workflow.filteredRemainingLines;
        const first = lines[0];
        const last = lines.at(-1)!;
        workflow.selectSourceRow(last.id);
        if (trigger === 'button') {
            workflow.clearSourceFilter();
            workflow.selectProduct('P1');
        }
        const approval = deferred<ApiCommandResult>();
        api.transferProduct.mockReturnValueOnce(approval.promise);
        const attempt =
            trigger === 'scan'
                ? workflow.scan('P00001')
                : trigger === 'all'
                  ? workflow.transferAllByFilter()
                  : workflow.transferSourceRow();
        await vi.waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(1));
        expect(workflow.dataStore.distributedUnits).toBe(0);
        expect(workflow.isProcessing).toBe(true);
        approval.resolve({ ok: true });
        await attempt;
        expect(api.transferProduct).toHaveBeenCalledWith();
        expect(api.transferContainer).not.toHaveBeenCalled();
        expect(workflow.dataStore.distributedUnits).toBe(
            trigger === 'all' ? 25 : trigger === 'selected' ? last.remainingQuantity : first.remainingQuantity
        );
        expect(workflow.selectedSourceLineId).toBeNull();
        expect(workflow.sourceFilter).toEqual(trigger === 'all' ? null : { productId: 'P1', type: 'product' });
        expect(workflow.state).toBe(trigger === 'all' ? 'Ready' : 'Ready');
    }
);

it('keeps display order and distinct duplicate lines and clears the last remainder', async () => {
    const { workflow } = await setup();
    const data = workflow.data!;
    const original = data.sourceLines.find((line) => line.productId === 'P1')!;
    workflow.dataStore.setSnapshot({ ...data, sourceLines: [{ ...original, id: 'duplicate' }, ...data.sourceLines] });
    expect(workflow.filteredRemainingLines[0].id).toBe('duplicate');
    await workflow.scan('P00001');
    expect(workflow.data?.allocationLines[0].sourceLineId).toBe('duplicate');
    expect(workflow.sourceFilter?.type).toBe('product');
    await workflow.transferSourceRow();
    await workflow.transferSourceRow();
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.source.state).toBe('Unfiltered');
});

it.each([false, true])(
    'restores context on refusal with selection=%s and retries all without partial application',
    async (selected) => {
        const { alerts, api, workflow } = await setup();
        if (selected) {
            workflow.selectSourceRow(workflow.filteredRemainingLines[1].id);
        }
        const id = workflow.selectedSourceLineId;
        api.transferProduct.mockResolvedValueOnce({ code: 'denied', message: 'Отказ', ok: false });
        await workflow.transferAllByFilter();
        expect(workflow.dataStore.distributedUnits).toBe(0);
        expect(workflow.selectedSourceLineId).toBe(id);
        expect(workflow.state).toBe(selected ? 'Ready' : 'Ready');
        expect(workflow.activeTransportPlaceId).not.toBeNull();
        expect(alerts.publish).toHaveBeenCalledTimes(1);
        await workflow.transferAllByFilter();
        expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
        expect(workflow.dataStore.distributedUnits).toBe(25);
        expect(workflow.sourceFilter).toBeNull();
    }
);

it('handles creation failure and empty approved scopes', async () => {
    const { api, workflow } = await setup();
    api.createTransportPlace.mockResolvedValueOnce({ code: 'failed', message: 'Ошибка', ok: false });
    await workflow.transferSourceRow();
    expect(api.transferProduct).not.toHaveBeenCalled();
    expect(workflow.source.state).toBe('ProductFiltered');
    await workflow.transferAllByFilter();
    workflow.selectProduct('P1');
    await workflow.transferSourceRow();
    expect(api.transferProduct).toHaveBeenCalledTimes(2);
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.dataStore.distributedUnits).toBe(25);
});

it.each([false, true])(
    'switches sources and preserves context on invalid input with selection=%s',
    async (selected) => {
        const { api, workflow } = await setup();
        if (selected) {
            workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
        }
        const selection = workflow.selectedSourceLineId;
        await workflow.scan('unknown');
        api.resolveBarcode.mockResolvedValueOnce({ data: { id: 'absent', type: 'product' }, ok: true });
        await workflow.scan('absent');
        expect(workflow.selectedSourceLineId).toBe(selection);
        expect(workflow.sourceFilter).toEqual({ productId: 'P1', type: 'product' });
        await workflow.scan('P00002');
        expect(workflow.sourceFilter).toEqual({ productId: 'P2', type: 'product' });
        expect(workflow.selectedSourceLineId).toBeNull();
        await workflow.scan('C00001');
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(api.transferProduct).not.toHaveBeenCalled();
    }
);

it('reloads orders under a product filter with and without row selection', async () => {
    const { api, workflow } = await setup();
    await workflow.scan('O00001');
    expect(api.getOrder).toHaveBeenCalledTimes(2);
    expect(workflow.isProcessing).toBe(false);
    workflow.selectProduct('P1');
    await workflow.createTransportPlace();
    expect(workflow.source.state).toBe('ProductFiltered');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    await workflow.scan('O00001');
    expect(api.getOrder).toHaveBeenCalledTimes(3);
    expect(workflow.sourceFilter).toBeNull();
});

it.each(['creation', 'approval'] as const)('blocks competing input and ignores late %s results', async (stage) => {
    const { api, workflow } = await setup();
    const creation = deferred<ApiResult<TransportPlace>>();
    const approval = deferred<ApiCommandResult>();
    if (stage === 'creation') {
        api.createTransportPlace.mockReturnValueOnce(creation.promise);
    } else {
        api.transferProduct.mockReturnValueOnce(approval.promise);
    }
    const phases: string[] = [];
    const stop = reaction(
        () => workflow.processingState,
        (phase) => phases.push(phase)
    );
    const attempt = workflow.transferAllByFilter();
    await vi.waitFor(() =>
        expect(stage === 'creation' ? api.createTransportPlace : api.transferProduct).toHaveBeenCalledTimes(1)
    );
    const historyLength = workflow.actionHistory.entries.length;
    await workflow.scan('P00002');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    workflow.clearSourceFilter();
    await workflow.createTransportPlace();
    await workflow.transferSourceRow();
    await workflow.transferAllByFilter();
    expect(workflow.actionHistory.entries).toHaveLength(historyLength);
    expect(phases).not.toContain('Ready');
    workflow.dispose();
    if (stage === 'creation') {
        creation.resolve(await new PseudoBackendAdapter().createTransportPlace('ORD-001'));
    } else {
        approval.resolve({ ok: true });
    }
    await attempt;
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(workflow.actionHistory.entries).toHaveLength(historyLength);
    expect(api.transferProduct).toHaveBeenCalledTimes(stage === 'creation' ? 0 : 1);
    stop();
});

it('restores product context and releases input when destination preparation violates its invariant', async () => {
    const { alerts, workflow } = await setup();
    await workflow.createTransportPlace();
    workflow.activeTransportPlaceId = null;
    await expect(workflow.transferAllByFilter()).rejects.toThrow('активное транспортное место не задано');
    expect(workflow.source.state).toBe('ProductFiltered');
    expect(workflow.isProcessing).toBe(false);
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(alerts.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));
});
