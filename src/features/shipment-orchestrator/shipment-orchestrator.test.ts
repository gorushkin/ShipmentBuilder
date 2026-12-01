import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import type { ShipmentData } from '@/domain/shipment/types';
import { MockShipmentApi } from '@/features/shipment-api';

import { type ApiResult, type ResolvedBarcode, type ShipmentWorkflowApi } from './api';
import { createShipmentOrchestrator } from './index';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, reject, resolve };
};

const setup = async () => {
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    const api = {
        createTransportPlace: vi
            .fn<ShipmentWorkflowApi['createTransportPlace']>()
            .mockImplementation(async (id) => ({ data: await backend.createTransportPlace(id), ok: true })),
        deleteTransportPlace: () => Promise.resolve({ ok: true as const }),
        getOrder: vi.fn<ShipmentWorkflowApi['getOrder']>().mockResolvedValue({ data: snapshot, ok: true }),
        resolveBarcode: vi
            .fn<ShipmentWorkflowApi['resolveBarcode']>()
            .mockResolvedValue({ data: { id: snapshot.order.id, type: 'order' }, ok: true }),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: vi.fn<ShipmentWorkflowApi['transferContainer']>().mockResolvedValue({ ok: true }),
        transferProduct: vi.fn<ShipmentWorkflowApi['transferProduct']>().mockResolvedValue({ ok: true }),
    };
    const alerts = { publish: vi.fn() };
    return { alerts, api, snapshot, workflow: new ShipmentOrchestrator(api, alerts) };
};

it('starts empty without requests and isolates state, data and history', async () => {
    const { alerts, api, workflow } = await setup();
    const other = new ShipmentOrchestrator(api, alerts);
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.data).toBeNull();
    expect(api.resolveBarcode).not.toHaveBeenCalled();
    expect(api.getOrder).not.toHaveBeenCalled();
    await workflow.scan('order');
    expect(other.state).toBe('WaitingForOrder');
    expect(other.data).toBeNull();
    expect(other.actionHistory.entries).toEqual([]);
    expect(workflow.process).not.toBe(other.process);
    expect(workflow.dataStore).not.toBe(other.dataStore);
});

it('publishes a consistent reactive snapshot and records the result without moving goods', async () => {
    const { api, snapshot, workflow } = await setup();
    const observed: unknown[] = [];
    const stop = reaction(
        () => [workflow.state, workflow.data, workflow.stepInfo?.hint, workflow.actionHistory.entries.length],
        (value) => observed.push(value)
    );
    api.resolveBarcode.mockImplementation(() => {
        expect(workflow.state).toBe('ResolvingBarcode');
        expect(api.getOrder).not.toHaveBeenCalled();
        return Promise.resolve({ data: { id: snapshot.order.id, type: 'order' }, ok: true });
    });
    await workflow.scan('order');
    expect(observed).toEqual([
        ['ResolvingBarcode', null, 'Дождитесь результата', 1],
        ['LoadingOrder', null, 'Дождитесь загрузки заказа', 2],
        ['Ready', snapshot, 'Отсканируйте контейнер или товар', 3],
    ]);
    expect(workflow.data).toEqual(snapshot);
    expect(workflow.activeTransportPlaceId).toBeNull();
    expect(api.getOrder).toHaveBeenCalledExactlyOnceWith(snapshot.order.id);
    expect(workflow.processingState).toBe('Ready');
    stop();
});

it.each(['container', 'product'] as const)('rejects %s and retains history after retry', async (type) => {
    const { alerts, api, workflow } = await setup();
    api.resolveBarcode.mockResolvedValueOnce({ data: { id: 'entity', type }, ok: true });
    await workflow.scan('wrong');
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.data).toBeNull();
    expect(api.getOrder).not.toHaveBeenCalled();
    expect(alerts.publish).toHaveBeenCalledWith({
        code: 'order-barcode-required',
        message: 'Ожидается ШК заказа',
        type: 'error',
    });
    await workflow.scan('order');
    const entries = workflow.actionHistory.entries;
    expect(entries.map((entry) => entry.type)).toEqual([
        'barcode-scanned',
        'order-scan-failed',
        'barcode-scanned',
        'order-loading-requested',
        'order-loaded',
    ]);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(5);
    expect(entries.every((entry) => Number.isFinite(entry.timestamp))).toBe(true);
    expect(entries[0].description).toBe('wrong');
});

