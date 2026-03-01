# Соглашения и стандарты Frontend

## Стили

### CSS Modules

Все компоненты стилизуются через CSS Modules. Глобальные стили используются только для CSS-переменных и базового сброса.

**Именование файлов**: `ComponentName.module.css` — файл стилей лежит рядом с компонентом.

```
src/components/ui/Button/
  Button.tsx
  Button.module.css
```

**Использование в компоненте**:

```tsx
import styles from "./Button.module.css";

export function Button({ children, variant = "primary" }: ButtonProps) {
  return (
    <button className={`${styles.button} ${styles[variant]}`}>
      {children}
    </button>
  );
}
```

**Запрещено**: inline-стили (`style={{}}`), глобальные CSS-классы для компонентов, styled-components, Tailwind CSS.

### CSS-переменные

Все цвета, размеры и общие значения определяются как CSS-переменные в `globals.css`. Компоненты используют только переменные — захардкоженные значения цветов запрещены.

```css
/* src/app/globals.css */
:root {
  /* Основные цвета */
  --background: #ffffff;
  --foreground: #171717;

  /* Акцентные цвета */
  --neon-blue: #00d4ff;
  --neon-blue-hover: #00b8e6;
  --neon-blue-light: rgba(0, 212, 255, 0.1);

  /* Текст */
  --text-primary: #171717;
  --text-secondary: #6b7280;
  --text-muted: #9ca3af;

  /* Границы и фон */
  --border-color: #e5e7eb;
  --surface: #f9fafb;
  --surface-hover: #f3f4f6;

  /* Отступы */
  --container-padding: 1rem;
  --section-gap: 4rem;

  /* Радиусы */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;

  /* Тени */
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.05);
  --shadow-md: 0 4px 6px rgba(0, 0, 0, 0.1);
  --shadow-lg: 0 10px 15px rgba(0, 0, 0, 0.1);
}
```

**Использование в CSS Modules**:

```css
/* Button.module.css */
.button {
  background: var(--neon-blue);
  color: var(--background);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}

.button:hover {
  background: var(--neon-blue-hover);
}
```

### Dark Mode

Тёмная тема активируется через класс `dark` на элементе `<html>`. CSS-переменные переопределяются для тёмного режима.

```css
/* globals.css */
html.dark {
  --background: #0a0a0a;
  --foreground: #ededed;
  --text-primary: #ededed;
  --text-secondary: #9ca3af;
  --border-color: #2d2d2d;
  --surface: #1a1a1a;
  --surface-hover: #252525;
}
```

Компонентам не нужна специальная логика для dark mode — они автоматически подхватывают переопределённые переменные.

### Responsive Design

Подход **mobile-first** — базовые стили для мобильных, расширение через `@media (min-width: ...)`.

**Breakpoints**:

| Имя | Ширина | Описание |
|-----|--------|----------|
| sm | 640px | Большие мобильные |
| md | 768px | Планшеты |
| lg | 1024px | Десктоп |

```css
/* Пример mobile-first */
.grid {
  display: grid;
  grid-template-columns: 1fr;          /* Мобильный: 1 колонка */
  gap: 1rem;
}

@media (min-width: 640px) {
  .grid {
    grid-template-columns: repeat(2, 1fr);  /* sm: 2 колонки */
  }
}

@media (min-width: 768px) {
  .grid {
    grid-template-columns: repeat(3, 1fr);  /* md: 3 колонки */
  }
}

@media (min-width: 1024px) {
  .grid {
    grid-template-columns: repeat(4, 1fr);  /* lg: 4 колонки */
    gap: 1.5rem;
  }
}
```

## Компоненты

### Именование файлов

| Тип файла | Регистр | Пример |
|-----------|---------|--------|
| Компоненты (.tsx) | PascalCase | `Header.tsx`, `OrderCard.tsx`, `AuthProvider.tsx` |
| Утилиты (.ts) | camelCase | `api.ts`, `auth.ts`, `formatDate.ts` |
| Стили (.module.css) | PascalCase (по имени компонента) | `Header.module.css`, `OrderCard.module.css` |
| Страницы | `page.tsx` (фиксированное имя) | `src/app/catalog/page.tsx` |
| Layouts | `layout.tsx` (фиксированное имя) | `src/app/(dashboard)/layout.tsx` |

### Экспорт компонентов

Используй **named export** — не `export default`.

```tsx
// Правильно
export function Header() {
  return <header>...</header>;
}

// Неправильно
export default function Header() {
  return <header>...</header>;
}
```

Исключение: файлы `page.tsx` и `layout.tsx` — Next.js требует `export default` для этих файлов.

