import { describe, expect, it } from 'vitest';

import { MockShipmentApi, OrderNotFoundError, type ShipmentApi } from './index';
import { createMockShipmentData } from './mock-data';

describe('MockShipmentApi', () => {
    it('returns the complete shipment asynchronously without a workflow', async () => {
        const api: ShipmentApi = new MockShipmentApi();
        const response = api.getOrder('ORD-001');
        expect(response).toBeInstanceOf(Promise);
        expect(await response).toEqual(createMockShipmentData());
    });

    it('rejects unknown order IDs without returning a default order', async () => {
        const api = new MockShipmentApi();
        await expect(api.getOrder('missing')).rejects.toBeInstanceOf(OrderNotFoundError);
        await expect(api.getOrder('missing')).rejects.toMatchObject({ orderId: 'missing' });
    });

    it('resolves every barcode from the returned order to its exact type and ID', async () => {
        const api = new MockShipmentApi();
        const data = await api.getOrder('ORD-001');
        const entities = [
            { ...data.order, type: 'order' },
            ...data.containers.map((item) => ({ ...item, type: 'container' })),
            ...data.products.map((item) => ({ ...item, type: 'product' })),
        ];
        for (const entity of entities) {
            const result = api.resolveBarcode(entity.scanBarcode);
            expect(result).toBeInstanceOf(Promise);
            expect(await result).toEqual({ id: entity.id, type: entity.type });
            expect(await api.resolveBarcode(`  ${entity.scanBarcode.toLowerCase()}\r\n`)).toEqual({
                id: entity.id,
                type: entity.type,
            });
        }
    });

    it.each(['', '   ', 'X00001', 'O99999', 'C99999', 'P99999', 'O', 'C', 'P', 'ТМ-001'])(
        'returns unknown for %j',
        async (barcode) => {
            expect(await new MockShipmentApi().resolveBarcode(barcode)).toEqual({ type: 'unknown' });
        }
    );

    it('isolates nested responses and recognition from caller mutations', async () => {
        const api = new MockShipmentApi();
        const data = await api.getOrder('ORD-001');
        const otherResponse = await api.getOrder('ORD-001');
        const original = structuredClone(data);
        data.order.scanBarcode = 'O99999';
        data.containers[0].scanBarcode = 'C99999';
        data.products[0].scanBarcode = 'P99999';
        data.sourceLines[0].quantity = 0;
        data.aggregationCodes[0].markingCodeIds.length = 0;
        data.markingCodes.length = 0;
        data.transportPlaces.length = 0;
        data.allocationLines.push({ id: 'changed', quantity: 1, sourceLineId: 'L1', transportPlaceId: 'changed' });
        expect(otherResponse).toEqual(original);
        expect(await api.getOrder('ORD-001')).toEqual(original);
        for (const entity of [original.order, original.containers[0], original.products[0]]) {
            expect(await api.resolveBarcode(entity.scanBarcode)).toMatchObject({ id: entity.id });
        }
        for (const barcode of ['O99999', 'C99999', 'P99999']) {
            expect(await api.resolveBarcode(barcode)).toEqual({ type: 'unknown' });
        }
    });
});

it('recognizes issued places by full normalized barcode without persisting order data', async () => {
    const api = new MockShipmentApi();
    const original = await api.getOrder('ORD-001');
    const first = await api.createTransportPlace('ORD-001');
    const second = await api.createTransportPlace('ORD-001');
    expect(first.scanBarcode).toBe('ТМ-001');
    expect(second.scanBarcode).toBe('ТМ-002');
    for (const place of [first, second]) {
        expect(await api.resolveBarcode(`  ${place.scanBarcode.toLowerCase()}\r\n`)).toEqual({
            id: place.id,
            type: 'transport-place',
        });
    }
    for (const barcode of ['ТМ-999', 'ТМ-', 'ТМ-0010', 'ТМ-001-extra']) {
        expect(await api.resolveBarcode(barcode)).toEqual({ type: 'unknown' });
    }
    const id = first.id;
    first.id = 'mutated';
    first.scanBarcode = 'mutated';
    expect(await api.resolveBarcode('ТМ-001')).toEqual({ id, type: 'transport-place' });
    expect(await new MockShipmentApi().resolveBarcode('ТМ-001')).toEqual({ type: 'unknown' });
    expect(await api.getOrder('ORD-001')).toEqual(original);
});
