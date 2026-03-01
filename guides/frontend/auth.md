# JWT Аутентификация на Frontend

## Общая схема

Аутентификация построена на двух JWT-токенах:

| Токен | Хранение | Время жизни | Назначение |
|-------|----------|-------------|------------|
| **Access token** | В памяти (переменная модуля) | Короткий (15-30 мин) | Авторизация API-запросов |
| **Refresh token** | `localStorage` | Длинный (7-30 дней) | Получение нового access token |

Access token хранится в памяти (переменная в `lib/auth.ts`), а не в `localStorage` — это безопаснее, так как недоступен из XSS-атак. При перезагрузке страницы access token теряется, но восстанавливается через refresh token.

## Файлы

### lib/auth.ts — работа с токенами

Модуль управляет хранением токенов и предоставляет функции авторизации.

```ts
// Переменная модуля — access token в памяти
let accessToken: string | null = null;

// --- Управление токенами ---

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getRefreshToken(): string | null {
  return localStorage.getItem("refresh_token");
}

export function setRefreshToken(token: string | null): void {
  if (token) {
    localStorage.setItem("refresh_token", token);
  } else {
    localStorage.removeItem("refresh_token");
  }
}

export function clearTokens(): void {
  accessToken = null;
  localStorage.removeItem("refresh_token");
}

// --- Хелперы проверки доступа ---

export function hasAdminAccess(user: User): boolean {
  return !user.roles.includes('client');
}

export async function tryRestoreSession(): Promise<User | null> {
  const rt = getRefreshToken();
  if (!rt) return null;
  try {
    await refresh();
    const user = await getMe();
    if (!hasAdminAccess(user)) {
      clearTokens();
      return null;
    }
    return user;
  } catch {
    clearTokens();
    return null;
  }
}

// --- API-функции авторизации ---

export async function login(email: string, password: string): Promise<TokenResponse> {
  // POST /auth/login → получить access_token + refresh_token
  // Сохранить оба токена
}

export async function refresh(): Promise<TokenResponse> {
  const rt = getRefreshToken();
  if (!rt) throw new Error('No refresh token available');
  // POST /auth/refresh с refresh_token
  // При успехе: обновить оба токена
}

export async function getMe(): Promise<User> {
  // GET /auth/me с access token
  // Вернуть данные текущего пользователя
}

export async function logout(): Promise<void> {
  // POST /auth/logout
  // clearTokens() в finally
}
```

#### hasAdminAccess(user)

Единая точка проверки доступа к админ-панели. Используется в `AuthProvider` (через `tryRestoreSession`) и на странице логина. Если правила доступа изменятся — менять только здесь.

#### tryRestoreSession()

Выполняет полную цепочку восстановления сессии: проверка refresh token → refresh → getMe → проверка роли. Возвращает `User | null`. Используется в `AuthProvider` и на странице логина, что исключает дублирование логики.

### lib/api.ts — HTTP-клиент

Два уровня функций для запросов к backend API.

```ts
const API_BASE = process.env.NEXT_PUBLIC_API_URL;

// --- Базовый fetch без авторизации ---

export async function apiFetch<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    throw new ApiError(res.status, await res.json());
  }

  return res.json();
}

// --- Fetch с авторизацией и автоматическим refresh ---

export async function authFetch<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<T> {
  const token = getAccessToken();

  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options?.headers,
    },
    ...options,
  });

  // При 401 — попытка refresh
  if (res.status === 401) {
    const refreshed = await refresh();

    if (!refreshed) {
      // Refresh не удался — перенаправить на логин
      window.location.href = "/login";
      throw new AuthError("Session expired");
    }

    // Повторить запрос с новым токеном
    const newToken = getAccessToken();
    const retryRes = await fetch(`${API_BASE}${endpoint}`, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${newToken}`,
        ...options?.headers,
      },
      ...options,
    });

    if (!retryRes.ok) {
      throw new ApiError(retryRes.status, await retryRes.json());
    }

    return retryRes.json();
  }

  if (!res.ok) {
    throw new ApiError(res.status, await res.json());
  }

  return res.json();
}
```

### providers/auth-provider.tsx — AuthContext и AuthProvider

React Context для управления состоянием авторизации во всём приложении.

```tsx
'use client';

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { type User, tryRestoreSession, logout as logoutApi } from '@/lib/auth';

