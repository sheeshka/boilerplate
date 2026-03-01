# Traefik reverse-proxy

## Назначение

Traefik — reverse-proxy, который маршрутизирует входящие HTTP/HTTPS запросы к нужным сервисам на основе хоста и пути. Работает как единая точка входа для всего трафика.

Автодискавери: Traefik автоматически обнаруживает сервисы через Docker labels, без ручной правки конфигурации при добавлении новых сервисов.

## Маршруты

| Правило                        | Сервис          | Порт | Описание          |
|--------------------------------|-----------------|------|--------------------|
| Host(`localhost`)              | site:3000       | 3000 | Публичный сайт     |
| Host(`admin.localhost`)        | admin:3000      | 3000 | Админ-панель       |
| PathPrefix(`/api`)             | backend:8000    | 8000 | API                |

Схема маршрутизации:

```
Клиент
  │
  ▼
Traefik :80/:443
  │
  ├── Host(localhost) ──────────────► site:3000
  ├── Host(admin.localhost) ────────► admin:3000
  └── PathPrefix(/api) ────────────► backend:8000
```

В production домен `localhost` заменяется на значение переменной `DOMAIN` из `.env`.

## Dev режим (traefik.dev.yml)

Конфигурация для локальной разработки.

```yaml
api:
  dashboard: true
  insecure: true

entryPoints:
  web:
    address: ":80"

providers:
  docker:
    exposedByDefault: false
    network: web
  file:
    directory: /etc/traefik/dynamic
    watch: true

log:
  level: DEBUG
```

Ключевые настройки:
- **HTTP :80** — только HTTP, без TLS
- **Dashboard на :8080** — веб-интерфейс Traefik доступен по `http://localhost:8080`
- **Debug логи** — подробный вывод для отладки маршрутизации
- **exposedByDefault: false** — сервисы должны явно включать `traefik.enable=true` через labels
- **file provider** — загружает дополнительные роутеры из `traefik/dynamic/`

## Prod режим (traefik.prod.yml)

Конфигурация для production-сервера.

```yaml
entryPoints:
  web:
    address: ":80"
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https
  websecure:
    address: ":443"

providers:
  docker:
    exposedByDefault: false
    network: web
  file:
    directory: /etc/traefik/dynamic
    watch: true

certificatesResolvers:
  letsencrypt:
    acme:
      storage: /letsencrypt/acme.json
      httpChallenge:
        entryPoint: web

log:
  level: INFO
```

> **Примечание**: `email` для ACME передаётся через переменную окружения `TRAEFIK_CERTIFICATESRESOLVERS_LETSENCRYPT_ACME_EMAIL` в `docker-compose.prod.yml`, т.к. Traefik не поддерживает интерполяцию `${VAR}` в своём статическом YAML-конфиге.

Ключевые настройки:
- **HTTP -> HTTPS редирект** — все запросы на :80 перенаправляются на :443
- **Let's Encrypt** — автоматическое получение и обновление SSL-сертификатов
- **Info логи** — только важные сообщения, без debug-шума
- **httpChallenge** — верификация домена через HTTP-01 challenge на entryPoint `web`

## Dynamic config (traefik/dynamic/backend.yml)

Дополнительные роутеры, подгружаемые через file provider. Используется для маршрутов, которые неудобно описывать через Docker labels.

```yaml
http:
  routers:
    backend:
      rule: "Host(`localhost`) && PathPrefix(`/api`)"
      service: backend
      entryPoints:
        - web

    backend-secure:
      rule: "Host(`example.com`) && PathPrefix(`/api`)"
      service: backend
      entryPoints:
        - websecure
      tls:
        certResolver: letsencrypt

  services:
    backend:
      loadBalancer:
        servers:
          - url: "http://backend:8000"
```

Роутеры:
- **backend** — HTTP-роутер для dev-режима, entryPoint `web`
- **backend-secure** — HTTPS-роутер для production, entryPoint `websecure` с TLS

Файл автоматически перечитывается при изменении (`watch: true` в конфиге Traefik).

## Labels в docker-compose для автодискавери

Каждый сервис, который должен быть доступен через Traefik, содержит labels в `docker-compose.yml`:

```yaml
# Пример для site
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.site.rule=Host(`${DOMAIN}`)"
  - "traefik.http.routers.site.entrypoints=web"
  - "traefik.http.services.site.loadbalancer.server.port=3000"
  - "traefik.docker.network=web"
```

```yaml
# Пример для admin
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.admin.rule=Host(`admin.${DOMAIN}`)"
  - "traefik.http.routers.admin.entrypoints=web"
  - "traefik.http.services.admin.loadbalancer.server.port=3000"
  - "traefik.docker.network=web"
```

```yaml
# Пример для backend
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.backend.rule=Host(`${DOMAIN}`) && PathPrefix(`/api`)"
  - "traefik.http.routers.backend.entrypoints=web"
  - "traefik.http.services.backend.loadbalancer.server.port=8000"
  - "traefik.docker.network=web"
```

Принцип работы:
1. Traefik подключается к Docker socket (`/var/run/docker.sock`)
2. Обнаруживает контейнеры с label `traefik.enable=true`
3. Создает роутеры и сервисы на основе labels
4. Перестраивает конфигурацию при запуске/остановке контейнеров

## SSL: certificatesResolvers

Автоматическое получение SSL-сертификатов через Let's Encrypt.

```yaml
# traefik.prod.yml
certificatesResolvers:
  letsencrypt:
    acme:
      storage: /letsencrypt/acme.json
      httpChallenge:
        entryPoint: web
```

```yaml
# docker-compose.prod.yml — email передаётся через env
environment:
  - TRAEFIK_CERTIFICATESRESOLVERS_LETSENCRYPT_ACME_EMAIL=${ACME_EMAIL}
```

Процесс:
1. Traefik получает запрос на домен с TLS
2. Запрашивает сертификат у Let's Encrypt
3. Let's Encrypt отправляет HTTP-01 challenge на порт 80
4. Traefik отвечает на challenge через entryPoint `web`
5. Сертификат сохраняется в `/letsencrypt/acme.json`
6. Автоматическое обновление до истечения срока

Привязка к роутерам через labels:

```yaml
labels:
  - "traefik.http.routers.site.tls=true"
  - "traefik.http.routers.site.tls.certresolver=letsencrypt"
```

Важно: для работы SSL необходимо, чтобы домен был направлен на сервер (DNS A-запись), и порты 80/443 были открыты.
