# Инструкция деплоя

## Локальная разработка

Пошаговая настройка проекта для разработки на локальной машине.

### 1. Создать корневой .env

```bash
cp .env.example .env
```

Заполнить значения: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DOMAIN=localhost`.

### 2. Создать backend/.env

```bash
cp backend/.env.example backend/.env
```

Заполнить значения: подключение к PostgreSQL, `CORS_ORIGINS`, JWT-настройки, `SEED_PASSWORD`.

### 3. Сгенерировать JWT-ключи

```bash
cd backend && ./generate_keys.sh
```

Скрипт создает пару RSA-ключей (private.pem, public.pem) для JWT RS256 аутентификации.

### 4. Установить зависимости фронтенда

```bash
cd frontend/site && npm install
```

```bash
cd frontend/admin && npm install
```

Зависимости нужны для hot-reload в dev-режиме, так как `node_modules` монтируются внутрь контейнеров.

### 5. Запустить сервисы

```bash
docker compose up
```

Docker Compose автоматически подхватывает `docker-compose.yml` + `docker-compose.override.yml` (dev-конфигурация).

Сервисы будут доступны:
- Сайт: `http://localhost`
- Админка: `http://admin.localhost`
- API: `http://localhost/api`
- API docs: `http://localhost/api/docs`
- Traefik dashboard: `http://localhost:8080`
- PostgreSQL: `localhost:5434`

### 6. Создать миграцию

```bash
docker exec app-backend alembic revision --autogenerate -m "Initial"
```

Alembic анализирует модели SQLAlchemy и генерирует файл миграции с DDL-операциями.

### 7. Применить миграцию

```bash
docker exec app-backend alembic upgrade head
```

Выполняет все неприменённые миграции, создавая таблицы в базе данных.

### Итоговый порядок команд

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cd backend && ./generate_keys.sh && cd ..
cd frontend/site && npm install && cd ../..
cd frontend/admin && npm install && cd ../..
docker compose up
docker exec app-backend alembic revision --autogenerate -m "Initial"
docker exec app-backend alembic upgrade head
```

## Production

Настройка проекта для production-сервера.

### 1. Настроить переменные окружения

В корневом `.env`:

```env
DOMAIN=example.com
ACME_EMAIL=admin@example.com
POSTGRES_PASSWORD=<надёжный-пароль>
SEED_PASSWORD=<надёжный-пароль>
```

### 2. Настроить CORS

В `backend/.env` указать CORS с `https://`:

```env
CORS_ORIGINS=https://example.com,https://admin.example.com
```

### 3. Настроить API URL для админки

В `frontend/admin/.env.local`:

```env
NEXT_PUBLIC_API_URL=https://example.com/api
```

### 4. Запустить production-сборку

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Флаги:
- `-f docker-compose.yml -f docker-compose.prod.yml` — базовый конфиг + production overlay (без dev override)
- `-d` — detached mode, контейнеры работают в фоне
- `--build` — пересборка образов из Dockerfile

### Чек-лист перед production-запуском

- [ ] `DOMAIN` содержит реальный домен (не localhost)
- [ ] `ACME_EMAIL` — валидный email для Let's Encrypt
- [ ] `POSTGRES_PASSWORD` — надёжный пароль
- [ ] `CORS_ORIGINS` содержит `https://` URL-ы
- [ ] `NEXT_PUBLIC_API_URL` содержит `https://` URL
- [ ] DNS A-записи настроены для домена и поддомена admin
- [ ] Порты 80 и 443 открыты на сервере
- [ ] JWT-ключи сгенерированы (`generate_keys.sh`)

## Деплой на сервер

Пример автоматизации деплоя через SSH.

### Команда деплоя

```bash
ssh deploy@server './deploy.sh'
```

### Скрипт deploy.sh

```bash
#!/bin/bash
set -e

cd /opt/app

git pull origin main

docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

echo "Deploy completed"
```

Скрипт выполняет:
1. `git pull` — получает последние изменения из репозитория
2. `docker compose up --build` — пересобирает и перезапускает контейнеры

Скрипт должен лежать на сервере и иметь права на выполнение (`chmod +x deploy.sh`).

## Управление контейнерами

### Остановка

```bash
docker compose down
```

Останавливает и удаляет контейнеры. Volumes (данные PostgreSQL) сохраняются.

Для полной очистки с удалением данных:

```bash
docker compose down -v
```

### Логи

Просмотр логов конкретного сервиса в реальном времени:

```bash
docker compose logs -f backend
```

Все логи:

```bash
docker compose logs -f
```

Логи с ограничением по количеству строк:

```bash
docker compose logs --tail=100 backend
```

### Перезапуск отдельного сервиса

```bash
docker compose restart backend
```

### Пересборка и перезапуск отдельного сервиса

```bash
docker compose up -d --build backend
```

### Выполнение команды внутри контейнера

```bash
docker exec app-backend alembic upgrade head
```

```bash
docker exec -it app-backend bash
```
