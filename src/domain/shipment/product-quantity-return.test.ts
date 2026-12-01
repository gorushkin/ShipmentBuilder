import { expect, it } from 'vitest';

import { createDemoData } from './demo-data';
import { ShipmentDataStore, type ProductReturnScope } from './shipment-data-store';

const setup = () => {
    const store = new ShipmentDataStore();
    const data = createDemoData();
    const first = data.transportPlaces[0].id;
    const second = 'second';
    data.transportPlaces.push({ ...data.transportPlaces[0], id: second, number: 'second', sequence: 2 });
    data.sourceLines.push({ ...data.sourceLines[0], id: 'same-container-line' });
    data.allocationLines = [
        { id: 'a', quantity: 4, sourceLineId: 'L1', transportPlaceId: first },
        { id: 'other', quantity: 2, sourceLineId: 'L2', transportPlaceId: first },
        { id: 'b', quantity: 6, sourceLineId: 'L3', transportPlaceId: second },
        { id: 'c', quantity: 2, sourceLineId: 'same-container-line', transportPlaceId: first },
    ];
    store.setSnapshot(data);

    return { first, second, store };
};

it('returns 4+1 across places to exact original lines in allocation order', () => {
    const { first, second, store } = setup();
    const sources = JSON.stringify(store.data!.sourceLines);
    const plan = store.planProductQuantityReturn({ kind: 'all-places', productId: 'P1' }, 5);
    expect(plan.ok).toBe(true);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    expect(plan.value.parts).toEqual([
        { allocationId: 'a', quantity: 4, sourceLineId: 'L1', transportPlaceId: first },
        { allocationId: 'b', quantity: 1, sourceLineId: 'L3', transportPlaceId: second },
    ]);
    expect(store.applyProductQuantityReturn(plan.value).ok).toBe(true);
    expect(store.returnQuantityAvailable({ kind: 'all-places', productId: 'P1' })).toBe(7);
    expect(store.remainingLines.find((line) => line.id === 'L1')!.remainingQuantity).toBe(10);
    expect(store.remainingLines.find((line) => line.id === 'L3')!.remainingQuantity).toBe(10);
    expect(store.data!.allocationLines.find((line) => line.id === 'other')!.quantity).toBe(2);
    expect(JSON.stringify(store.data!.sourceLines)).toBe(sources);
    expect(store.data!.transportPlaces).toHaveLength(2);
});

it('limits the plan to a place and keeps distinct source lines from the same container', () => {
    const { first, store } = setup();
    const plan = store.planProductQuantityReturn({ kind: 'place', productId: 'P1', transportPlaceId: first }, 6);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    expect(plan.value.parts.map((part) => part.sourceLineId)).toEqual(['L1', 'same-container-line']);
    expect(store.applyProductQuantityReturn(plan.value).ok).toBe(true);
    expect(store.data!.allocationLines.find((line) => line.id === 'b')!.quantity).toBe(6);
    expect(store.returnQuantityAvailable(plan.value.scope)).toBe(0);
});

it('retains merged record position when later transfers increase it', () => {
    const { first, store } = setup();
    store.transferScoped({ kind: 'line', productId: 'P1', sourceLineId: 'L1' }, first, 2);
    const plan = store.planProductQuantityReturn({ kind: 'all-places', productId: 'P1' }, 5);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    expect(plan.value.parts).toMatchObject([{ allocationId: 'a', quantity: 5 }]);
});

it.each([0, -1, 1.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, 13])(
    'rejects invalid quantity %s without mutation',
    (quantity) => {
        const { store } = setup();
        const before = JSON.stringify(store.data);
        expect(store.planProductQuantityReturn({ kind: 'all-places', productId: 'P1' }, quantity).ok).toBe(false);
        expect(JSON.stringify(store.data)).toBe(before);
    }
);

it('rejects a stale multi-part plan before changing any record', () => {
    const { store } = setup();
    const scope: ProductReturnScope = { kind: 'all-places', productId: 'P1' };
    const plan = store.planProductQuantityReturn(scope, 5);
    if (!plan.ok) {
        throw new Error('Expected plan');
    }
    store.data!.allocationLines.find((line) => line.id === 'b')!.sourceLineId = 'L2';
    const before = JSON.stringify(store.data);
    expect(store.applyProductQuantityReturn(plan.value).ok).toBe(false);
    expect(JSON.stringify(store.data)).toBe(before);
    expect(store.planProductQuantityReturn({ kind: 'place', productId: 'P1', transportPlaceId: 'missing' }, 1).ok).toBe(
        false
    );
});