```tsx
// src/app/catalog/page.tsx — исключение, default export обязателен
export default function CatalogPage() {
  return <main>...</main>;
}
```

### Структура компонента

Порядок внутри файла компонента:

1. `"use client"` (если клиентский)
2. Импорты
3. Типы / интерфейсы (если локальные)
4. Компонент (named export)

```tsx
"use client";

import { useState } from "react";
import styles from "./Counter.module.css";

interface CounterProps {
  initialValue?: number;
}

export function Counter({ initialValue = 0 }: CounterProps) {
  const [count, setCount] = useState(initialValue);

  return (
    <div className={styles.counter}>
      <span>{count}</span>
      <button onClick={() => setCount(count + 1)}>+</button>
    </div>
  );
}
```

## SEO (только site)

SEO-оптимизация применяется только к приложению **site**. Админ-панель не индексируется поисковыми системами.

### Metadata API

Каждая страница определяет метаданные через статический объект `metadata` или функцию `generateMetadata`.

```tsx
// src/app/page.tsx — статические метаданные
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Batler — аренда оборудования",
  description: "Платформа аренды профессионального оборудования",
  openGraph: {
    title: "Batler — аренда оборудования",
    description: "Платформа аренды профессионального оборудования",
    type: "website",
  },
};

export default function HomePage() {
  return <main>...</main>;
}
```

```tsx
// src/app/catalog/[id]/page.tsx — динамические метаданные
import type { Metadata } from "next";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct(params.id);

  return {
    title: `${product.name} — аренда | Batler`,
    description: product.description,
    openGraph: {
      title: product.name,
      description: product.description,
      images: [product.imageUrl],
    },
  };
}
```

### robots.ts

Файл `src/app/robots.ts` управляет индексацией.

```ts
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/"],
    },
    sitemap: "https://batler.ru/sitemap.xml",
  };
}
```

### sitemap.ts

Файл `src/app/sitemap.ts` генерирует XML-карту сайта.

```ts
import type { MetadataRoute } from "next";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await getAllProducts();

  const productUrls = products.map((product) => ({
    url: `https://batler.ru/catalog/${product.id}`,
    lastModified: product.updatedAt,
  }));

  return [
    { url: "https://batler.ru", lastModified: new Date() },
    { url: "https://batler.ru/catalog", lastModified: new Date() },
    { url: "https://batler.ru/about", lastModified: new Date() },
    ...productUrls,
  ];
}
```

### JSON-LD Structured Data

Для улучшения отображения в поисковой выдаче добавляй JSON-LD разметку.

```tsx
export default function HomePage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Batler",
    description: "Платформа аренды профессионального оборудования",
    url: "https://batler.ru",
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <main>...</main>
    </>
  );
}
```

## Константы

Все брендовые константы хранятся в `src/app/constants/brand.ts`. Захардкоженные строки с названием бренда, контактами, описаниями в компонентах запрещены.

```ts
// src/app/constants/brand.ts
export const BRAND = {
  name: "Batler",
  description: "Платформа аренды профессионального оборудования",
  url: "https://batler.ru",
  contacts: {
    email: "info@batler.ru",
    phone: "+7 (999) 000-00-00",
  },
} as const;
```

Использование:

```tsx
import { BRAND } from "@/app/constants/brand";

export function Footer() {
  return (
    <footer>
      <p>{BRAND.name} — {BRAND.description}</p>
      <a href={`mailto:${BRAND.contacts.email}`}>{BRAND.contacts.email}</a>
    </footer>
  );
}
```

## Форматирование кода

### Prettier (.prettierrc)

```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 100,
  "tabWidth": 2,
  "useTabs": false,
  "bracketSpacing": true,
  "arrowParens": "always"
}
```

Ключевые правила:

- **semi: true** — точка с запятой обязательна
- **singleQuote: false** — двойные кавычки для строк
- **trailingComma: "all"** — висячая запятая везде (аргументы функций, массивы, объекты)
- **printWidth: 100** — максимальная длина строки 100 символов

### ESLint

Конфигурация ESLint основана на рекомендуемых наборах правил:

```json
{
  "extends": [
    "next/core-web-vitals",
    "plugin:@typescript-eslint/recommended",
    "prettier"
  ]
}
```

- **next/core-web-vitals** — правила Next.js, включая проверку Core Web Vitals (Image, Link, Font)
- **@typescript-eslint/recommended** — строгие правила TypeScript (no-explicit-any, no-unused-vars)
- **prettier** — отключает правила форматирования ESLint, чтобы не конфликтовать с Prettier

Prettier и ESLint работают совместно: ESLint проверяет качество кода, Prettier — форматирование.
