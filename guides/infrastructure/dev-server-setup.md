# Настройка dev-сервера

> VPS: Ubuntu 24.04, 2 vCPU, 4 GB RAM, 20 GB SSD

## Схема

```mermaid
graph TB
    subgraph Internet
        USER[Браузер]
    end

    subgraph VPS ["VPS (Ubuntu 24.04)"]
        subgraph Docker
            TRAEFIK[Traefik :80/:443<br/>SSL + Basic Auth]
            SITE[site :3000<br/>Next.js]
            ADMIN[admin :3000<br/>Next.js]
            BACKEND[backend :8000<br/>FastAPI]
            PG[(PostgreSQL :5432)]
        end
    end

    USER -->|bydev.ru| TRAEFIK
    USER -->|admin.bydev.ru| TRAEFIK
    TRAEFIK -->|Host: bydev.ru| SITE
    TRAEFIK -->|Host: admin.bydev.ru| ADMIN
    TRAEFIK -->|PathPrefix: /api| BACKEND
    BACKEND --> PG
```

## 1. Подключение (с локалки)

```bash
# Сбросить старый fingerprint (если сервер переустанавливался)
ssh-keygen -R 46.173.26.159

# Подключиться как root
ssh root@46.173.26.159
```

_Смотри пароль в менеджере паролей (см. changes)._

## 2. Базовая настройка

```bash
# Обновить систему
apt update && apt upgrade -y

# Создать пользователя (задать пароль — он нужен для sudo)
adduser deploy
usermod -aG sudo deploy

# Проверить что группа sudo назначена
groups deploy
# должно быть: deploy ... sudo

# SSH-ключ для deploy
su - deploy
mkdir -p ~/.ssh && chmod 700 ~/.ssh
```

На **локалке** (новый терминал) — узнать свой публичный ключ:

```bash
cat ~/.ssh/id_ed25519.pub
# или если RSA: cat ~/.ssh/id_rsa.pub
# если ключа нет: ssh-keygen -t ed25519
```

На **сервере** (в сессии deploy) — вставить ключ:

```bash
echo "<вставить содержимое .pub>" > ~/.ssh/authorized_keys
```

Проверить подключение (с локалки):

```bash
ssh deploy@46.173.26.159
# должен зайти без пароля
```

## 3. Отключить вход по паролю

```bash
sudo nano /etc/ssh/sshd_config
```

```
PasswordAuthentication no
PermitRootLogin no
```

```bash
sudo systemctl restart ssh
```

## 4. Firewall

```bash
sudo ufw allow 22
sudo ufw allow 80
sudo ufw allow 443
sudo ufw enable
```

## 5. Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker deploy
# перезайти чтобы группа подхватилась
exit
ssh deploy@46.173.26.159
```

## 6. SSH-ключ для GitHub

```bash
ssh-keygen -t ed25519 -C "deploy-server"
cat ~/.ssh/id_ed25519.pub
```

Скопировать вывод → GitHub → Settings → SSH and GPG keys → New SSH key.

## 7. Проект

```bash
cd ~
git clone git@github.com:maxijack/edavmp.git edavmp
cd edavmp/project
cp .env.example .env
nano .env
```

```env
POSTGRES_USER=edavmp
POSTGRES_PASSWORD=<сгенерировать>
POSTGRES_DB=edavmp
DOMAIN=bydev.ru
ACME_EMAIL=admin@bydev.ru
```

> ACME email передаётся через `TRAEFIK_CERTIFICATESRESOLVERS_LETSENCRYPT_ACME_EMAIL=${ACME_EMAIL}` в `docker-compose.prod.yml`, т.к. Traefik не раскрывает env-переменные в своём YAML-конфиге.

## 8. DNS

A-записи у регистратора домена:

```
bydev.ru       → 46.173.26.159
admin.bydev.ru → 46.173.26.159
```

## 9. Запуск

```bash
cd ~/edavmp/project
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

## 10. Деплой-скрипт

Создать `~/edavmp/deploy.sh`:

```bash
#!/bin/bash
cd ~/edavmp
git pull origin dev
cd project
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

```bash
chmod +x ~/edavmp/deploy.sh
```

Деплой с локалки:

```bash
ssh deploy@46.173.26.159 "bash ~/edavmp/deploy.sh"
```

## 11. Basic Auth (закрыть dev)

```bash
# Сгенерировать хэш (на сервере)
sudo apt install apache2-utils
htpasswd -nb dev <пароль>
```

Результат добавить в Traefik middleware.

## 12. Доступ для другого разработчика

Получить его публичный SSH-ключ (`~/.ssh/id_ed25519.pub`) и добавить на сервере:

```bash
# >> чтобы не затереть свой ключ
echo "ssh-ed25519 AAAAC3... programmer@email" >> /home/deploy/.ssh/authorized_keys
```

После этого он подключается: `ssh deploy@46.173.26.159`

Доступ к GitHub-репозиторию настраивается отдельно (GitHub → Settings → Collaborators).
