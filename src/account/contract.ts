import { boolean, enum as enumeration, number, object, optional, nullable, string, safeParse } from 'zod/mini';
import { accountCopy, isAuthErrorCode, localizedAuthError } from './copy.ts';
import type { AccountLocale } from './copy.ts';

const verification = object({
  email: string(),
  delivery: enumeration(['accepted', 'queued', 'failed']),
  canResend: boolean(),
  resendAt: number(),
});
const reply = object({
  account: optional(nullable(object({ emailVerified: optional(boolean()) }))),
  verification: optional(nullable(verification)),
  signInRequired: optional(boolean()),
});
const errorReply = object({ code: optional(string()) });
export type Verification = typeof verification._zod.output;
type AuthAction = 'session' | 'signup' | 'login' | 'recover' | 'verification' | 'verify' | 'resend';

export async function callAuth(locale: AccountLocale, action: AuthAction, body?: Record<string, string>) {
  const fallback = accountCopy[locale].genericError;
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch('/api/auth/' + action + '?lang=' + locale, body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : undefined);
    payload = await response.json();
  } catch {
    throw new Error(fallback);
  }
  if (!response.ok) {
    const failure = safeParse(errorReply, payload);
    const code = failure.success && failure.data.code;
    throw new Error(isAuthErrorCode(code) ? localizedAuthError(locale, code) : fallback);
  }
  const result = safeParse(reply, payload);
  if (!result.success) throw new Error(fallback);
  return result.data;
}
