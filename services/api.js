import {
  accountSessionSeconds,
  activeAccount,
  issueAccountRecoveryCode,
  loginAccount,
  recoverAccount,
  registerAccount,
  removeAccount,
  resetAccountWorkspace,
  signOutAccount,
  verifyAccountEmail,
} from './accounts.js';
import { resendVerification, verificationAvailable, verificationSeconds, verificationState } from './account-verification.js';
import { startGmailConnection, finishGmailConnection, disconnectGmail } from './gmail.js';
import { availableAutomaticRoutes, previewPilotInvite } from './pilot.js';
import { issueRecovery, recoverWorkspace } from './recovery.js';
import { providerEvent } from './inbound.js';
import { acceptPartner } from './partner.js';
import { marketingResponse } from './marketing.js';
import { listenAddress, serveHealth } from './production-health.js';
import { demoAvailable } from './demo-config.js';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, resolve, sep } from 'node:path';
import { db, root, transaction } from './store.js';
import { storedAuthorization } from './authorization.js';
import {
  addProfileData, beginLinkedEmail, linkedProfessionalCount, profileDataState,
  removeProfileData, resendLinkedEmail, verifyLinkedEmail,
} from './profile-data.js';
import {
  createFamily, familyState, inviteFamilyMember, joinFamily, leaveFamily,
  previewFamilyInvite, removeFamilyMember, revokeFamilyInvite, setFamilySharing,
} from './family.js';
import {
  exportSpace,
  renewPilot,
  supplement,
  changeInterval,
  changeAutomaticCoverage,
  changeRecipientTracking,
  own,
  publicDemoCase,
  publicDemoState,
  session,
  snapshot,
  createProfile,
  signExistingMandate,
  pause,
  withdraw,
  caseDetail,
  recordReply,
  problem,
} from './flow.js';
const pub = join(root, 'public'),
  port = Number(process.env.PORT || 4387);
const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
const publicOrigin = process.env.PRIVACY_PUBLIC_ORIGIN ? new URL(process.env.PRIVACY_PUBLIC_ORIGIN) : null;
if (publicOrigin && (publicOrigin.protocol !== 'https:' || publicOrigin.href !== publicOrigin.origin + '/'))
  throw new Error('PRIVACY_PUBLIC_ORIGIN muss eine HTTPS-Herkunft ohne Pfad sein.');
