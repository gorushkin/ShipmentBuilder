import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import { classifyScannerInput } from './classify-scanner-input';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const setup = async () => {
    const api = new PseudoBackendAdapter();
    const alerts = { publish: vi.fn() };
    const workflow = new ShipmentOrchestrator(api, alerts);
    await workflow.loadOrder('ORD-001');
    return { alerts, api, workflow };
};

it.each(['O00001', 'C00001', 'P00001', 'unknown', '123', 'CMD:UNKNOWN'])(
    'classifies %s only as an entity barcode',
    async (barcode) => {
        const { api, workflow } = await setup();
        expect(classifyScannerInput(barcode)).toEqual({ barcode, type: 'entity-barcode' });
        const resolve = vi.spyOn(api, 'resolveBarcode');
        await workflow.scan(barcode);
        expect(resolve).toHaveBeenCalledExactlyOnceWith(barcode);
        expect(workflow.dataStore.distributedUnits).toBe(0);
    }
);

it.each(['none', 'container', 'product', 'selected'] as const)(
    'warns before clearing %s context and loading any recognized order',
    async (mode) => {
        const { api, workflow } = await setup();
        if (mode === 'container') {
            workflow.selectContainer('C1');
        } else if (mode !== 'none') {
            workflow.selectProduct('P1');
            if (mode !== 'product') {
                workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
            }
        }
        const snapshot = workflow.data!;
        vi.spyOn(api, 'resolveBarcode').mockResolvedValueOnce({ data: { id: 'other-order', type: 'order' }, ok: true });
        const order: string[] = [];
        const log = vi.spyOn(console, 'log').mockImplementation(() => {
            expect(workflow.data).toBe(snapshot);
            order.push('warning');
        });
        const getOrder = vi.spyOn(api, 'getOrder').mockImplementation((id) => {
            expect(workflow.data).toBeNull();
            expect(workflow.source.state).toBe('Unfiltered');
            expect(workflow.sourceFilter).toBeNull();
            expect(workflow.selectedSourceLineId).toBeNull();
            expect(workflow.selectedDestinationProductId).toBeNull();
            expect(workflow.activeTransportPlaceId).toBeNull();
            expect(workflow.isQuantityDialogOpen).toBe(false);
            order.push(id);
            return Promise.resolve({ data: { ...snapshot, order: { ...snapshot.order, id } }, ok: true });
        });
        await workflow.scan('other');
        expect(order).toEqual(['warning', 'other-order']);
        expect(getOrder).toHaveBeenCalledExactlyOnceWith('other-order');
        expect(workflow.state).toBe('Ready');
        log.mockRestore();
    }
);

it.each(['O00001', 'C00001', 'P00001', 'unknown', '123', 'CMD:UNKNOWN'])(
    'ignores %s during quantity input',
    async (barcode) => {
        const { alerts, api, workflow } = await setup();
        workflow.selectContainer('C1');
        workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
        workflow.requestTransferQuantity();
        const resolve = vi.spyOn(api, 'resolveBarcode');
        const getOrder = vi.spyOn(api, 'getOrder');
        const before = JSON.stringify(workflow.data);
        const history = workflow.actionHistory.entries.length;
        await workflow.scan(barcode);
        expect(workflow.state).toBe('QuantityInput');
        expect(workflow.isProcessing).toBe(false);
        expect(workflow.actionHistory.entries).toHaveLength(history);
        expect(JSON.stringify(workflow.data)).toBe(before);
        expect(resolve).not.toHaveBeenCalled();
        expect(getOrder).not.toHaveBeenCalled();
        expect(alerts.publish).not.toHaveBeenCalled();
        workflow.cancelTransferQuantity();
        expect(workflow.state).toBe('Ready');
    }
);

it('exposes coherent source state and filter and keeps them independent of pending approval', async () => {
    const { api, workflow } = await setup();
    const observed: string[] = [];
    const stop = reaction(
        () => [workflow.source.state, workflow.sourceFilter?.type],
        ([state, filter]) => observed.push(`${state}:${filter ?? 'none'}`)
    );
    workflow.selectContainer('C1');
    workflow.selectContainer('C2');
    workflow.clearSourceFilter();
    workflow.selectProduct('P1');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    let complete!: () => void;
    vi.spyOn(api, 'transferProduct').mockReturnValueOnce(
        new Promise((resolve) => {
            complete = () => resolve({ ok: true });
        })
    );
    const attempt = workflow.transferSourceRow();
    await vi.waitFor(() => expect(workflow.state).toBe('Transferring'));
    expect(workflow.source.state).toBe('ProductFiltered');
    expect(workflow.selectedSourceLineId).not.toBeNull();
    complete();
    await attempt;
    expect(observed).toEqual([
        'ContainerFiltered:container',
        'ContainerFiltered:container',
        'Unfiltered:none',
        'ProductFiltered:product',
    ]);
    expect(workflow.selectedSourceLineId).toBeNull();
    stop();
});

it('does not warn about reset when the first recognized order has no previous snapshot', async () => {
    const api = new PseudoBackendAdapter();
    const workflow = new ShipmentOrchestrator(api, { publish: vi.fn() });
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await workflow.scan('O00001');
    expect(log).not.toHaveBeenCalled();
    expect(workflow.state).toBe('Ready');
    expect(workflow.source.state).toBe('Unfiltered');
    log.mockRestore();
});
