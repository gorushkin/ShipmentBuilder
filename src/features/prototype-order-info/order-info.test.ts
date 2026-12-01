import { describe, expect, it } from 'vitest';

import { MockShipmentApi } from '@/features/shipment-api';

import { createOrderInfo } from './order-info';

describe('prototype order information', () => {
    it('lists every scan code from the same dataset as recognition', async () => {
        const api = new MockShipmentApi();
        const data = await api.getOrder('ORD-001');
        const codes = createOrderInfo().flatMap((section) => section.items.map((item) => item.barcode));
        const entities = [
            { ...data.order, type: 'order' },
            ...data.containers.map((item) => ({ ...item, type: 'container' })),
            ...data.products.map((item) => ({ ...item, type: 'product' })),
        ];

        expect(codes).toEqual(entities.map((item) => item.scanBarcode));

        for (const entity of entities) {
            expect(await api.resolveBarcode(entity.scanBarcode)).toEqual({ id: entity.id, type: entity.type });
        }
    });
});

it('lists current place scan barcodes and drops removed places without modifying the supplied list', async () => {
    const api = new MockShipmentApi();
    const first = await api.createTransportPlace('ORD-001');
    const second = await api.createTransportPlace('ORD-001');
    const places = [{ ...first, number: 'Display number' }, second];
    const before = JSON.stringify(places);
    const section = createOrderInfo(places).at(-1)!;
    expect(section.title).toBe('Транспортные места');
    expect(section.items).toEqual([
        { barcode: first.scanBarcode, name: 'Display number' },
        { barcode: second.scanBarcode, name: second.number },
    ]);
    expect(JSON.stringify(places)).toBe(before);
    expect(createOrderInfo([second]).at(-1)!.items).toEqual([{ barcode: second.scanBarcode, name: second.number }]);
    expect(createOrderInfo().at(-1)!.items).toEqual([]);
    expect(await api.resolveBarcode(section.items[0].barcode)).toEqual({ id: first.id, type: 'transport-place' });
});