if (publicOrigin) hosts.add(publicOrigin.host);
const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const verifyEmail = production || !!publicOrigin || process.env.PRIVACY_ACCOUNT_VERIFY === '1';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};
const accountPages = new Set(['/anmelden', '/registrieren', '/konto-wiederherstellen', '/email-bestaetigen']);
const gmailReturnStates = new Set(['connected', 'not-connected', 'retry']);
function sessionCookie(name, token, maxAge, secure) {
  return (
    name + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge + (secure ? '; Secure' : '')
  );
}
function setWorkspaceCookie(res, token, maxAge = 31536000, secure = false) {
  res.setHeader('Set-Cookie', sessionCookie('workspace', token, maxAge, secure));
}
async function readJson(req, limit = 16000) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) problem('Eingabe zu groß.', 413);
    chunks.push(chunk);
  }
  let input;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    problem('Ungültige Eingabe.');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) problem('Ungültige Eingabe.');
  return input;
}
function currentState(space, account) {
  const state = snapshot(space);
  if (production) {
    state.production = true;
    state.mode = 'live';
    state.gmailAvailable = false;
    state.gmailConnected = false;
    state.personalRoutes = {};
    delete state.authorizationTerms.test;
    if (state.demo) {
      state.cases = [];
      state.events = [];
    }
  }
  return account
    ? {
        ...state,
        demo: false,
        setupRequired: !state.profile,
        account: accountSummary(account),
        automaticRoutes: account.emailVerified && !state.profile ? availableAutomaticRoutes() : [],
        ...(account.emailVerified ? {
          profileDataAvailable: true,
          emailVerificationAvailable: verificationAvailable(),
          linkedProfessional: linkedProfessionalCount(account.space),
          family: familyState(account),
        } : {}),
      }
    : state;
}
function accountSummary(account) {
  return account ? { email: account.email, ...(account.emailVerified ? { emailVerified: true } : {}) } : null;
}
const authActions = new Set(['signup', 'login', 'logout', 'recover', 'delete', 'verify', 'resend']);
async function authenticate(req, res, action, context) {
  const { account, accountCookie, name, guest, secure, verificationName, browser } = context;
  if (req.method === 'GET' && action === 'session')
    return res.end(JSON.stringify({ account: accountSummary(account) }));
  if (req.method === 'GET' && action === 'verification')
    return res.end(JSON.stringify({ verification: verificationState(browser) }));
  if (req.method !== 'POST' || !authActions.has(action)) problem('Nicht gefunden.', 404);
  const input = await readJson(req);
  if (action === 'resend') return res.end(JSON.stringify({ verification: resendVerification(browser) }));
  if (['signup', 'login', 'recover', 'verify'].includes(action)) {
    if (account && action === 'signup') problem('Du bist bereits angemeldet.', 409);
    const options = { guest, oldSession: accountCookie, verifyEmail, browser };
    const result =
      action === 'signup'
        ? await registerAccount(input, options)
        : action === 'login'
          ? await loginAccount(input, options)
          : action === 'verify'
            ? { token: verifyAccountEmail(browser, input.code, accountCookie) }
            : { token: await recoverAccount(input, accountCookie) };
    if (result.verification) {
      res.setHeader(
        'Set-Cookie',
        sessionCookie(verificationName, result.browser, verificationSeconds, secure),
      );
      res.statusCode = 202;
      return res.end(JSON.stringify({ verification: result.verification }));
    }
    const activated = activeAccount(result.token);
    if (!activated) problem('Deine Sitzung wurde beendet. Melde dich erneut an.', 401);
    if (verifyEmail && !activated.emailVerified) {
      signOutAccount(activated);
      res.setHeader('Set-Cookie', sessionCookie(name, '', 0, secure));
      return res.end(JSON.stringify({ signInRequired: true }));
    }
    res.setHeader('Set-Cookie', [
      sessionCookie(name, result.token, accountSessionSeconds, secure),
      ...(production ? [] : [sessionCookie('workspace', '', 0, secure)]),
      sessionCookie(verificationName, '', 0, secure),
    ]);
    return res.end(JSON.stringify({ account: accountSummary(activated) }));
  }
  if (action === 'delete') {
    if (!account) problem('Melde dich zuerst an.', 401);
    await removeAccount(account, input);
  } else signOutAccount(account);
  res.setHeader('Set-Cookie', sessionCookie(name, '', 0, secure));
  return res.end('{}');
}
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  try {
    if (!hosts.has(req.headers.host)) problem('Lokaler Host erforderlich.', 403);
    if (serveHealth(req, res)) return;
    const url = new URL(req.url, 'http://localhost'),
      path = decodeURIComponent(url.pathname);
    const secure = req.headers.host === publicOrigin?.host;
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const apiRequest = path.startsWith('/api/');
    if (production) {
      if ((!demoAvailable && path === '/demo') || path === '/api/sample' || path.startsWith('/api/gmail/'))
        problem('Nicht gefunden.', 404);
      if (apiRequest && url.searchParams.get('demo') === 'public') {
        if (!demoAvailable || req.method !== 'GET' || url.searchParams.has('account')) problem('Nicht gefunden.', 404);
        if (path !== '/api/state' && !path.startsWith('/api/cases/')) problem('Nicht gefunden.', 404);
        const demo = path === '/api/state' ? publicDemoState() : publicDemoCase(path.slice(11));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(demo));
        return;
      }
    }
    if (path === '/api/catalog' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(await readFile(join(root, 'data/candidates.json')));
      return;
    }
    // Let the browser settle on an account page before checking its Strict session after OAuth.
    const gmailReturn = !production && path === '/' && gmailReturnStates.has(url.searchParams.get('gmail'));
    if (!apiRequest) {
      if (req.method !== 'GET' && req.method !== 'HEAD') problem('Methode nicht verfügbar.', 405);
      const marketing = gmailReturn ? null : marketingResponse(path, secure ? publicOrigin.origin : null);
      if (marketing) {
        if (secure && marketing.indexable !== false) res.removeHeader('X-Robots-Tag');
        res.writeHead(200, {
          'Content-Type': marketing.type,
          'Content-Length': Buffer.byteLength(marketing.body),
        }).end(req.method === 'HEAD' ? undefined : marketing.body);
        return;
      }
    }
    const expectedOrigin = secure ? publicOrigin.origin : 'http://' + req.headers.host;
    const name = secure ? '__Host-vergissmich' : 'vergissmich';
    const verificationName = secure ? '__Host-vergissmich-verification' : 'vergissmich-verification';
    const dataVerificationName = secure ? '__Host-vergissmich-linked-email' : 'vergissmich-linked-email';
    const getCookie = (key) =>
      req.headers.cookie
        ?.split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(key + '='))
        ?.slice(key.length + 1);
    const accountCookie = getCookie(name);
    const guest = production ? undefined : getCookie('workspace');
    const sessionAccount = apiRequest || path === '/app' ? activeAccount(accountCookie) : null;
    const account = verifyEmail && !sessionAccount?.emailVerified ? null : sessionAccount;
    if (!apiRequest) {
      if (path === '/app' && !account) {
        res.writeHead(303, { Location: '/anmelden' }).end();
        return;
      }
      const page =
        path === '/app' || path === '/demo'
          ? '/index.html'
          : gmailReturn || accountPages.has(path)
            ? '/account.html'
            : path;
      const file = resolve(pub, '.' + page);
      if (!file.startsWith(pub + sep) || !types[extname(file)]) problem('Nicht gefunden.', 404);
      if (production && path !== '/app' && path !== '/demo' && file === join(pub, 'index.html'))
        problem('Nicht gefunden.', 404);
      let data = await readFile(file).catch(() => problem('Nicht gefunden.', 404));
      if (production && file === join(pub, 'account.html')) {
        data = data.toString('utf8').replace('<html lang="de">', '<html lang="de" data-production="true">');
        if (!demoAvailable) data = data.replace(/<!-- preview-navigation -->[\s\S]*?<!-- \/preview-navigation -->/, '');
      }
      if (production && path === '/demo')
        data = data.toString('utf8').replace('<html lang="de">', '<html lang="de" data-public-demo="true">');
      res
        .writeHead(200, { 'Content-Type': types[extname(file)] })
        .end(req.method === 'HEAD' ? undefined : data);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (path === '/api/gmail/callback' && req.method === 'GET') {
      const browser = req.headers.cookie?.match(/(?:^|;\s*)gmail_oauth=([A-Za-z0-9_-]+)/)?.[1];
      try {
        await finishGmailConnection(url.searchParams, browser, req.headers.host);
        res
          .writeHead(303, {
            Location: '/?gmail=connected#profile',
            'Set-Cookie': 'gmail_oauth=; HttpOnly; SameSite=Lax; Path=/api/gmail/callback; Max-Age=0',
          })
          .end();
      } catch (error) {
        const result = error.status === 403 ? 'not-connected' : 'retry';
        res
          .writeHead(303, {
            Location: '/?gmail=' + result + '#profile',
            'Set-Cookie': 'gmail_oauth=; HttpOnly; SameSite=Lax; Path=/api/gmail/callback; Max-Age=0',
          })
          .end();
      }
      return;
    }
    if (path === '/api/mail-events' && req.method === 'POST') {
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 64000) problem('Beleg zu groß.', 413);
        parts.push(part);
      }
      return res.end(JSON.stringify(providerEvent(Buffer.concat(parts).toString('utf8'), req.headers)));
    }
    if (path.startsWith('/api/partner/') && req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 3000) problem('Beleg zu groß.', 413);
      }
      const result = acceptPartner(
        path.slice(13),
        raw,
        req.headers['x-event-time'],
        req.headers['x-event-signature'],
        JSON.parse(process.env.PRIVACY_PARTNER_KEYS || '{}'),
      );
      return res.end(JSON.stringify(result));
    }
    if (
      req.method !== 'GET' &&
      (req.headers.origin !== expectedOrigin ||
        req.headers['content-type']?.split(';')[0] !== 'application/json')
    )
      problem('Ungültiger Anfrageursprung.', 403);
    if (path.startsWith('/api/auth/'))
      return await authenticate(req, res, path.slice(10), {
        account,
        accountCookie,
        name,
        guest,
        secure,
        verificationName,
        browser: getCookie(verificationName),
      });
    const authenticatedWorkspace = production && account ? own(account.space) : null;
    if (authenticatedWorkspace && !authenticatedWorkspace.demo && authenticatedWorkspace.mode !== 'live') {
      if (req.method === 'GET' && path === '/api/state')
        return res.end(JSON.stringify({
          production: true, workspaceUnavailable: true, account: accountSummary(account), brokers: [],
        }));
      problem('Dieses Schutzprofil ist hier nicht verfügbar.', 409);
    }
    if (path === '/api/profile-data') {
      const browser = getCookie(dataVerificationName);
      if (req.method === 'GET') return res.end(JSON.stringify({
        ...profileDataState(account, browser), emailVerificationAvailable: verificationAvailable(),
      }));
      if (req.method !== 'POST') problem('Methode nicht verfügbar.', 405);
      const { action, email, code, id, kind, value, professional } = await readJson(req, 2048);
      if (action === 'add') return res.end(JSON.stringify(addProfileData(account, kind, value)));
      if (action === 'remove') return res.end(JSON.stringify(removeProfileData(account, id)));
      if (action === 'resend') return res.end(JSON.stringify(resendLinkedEmail(account, browser)));
      if (action === 'verify') {
        const result = verifyLinkedEmail(account, browser, code);
        res.setHeader('Set-Cookie', sessionCookie(dataVerificationName, '', 0, secure));
        return res.end(JSON.stringify(result));
      }
      if (action !== 'start') problem('Unbekannte Aktion.', 400);
      const { browser: token, ...result } = beginLinkedEmail(account, email, professional);
      if (result.verification) {
        res.setHeader('Set-Cookie', sessionCookie(dataVerificationName, token, verificationSeconds, secure));
        res.statusCode = 202;
      }
      return res.end(JSON.stringify(result));
    }
    if (path === '/api/family') {
      if (req.method === 'GET') return res.end(JSON.stringify(familyState(account)));
      if (req.method !== 'POST') problem('Methode nicht verfügbar.', 405);
      const input = await readJson(req, 2048);
      const actions = new Map([
        ['create', () => createFamily(account)],
        ['invite', () => inviteFamilyMember(account, input)],
        ['preview', () => previewFamilyInvite(account, input)],
        ['join', () => joinFamily(account, input)],
        ['share', () => setFamilySharing(account, input)],
        ['remove', () => removeFamilyMember(account, input)],
        ['revoke', () => revokeFamilyInvite(account, input)],
        ['leave', () => leaveFamily(account)],
      ]);
      const action = actions.get(input.action);
      if (!action) problem('Unbekannte Aktion.', 400);
      return res.end(JSON.stringify(action()));
    }
    const requiresAccount = production || url.searchParams.get('account') === 'required';
    if (!account && requiresAccount) problem('Melde dich erneut an.', 401);
    if (!production && req.method === 'GET') {
      const demoRequested = !requiresAccount && url.searchParams.get('demo') === 'public';
      if ((secure && !account) || (demoRequested && account)) {
        if (path === '/api/state') return res.end(JSON.stringify(publicDemoState()));
        if (path.startsWith('/api/cases/')) return res.end(JSON.stringify(publicDemoCase(path.slice(11))));
        if (!account && ['/api/authorization', '/api/export'].includes(path))
          problem('Melde dich zuerst an.', 401);
        if (!account) problem('Nicht gefunden.', 404);
      }
    }
    if (publicOrigin && !account && req.method === 'POST') problem('Bitte melde dich zuerst an.', 401);
    if (!account && !guest && path !== '/api/state') problem('Arbeitsbereich fehlt.', 401);
    const { space, token } = account
      ? { space: authenticatedWorkspace ?? own(account.space) }
      : session(guest, path === '/api/state' && req.method === 'GET');
    if (token) setWorkspaceCookie(res, token, 31536000, secure);
    if (req.method === 'GET') {
      if (production && space.demo && (path === '/api/export' || path.startsWith('/api/cases/')))
        problem('Nicht gefunden.', 404);
      if (path === '/api/authorization') {
        const signed = storedAuthorization(space.id);
        if (!signed) problem('Für dieses Profil liegt keine unterschriebene Vollmacht vor.', 404);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="Vollmacht.pdf"');
        return res.end(Buffer.from(signed.pdf, 'base64'));
      }
      if (path === '/api/export') {
        res.setHeader('Content-Disposition', 'attachment; filename="datenschutz-arbeitsbereich.json"');
        return res.end(JSON.stringify(exportSpace(space.id), null, 2));
      }
      if (path === '/api/state') return res.end(JSON.stringify(currentState(space.id, account)));
      if (path.startsWith('/api/cases/'))
        return res.end(JSON.stringify(caseDetail(space.id, path.slice(11))));
    }
    if (req.method !== 'POST') problem('Nicht gefunden.', 404);
    const input = await readJson(
      req,
      ['/api/profile', '/api/supplement', '/api/pilot-renew'].includes(path) ? 730000 : 16000,
    );
    if (account && activeAccount(accountCookie)?.space !== space.id)
      problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    if (path === '/api/gmail/start') {
      const connection = startGmailConnection(
        space,
        req.headers.host,
        account?.sessionHash ?? space.session_hash,
      );
      res.setHeader(
        'Set-Cookie',
        'gmail_oauth=' +
          connection.browser +
          '; HttpOnly; SameSite=Lax; Path=/api/gmail/callback; Max-Age=600',
      );
      return res.end(JSON.stringify({ url: connection.url }));
    }
    if (path === '/api/gmail/disconnect' && space.mode === 'gmail') {
      const result = await disconnectGmail(space.id);
      return res.end(JSON.stringify({ state: currentState(space.id, account), ...result }));
    }
    if (path === '/api/pilot-preview' && space.demo)
      return res.end(JSON.stringify(previewPilotInvite(input.pilotCode)));
    if (path === '/api/pilot-renew-preview' && space.mode === 'live' && space.mandate)
      return res.end(JSON.stringify(previewPilotInvite(input.pilotCode, space.id)));
    if (path === '/api/recovery-code') {
      const code = account ? await issueAccountRecoveryCode(account, input) : issueRecovery(space.id);
      return res.end(JSON.stringify({ code }));
    }
    if (path === '/api/recover') {
      if (account) problem('Nutze die Wiederherstellung auf der Anmeldeseite.', 409);
      const recovered = recoverWorkspace(space.id, input.code);
      setWorkspaceCookie(res, recovered.token, 31536000, secure);
      return res.end(JSON.stringify({ state: snapshot(recovered.space), code: recovered.nextCode }));
    }
    if (path === '/api/sample') {
      await createProfile(
        space.id,
        {
          name: 'Mika Beispiel',
          email: 'probelauf@example.invalid',
          country: 'DE',
          workEmail: true,
          consent: true,
          intervalMonths: 3,
          brokers: ['apollo', 'vatengi', 'achivix', 'hunter'],
        },
        true,
      );
    } else if (path === '/api/profile') {
      if (production && input.mode !== 'live') problem('Nur Versand durch Vergissmich ist verfügbar.', 400);
      if ((secure || production) && (typeof input.email !== 'string' || account.email !== input.email.trim().toLowerCase()))
        problem('Nutze die bestätigte E-Mail-Adresse deines Kontos.', 403);
      await createProfile(space.id, input, false, account);
    } else if (path === '/api/authorization') await signExistingMandate(space.id, input.signature, account);
    else if (path === '/api/supplement') supplement(space.id, input);
    else if (path === '/api/pilot-renew') renewPilot(space.id, input);
    else if (path === '/api/interval') changeInterval(space.id, input.months);
    else if (path === '/api/coverage') changeAutomaticCoverage(space.id, input.enabled);
    else if (path === '/api/recipient-tracking') changeRecipientTracking(space.id, input.enabled);
    else if (path === '/api/pause') {
      if (typeof input.paused !== 'boolean') problem('Status fehlt.');
      pause(space.id, input.paused);
    } else if (path === '/api/withdraw') withdraw(space.id);
    else if (path === '/api/reply') recordReply(space.id, input.id, input, 'dashboard');
    else if (path === '/api/reset') {
      if (account) {
        const freshSpace = resetAccountWorkspace(account);
        const refreshedAccount = activeAccount(accountCookie);
        if (refreshedAccount?.space !== freshSpace) problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
        return res.end(JSON.stringify(currentState(freshSpace, refreshedAccount)));
      }
      transaction(() => db.prepare('DELETE FROM spaces WHERE id=?').run(space.id));
      setWorkspaceCookie(res, '', 0, secure);
      return res.end('{}');
    } else problem('Nicht gefunden.', 404);
    res.end(JSON.stringify(currentState(space.id, account)));
  } catch (e) {
    res
      .writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' })
      .end(JSON.stringify({ error: e.status ? e.message : 'Anfrage fehlgeschlagen.' }));
  }
});
server.listen(port, listenAddress(), () => console.log('Dashboard auf http://127.0.0.1:' + port));
