import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import type { TransportPlace } from '@/domain/shipment/types';
import { MockShipmentApi } from '@/features/shipment-api';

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
        resolveBarcode: vi.fn<ShipmentWorkflowApi['resolveBarcode']>((barcode) => adapter.resolveBarcode(barcode)),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: vi.fn<ShipmentWorkflowApi['transferContainer']>(() => adapter.transferContainer()),
        transferProduct: vi.fn<ShipmentWorkflowApi['transferProduct']>(() => adapter.transferProduct()),
    };
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.scan('O00001');
    return { alerts, api, workflow };
};

it('creates each manual place through the backend and activates the returned identity without moving goods', async () => {
    const { api, workflow } = await setup();
    expect(workflow.data?.transportPlaces).toEqual([]);
    expect(workflow.activeTransportPlaceId).toBeNull();
    await workflow.scan('C00001');
    const source = workflow.sourceFilter;
    await workflow.createTransportPlace();
    await workflow.createTransportPlace();
    expect(api.createTransportPlace).toHaveBeenCalledTimes(2);
    expect(api.createTransportPlace).toHaveBeenCalledWith('ORD-001');
    expect(workflow.data?.transportPlaces.map((place) => place.sequence)).toEqual([1, 2]);
    expect(workflow.activeTransportPlaceId).toBe(workflow.data?.transportPlaces[1].id);
    expect('activeTransportPlaceId' in workflow.dataStore).toBe(false);
    expect(workflow.dataStore.distributedUnits).toBe(0);
    expect(workflow.sourceFilter).toEqual(source);
    expect(workflow.source.state).toBe('ContainerFiltered');
    expect(workflow.processingState).toBe('Ready');
});

it.each(['scan', 'button'] as const)(
    'creates a destination then transfers all container remnants through %s',
    async (trigger) => {
        const { api, workflow } = await setup();
        await workflow.scan('C00001');
        const source = JSON.stringify(workflow.data?.sourceLines);
        const markings = JSON.stringify([workflow.data?.markingCodes, workflow.data?.aggregationCodes]);
        if (trigger === 'scan') {
            await workflow.scan('C00001');
        } else {
            await workflow.transferAllByFilter();
        }
        expect(api.createTransportPlace.mock.invocationCallOrder[0]).toBeLessThan(
            api.transferContainer.mock.invocationCallOrder[0]
        );
        expect(api.transferContainer).toHaveBeenCalledExactlyOnceWith();
        expect(workflow.dataStore.distributedUnits).toBe(15);
        expect(workflow.filteredRemainingLines).toEqual([]);
        expect(workflow.sourceFilter).toEqual({ containerId: 'C1', type: 'container' });
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.activeTransportPlaceId).toBe(workflow.data?.transportPlaces[0].id);
        expect(JSON.stringify(workflow.data?.sourceLines)).toBe(source);
        expect(JSON.stringify([workflow.data?.markingCodes, workflow.data?.aggregationCodes])).toBe(markings);
        expect(workflow.actionHistory.latestEvent).toMatchObject({
            title: 'Перемещено 15 шт.',
            type: 'container-transferred',
        });
    }
);

it('uses the active destination and only applies data after approval, including a partial remaining quantity', async () => {
    const { api, workflow } = await setup();
    await workflow.createTransportPlace();
    await workflow.scan('C00001');
    const destination = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ containerId: 'C1', kind: 'container', productId: 'P1' }, destination, 3);
    const pending = deferred<ApiCommandResult>();
    api.transferContainer.mockReturnValueOnce(pending.promise);
    const attempt = workflow.transferAllByFilter();
    await vi.waitFor(() => expect(api.transferContainer).toHaveBeenCalled());
    expect(workflow.state).toBe('Transferring');
    expect(workflow.dataStore.distributedUnits).toBe(3);
    pending.resolve({ ok: true });
    await attempt;
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(workflow.dataStore.distributedUnits).toBe(15);
    expect(workflow.data?.allocationLines.find((line) => line.sourceLineId === 'L1')?.quantity).toBe(10);
    expect(workflow.actionHistory.latestEvent?.title).toBe('Перемещено 12 шт.');
});

it('keeps a newly created empty place after rejection and retries into it without creating another', async () => {
    const { alerts, api, workflow } = await setup();
    await workflow.scan('C00001');
    api.transferContainer.mockResolvedValueOnce({ code: 'rejected', message: 'Перенос отклонён', ok: false });
    await workflow.transferAllByFilter();
    expect(workflow.dataStore.distributedUnits).toBe(0);
    const destination = workflow.activeTransportPlaceId;
    expect(destination).not.toBeNull();
    expect(workflow.source.state).toBe('ContainerFiltered');
    expect(workflow.sourceFilter).toEqual({ containerId: 'C1', type: 'container' });
    expect(alerts.publish).toHaveBeenCalledWith({ code: 'rejected', message: 'Перенос отклонён', type: 'error' });
    expect(workflow.actionHistory.latestEvent?.type).toBe('container-transfer-failed');
    await workflow.transferAllByFilter();
    expect(workflow.activeTransportPlaceId).toBe(destination);
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(workflow.dataStore.distributedUnits).toBe(15);
});

