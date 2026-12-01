import { expect, it } from 'vitest';

import { deriveShipmentStepInfo, type ShipmentGuidanceContext } from './derive-shipment-step-info';

const context: ShipmentGuidanceContext = {
    canReturnSelectedRow: false,
    canTransferSelectedRow: false,
    process: 'Ready',
    source: 'Unfiltered',
    transferScope: null,
};

it.each([
    ['WaitingForOrder', 'Ожидание заказа'],
    ['ResolvingBarcode', 'Распознавание штрихкода'],
    ['LoadingOrder', 'Загрузка заказа'],
    ['QuantityInput', 'Ввод количества'],
    ['PreparingTransfer', 'Подготовка переноса'],
    ['CreatingTransportPlace', 'Создание транспортного места'],
    ['Returning', 'Возврат товара'],
] as const)('prioritizes %s over selections', (process, title) => {
    expect(
        deriveShipmentStepInfo({ ...context, canReturnSelectedRow: true, canTransferSelectedRow: true, process }).title
    ).toBe(title);
});

it.each([
    ['container', 'Перенос контейнера'],
    ['line', 'Перенос строки товара'],
    ['product-line', 'Перенос строки товара'],
    ['product-filter', 'Перенос всех строк товара'],
    ['quantity', 'Перенос количества'],
    ['product', 'Перенос товара'],
    [null, 'Перенос товара'],
] as const)('describes the %s transfer scope', (transferScope, title) => {
    expect(deriveShipmentStepInfo({ ...context, process: 'Transferring', transferScope }).title).toBe(title);
});

it.each([
    ['Unfiltered', false, false, 'Ожидание действия'],
    ['ContainerFiltered', false, false, 'Контейнер выбран'],
    ['ProductFiltered', false, false, 'Товар выбран'],
    ['ContainerFiltered', true, false, 'Строка выбрана'],
    ['Unfiltered', false, true, 'Товар в ТМ выбран'],
    ['ProductFiltered', true, true, 'Доступны перенос и возврат'],
] as const)(
    'derives ready guidance for %s and selections %s/%s',
    (source, canTransferSelectedRow, canReturnSelectedRow, title) => {
        expect(deriveShipmentStepInfo({ ...context, canReturnSelectedRow, canTransferSelectedRow, source }).title).toBe(
            title
        );
    }
);
