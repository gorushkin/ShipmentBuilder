# ShipmentBuilder

Самостоятельный прототип интерфейса формирования транспортных мест. Исходный фронт перенесён из `S3/Web/shipment_builder`; рабочие сценарии и демоданные находятся в `src/`.

## Запуск

Нужны Node.js 24 и pnpm. Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Откройте адрес Vite, напечатанный в терминале. При запуске интерфейс загружает демонстрационный заказ `ORD-001`. Команды сканера можно вводить в главном поле, завершая Enter или Tab. Конфигурация команд загружается из `public/commands.yaml`.

## Проверки

```sh
pnpm typecheck
pnpm test
pnpm lint
pnpm format:check
```

Для браузерной проверки запустите dev-сервер и укажите его адрес:

```sh
SHIPMENT_DEV_URL=http://127.0.0.1:5173 pnpm test:browser
```

Подробнее: [DEVELOPMENT.md](DEVELOPMENT.md).

## Локальный API

Бизнес-операции прототипа работают на демоданных. Ручная проверка API доступна через кнопку при `VITE_SHOW_API_TEST_BUTTON=true`. Для неё скопируйте `.env.development.example` в `.env.development.local` и задайте тестовые реквизиты и `DEV_API_PROXY_TARGET`. Локальный файл исключён из Git. После его изменения перезапустите Vite.

Архитектура и сценарии: [docs/Shipment_Orchestrator.md](docs/Shipment_Orchestrator.md), [docs/Shipment_Scenarios.md](docs/Shipment_Scenarios.md).
