const CSRF_KEY = 'ais.csrf';
const SCHOOL_KEY = 'ais.schoolContext';
let csrfToken = sessionStorage.getItem(CSRF_KEY) ?? '';
let schoolContext = localStorage.getItem(SCHOOL_KEY) ?? '';
let refreshPromise: Promise<boolean> | null = null;

/** Super admin dapat memilih sekolah aktif; pengguna lain selalu terikat pada sekolah mereka. */
export function setSchoolContext(schoolId: string): void {
  schoolContext = schoolId;
  if (schoolId) localStorage.setItem(SCHOOL_KEY, schoolId);
  else localStorage.removeItem(SCHOOL_KEY);
}

export function getSchoolContext(): string {
  return schoolContext;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function setCsrfToken(token: string): void {
  csrfToken = token;
  sessionStorage.setItem(CSRF_KEY, token);
}

export function getCsrfToken(): string {
  return csrfToken;
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (response) => {
        if (!response.ok) return false;
        const data = (await response.json()) as { csrfToken: string };
        setCsrfToken(data.csrfToken);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }
  if (!response.ok) {
    const error = (payload ?? {}) as { error?: { code?: string; message?: string; details?: unknown }; message?: string };
    throw new ApiError(
      response.status,
      error.error?.code ?? 'REQUEST_FAILED',
      error.error?.message ?? error.message ?? 'Permintaan gagal.',
      error.error?.details,
    );
  }
  return payload as T;
}

export async function api<T = unknown>(path: string, options: ApiOptions = {}, retry = true): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers = new Headers(options.headers);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  // Gunakan URL absolut agar query parameter dapat ditambahkan dengan aman.
  const url = new URL(`/api${path}`, window.location.origin);
  if (schoolContext && !url.searchParams.has('schoolId')) {
    url.searchParams.set('schoolId', schoolContext);
  }

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    body,
    credentials: 'include',
  });

  if (response.status === 401 && retry && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshed = await tryRefresh();
    if (refreshed) return api<T>(path, options, false);
  }

  return parseResponse<T>(response);
}

export const apiClient = {
  get: <T>(path: string) => api<T>(path),
  post: <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => api<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body }),
  delete: <T>(path: string) => api<T>(path, { method: 'DELETE' }),
};
