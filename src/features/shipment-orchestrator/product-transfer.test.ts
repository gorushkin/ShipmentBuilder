import { reaction, runInAction } from 'mobx';
import { expect, it, vi } from 'vitest';

import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { MockShipmentApi } from '@/features/shipment-api';

import type { ApiCommandResult, ApiResult, ResolvedBarcode, ShipmentWorkflowApi } from './api';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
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
    workflow.selectContainer('C1');
    return { alerts, api, workflow };
};

it('selects only a known container row locally, replaces selection and clears context on reset, switch and reload', async () => {
    const { api, workflow } = await setup();
    const states: unknown[] = [];
    const stop = reaction(
        () => [workflow.state, workflow.selectedSourceLineId],
        (value) => states.push(value)
    );
    await workflow.transferSourceRow();
    expect(workflow.canTransferSourceRow).toBe(false);
    workflow.selectSourceRow('L3');
    expect(workflow.selectedSourceLineId).toBeNull();
    workflow.selectSourceRow('L1');
    workflow.selectSourceRow('L1');
    expect(workflow.state).toBe('Ready');
    expect(workflow.canTransferSourceRow).toBe(true);
    expect(states[0]).toEqual(['Ready', 'L1']);
    workflow.selectSourceRow('L2');
    workflow.selectContainer('C1');
    expect(workflow.selectedSourceLineId).toBe('L2');
    expect(workflow.state).toBe('Ready');
    expect(api.resolveBarcode).not.toHaveBeenCalled();
    expect(api.transferProduct).not.toHaveBeenCalled();
    expect(api.createTransportPlace).not.toHaveBeenCalled();
    workflow.clearSourceFilter();
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.selectedSourceLineId).toBeNull();
    workflow.selectSourceRow('L1');
    expect(workflow.selectedSourceLineId).toBeNull();
    workflow.selectContainer('C1');
    workflow.selectSourceRow('L1');
    workflow.selectContainer('C2');
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.source.state).toBe('ContainerFiltered');
    workflow.selectSourceRow('L3');
    await workflow.scan('O00001');
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.sourceFilter).toBeNull();
    stop();
});

it.each(['button', 'scan'] as const)(
    'applies %s scope only after approval and clears mouse selection',
    async (trigger) => {
        const { api, workflow } = await setup();
        workflow.selectSourceRow('L2');
        const pending = deferred<ApiCommandResult>();
        api.transferProduct.mockReturnValueOnce(pending.promise);
        const attempt = trigger === 'button' ? workflow.transferSourceRow() : workflow.scan('P00001');
        await vi.waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(1));
        expect(workflow.state).toBe('Transferring');
        expect(workflow.selectedSourceLineId).toBe('L2');
        expect(workflow.dataStore.distributedUnits).toBe(0);
        pending.resolve({ ok: true });
        await attempt;
        expect(api.createTransportPlace).toHaveBeenCalledExactlyOnceWith('ORD-001');
        expect(api.transferProduct).toHaveBeenCalledExactlyOnceWith();
        expect(api.createTransportPlace.mock.invocationCallOrder[0]).toBeLessThan(
            api.transferProduct.mock.invocationCallOrder[0]
        );
        expect(workflow.data?.allocationLines.map((line) => line.sourceLineId)).toEqual([
            trigger === 'button' ? 'L2' : 'L1',
        ]);
        expect(workflow.dataStore.distributedUnits).toBe(trigger === 'button' ? 5 : 10);
        expect(workflow.sourceFilter).toEqual({ containerId: 'C1', type: 'container' });
        expect(workflow.selectedSourceLineId).toBeNull();
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(workflow.canTransferSourceRow).toBe(false);
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.actionHistory.entries.filter((event) => event.type === 'source-line-selected')).toHaveLength(1);
    }
);

it('scans all matching rows in the container without creating visual selection', async () => {
    const { workflow } = await setup();
    runInAction(() =>
        workflow.data?.sourceLines.push({ containerId: 'C1', id: 'duplicate', productId: 'P1', quantity: 4 })
    );
    const stop = reaction(
        () => workflow.selectedSourceLineId,
        () => {
            throw new Error('Scan selected a row');
        }
    );
    await workflow.scan('P00001');
    expect(workflow.data?.allocationLines.map((line) => line.sourceLineId)).toEqual(['L1', 'duplicate']);
    expect(workflow.dataStore.distributedUnits).toBe(14);
    expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L3')?.remainingQuantity).toBe(15);
    stop();
});

