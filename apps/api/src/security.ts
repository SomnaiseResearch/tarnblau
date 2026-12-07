import { normalizeEmail } from '@tarnblau/core';
import { rateLimit, resolveSession } from '@tarnblau/platform';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { z } from 'zod';
import { type ApiEnv, ApiError } from './context.ts';

const MAX_BODY = 64 * 1024;

/**
 * Response headers for a JSON API. The only HTML it renders is the unsubscribe confirmation, which may use its own
 * inline styles and post its form to itself, nothing else.
 */
export const securityHeaders: MiddlewareHandler<ApiEnv> = async (c, next) => {
  await next();
  const page = c.res.headers.get('content-type')?.startsWith('text/html') ?? false;
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header(
    'Content-Security-Policy',
    page
      ? "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"
      : "default-src 'none'; frame-ancestors 'none'",
  );
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
  if (c.get('deps').config.TB_PUBLIC_ORIGIN.startsWith('https://')) {
    c.header('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  }
};

/**
 * CSRF defence for cookie-authenticated requests: state-changing requests must be JSON and come from our own
 * origin, the website's or the app's (Origin header, or Sec-Fetch-Site: same-origin when a browser omits Origin).
 */
export const sameOrigin: MiddlewareHandler<ApiEnv> = async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next();
  const { TB_PUBLIC_ORIGIN, TB_APP_ORIGIN } = c.get('deps').config;
  const expected = [TB_PUBLIC_ORIGIN, TB_APP_ORIGIN].flatMap((value) => (value ? [new URL(value).origin] : []));
  const origin = c.req.header('origin');
  const site = c.req.header('sec-fetch-site');
  if (origin ? !expected.includes(origin) : site !== 'same-origin') throw new ApiError(403, 'origin-mismatch');
  const type = c.req.header('content-type')?.split(';')[0]?.trim();
  const length = Number(c.req.header('content-length') ?? 0);
  if (length > MAX_BODY) throw new ApiError(413, 'body-too-large');
  if (c.req.method !== 'DELETE' && type !== 'application/json') throw new ApiError(415, 'json-required');
  return next();
};

/** Parses and validates a JSON body. */
export async function body<T extends z.ZodType>(c: Context<ApiEnv>, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    const text = await c.req.text();
    if (text.length > MAX_BODY) throw new ApiError(413, 'body-too-large');
    raw = text ? JSON.parse(text) : {};
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'invalid-json');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, 'invalid-input');
  return parsed.data;
}

/**
 * A pseudonymous key for the client, derived with the blind-index key. Raw IP addresses are never stored;
 * X-Forwarded-For is only trusted behind our own proxy.
 */
export const clientKey: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const deps = c.get('deps');
  const forwarded = deps.trustProxy ? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() : undefined;
  const address =
    forwarded ||
    (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress ||
    'unknown';
  c.set('clientKey', deps.vault.index('client', address).toString('hex').slice(0, 32));
  return next();
};

/** Rejects with 429 when the key exceeded the limit in the window. */
export async function limit(c: Context<ApiEnv>, scope: string, key: string, max: number, windowSeconds: number) {
  const { db, now } = c.get('deps');
  if (!(await rateLimit(db, `${scope}:${key}`, max, windowSeconds, now()))) throw new ApiError(429, 'rate-limited');
}

/** Rate-limit key for an e-mail address that never contains the address itself. */
export function emailKey(c: Context<ApiEnv>, email: string): string {
  const normalized = normalizeEmail(email) ?? email.toLowerCase();
  return c.get('deps').vault.index('rate-email', normalized).toString('hex').slice(0, 32);
}

export function cookieName(c: Context<ApiEnv>): string {
  return c.get('deps').config.TB_PUBLIC_ORIGIN.startsWith('https://') ? '__Host-tb_session' : 'tb_session';
}

export function setSessionCookie(c: Context<ApiEnv>, token: string, maxAgeSeconds: number) {
  const secure = c.get('deps').config.TB_PUBLIC_ORIGIN.startsWith('https://');
  setCookie(c, cookieName(c), token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: maxAgeSeconds });
}

export function clearSessionCookie(c: Context<ApiEnv>) {
  const secure = c.get('deps').config.TB_PUBLIC_ORIGIN.startsWith('https://');
  deleteCookie(c, cookieName(c), { path: '/', secure });
}

/** Requires a signed-in session. `stage` "mfa" admits sessions that still need the second factor. */
export function requireSession(
  options: { stage?: 'mfa' | 'full'; verified?: boolean } = {},
): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const token = getCookie(c, cookieName(c));
    const deps = c.get('deps');
    const resolved = token ? await resolveSession(deps.db, token, deps.now()) : null;
    if (!resolved || !token) throw new ApiError(401, 'signed-out');
    if ((options.stage ?? 'full') !== resolved.session.stage) throw new ApiError(401, 'mfa-required');
    if (options.verified !== false && !resolved.user.emailVerifiedAt) throw new ApiError(403, 'unverified');
    if (resolved.renewed) {
      const seconds = Math.floor((resolved.session.expiresAt.getTime() - deps.now().getTime()) / 1000);
      setSessionCookie(c, token, seconds);
    }
    c.set('session', resolved.session);
    c.set('user', resolved.user);
    c.set('token', token);
    return next();
  };
}

export function requireRole(...roles: Array<'operator' | 'admin'>): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    if (!roles.includes(c.get('user').role as 'operator' | 'admin')) throw new ApiError(403, 'forbidden');
    return next();
  };
}

/** Sensitive actions (export, deletion, disabling 2FA) need a password confirmation in the last 10 minutes. */
export function requireRecentAuth(c: Context<ApiEnv>) {
  const at = c.get('session').reauthenticatedAt;
  if (!at || c.get('deps').now().getTime() - at.getTime() > 10 * 60_000) throw new ApiError(403, 'reauth-required');
}
