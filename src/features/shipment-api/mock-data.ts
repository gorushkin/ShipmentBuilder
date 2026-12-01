import { createDemoData } from '@/domain/shipment/demo-data';

import type { MockShipmentData } from './types';

/** Новый снимок с тем же содержимым заказа и отдельными сканируемыми кодами. */
export const createMockShipmentData = (): MockShipmentData => {
    const data = createDemoData();
    return {
        ...data,
        allocationLines: [],
        containers: data.containers.map((container, index) => ({
            ...container,
            scanBarcode: `C${String(index + 1).padStart(5, '0')}`,
        })),
        order: { ...data.order, scanBarcode: 'O00001' },
        products: data.products.map((product, index) => ({
            ...product,
            scanBarcode: `P${String(index + 1).padStart(5, '0')}`,
        })),
        transportPlaces: [],
    };
};