it.each(['resolveBarcode', 'getOrder'] as const)('recovers from %s failure results', async (method) => {
    const { alerts, api, workflow } = await setup();
    api[method].mockResolvedValueOnce({ code: 'request-failed', message: 'Ошибка запроса', ok: false });
    await workflow.scan('bad');
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.data).toBeNull();
    expect(workflow.isProcessing).toBe(false);
    expect(alerts.publish).toHaveBeenCalledTimes(1);
    expect(workflow.actionHistory.latestEvent?.level).toBe('error');
    await workflow.scan('good');
    expect(workflow.source.state).toBe('Unfiltered');
});

it('reports unknown mock barcodes and loads through the production factory', async () => {
    const alerts = { publish: vi.fn() };
    const workflow = createShipmentOrchestrator(alerts);
    await workflow.scan('unknown');
    expect(alerts.publish).toHaveBeenCalledWith({
        code: 'barcode-unrecognized',
        message: 'ШК не распознан',
        type: 'error',
    });
    const snapshot = await new MockShipmentApi().getOrder('ORD-001');
    await workflow.scan(snapshot.order.scanBarcode);
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.data).toEqual(snapshot);
});

it.each(['recognition', 'retrieval'] as const)('ignores scans and late success or failure during %s', async (stage) => {
    for (const outcome of ['success', 'failure'] as const) {
        const { alerts, api, snapshot, workflow } = await setup();
        const recognition = deferred<ApiResult<ResolvedBarcode>>();
        const retrieval = deferred<ApiResult<ShipmentData>>();
        api.resolveBarcode.mockReturnValue(recognition.promise);
        api.getOrder.mockReturnValue(retrieval.promise);
        const attempt = workflow.scan('order');
        if (stage === 'retrieval') {
            recognition.resolve({ data: { id: snapshot.order.id, type: 'order' }, ok: true });
            await Promise.resolve();
        }
        await workflow.scan('ignored');
        expect(api.resolveBarcode).toHaveBeenCalledTimes(1);
        expect(workflow.actionHistory.entries).toHaveLength(stage === 'recognition' ? 1 : 2);
        workflow.dispose();
        workflow.dispose();
        if (outcome === 'failure') {
            if (stage === 'recognition') {
                recognition.resolve({ code: 'failed', message: 'Ошибка', ok: false });
            } else {
                retrieval.resolve({ code: 'failed', message: 'Ошибка', ok: false });
            }
        } else if (stage === 'recognition') {
            recognition.resolve({ data: { id: snapshot.order.id, type: 'order' }, ok: true });
        } else {
            retrieval.resolve({ data: snapshot, ok: true });
        }
        await attempt;
        await workflow.scan('disposed');
        expect(workflow.data).toBeNull();
        expect(workflow.state).toBe(stage === 'recognition' ? 'ResolvingBarcode' : 'LoadingOrder');
        expect(workflow.actionHistory.entries).toHaveLength(stage === 'recognition' ? 1 : 2);
        expect(alerts.publish).not.toHaveBeenCalled();
        expect(api.getOrder).toHaveBeenCalledTimes(stage === 'recognition' ? 0 : 1);
    }
});

