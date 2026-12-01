import { reaction } from 'mobx';
import { expect, it, vi } from 'vitest';

import { getDestinationRows } from '@/pages/shipment/distribution-workspace/table-projections';

import type { ApiCommandResult } from './api';
import { PseudoBackendAdapter } from './pseudo-backend-adapter';
import { ShipmentOrchestrator } from './shipment-orchestrator';

const setup = async () => {
    const api = new PseudoBackendAdapter();
    const workflow = new ShipmentOrchestrator(api, { publish: vi.fn() });
    await workflow.loadOrder('ORD-001');

    return { api, workflow };
};

it('selects empty places atomically and preserves the source and active destination on reset', async () => {
    const { api, workflow } = await setup();
    workflow.selectContainer('C1');
    workflow.selectSourceRow(workflow.filteredRemainingLines[0].id);
    await workflow.createTransportPlace();
    const first = workflow.activeTransportPlaceId!;
    await workflow.createTransportPlace();
    workflow.clearDestinationFilter();
    const left = [workflow.sourceFilter, workflow.selectedSourceLineId];
    const creation = vi.spyOn(api, 'createTransportPlace');
    const snapshots: unknown[] = [];
    const stop = reaction(
        () => [workflow.destination.state, workflow.activeTransportPlaceId],
        (value) => snapshots.push(value)
    );
    workflow.selectTransportPlace('missing');
    workflow.selectTransportPlace(first);
    expect(snapshots).toEqual([['TransportPlaceFiltered', first]]);
    expect([workflow.sourceFilter, workflow.selectedSourceLineId]).toEqual(left);
    expect(workflow.dataStore.distributedUnits).toBe(0);
    workflow.setDestinationMode('Products');
    expect(workflow.destination.isFiltered).toBe(true);
    workflow.clearDestinationFilter();
    expect(workflow.destination.state).toBe('TransportPlaces');
    expect(workflow.activeTransportPlaceId).toBe(first);
    expect(creation).not.toHaveBeenCalled();
    stop();
});

it('aggregates across places and selects a product absent from the active place without enabling return', async () => {
    const { api, workflow } = await setup();
    await workflow.createTransportPlace();
    const first = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L1' }, first, 4);
    await workflow.createTransportPlace();
    const second = workflow.activeTransportPlaceId!;
    workflow.dataStore.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L1' }, second, 3);
    const firstRows = getDestinationRows(workflow.dataStore, 'transport-place-products', first);
    const allRows = getDestinationRows(workflow.dataStore, 'transport-place-products', null);
    expect(firstRows).toMatchObject([{ id: 'P1', units: 4 }]);
    expect(allRows).toMatchObject([{ boxes: 0.7, id: 'P1', units: 7 }]);
    await workflow.createTransportPlace(); // Empty active place must not limit Products.
    workflow.clearDestinationFilter();
    workflow.setDestinationMode('Products');
    workflow.selectDestinationProduct('missing');
    expect(workflow.selectedDestinationProductId).toBeNull();
    workflow.selectDestinationProduct('P1');
    expect(workflow.selectedDestinationProductId).toBe('P1');
    expect(workflow.destination.state).toBe('Products');
    expect(workflow.canReturnDestinationProductRow).toBe(false);
    const approval = vi.spyOn(api, 'returnProduct');
    await workflow.returnDestinationProductRow();
    expect(approval).not.toHaveBeenCalled();
    expect(workflow.stepInfo.hint).toContain('количество');
    workflow.setDestinationMode('TransportPlaces');
    expect(workflow.selectedDestinationProductId).toBeNull();
    workflow.selectTransportPlace(first);
    workflow.selectDestinationProduct('P1');
    expect(workflow.canReturnDestinationProductRow).toBe(true);
    workflow.clearDestinationFilter();
    expect(workflow.selectedDestinationProductId).toBeNull();
    expect(workflow.activeTransportPlaceId).toBe(first);
    expect(getDestinationRows(workflow.dataStore, 'transport-places')).toHaveLength(3);
});

