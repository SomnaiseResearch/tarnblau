import type { Context } from 'hono';
import { sessionContext } from './session.ts';

export type HttpBindings = { Variables: { path: string; url: URL; host: string; secure: boolean } };

export const publicOrigin = process.env.PRIVACY_PUBLIC_ORIGIN ? new URL(process.env.PRIVACY_PUBLIC_ORIGIN) : null;
if (publicOrigin && (publicOrigin.protocol !== 'https:' || publicOrigin.href !== publicOrigin.origin + '/'))
  throw new Error('PRIVACY_PUBLIC_ORIGIN muss eine HTTPS-Herkunft ohne Pfad sein.');
export const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const verifyEmail = production || !!publicOrigin || process.env.PRIVACY_ACCOUNT_VERIFY === '1';

export function identityFor(c: Pick<Context, 'req'> & { var: { secure: boolean } }) {
  return sessionContext(c, c.var.secure, production, verifyEmail);
}
