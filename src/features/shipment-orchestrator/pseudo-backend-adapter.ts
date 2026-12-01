import type { ShipmentData, TransportPlace } from '@/domain/shipment/types';
import { MockShipmentApi, OrderNotFoundError, type ShipmentApi } from '@/features/shipment-api';

import type { ApiCommandResult, ApiResult, ResolvedBarcode, ShipmentWorkflowApi } from './api';

export class PseudoBackendAdapter implements ShipmentWorkflowApi {
    private readonly backend: ShipmentApi;

    constructor(backend: ShipmentApi = new MockShipmentApi()) {
        this.backend = backend;
    }

    async createTransportPlace(orderId: string): Promise<ApiResult<TransportPlace>> {
        try {
            return { data: await this.backend.createTransportPlace(orderId), ok: true };
        } catch {
            return {
                code: 'transport-place-creation-failed',
                message: 'Не удалось создать транспортное место',
                ok: false,
            };
        }
    }

    async transferContainer(): Promise<ApiCommandResult> {
        try {
            return await this.backend.transferContainer();
        } catch {
            return { code: 'container-transfer-failed', message: 'Не удалось перенести контейнер', ok: false };
        }
    }

    async deleteTransportPlace(): Promise<ApiCommandResult> {
        try {
            return await this.backend.deleteTransportPlace();
        } catch {
            return { code: 'transport-place-deletion-failed', message: 'Не удалось удалить ТМ', ok: false };
        }
    }

    async returnTransportPlace(): Promise<ApiCommandResult> {
        try {
            return await this.backend.returnTransportPlace();
        } catch {
            return { code: 'transport-place-return-failed', message: 'Не удалось вернуть содержимое ТМ', ok: false };
        }
    }

    async returnProduct(): Promise<ApiCommandResult> {
        try {
            return await this.backend.returnProduct();
        } catch {
            return { code: 'product-return-failed', message: 'Не удалось вернуть товар', ok: false };
        }
    }

    async transferProduct(): Promise<ApiCommandResult> {
        try {
            return await this.backend.transferProduct();
        } catch {
            return { code: 'product-transfer-failed', message: 'Не удалось перенести товар', ok: false };
        }
    }

    async resolveBarcode(barcode: string): Promise<ApiResult<ResolvedBarcode>> {
        console.info('[barcode-resolver] input', {
            codePoints: Array.from(barcode, (character) => character.codePointAt(0)?.toString(16)),
            normalized: JSON.stringify(barcode.trim().toUpperCase()),
            raw: JSON.stringify(barcode),
        });

        try {
            const result = await this.backend.resolveBarcode(barcode);

            console.info('[barcode-resolver] result', { barcode: JSON.stringify(barcode), ...result });

            return result.type === 'unknown'
                ? { code: 'barcode-unrecognized', message: 'ШК не распознан', ok: false }
                : { data: result, ok: true };
        } catch (error) {
            console.error('[barcode-resolver] error', { barcode: JSON.stringify(barcode), error });

            return { code: 'barcode-resolution-failed', message: 'Не удалось распознать ШК', ok: false };
        }
    }

    async getOrder(orderId: string): Promise<ApiResult<ShipmentData>> {
        try {
            return { data: await this.backend.getOrder(orderId), ok: true };
        } catch (error) {
            return error instanceof OrderNotFoundError
                ? { code: 'order-not-found', message: 'Заказ не найден', ok: false }
                : { code: 'order-loading-failed', message: 'Не удалось загрузить заказ', ok: false };
        }
    }
}
