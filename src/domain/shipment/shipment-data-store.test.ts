import { describe, expect, it } from 'vitest';

import { createDemoData } from './demo-data';
import { ShipmentDataStore } from './shipment-data-store';

describe('ShipmentDataStore', () => {
    it('returns deleted place contents without changing other allocations or source identities', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        const first = 'ORD-001-TP-001';
        const created = store.addTransportPlace({
            ...createDemoData().transportPlaces[0],
            id: 'external-id',
            number: 'BACKEND-42',
            sequence: 42,
        });
        if (!created.ok) throw new Error('Creation failed');
        const second = created.value.id;
        store.transferSourceLines(['L1'], first);
        store.transferSourceLines(['L2'], second);
        const source = JSON.stringify(store.data?.sourceLines);
        const markings = JSON.stringify(store.data?.markingCodes);
        expect(store.deleteTransportPlace(second).ok).toBe(true);
        expect(store.distributedUnits).toBe(10);
        expect(store.data?.allocationLines.every((line) => line.transportPlaceId === first)).toBe(true);
        expect(store.remainingLines.find((line) => line.id === 'L2')?.remainingQuantity).toBe(5);
        expect(JSON.stringify(store.data?.sourceLines)).toBe(source);
        expect(JSON.stringify(store.data?.markingCodes)).toBe(markings);
        const before = JSON.stringify(store.data);
        expect(store.deleteTransportPlace(second).ok).toBe(false);
        expect(JSON.stringify(store.data)).toBe(before);
    });

    it('accepts backend place identity without owning destination selection', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        const place = { ...createDemoData().transportPlaces[0], id: 'backend-id', number: 'BACKEND-42', sequence: 42 };
        expect(store.addTransportPlace(place)).toEqual({ ok: true, value: place });
        expect(store.data?.transportPlaces.at(-1)).toEqual(place);
        expect('activeTransportPlaceId' in store).toBe(false);
        store.addTransportPlace(place);
        expect(store.data?.transportPlaces.filter((item) => item.id === place.id)).toHaveLength(1);
    });

    it('rejects an invalid batch atomically and keeps source identity on a valid batch', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        const source = JSON.stringify(store.data?.sourceLines);
        expect(store.transferSourceLines(['L1', 'missing'], 'ORD-001-TP-001').ok).toBe(false);
        expect(store.distributedUnits).toBe(0);
        expect(store.transferSourceLines(['L1', 'L2'], 'ORD-001-TP-001')).toMatchObject({
            ok: true,
            value: { quantity: 15, sourceLineIds: ['L1', 'L2'] },
        });
        expect(JSON.stringify(store.data?.sourceLines)).toBe(source);
    });
    it('rejects invalid scoped quantities without spilling into other containers', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        for (const quantity of [0, -1, 1.5, NaN, Infinity, 11]) {
            expect(
                store.transferScoped(
                    { containerId: 'C1', kind: 'container', productId: 'P1' },
                    'ORD-001-TP-001',
                    quantity
                ).ok
            ).toBe(false);
        }
        expect(store.distributedUnits).toBe(0);
    });
    it('isolates a snapshot and resets context when it is replaced', () => {
        const store = new ShipmentDataStore();
        const first = createDemoData();
        store.setSnapshot(first);
        first.sourceLines[0].quantity = 1;
        store.setSnapshot(createDemoData());
        expect(store.remainingLines[0].quantity).toBe(10);
    });
    it('transfers the first remaining source line for a product in snapshot order', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        expect(store.transferNextProductLine({ productId: 'P1', transportPlaceId: 'ORD-001-TP-001' })).toMatchObject({
            ok: true,
            value: { sourceLineIds: ['L1'] },
        });
        expect(store.remainingLines.find((x) => x.id === 'L1')?.remainingQuantity).toBe(0);
        expect(store.remainingLines.find((x) => x.id === 'L3')?.remainingQuantity).toBe(15);
    });
    it('accepts an approved missing product as a no-op', () => {
        const store = new ShipmentDataStore();
        store.setSnapshot(createDemoData());
        expect(
            store.transferProductFromContainer({
                containerId: 'C1',
                productId: 'P4',
                transportPlaceId: 'ORD-001-TP-001',
            })
        ).toEqual({ ok: true, value: { quantity: 0, sourceLineIds: [], transportPlaceId: 'ORD-001-TP-001' } });
        expect(store.distributedUnits).toBe(0);
    });
});

