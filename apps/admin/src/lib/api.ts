// The production CMS proxies /api/ to Nest through Nginx. Keeping browser requests
// same-origin avoids CORS/cookie problems and, importantly, prevents a development
// localhost value from being compiled into the production bundle.
export function resolveApiUrl(configuredUrl: string | undefined, production: boolean): string {
  if (production) return '/api/v1';
  const url = configuredUrl?.trim();
  return url ? url.replace(/\/+$/, '') : '/api/v1';
}

const API_URL = resolveApiUrl(import.meta.env.VITE_API_URL, import.meta.env.PROD);
const CONNECTION_ERROR =
  'ارتباط با سرور برقرار نشد. لطفاً اتصال شبکه را بررسی کنید و دوباره تلاش کنید.';
const INVALID_RESPONSE_ERROR = 'پاسخ نامعتبر از سرور دریافت شد. لطفاً دوباره تلاش کنید.';

async function request(path: string, options: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, options);
  } catch {
    // fetch rejects for network, DNS, TLS, CORS and unreachable-server failures.
    // Do not expose the browser's unhelpful English "Failed to fetch" message.
    throw new Error(CONNECTION_ERROR);
  }
}

async function responseBody<T>(response: Response): Promise<T & { error?: { message?: string } }> {
  try {
    return (await response.json()) as T & { error?: { message?: string } };
  } catch {
    throw new Error(response.status >= 500 ? CONNECTION_ERROR : INVALID_RESPONSE_ERROR);
  }
}

export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = localStorage.getItem('salimvand.accessToken');
  const response = await request(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: 'include',
  });
  if (!response.ok)
    throw new Error(response.status >= 500 ? CONNECTION_ERROR : 'دریافت فایل گزارش ناموفق بود');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

async function refreshAccessToken(): Promise<string | null> {
  const response = await request('/auth/refresh', { method: 'POST', credentials: 'include' });
  if (!response.ok) return null;
  const body = await responseBody<{ data?: { accessToken?: string } }>(response);
  const token = body.data?.accessToken;
  if (token) localStorage.setItem('salimvand.accessToken', token);
  return token ?? null;
}

export async function api<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const token = localStorage.getItem('salimvand.accessToken');
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData))
    headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await request(path, { ...options, headers, credentials: 'include' });
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return api<T>(path, options, false);
    localStorage.removeItem('salimvand.accessToken');
  }
  const body = await responseBody<T>(response);
  if (!response.ok) {
    const message =
      body.error?.message ?? (response.status >= 500 ? CONNECTION_ERROR : 'خطا در ارتباط با سرور');
    // Server faults carry a short diagnostic code (e.g. a Prisma error code);
    // show it so the operator can report the exact cause.
    const detail = (body as { error?: { detail?: string } }).error?.detail;
    throw new Error(response.status >= 500 && detail ? `${message} (کد: ${detail})` : message);
  }
  return body;
}

/** Cursor-paginated list endpoints answer one page at a time; this drains the
 * cursor chain so the list pages keep their "everything is searchable
 * client-side" behaviour. The hard page cap keeps a broken cursor loop from
 * running forever. */
export async function fetchAllPages<T>(
  path: string,
  options: { limit?: number; maxPages?: number } = {},
): Promise<T[]> {
  const limit = options.limit ?? 200;
  const maxPages = options.maxPages ?? 50;
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    const joiner = path.includes('?') ? '&' : '?';
    const result = await api<{ data: T[]; nextCursor: string | null }>(
      `${path}${joiner}${params.toString()}`,
    );
    rows.push(...result.data);
    if (!result.nextCursor) return rows;
    cursor = result.nextCursor;
  }
  return rows;
}
