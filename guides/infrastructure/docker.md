# Docker конфигурация

## Сервисы

Проект состоит из 5 сервисов:

| Сервис   | Образ / Dockerfile         | Порт внутри | Назначение                  |
|----------|----------------------------|-------------|-----------------------------|
| traefik  | traefik:v3.x               | 80, 443     | Reverse-proxy, маршрутизация |
| site     | frontend/site/Dockerfile   | 3000        | Публичный сайт (Next.js)    |
| admin    | frontend/admin/Dockerfile  | 3000        | Админ-панель (Next.js)       |
| backend  | backend/Dockerfile         | 8000        | API (FastAPI)                |
| postgres | postgres:16                | 5432        | База данных PostgreSQL       |

## Docker Compose файлы

### docker-compose.yml — базовый

Содержит полное описание всех сервисов, сетей и volumes. Используется как основа, поверх которой накладываются override-файлы.

Что включает:

- **Сервисы**: все 5 сервисов с базовыми настройками
- **Сети**: `web`, `internal`
- **Volumes**: `postgres_data`
- **Labels**: Traefik labels для автодискавери (роутеры, сервисы)
- **Healthcheck**: проверка готовности postgres (`pg_isready`), backend (`curl /api/health`)

Структура:

```yaml
services:
  traefik:
    image: traefik:v3.x
    networks:
      - web
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro

  site:
    build: ./frontend/site
    networks:
      - web
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.site.rule=Host(`${DOMAIN}`)"
      - "traefik.http.services.site.loadbalancer.server.port=3000"

  admin:
    build: ./frontend/admin
    networks:
      - web
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.admin.rule=Host(`admin.${DOMAIN}`)"
      - "traefik.http.services.admin.loadbalancer.server.port=3000"

  backend:
    build: ./backend
    networks:
      - web
      - internal
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.backend.rule=Host(`${DOMAIN}`) && PathPrefix(`/api`)"
      - "traefik.http.services.backend.loadbalancer.server.port=8000"
    depends_on:
      postgres:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/api/health"]
      interval: 30s
      timeout: 10s
      retries: 3

  postgres:
    image: postgres:16
    networks:
      - internal
    volumes:
      - postgres_data:/var/lib/postgresql/data
    env_file:
      - .env
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"]
      interval: 10s
      timeout: 5s
      retries: 5

networks:
  web:
    driver: bridge
  internal:
    driver: bridge

volumes:
  postgres_data:
```

### docker-compose.override.yml — dev

Автоматически подхватывается при `docker compose up`. Настраивает окружение для локальной разработки.

Что добавляет:

- **Порты**: traefik 80:80, 8080:8080 (dashboard), postgres 5434:5432
- **Hot-reload volumes**: монтирование исходного кода внутрь контейнеров
- **Команды dev-серверов**: `uvicorn --reload`, `npm run dev`
- **Postgres порт 5434** — чтобы не конфликтовать с локальным PostgreSQL

```yaml
services:
  traefik:
    ports:
      - "80:80"
      - "8080:8080"
    volumes:
      - ./traefik/traefik.dev.yml:/etc/traefik/traefik.yml:ro
      - ./traefik/dynamic:/etc/traefik/dynamic:ro

  site:
    volumes:
      - ./frontend/site:/app
      - /app/node_modules
      - /app/.next
    command: npm run dev

  admin:
    volumes:
      - ./frontend/admin:/app
      - /app/node_modules
      - /app/.next
    command: npm run dev
    env_file:
      - ./frontend/admin/.env.local

  backend:
    volumes:
      - ./backend:/app
    command: uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
    env_file:
      - ./backend/.env

  postgres:
    ports:
      - "5434:5432"
```

### docker-compose.prod.yml — production

Используется явно через `-f` флаг. Настраивает HTTPS, production-оптимизации.

Что добавляет:

- **HTTPS labels**: TLS через Let's Encrypt для всех роутеров
- **Traefik prod конфиг**: `traefik.prod.yml` с HTTPS entrypoint и сертификатами
- **ACME email**: передаётся через env-переменную Traefik (т.к. Traefik не интерполирует `${VAR}` в своём YAML)

