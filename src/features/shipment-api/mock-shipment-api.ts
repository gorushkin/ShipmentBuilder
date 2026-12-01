import type { TransportPlace } from '@/domain/shipment/types';

import { createMockShipmentData } from './mock-data';
import { type BarcodeResolution, type MockShipmentData, OrderNotFoundError, type ShipmentApi } from './types';

export class MockShipmentApi implements ShipmentApi {
    private readonly data = createMockShipmentData();

    private readonly knownTransportPlaces = new Map(
        this.data.transportPlaces.map((place) => [place.scanBarcode.trim().toUpperCase(), place.id])
    );

    private transportPlaceSequence = 0;

    createTransportPlace(orderId: string): Promise<TransportPlace> {
        if (orderId !== this.data.order.id) {
            return Promise.reject(new OrderNotFoundError(orderId));
        }

        const sequence = ++this.transportPlaceSequence;
        const number = `ТМ-${String(sequence).padStart(3, '0')}`;

        const place: TransportPlace = {
            barcode: number,
            id: `${orderId}-TP-${String(sequence).padStart(3, '0')}`,
            number,
            orderId,
            scanBarcode: number,
            sequence,
        };
        this.knownTransportPlaces.set(place.scanBarcode.trim().toUpperCase(), place.id);

        return Promise.resolve(place);
    }

    transferContainer(): Promise<{ ok: true }> {
        return Promise.resolve({ ok: true });
    }

    deleteTransportPlace(): Promise<{ ok: true }> {
        return Promise.resolve({ ok: true });
    }

    returnTransportPlace(): Promise<{ ok: true }> {
        return Promise.resolve({ ok: true });
    }

    returnProduct(): Promise<{ ok: true }> {
        return Promise.resolve({ ok: true });
    }

    transferProduct(): Promise<{ ok: true }> {
        return Promise.resolve({ ok: true });
    }

    getOrder(orderId: string): Promise<MockShipmentData> {
        if (orderId !== this.data.order.id) {
            return Promise.reject(new OrderNotFoundError(orderId));
        }
        return Promise.resolve(structuredClone(this.data));
    }

    resolveBarcode(rawBarcode: string): Promise<BarcodeResolution> {
        const barcode = rawBarcode.trim().toUpperCase();
        const transportPlaceId = this.knownTransportPlaces.get(barcode);
        if (transportPlaceId) {
            return Promise.resolve({ id: transportPlaceId, type: 'transport-place' });
        }

        switch (barcode[0]) {
            case 'O':
                if (this.data.order.scanBarcode === barcode) {
                    return Promise.resolve({ id: this.data.order.id, type: 'order' });
                }
                break;
            case 'C': {
                const container = this.data.containers.find((item) => item.scanBarcode === barcode);
                if (container) {
                    return Promise.resolve({ id: container.id, type: 'container' });
                }
                break;
            }
            case 'P': {
                const product = this.data.products.find((item) => item.scanBarcode === barcode);
                if (product) {
                    return Promise.resolve({ id: product.id, type: 'product' });
                }
                break;
            }
        }
        return Promise.resolve({ type: 'unknown' });
    }
}