type AuthContextValue = {
  user: User | null;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function init() {
      const me = await tryRestoreSession();
      if (!me) {
        router.replace('/login');
      } else {
        setUser(me);
      }
      setIsLoading(false);
    }

    init();
  }, [router]);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } finally {
      setUser(null);
      router.replace('/login');
    }
  }, [router]);

  if (isLoading) return null;
  if (!user) return null;

  return (
    <AuthContext.Provider value={{ user, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
```

Ключевые изменения по сравнению с наивной реализацией:
- **`tryRestoreSession()`** — вся логика восстановления сессии вынесена в `lib/auth.ts`, в провайдере остаётся только вызов и обработка результата
- **`isLoading` не экспортируется в контекст** — потребители `useAuth()` видят только `user` и `logout`, так как к моменту рендера детей `isLoading` гарантированно `false`
- **`useCallback` для `logout`** — стабильная ссылка, не вызывает перерендеров потребителей

## Flow авторизации

```mermaid
sequenceDiagram
    participant U as Пользователь
    participant F as Frontend
    participant B as Backend API

    U->>F: Вводит email + пароль
    F->>B: POST /auth/login
    B-->>F: access_token + refresh_token
    F->>F: setAccessToken(access) + setRefreshToken(refresh)
    F->>F: Редирект на (dashboard)

    Note over F: Обычный API-запрос
    F->>B: GET /api/orders (Authorization: Bearer access_token)
    B-->>F: 200 OK + данные

    Note over F: Access token истёк
    F->>B: GET /api/orders (Authorization: Bearer expired_token)
    B-->>F: 401 Unauthorized
    F->>B: POST /auth/refresh (refresh_token)
    B-->>F: Новые access_token + refresh_token
    F->>F: Обновить токены
    F->>B: GET /api/orders (Authorization: Bearer new_access_token)
    B-->>F: 200 OK + данные

    Note over F: Refresh token тоже истёк
    F->>B: POST /auth/refresh (expired_refresh_token)
    B-->>F: 401 Unauthorized
    F->>F: clearTokens()
    F->>F: Редирект на /login
```

## Route Groups и защита маршрутов

### Структура

```
src/app/
  (auth)/                 — БЕЗ AuthProvider (публичные страницы)
    login/
      page.tsx
    register/
      page.tsx
    layout.tsx            — минимальный layout без авторизации

  (dashboard)/            — С AuthProvider (защищённые страницы)
    orders/
      page.tsx
    profile/
      page.tsx
    layout.tsx            — layout с AuthProvider
```

### Layout для (auth) — без защиты

```tsx
// src/app/(auth)/layout.tsx
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="auth-container">{children}</div>;
}
```

### Layout для (dashboard) — с защитой

```tsx
// src/app/(dashboard)/layout.tsx
import { AuthProvider } from "@/providers/auth-provider";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
```

`AuthProvider` автоматически проверяет авторизацию при монтировании. Если пользователь не авторизован — редирект на `/login`. Если авторизован — рендер `children`.

## Role-based Access

### Единая точка проверки — `hasAdminAccess`

Логика проверки доступа к админ-панели определена в одном месте — `lib/auth.ts`:

```ts
export function hasAdminAccess(user: User): boolean {
  return !user.roles.includes('client');
}
```

Если правила доступа изменятся (новые роли, whitelist вместо blacklist) — менять только эту функцию.

### Проверка в AuthProvider

`AuthProvider` использует `tryRestoreSession()`, которая внутри вызывает `hasAdminAccess`. Если пользователь не прошёл проверку — токены очищаются, возвращается `null`, и провайдер перенаправляет на `/login`.

### Проверка на странице логина

На странице логина `tryRestoreSession()` проверяет, авторизован ли пользователь (для автоматического редиректа на `/dashboard`). После ручного логина проверяется `hasAdminAccess`:

```tsx
// src/app/(auth)/login/page.tsx
import { login, getMe, tryRestoreSession, hasAdminAccess } from '@/lib/auth';

// В useEffect — автоматический редирект авторизованного пользователя
useEffect(() => {
  tryRestoreSession().then((user) => {
    if (user) router.replace('/dashboard');
    else setChecking(false);
  });
}, [router]);

// В handleSubmit — проверка после ручного логина
await login(email, password);
const user = await getMe();
if (!hasAdminAccess(user)) {
  setError('Нет доступа');
  return;
}
router.push('/dashboard');
```

### Разница между site и admin

| Аспект            | site                    | admin                                      |
|-------------------|-------------------------|---------------------------------------------|
| Кто может войти   | Все пользователи        | Только не-client (admin, supplier и т.д.)   |
| Проверка роли     | Не нужна                | `hasAdminAccess()` в AuthProvider и на логине |
| Публичные страницы | Лендинг, каталог, о нас | Только логин                                |
