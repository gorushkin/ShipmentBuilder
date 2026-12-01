import { expect, it } from 'vitest';

import { MockShipmentApi, type ShipmentApi } from '@/features/shipment-api';

import { PseudoBackendAdapter } from './pseudo-backend-adapter';

it('recognizes mock entities and returns the complete snapshot', async () => {
    const backend = new MockShipmentApi();
    const snapshot = await backend.getOrder('ORD-001');
    const api = new PseudoBackendAdapter(backend);
    for (const entity of [snapshot.order, ...snapshot.containers, ...snapshot.products]) {
        expect(await api.resolveBarcode('  ' + entity.scanBarcode.toLowerCase() + '  ')).toMatchObject({
            data: { id: entity.id },
            ok: true,
        });
    }
    expect(await api.getOrder(snapshot.order.id)).toEqual({ data: snapshot, ok: true });
    expect(await api.resolveBarcode('unknown')).toMatchObject({ code: 'barcode-unrecognized', ok: false });
    expect(await api.getOrder('missing')).toMatchObject({ code: 'order-not-found', ok: false });
});

it('normalizes unexpected failures without exposing backend details', async () => {
    const backend: ShipmentApi = {
        createTransportPlace: () => Promise.reject(new Error('private details')),
        deleteTransportPlace: () => Promise.resolve({ ok: true as const }),
        getOrder: () => Promise.reject(new Error('private details')),
        resolveBarcode: () => Promise.reject(new Error('private details')),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: () => Promise.reject(new Error('private details')),
        transferProduct: () => Promise.reject(new Error('private details')),
    };
    const api = new PseudoBackendAdapter(backend);
    expect(await api.createTransportPlace('x')).toEqual({
        code: 'transport-place-creation-failed',
        message: 'Не удалось создать транспортное место',
        ok: false,
    });
    expect(await api.transferContainer()).toEqual({
        code: 'container-transfer-failed',
        message: 'Не удалось перенести контейнер',
        ok: false,
    });
    expect(await api.transferProduct()).toEqual({
        code: 'product-transfer-failed',
        message: 'Не удалось перенести товар',
        ok: false,
    });
    expect(await api.resolveBarcode('x')).toEqual({
        code: 'barcode-resolution-failed',
        message: 'Не удалось распознать ШК',
        ok: false,
    });
    expect(await api.getOrder('x')).toEqual({
        code: 'order-loading-failed',
        message: 'Не удалось загрузить заказ',
        ok: false,
    });
});

it('creates backend places and returns approval-only transfer outcomes', async () => {
    const api = new PseudoBackendAdapter();
    const first = await api.createTransportPlace('ORD-001');
    const second = await api.createTransportPlace('ORD-001');
    expect(first).toMatchObject({ data: { orderId: 'ORD-001', sequence: 1 }, ok: true });
    expect(second).toMatchObject({ data: { orderId: 'ORD-001', sequence: 2 }, ok: true });
    expect(first).not.toEqual(second);
    expect(await api.transferContainer()).toEqual({ ok: true });
    expect(await api.transferProduct()).toEqual({ ok: true });
    expect(await api.getOrder('ORD-001')).toMatchObject({
        data: { allocationLines: [], transportPlaces: [] },
        ok: true,
    });
});

it('preserves a rejected backend transfer result', async () => {
    const backend = new MockShipmentApi();
    const api = new PseudoBackendAdapter({
        createTransportPlace: (id) => backend.createTransportPlace(id),
        deleteTransportPlace: () => Promise.resolve({ ok: true as const }),
        getOrder: (id) => backend.getOrder(id),
        resolveBarcode: (barcode) => backend.resolveBarcode(barcode),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: () => Promise.resolve({ code: 'empty', message: 'Контейнер уже распределен', ok: false }),
        transferProduct: () => Promise.resolve({ ok: true as const }),
    });
    expect(await api.transferContainer()).toEqual({ code: 'empty', message: 'Контейнер уже распределен', ok: false });
});

it('preserves rejected product approval', async () => {
    const backend = new MockShipmentApi();
    const api = new PseudoBackendAdapter({
        createTransportPlace: (id) => backend.createTransportPlace(id),
        deleteTransportPlace: () => Promise.resolve({ ok: true as const }),
        getOrder: (id) => backend.getOrder(id),
        resolveBarcode: (code) => backend.resolveBarcode(code),
        returnProduct: () => Promise.resolve({ ok: true as const }),
        returnTransportPlace: () => Promise.resolve({ ok: true as const }),
        transferContainer: () => backend.transferContainer(),
        transferProduct: () => Promise.resolve({ code: 'denied', message: 'Отказ', ok: false }),
    });
    expect(await api.transferProduct()).toEqual({ code: 'denied', message: 'Отказ', ok: false });
});

it('passes transport-place recognition through the adapter and normalizes recognition failures', async () => {
    const backend = new MockShipmentApi();
    const api = new PseudoBackendAdapter(backend);
    const place = await backend.createTransportPlace('ORD-001');
    expect(await api.resolveBarcode(place.scanBarcode)).toEqual({
        data: { id: place.id, type: 'transport-place' },
        ok: true,
    });
    expect(await api.resolveBarcode('ТМ-999')).toMatchObject({ code: 'barcode-unrecognized', ok: false });
    backend.resolveBarcode = () => Promise.reject(new Error('private'));
    expect(await api.resolveBarcode(place.scanBarcode)).toEqual({
        code: 'barcode-resolution-failed',
        message: 'Не удалось распознать ШК',
        ok: false,
    });
});
