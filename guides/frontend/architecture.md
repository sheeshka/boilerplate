# Архитектура Frontend

## Два приложения

Платформа состоит из двух независимых Next.js-приложений:

| Приложение | Назначение | Директория | Порт |
|------------|-----------|------------|------|
| **site** | Публичный сайт (лендинг, каталог, SEO) | `project/site/` | 3000 |
| **admin** | Админпанель (управление контентом, пользователями) | `project/admin/` | 3001 |

Каждое приложение — самостоятельный Next.js-проект со своим `package.json`, конфигурацией и деплоем. Общий код между ними не шарится — каждое приложение полностью автономно.

## Next.js 16 App Router

### Файловая маршрутизация

Маршруты определяются структурой файлов в `src/app/`. Каждая папка — сегмент URL, файл `page.tsx` — точка входа маршрута.

```
src/app/
  page.tsx            → /
  about/
    page.tsx          → /about
  catalog/
    page.tsx          → /catalog
    [id]/
      page.tsx        → /catalog/:id
```

### Route Groups

Route groups (папки в круглых скобках) группируют маршруты без влияния на URL. Используются для разделения зон с разной логикой:

```
src/app/
  (auth)/             → маршруты без защиты (login, register)
    login/
      page.tsx        → /login
  (dashboard)/        → маршруты с AuthProvider (защищённая зона)
    orders/
      page.tsx        → /orders
    layout.tsx        → общий layout с AuthProvider
```

Route group `(auth)` не оборачивается в `AuthProvider` — это публичные страницы.
Route group `(dashboard)` оборачивается в `AuthProvider` — доступ только для авторизованных.

### Layouts

Layout — общая обёртка для группы маршрутов. Файл `layout.tsx` в папке применяется ко всем вложенным маршрутам.

```tsx
// src/app/(dashboard)/layout.tsx
import { AuthProvider } from "@/providers/auth-provider";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
```

Корневой `layout.tsx` в `src/app/` — обёртка всего приложения (html, body, глобальные стили, шрифты).

## Server Components vs Client Components

### Server Components (по умолчанию)

Все компоненты в App Router — серверные по умолчанию. Используй серверные компоненты когда:

- Компонент только отображает данные (нет интерактивности)
- Нужен прямой доступ к серверным ресурсам
- Компонент не использует хуки (`useState`, `useEffect`, `useContext`)
- Компонент не использует браузерные API (`window`, `document`, `localStorage`)
- Компонент не обрабатывает пользовательские события (`onClick`, `onChange`)

### Client Components ("use client")

Добавляй директиву `"use client"` в начало файла когда:

- Компонент использует React-хуки (`useState`, `useEffect`, `useRef`, `useContext`)
- Компонент обрабатывает пользовательские события (`onClick`, `onChange`, `onSubmit`)
- Компонент использует браузерные API (`localStorage`, `window`, `IntersectionObserver`)
- Компонент использует сторонние библиотеки, работающие только в браузере

```tsx
"use client";

import { useState } from "react";

export function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
```

### Принцип: серверное по умолчанию, клиентское по необходимости

Стратегия — выносить `"use client"` как можно глубже в дерево компонентов. Страница может быть серверной, а внутри неё — небольшой клиентский компонент с интерактивностью.

## CSS Modules

Стилизация выполняется через CSS Modules. Файл стилей именуется по шаблону `ComponentName.module.css` и лежит рядом с компонентом.

```
src/components/ui/Button/
  Button.tsx
  Button.module.css
```

Использование:

```tsx
import styles from "./Button.module.css";

export function Button({ children }: { children: React.ReactNode }) {
  return <button className={styles.button}>{children}</button>;
}
```

Для составных классов:

```tsx
<div className={`${styles.card} ${isActive ? styles.active : ""}`}>
```

## Структура директорий

```
src/
  app/                        — страницы и маршруты (App Router)
    (auth)/                   — публичные маршруты (login, register)
    (dashboard)/              — защищённые маршруты
    constants/                — константы приложения
      brand.ts                — брендинг (название, описание, контакты)
    globals.css               — глобальные стили и CSS-переменные
    layout.tsx                — корневой layout
    page.tsx                  — главная страница (/)

  components/                 — переиспользуемые компоненты
    layout/                   — структурные компоненты (Header, Footer, Sidebar)
    ui/                       — UI-компоненты (Button, Input, Modal, Card)

  lib/                        — утилиты и хелперы
    api.ts                    — базовые функции для HTTP-запросов (apiFetch, authFetch)
    auth.ts                   — функции работы с токенами и авторизацией

  providers/                  — React Context Providers
    auth-provider.tsx         — AuthProvider, useAuth hook
```

### Назначение каждой директории

- **`src/app/`** — только страницы, layouts и route groups. Бизнес-логика и UI-компоненты сюда не помещаются.
- **`src/components/layout/`** — компоненты, формирующие каркас страницы: Header, Footer, Sidebar, Navigation.
- **`src/components/ui/`** — атомарные UI-элементы: Button, Input, Modal, Card, Badge, Spinner. Не содержат бизнес-логики.
- **`src/lib/`** — утилитарные модули. `api.ts` — функции для HTTP-запросов к backend. `auth.ts` — работа с JWT-токенами.
- **`src/providers/`** — React Context Providers для глобального состояния (авторизация, тема и т.д.).
- **`src/app/constants/`** — константы приложения. `brand.ts` содержит название бренда, описания, контактные данные.

## Конфигурация

### next.config.ts

```ts
const nextConfig = {
  output: "standalone",    // для Docker-образа (минимальный размер)
  // ...
};
```

`output: "standalone"` — Next.js собирает автономный сервер, который не требует `node_modules` в production. Используется в Docker-образе для минимизации размера.

### TypeScript (tsconfig.json)

```json
{
  "compilerOptions": {
    "strict": true,
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
```

- **strict mode** — включён. Все типы должны быть явно определены, `any` не допускается без обоснования.
- **path alias `@/*`** — используй `@/components/ui/Button` вместо `../../../components/ui/Button`. Все импорты внутри `src/` делай через `@/`.

### Пример импорта с path alias

```tsx
import { Button } from "@/components/ui/Button";
import { authFetch } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { BRAND } from "@/app/constants/brand";
```
