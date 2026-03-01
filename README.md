# Boilerplate — FastAPI + Next.js + Docker

Шаблон full-stack проекта: FastAPI backend, два Next.js frontend-приложения (site + admin), PostgreSQL, Traefik reverse-proxy, Docker Compose.

## Стек

| Слой | Технологии |
|------|-----------|
| **Backend** | FastAPI 0.115, SQLAlchemy 2.0 (async), asyncpg, Alembic, Pydantic, PyJWT (RS256), Poetry |
| **Frontend** | Next.js 16, React 19, TypeScript 5, CSS Modules |
| **Инфраструктура** | Docker Compose, Traefik 3.6, PostgreSQL 17, Let's Encrypt |

## Структура

```
boilerplate/
├── docker-compose.yml              # Базовая конфигурация
├── docker-compose.override.yml     # Локальная разработка (hot-reload)
├── docker-compose.prod.yml         # Production (HTTPS)
├── traefik/                        # Reverse-proxy конфигурация
├── backend/                        # FastAPI API
│   └── app/
│       ├── api/                    # HTTP-эндпоинты
│       ├── services/               # Бизнес-логика
│       ├── repositories/           # Доступ к данным
│       ├── models/                 # ORM-модели
│       ├── schemas/                # Pydantic-схемы
│       ├── utils/                  # Unit of Work, Repository
│       ├── core/                   # Config, DB, Security
│       └── migrations/             # Alembic
├── frontend/
│   ├── site/                       # Публичный сайт (Next.js)
│   └── admin/                      # Админпанель (Next.js + JWT auth)
└── guides/                         # Инструкции для разработки
    ├── backend/
    ├── frontend/
    └── infrastructure/
```

## Prerequisites

- Docker и Docker Compose
- OpenSSL (для генерации JWT-ключей)

## First Start — Локальная разработка

### 1. Создать .env файлы

```bash
# Корневой .env (PostgreSQL + Traefik)
cp .env.example .env

# Backend .env
cp backend/.env.example backend/.env
```

### 2. Сгенерировать JWT-ключи

```bash
cd backend && ./generate_keys.sh && cd ..
```

### 3. Установить зависимости frontend

```bash
cd frontend/site && npm install && cd ../..
cd frontend/admin && npm install && cd ../..
```

### 4. Запустить

```bash
docker compose up
```

### 5. Создать и применить миграции

```bash
# Создать миграцию
docker exec app-backend alembic revision --autogenerate -m "Initial tables"

# Применить
docker exec app-backend alembic upgrade head
```

### Доступные сервисы

| Сервис | URL |
|--------|-----|
| Сайт | http://localhost |
| Админпанель | http://admin.localhost |
| API | http://localhost/api/v1/health |
| Swagger | http://localhost/api/v1/docs |
| Traefik Dashboard | http://localhost:8080 |
| PostgreSQL | localhost:5434 |

## Production

### Подготовка

1. Настроить `.env`:
   - `DOMAIN=yourdomain.com`
   - `ACME_EMAIL=admin@yourdomain.com`
   - Сменить пароли

2. Настроить `backend/.env`:
   - `CORS_ORIGINS=https://yourdomain.com,https://admin.yourdomain.com`

3. Настроить `frontend/admin/.env.local`:
   - `NEXT_PUBLIC_API_URL=https://yourdomain.com/api/v1`

### Запуск

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

### Что происходит в production

- HTTP автоматически перенаправляется на HTTPS
- Let's Encrypt выпускает SSL-сертификаты
- Traefik Dashboard отключен
- PostgreSQL недоступна извне

## Сети Docker

```
┌─ web (external) ─────────────────┐
│  Traefik (80/443)                │
│    ├─ site (localhost)           │
│    ├─ admin (admin.localhost)    │
│    └─ backend (/api)             │
└──────────────────────────────────┘
        ↓
┌─ internal (private) ─────────────┐
│  PostgreSQL (5432)               │
└──────────────────────────────────┘
```

## Миграции

```bash
# Создать миграцию (после изменения модели)
docker exec app-backend alembic revision --autogenerate -m "описание"

# Применить все
docker exec app-backend alembic upgrade head

# Откатить последнюю
docker exec app-backend alembic downgrade -1

# Текущая ревизия
docker exec app-backend alembic current
```

## Guides

Подробные инструкции для разработки находятся в папке `guides/`:

- **Backend**: [architecture](guides/backend/architecture.md) · [new-entity](guides/backend/new-entity.md) · [security](guides/backend/security.md)
- **Frontend**: [architecture](guides/frontend/architecture.md) · [auth](guides/frontend/auth.md) · [conventions](guides/frontend/conventions.md)
- **Infrastructure**: [docker](guides/infrastructure/docker.md) · [traefik](guides/infrastructure/traefik.md) · [deployment](guides/infrastructure/deployment.md)
