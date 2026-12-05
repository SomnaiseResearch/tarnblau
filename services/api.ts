import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { verificationAvailable, verificationSeconds } from './account-verification.ts';
import { finishGmailConnection } from './gmail.ts';
import { providerEvent } from './inbound.ts';
import { acceptPartner } from './partner.ts';
import { marketingResponse } from './marketing.ts';
import { listenAddress } from './production-health.ts';
import { demoAvailable } from './demo-config.ts';
import { readFile } from 'node:fs/promises';
import { join, extname, resolve, sep } from 'node:path';
import { root } from './store.ts';
import {
  addProfileData, beginLinkedEmail, profileDataState,
  removeProfileData, resendLinkedEmail, verifyLinkedEmail,
} from './profile-data.ts';
import { profileDataAction } from './profile-data-contract.ts';
import {
  approveFamilyRequest, cancelFamilyRequest, createFamily, familyState, inviteFamilyMember, joinFamily, leaveFamily,
  previewFamilyInvite, removeFamilyMember, revokeFamilyInvite, setFamilySharing,
} from './family.ts';
import { publicDemoCase, publicDemoState } from './flow.ts';
import { identityFor, production, publicOrigin, type HttpBindings } from './http/environment.ts';
import { availableWorkspace } from './http/workspace-state.ts';
import { workspaceRoutes } from './http/workspace.ts';
import { accountPaths } from '../src/account/copy.ts';
import { renderAccount } from '../src/account/render.ts';
import { authenticate } from './http/auth.ts';
import { errorResponse, readBody, readJson, rejectRequest as problem, setLanguage } from './http/request.ts';
import { sessionCookie } from './http/session.ts';

const pub = join(root, 'public'),
  port = Number(process.env.PORT || 4387);
const hosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
if (publicOrigin) hosts.add(publicOrigin.host);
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
const accountPages = new Set(accountPaths);
const gmailReturnStates = new Set(['connected', 'not-connected', 'retry']);
const legacyAssets: Record<string, string> = {
  '/app.js': '/build/app.js',
  '/account.js': '/build/account.js',
  '/landing-motion.js': '/build/landing-motion.js',
  '/icons.js': '/build/icons.js',
};
const mediaTypes: Readonly<Record<string, string>> = types;

const app = new Hono<HttpBindings>({
  getPath(request) {
    const path = new URL(request.url).pathname;
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  },
});
app.onError((error, c) => errorResponse(error, c, c.get('path')?.startsWith('/api/auth/') ?? false));

app.use('*', async (c, next) => {
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex');
  c.header(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  const host = c.req.header('host');
  if (!host || !hosts.has(host)) problem('Lokaler Host erforderlich.', 403);
  const url = new URL(c.req.url);
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return problem('Ungültiger Anfragepfad.');
  }
  const secure = host === publicOrigin?.host;
  if (secure) c.header('Strict-Transport-Security', 'max-age=31536000');
  c.set('host', host);
  c.set('url', url);
  c.set('path', path);
  c.set('secure', secure);
  await next();
});

app.all('/healthz', (c, next) => {
  if (c.get('url').search) return next();
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return c.body(null, 204);
  return c.body(null, 405, { Allow: 'GET, HEAD' });
});

app.use('*', async (c, next) => {
  const { path, url, secure, host } = c.var;
  const method = c.req.method;
  const apiRequest = path.startsWith('/api/');
  if (production) {
    if ((!demoAvailable && path === '/demo') || path === '/api/sample' || path.startsWith('/api/gmail/'))
      problem('Nicht gefunden.', 404);
    if (apiRequest && url.searchParams.get('demo') === 'public') {
      if (!demoAvailable || method !== 'GET' || url.searchParams.has('account')) problem('Nicht gefunden.', 404);
      if (path !== '/api/state' && !path.startsWith('/api/cases/')) problem('Nicht gefunden.', 404);
      const demo = path === '/api/state' ? publicDemoState() : publicDemoCase(path.slice(11));
      return c.json(demo);
    }
  }
  if (path === '/api/catalog' && method === 'GET') {
    return c.body(new Uint8Array(await readFile(join(root, 'data/candidates.json'))), 200, {
      'Content-Type': 'application/json; charset=utf-8',
    });
  }
  if (apiRequest && method !== 'GET' &&
    !(method === 'POST' && (path === '/api/mail-events' || path.startsWith('/api/partner/')))) {
    const expectedOrigin = secure ? publicOrigin?.origin : 'http://' + host;
    if (c.req.header('origin') !== expectedOrigin ||
      c.req.header('content-type')?.split(';')[0] !== 'application/json') {
      problem('Ungültiger Anfrageursprung.', 403);
    }
  }
  await next();
});