it('requests approval for a missing or exhausted product and completes a zero-quantity success', async () => {
    const { api, workflow } = await setup();
    await workflow.scan('P00004');
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(workflow.actionHistory.latestEvent).toMatchObject({
        title: 'Перемещено 0 шт.',
        type: 'product-transferred',
    });
    await workflow.scan('P00001');
    workflow.selectSourceRow('L2');
    await workflow.scan('P00001');
    expect(api.transferProduct).toHaveBeenCalledTimes(3);
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.dataStore.distributedUnits).toBe(10);
});

it.each(['create', 'product', 'container'] as const)(
    'preserves selected row on %s refusal and allows retry',
    async (stage) => {
        const { alerts, api, workflow } = await setup();
        workflow.selectSourceRow('L1');
        const failure = { code: 'denied', message: 'Отказ', ok: false as const };
        if (stage === 'create') {
            api.createTransportPlace.mockResolvedValueOnce(failure);
        } else if (stage === 'product') {
            api.transferProduct.mockResolvedValueOnce(failure);
        } else {
            api.transferContainer.mockResolvedValueOnce(failure);
        }
        await (stage === 'container' ? workflow.transferAllByFilter() : workflow.transferSourceRow());
        expect(alerts.publish).toHaveBeenCalledWith({ code: 'denied', message: 'Отказ', type: 'error' });
        expect(workflow.dataStore.distributedUnits).toBe(0);
        expect(workflow.selectedSourceLineId).toBe('L1');
        expect(workflow.state).toBe('Ready');
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.actionHistory.entries.some((event) => event.type === 'product-transferred')).toBe(false);
        if (stage === 'create') {
            expect(api.transferProduct).not.toHaveBeenCalled();
        } else {
            expect(workflow.activeTransportPlaceId).not.toBeNull();
        }
        await workflow.transferSourceRow();
        expect(workflow.dataStore.distributedUnits).toBe(10);
        expect(api.createTransportPlace).toHaveBeenCalledTimes(stage === 'create' ? 2 : 1);
    }
);

it.each(['button', 'scan', 'container'] as const)(
    'throws for existing places without active destination through %s',
    async (trigger) => {
        const { alerts, api, workflow } = await setup();
        await workflow.createTransportPlace();
        runInAction(() => {
            workflow.activeTransportPlaceId = null;
        });
        workflow.selectSourceRow('L1');
        await expect(
            trigger === 'button'
                ? workflow.transferSourceRow()
                : workflow.scan(trigger === 'scan' ? 'P00001' : 'C00001')
        ).rejects.toThrow('активное');
        expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
        expect(api.transferContainer).not.toHaveBeenCalled();
        expect(api.transferProduct).not.toHaveBeenCalled();
        expect(alerts.publish).toHaveBeenCalledWith({
            code: 'transfer-destination-invariant',
            message: 'Существуют ТМ, но активное транспортное место не задано',
            type: 'warning',
        });
        expect(workflow.state).toBe('Ready');
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.selectedSourceLineId).toBe('L1');
    }
);

it('keeps recognition, creation and transfer busy continuously and ignores competing commands', async () => {
    const { api, workflow } = await setup();
    const recognition = deferred<ApiResult<ResolvedBarcode>>();
    const place = await new MockShipmentApi().createTransportPlace('ORD-001');
    const creation = deferred<ApiResult<typeof place>>();
    const approval = deferred<ApiCommandResult>();
    api.resolveBarcode.mockReturnValueOnce(recognition.promise);
    api.createTransportPlace.mockReturnValueOnce(creation.promise);
    api.transferProduct.mockReturnValueOnce(approval.promise);
    const states: string[] = [];
    const stop = reaction(
        () => workflow.processingState,
        (value) => states.push(value)
    );
    const attempt = workflow.scan('P00001');
    const compete = async () => {
        const history = workflow.actionHistory.entries.length;
        await workflow.scan('C00002');
        workflow.selectSourceRow('L2');
        workflow.selectContainer('C2');
        workflow.clearSourceFilter();
        await workflow.transferSourceRow();
        await workflow.transferAllByFilter();
        await workflow.createTransportPlace();
        expect(workflow.actionHistory.entries).toHaveLength(history);
    };
    await compete();
    recognition.resolve({ data: { id: 'P1', type: 'product' }, ok: true });
    await vi.waitFor(() => expect(api.createTransportPlace).toHaveBeenCalledTimes(1));
    await compete();
    creation.resolve({ data: place, ok: true });
    await vi.waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(1));
    await compete();
    approval.resolve({ ok: true });
    await attempt;
    expect(states).toEqual(['ResolvingBarcode', 'CreatingTransportPlace', 'Transferring', 'Ready']);
    stop();
});

