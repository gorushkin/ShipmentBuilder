import { describe, expect, it } from 'vitest';

import { createDemoData } from '@/domain/shipment/demo-data';

import { createMockShipmentData } from './mock-data';

describe('Mock shipment data', () => {
    it('preserves source data while starting with no transport places', () => {
        const original = createDemoData();
        const mock = createMockShipmentData();
        expect(mock).toEqual({
            ...original,
            allocationLines: [],
            containers: original.containers.map((container, index) => ({
                ...container,
                scanBarcode: `C${String(index + 1).padStart(5, '0')}`,
            })),
            order: { ...original.order, scanBarcode: 'O00001' },
            products: original.products.map((product, index) => ({
                ...product,
                scanBarcode: `P${String(index + 1).padStart(5, '0')}`,
            })),
            transportPlaces: [],
        });
    });

    it('provides unique prefixed barcodes and independent factory results', () => {
        const data = createMockShipmentData();
        const codes = [data.order.scanBarcode];
        expect(data.order.scanBarcode).toMatch(/^O.+/);
        for (const container of data.containers) {
            expect(container.scanBarcode).toMatch(/^C.+/);
            codes.push(container.scanBarcode);
        }
        for (const product of data.products) {
            expect(product.scanBarcode).toMatch(/^P.+/);
            codes.push(product.scanBarcode);
        }
        expect(new Set(codes).size).toBe(codes.length);
        data.sourceLines[0].quantity = 0;
        data.markingCodes.length = 0;
        expect(createMockShipmentData()).not.toEqual(data);
        expect(createDemoData().containers[0].scanBarcode).toBe('N00001');
    });
});
