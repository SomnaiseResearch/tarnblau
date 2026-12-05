import { Hono, type Context } from 'hono';
import { activeAccount, issueAccountRecoveryCode, resetAccountWorkspace } from '../accounts.ts';
import { storedAuthorization } from '../authorization.ts';
import {
  caseDetail, changeAutomaticCoverage, changeInterval, changeRecipientTracking, createProfile, exportSpace, own, pause,
  publicDemoCase, publicDemoState, recordReply, renewPilot, session, signExistingMandate, snapshot, supplement, withdraw,
} from '../flow.ts';
import type { SpaceRow } from '../flow-types.ts';
import { disconnectGmail, startGmailConnection } from '../gmail.ts';
import { previewPilotInvite } from '../pilot.ts';
import { issueRecovery, recoverWorkspace } from '../recovery.ts';
import { db, transaction } from '../store.ts';
import { identityFor, production, publicOrigin, type HttpBindings } from './environment.ts';
import { readJson, rejectRequest } from './request.ts';
import { accountSummary, sessionCookie } from './session.ts';
import { availableWorkspace, currentState } from './workspace-state.ts';
import { eventSyncHeader } from '../../src/shared/event-sync.ts';

type WorkspaceBindings = { Variables: HttpBindings['Variables'] & {
  space: SpaceRow;
  account: ReturnType<typeof activeAccount>;
  accountCookie: string | undefined;
  input: Record<string, unknown>;
} };

export const workspaceRoutes = new Hono<WorkspaceBindings>();
const largeRequests = new Set(['/api/profile', '/api/supplement', '/api/pilot-renew']);

function notFound(): never {
  return rejectRequest('Nicht gefunden.', 404);
}

function respondWithState(c: Context<WorkspaceBindings>) {
  return c.json(currentState(c.var.space.id, c.var.account));
}

function workspaceCookie(c: Context<WorkspaceBindings>, value: string, age: number) {
  c.header('Set-Cookie', sessionCookie('workspace', value, age, c.var.secure));
}