it('restores Products after repeated creation under a filter and preserves context on rejection', async () => {
    const { api, workflow } = await setup();
    workflow.setDestinationMode('Products');
    await workflow.createTransportPlace();
    await workflow.createTransportPlace();
    workflow.clearDestinationFilter();
    expect(workflow.destination.state).toBe('Products');
    vi.spyOn(api, 'createTransportPlace').mockResolvedValueOnce({ code: 'denied', message: 'Denied', ok: false });
    await workflow.createTransportPlace();
    expect(workflow.destination.state).toBe('Products');
});

it('keeps automatically created filter after approval failure without an intermediate Ready', async () => {
    const { api, workflow } = await setup();
    workflow.setDestinationMode('Products');
    workflow.selectProduct('P1');
    let finish!: (value: ApiCommandResult) => void;
    vi.spyOn(api, 'transferProduct').mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            })
    );
    const states: string[] = [];
    const stop = reaction(
        () => workflow.process.state,
        (state) => states.push(state)
    );
    const operation = workflow.transferAllByFilter();
    await vi.waitFor(() => expect(workflow.process.state).toBe('Transferring'));
    expect(workflow.destination.isFiltered).toBe(true);
    expect(states).not.toContain('Ready');
    finish({ code: 'denied', message: 'Denied', ok: false });
    await operation;
    expect(workflow.destination.isFiltered).toBe(true);
    expect(workflow.activeTransportPlaceId).not.toBeNull();
    workflow.clearDestinationFilter();
    expect(workflow.destination.state).toBe('Products');
    stop();
});

it.each(['quantity', 'preparing', 'request', 'disposed'] as const)(
    'ignores competing destination input in %s',
    async (phase) => {
        const { workflow } = await setup();
        await workflow.createTransportPlace();
        const place = workflow.activeTransportPlaceId!;
        workflow.dataStore.transferSourceLines(['L1'], place);
        workflow.selectDestinationProduct('P1');
        if (phase === 'quantity') {
            workflow.process.setQuantityInput();
        } else if (phase === 'preparing') {
            workflow.process.startPreparingTransfer();
        } else if (phase === 'request') {
            workflow.process.startReturn();
        } else {
            workflow.dispose();
        }
        const before = JSON.stringify([
            workflow.data,
            workflow.actionHistory.entries,
            workflow.destination.state,
            workflow.selectedDestinationProductId,
        ]);
        workflow.clearDestinationFilter();
        workflow.setDestinationMode('Products');
        workflow.selectTransportPlace(place);
        workflow.selectDestinationProduct('P2');
        expect(
            JSON.stringify([
                workflow.data,
                workflow.actionHistory.entries,
                workflow.destination.state,
                workflow.selectedDestinationProductId,
            ])
        ).toBe(before);
    }
);

it('clears destination before a failed reload and ignores late creation after dispose', async () => {
    const { api, workflow } = await setup();
    await workflow.createTransportPlace();
    vi.spyOn(api, 'getOrder').mockImplementationOnce(() => {
        expect(workflow.destination.state).toBe('TransportPlaces');
        expect(workflow.activeTransportPlaceId).toBeNull();
        return Promise.resolve({ code: 'denied', message: 'Denied', ok: false });
    });
    await workflow.loadOrder('other');
    expect(workflow.destination.state).toBe('TransportPlaces');
    expect(workflow.lastUnfilteredDestinationMode).toBe('TransportPlaces');
    const other = await setup();
    const created = await other.api.createTransportPlace('ORD-001');
    let finish!: (value: typeof created) => void;
    vi.spyOn(other.api, 'createTransportPlace').mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            })
    );
    const pending = other.workflow.createTransportPlace();
    other.workflow.dispose();
    finish(created);
    await pending;
    expect(other.workflow.destination.state).toBe('TransportPlaces');
    expect(other.workflow.activeTransportPlaceId).toBeNull();
});