it('selects and switches known containers locally without recognition and preserves allocations', async () => {
    const { api, snapshot, workflow } = await setup();
    await workflow.scan('order');
    const allocations = JSON.stringify(workflow.data?.allocationLines);
    const observed: unknown[] = [];
    const stop = reaction(
        () => [workflow.state, workflow.sourceFilter],
        (value) => observed.push(value)
    );
    for (const container of snapshot.containers.slice(0, 2)) {
        workflow.selectContainer(container.id);
        expect(api.resolveBarcode).toHaveBeenCalledTimes(1);
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(workflow.sourceFilter).toEqual({ containerId: container.id, type: 'container' });
        expect(workflow.filteredRemainingLines.every((line) => line.containerId === container.id)).toBe(true);
    }
    expect(observed).toHaveLength(2);
    expect(observed[0]).toEqual(['Ready', { containerId: snapshot.containers[0].id, type: 'container' }]);
    expect(JSON.stringify(workflow.data?.allocationLines)).toBe(allocations);
    expect(workflow.activeTransportPlaceId).toBeNull();
    expect(workflow.actionHistory.latestEvent?.type).toBe('container-selected');
    stop();
});

it('keeps container clicks as selection and selects products without a container', async () => {
    const { api, snapshot, workflow } = await setup();
    await workflow.scan('order');
    const container = snapshot.containers[0];
    api.resolveBarcode.mockResolvedValue({ data: { id: container.id, type: 'container' }, ok: true });
    workflow.selectContainer(container.id);
    workflow.selectContainer(container.id);
    expect(api.resolveBarcode).toHaveBeenCalledTimes(1);
    expect(api.transferContainer).not.toHaveBeenCalled();
    expect(api.createTransportPlace).not.toHaveBeenCalled();
    const before = JSON.stringify(workflow.data);
    api.resolveBarcode.mockResolvedValue({ data: { id: snapshot.products[0].id, type: 'product' }, ok: true });
    await workflow.scan('product');
    expect(api.transferProduct).toHaveBeenCalledExactlyOnceWith();
    expect(JSON.stringify(workflow.data)).not.toBe(before);
    workflow.clearSourceFilter();
    await workflow.scan('product');
    expect(workflow.source.state).toBe('ProductFiltered');
    expect(workflow.sourceFilter).toEqual({ productId: snapshot.products[0].id, type: 'product' });
});

it('accepts a recognized container without remaining quantity and clears selection without touching destination', async () => {
    const { api, snapshot, workflow } = await setup();
    const container = snapshot.containers[0];
    snapshot.sourceLines = snapshot.sourceLines.filter((line) => line.containerId !== container.id);
    await workflow.scan('order');
    await workflow.createTransportPlace();
    api.resolveBarcode.mockResolvedValue({ data: { id: container.id, type: 'container' }, ok: true });
    await workflow.scan(container.scanBarcode);
    expect(workflow.source.state).toBe('ContainerFiltered');
    expect(workflow.filteredRemainingLines).toEqual([]);
    const before = JSON.stringify(workflow.data);
    workflow.clearSourceFilter();
    workflow.clearSourceFilter();
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.activeTransportPlaceId).toBe(workflow.data?.transportPlaces[0].id);
    expect(JSON.stringify(workflow.data)).toBe(before);
});

it.each(['unknown', 'foreign', 'failure'] as const)(
    'preserves selected context after %s recognition failure',
    async (outcome) => {
        const { alerts, api, snapshot, workflow } = await setup();
        await workflow.scan('order');
        api.resolveBarcode.mockResolvedValueOnce({
            data: { id: snapshot.containers[0].id, type: 'container' },
            ok: true,
        });
        await workflow.scan('container');
        const before = JSON.stringify(workflow.data);
        const filter = workflow.sourceFilter;
        if (outcome === 'failure') {
            api.resolveBarcode.mockResolvedValueOnce({
                code: 'barcode-resolution-failed',
                message: 'Не удалось распознать ШК',
                ok: false,
            });
        } else if (outcome === 'foreign') {
            api.resolveBarcode.mockResolvedValueOnce({
                data: { id: 'other-order-container', type: 'container' },
                ok: true,
            });
        } else {
            api.resolveBarcode.mockResolvedValueOnce({
                code: 'barcode-unrecognized',
                message: 'ШК не распознан',
                ok: false,
            });
        }
        await workflow.scan('bad');
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(workflow.sourceFilter).toEqual(filter);
        expect(JSON.stringify(workflow.data)).toBe(before);
        expect(workflow.isProcessing).toBe(false);
        expect(alerts.publish).toHaveBeenCalledTimes(1);
        expect(workflow.actionHistory.latestEvent?.type).toBe('source-scan-failed');
    }
);

