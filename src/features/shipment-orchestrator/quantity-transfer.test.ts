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

const setup = async (filter: 'container' | 'product' = 'container', productId = 'P1') => {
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
    if (filter === 'container') {
        workflow.selectContainer('C1');
    } else {
        workflow.selectProduct(productId);
    }

    return { alerts, api, workflow };
};

it.each(['container', 'product'] as const)(
    'requires explicit selection and preserves partial selection for %s',
    async (filter) => {
        const { api, workflow } = await setup(filter);
        expect(workflow.canTransferQuantity).toBe(false);
        workflow.requestTransferQuantity();
        expect(workflow.isQuantityDialogOpen).toBe(false);
        const line = workflow.filteredRemainingLines.at(-1)!;
        workflow.selectSourceRow(line.id);
        workflow.requestTransferQuantity();
        expect(workflow.quantityContext?.maximum).toBe(line.remainingQuantity);
        expect(workflow.quantityContext?.container?.id).toBe(line.containerId);
        await workflow.confirmTransferQuantity(1);
        expect(workflow.state).toBe('Ready');
        expect(workflow.selectedSourceLineId).toBe(line.id);
        expect(workflow.data?.allocationLines).toEqual([
            expect.objectContaining({ quantity: 1, sourceLineId: line.id }),
        ]);
        expect(api.transferProduct).toHaveBeenCalledExactlyOnceWith();
        expect(api.transferContainer).not.toHaveBeenCalled();
        workflow.requestTransferQuantity();
        workflow.cancelTransferQuantity();
        expect(workflow.state).toBe('Ready');

        expect('restore' in workflow.process).toBe(false);
    }
);

it.each([0, -1, 1.5, NaN, Infinity, 999999])(
    'rejects invalid quantity %s before creating a place',
    async (quantity) => {
        const { api, workflow } = await setup();
        workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
        workflow.requestTransferQuantity();
        await workflow.confirmTransferQuantity(quantity);
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.quantityError).toBeTruthy();
        expect(api.createTransportPlace).not.toHaveBeenCalled();
        expect(api.transferProduct).not.toHaveBeenCalled();
        workflow.cancelTransferQuantity();
        expect(workflow.quantityError).toBeNull();
    }
);

it.each(['container', 'product'] as const)('ignores competing actions during %s quantity input', async (filter) => {
    const { api, workflow } = await setup(filter);
    const line = workflow.filteredRemainingLines[0];
    workflow.selectSourceRow(line.id);
    workflow.requestTransferQuantity();
    const history = workflow.actionHistory.entries.length;
    await workflow.scan('C00001');
    await workflow.loadOrder('ORD-001');
    workflow.selectContainer('C2');
    workflow.selectProduct('P2');
    workflow.selectSourceRow('L2');
    workflow.clearSourceFilter();
    await workflow.createTransportPlace();
    await workflow.transferSourceRow();
    await workflow.transferAllByFilter();
    workflow.requestTransferQuantity();
    expect(workflow.state).toBe('QuantityInput');
    expect(workflow.actionHistory.entries).toHaveLength(history);
    expect(api.resolveBarcode).not.toHaveBeenCalled();
    expect(api.getOrder).toHaveBeenCalledTimes(1);
    expect(api.transferProduct).not.toHaveBeenCalled();
    expect(api.createTransportPlace).not.toHaveBeenCalled();
    workflow.cancelTransferQuantity();
    expect(workflow.selectedSourceLineId).toBe(line.id);
});

it('retains an empty container filter and removes only exhausted selection', async () => {
    const { workflow } = await setup();
    while (workflow.filteredRemainingLines.length) {
        const line = workflow.filteredRemainingLines[0];
        workflow.selectSourceRow(line.id);
        workflow.requestTransferQuantity();
        await workflow.confirmTransferQuantity(line.remainingQuantity);
        expect(workflow.source.state).toBe('ContainerFiltered');
    }
    expect(workflow.sourceFilter).toEqual({ containerId: 'C1', type: 'container' });
    expect(workflow.selectedSourceLineId).toBeNull();
    expect(workflow.canTransferQuantity).toBe(false);
});

it('retains a product with other rows then clears the last remainder, including marked products', async () => {
    const { workflow } = await setup('product');
    workflow.data!.products.find((product) => product.id === 'P1')!.isMarked = true;
    const line = workflow.filteredRemainingLines[0];
    workflow.selectSourceRow(line.id);
    workflow.requestTransferQuantity();
    await workflow.confirmTransferQuantity(line.remainingQuantity);
    expect(workflow.source.state).toBe('ProductFiltered');
    const last = workflow.filteredRemainingLines[0];
    workflow.selectSourceRow(last.id);
    workflow.requestTransferQuantity();
    await workflow.confirmTransferQuantity(last.remainingQuantity);
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.selectedSourceLineId).toBeNull();

    expect('restore' in workflow.process).toBe(false);
});