```yaml
services:
  traefik:
    environment:
      - TRAEFIK_CERTIFICATESRESOLVERS_LETSENCRYPT_ACME_EMAIL=${ACME_EMAIL}
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./traefik/traefik.prod.yml:/etc/traefik/traefik.yml:ro
      - ./traefik/dynamic:/etc/traefik/dynamic:ro
      - ./traefik/certs:/letsencrypt

  site:
    labels:
      - "traefik.http.routers.site.tls=true"
      - "traefik.http.routers.site.tls.certresolver=letsencrypt"

  admin:
    labels:
      - "traefik.http.routers.admin.tls=true"
      - "traefik.http.routers.admin.tls.certresolver=letsencrypt"

  backend:
    labels:
      - "traefik.http.routers.backend.tls=true"
      - "traefik.http.routers.backend.tls.certresolver=letsencrypt"
    env_file:
      - ./backend/.env
```

## Сети

| Сеть     | Назначение                                         |
|----------|----------------------------------------------------|
| web      | Связь traefik с сервисами (site, admin, backend)   |
| internal | Связь сервисов с БД (backend ↔ postgres)           |

Принцип: postgres доступен только из сети `internal`, внешний трафик к нему не проходит. Traefik работает только в сети `web`.

```
traefik ──web──┬── site
               ├── admin
               └── backend ──internal── postgres
```

## Volumes

| Volume        | Назначение                                  |
|---------------|---------------------------------------------|
| postgres_data | Персистентное хранилище данных PostgreSQL    |

Volume `postgres_data` сохраняет данные БД между перезапусками контейнеров. При `docker compose down` данные сохраняются. Для полной очистки: `docker compose down -v`.

## Dockerfile backend

2-stage build: builder собирает зависимости через Poetry, runtime содержит только Python и установленные пакеты.

```dockerfile
# Stage 1: builder
FROM python:3.12-slim AS builder

RUN pip install poetry
WORKDIR /app
COPY pyproject.toml poetry.lock ./
RUN poetry config virtualenvs.create false \
    && poetry install --no-interaction --no-ansi --only main

# Stage 2: runtime
FROM python:3.12-slim

WORKDIR /app
COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin
COPY . .

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

Ключевые моменты:
- Poetry используется только в builder-стадии, в runtime не попадает
- `virtualenvs.create false` — пакеты ставятся глобально
- `--only main` — dev-зависимости не включаются в production-образ

## Dockerfile frontend

3-stage build: deps устанавливает node_modules, builder собирает Next.js, runner запускает standalone-приложение.

```dockerfile
# Stage 1: deps
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: builder
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Stage 3: runner
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

CMD ["node", "server.js"]
```

Ключевые моменты:
- Standalone output — Next.js собирается в автономный сервер без node_modules
- Минимальный финальный образ содержит только server.js, статику и public
- Используется для обоих фронтенд-сервисов (site и admin)

## Переменные окружения

### Корневой .env

Используется docker-compose для postgres и общих настроек.

```env
# PostgreSQL
POSTGRES_USER=app
POSTGRES_PASSWORD=secret
POSTGRES_DB=app

# Domain
DOMAIN=localhost

# Production
ACME_EMAIL=admin@example.com

# Seed
SEED_PASSWORD=admin123
```

### backend/.env

Переменные для FastAPI-приложения.

```env
# PostgreSQL
POSTGRES_USER=app
POSTGRES_PASSWORD=secret
POSTGRES_DB=app
POSTGRES_HOST=postgres
POSTGRES_PORT=5432

# CORS
CORS_ORIGINS=http://localhost,http://admin.localhost

# JWT
JWT_PRIVATE_KEY_PATH=/app/keys/private.pem
JWT_PUBLIC_KEY_PATH=/app/keys/public.pem
JWT_ALGORITHM=RS256
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=30

# Seed
SEED_PASSWORD=admin123
```

### frontend/admin/.env.local

Переменные для админ-панели Next.js.

```env
NEXT_PUBLIC_API_URL=http://localhost/api
```

Важно: `NEXT_PUBLIC_` префикс делает переменную доступной на клиенте. В production значение должно содержать `https://`.