it.each(['manual', 'automatic'] as const)(
    'handles %s creation failure without changing allocations and allows retry',
    async (mode) => {
        const { alerts, api, workflow } = await setup();
        await workflow.scan('C00001');
        api.createTransportPlace.mockResolvedValueOnce({
            code: 'creation-failed',
            message: 'Ошибка создания',
            ok: false,
        });
        if (mode === 'manual') {
            await workflow.createTransportPlace();
        } else {
            await workflow.transferAllByFilter();
        }
        expect(workflow.data?.transportPlaces).toEqual([]);
        expect(workflow.activeTransportPlaceId).toBeNull();
        expect(api.transferContainer).not.toHaveBeenCalled();
        expect(workflow.source.state).toBe('ContainerFiltered');
        expect(workflow.isProcessing).toBe(false);
        expect(alerts.publish).toHaveBeenCalledTimes(1);
        await workflow.transferAllByFilter();
        expect(workflow.dataStore.distributedUnits).toBe(15);
    }
);

it.each([true, false])('asks the backend again for an empty container and follows success=%s', async (success) => {
    const { alerts, api, workflow } = await setup();
    await workflow.scan('C00001');
    await workflow.transferAllByFilter();
    const before = JSON.stringify(workflow.data);
    api.transferContainer.mockResolvedValueOnce(
        success ? { ok: true } : { code: 'empty', message: 'Контейнер уже распределен', ok: false }
    );
    await workflow.scan('C00001');
    expect(api.transferContainer).toHaveBeenCalledTimes(2);
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(workflow.data)).toBe(before);
    expect(workflow.source.state).toBe('ContainerFiltered');
    expect(workflow.isProcessing).toBe(false);
    expect(alerts.publish).toHaveBeenCalledTimes(success ? 0 : 1);
    expect(workflow.actionHistory.latestEvent?.type).toBe(
        success ? 'container-transferred' : 'container-transfer-failed'
    );
});

it('never dispatches container transfer for a product filter or absent filter', async () => {
    const { api, workflow } = await setup();
    await workflow.transferAllByFilter();
    workflow.selectProduct('P1');
    await workflow.transferAllByFilter();
    expect(api.transferContainer).not.toHaveBeenCalled();
    expect(api.transferProduct).toHaveBeenCalledTimes(1);
    expect(workflow.dataStore.distributedUnits).toBe(25);
});

it('blocks competing actions throughout creation and transfer without intermediate idle', async () => {
    const { api, workflow } = await setup();
    await workflow.scan('C00001');
    const created = await new MockShipmentApi().createTransportPlace('ORD-001');
    const creation = deferred<ApiResult<TransportPlace>>();
    const transfer = deferred<ApiCommandResult>();
    api.createTransportPlace.mockReturnValueOnce(creation.promise);
    api.transferContainer.mockReturnValueOnce(transfer.promise);
    const processing: string[] = [];
    const stop = reaction(
        () => workflow.processingState,
        (state) => processing.push(state)
    );
    const attempt = workflow.transferAllByFilter();
    expect(workflow.processingState).toBe('CreatingTransportPlace');
    const historyCount = workflow.actionHistory.entries.length;
    await workflow.scan('C00002');
    workflow.selectContainer('C2');
    await workflow.createTransportPlace();
    await workflow.transferAllByFilter();
    workflow.clearSourceFilter();
    expect(workflow.actionHistory.entries).toHaveLength(historyCount);
    expect(api.resolveBarcode).toHaveBeenCalledTimes(2);
    creation.resolve({ data: created, ok: true });
    await vi.waitFor(() => expect(api.transferContainer).toHaveBeenCalledTimes(1));
    expect(workflow.processingState).toBe('Transferring');
    await workflow.scan('O00001');
    await workflow.createTransportPlace();
    expect(api.createTransportPlace).toHaveBeenCalledTimes(1);
    transfer.resolve({ ok: true });
    await attempt;
    expect(processing).toEqual(['CreatingTransportPlace', 'Transferring', 'Ready']);
    stop();
});

it.each([
    ['creation', true],
    ['creation', false],
    ['transfer', true],
    ['transfer', false],
] as const)('ignores late %s responses after disposal with success=%s', async (stage, success) => {
    const { alerts, api, workflow } = await setup();
    await workflow.scan('C00001');
    const place = await new MockShipmentApi().createTransportPlace('ORD-001');
    const creation = deferred<ApiResult<TransportPlace>>();
    const transfer = deferred<ApiCommandResult>();
    api.createTransportPlace.mockReturnValueOnce(creation.promise);
    api.transferContainer.mockReturnValueOnce(transfer.promise);
    const attempt = workflow.transferAllByFilter();
    if (stage === 'transfer') {
        creation.resolve({ data: place, ok: true });
        await vi.waitFor(() => expect(api.transferContainer).toHaveBeenCalledTimes(1));
    }
    workflow.dispose();
    const before = JSON.stringify([workflow.data, workflow.activeTransportPlaceId, workflow.actionHistory.entries]);
    if (stage === 'creation') {
        creation.resolve(success ? { data: place, ok: true } : { code: 'late', message: 'Поздняя ошибка', ok: false });
    } else {
        transfer.resolve(success ? { ok: true } : { code: 'late', message: 'Поздняя ошибка', ok: false });
    }
    await attempt;
    expect(JSON.stringify([workflow.data, workflow.activeTransportPlaceId, workflow.actionHistory.entries])).toBe(
        before
    );
    expect(api.transferContainer).toHaveBeenCalledTimes(stage === 'creation' ? 0 : 1);
    expect(alerts.publish).not.toHaveBeenCalled();
});

it('clears destinations and active selection on another order scan', async () => {
    const { workflow } = await setup();
    await workflow.createTransportPlace();
    await workflow.scan('C00001');
    await workflow.transferAllByFilter();
    await workflow.scan('O00001');
    expect(workflow.activeTransportPlaceId).toBeNull();
    expect(workflow.sourceFilter).toBeNull();
    expect(workflow.data?.transportPlaces).toEqual([]);
    expect(workflow.dataStore.distributedUnits).toBe(0);
});