it.each(['creation', 'approval', 'local'] as const)(
    'retains input on %s rejection and allows retry or cancellation',
    async (stage) => {
        const { api, workflow } = await setup();
        const line = workflow.filteredRemainingLines[0];
        workflow.selectSourceRow(line.id);
        workflow.requestTransferQuantity();
        if (stage === 'creation') {
            api.createTransportPlace.mockResolvedValueOnce({ code: 'denied', message: 'Отказ создания', ok: false });
        } else if (stage === 'approval') {
            api.transferProduct.mockResolvedValueOnce({ code: 'denied', message: 'Отказ переноса', ok: false });
        } else {
            api.transferProduct.mockImplementationOnce(() => {
                workflow.data!.sourceLines.find((item) => item.id === line.id)!.quantity = 0;
                return Promise.resolve({ ok: true });
            });
        }
        await workflow.confirmTransferQuantity(1);
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.quantityError).toBeTruthy();
        expect(workflow.selectedSourceLineId).toBe(line.id);
        expect(workflow.dataStore.distributedUnits).toBe(0);
        expect(workflow.isProcessing).toBe(false);
        if (stage === 'creation') {
            expect(api.transferProduct).not.toHaveBeenCalled();
        } else {
            expect(workflow.activeTransportPlaceId).toBeTruthy();
        }
        if (stage === 'local') {
            workflow.data!.sourceLines.find((item) => item.id === line.id)!.quantity = line.quantity;
        }
        await workflow.confirmTransferQuantity(1);
        expect(workflow.state).toBe('Ready');
        expect(workflow.dataStore.distributedUnits).toBe(1);
        expect(api.createTransportPlace).toHaveBeenCalledTimes(stage === 'creation' ? 2 : 1);
        workflow.requestTransferQuantity();
        api.transferProduct.mockResolvedValueOnce({ code: 'denied', message: 'Отказ', ok: false });
        await workflow.confirmTransferQuantity(1);
        workflow.cancelTransferQuantity();
        expect(workflow.state).toBe('Ready');

        expect('restore' in workflow.process).toBe(false);
    }
);

it.each(['creation', 'approval'] as const)('keeps input blocked and suppresses late %s responses', async (stage) => {
    const { alerts, api, workflow } = await setup();
    const creation = deferred<ApiResult<TransportPlace>>();
    const approval = deferred<ApiCommandResult>();
    if (stage === 'creation') {
        api.createTransportPlace.mockReturnValueOnce(creation.promise);
    } else {
        api.transferProduct.mockReturnValueOnce(approval.promise);
    }
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    workflow.requestTransferQuantity();
    const phases: string[] = [];
    const stop = reaction(
        () => workflow.processingState,
        (state) => phases.push(state)
    );
    const attempt = workflow.confirmTransferQuantity(1);
    await vi.waitFor(() =>
        expect(stage === 'creation' ? api.createTransportPlace : api.transferProduct).toHaveBeenCalledTimes(1)
    );
    const history = workflow.actionHistory.entries.length;
    await workflow.confirmTransferQuantity(1);
    workflow.cancelTransferQuantity();
    await workflow.scan('O00001');
    expect(workflow.state).toBe(stage === 'creation' ? 'CreatingTransportPlace' : 'Transferring');
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(phases).not.toContain('Ready');
    workflow.dispose();
    if (stage === 'creation') {
        creation.resolve(await new PseudoBackendAdapter().createTransportPlace('ORD-001'));
    } else {
        approval.resolve({ ok: true });
    }
    await attempt;
    expect(workflow.actionHistory.entries).toHaveLength(history);
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(api.transferProduct).toHaveBeenCalledTimes(stage === 'creation' ? 0 : 1);
    expect(alerts.publish).not.toHaveBeenCalled();
    stop();
});

it('keeps the input recoverable on destination invariant failure', async () => {
    const { alerts, api, workflow } = await setup();
    await workflow.createTransportPlace();
    workflow.activeTransportPlaceId = null;
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    workflow.requestTransferQuantity();
    await expect(workflow.confirmTransferQuantity(1)).rejects.toThrow('активное транспортное место не задано');
    expect(workflow.state).toBe('QuantityInput');
    expect(workflow.isProcessing).toBe(false);
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(api.transferProduct).not.toHaveBeenCalled();
    expect(alerts.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));
    workflow.cancelTransferQuantity();
    expect(workflow.state).toBe('Ready');
});