it.each(['success', 'failure'] as const)('blocks all competing inputs during recognition with %s', async (outcome) => {
    const { api, snapshot, workflow } = await setup();
    await workflow.scan('order');
    api.resolveBarcode.mockResolvedValueOnce({
        data: { id: snapshot.containers[0].id, type: 'container' },
        ok: true,
    });
    await workflow.scan('container');
    const pending = deferred<ApiResult<ResolvedBarcode>>();
    api.resolveBarcode.mockReturnValueOnce(pending.promise);
    const attempt = workflow.scan('next');
    expect(workflow.processingState).toBe('ResolvingBarcode');
    expect(workflow.isProcessing).toBe(true);
    expect(workflow.source.state).toBe('ContainerFiltered');
    const historyLength = workflow.actionHistory.entries.length;
    await workflow.scan('ignored');
    workflow.selectContainer(snapshot.containers[1].id);
    workflow.clearSourceFilter();
    expect(workflow.actionHistory.entries).toHaveLength(historyLength);
    expect(api.resolveBarcode).toHaveBeenCalledTimes(3);
    expect(workflow.sourceFilter).toEqual({ containerId: snapshot.containers[0].id, type: 'container' });
    if (outcome === 'failure') {
        pending.resolve({ code: 'failed', message: 'Ошибка', ok: false });
    } else {
        pending.resolve({ data: { id: snapshot.containers[1].id, type: 'container' }, ok: true });
    }
    await attempt;
    expect(workflow.processingState).toBe('Ready');
});

it.each(['same', 'other'] as const)('clears previous data before retrieving the %s order', async (which) => {
    const { api, snapshot, workflow } = await setup();
    await workflow.scan('order');
    api.resolveBarcode.mockResolvedValueOnce({ data: { id: snapshot.containers[0].id, type: 'container' }, ok: true });
    await workflow.scan('container');
    await workflow.createTransportPlace();
    const id = which === 'same' ? snapshot.order.id : 'other-order';
    api.resolveBarcode.mockResolvedValueOnce({ data: { id, type: 'order' }, ok: true });
    const pending = deferred<ApiResult<ShipmentData>>();
    api.getOrder.mockImplementationOnce((orderId) => {
        expect(orderId).toBe(id);
        expect(workflow.data).toBeNull();
        expect(workflow.sourceFilter).toBeNull();
        expect(workflow.activeTransportPlaceId).toBeNull();
        expect(workflow.processingState).toBe('LoadingOrder');
        return pending.promise;
    });
    const attempt = workflow.scan('new-order');
    await Promise.resolve();
    expect(workflow.state).toBe('LoadingOrder');
    await workflow.scan('ignored');
    workflow.selectContainer(snapshot.containers[0].id);
    workflow.clearSourceFilter();
    expect(api.resolveBarcode).toHaveBeenCalledTimes(3);
    pending.resolve({ data: { ...snapshot, order: { ...snapshot.order, id } }, ok: true });
    await attempt;
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.data?.order.id).toBe(id);
    expect(workflow.processingState).toBe('Ready');
    expect(workflow.actionHistory.entries.filter((entry) => entry.type === 'order-loaded')).toHaveLength(2);

    expect('restore' in workflow.process).toBe(false);
});

it('leaves an empty session after reload failure and accepts retry', async () => {
    const { api, workflow } = await setup();
    await workflow.scan('order');
    api.getOrder.mockResolvedValueOnce({ code: 'failed', message: 'Ошибка', ok: false });
    await workflow.scan('order');
    expect(workflow.data).toBeNull();
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.isProcessing).toBe(false);
    await workflow.scan('order');
    expect(workflow.source.state).toBe('Unfiltered');
});

