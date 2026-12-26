import { useAuthStore, type AuthUserDTO } from '@/store/auth.store';
import type { ApiResponse } from '@krikbuzz/shared';

const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        useAuthStore.getState().clearSession();
        return null;
      }
      const json = (await res.json()) as ApiResponse<{
        accessToken: string;
        user: AuthUserDTO;
      }>;
      if (json.ok) {
        useAuthStore.getState().setSession(json.data.user, json.data.accessToken);
        return json.data.accessToken;
      }
      useAuthStore.getState().clearSession();
      return null;
    } catch {
      useAuthStore.getState().clearSession();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const token = useAuthStore.getState().accessToken;
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && retryOn401 && !path.includes('/api/auth/')) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, options, false);
    }
  }

  let json: ApiResponse<T> | null = null;
  try {
    json = (await res.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError(res.status, 'BAD_RESPONSE', 'Invalid response from server');
  }

  if (!res.ok || !json.ok) {
    const err = !json.ok ? json.error : { code: 'HTTP_ERROR', message: res.statusText };
    throw new ApiClientError(res.status, err.code, err.message, err.details);
  }

  return json.data;
}

