import type { TransportPlace } from '@/domain/shipment/types';
import { commands } from '@/features/command-config';
import type { CommandId, Commands } from '@/features/command-config';
import { commandBarcodes } from '@/features/shipment-orchestrator/command-input';

import { createOrderInfo } from './order-info';

const commandDescriptions: Record<(typeof commandBarcodes)[keyof typeof commandBarcodes], string> = {
    cancel: 'Отменить ввод количества (вне редактируемого поля)',
    'request-return-quantity': 'Вернуть количество товара из активного ТМ',
    'request-transfer-quantity': 'Переместить количество выделенной исходной строки',
    'return-product': 'Вернуть товар из активного ТМ',
    'return-transport-place': 'Вернуть всё из активного ТМ',
    'transfer-container': 'Переместить весь отфильтрованный контейнер',
    'transfer-filtered': 'Переместить всё по текущему фильтру',
    'transfer-next-product-line': 'Переместить следующую исходную строку',
    'transfer-product': 'Переместить весь отфильтрованный товар',
    'transfer-source-line': 'Переместить следующую исходную строку',
};

export const createCommandReference = () =>
    Object.entries(commandBarcodes).map(([barcode, id]) => ({ barcode, name: commandDescriptions[id] }));

export const createBarcodeCatalog = (transportPlaces: readonly TransportPlace[] = []) => [
    ...createOrderInfo(transportPlaces),
    { items: createCommandReference(), title: 'Команды сканера' },
];

const futureCommands = new Set<CommandId>([
    'mix',
    'pal',
    'printLabel',
    'receiveLabels',
    'receiveSSCC',
    'repeatShipment',
    'sendTo1C',
]);

export const createKeyboardReference = (configuration: Commands = commands) =>
    (Object.entries(configuration) as [CommandId, Commands[CommandId]][]).map(([id, command]) => {
        let status = 'Доступно по условиям текущего действия';
        if (futureCommands.has(id)) {
            status = 'Планируется — действие пока недоступно';
        }
        if (id === 'printReports') {
            status = 'Заглушка — выбор отчёта и сообщение в консоли';
        }
        if (id === 'print1CLabels') {
            status = 'Заглушка — только сообщение в консоли';
        }

        let key = 'Не назначена';
        if (command.shortcut) {
            key = command.shortcut.toUpperCase();
            if (id !== 'barcodeToggle' && id !== 'historyToggle') {
                key += ' → Enter / Tab';
            }
        }

        const barcode = /^[a-z]$/i.test(command.shortcut) ? command.shortcut.toUpperCase() : null;

        return { barcode, description: command.description, id, key, label: command.label, status };
    });

export const keyboardRules = [
    'Штрихкод рядом с действием содержит назначенную букву; сканер должен завершать её Enter или Tab. F2/F3 и неназначенные клавиши не имеют штрихкода.',
    'Буквенные команды вводятся латиницей без учёта регистра и подтверждаются Enter или Tab. Пауза ничего не запускает.',
    'F2 раскрывает или сворачивает ввод, F3 переключает историю сразу, без Enter/Tab. В диалогах и раскрытых списках они приостановлены.',
    'Enter и Tab завершают строку сканера. В главном поле Escape очищает ввод. Пустой Tab / Shift+Tab перемещает фокус.',
    'В поле количества Enter подтверждает, Escape отменяет. Другие поля получают свой текст и локальные клавиши редактирования.',
    'В диалоге E → Enter/Tab закрывает текущий диалог вне редактируемых полей; CMD:CANCEL отменяет ввод количества только вне его поля.',
    'Во время запроса команды и сканы не ставятся в очередь. Доступность действий зависит от состояния, фильтра и выделенных строк.',
    'CMD:* имеют собственные области действия: команды возврата используют активное ТМ, а UI-возврат количества в общем виде товаров может охватывать все ТМ. CMD:LINE и CMD:NEXT выбирают следующую исходную строку.',
];
