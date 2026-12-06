'use client';

import { useTranslations } from 'next-intl';

/** Error returned by the API with a stable code. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** Same-origin JSON call to the API. Cookies travel automatically; writes are JSON so the CSRF check passes. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      credentials: 'same-origin',
      headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const type = response.headers.get('content-type') ?? '';
  const payload = type.includes('application/json') ? await response.json().catch(() => ({})) : null;
  if (!response.ok) throw new ApiError(response.status, (payload as { error?: string } | null)?.error ?? 'generic');
  return payload as T;
}

export const fetcher = <T>(path: string) => api<T>(path);

/** Maps an API error to a translated message. */
export function useErrorMessage() {
  const t = useTranslations('errors');
  return (error: unknown) => {
    const code = error instanceof ApiError ? error.code : 'generic';
    return t.has(code) ? t(code) : t('generic');
  };
}