it('clears the complete session snapshot and selection', () => {
    const store = new ShipmentDataStore();
    const snapshot = createDemoData();
    store.setSnapshot(snapshot);
    store.clearSnapshot();
    expect(store.data).toBeNull();
    expect(store.remainingLines).toEqual([]);
    expect(store.distributedUnits).toBe(0);
    store.setSnapshot({ ...snapshot, transportPlaces: [] });
    expect(store.data?.transportPlaces).toEqual([]);
});

it('applies an approved container remainder and treats an empty remainder as a successful no-op', () => {
    const store = new ShipmentDataStore();
    store.setSnapshot(createDemoData());
    const placeId = 'ORD-001-TP-001';
    const source = JSON.stringify(store.data?.sourceLines);
    store.transferScoped({ containerId: 'C1', kind: 'container', productId: 'P1' }, placeId, 3);
    expect(store.transferContainer({ containerId: 'C1', transportPlaceId: placeId })).toMatchObject({
        ok: true,
        value: { quantity: 12 },
    });
    const allocations = JSON.stringify(store.data?.allocationLines);
    expect(store.transferContainer({ containerId: 'C1', transportPlaceId: placeId })).toMatchObject({
        ok: true,
        value: { quantity: 0, sourceLineIds: [] },
    });
    expect(JSON.stringify(store.data?.allocationLines)).toBe(allocations);
    expect(JSON.stringify(store.data?.sourceLines)).toBe(source);
    expect(store.productsForTransportPlace(placeId)).toEqual([
        { productId: 'P1', quantity: 10 },
        { productId: 'P2', quantity: 5 },
    ]);
});

it('transfers every matching container product remnant and preserves rows of other products and containers', () => {
    const store = new ShipmentDataStore();
    const snapshot = createDemoData();
    snapshot.sourceLines.push({ containerId: 'C1', id: 'duplicate', productId: 'P1', quantity: 7 });
    store.setSnapshot(snapshot);
    store.transferScoped({ containerId: 'C1', kind: 'container', productId: 'P1' }, 'ORD-001-TP-001', 3);
    expect(
        store.transferProductFromContainer({ containerId: 'C1', productId: 'P1', transportPlaceId: 'ORD-001-TP-001' })
    ).toMatchObject({ ok: true, value: { quantity: 14, sourceLineIds: ['L1', 'duplicate'] } });
    expect(store.remainingLines.find((line) => line.id === 'L3')?.remainingQuantity).toBe(15);
    expect(store.remainingLines.find((line) => line.id === 'L2')?.remainingQuantity).toBe(5);
    expect(store.transferSourceLines(['L1'], 'ORD-001-TP-001')).toMatchObject({ ok: true, value: { quantity: 0 } });
    expect(store.transferSourceLines(['L2'], 'ORD-001-TP-001')).toMatchObject({
        ok: true,
        value: { quantity: 5, sourceLineIds: ['L2'] },
    });
    expect(store.transferSourceLines(['missing'], 'ORD-001-TP-001')).toEqual({
        code: 'source-line-not-found',
        ok: false,
    });
    expect(
        store.transferProductFromContainer({
            containerId: 'missing',
            productId: 'P1',
            transportPlaceId: 'ORD-001-TP-001',
        })
    ).toEqual({ code: 'container-not-found', ok: false });
    expect(
        store.transferProductFromContainer({ containerId: 'C1', productId: 'P1', transportPlaceId: 'missing' })
    ).toEqual({ code: 'transport-place-not-found', ok: false });
});
