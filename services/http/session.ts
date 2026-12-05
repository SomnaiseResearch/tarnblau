import type { Context } from 'hono';
import { activeAccount } from '../accounts.ts';

type Account = ReturnType<typeof activeAccount>;

export function sessionCookie(name: string, token: string, maxAge: number, secure: boolean): string {
  return name + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge + (secure ? '; Secure' : '');
}

export function accountSummary(account: Account) {
  return account ? { email: account.email, ...(account.emailVerified ? { emailVerified: true } : {}) } : null;
}

export function sessionContext(c: Pick<Context, 'req'>, secure: boolean, production: boolean, verifyEmail: boolean) {
  const prefix = secure ? '__Host-vergissmich' : 'vergissmich';
  const getCookie = (key: string) => c.req.header('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(key + '='))
    ?.slice(key.length + 1);
  const accountCookie = getCookie(prefix);
  const sessionAccount = activeAccount(accountCookie);
  const account = verifyEmail && !sessionAccount?.emailVerified ? null : sessionAccount;
  return {
    name: prefix,
    verificationName: prefix + '-verification',
    dataVerificationName: prefix + '-linked-email',
    getCookie,
    account,
    accountCookie,
    guest: production ? undefined : getCookie('workspace'),
    secure,
    verifyEmail,
    production,
  };
}
