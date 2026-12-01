# ShipmentOrchestrator

Активный runtime формирования ТМ. Архитектура:
[Shipment_Orchestrator.md](../../../docs/Shipment_Orchestrator.md),
[каталог сценариев](../../../docs/Shipment_Scenarios.md).

## Состояние

source: ShipmentSourceMachine — Unfiltered/ContainerFiltered/ProductFiltered.
process: ShipmentProcessMachine — WaitingForOrder/ResolvingBarcode/LoadingOrder/
Ready/QuantityInput/PreparingTransfer/CreatingTransportPlace/Transferring/Returning/
DeleteConfirmation/DeletingTransportPlace.
Нет активной второй processing-машины. state/processingState читают процесс,
isProcessing вычисляется из него. stepInfo — чистая проекция процесса и выбора.

sourceFilter, selectedSourceLineId, selectedDestinationProductId,
activeTransportPlaceId принадлежат оркестратору. quantitySession удерживает
диалог через await; recognitionContext задаёт resumeTarget, transferContext —
scope/failureTarget/destinationId, creationContext — manual/for-transfer.
Фильтр и выделения не восстанавливаются save/restore: источник живёт параллельно.

## Действия

scan/loadOrder, selectContainer/selectProduct/selectSourceRow/clearSourceFilter,
createTransportPlace/transferSourceRow/transferAllByFilter,
requestTransferQuantity/confirmTransferQuantity/cancelTransferQuantity,
selectDestinationProduct/returnDestinationProductRow. UI использует can... guards
оркестратора, не перечисляет старые combined-state имена.

get/hasTransportPlace, get/hasProduct, get/hasContainer, hasSnapshot,
hasTransportPlaces и orderId скрывают устройство снимка в ShipmentDataStore.
Проекции таблиц могут читать снимок. API возвращает результаты с code/message;
транспортные исключения нормализуются в PseudoBackendAdapter.

Любой прямой перенос: PreparingTransfer → при необходимости CreatingTransportPlace
→ Transferring. Контекст определяет API/объём и выход отказа: Ready или QuantityInput.
Снимок меняется только после ok:true. Успех обычного переноса снимает выделение;
quantity-успех сохраняет доступную строку. Пустой контейнерный фильтр сохраняется,
пустой товарный снимается. Возврат всей строки работает только из активного ТМ
через returnProduct(): Promise<ApiCommandResult> без аргументов. После разрешения
store восстанавливает остатки по sourceLineId без изменения исходных количеств.

## Сканер и жизненный цикл

classifyScannerInput выделяет известные CMD:* локально, остальные строки передаёт в resolveBarcode.
В QuantityInput сканы кроме CMD:CANCEL игнорируются без распознавания/истории. В запросах
и PreparingTransfer конкурирующие действия игнорируются без очереди/истории.
handleResolvedOrder предупреждает через console.log при существующем снимке до
очистки/getOrder; startup напрямую загружает ORD-001. Псевдобэк не сохраняет
изменения между загрузками. dispose подавляет поздние ответы и следующий запрос.

## Границы

Возврат целой строки из всех ТМ, PAL/MIX, маркировка
и обмен с 1С не введены. Машина назначения и выбор/фильтрация ТМ реализованы. Старый workflow
изолирован с графом в state-machine/legacy; активная форма его не вызывает.

Проверки: сценарные тесты этого модуля, separate-workflow.test.ts,
separate-machines.test.ts, derive-shipment-step-info.test.ts,
tests/standalone.pw.mjs в браузере.
Команды — [DEVELOPMENT.md](../../../DEVELOPMENT.md).


## Назначение

Реализовано: [add-shipment-destination-machine](../../../openspec/changes/archive/2026-10-31-add-shipment-destination-machine/proposal.md).
Отдельная destination-машина хранит TransportPlaces / Products / TransportPlaceFiltered;
ID и предыдущий обычный вид остаются в оркестраторе. Выбор/создание ТМ активирует
фильтр, сброс сохраняет активный ID и очищает продукт. Products показывает все ТМ.
Целый возврат ограничен фильтром конкретного ТМ; частичный возврат в обоих товарных видах описан ниже.


## Возврат количества