async function publicPage(c: Context<HttpBindings>) {
  const { path, url, secure } = c.var;
  // Let the browser settle on an account page before checking its Strict session after OAuth.
  const gmailReturn = !production && path === '/' && gmailReturnStates.has(url.searchParams.get('gmail') ?? '');
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') problem('Methode nicht verfügbar.', 405);
  const marketing = gmailReturn ? null : marketingResponse(path, secure ? publicOrigin?.origin ?? null : null);
  if (marketing) {
    if (secure && marketing.indexable !== false) c.header('X-Robots-Tag', undefined);
    return c.body(marketing.body, 200, {
      'Content-Type': marketing.type,
      'Content-Length': String(Buffer.byteLength(marketing.body)),
    });
  }
  if (path === '/app' && !identityFor(c).account) return c.redirect('/anmelden', 303);
  const page =
    path === '/app' || path === '/demo'
      ? '/index.html'
      : gmailReturn || accountPages.has(path)
        ? '/account.html'
        : legacyAssets[path] ?? path;
  const file = resolve(pub, '.' + page);
  if (!file.startsWith(pub + sep) || !mediaTypes[extname(file)]) problem('Nicht gefunden.', 404);
  if (production && path !== '/app' && path !== '/demo' && file === join(pub, 'index.html'))
    problem('Nicht gefunden.', 404);
  const fileData = await readFile(file).catch(() => problem('Nicht gefunden.', 404));
  const contentType = { 'Content-Type': mediaTypes[extname(file)] };
  if (file === join(pub, 'account.html')) {
    return c.body(renderAccount(fileData.toString('utf8'), path, setLanguage(c), {
      production,
      demo: !production || demoAvailable,
    }), 200, contentType);
  }
  if (production && path === '/demo') {
    return c.body(fileData.toString('utf8').replace('<html lang="de">', '<html lang="de" data-public-demo="true">'), 200, contentType);
  }
  return c.body(new Uint8Array(fileData), 200, contentType);
}

app.get('/api/gmail/callback', async (c, next) => {
  if (c.req.method !== 'GET') return next();
  const { url, host } = c.var;
  const browser = c.req.header('cookie')?.match(/(?:^|;\s*)gmail_oauth=([A-Za-z0-9_-]+)/)?.[1];
  let result = 'connected';
  try {
    await finishGmailConnection(url.searchParams, browser, host);
  } catch (error) {
    result = error instanceof Error && 'status' in error && error.status === 403 ? 'not-connected' : 'retry';
  }
  c.header('Set-Cookie', 'gmail_oauth=; HttpOnly; SameSite=Lax; Path=/api/gmail/callback; Max-Age=0');
  return c.redirect('/?gmail=' + result + '#profile', 303);
});

app.post('/api/mail-events', async (c) => {
  const raw = await readBody(c, 64000, 'Beleg zu groß.');
  return c.json(providerEvent(raw, c.req.header()));
});

app.post('/api/partner/*', async (c) => {
  const raw = await readBody(c, 3000, 'Beleg zu groß.');
  return c.json(acceptPartner(
    c.get('path').slice(13),
    raw,
    c.req.header('x-event-time'),
    c.req.header('x-event-signature'),
    JSON.parse(process.env.PRIVACY_PARTNER_KEYS || '{}'),
  ));
});

app.all('/api/auth/*', (c) => authenticate(c, c.get('path').slice(10), identityFor(c)));

app.all('/api/profile-data', async (c) => {
  const { getCookie, dataVerificationName, secure, account } = identityFor(c);
  const { unavailable } = availableWorkspace(account);
  if (unavailable) problem('Dieses Schutzprofil ist hier nicht verfügbar.', 409);
  const method = c.req.method;
  const browser = getCookie(dataVerificationName);
  if (method === 'GET') return c.json({
    ...profileDataState(account, browser), emailVerificationAvailable: verificationAvailable(),
  });
  if (method !== 'POST') problem('Methode nicht verfügbar.', 405);
  const raw = await readJson(c, 2048);
  if (!account?.emailVerified) problem('Melde dich mit einer bestätigten Konto-E-Mail an.', 401);
  const parsed = profileDataAction.safeParse(raw);
  if (!parsed.success) problem(parsed.error.issues[0]?.message ?? 'Prüfe deine Eingaben.');
  const input = parsed.data;
  if (input.action === 'add') return c.json(addProfileData(account, input.kind, input.value));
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

app.all('/api/family', async (c) => {
  const { account } = identityFor(c);
  const { unavailable } = availableWorkspace(account);
  if (unavailable) problem('Dieses Schutzprofil ist hier nicht verfügbar.', 409);
  const method = c.req.method;
  if (method === 'GET') return c.json(familyState(account));
  if (method !== 'POST') problem('Methode nicht verfügbar.', 405);
  const input = await readJson(c, 2048);
  type FamilyActionResult = ReturnType<typeof familyState>
    | ReturnType<typeof inviteFamilyMember>
    | ReturnType<typeof previewFamilyInvite>;
  const actions = new Map<string, () => FamilyActionResult>([
    ['create', () => createFamily(account)],
    ['invite', () => inviteFamilyMember(account)],
    ['preview', () => previewFamilyInvite(account, input)],
    ['join', () => joinFamily(account, input)],
    ['approve', () => approveFamilyRequest(account, input)],
    ['cancel-request', () => cancelFamilyRequest(account)],
    ['share', () => setFamilySharing(account, input)],
    ['remove', () => removeFamilyMember(account, input)],
    ['revoke', () => revokeFamilyInvite(account, input)],
    ['leave', () => leaveFamily(account)],
  ]);
  const action = typeof input.action === 'string' ? actions.get(input.action) : undefined;
  if (!action) problem('Unbekannte Aktion.', 400);
  return c.json(action());
});

app.route('/api', workspaceRoutes);
app.all('*', publicPage);

serve({ fetch: app.fetch, port, hostname: listenAddress(), overrideGlobalObjects: false }, () => {
  console.log('Dashboard auf http://127.0.0.1:' + port);
});
