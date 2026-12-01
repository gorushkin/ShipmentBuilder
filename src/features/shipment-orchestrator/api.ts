import type { ShipmentData, TransportPlace } from '@/domain/shipment/types';

export type ApiFailure = { code: string; message: string; ok: false };
export type ApiCommandResult = { ok: true } | ApiFailure;
export type ApiResult<T> = { data: T; ok: true } | ApiFailure;
export type ResolvedBarcode = { id: string; type: 'order' | 'container' | 'product' | 'transport-place' };

/** All request failures are returned as ApiResult, never thrown. */
export interface ShipmentWorkflowApi {
    createTransportPlace(orderId: string): Promise<ApiResult<TransportPlace>>;
    deleteTransportPlace(): Promise<{ ok: true } | { code: string; message: string; ok: false }>;
    getOrder(orderId: string): Promise<ApiResult<ShipmentData>>;
    resolveBarcode(barcode: string): Promise<ApiResult<ResolvedBarcode>>;
    returnProduct(): Promise<ApiCommandResult>;
    returnTransportPlace(): Promise<ApiCommandResult>;
    transferContainer(): Promise<ApiCommandResult>;
    transferProduct(): Promise<ApiCommandResult>;
}
