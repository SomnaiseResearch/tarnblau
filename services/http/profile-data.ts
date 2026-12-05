import { Hono } from 'hono';
import { verificationAvailable, verificationSeconds } from '../account-verification.ts';
import { profileDataAction } from '../profile-data-contract.ts';
import {
  addProfileData, beginLinkedEmail, profileDataState, removeProfileData, resendLinkedEmail, verifyLinkedEmail,
} from '../profile-data.ts';
import type { HttpBindings } from './environment.ts';
import { readJson, rejectRequest } from './request.ts';
import { sessionCookie } from './session.ts';
import { workspaceIdentity } from './workspace-state.ts';

export const profileDataRoutes = new Hono<HttpBindings>();

profileDataRoutes.all('/', async (c) => {
  const { getCookie, dataVerificationName, secure, account } = workspaceIdentity(c);
  const method = c.req.method;
  const browser = getCookie(dataVerificationName);
  if (method === 'GET') return c.json({
    ...profileDataState(account, browser), emailVerificationAvailable: verificationAvailable(),
  });
  if (method !== 'POST') rejectRequest('Methode nicht verfügbar.', 405);
  const raw = await readJson(c, 2048);
  if (!account?.emailVerified) rejectRequest('Melde dich mit einer bestätigten Konto-E-Mail an.', 401);
  const parsed = profileDataAction.safeParse(raw);
  if (!parsed.success) rejectRequest(parsed.error.issues[0]?.message ?? 'Prüfe deine Eingaben.');
  const input = parsed.data;
  if (input.action === 'add') return c.json(addProfileData(account, input.kind, input.value,
    input.kind === 'phone' ? input.country : undefined));
  if (input.action === 'remove') return c.json(removeProfileData(account, input.id));
  if (input.action === 'resend') return c.json(resendLinkedEmail(account, browser));
  if (input.action === 'verify') {
    const result = verifyLinkedEmail(account, browser, input.code);
    c.header('Set-Cookie', sessionCookie(dataVerificationName, '', 0, secure));
    return c.json(result);
  }
  const linked = beginLinkedEmail(account, input.email, input.professional);
  if ('browser' in linked && linked.browser) {
    const { browser: token, ...result } = linked;
    c.header('Set-Cookie', sessionCookie(dataVerificationName, token, verificationSeconds, secure));
    return c.json(result, 202);
  }
  return c.json(linked);
});
