import type { TransportPlace } from '@/domain/shipment/types';
import { createMockShipmentData } from '@/features/shipment-api/mock-data';

export const createOrderInfo = (transportPlaces: readonly TransportPlace[] = []) => {
    const data = createMockShipmentData();

    return [
        { items: [{ barcode: data.order.scanBarcode, name: data.order.number }], title: 'Заказ' },
        {
            items: data.containers.map((item) => ({ barcode: item.scanBarcode, name: item.barcode })),
            title: 'Контейнеры',
        },
        {
            items: [...new Map(data.products.map((item) => [item.id, item])).values()].map((item) => ({
                barcode: item.scanBarcode,
                name: item.name,
            })),
            title: 'Товары',
        },
        {
            items: transportPlaces.map((item) => ({ barcode: item.scanBarcode, name: item.number })),
            title: 'Транспортные места',
        },
    ];
};
