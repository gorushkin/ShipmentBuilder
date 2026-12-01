import type { ShipmentData, TransportPlace } from '@/domain/shipment/types';

export type MockShipmentData = ShipmentData & {
    order: ShipmentData['order'] & { scanBarcode: string };
};

export type BarcodeResolution =
    { id: string; type: 'order' | 'container' | 'product' | 'transport-place' } | { type: 'unknown' };

export interface ShipmentApi {
    createTransportPlace(orderId: string): Promise<TransportPlace>;
    deleteTransportPlace(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
    getOrder(orderId: string): Promise<MockShipmentData>;
    resolveBarcode(barcode: string): Promise<BarcodeResolution>;
    returnProduct(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
    returnTransportPlace(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
    transferContainer(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
    transferProduct(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
}

export class OrderNotFoundError extends Error {
    readonly orderId: string;

    constructor(orderId: string) {
        super(`Заказ не найден: ${orderId}`);
        this.name = 'OrderNotFoundError';
        this.orderId = orderId;
    }
}