it.each(['recognition', 'creation', 'approval'] as const)('ignores late %s results after disposal', async (stage) => {
    const { alerts, api, workflow } = await setup();
    const recognition = deferred<ApiResult<ResolvedBarcode>>();
    const place = await new MockShipmentApi().createTransportPlace('ORD-001');
    const creation = deferred<ApiResult<typeof place>>();
    const approval = deferred<ApiCommandResult>();
    api.resolveBarcode.mockReturnValueOnce(recognition.promise);
    api.createTransportPlace.mockReturnValueOnce(creation.promise);
    api.transferProduct.mockReturnValueOnce(approval.promise);
    const attempt = workflow.scan('P00001');
    if (stage !== 'recognition') {
        recognition.resolve({ data: { id: 'P1', type: 'product' }, ok: true });
        await vi.waitFor(() => expect(api.createTransportPlace).toHaveBeenCalledTimes(1));
    }
    if (stage === 'approval') {
        creation.resolve({ data: place, ok: true });
        await vi.waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(1));
    }
    workflow.dispose();
    const before = JSON.stringify([
        workflow.data,
        workflow.actionHistory.entries,
        workflow.state,
        workflow.selectedSourceLineId,
    ]);
    recognition.resolve({ data: { id: 'P1', type: 'product' }, ok: true });
    creation.resolve({ data: place, ok: true });
    approval.resolve({ ok: true });
    await attempt;
    expect(
        JSON.stringify([workflow.data, workflow.actionHistory.entries, workflow.state, workflow.selectedSourceLineId])
    ).toBe(before);
    expect(api.transferProduct).toHaveBeenCalledTimes(stage === 'approval' ? 1 : 0);
    expect(alerts.publish).not.toHaveBeenCalled();
});

it('warns and throws when successful destination preparation leaves the place list empty', async () => {
    const place = await new MockShipmentApi().createTransportPlace('ORD-001');
    const addPlace = vi
        .spyOn(ShipmentDataStore.prototype, 'addTransportPlace')
        .mockReturnValueOnce({ ok: true, value: place });
    const { alerts, api, workflow } = await setup();
    workflow.selectSourceRow('L1');
    await expect(workflow.transferSourceRow()).rejects.toThrow('отсутствует после подготовки');
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(api.transferProduct).not.toHaveBeenCalled();
    expect(alerts.publish).toHaveBeenCalledWith({
        code: 'transfer-destination-invariant',
        message: 'Транспортное место отсутствует после подготовки переноса',
        type: 'warning',
    });
    expect(workflow.state).toBe('Ready');
    expect(workflow.selectedSourceLineId).toBe('L1');
    expect(workflow.isProcessing).toBe(false);
    addPlace.mockRestore();
});

it.each(['success', 'rejection', 'creation-failure', 'invariant'] as const)(
    'keeps source context independent of the process after %s without checkpoints',
    async (outcome) => {
        const { api, workflow } = await setup();
        workflow.selectSourceRow('L1');
        const sourceBefore = workflow.source.state;

        if (outcome === 'rejection') {
            api.transferProduct.mockResolvedValueOnce({ code: 'denied', message: 'Отказ', ok: false });
        } else if (outcome === 'creation-failure') {
            api.createTransportPlace.mockResolvedValueOnce({ code: 'denied', message: 'Отказ', ok: false });
        } else if (outcome === 'invariant') {
            await workflow.createTransportPlace();
            runInAction(() => {
                workflow.activeTransportPlaceId = null;
            });
        }

        const transfer = workflow.transferSourceRow();

        if (outcome === 'invariant') {
            await expect(transfer).rejects.toThrow('активное');
        } else {
            await transfer;
        }

        expect(workflow.source.state).toBe(sourceBefore);

        expect(workflow.state).toBe(outcome === 'success' ? 'Ready' : 'Ready');

        expect('restore' in workflow.process).toBe(false);
        expect(workflow.isProcessing).toBe(false);
    }
);
