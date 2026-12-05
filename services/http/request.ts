import type { Context } from 'hono';
import type { StatusCode } from 'hono/utils/http-status';
import { accountCopy, isAuthErrorCode, localizedAuthError, preferredAccountLocale } from '../../src/account/copy.ts';

export class RequestError extends Error {
  status: StatusCode;

  constructor(message: string, status: StatusCode = 400) {
    super(message);
    this.status = status;
  }
}

export function rejectRequest(message: string, status?: StatusCode): never {
  throw new RequestError(message, status);
}

export async function readBody(c: Context, limit: number, tooLarge: string): Promise<string> {
  const reader = c.req.raw.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => undefined);
        rejectRequest(tooLarge, 413);
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    reader.releaseLock();
  }
}

export async function readJson(c: Context, limit = 16000) {
  const raw = await readBody(c, limit, 'Eingabe zu groß.');
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    rejectRequest('Ungültige Eingabe.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) rejectRequest('Ungültige Eingabe.');
  return input as Record<string, unknown>;
}

export function setLanguage(c: Context) {
  const locale = preferredAccountLocale(c.req.query('lang') ?? null, c.req.header('accept-language') ?? null);
  c.header('Content-Language', locale);
  c.header('Vary', 'Accept-Language');
  return locale;
}

export function errorResponse(error: Error, c: Context, accountApi: boolean) {
  const status = 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status <= 599
    ? error.status as StatusCode
    : 500;
  const code = 'code' in error && isAuthErrorCode(error.code) ? error.code : null;
  const locale = accountApi ? setLanguage(c) : 'de';
  const message = code
    ? localizedAuthError(locale, code)
    : (locale === 'en' || status >= 500) ? accountCopy[locale].genericError : error.message;
  return c.json({ error: message, ...(code ? { code } : {}) }, status as Parameters<typeof c.json>[1]);
}
