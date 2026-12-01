import { expect, it, vi } from 'vitest';

import { MockShipmentApi, type ShipmentApi } from '@/features/shipment-api';

import type { ApiCommandResult } from './api';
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
    const first = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L1' }, first, 4);
    workflow.dataStore.transferSourceLines(['L2'], first);
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L3' }, first, 6);
    await workflow.createTransportPlace();
    const second = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L3' }, second, 3);
    workflow.clearDestinationFilter();
    workflow.selectTransportPlace(first);
    workflow.selectContainer('C3');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);

    return { alerts, api, first, second, workflow };
};

const context = (workflow: ShipmentOrchestrator) => [
    workflow.source.state,
    workflow.sourceFilter,
    workflow.selectedSourceLineId,
    workflow.destination.state,
    workflow.activeTransportPlaceId,
    workflow.lastUnfilteredDestinationMode,
];

it.each(['TransportPlaces', 'Products', 'TransportPlaceFiltered'] as const)(
    'deletes from %s and preserves source context',
    async (mode) => {
        const { api, first, second, workflow } = await setup();
        if (mode !== 'TransportPlaceFiltered') {
            workflow.clearDestinationFilter();
            workflow.setDestinationMode(mode);
        }
        workflow.selectDestinationProduct('P1');
        const source = context(workflow).slice(0, 3);
        const approval = vi.spyOn(api, 'deleteTransportPlace');
        const returnApproval = vi.spyOn(api, 'returnTransportPlace');
        const data = JSON.stringify(workflow.data);
        await workflow.requestDeleteTransportPlace();
        expect(workflow.state).toBe('DeleteConfirmation');
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.stepInfo.title).toBe('Подтверждение удаления ТМ');
        expect(workflow.deleteConfirmation?.number).toBe('ТМ-001');
        expect(JSON.stringify(workflow.data)).toBe(data);
        expect(approval).not.toHaveBeenCalled();
        workflow.cancelDeleteTransportPlace();
        expect(workflow.state).toBe('Ready');
        expect(JSON.stringify(workflow.data)).toBe(data);
        await workflow.requestDeleteTransportPlace();
        await workflow.confirmDeleteTransportPlace();
        expect(approval).toHaveBeenCalledExactlyOnceWith();
        expect(returnApproval).not.toHaveBeenCalled();
        expect(workflow.dataStore.hasTransportPlace(first)).toBe(false);
        expect(workflow.dataStore.returnAvailable(second, 'P1')).toBe(3);
        expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L1')!.remainingQuantity).toBe(10);
        expect(workflow.destination.state).toBe('TransportPlaces');
        expect(workflow.lastUnfilteredDestinationMode).toBe('TransportPlaces');
        expect(workflow.activeTransportPlaceId).toBe(second);
        expect(workflow.selectedDestinationProductId).toBeNull();
        expect(context(workflow).slice(0, 3)).toEqual(source);
        expect(workflow.actionHistory.latestEvent?.type).toBe('transport-place-deleted');
        expect(workflow.actionHistory.latestEvent?.description).toContain('15 шт.');
    }
);

it('deletes the last empty place immediately and auto-creates on the next transfer', async () => {
    const api = new PseudoBackendAdapter();
    const workflow = new ShipmentOrchestrator(api, { publish: vi.fn() });
    await workflow.loadOrder('ORD-001');
    await workflow.createTransportPlace();
    const approval = vi.spyOn(api, 'deleteTransportPlace');
    await workflow.requestDeleteTransportPlace();
    expect(approval).toHaveBeenCalledExactlyOnceWith();
    expect(workflow.deleteConfirmation).toBeNull();
    expect(workflow.activeTransportPlaceId).toBeNull();
    expect(workflow.data!.transportPlaces).toHaveLength(0);
    expect(workflow.destination.state).toBe('TransportPlaces');
    workflow.selectContainer('C1');
    await workflow.transferAllByFilter();
    expect(workflow.activeTransportPlaceId).toBe('ORD-001-TP-002');
    expect(workflow.dataStore.distributedUnits).toBe(15);
});

