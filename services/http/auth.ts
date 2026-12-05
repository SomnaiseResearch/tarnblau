import { Hono, type Context } from 'hono';
import type { AccountLocale } from '../../src/account/copy.ts';
import {
  accountSessionSeconds, activeAccount, loginAccount, recoverAccount, registerAccount,
  removeAccount, signOutAccount, verifyAccountEmail,
} from '../accounts.ts';
import { resendVerification, verificationSeconds, verificationState } from '../account-verification.ts';
import { identityFor, type HttpBindings } from './environment.ts';
import { accountSummary, sessionCookie } from './session.ts';
import { readJson, rejectRequest, setLanguage } from './request.ts';

type AuthBindings = { Variables: HttpBindings['Variables'] & {
  session: ReturnType<typeof identityFor>;
  locale: AccountLocale;
  challenge: string | undefined;
} };

export const authRoutes = new Hono<AuthBindings>();

authRoutes.use('*', async (c, next) => {
  c.set('locale', setLanguage(c));
  if (c.req.method !== 'GET' && c.req.method !== 'POST') rejectRequest('Nicht gefunden.', 404);
  const session = identityFor(c);
  c.set('session', session);
  c.set('challenge', session.getCookie(session.verificationName));
  return next();
});

function signInOptions(c: Context<AuthBindings>) {
  const { guest, accountCookie, verifyEmail } = c.var.session;
  return { guest, oldSession: accountCookie, verifyEmail, browser: c.var.challenge, locale: c.var.locale };
}

function finishSignIn(c: Context<AuthBindings>, result: Awaited<ReturnType<typeof registerAccount>>) {
  const { name, production, secure, verificationName, verifyEmail } = c.var.session;
  if ('verification' in result) {
    c.header('Set-Cookie', sessionCookie(verificationName, result.browser, verificationSeconds, secure));
    return c.json({ verification: result.verification }, 202);
  }

  const activated = activeAccount(result.token);
  if (!activated) rejectRequest('Deine Sitzung wurde beendet. Melde dich erneut an.', 401);
  if (verifyEmail && !activated.emailVerified) {
    signOutAccount(activated);
    c.header('Set-Cookie', sessionCookie(name, '', 0, secure));
    return c.json({ signInRequired: true });
  }
  c.header('Set-Cookie', sessionCookie(name, result.token, accountSessionSeconds, secure), { append: true });
  if (!production) c.header('Set-Cookie', sessionCookie('workspace', '', 0, secure), { append: true });
  c.header('Set-Cookie', sessionCookie(verificationName, '', 0, secure), { append: true });
  return c.json({ account: accountSummary(activated) });
}

function clearSession(c: Context<AuthBindings>) {
  const { name, secure } = c.var.session;
  c.header('Set-Cookie', sessionCookie(name, '', 0, secure));
  return c.json({});
}

authRoutes.get('/session', (c) => c.json({ account: accountSummary(c.var.session.account) }));
authRoutes.get('/verification', (c) => c.json({ verification: verificationState(c.var.challenge) }));

authRoutes.post('/signup', async (c) => {
  const input = await readJson(c);
  if (c.var.session.account) rejectRequest('Du bist bereits angemeldet.', 409);
  return finishSignIn(c, await registerAccount(input, signInOptions(c)));
});
authRoutes.post('/login', async (c) =>
  finishSignIn(c, await loginAccount(await readJson(c), signInOptions(c))));
authRoutes.post('/recover', async (c) =>
  finishSignIn(c, { token: await recoverAccount(await readJson(c), c.var.session.accountCookie) }));
authRoutes.post('/verify', async (c) => {
  const { code } = await readJson(c);
  return finishSignIn(c, { token: verifyAccountEmail(c.var.challenge, code, c.var.session.accountCookie) });
});
authRoutes.post('/resend', async (c) => {
  await readJson(c);
  return c.json({ verification: resendVerification(c.var.challenge) });
});
authRoutes.post('/logout', async (c) => {
  await readJson(c);
  signOutAccount(c.var.session.account);
  return clearSession(c);
});
authRoutes.post('/delete', async (c) => {
  const input = await readJson(c);
  const { account } = c.var.session;
  if (!account) rejectRequest('Melde dich zuerst an.', 401);
  await removeAccount(account, input);
  return clearSession(c);
});
authRoutes.all('*', () => rejectRequest('Nicht gefunden.', 404));