it.each(['recognition', 'retrieval'] as const)(
    'ignores late reload results after dispose during %s with a selected container',
    async (stage) => {
        const { alerts, api, snapshot, workflow } = await setup();
        await workflow.scan('order');
        api.resolveBarcode.mockResolvedValueOnce({
            data: { id: snapshot.containers[0].id, type: 'container' },
            ok: true,
        });
        await workflow.scan('container');
        const recognition = deferred<ApiResult<ResolvedBarcode>>();
        const retrieval = deferred<ApiResult<ShipmentData>>();
        api.resolveBarcode.mockReturnValueOnce(recognition.promise);
        api.getOrder.mockReturnValueOnce(retrieval.promise);
        const attempt = workflow.scan('order');
        if (stage === 'retrieval') {
            recognition.resolve({ data: { id: snapshot.order.id, type: 'order' }, ok: true });
            await Promise.resolve();
        }
        workflow.dispose();
        const before = JSON.stringify([
            workflow.data,
            workflow.sourceFilter,
            workflow.actionHistory.entries,
            workflow.processingState,
            workflow.state,
        ]);
        if (stage === 'recognition') {
            recognition.resolve({ data: { id: snapshot.order.id, type: 'order' }, ok: true });
        } else {
            retrieval.resolve({ data: snapshot, ok: true });
        }
        await attempt;
        workflow.selectContainer(snapshot.containers[1].id);
        workflow.clearSourceFilter();
        expect(
            JSON.stringify([
                workflow.data,
                workflow.sourceFilter,
                workflow.actionHistory.entries,
                workflow.processingState,
                workflow.state,
            ])
        ).toBe(before);
        expect(api.getOrder).toHaveBeenCalledTimes(stage === 'recognition' ? 1 : 2);
        expect(alerts.publish).not.toHaveBeenCalled();
    }
);

it('derives remaining rows from the orchestrator filter and reacts to allocation changes without synchronization', async () => {
    const { api, snapshot, workflow } = await setup();
    await workflow.scan('order');
    const container = snapshot.containers[0];
    api.resolveBarcode.mockResolvedValueOnce({ data: { id: container.id, type: 'container' }, ok: true });
    const quantities: number[] = [];
    const stop = reaction(
        () => workflow.filteredRemainingLines.reduce((sum, line) => sum + line.remainingQuantity, 0),
        (quantity) => quantities.push(quantity)
    );
    await workflow.scan(container.scanBarcode);
    const total = workflow.filteredRemainingLines.reduce((sum, line) => sum + line.remainingQuantity, 0);
    const line = workflow.filteredRemainingLines[0];
    await workflow.createTransportPlace();
    workflow.dataStore.transferSourceLines([line.id], workflow.data!.transportPlaces[0].id);
    expect(workflow.filteredRemainingLines.some((item) => item.id === line.id)).toBe(false);
    expect(quantities).toEqual([total, total - line.remainingQuantity]);
    expect(workflow.sourceFilter).toEqual({ containerId: container.id, type: 'container' });
    expect('sourceFilter' in workflow.dataStore).toBe(false);
    workflow.clearSourceFilter();
    expect(workflow.filteredRemainingLines).toEqual(workflow.dataStore.remainingLinesForFilter(null));
    stop();
});

it('loads directly, blocks competing inputs and clears context on a repeated ID', async () => {
    const { api, snapshot, workflow } = await setup();
    await workflow.loadOrder(snapshot.order.id);
    workflow.selectContainer(snapshot.containers[0].id);
    await workflow.createTransportPlace();
    const pending = deferred<ApiResult<ShipmentData>>();
    api.getOrder.mockReturnValueOnce(pending.promise);
    const attempt = workflow.loadOrder(snapshot.order.id);
    expect(workflow.data).toBeNull();
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.activeTransportPlaceId).toBeNull();
    expect(workflow.state).toBe('LoadingOrder');
    expect(workflow.isProcessing).toBe(true);
    const historyLength = workflow.actionHistory.entries.length;
    await workflow.loadOrder('ignored');
    await workflow.scan('ignored');
    await workflow.createTransportPlace();
    await workflow.transferAllByFilter();
    workflow.selectContainer(snapshot.containers[0].id);
    workflow.clearSourceFilter();
    expect(workflow.actionHistory.entries).toHaveLength(historyLength);
    expect(api.getOrder).toHaveBeenCalledTimes(2);
    expect(api.resolveBarcode).not.toHaveBeenCalled();
    pending.resolve({ data: snapshot, ok: true });
    await attempt;
    expect(workflow.data).toEqual(snapshot);
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.isProcessing).toBe(false);

    expect('restore' in workflow.process).toBe(false);
});

