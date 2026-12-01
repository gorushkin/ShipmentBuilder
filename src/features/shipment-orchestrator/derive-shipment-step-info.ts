import type { ShipmentProcessState, ShipmentSourceState } from '@/features/state-machine';

export type ShipmentStepInfo = Readonly<{ hint: string; title: string }>;
export type ShipmentGuidanceContext = {
    canReturnQuantity?: boolean;
    canReturnSelectedRow: boolean;
    canReturnWholePlace?: boolean;
    canTransferSelectedRow: boolean;
    isWholePlaceReturn?: boolean;
    process: ShipmentProcessState;
    quantityDirection?: 'transfer' | 'return';
    returnQuantity?: number;
    source: ShipmentSourceState;
    transferScope: 'container' | 'line' | 'product' | 'product-filter' | 'product-line' | 'quantity' | null;
};

const processInfo: Partial<Record<ShipmentProcessState, ShipmentStepInfo>> = {
    CreatingTransportPlace: { hint: 'Дождитесь создания ТМ', title: 'Создание транспортного места' },
    DeleteConfirmation: { hint: 'Подтвердите удаление ТМ или отмените действие', title: 'Подтверждение удаления ТМ' },
    DeletingTransportPlace: { hint: 'Дождитесь завершения удаления ТМ', title: 'Удаление транспортного места' },
    LoadingOrder: { hint: 'Дождитесь загрузки заказа', title: 'Загрузка заказа' },
    PreparingTransfer: { hint: 'Дождитесь подготовки назначения', title: 'Подготовка переноса' },
    QuantityInput: { hint: 'Введите количество или отмените ввод', title: 'Ввод количества' },
    ResolvingBarcode: { hint: 'Дождитесь результата', title: 'Распознавание штрихкода' },
    Returning: { hint: 'Дождитесь завершения возврата', title: 'Возврат товара' },
    WaitingForOrder: { hint: 'Отсканируйте заказ', title: 'Ожидание заказа' },
};

const transferTitles: Record<NonNullable<ShipmentGuidanceContext['transferScope']>, string> = {
    container: 'Перенос контейнера',
    line: 'Перенос строки товара',
    product: 'Перенос товара',
    'product-filter': 'Перенос всех строк товара',
    'product-line': 'Перенос строки товара',
    quantity: 'Перенос количества',
};

export const deriveShipmentStepInfo = (context: ShipmentGuidanceContext): ShipmentStepInfo => {
    const { canReturnSelectedRow, canTransferSelectedRow, process, source, transferScope } = context;

    if (process === 'Returning' && context.isWholePlaceReturn) {
        return { hint: 'Дождитесь завершения возврата всех товаров ТМ', title: 'Возврат всего содержимого ТМ' };
    }

    if (context.quantityDirection === 'return' && (process === 'QuantityInput' || process === 'Returning')) {
        const hint =
            process === 'QuantityInput'
                ? 'Введите количество для возврата или отмените ввод'
                : `Дождитесь завершения возврата ${context.returnQuantity ?? ''} шт.`;
        return { hint, title: 'Возврат количества' };
    }

    const info = processInfo[process];

    if (info) {
        return info;
    }

    if (process === 'Transferring') {
        const title = transferScope ? transferTitles[transferScope] : 'Перенос товара';

        return { hint: 'Дождитесь завершения переноса', title };
    }

    if ((canReturnSelectedRow || context.canReturnQuantity) && canTransferSelectedRow) {
        return {
            hint: 'Слева выбрана строка для переноса, справа — товар для возврата',
            title: 'Доступны перенос и возврат',
        };
    }

    if (context.canReturnQuantity && !canReturnSelectedRow) {
        return {
            hint: 'Укажите количество выбранного товара для возврата в исходные контейнеры',
            title: 'Товар выбран для возврата',
        };
    }

    if (canReturnSelectedRow) {
        return {
            hint: 'Верните выбранный товар в исходные контейнеры или продолжите распределение',
            title: 'Товар в ТМ выбран',
        };
    }

    if (context.canReturnWholePlace) {
        const hint = canTransferSelectedRow
            ? 'Перенесите выбранную строку или верните всё содержимое ТМ'
            : 'Верните всё содержимое ТМ или выберите товар для возврата';
        return { hint, title: 'Доступен возврат всего ТМ' };
    }

    if (canTransferSelectedRow) {
        return { hint: 'Перенесите строку целиком или укажите количество', title: 'Строка выбрана' };
    }

    if (source === 'ContainerFiltered') {
        return { hint: 'Отсканируйте товар, выберите строку или перенесите всё по фильтру', title: 'Контейнер выбран' };
    }

    if (source === 'ProductFiltered') {
        return {
            hint: 'Повторно отсканируйте товар для переноса следующей строки или выберите строку',
            title: 'Товар выбран',
        };
    }

    return { hint: 'Отсканируйте контейнер или товар', title: 'Ожидание действия' };
};
