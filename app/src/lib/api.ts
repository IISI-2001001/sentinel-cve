/**
 * Installs a thin interceptor around window.fetch for same-origin `/api/` calls:
 *  - adds the CSRF header the backend requires on state-changing requests,
 *  - always sends the HttpOnly login cookie,
 *  - emits UNAUTHORIZED_EVENT on a 401 so the app can return to the login page.
 * Every existing `fetch('/api/...')` call site goes through it without per-call changes.
 */
export const UNAUTHORIZED_EVENT = 'sentinel:unauthorized';

let installed = false;

export function installApiInterceptor(): void {
  if (installed) return;
  installed = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    if (!url.startsWith('/api/')) return originalFetch(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('X-Requested-With', 'SentinelCVE');
    const res = await originalFetch(input, { ...init, headers, credentials: 'same-origin' });
    if (res.status === 401 && !url.startsWith('/api/auth/login')) {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    return res;
  };
}

export async function readError(res: Response, fallback = '操作失敗'): Promise<string> {
  const data = await res.json().catch(() => ({}));
  return data.error || data.message || `${fallback} (HTTP ${res.status})`;
}