it.each(['direct', 'scan'] as const)('uses common retrieval failure and recovery for %s loading', async (source) => {
    const { alerts, api, snapshot, workflow } = await setup();
    const failure = { code: 'offline', message: 'Не удалось загрузить заказ', ok: false } as const;
    api.getOrder.mockResolvedValueOnce(failure);
    if (source === 'direct') {
        await workflow.loadOrder(snapshot.order.id);
    } else {
        await workflow.scan('order');
    }
    expect(workflow.state).toBe('WaitingForOrder');
    expect(workflow.data).toBeNull();
    expect(workflow.isProcessing).toBe(false);
    expect(alerts.publish).toHaveBeenCalledExactlyOnceWith({
        code: failure.code,
        message: failure.message,
        type: 'error',
    });
    expect(workflow.actionHistory.entries.map((entry) => entry.type)).toEqual([
        ...(source === 'scan' ? ['barcode-scanned'] : []),
        'order-loading-requested',
        'order-loading-failed',
    ]);
    expect(api.getOrder).toHaveBeenCalledTimes(1);
    await workflow.scan('order');
    expect(workflow.source.state).toBe('Unfiltered');
});

it('keeps processing continuously busy between recognition and retrieval', async () => {
    const { api, snapshot, workflow } = await setup();
    const pending = deferred<ApiResult<ShipmentData>>();
    api.getOrder.mockReturnValueOnce(pending.promise);
    const busy: boolean[] = [];
    const stop = reaction(
        () => workflow.isProcessing,
        (value) => busy.push(value)
    );
    const attempt = workflow.scan('order');
    await Promise.resolve();
    expect(api.resolveBarcode.mock.invocationCallOrder[0]).toBeLessThan(api.getOrder.mock.invocationCallOrder[0]);
    expect(busy).toEqual([true]);
    pending.resolve({ data: snapshot, ok: true });
    await attempt;
    expect(busy).toEqual([true, false]);
    stop();
});

it.each(['success', 'failure'] as const)('ignores late direct %s and isolates the next session', async (outcome) => {
    const { alerts, api, snapshot, workflow } = await setup();
    const pending = deferred<ApiResult<ShipmentData>>();
    api.getOrder.mockReturnValueOnce(pending.promise);
    const attempt = workflow.loadOrder(snapshot.order.id);
    workflow.dispose();
    const before = JSON.stringify([
        workflow.state,
        workflow.data,
        workflow.actionHistory.entries,
        workflow.processingState,
    ]);
    const next = new ShipmentOrchestrator(api, alerts);
    await next.loadOrder(snapshot.order.id);
    pending.resolve(
        outcome === 'success' ? { data: snapshot, ok: true } : { code: 'offline', message: 'Ошибка', ok: false }
    );
    await attempt;
    await workflow.loadOrder(snapshot.order.id);
    expect(
        JSON.stringify([workflow.state, workflow.data, workflow.actionHistory.entries, workflow.processingState])
    ).toBe(before);
    expect(alerts.publish).not.toHaveBeenCalled();
    expect(next.source.state).toBe('Unfiltered');
    expect(api.getOrder).toHaveBeenCalledTimes(2);
});

