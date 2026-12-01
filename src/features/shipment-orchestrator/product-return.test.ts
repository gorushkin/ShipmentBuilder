import { expect, it, vi } from 'vitest';

import { MockShipmentApi, type ShipmentApi } from '@/features/shipment-api';

import type { ApiCommandResult } from './api';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const setup = async () => {
    const api = new PseudoBackendAdapter();
    const approval = vi.spyOn(api, 'returnProduct');
    const creation = vi.spyOn(api, 'createTransportPlace');
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder('ORD-001');
    workflow.selectProduct('P1');
    await workflow.transferAllByFilter();
    creation.mockClear();

    return { alerts, api, approval, creation, workflow };
};

it('preserves approval outcomes and normalizes transport errors without changing backend data', async () => {
    const backend: ShipmentApi = new MockShipmentApi();
    const api = new PseudoBackendAdapter(backend);
    const before = await backend.getOrder('ORD-001');
    expect(await api.returnProduct()).toEqual({ ok: true });
    const failure = { code: 'denied', message: 'Запрещено', ok: false as const };
    vi.spyOn(backend, 'returnProduct').mockResolvedValueOnce(failure).mockRejectedValueOnce(new Error('private'));
    expect(await api.returnProduct()).toEqual(failure);
    expect(await api.returnProduct()).toEqual({
        code: 'product-return-failed',
        message: 'Не удалось вернуть товар',
        ok: false,
    });
    expect(await backend.getOrder('ORD-001')).toEqual(before);
});

it.each(['none', 'container', 'product', 'row'] as const)(
    'returns to the exact %s context and original sources',
    async (context) => {
        const { approval, creation, workflow } = await setup();
        const allocations = workflow.data!.allocationLines.map((line) => ({ ...line }));
        const sources = workflow.data!.sourceLines.map((line) => ({ ...line }));
        if (context === 'container' || context === 'row') {
            workflow.selectContainer('C1');
        }
        if (context === 'product') {
            workflow.selectProduct('P2');
        }
        if (context === 'row') {
            workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
        }
        const state = workflow.state;
        const filter = workflow.sourceFilter;
        const selected = workflow.selectedSourceLineId;
        const place = workflow.activeTransportPlaceId;
        workflow.selectDestinationProduct('P1');
        expect(workflow.state).toBe(state);
        await workflow.returnDestinationProductRow();
        expect(approval).toHaveBeenCalledExactlyOnceWith();
        expect(creation).not.toHaveBeenCalled();
        expect(workflow.data!.allocationLines).toEqual([]);
        expect(workflow.data!.sourceLines).toEqual(sources);
        for (const allocation of allocations) {
            const remaining = workflow.dataStore.remainingLines.find((line) => line.id === allocation.sourceLineId)!;
            expect(remaining.remainingQuantity).toBe(
                sources.find((line) => line.id === allocation.sourceLineId)!.quantity
            );
        }
        expect(workflow.state).toBe(state);
        expect(workflow.sourceFilter).toEqual(filter);
        expect(workflow.selectedSourceLineId).toBe(selected);
        expect(workflow.selectedDestinationProductId).toBeNull();
        expect(workflow.activeTransportPlaceId).toBe(place);
        expect(workflow.data!.transportPlaces).toHaveLength(1);
        expect(workflow.actionHistory.latestEvent).toMatchObject({
            type: 'product-returned',
        });
        expect(workflow.actionHistory.latestEvent?.description).toContain('25 шт.');
        expect(workflow.isProcessing).toBe(false);
    }
);

it('restores every original line and isolates other products and places', async () => {
    const { workflow } = await setup();
    const data = workflow.data!;
    const original = data.sourceLines.find((line) => line.productId === 'P1')!;
    const other = data.sourceLines.find((line) => line.productId !== 'P1')!;
    const place = data.transportPlaces[0];
    workflow.dataStore.setSnapshot({
        ...data,
        allocationLines: [
            ...data.allocationLines,
            { id: 'duplicate-allocation', quantity: 3, sourceLineId: 'duplicate', transportPlaceId: place.id },
            { id: 'other-allocation', quantity: 2, sourceLineId: original.id, transportPlaceId: 'other-place' },
            { id: 'other-product-allocation', quantity: 1, sourceLineId: other.id, transportPlaceId: place.id },
        ],
        sourceLines: [...data.sourceLines, { ...original, id: 'duplicate' }],
        transportPlaces: [...data.transportPlaces, { ...place, id: 'other-place', sequence: 2 }],
    });
    workflow.selectDestinationProduct('P1');
    await workflow.returnDestinationProductRow();
    expect(workflow.data!.allocationLines).toEqual([
        { id: 'other-allocation', quantity: 2, sourceLineId: original.id, transportPlaceId: 'other-place' },
        { id: 'other-product-allocation', quantity: 1, sourceLineId: other.id, transportPlaceId: place.id },
    ]);
    expect(workflow.dataStore.remainingLines.find((line) => line.id === 'duplicate')!.remainingQuantity).toBe(
        original.quantity
    );
});

