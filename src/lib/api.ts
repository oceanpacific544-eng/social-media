// In-memory JWT token holder (never persisted to localStorage or sessionStorage)
let memorySessionToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setSessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function setOnUnauthorized(handler: (() => void) | null) {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  latestData?: unknown;
  constructor(message: string, status: number, latestData?: unknown) {
    super(message);
    this.status = status;
    this.latestData = latestData;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memorySessionToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    if (onUnauthorizedHandler && memorySessionToken) {
      onUnauthorizedHandler();
    }
    const errBody = await res.json().catch(() => ({ error: 'Session expired.' }));
    throw new ApiError(errBody.error || 'Unauthorized', 401);
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: 'Request failed.' }));
    throw new ApiError(errBody.error || 'Request failed.', res.status, errBody.latestData);
  }

  return (await res.json()) as T;
}
