import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import type { ApiResult, ResolvedBarcode } from './api';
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
    const api = new PseudoBackendAdapter();
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder('ORD-001');
    await workflow.createTransportPlace();
    const first = { ...workflow.dataStore.getTransportPlace(workflow.activeTransportPlaceId)! };
    workflow.dataStore.transferSourceLines(['L1'], first.id);
    await workflow.createTransportPlace();
    const second = { ...workflow.dataStore.getTransportPlace(workflow.activeTransportPlaceId)! };
    workflow.selectContainer('C2');
    workflow.selectSourceRow('L3');
    return { alerts, api, first, second, workflow };
};

const context = (workflow: ShipmentOrchestrator) => [
    workflow.data,
    workflow.source.state,
    workflow.sourceFilter,
    workflow.selectedSourceLineId,
    workflow.destination.state,
    workflow.activeTransportPlaceId,
    workflow.selectedDestinationProductId,
    workflow.lastUnfilteredDestinationMode,
];

it.each(['TransportPlaces', 'Products', 'TransportPlaceFiltered'] as const)(
    'selects by scan from %s atomically without changing the left side',
    async (mode) => {
        const { api, first, workflow } = await setup();
        if (mode !== 'TransportPlaceFiltered') {
            workflow.clearDestinationFilter();
            workflow.setDestinationMode(mode);
        }
        workflow.selectDestinationProduct('P1');
        const before = JSON.stringify(context(workflow).slice(0, 4));
        const observed: unknown[] = [];
        const stop = reaction(
            () => [workflow.state, workflow.destination.state, workflow.activeTransportPlaceId],
            (value) => observed.push(value)
        );
        const recognize = vi.spyOn(api, 'resolveBarcode');
        await workflow.scan(first.scanBarcode);
        expect(recognize).toHaveBeenCalledExactlyOnceWith(first.scanBarcode);
        expect(observed).toEqual([
            ['ResolvingBarcode', mode, 'ORD-001-TP-002'],
            ['Ready', 'TransportPlaceFiltered', first.id],
        ]);
        stop();
        expect(JSON.stringify(context(workflow).slice(0, 4))).toBe(before);
        expect(workflow.selectedDestinationProductId).toBeNull();
        expect(workflow.actionHistory.latestEvent?.type).toBe('transport-place-selected');
        expect(workflow.actionHistory.latestEvent?.description).toContain(first.id);
    }
);

it.each(['Products', 'TransportPlaces'] as const)(
    'preserves %s memory on rescan and switching, and uses scanned destination for transfer',
    async (mode) => {
        const { api, first, second, workflow } = await setup();
        workflow.clearDestinationFilter();
        workflow.setDestinationMode(mode);
        await workflow.scan(first.scanBarcode);
        workflow.selectDestinationProduct('P1');
        const transfer = vi.spyOn(api, 'transferProduct');
        const returns = vi.spyOn(api, 'returnProduct');
        const wholeReturn = vi.spyOn(api, 'returnTransportPlace');
        const deletion = vi.spyOn(api, 'deleteTransportPlace');
        const creation = vi.spyOn(api, 'createTransportPlace');
        await workflow.scan(first.scanBarcode);
        expect(workflow.selectedDestinationProductId).toBeNull();
        await workflow.scan(second.scanBarcode);
        expect(workflow.dataStore.returnAvailable(second.id)).toBe(0);
        expect(workflow.activeTransportPlaceId).toBe(second.id);
        for (const command of [transfer, returns, wholeReturn, deletion, creation]) {
            expect(command).not.toHaveBeenCalled();
        }
        workflow.clearDestinationFilter();
        expect(workflow.destination.state).toBe(mode);
        await workflow.transferSourceRow();
        expect(workflow.dataStore.returnAvailable(second.id, 'P1')).toBe(15);
        workflow.clearDestinationFilter();
        workflow.setDestinationMode('TransportPlaces');
        workflow.selectTransportPlace(first.id);
        const clicked = JSON.stringify(context(workflow));
        await workflow.scan(first.scanBarcode);
        expect(JSON.stringify(context(workflow))).toBe(clicked);
    }
);

