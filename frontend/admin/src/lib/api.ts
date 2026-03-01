const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? '';

type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
};

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, data: unknown) {
    super(`API error: ${status}`);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(
  endpoint: string,
  options: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, token, headers: customHeaders } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...customHeaders,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

let refreshPromise: Promise<void> | null = null;

export async function authFetch<T>(
  endpoint: string,
  options: Omit<RequestOptions, 'token'> = {},
): Promise<T> {
  const { getAccessToken, refresh, clearTokens } = await import('./auth');

  try {
    return await apiFetch<T>(endpoint, {
      ...options,
      token: getAccessToken(),
    });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      throw error;
    }

    if (!refreshPromise) {
      refreshPromise = refresh()
        .then(() => {})
        .catch(() => {
          clearTokens();
          if (typeof window !== 'undefined') {
            window.location.href = '/login';
          }
          throw error;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    await refreshPromise;

    return apiFetch<T>(endpoint, {
      ...options,
      token: getAccessToken(),
    });
  }
}
