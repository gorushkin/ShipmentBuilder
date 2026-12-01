# Локальная авторизация API

`sessionAuth` предоставляет `getToken()`, `getSession()`, `getHeaders()` и `getBaseUrl()` для ручных запросов к API во время разработки. Значения читаются из `VITE_DEV_AUTH_TOKEN`, `VITE_DEV_USERNAME`, `VITE_DEV_ENVIRONMENT` и `VITE_DEV_WAREHOUSE`. Адрес запросов проходит через Vite proxy, заданный `DEV_API_PROXY_TARGET`.

Методы проверяют нужные поля при вызове и выбрасывают `SessionAuthError`, если поле отсутствует. Импорт сервиса не требует реквизитов: интерфейс с демоданными работает без них. Токен сервис не обновляет; после замены значений в `.env.development.local` перезапустите Vite.