it('hands recognized orders directly from recognition to loading without making input idle', async () => {
    const { workflow } = await setup();
    const phases: string[] = [];
    const stop = reaction(
        () => workflow.process.state,
        (phase) => phases.push(phase)
    );
    await workflow.scan('order');
    expect(phases).toEqual(['ResolvingBarcode', 'LoadingOrder', 'Ready']);
    expect(workflow.process.isReady).toBe(true);
    expect(workflow.isProcessing).toBe(false);
    stop();
});

it.each(['scan', 'click'] as const)(
    'selects a product by %s and resets without changing data or destination',
    async (input) => {
        const { api, snapshot, workflow } = await setup();
        await workflow.loadOrder(snapshot.order.id);
        await workflow.createTransportPlace();
        const productId = snapshot.products[0].id;
        const before = JSON.stringify(workflow.data);
        const destination = workflow.activeTransportPlaceId;
        api.createTransportPlace.mockClear();
        api.resolveBarcode.mockResolvedValue({ data: { id: productId, type: 'product' }, ok: true });

        if (input === 'scan') {
            await workflow.scan('product');
        } else {
            workflow.selectProduct(productId);
        }

        expect(api.resolveBarcode).toHaveBeenCalledTimes(input === 'scan' ? 1 : 0);
        expect(workflow.sourceFilter).toEqual({ productId, type: 'product' });
        expect(workflow.source.state).toBe('ProductFiltered');
        expect(workflow.selectedSourceLineId).toBeNull();
        expect(workflow.actionHistory.latestEvent?.type).toBe('product-selected');
        expect(JSON.stringify(workflow.data)).toBe(before);

        workflow.clearSourceFilter();
        expect(workflow.source.state).toBe('Unfiltered');
        expect(workflow.sourceFilter).toBeNull();
        expect(workflow.process.canScan).toBe(true);
        expect(workflow.activeTransportPlaceId).toBe(destination);
        expect(JSON.stringify(workflow.data)).toBe(before);
    }
);

it('rejects absent products and accepts known products with no remaining rows', async () => {
    const { alerts, api, snapshot, workflow } = await setup();
    snapshot.sourceLines = [];
    await workflow.loadOrder(snapshot.order.id);
    api.resolveBarcode.mockResolvedValue({ data: { id: 'absent', type: 'product' }, ok: true });
    await workflow.scan('foreign');
    expect(alerts.publish).toHaveBeenCalledWith(expect.objectContaining({ message: 'Товар отсутствует в заказе' }));
    expect(workflow.source.state).toBe('Unfiltered');
    expect(workflow.actionHistory.latestEvent?.type).toBe('source-scan-failed');
    workflow.selectProduct(snapshot.products[0].id);
    expect(workflow.source.state).toBe('ProductFiltered');
    expect(workflow.filteredRemainingLines).toEqual([]);
    workflow.clearSourceFilter();
    expect(workflow.source.state).toBe('Unfiltered');
});

it.each(['success', 'failure'] as const)(
    'blocks product clicks while busy and ignores late %s after disposal',
    async (outcome) => {
        const { alerts, api, snapshot, workflow } = await setup();
        await workflow.loadOrder(snapshot.order.id);
        const pending = deferred<ApiResult<ResolvedBarcode>>();
        api.resolveBarcode.mockReturnValue(pending.promise);
        const attempt = workflow.scan('product');
        const historyLength = workflow.actionHistory.entries.length;
        workflow.selectProduct(snapshot.products[0].id);
        workflow.clearSourceFilter();
        expect(workflow.actionHistory.entries).toHaveLength(historyLength);
        expect(workflow.sourceFilter).toBeNull();
        workflow.dispose();
        pending.resolve(
            outcome === 'success'
                ? { data: { id: snapshot.products[0].id, type: 'product' }, ok: true }
                : { code: 'offline', message: 'Ошибка', ok: false }
        );
        await attempt;
        workflow.selectProduct(snapshot.products[0].id);
        expect(workflow.actionHistory.entries).toHaveLength(historyLength);
        expect(workflow.sourceFilter).toBeNull();
        expect(alerts.publish).not.toHaveBeenCalled();
    }
);
