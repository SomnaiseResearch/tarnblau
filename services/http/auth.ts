import type { Context } from 'hono';
import {
  accountSessionSeconds, activeAccount, loginAccount, recoverAccount, registerAccount,
  removeAccount, signOutAccount, verifyAccountEmail,
} from '../accounts.ts';
import { resendVerification, verificationSeconds, verificationState } from '../account-verification.ts';
import { accountSummary, sessionCookie } from './session.ts';
import type { sessionContext } from './session.ts';
import { readJson, rejectRequest, setLanguage } from './request.ts';

export async function authenticate(c: Context, action: string, context: ReturnType<typeof sessionContext>) {
  const locale = setLanguage(c);
  const { account, accountCookie, name, guest, secure, verificationName, production, verifyEmail } = context;
  const browser = context.getCookie(verificationName);
  if (c.req.method === 'GET') {
    if (action === 'session') return c.json({ account: accountSummary(account) });
    if (action === 'verification') return c.json({ verification: verificationState(browser) });
    rejectRequest('Nicht gefunden.', 404);
  }
  const actions = new Set(['signup', 'login', 'logout', 'recover', 'delete', 'verify', 'resend']);
  if (c.req.method !== 'POST' || !actions.has(action)) rejectRequest('Nicht gefunden.', 404);
  const input = await readJson(c);
  if (action === 'resend') return c.json({ verification: resendVerification(browser) });
  if (action === 'logout' || action === 'delete') {
    if (action === 'delete') {
      if (!account) rejectRequest('Melde dich zuerst an.', 401);
      await removeAccount(account, input);
    } else signOutAccount(account);
    c.header('Set-Cookie', sessionCookie(name, '', 0, secure));
    return c.json({});
  }

  if (account && action === 'signup') rejectRequest('Du bist bereits angemeldet.', 409);
  const options = { guest, oldSession: accountCookie, verifyEmail, browser, locale };
  const handlers = {
    signup: () => registerAccount(input, options),
    login: () => loginAccount(input, options),
    recover: async () => ({ token: await recoverAccount(input, accountCookie) }),
    verify: () => ({ token: verifyAccountEmail(browser, input.code, accountCookie) }),
  };
  if (!Object.hasOwn(handlers, action)) rejectRequest('Nicht gefunden.', 404);
  const result = await handlers[action as keyof typeof handlers]();
  if ('verification' in result && result.verification) {
    c.header('Set-Cookie', sessionCookie(verificationName, result.browser, verificationSeconds, secure));
    return c.json({ verification: result.verification }, 202);
  }

  const token = 'token' in result ? result.token : undefined;
  const activated = activeAccount(token);
  if (!token || !activated) rejectRequest('Deine Sitzung wurde beendet. Melde dich erneut an.', 401);
  if (verifyEmail && !activated.emailVerified) {
    signOutAccount(activated);
    c.header('Set-Cookie', sessionCookie(name, '', 0, secure));
    return c.json({ signInRequired: true });
  }
  c.header('Set-Cookie', sessionCookie(name, token, accountSessionSeconds, secure), { append: true });
  if (!production) c.header('Set-Cookie', sessionCookie('workspace', '', 0, secure), { append: true });
  c.header('Set-Cookie', sessionCookie(verificationName, '', 0, secure), { append: true });
  return c.json({ account: accountSummary(activated) });
}