[return-destination-product-quantity](../../../openspec/changes/archive/2026-10-31-return-destination-product-quantity/proposal.md)
реализован. Общая quantity-session хранит направление и
scope выбранного товара: одно ТМ под фильтром или все ТМ в Products. После
разрешения returnProduct() план частей применяется в порядке распределений
строго по исходным sourceLineId. Отказ возвращает QuantityInput с числом; успех
закрывает диалог без смены фильтров/режима/активного ТМ, сохраняя товар при остатке.


## Возврат всего ТМ

[return-transport-place-contents](../../../openspec/changes/archive/2026-10-31-return-transport-place-contents/proposal.md)
реализован. Под непустым фильтром ТМ действие захватывает всё
содержимое независимо от выбранного продукта и запускает один returnTransportPlace().
Returning → Ready сохраняет обе панели и активное место; только успех очищает
правый товар. Количества применяются атомарно по исходным sourceLineId.


## Удаление ТМ

[delete-transport-place](../../../openspec/changes/archive/2026-10-31-delete-transport-place/proposal.md) реализован.
Пустое активное ТМ удаляется сразу, непустое — после подтверждения. Один
deleteTransportPlace() разрешает атомарный возврат содержимого по sourceLineId
и удаление. После успеха всегда список ТМ без правого выделения; последнее
оставшееся по sequence активно без фильтра, после единственного — пустой список
и null. Левый контекст сохраняется; ошибка сохраняет данные и выбор.
Процесс: Ready → DeleteConfirmation → DeletingTransportPlace → Ready;
отмена DeleteConfirmation → Ready, пустое ТМ Ready → DeletingTransportPlace.
DeleteConfirmation не processing, принимает только confirm/cancel без сканов;
DeletingTransportPlace занят. Поздние ответы после dispose игнорируются.


## Сканирование ТМ

[scan-transport-place](../../../openspec/changes/archive/2026-11-05-scan-transport-place/proposal.md) реализован.
resolveBarcode распознаёт transport-place по ШК выданного ТМ. Скан из любого
правого вида делает существующее место текущего заказа активным, включает
TransportPlaceFiltered и снимает правое выделение. Источник и количества
сохраняются. Повторный скан только выбирает; память Products/TransportPlaces
восстанавливается при reset. Удалённое/чужое/отсутствующее место отклоняется без
смены выбора; до заказа ожидается ШК заказа. Процесс Ready → ResolvingBarcode →
Ready использует прежние рёбра; выбор и завершение распознавания атомарны.
Диалоги и busy игнорируют сканы, dispose подавляет поздний результат.

Окно «Информация о заказе» показывает актуальные ШК ТМ из текущего runtime,
обновляет список при создании/удалении/reload и позволяет копировать их для
ручного ввода в сканер. Просмотр и копирование не запускают сценарий;
ввод ШК использует тот же путь распознавания, без новых переходов машин.


## Командные штрихкоды

[command-barcode-input](../../../openspec/changes/archive/2026-11-01-command-barcode-input/design.md) реализован.
Известные CMD:* распознаются локально: CONTAINER — весь контейнер, ALL — весь
фильтр, PRODUCT — весь товарный фильтр, LINE/NEXT — одинаковая следующая строка,
QTY — количество выделенной строки; RETURN/RETURN-ALL/RETURN-QTY используют
активное ТМ, а не все ТМ в Products. Доступность сверена с legacy-матрицей.
После исполненной команды очищаются источник и оба выделения; отмена количества
сохраняет предшествующий контекст. UI-origin сохраняет прежние guards и retry.
Ручной ввод CMD завершается Enter, сканерный — Tab; общий KeyboardManager
разрешает только CMD:CANCEL в editable quantity, без загрязнения числа и без
второго DOM-слушателя. Во время запроса и в DeleteConfirmation команды игнорируются.
Новых состояний, рёбер и API мутаций нет; известная команда не вызывает resolveBarcode.


Команды представлены неизменяемым объектом `ShipmentCommand` из `command-input.ts`.
Строковые идентификаторы и таблица штрихкодов скрыты внутри модуля. UI создаёт
команды статическими фабриками (`cancel()`, `requestTransferQuantity()` и т. д.),
а резолвер возвращает тот же тип. Для ветвления используются геттеры `isCancel`,
`isQuantityTransfer` и другие; `id` доступен для истории и React key.
Доступность и выполнение остаются ответственностью оркестратора. Кнопки продолжают
вызывать UI-методы, сохраняя отличия области действия и очистки контекста от сканов.
