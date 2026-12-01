# Переходы машин S3

Актуально на 1 ноября 2026 года. Три независимых графа на общем StateMachine.
Источник: src/features/state-machine/shipment-source-machine.ts и
src/features/state-machine/shipment-process-machine.ts. Legacy-граф находится
отдельно и активной формой не используется.

## Машина источника

| Из | Разрешённые цели |
|---|---|
| Unfiltered | ContainerFiltered, ProductFiltered |
| ContainerFiltered | Unfiltered, ProductFiltered |
| ProductFiltered | Unfiltered, ContainerFiltered |

Смена ID внутри того же фильтра сохраняет состояние. Выделение строки принадлежит
оркестратору и не меняет граф. Фильтр и source-state изменяются одной action.

## Машина процесса

| Из | Разрешённые цели |
|---|---|
| WaitingForOrder | ResolvingBarcode, LoadingOrder |
| Ready | ResolvingBarcode, LoadingOrder, QuantityInput, PreparingTransfer, CreatingTransportPlace, Returning, DeleteConfirmation, DeletingTransportPlace |
| QuantityInput | PreparingTransfer, Returning, Ready |
| ResolvingBarcode | WaitingForOrder, Ready, LoadingOrder, PreparingTransfer |
| LoadingOrder | Ready, WaitingForOrder |
| PreparingTransfer | CreatingTransportPlace, Transferring, Ready, QuantityInput |
| CreatingTransportPlace | Transferring, Ready, QuantityInput |
| Transferring | Ready, QuantityInput |
| Returning | Ready, QuantityInput |
| DeleteConfirmation | DeletingTransportPlace, Ready |
| DeletingTransportPlace | Ready |

Самопереход — no-op без валидации; canTransition(current) возвращает false.
Остальные отсутствующие рёбра бросают исключение, не меняя состояние.
Граф проверяет структурную допустимость, оркестратор выбирает продолжение по
типизированному контексту: resumeTarget распознавания, manual/for-transfer
создания и failureTarget переноса. Из CreatingTransportPlace нельзя возвращать
ручную операцию в QuantityInput только потому, что такое ребро существует.

## Основные пути

- Начальное открытие: WaitingForOrder → LoadingOrder → Ready или WaitingForOrder.
- Скан: доступное ожидание → ResolvingBarcode → его resumeTarget, загрузка или подготовка переноса.
- Перенос: Ready → PreparingTransfer → при необходимости CreatingTransportPlace → Transferring → Ready.
- Количество: Ready → QuantityInput → PreparingTransfer → создание/перенос; отказ → QuantityInput, успех → Ready.
- Ручное создание: Ready → CreatingTransportPlace → Ready.
- Возврат строки: Ready → Returning → Ready.
- Возврат количества: Ready → QuantityInput → Returning → Ready; отказ → QuantityInput.

Источник сохраняется независимо от этих путей. Успех может явно снять пустой
товарный фильтр; контейнерный сохраняется даже пустым. QuantityInput остаётся
видимым во время собственного переноса благодаря quantity-session.
При открытом количестве сканы кроме CMD:CANCEL игнорируются.

isProcessing истинно для ResolvingBarcode, LoadingOrder, PreparingTransfer,
CreatingTransportPlace, Transferring, Returning и DeletingTransportPlace. Во время этих фаз конкурирующие
действия игнорируются без очереди. Машина назначения имеет отдельный граф ниже; будущие возвраты не включены.

См. [контракт](S3_State_Machine_TZ.md), [архитектуру](Shipment_Orchestrator.md),
[каталог сценариев](Shipment_Scenarios.md) и
[план изменения](../openspec/changes/archive/2026-10-31-separate-shipment-state-machines/design.md).


## Граф назначения

[add-shipment-destination-machine](../openspec/changes/archive/2026-10-31-add-shipment-destination-machine/proposal.md):

| Из | Цели |
|---|---|
| TransportPlaces | Products, TransportPlaceFiltered |
| Products | TransportPlaces, TransportPlaceFiltered |
| TransportPlaceFiltered | TransportPlaces, Products |