it('preserves context on failure and permits explicit retry', async () => {
    const { alerts, approval, workflow } = await setup();
    workflow.selectDestinationProduct('P1');
    const before = JSON.stringify(workflow.data);
    approval.mockResolvedValueOnce({ code: 'denied', message: 'Отказ возврата', ok: false });
    await workflow.returnDestinationProductRow();
    expect(JSON.stringify(workflow.data)).toBe(before);
    expect(workflow.selectedDestinationProductId).toBe('P1');
    expect(alerts.publish).toHaveBeenCalledWith({ code: 'denied', message: 'Отказ возврата', type: 'error' });
    expect(workflow.actionHistory.latestEvent).toMatchObject({ type: 'product-return-failed' });
    await workflow.returnDestinationProductRow();
    expect(workflow.dataStore.distributedUnits).toBe(0);
});

it.each(['success', 'failure', 'dispose-success', 'dispose-failure'] as const)(
    'isolates pending requests and %s',
    async (outcome) => {
        const { alerts, api, approval, workflow } = await setup();
        const recognition = vi.spyOn(api, 'resolveBarcode');
        workflow.selectDestinationProduct('P1');
        let complete!: (result: ApiCommandResult) => void;
        approval.mockReturnValueOnce(
            new Promise((resolve) => {
                complete = resolve;
            })
        );
        const before = JSON.stringify(workflow.data);
        const attempt = workflow.returnDestinationProductRow();
        expect(workflow.state).toBe('Returning');
        expect(workflow.processingState).toBe('Returning');
        const entries = workflow.actionHistory.entries.length;
        await workflow.returnDestinationProductRow();
        await workflow.createTransportPlace();
        await workflow.transferAllByFilter();
        await workflow.transferSourceRow();
        await workflow.loadOrder('ORD-001');
        workflow.requestTransferQuantity();
        workflow.selectContainer('C2');
        workflow.selectProduct('P2');
        workflow.selectSourceRow('L1');
        workflow.selectDestinationProduct('P2');
        workflow.clearSourceFilter();
        await workflow.scan('C00001');
        expect(recognition).not.toHaveBeenCalled();
        expect(workflow.actionHistory.entries).toHaveLength(entries);
        expect(JSON.stringify(workflow.data)).toBe(before);
        if (outcome.startsWith('dispose')) {
            workflow.dispose();
        }
        complete(outcome.endsWith('failure') ? { code: 'fail', message: 'Отказ', ok: false } : { ok: true });
        await attempt;
        expect(approval).toHaveBeenCalledTimes(1);
        if (outcome.startsWith('dispose')) {
            expect(JSON.stringify(workflow.data)).toBe(before);
            expect(workflow.actionHistory.entries).toHaveLength(entries);
            expect(alerts.publish).not.toHaveBeenCalled();
        }
    }
);

it('blocks invalid selections and clears destination selection on creation and reload', async () => {
    const { approval, workflow } = await setup();
    await workflow.returnDestinationProductRow();
    workflow.selectDestinationProduct('missing');
    expect(workflow.canReturnDestinationProductRow).toBe(false);
    workflow.selectDestinationProduct('P1');
    await workflow.createTransportPlace();
    expect(workflow.selectedDestinationProductId).toBeNull();
    workflow.selectDestinationProduct('P1');
    expect(workflow.selectedDestinationProductId).toBeNull();
    await workflow.loadOrder('ORD-001');
    expect(workflow.canSelectDestinationProduct).toBe(false);
    workflow.selectDestinationProduct('P1');
    expect(workflow.selectedDestinationProductId).toBeNull();
    expect(approval).not.toHaveBeenCalled();
});
