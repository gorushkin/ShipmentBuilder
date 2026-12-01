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

it.each([true, false])('returns all products with selection=%s and preserves both panel contexts', async (selected) => {
    const { api, first, second, workflow } = await setup();
    if (selected) {
        workflow.selectDestinationProduct('P1');
    }
    const before = context(workflow);
    const approval = vi.spyOn(api, 'returnTransportPlace');
    const product = vi.spyOn(api, 'returnProduct');
    expect(workflow.canReturnTransportPlaceContents).toBe(true);
    if (!selected) {
        expect(workflow.stepInfo.hint).toContain('всё содержимое ТМ');
    }
    await workflow.returnTransportPlaceContents();
    expect(approval).toHaveBeenCalledExactlyOnceWith();
    expect(product).not.toHaveBeenCalled();
    expect(context(workflow)).toEqual(before);
    expect(workflow.selectedDestinationProductId).toBeNull();
    expect(workflow.dataStore.returnAvailable(first)).toBe(0);
    expect(workflow.dataStore.returnAvailable(second, 'P1')).toBe(3);
    expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L1')!.remainingQuantity).toBe(10);
    expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L2')!.remainingQuantity).toBe(5);
    expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L3')!.remainingQuantity).toBe(12);
    expect(workflow.actionHistory.latestEvent?.type).toBe('transport-place-returned');
    expect(workflow.actionHistory.latestEvent?.title).toContain('15 шт.');
    await workflow.returnTransportPlaceContents();
    expect(approval).toHaveBeenCalledTimes(1);
});

it.each(['places', 'products', 'missing', 'quantity', 'disposed'] as const)(
    'ignores unavailable %s command without effects',
    async (mode) => {
        const { api, workflow } = await setup();
        if (mode === 'places' || mode === 'products') {
            workflow.clearDestinationFilter();
            workflow.setDestinationMode(mode === 'places' ? 'TransportPlaces' : 'Products');
        }
        if (mode === 'missing') {
            workflow.activeTransportPlaceId = 'missing';
        }
        if (mode === 'quantity') {
            workflow.requestTransferQuantity();
        }
        if (mode === 'disposed') {
            workflow.dispose();
        }
        const before = JSON.stringify([workflow.data, context(workflow), workflow.actionHistory.entries]);
        const approval = vi.spyOn(api, 'returnTransportPlace');
        expect(workflow.canReturnTransportPlaceContents).toBe(false);
        await workflow.returnTransportPlaceContents();
        expect(approval).not.toHaveBeenCalled();
        expect(JSON.stringify([workflow.data, context(workflow), workflow.actionHistory.entries])).toBe(before);
    }
);

it('blocks competing actions while pending and preserves context and selection for failure and retry', async () => {
    const { alerts, api, first, workflow } = await setup();
    workflow.selectDestinationProduct('P1');
    const before = JSON.stringify([workflow.data, context(workflow)]);
    const pending = deferred<ApiCommandResult>();
    const approval = vi.spyOn(api, 'returnTransportPlace').mockReturnValueOnce(pending.promise);
    const recognition = vi.spyOn(api, 'resolveBarcode');
    const operation = workflow.returnTransportPlaceContents();
    expect(workflow.state).toBe('Returning');
    expect(workflow.stepInfo.title).toBe('Возврат всего содержимого ТМ');
    const history = workflow.actionHistory.entries.length;
    await workflow.returnTransportPlaceContents();
    await workflow.returnDestinationProductRow();
    await workflow.createTransportPlace();
    await workflow.transferSourceRow();
    await workflow.scan('O00001');
    workflow.clearDestinationFilter();
    workflow.clearSourceFilter();
    workflow.setDestinationMode('Products');
    workflow.selectTransportPlace(first);
    workflow.selectDestinationProduct('P2');
    workflow.requestReturnQuantity();
    expect(approval).toHaveBeenCalledTimes(1);
    expect(recognition).not.toHaveBeenCalled();
    expect(workflow.actionHistory.entries).toHaveLength(history);
    expect(JSON.stringify([workflow.data, context(workflow)])).toBe(before);
    pending.resolve({ code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(workflow.state).toBe('Ready');
    expect(workflow.selectedDestinationProductId).toBe('P1');
    expect(alerts.publish).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([workflow.data, context(workflow)])).toBe(before);
    await workflow.returnTransportPlaceContents();
    expect(workflow.dataStore.returnAvailable(first)).toBe(0);
});

it('rejects inconsistent preparation without a request and rejects stale approval without partial application', async () => {
    const { api, workflow } = await setup();
    const approval = vi.spyOn(api, 'returnTransportPlace');
    workflow.data!.allocationLines[0].sourceLineId = 'missing';
    await workflow.returnTransportPlaceContents();
    expect(approval).not.toHaveBeenCalled();
    workflow.data!.allocationLines[0].sourceLineId = 'L1';
    const pending = deferred<ApiCommandResult>();
    approval.mockReturnValueOnce(pending.promise);
    const operation = workflow.returnTransportPlaceContents();
    workflow.data!.allocationLines[1].quantity = 1;
    const data = JSON.stringify(workflow.data);
    pending.resolve({ ok: true });
    await operation;
    expect(workflow.state).toBe('Ready');
    expect(JSON.stringify(workflow.data)).toBe(data);
});

it.each([true, false])('ignores late whole-place result ok=%s after dispose', async (ok) => {
    const { alerts, api, workflow } = await setup();
    const pending = deferred<ApiCommandResult>();
    vi.spyOn(api, 'returnTransportPlace').mockReturnValueOnce(pending.promise);
    const operation = workflow.returnTransportPlaceContents();
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)]);
    workflow.dispose();
    pending.resolve(ok ? { ok: true } : { code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)])).toBe(before);
    expect(alerts.publish).not.toHaveBeenCalled();
});

it('provides independent asynchronous approval and normalizes backend failure without snapshot mutation', async () => {
    const backend: ShipmentApi = new MockShipmentApi();
    const api = new PseudoBackendAdapter(backend);
    const before = await backend.getOrder('ORD-001');
    expect(await api.returnTransportPlace()).toEqual({ ok: true });
    const failure = { code: 'denied', message: 'Denied', ok: false as const };
    vi.spyOn(backend, 'returnTransportPlace')
        .mockResolvedValueOnce(failure)
        .mockRejectedValueOnce(new Error('private'));
    expect(await api.returnTransportPlace()).toEqual(failure);
    expect(await api.returnTransportPlace()).toEqual({
        code: 'transport-place-return-failed',
        message: 'Не удалось вернуть содержимое ТМ',
        ok: false,
    });
    expect(await backend.getOrder('ORD-001')).toEqual(before);
});