workspaceRoutes.use('*', async (c, next) => {
  const { path, secure, url } = c.var;
  const { method } = c.req;
  const { account, accountCookie, guest } = identityFor(c);
  const { workspace, unavailable } = availableWorkspace(account);
  if (unavailable) {
    if (method === 'GET' && path === '/api/state')
      return c.json({ production: true, workspaceUnavailable: true, account: accountSummary(account), brokers: [] });
    rejectRequest('Dieses Schutzprofil ist hier nicht verfügbar.', 409);
  }
  const requiresAccount = production || url.searchParams.get('account') === 'required';
  if (!account && requiresAccount) rejectRequest('Melde dich erneut an.', 401);
  if (!production && method === 'GET') {
    const demoRequested = !requiresAccount && url.searchParams.get('demo') === 'public';
    if ((secure && !account) || (demoRequested && account)) {
      if (path === '/api/state') return c.json(publicDemoState());
      if (path.startsWith('/api/cases/')) return c.json(publicDemoCase(path.slice(11)));
      if (!account && ['/api/authorization', '/api/export'].includes(path))
        rejectRequest('Melde dich zuerst an.', 401);
      if (!account) notFound();
    }
  }
  if (publicOrigin && !account && method === 'POST') rejectRequest('Bitte melde dich zuerst an.', 401);
  if (!account && !guest && path !== '/api/state') rejectRequest('Arbeitsbereich fehlt.', 401);
  const { space, token } = account
    ? { space: workspace ?? own(account.space) }
    : session(guest, path === '/api/state' && method === 'GET');
  if (!space) rejectRequest('Arbeitsbereich fehlt.', 401);
  if (token) workspaceCookie(c, token, 31536000);
  c.set('space', space);
  c.set('account', account);
  c.set('accountCookie', accountCookie);

  if (method === 'POST') {
    const input = await readJson(c, largeRequests.has(path) ? 730000 : 16000);
    if (account && activeAccount(accountCookie)?.space !== space.id)
      rejectRequest('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    c.set('input', input);
  } else if (method !== 'GET') notFound();
  return next();
});

workspaceRoutes.get('/state', (c) => c.json(currentState(c.var.space.id, c.var.account, c.req.header(eventSyncHeader))));
workspaceRoutes.get('/authorization', (c) => {
  const signed = storedAuthorization(c.var.space.id);
  if (!signed) rejectRequest('Für dieses Profil liegt keine unterschriebene Vollmacht vor.', 404);
  c.header('Content-Type', 'application/pdf');
  c.header('Content-Disposition', 'attachment; filename="Vollmacht.pdf"');
  return c.body(new Uint8Array(Buffer.from(signed.pdf, 'base64')));
});
workspaceRoutes.get('/export', (c) => {
  const { space } = c.var;
  if (production && space.demo) notFound();
  c.header('Content-Disposition', 'attachment; filename="datenschutz-arbeitsbereich.json"');
  return c.body(JSON.stringify(exportSpace(space.id), null, 2), 200, { 'Content-Type': 'application/json; charset=utf-8' });
});
workspaceRoutes.get('/cases/*', (c) => {
  const { space, path } = c.var;
  if (!path.startsWith('/api/cases/') || (production && space.demo)) notFound();
  return c.json(caseDetail(space.id, path.slice(11)));
});

workspaceRoutes.post('/gmail/start', (c) => {
  const { space, host, account } = c.var;
  const connection = startGmailConnection(space, host, account?.sessionHash ?? space.session_hash);
  c.header('Set-Cookie', 'gmail_oauth=' + connection.browser + '; HttpOnly; SameSite=Lax; Path=/api/gmail/callback; Max-Age=600');
  return c.json({ url: connection.url });
});
workspaceRoutes.post('/gmail/disconnect', async (c) => {
  const { space, account } = c.var;
  if (space.mode !== 'gmail') notFound();
  const result = await disconnectGmail(space.id);
  return c.json({ state: currentState(space.id, account), ...result });
});
workspaceRoutes.post('/pilot-preview', (c) => {
  if (!c.var.space.demo) notFound();
  return c.json(previewPilotInvite(c.var.input.pilotCode));
});
workspaceRoutes.post('/pilot-renew-preview', (c) => {
  const { space, input } = c.var;
  if (space.mode !== 'live' || !space.mandate) notFound();
  return c.json(previewPilotInvite(input.pilotCode, space.id));
});
workspaceRoutes.post('/recovery-code', async (c) => {
  const { space, account, input } = c.var;
  const code = account ? await issueAccountRecoveryCode(account, input) : issueRecovery(space.id);
  return c.json({ code });
});
workspaceRoutes.post('/recover', (c) => {
  const { space, account, input } = c.var;
  if (account) rejectRequest('Nutze die Wiederherstellung auf der Anmeldeseite.', 409);
  const recovered = recoverWorkspace(space.id, input.code);
  workspaceCookie(c, recovered.token, 31536000);
  return c.json({ state: snapshot(recovered.space), code: recovered.nextCode });
});

workspaceRoutes.post('/sample', async (c) => {
  await createProfile(c.var.space.id, {
    name: 'Mika Beispiel', email: 'probelauf@example.invalid', country: 'DE', workEmail: true, consent: true,
    intervalMonths: 3, brokers: ['apollo', 'vatengi', 'achivix', 'hunter'],
  }, true);
  return respondWithState(c);
});
workspaceRoutes.post('/profile', async (c) => {
  const { space, account, secure, input } = c.var;
  if (production && input.mode !== 'live') rejectRequest('Nur Versand durch Vergissmich ist verfügbar.');
  if ((secure || production) && (typeof input.email !== 'string' || account?.email !== input.email.trim().toLowerCase()))
    rejectRequest('Nutze die bestätigte E-Mail-Adresse deines Kontos.', 403);
  await createProfile(space.id, input, false, account);
  return respondWithState(c);
});
workspaceRoutes.post('/authorization', async (c) => {
  const { space, account, input } = c.var;
  await signExistingMandate(space.id, input.signature, account);
  return respondWithState(c);
});
workspaceRoutes.post('/supplement', (c) => {
  supplement(c.var.space.id, c.var.input);
  return respondWithState(c);
});
workspaceRoutes.post('/pilot-renew', (c) => {
  renewPilot(c.var.space.id, c.var.input);
  return respondWithState(c);
});
workspaceRoutes.post('/interval', (c) => {
  changeInterval(c.var.space.id, c.var.input.months);
  return respondWithState(c);
});
workspaceRoutes.post('/coverage', (c) => {
  changeAutomaticCoverage(c.var.space.id, c.var.input.enabled);
  return respondWithState(c);
});
workspaceRoutes.post('/recipient-tracking', (c) => {
  changeRecipientTracking(c.var.space.id, c.var.input.enabled);
  return respondWithState(c);
});
workspaceRoutes.post('/pause', (c) => {
  const paused = c.var.input.paused;
  if (typeof paused !== 'boolean') rejectRequest('Status fehlt.');
  pause(c.var.space.id, paused);
  return respondWithState(c);
});
workspaceRoutes.post('/withdraw', (c) => {
  withdraw(c.var.space.id);
  return respondWithState(c);
});
workspaceRoutes.post('/reply', (c) => {
  recordReply(c.var.space.id, c.var.input.id, c.var.input, 'dashboard');
  return respondWithState(c);
});
workspaceRoutes.post('/reset', (c) => {
  const { space, account, accountCookie } = c.var;
  if (account) {
    const freshSpace = resetAccountWorkspace(account);
    const refreshedAccount = activeAccount(accountCookie);
    if (refreshedAccount?.space !== freshSpace) rejectRequest('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    return c.json(currentState(freshSpace, refreshedAccount));
  }
  transaction(() => db.prepare('DELETE FROM spaces WHERE id=?').run(space.id));
  workspaceCookie(c, '', 0);
  return c.json({});
});
workspaceRoutes.all('*', notFound);
