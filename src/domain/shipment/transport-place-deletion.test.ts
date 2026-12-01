import { expect, it } from 'vitest';

import { createDemoData } from './demo-data';
import { ShipmentDataStore } from './shipment-data-store';

const setup = () => {
    const data = createDemoData();
    const place = data.transportPlaces[0];
    data.transportPlaces.push({ ...place, id: 'other', sequence: 2 });
    data.sourceLines.push({ ...data.sourceLines[0], id: 'same-container' });
    data.allocationLines = [
        { id: 'a', quantity: 4, sourceLineId: 'L1', transportPlaceId: place.id },
        { id: 'b', quantity: 3, sourceLineId: 'L2', transportPlaceId: place.id },
        { id: 'c', quantity: 6, sourceLineId: 'L3', transportPlaceId: place.id },
        { id: 'd', quantity: 2, sourceLineId: 'same-container', transportPlaceId: place.id },
        { id: 'e', quantity: 1, sourceLineId: 'L1', transportPlaceId: 'other' },
    ];
    const store = new ShipmentDataStore();
    store.setSnapshot(data);

    return { place, store };
};

it('returns every product to its own source line and preserves other places and original totals', () => {
    const { place, store } = setup();
    const source = JSON.stringify(store.data!.sourceLines);
    const plan = store.planTransportPlaceDeletion(place.id);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    expect(plan.value.quantity).toBe(15);
    expect(plan.value.parts.map((part) => part.sourceLineId)).toEqual(['L1', 'L2', 'L3', 'same-container']);
    expect(store.applyTransportPlaceDeletion(plan.value).ok).toBe(true);
    expect(store.data!.allocationLines).toMatchObject([{ id: 'e', quantity: 1 }]);
    expect(store.remainingLines.find((line) => line.id === 'L1')!.remainingQuantity).toBe(9);
    expect(store.remainingLines.find((line) => line.id === 'L2')!.remainingQuantity).toBe(5);
    expect(store.remainingLines.find((line) => line.id === 'L3')!.remainingQuantity).toBe(15);
    expect(store.remainingLines.find((line) => line.id === 'same-container')!.remainingQuantity).toBe(10);
    expect(JSON.stringify(store.data!.sourceLines)).toBe(source);
    expect(store.hasTransportPlace(place.id)).toBe(false);
    expect(store.lastTransportPlaceId).toBe('other');

    expect(store.planTransportPlaceDeletion('missing')).toEqual({ code: 'transport-place-not-found', ok: false });
});

it.each(['changed', 'added', 'source'] as const)('rejects %s contents before any part is applied', (kind) => {
    const { place, store } = setup();
    const plan = store.planTransportPlaceDeletion(place.id);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    if (kind === 'changed') {
        store.data!.allocationLines[1].quantity = 2;
    }
    if (kind === 'added') {
        store.data!.allocationLines.push({ id: 'extra', quantity: 1, sourceLineId: 'L3', transportPlaceId: place.id });
    }
    if (kind === 'source') {
        store.data!.allocationLines[1].sourceLineId = 'missing';
    }
    const before = JSON.stringify(store.data);
    expect(store.applyTransportPlaceDeletion(plan.value).ok).toBe(false);
    expect(JSON.stringify(store.data)).toBe(before);
});

it('deletes empty places and validates an empty captured plan against newly added allocations', () => {
    const { place, store } = setup();
    store.data!.allocationLines = [];
    const plan = store.planTransportPlaceDeletion(place.id);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    store.data!.allocationLines.push({ id: 'new', quantity: 1, sourceLineId: 'L1', transportPlaceId: place.id });
    expect(store.applyTransportPlaceDeletion(plan.value).ok).toBe(false);
    expect(store.hasTransportPlace(place.id)).toBe(true);
    store.data!.allocationLines = [];
    expect(store.applyTransportPlaceDeletion(plan.value).ok).toBe(true);
    const last = store.planTransportPlaceDeletion('other');
    if (!last.ok) {
        throw new Error('Expected plan');
    }
    expect(store.applyTransportPlaceDeletion(last.value).ok).toBe(true);
    expect(store.lastTransportPlaceId).toBeNull();
});