it('isolates confirmation and pending approval, preserves failure context and supports explicit retry', async () => {
    const { alerts, api, first, workflow } = await setup();
    workflow.selectDestinationProduct('P1');
    const before = JSON.stringify([workflow.data, context(workflow)]);
    const pending = deferred<ApiCommandResult>();
    const approval = vi.spyOn(api, 'deleteTransportPlace').mockReturnValueOnce(pending.promise);
    const recognition = vi.spyOn(api, 'resolveBarcode');
    await workflow.requestDeleteTransportPlace();
    const history = workflow.actionHistory.entries.length;
    const compete = async () => {
        await workflow.requestDeleteTransportPlace();
        await workflow.returnTransportPlaceContents();
        await workflow.returnDestinationProductRow();
        await workflow.createTransportPlace();
        await workflow.transferSourceRow();
        await workflow.loadOrder('ORD-001');
        await workflow.scan('O00001');
        workflow.clearSourceFilter();
        workflow.clearDestinationFilter();
        workflow.setDestinationMode('Products');
        workflow.selectTransportPlace(first);
        workflow.selectDestinationProduct('P2');
        workflow.requestReturnQuantity();
        workflow.requestTransferQuantity();
    };
    await compete();
    expect(workflow.actionHistory.entries).toHaveLength(history);
    expect(approval).not.toHaveBeenCalled();
    const operation = workflow.confirmDeleteTransportPlace();
    expect(workflow.state).toBe('DeletingTransportPlace');
    expect(workflow.isProcessing).toBe(true);
    expect(workflow.stepInfo.title).toBe('Удаление транспортного места');
    const pendingHistory = workflow.actionHistory.entries.length;
    await compete();
    await workflow.confirmDeleteTransportPlace();
    workflow.cancelDeleteTransportPlace();
    expect(workflow.actionHistory.entries).toHaveLength(pendingHistory);
    expect(recognition).not.toHaveBeenCalled();
    expect(approval).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([workflow.data, context(workflow)])).toBe(before);
    pending.resolve({ code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(workflow.state).toBe('Ready');
    expect(workflow.selectedDestinationProductId).toBe('P1');
    expect(JSON.stringify([workflow.data, context(workflow)])).toBe(before);
    expect(alerts.publish).toHaveBeenCalledTimes(1);
    await workflow.requestDeleteTransportPlace();
    await workflow.confirmDeleteTransportPlace();
    expect(workflow.dataStore.hasTransportPlace(first)).toBe(false);
});

it('rejects invalid preparation and stale captured contents without partial changes', async () => {
    const { api, workflow } = await setup();
    const approval = vi.spyOn(api, 'deleteTransportPlace');
    workflow.data!.allocationLines[0].sourceLineId = 'missing';
    await workflow.requestDeleteTransportPlace();
    expect(approval).not.toHaveBeenCalled();
    workflow.data!.allocationLines[0].sourceLineId = 'L1';
    await workflow.requestDeleteTransportPlace();
    const pending = deferred<ApiCommandResult>();
    approval.mockReturnValueOnce(pending.promise);
    const operation = workflow.confirmDeleteTransportPlace();
    workflow.data!.allocationLines[1].quantity = 1;
    const before = JSON.stringify(workflow.data);
    pending.resolve({ ok: true });
    await operation;
    expect(workflow.state).toBe('Ready');
    expect(JSON.stringify(workflow.data)).toBe(before);
    expect(workflow.actionHistory.latestEvent?.type).toBe('transport-place-deletion-failed');
});

it.each([true, false])('ignores late deletion outcome ok=%s', async (ok) => {
    const { alerts, api, workflow } = await setup();
    await workflow.requestDeleteTransportPlace();
    const pending = deferred<ApiCommandResult>();
    vi.spyOn(api, 'deleteTransportPlace').mockReturnValueOnce(pending.promise);
    const operation = workflow.confirmDeleteTransportPlace();
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)]);
    workflow.dispose();
    pending.resolve(ok ? { ok: true } : { code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)])).toBe(before);
    expect(alerts.publish).not.toHaveBeenCalled();
});

it.each(['missing', 'quantity', 'disposed'] as const)('ignores unavailable %s deletion', async (kind) => {
    const { api, workflow } = await setup();
    if (kind === 'missing') {
        workflow.activeTransportPlaceId = 'missing';
    }
    if (kind === 'quantity') {
        workflow.requestTransferQuantity();
    }
    if (kind === 'disposed') {
        workflow.dispose();
    }
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)]);
    const approval = vi.spyOn(api, 'deleteTransportPlace');
    await workflow.requestDeleteTransportPlace();
    await workflow.confirmDeleteTransportPlace();
    workflow.cancelDeleteTransportPlace();
    expect(approval).not.toHaveBeenCalled();
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)])).toBe(before);
});

it('normalizes deletion approval and transport failure without persisting snapshot changes', async () => {
    const backend: ShipmentApi = new MockShipmentApi();
    const api = new PseudoBackendAdapter(backend);
    const before = await backend.getOrder('ORD-001');
    expect(await api.deleteTransportPlace()).toEqual({ ok: true });
    const failure = { code: 'denied', message: 'Denied', ok: false as const };
    vi.spyOn(backend, 'deleteTransportPlace')
        .mockResolvedValueOnce(failure)
        .mockRejectedValueOnce(new Error('private'));
    expect(await api.deleteTransportPlace()).toEqual(failure);
    expect(await api.deleteTransportPlace()).toEqual({
        code: 'transport-place-deletion-failed',
        message: 'Не удалось удалить ТМ',
        ok: false,
    });
    expect(await backend.getOrder('ORD-001')).toEqual(before);
});