it.each(['unknown', 'failure', 'missing', 'foreign', 'deleted', 'reload'] as const)(
    'rejects %s without restoring or changing a destination and accepts a later valid scan',
    async (kind) => {
        const { alerts, api, first, second, workflow } = await setup();
        if (kind === 'deleted') {
            workflow.dataStore.deleteTransportPlace(first.id);
        }
        if (kind === 'reload') {
            await workflow.loadOrder('ORD-001');
        }
        if (kind === 'missing') {
            vi.spyOn(api, 'resolveBarcode').mockResolvedValueOnce({
                data: { id: 'missing', type: 'transport-place' },
                ok: true,
            });
        }
        if (kind === 'foreign') {
            workflow.dataStore.getTransportPlace(first.id)!.orderId = 'other-order';
        }
        if (kind === 'failure') {
            vi.spyOn(api, 'resolveBarcode').mockResolvedValueOnce({ code: 'failed', message: 'Failed', ok: false });
        }
        const before = JSON.stringify(context(workflow));
        const retrieval = vi.spyOn(api, 'getOrder');
        const creation = vi.spyOn(api, 'createTransportPlace');
        await workflow.scan(kind === 'unknown' ? 'ТМ-999' : first.scanBarcode);
        expect(workflow.state).toBe('Ready');
        expect(JSON.stringify(context(workflow))).toBe(before);
        expect(alerts.publish).toHaveBeenCalledTimes(1);
        expect(retrieval).not.toHaveBeenCalled();
        expect(creation).not.toHaveBeenCalled();
        if (kind === 'reload') {
            await workflow.createTransportPlace();
            await workflow.scan(workflow.dataStore.getTransportPlace(workflow.activeTransportPlaceId)!.scanBarcode);
        } else {
            await workflow.scan(second.scanBarcode);
            expect(workflow.activeTransportPlaceId).toBe(second.id);
        }
        expect(workflow.actionHistory.latestEvent?.type).toBe('transport-place-selected');
    }
);

it('expects an order when a place is recognized before loading', async () => {
    const api = new PseudoBackendAdapter();
    const issued = await api.createTransportPlace('ORD-001');
    if (!issued.ok) {
        throw new Error('Expected issued place');
    }
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    const retrieval = vi.spyOn(api, 'getOrder');
    await workflow.scan(issued.data.scanBarcode);
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.data).toBeNull();
    expect(retrieval).not.toHaveBeenCalled();
    expect(alerts.publish).toHaveBeenCalledWith({
        code: 'order-barcode-required',
        message: 'Ожидается ШК заказа',
        type: 'error',
    });
    await workflow.scan('O00001');
    expect(workflow.state).toBe('Ready');
});

it.each(['QuantityInput', 'DeleteConfirmation', 'DeletingTransportPlace', 'Transferring', 'disposed'] as const)(
    'ignores scans in %s before recognition and history',
    async (state) => {
        const { api, first, workflow } = await setup();
        if (state === 'QuantityInput') {
            workflow.requestTransferQuantity();
        }
        if (state === 'DeleteConfirmation' || state === 'DeletingTransportPlace') {
            workflow.clearDestinationFilter();
            workflow.selectTransportPlace(first.id);
            await workflow.requestDeleteTransportPlace();
            if (state === 'DeletingTransportPlace') {
                workflow.process.startDeletingTransportPlace();
            }
        }
        if (state === 'Transferring') {
            workflow.process.startPreparingTransfer();
            workflow.process.startTransfer();
        }
        if (state === 'disposed') {
            workflow.dispose();
        }
        const before = JSON.stringify([context(workflow), workflow.actionHistory.entries]);
        const recognition = vi.spyOn(api, 'resolveBarcode');
        await workflow.scan(first.scanBarcode);
        expect(recognition).not.toHaveBeenCalled();
        expect(JSON.stringify([context(workflow), workflow.actionHistory.entries])).toBe(before);
    }
);

it.each(['success', 'failure', 'live'] as const)(
    'isolates pending recognition and ignores late %s after dispose',
    async (outcome) => {
        const { alerts, api, first, second, workflow } = await setup();
        const pending = deferred<ApiResult<ResolvedBarcode>>();
        const recognize = vi.spyOn(api, 'resolveBarcode').mockReturnValueOnce(pending.promise);
        const operation = workflow.scan(first.scanBarcode);
        const before = JSON.stringify([context(workflow), workflow.actionHistory.entries]);
        await workflow.scan(second.scanBarcode);
        await workflow.transferSourceRow();
        await workflow.createTransportPlace();
        await workflow.requestDeleteTransportPlace();
        workflow.clearDestinationFilter();
        workflow.selectContainer('C3');
        expect(recognize).toHaveBeenCalledTimes(1);
        expect(JSON.stringify([context(workflow), workflow.actionHistory.entries])).toBe(before);
        if (outcome !== 'live') {
            workflow.dispose();
        }
        pending.resolve(
            outcome === 'failure'
                ? { code: 'failed', message: 'Failed', ok: false }
                : { data: { id: first.id, type: 'transport-place' }, ok: true }
        );
        await operation;
        if (outcome === 'live') {
            expect(workflow.activeTransportPlaceId).toBe(first.id);
            expect(workflow.state).toBe('Ready');
            return;
        }
        expect(JSON.stringify([context(workflow), workflow.actionHistory.entries])).toBe(before);
        expect(alerts.publish).not.toHaveBeenCalled();
    }
);
