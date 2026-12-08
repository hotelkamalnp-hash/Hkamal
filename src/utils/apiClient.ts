/**
 * Centralized API Client & In-Memory Auth Token Manager
 *
 * Security policy: Auth Bearer tokens live strictly in JS module memory
 * (never persisted to localStorage or sessionStorage) alongside HttpOnly session cookies.
 */

let inMemoryAuthToken: string | null = null;

export function getApiBaseUrl(): string {
  return ((import.meta.env.VITE_API_BASE_URL as string) || '').trim().replace(/\/+$/, '');
}

export function apiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const base = getApiBaseUrl();
  const normalized = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return base ? `${base}${normalized}` : normalized;
}

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function clearAuthToken(): void {
  inMemoryAuthToken = null;
}

export function buildAuthHeaders(extraHeaders?: HeadersInit): Headers {
  const headers = new Headers(extraHeaders);
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  return headers;
}

export async function apiFetch(endpoint: string, init: RequestInit = {}): Promise<Response> {
  const headers = buildAuthHeaders(init.headers);
  return fetch(apiUrl(endpoint), {
    ...init,
    headers,
    credentials: init.credentials ?? 'include',
  });
}
