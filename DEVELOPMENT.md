# Разработка ShipmentBuilder

## Окружение

Используйте Node.js 24 и pnpm. Установите зависимости командой `pnpm install --frozen-lockfile` и запустите приложение через `pnpm dev`. Vite показывает адрес для открытия в браузере.

Единственная точка входа приложения — `src/main.tsx`. Она загружает `public/commands.yaml` и монтирует React-страницу в `#root`. Контекст в `src/integration/` создаёт отдельную сессию, клавиатурный обработчик и контейнер порталов. При открытии автоматически загружается демонстрационный заказ `ORD-001`.

## Проверки

- `pnpm typecheck` — проверка TypeScript.
- `pnpm test` — модульные тесты.
- `pnpm lint` — ESLint.
- `pnpm format:check` — проверка форматирования.
- `SHIPMENT_DEV_URL=http://127.0.0.1:5173 pnpm test:browser` — браузерная проверка при запущенном dev-сервере. Для неё нужен Chromium Playwright (`pnpm exec playwright install chromium`).

## Локальный API

Основные бизнес-операции используют демобэкенд. Для ручных запросов к настоящему API создайте `.env.development.local` по образцу `.env.development.example`. Переменные `VITE_DEV_*` задают токен и контекст сессии, `DEV_API_PROXY_TARGET` — адрес сервера для Vite proxy. Не добавляйте локальный env-файл в Git. После изменения переменных перезапустите сервер. Кнопка запросов отображается только при `VITE_SHOW_API_TEST_BUTTON=true`.

## Код

Сценарии и границы оркестратора описаны в [docs/Shipment_Orchestrator.md](docs/Shipment_Orchestrator.md) и [docs/Shipment_Scenarios.md](docs/Shipment_Scenarios.md). Команды и горячие клавиши описаны в [src/features/command-config/README.md](src/features/command-config/README.md) и [src/features/keyboard-input/README.md](src/features/keyboard-input/README.md).
