import { apiFetch } from './api';

const RT_KEY = 'refresh_token';

let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(RT_KEY);
}

export function setRefreshToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(RT_KEY, token);
  } else {
    localStorage.removeItem(RT_KEY);
  }
}

export function clearTokens(): void {
  accessToken = null;
  if (typeof window !== 'undefined') {
    localStorage.removeItem(RT_KEY);
  }
}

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

// --- Auth API ---

type TokenResponse = {
  access_token: string;
  refresh_token: string;
  token_type: string;
};

export type User = {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  roles: string[];
};

export async function login(
  email: string,
  password: string,
): Promise<TokenResponse> {
  const data = await apiFetch<TokenResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  setAccessToken(data.access_token);
  setRefreshToken(data.refresh_token);
  return data;
}

export async function refresh(): Promise<TokenResponse> {
  const rt = getRefreshToken();
  if (!rt) throw new Error('No refresh token available');
  const data = await apiFetch<TokenResponse>('/auth/refresh', {
    method: 'POST',
    body: { refresh_token: rt },
  });
  setAccessToken(data.access_token);
  setRefreshToken(data.refresh_token);
  return data;
}

export async function getMe(): Promise<User> {
  return apiFetch<User>('/auth/me', {
    token: getAccessToken(),
  });
}

export async function logout(): Promise<void> {
  try {
    await apiFetch<void>('/auth/logout', {
      method: 'POST',
      token: getAccessToken(),
    });
  } finally {
    clearTokens();
  }
}
