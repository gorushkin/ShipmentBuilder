import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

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

const setup = async (mode: 'place' | 'all' = 'place') => {
    const api = new PseudoBackendAdapter();
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder('ORD-001');
    await workflow.createTransportPlace();
    const first = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L1' }, first, 4);
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L3' }, first, 6);
    await workflow.createTransportPlace();
    const second = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L3' }, second, 3);
    workflow.clearDestinationFilter();
    if (mode === 'place') {
        workflow.selectTransportPlace(first);
    } else {
        workflow.setDestinationMode('Products');
        workflow.activeTransportPlaceId = null;
    }
    workflow.selectContainer('C3');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    workflow.selectDestinationProduct('P1');
    const approval = vi.spyOn(api, 'returnProduct');

    return { alerts, api, approval, first, second, workflow };
};

const context = (workflow: ShipmentOrchestrator) => [
    workflow.source.state,
    workflow.sourceFilter,
    workflow.selectedSourceLineId,
    workflow.destination.state,
    workflow.activeTransportPlaceId,
    workflow.lastUnfilteredDestinationMode,
];

it.each(['place', 'all'] as const)(
    'preserves %s scope, exact origins, panels and product selection until exhaustion',
    async (mode) => {
        const { approval, second, workflow } = await setup(mode);
        const before = context(workflow);
        expect(workflow.canReturnQuantity).toBe(true);
        workflow.requestReturnQuantity();
        expect(workflow.quantityContext?.maximum).toBe(mode === 'place' ? 10 : 13);
        expect(workflow.stepInfo.title).toBe('Возврат количества');
        await workflow.confirmQuantity(5);
        expect(approval).toHaveBeenCalledExactlyOnceWith();
        expect(context(workflow)).toEqual(before);
        expect(workflow.selectedDestinationProductId).toBe('P1');
        expect(workflow.isQuantityDialogOpen).toBe(false);
        expect(workflow.state).toBe('Ready');
        expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L1')!.remainingQuantity).toBe(10);
        expect(workflow.dataStore.remainingLines.find((line) => line.id === 'L3')!.remainingQuantity).toBe(7);
        expect(workflow.dataStore.returnAvailable(second, 'P1')).toBe(3);
        workflow.requestReturnQuantity();
        await workflow.confirmReturnQuantity(mode === 'place' ? 5 : 8);
        expect(context(workflow)).toEqual(before);
        expect(workflow.selectedDestinationProductId).toBeNull();
        expect(workflow.data!.transportPlaces).toHaveLength(2);
        expect(workflow.dataStore.returnAvailable(second, 'P1')).toBe(mode === 'place' ? 3 : 0);
        expect(workflow.actionHistory.latestEvent?.description).toContain('L3');
    }
);

it('rejects invalid input, cancels without requests and rejects opening without visible selection', async () => {
    const { approval, workflow } = await setup('all');
    workflow.requestReturnQuantity();
    for (const quantity of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 14]) {
        await workflow.confirmQuantity(quantity);
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.quantityError).not.toBeNull();
    }
    workflow.cancelQuantity();
    expect(workflow.isQuantityDialogOpen).toBe(false);
    expect(workflow.selectedDestinationProductId).toBe('P1');
    workflow.setDestinationMode('TransportPlaces');
    workflow.requestReturnQuantity();
    expect(workflow.isQuantityDialogOpen).toBe(false);
    expect(approval).not.toHaveBeenCalled();
});

it('keeps quantities unchanged during approval, ignores competing input and retries rejection', async () => {
    const { alerts, api, approval, first, workflow } = await setup('all');
    const pending = deferred<ApiCommandResult>();
    approval.mockReturnValueOnce(pending.promise);
    const resolve = vi.spyOn(api, 'resolveBarcode');
    const states: string[] = [];
    const stop = reaction(
        () => workflow.state,
        (state) => states.push(state)
    );
    workflow.requestReturnQuantity();
    const data = JSON.stringify(workflow.data);
    const original = context(workflow);
    const operation = workflow.confirmQuantity(5);
    expect(workflow.state).toBe('Returning');
    expect(workflow.isQuantityDialogOpen).toBe(true);
    const history = workflow.actionHistory.entries.length;
    workflow.cancelQuantity();
    workflow.clearDestinationFilter();
    workflow.setDestinationMode('TransportPlaces');
    workflow.selectTransportPlace(first);
    workflow.selectProduct('P2');
    workflow.clearSourceFilter();
    workflow.selectDestinationProduct('P2');
    workflow.requestReturnQuantity();
    await workflow.confirmQuantity(5);
    await workflow.scan('O00001');
    await workflow.returnDestinationProductRow();
    await workflow.createTransportPlace();
    expect(approval).toHaveBeenCalledTimes(1);
    expect(resolve).not.toHaveBeenCalled();
    expect(workflow.actionHistory.entries).toHaveLength(history);
    expect(JSON.stringify(workflow.data)).toBe(data);
    pending.resolve({ code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(workflow.state).toBe('QuantityInput');
    expect(workflow.quantityError).toBe('Denied');
    expect(context(workflow)).toEqual(original);
    expect(alerts.publish).toHaveBeenCalledTimes(1);
    await workflow.confirmQuantity(5);
    expect(workflow.state).toBe('Ready');
    expect(states).toEqual(['QuantityInput', 'Returning', 'QuantityInput', 'Returning', 'Ready']);
    stop();
});

it('ignores scans while editing and keeps a local application failure fully recoverable', async () => {
    const { api, workflow } = await setup();
    workflow.requestReturnQuantity();
    const recognition = vi.spyOn(api, 'resolveBarcode');
    await workflow.scan('P00001');
    expect(recognition).not.toHaveBeenCalled();
    const pending = deferred<ApiCommandResult>();
    vi.spyOn(api, 'returnProduct').mockReturnValueOnce(pending.promise);
    const operation = workflow.confirmQuantity(5);
    // Simulate externally changed records while approval is pending.
    workflow.data!.allocationLines[0].quantity = 3;
    const original = JSON.stringify(workflow.data);
    pending.resolve({ ok: true });
    await operation;
    expect(JSON.stringify(workflow.data)).toBe(original);
    expect(workflow.state).toBe('QuantityInput');
    expect(workflow.isQuantityDialogOpen).toBe(true);
    expect(workflow.selectedDestinationProductId).toBe('P1');
    await workflow.confirmQuantity(5);
    expect(workflow.state).toBe('Ready');
});

it.each([true, false])('makes late approval ok=%s inert after dispose', async (ok) => {
    const { alerts, approval, workflow } = await setup();
    const pending = deferred<ApiCommandResult>();
    approval.mockReturnValueOnce(pending.promise);
    workflow.requestReturnQuantity();
    const operation = workflow.confirmQuantity(5);
    const before = JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)]);
    workflow.dispose();
    pending.resolve(ok ? { ok: true } : { code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(JSON.stringify([workflow.data, workflow.actionHistory.entries, context(workflow)])).toBe(before);
    expect(alerts.publish).not.toHaveBeenCalled();
});