Обычный селектор не выводит из фильтра. Выход — явный сброс к запомненному
виду либо reset заказа в TransportPlaces. Создание и выбор ТМ включают фильтр;
смена ID внутри фильтра не меняет состояние. Все изменения контекста атомарны.


## Рёбра возврата количества

[return-destination-product-quantity](../openspec/changes/archive/2026-10-31-return-destination-product-quantity/proposal.md): добавлены QuantityInput → Returning
и Returning → QuantityInput. Успех/отмена заканчиваются Ready. Контекст операции
выбирает failureTarget: для количества QuantityInput, для целой строки Ready.
Создание ТМ и PreparingTransfer в путь частичного возврата не входят.
Графы панелей не меняются и не восстанавливаются через save/restore.


## Путь полного возврата ТМ

[return-transport-place-contents](../openspec/changes/archive/2026-10-31-return-transport-place-contents/proposal.md): Ready → Returning → Ready,
новых рёбер нет. Тип операции и захваченное ТМ определяются контекстом,
а доступность дополнительно требует TransportPlaceFiltered и непустое место.
QuantityInput и восстановление панелей через checkpoint не используются.


## Удаление ТМ

[delete-transport-place](../openspec/changes/archive/2026-10-31-delete-transport-place/proposal.md) реализован.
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

[scan-transport-place](../openspec/changes/archive/2026-11-05-scan-transport-place/proposal.md) реализован.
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

[command-barcode-input](../openspec/changes/archive/2026-11-01-command-barcode-input/design.md) реализован.
Известные CMD:* распознаются локально: CONTAINER — весь контейнер, ALL — весь
фильтр, PRODUCT — весь товарный фильтр, LINE/NEXT — одинаковая следующая строка,
QTY — количество выделенной строки; RETURN/RETURN-ALL/RETURN-QTY используют
активное ТМ, а не все ТМ в Products. Доступность сверена с legacy-матрицей.
После исполненной команды очищаются источник и оба выделения; отмена количества
сохраняет предшествующий контекст. UI-origin сохраняет прежние guards и retry.
Ручной ввод CMD завершается Enter, сканерный — Tab; единый корень ввода
разрешает CMD:CANCEL в editable quantity только вне редактируемого поля.
Сканирование в самом поле подчиняется обычному редактированию и валидации. Во время запроса и в DeleteConfirmation команды игнорируются.
Новых состояний, рёбер и API мутаций нет; известная команда не вызывает resolveBarcode.

## Единый ввод команд и штрихкодов

Постоянное главное поле принимает и ручной ввод, и клавиатурный сканер. В свёрнутом
виде оно визуально скрыто, но смонтировано и фокусируемо. При открытии самостоятельного экрана фокус устанавливается сразу. Буква команды выполняется только
после Enter/Tab: например, N → Enter создаёт ТМ. Сканер завершает строку Tab,
ручной ввод — Enter; оба запускают один разбор. Таймаутов и определения устройства нет.

F2 сразу раскрывает/сворачивает поле, при раскрытии фокусирует его; F3 сразу
переключает историю без смены фокуса или частичного значения. Они работают из других
полей основного экрана, но приостановлены в модальных окнах, раскрытых списках и
вне приложения. V/H не являются заменами F2/F3.

Другой input полностью получает текст и локальные клавиши редактирования.
CMD:CANCEL из сфокусированного quantity не перехватывается. Вне полей диалога
его локальный приёмник разрешает только местные команды: E закрывает окно,
CMD:CANCEL отменяет editable quantity. Фоновые операции и entity-сканы недоступны.
После pointer-действий и закрытия диалога фокус возвращается в приёмник; намеренная
Tab-навигация и ввод во вне приложения не перехватываются. На границах контекста
частичный ввод очищается, во время busy нет очереди. Новых бизнес-состояний/рёбер нет.

Описание реализации: [unified-command-input](../openspec/changes/archive/2026-11-05-unified-command-input/design.md).
