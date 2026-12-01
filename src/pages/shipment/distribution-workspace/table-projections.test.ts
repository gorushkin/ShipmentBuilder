import { expect, it } from 'vitest';

import { ShipmentDataStore } from '@/domain/shipment/shipment-data-store';
import { MockShipmentApi } from '@/features/shipment-api';

import { getDestinationRows, getSourceRows } from './table-projections';

it('projects the complete snapshot without selection or mutation', async () => {
    const store = new ShipmentDataStore();
    expect(getSourceRows(store, 'containers')).toEqual([]);
    expect(getDestinationRows(store, 'transport-places')).toEqual([]);
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    snapshot.transportPlaces.push(await backend.createTransportPlace('ORD-001'));
    const line = snapshot.sourceLines[0];
    snapshot.allocationLines = [
        { id: 'allocation', quantity: 2, sourceLineId: line.id, transportPlaceId: snapshot.transportPlaces[0].id },
    ];
    store.setSnapshot(snapshot);
    const containers = getSourceRows(store, 'containers');
    const products = getSourceRows(store, 'products');
    const places = getDestinationRows(store, 'transport-places');
    const allocated = getDestinationRows(store, 'transport-place-products');
    expect(containers.reduce((sum, row) => sum + row.units, 0)).toBe(store.remainingTotals.units);
    expect(products.reduce((sum, row) => sum + row.units, 0)).toBe(store.remainingTotals.units);
    expect(places.reduce((sum, row) => sum + row.units, 0)).toBe(2);
    expect(allocated.reduce((sum, row) => sum + row.units, 0)).toBe(2);
    expect(places.every((row) => !row.isActive)).toBe(true);
    expect('activeTransportPlaceId' in store).toBe(false);
    expect(store.data).toEqual(snapshot);
});

it('projects explicitly supplied container and product filters without storing selection in the data store', async () => {
    const store = new ShipmentDataStore();
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    snapshot.transportPlaces.push(await backend.createTransportPlace('ORD-001'));
    store.setSnapshot(snapshot);
    const containerId = snapshot.containers[0].id;
    const productId = snapshot.products[0].id;
    const containerRows = getSourceRows(store, 'products', { containerId, type: 'container' });
    const productRows = getSourceRows(store, 'products', { productId, type: 'product' });
    expect(containerRows.map((row) => row.id)).toEqual(
        snapshot.sourceLines.filter((line) => line.containerId === containerId).map((line) => line.id)
    );
    expect(productRows.every((row) => row.productId === productId)).toBe(true);
    expect(getSourceRows(store, 'containers')).toHaveLength(snapshot.containers.length);
    expect('sourceFilter' in store).toBe(false);
});

it('uses the explicitly supplied destination ID for active rows and product contents', async () => {
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    const first = await backend.createTransportPlace('ORD-001');
    const second = await backend.createTransportPlace('ORD-001');
    snapshot.transportPlaces.push(first, second);
    const store = new ShipmentDataStore();
    store.setSnapshot(snapshot);
    store.transferSourceLines(['L1'], first.id);
    store.transferSourceLines(['L2'], second.id);
    expect(getDestinationRows(store, 'transport-places', second.id).map((place) => place.isActive)).toEqual([
        false,
        true,
    ]);
    expect(getDestinationRows(store, 'transport-place-products', first.id)).toMatchObject([{ id: 'P1', units: 10 }]);
    expect(getDestinationRows(store, 'transport-place-products', second.id)).toMatchObject([{ id: 'P2', units: 5 }]);
});

it('keeps product source lines separate across and within containers and excludes fully allocated lines', async () => {
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    const first = snapshot.sourceLines[0];
    snapshot.sourceLines.push({ ...first, id: 'duplicate-line' });
    snapshot.transportPlaces.push(await backend.createTransportPlace(snapshot.order.id));
    const store = new ShipmentDataStore();
    store.setSnapshot(snapshot);
    store.transferSourceLines([first.id], snapshot.transportPlaces[0].id);
    const rows = getSourceRows(store, 'products', { productId: first.productId, type: 'product' });
    const expected = snapshot.sourceLines.filter((line) => line.productId === first.productId && line.id !== first.id);
    expect(rows.map((row) => row.sourceLineId)).toEqual(expected.map((line) => line.id));
    expect(rows).toHaveLength(expected.length);
    for (const row of rows) {
        const line = expected.find((item) => item.id === row.sourceLineId)!;
        expect(row.units).toBe(line.quantity);
        expect(row.containerName).toBe(snapshot.containers.find((item) => item.id === line.containerId)?.barcode);
    }
});
