# Псевдобэк заказа

Самостоятельный объект в памяти. Подключён к активному оркестратору через PseudoBackendAdapter.
Методы возвращают Promise без искусственных задержек и HTTP-сервера.

```ts
import { MockShipmentApi, OrderNotFoundError, type ShipmentApi } from '@/features/shipment-api';

const api: ShipmentApi = new MockShipmentApi();
const scanned = await api.resolveBarcode('O00001');
if (scanned.type === 'order') {
    try {
        const shipment = await api.getOrder(scanned.id);
        console.info(shipment.order, shipment.containers, shipment.products);
    } catch (error) {
        if (error instanceof OrderNotFoundError) console.info(error.orderId);
        else throw error;
    }
}
```

`getOrder(orderId)` возвращает полный `MockShipmentData`, совместимый с `ShipmentData`,
с обязательным `order.scanBarcode`. Неизвестный ID отклоняет Promise с `OrderNotFoundError`.
Каждый ответ — глубокая копия: его изменение не влияет на последующие запросы.

`resolveBarcode(barcode)` возвращает `{ type: 'order' | 'container' | 'product', id }`
или `{ type: 'unknown' }`. Пробелы по краям и регистр не учитываются.
Моковые `scanBarcode` начинаются с O/C/P: `O00001`, `C00001`, `P00001`.
Правильный префикс без полного совпадения в моках возвращает unknown.
ТМ, команды и коды маркировки пока не распознаются.

Данные для обоих методов создаются одной фабрикой на основе `createDemoData()`.
`scanBarcode` служит для распознавания; отображаемые `barcode`, `code`, `number`
исходные товары и контейнеры сохраняются; ТМ и распределение в начальном ответе пусты.

Текущий getOrder возвращает заказ без ТМ и распределения. createTransportPlace(orderId) выдаёт новое ТМ с идентификатором и порядком создания; transferContainer() пока не принимает аргументов и возвращает только ok. Создание не меняет исходный снимок getOrder: повторная загрузка начинает новую пустую сессию распределения.


`returnProduct()` асинхронно возвращает `{ ok: true }` без аргументов и не меняет
исходный снимок псевдобэка. Как и transferProduct, это разрешение на локальную
операцию; адаптер передаёт обычный отказ code/message либо преобразует исключение.
Активный оркестратор после разрешения возвращает выбранный товар в его источники.


`returnTransportPlace()` — отдельное асинхронное разрешение полного возврата ТМ,
без аргументов и мутации снимка псевдобэка. Адаптер сохраняет отказ code/message,
а исключение нормализует в transport-place-return-failed. Активный оркестратор
заранее фиксирует всё содержимое отфильтрованного ТМ и применяет его атомарно
только после разрешения; один запрос обслуживает все товары места.

## Удаление ТМ

deleteTransportPlace() возвращает Promise с ok:true либо code/message/ok:false.
Mock сейчас всегда разрешает операцию; снимок на псевдобэке не меняется.
Возврат содержимого и удаление выполняются локально атомарно после разрешения.


## Сканирование ТМ

[scan-transport-place](../../../openspec/changes/archive/2026-11-05-scan-transport-place/proposal.md) реализован.
resolveBarcode распознаёт transport-place по полному scanBarcode, включая ТМ,
выданные createTransportPlace текущего экземпляра. trim/регистр нормализуются;
неизвестный код не порождает ID. Реестр хранит независимые значения ШК/ID,
изменение возвращённого объекта не влияет на распознавание. Формат ТМ-NNN сохранён.
getOrder возвращает прежний исходный снимок без сохранения созданных мест и
распределения. Наличие распознанного места в текущем заказе проверяет оркестратор.
