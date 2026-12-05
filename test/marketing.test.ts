import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { renderPage } from '../services/marketing/render.ts';
import {
  availablePort, caseSummary, firstCookie, parseJson, requestHttp, responseHeader,
} from './helpers/http.ts';
import type { MarketingFixture } from './helpers/marketing-fixture.ts';
import { required, sqlNumber } from './helpers/sql.ts';

const publicHost = 'privacy-site.example.invalid';
const publicOrigin = 'https://' + publicHost;
const guideIllustrations = new Map([
  ['/wissen/datenbroker-datenverkauf', 'distribution'],
  ['/wissen/loeschbestaetigung-pruefen', 'receipt'],
  ['/wissen/datenschutz-sicherheitscheck', 'scan'],
]);
const publicPages = [
  '/', '/so-funktionierts', '/datenbroker', '/sicherheit', '/familie', '/wissen',
  '/wissen/datenbroker-loeschen', '/wissen/loeschrecht-dsgvo', '/wissen/dauerhafte-sperre',
  '/wissen/telefonbuch-eintrag-loeschen', '/wissen/berufliche-kontaktdaten',
  '/wissen/werbesperre-datenbroker', '/wissen/familie-datenschutz', '/wissen/mehrere-email-adressen',
  '/wissen/mehrere-anschriften',
  ...guideIllustrations.keys(),
];

const caseList = z.object({ cases: z.array(caseSummary) });
const initialWorkspace = caseList.extend({
  authorizationTerms: z.record(z.string(), z.unknown()),
  demo: z.boolean(),
  events: z.array(z.unknown()),
  gmailAvailable: z.boolean(),
  mode: z.string(),
  production: z.boolean(),
  profile: z.null(),
  setupRequired: z.boolean(),
});
const previewFlag = z.object({ readOnlyDemo: z.boolean() });
const previewWorkspace = caseList.extend({
  ...previewFlag.shape,
  brokers: z.array(z.unknown()),
  demo: z.boolean(),
  profile: z.null(),
});

test('marketing templates escape plain copy and preserve committed editorial markup', () => {
  const body = renderPage('/wissen/test', {
    title: 'Ratgeber <und> "Antworten"',
    description: 'Erste & zweite Antwort „im Wortlaut“',
    intro: 'Was & wo?',
    sections: [{ heading: 'Ankunft < Dauer', html: '<p>Antwort <strong>im Wortlaut</strong>.</p>' }],
  }, publicOrigin);
  assert.match(body, /<title>Ratgeber &lt;und&gt; &quot;Antworten&quot; · Vergissmich<\/title>/);
  assert.match(body, /name="description" content="Erste &amp; zweite Antwort „im Wortlaut“"/);
  assert.match(body, /<p>Was &amp; wo\?<\/p>/);
  assert.match(body, /href="#teil-1">Ankunft &lt; Dauer<\/a>/);
  assert.match(body, /<h2 id="teil-1">Ankunft &lt; Dauer<\/h2><p>Antwort <strong>im Wortlaut<\/strong>\.<\/p>/);
});

async function startApi(t: TestContext, configuredOrigin = '', environment: NodeJS.ProcessEnv = {}) {
  const port = await availablePort();
  const data = await mkdtemp(join(tmpdir(), 'privacy-marketing-'));
  const localOrigin = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../services/api.ts', import.meta.url))], {
    env: { ...process.env, PORT: String(port), PRIVACY_DATA: data,
      PRIVACY_PUBLIC_ORIGIN: configuredOrigin, PRIVACY_ACCOUNT_VERIFY: '', PRIVACY_DEPLOYMENT: '', ...environment },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { errors += chunk; });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
    await rm(data, { recursive: true, force: true });
  });
  await Promise.race([
    once(child.stdout, 'data'),
    exited.then(() => assert.fail('API konnte nicht starten. ' + errors)),
  ]);
  return {
    localOrigin,
    data,
    storedWorkspaces() {
      const store = new DatabaseSync(join(data, 'workspace.sqlite'), { readOnly: true });
      try {
        return sqlNumber(store.prepare('SELECT COUNT(*) AS count FROM spaces').get(), 'count');
      } finally {
        store.close();
      }
    },
    call(path: string, options?: Parameters<typeof requestHttp>[1]) {
      return requestHttp(localOrigin + path, options);
    },
  };
}

test('production keeps marketing and verified onboarding free of example cases and test routes', { timeout: 10000 }, async t => {
  const { call, localOrigin, data, storedWorkspaces } = await startApi(t, publicOrigin, {
    PRIVACY_DEPLOYMENT: 'production',
    PRIVACY_ACCOUNT_MAIL_WORKER: '1',
    PRIVACY_ACCOUNT_FROM: 'synthetic-sender@example.invalid',
    PRIVACY_ACCOUNT_RESEND_KEY: '',
  });
  const publicHeaders = { Host: publicHost };
  for (const [headers, origin] of [[publicHeaders, publicOrigin], [{}, localOrigin]] as const) {
    for (const path of [
      '/demo', '/index.html', '/api/state?demo=public', '/api/cases/demo-apollo?demo=public',
      '/api/gmail/callback', '/api/gmail/start', '/api/gmail/disconnect',
    ]) {
      const result = await call(path, { headers });
      assert.equal(result.status, 404, path);
      assert.equal(result.headers['set-cookie'], undefined);
    }
    const sample = await call('/api/sample', {
      method: 'POST', headers: { ...headers, Origin: origin, 'Content-Type': 'application/json' }, body: {},
    });
    assert.equal(sample.status, 404);
    const guest = await call('/api/state', { headers: { ...headers, Cookie: 'workspace=' + 'x'.repeat(43) } });
    assert.equal(guest.status, 401);
    assert.equal(guest.headers['set-cookie'], undefined);
  }
  assert.equal(storedWorkspaces(), 0);

  for (const path of [...publicPages, '/impressum', '/datenschutz', '/registrieren', '/anmelden', '/account.html']) {
    const page = await call(path, { headers: publicHeaders });
    assert.equal(page.status, 200, path);
    assert.doesNotMatch(page.body, /href=["']\/demo(?:[#?"']|$)|Produktvorschau|Fallakte · Beispiel|mika@|Beispieldaten|Testpostfach|name@beispiel\.de/i, path);
  }
  const home = await call('/', { headers: publicHeaders });
  assert.match(home.body, /href="\/registrieren"/);
  assert.match(home.body, /In deiner Fallakte/);

  const writeHeaders = { ...publicHeaders, Origin: publicOrigin, 'Content-Type': 'application/json' };
  const credentials = { email: 'production-fixture@example.invalid', password: 'Local test passport 9123' };
  const signup = await call('/api/auth/signup', { method: 'POST', headers: writeHeaders, body: credentials });
  assert.equal(signup.status, 202, signup.body);
  assert.equal(storedWorkspaces(), 0);
  const verificationCookie = firstCookie(signup.headers);

  const fixture = (action: MarketingFixture) => execFileSync(process.execPath, [
    fileURLToPath(new URL('./helpers/marketing-fixture.ts', import.meta.url)), action,
  ], { encoding: 'utf8', env: { ...process.env, PRIVACY_DATA: data } });
  const code = fixture('signup-code');
  const verified = await call('/api/auth/verify', {
    method: 'POST', headers: { ...writeHeaders, Cookie: verificationCookie }, body: { code },
  });
  assert.equal(verified.status, 200);
  assert.ok(required(verified.headers['set-cookie']).every(cookie => !cookie.startsWith('workspace=')));
  const Cookie = firstCookie(verified.headers);
  const initial = await call('/api/state', { headers: { ...publicHeaders, Cookie } });
  assert.equal(initial.status, 200);
  const state = parseJson(initial.body, initialWorkspace);
  assert.equal(state.production, true);
  assert.equal(state.setupRequired, true);
  assert.equal(state.demo, false);
  assert.equal(state.mode, 'live');
  assert.equal(state.profile, null);
  assert.deepEqual(state.cases, []);
  assert.deepEqual(state.events, []);
  assert.equal(state.gmailAvailable, false);
  assert.equal(state.authorizationTerms.test, undefined);
  assert.equal(storedWorkspaces(), 1);
  for (const mode of [undefined, 'test', 'gmail', 'invalid']) {
    const result = await call('/api/profile', {
      method: 'POST', headers: { ...writeHeaders, Cookie }, body: { ...credentials, mode },
    });
    assert.equal(result.status, 400, String(mode));
    assert.match(result.body, /Nur Versand durch Vergissmich/);
  }
  assert.equal((await call('/api/sample', {
    method: 'POST', headers: { ...writeHeaders, Cookie }, body: {},
  })).status, 404);
  const unchanged = await call('/api/state', { headers: { ...publicHeaders, Cookie } });
  assert.deepEqual(parseJson(unchanged.body, caseList).cases, []);

  const storedProfile = fixture('store-offline-profile');
  const previous = await call('/api/state', { headers: { ...publicHeaders, Cookie } });
  assert.equal(previous.status, 200);
  assert.equal(parseJson(previous.body, z.object({ workspaceUnavailable: z.boolean() })).workspaceUnavailable, true);
  assert.doesNotMatch(previous.body, /legacy-fixture|Synthetische Altakte/);
  assert.equal((await call('/api/export', { headers: { ...publicHeaders, Cookie } })).status, 409);
  assert.equal(fixture('read-profile-blob'), storedProfile);
});

test('local public pages issue no cookies and stay outside search indexing', { timeout: 10000 }, async t => {
  const { call, localOrigin } = await startApi(t);
  const home = await call('/');
  assert.equal(home.status, 200);
  assert.match(responseHeader(home.headers, 'content-type'), /^text\/html\b/);
  assert.equal(home.headers['x-robots-tag'], 'noindex');
  assert.equal(home.headers['set-cookie'], undefined);
  assert.doesNotMatch(home.body, /<link[^>]+rel=["']canonical["']/i);
  assert.match(home.body, /<script type="module" src="\/build\/landing-motion\.js"><\/script>/);
  assert.match(home.body, /data-pixel-scene aria-hidden="true"/);
  assert.match((await call('/wissen')).body, /landing-motion\.js/);
  const robots = await call('/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(responseHeader(robots.headers, 'content-type'), /^text\/plain\b/);
  assert.match(robots.body, /^Disallow: \/\s*$/m);
  assert.doesNotMatch(robots.body, /^Sitemap:/mi);
  assert.equal((await call('/sitemap.xml')).status, 404);
  assert.equal((await call('/sicherheit', { method: 'POST' })).status, 405);

  const unregistered = await call('/app');
  assert.equal(unregistered.status, 303);
  assert.equal(unregistered.headers.location, '/anmelden');
  assert.equal(unregistered.headers['x-robots-tag'], 'noindex');
  const credentials = { email: 'synthetic-public-check@example.invalid', password: 'Local test passport 9123' };
  const signedUp = await call('/api/auth/signup', {
    method: 'POST', body: credentials, headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
  });
  assert.equal(signedUp.status, 200, signedUp.body);
  const cookie = firstCookie(signedUp.headers);
  const loggedIn = await call('/api/auth/session', { headers: { Cookie: cookie } });
  const authSession = parseJson(loggedIn.body, z.object({ account: z.object({ email: z.string() }) }));
  assert.equal(authSession.account.email, credentials.email);
  assert.equal(loggedIn.headers['x-robots-tag'], 'noindex');
  const signedInHome = await call('/?mail=' + encodeURIComponent(credentials.email), { headers: { Cookie: cookie } });
  assert.equal(signedInHome.body, home.body);
  assert.equal(signedInHome.headers['set-cookie'], undefined);
  const app = await call('/app', { headers: { Cookie: cookie } });
  assert.equal(app.status, 200);
  assert.equal(app.headers['x-robots-tag'], 'noindex');
  assert.notEqual(app.body, home.body);
});

test('the configured HTTPS origin alone controls the public canonicals and sitemap', { timeout: 10000 }, async t => {
  const { call } = await startApi(t, publicOrigin);
  const headers = { Host: publicHost, 'X-Forwarded-Host': 'foreign.example.invalid' };
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const internalLinks = new Set<string>();
  for (const path of publicPages) {
    const page = await call(path, { headers });
    assert.equal(page.status, 200, path);
    assert.match(responseHeader(page.headers, 'content-type'), /^text\/html\b/);
    assert.equal(page.headers['x-robots-tag'], undefined);
    assert.equal(page.headers['set-cookie'], undefined);
    assert.match(page.body, /<html\b[^>]*\blang=["']de(?:-[A-Z]{2})?["']/i);
    const canonicalTag = page.body.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/i);
    const canonical = canonicalTag?.[0].match(/\bhref=["']([^"']+)["']/i);
    assert.equal(canonical?.[1], publicOrigin + path, path);
    assert.doesNotMatch(page.body, /foreign\.example\.invalid/);
    const title = page.body.match(/<title>([^<]+)<\/title>/i)?.[1].trim();
    const descriptionTag = page.body.match(/<meta\b[^>]*\bname=["']description["'][^>]*>/i);
    const description = descriptionTag?.[0].match(/\bcontent=(["'])(.*?)\1/i)?.[2].trim();
    assert.ok(title && description, path);
    assert.ok(!titles.has(title), path);
    assert.ok(!descriptions.has(description), path);
    titles.add(title);
    descriptions.add(description);
    const art = guideIllustrations.get(path);
    if (art) {
      assert.match(page.body, /<meta property="og:type" content="article">/, path);
      assert.match(page.body, new RegExp(`class="guide-pixel guide-pixel-${art}" aria-hidden="true"`), path);
      assert.equal([...page.body.matchAll(/<section aria-labelledby="teil-\d+">/g)].length, 3, path);
    }
    for (const [, href] of page.body.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
      if (href.startsWith('#')) continue;
      const link = new URL(href, publicOrigin + path);
      if (link.origin === publicOrigin) internalLinks.add(link.pathname);
    }
  }
  for (const path of publicPages) assert.ok(internalLinks.has(path), path + ' ist intern verlinkt');
  for (const path of internalLinks) {
    if (publicPages.includes(path)) continue;
    assert.ok([200, 303].includes((await call(path, { headers })).status), path);
  }
  const get = await call('/wissen', { headers });
  const head = await call('/wissen', { method: 'HEAD', headers });
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
  assert.equal(Number(head.headers['content-length']), Buffer.byteLength(get.body));
  assert.equal(head.headers['referrer-policy'], 'no-referrer');
  assert.match(responseHeader(head.headers, 'content-security-policy'), /default-src 'self'/);
  for (const [path, type] of [
    ['/landing.css', /^text\/css\b/], ['/assets/pixel-postlicht.svg', /^image\/svg\+xml\b/],
    ['/guide-art.css', /^text\/css\b/],
    ['/build/landing-motion.js', /^text\/javascript\b/],
    ['/flower-pointer.css', /^text\/css\b/],
    ['/assets/cursor-blossom.png', /^image\/png\b/],
  ] as const) {
    const asset = await call(path, { headers });
    assert.equal(asset.status, 200, path);
    assert.match(responseHeader(asset.headers, 'content-type'), type, path);
    assert.equal(asset.headers['set-cookie'], undefined);
  }
  const robots = await call('/robots.txt', { headers });
  assert.equal(robots.status, 200);
  assert.deepEqual(robots.body.split(/\r?\n/).filter(line => /^Disallow:/i.test(line)), ['Disallow: /api/']);
  assert.ok(robots.body.includes('Sitemap: ' + publicOrigin + '/sitemap.xml'));
  const sitemap = await call('/sitemap.xml', { headers });
  assert.equal(sitemap.status, 200);
  assert.match(responseHeader(sitemap.headers, 'content-type'), /^(?:application|text)\/xml\b/);
  assert.match(sitemap.body, /<urlset xmlns=["']http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']>/);
  const indexed = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, location]) => location);
  assert.deepEqual(indexed.sort(), publicPages.map(path => publicOrigin + path).sort());

  const loopback = await call('/');
  assert.equal(loopback.status, 200);
  assert.equal(loopback.headers['x-robots-tag'], 'noindex');
  assert.doesNotMatch(loopback.body, /rel=["']canonical["']/);
  assert.equal((await call('/sitemap.xml')).status, 404);
  const unknown = await call('/', { headers: { Host: 'foreign.example.invalid' } });
  assert.equal(unknown.status, 403);
  assert.equal(unknown.headers['x-robots-tag'], 'noindex');
  assert.doesNotMatch(unknown.body, /foreign\.example\.invalid/);
});

test('public heroes show the brand and sign-in while the footer links every public page', { timeout: 10000 }, async t => {
  const { call } = await startApi(t);
  for (const path of ['/', '/wissen/mehrere-email-adressen', '/datenschutz']) {
    const { status, body } = await call(path);
    assert.equal(status, 200, path);
    assert.match(body, /<a class="skip" href="#inhalt">Zum Inhalt<\/a>\s*<main id="inhalt" tabindex="-1">/, path);
    const main = body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)?.[1];
    assert.ok(main, path);
    assert.equal([...main.matchAll(/href="\/anmelden"/g)].length, 1, path);
    assert.match(main, /<div class="width hero-utility"><a class="brand-home" href="\/".*?<\/a><a class="login-link" href="\/anmelden">Anmelden<\/a><\/div>/, path);
    assert.doesNotMatch(body, /masthead|primary-nav/, path);

    const footer = body.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/)?.[1];
    assert.ok(footer, path);
    const links = [...footer.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);
    for (const href of [...publicPages, '/impressum', '/datenschutz', '/registrieren', '/anmelden']) {
      assert.equal(links.filter((link) => link === href).length, 1, href);
    }
    for (const kind of ['information', 'guides', 'account', 'legal']) {
      assert.ok(footer.includes(`aria-labelledby="footer-${kind}"`), kind);
      assert.ok(footer.includes(`id="footer-${kind}"`), kind);
    }
    assert.doesNotMatch(footer, /class="brand-home"/, path);
    assert.ok(footer.includes(`href="${path}" aria-current="page"`), path);
  }
});

test('application, sign-in, demo, API, and Gmail handoff expose noindex', { timeout: 10000 }, async t => {
  const { call } = await startApi(t, publicOrigin);
  const headers = { Host: publicHost };
  for (const [path, status] of [
    ['/app', 303], ['/demo', 200], ['/anmelden', 200], ['/registrieren', 200],
    ['/konto-wiederherstellen', 200], ['/email-bestaetigen', 200], ['/api/auth/session', 200],
    ['/api/catalog', 200], ['/missing-page', 404],
  ] as const) {
    const page = await call(path, { headers });
    assert.equal(page.status, status, path);
    assert.equal(page.headers['x-robots-tag'], 'noindex', path);
  }
  const callback = await call('/api/gmail/callback', { headers });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers['x-robots-tag'], 'noindex');
  const back = await call(responseHeader(callback.headers, 'location').split('#')[0], { headers });
  assert.equal(back.status, 200);
  assert.match(back.body, /src=["']\/build\/account\.js["']/);
  assert.equal(back.headers['x-robots-tag'], 'noindex');
  assert.equal(back.headers['set-cookie'], undefined);
});

test('legal notices are public without cookies and linked from entry and account pages', { timeout: 10000 }, async t => {
  const { call } = await startApi(t, publicOrigin);
  const headers = { Host: publicHost };
  for (const [path, title] of [['/impressum', 'Impressum'], ['/datenschutz', 'Datenschutz']]) {
    const page = await call(path, { headers });
    assert.equal(page.status, 200);
    assert.match(page.body, new RegExp(`<h1>${title}</h1>`));
    assert.match(page.body, /href="mailto:hello@sixsentences\.com"/);
    assert.equal(page.headers['set-cookie'], undefined);
    assert.equal(page.headers['x-robots-tag'], 'noindex');
    assert.doesNotMatch(page.body, /rel="canonical"/);
  }
  for (const path of ['/', '/anmelden', '/registrieren']) {
    const page = await call(path, { headers });
    assert.match(page.body, /href="\/impressum"/);
    assert.match(page.body, /href="\/datenschutz"/);
  }
  const demo = await call('/demo', { headers });
  assert.doesNotMatch(demo.body, /<footer/);
});

test('public demo is read-only and shares sample data without cookies or per-visitor records', { timeout: 10000 }, async t => {
  const { call, localOrigin, storedWorkspaces } = await startApi(t, publicOrigin);
  const headers = { Host: publicHost };
  const publicState = await call('/api/state', { headers });
  const state = parseJson(publicState.body, previewWorkspace);
  assert.equal(publicState.status, 200);
  assert.equal(publicState.headers['set-cookie'], undefined);
  assert.ok(state.demo && state.readOnlyDemo);
  assert.equal(state.profile, null);
  assert.equal(state.cases.length, state.brokers.length);
  assert.equal(storedWorkspaces(), 0);

  const parallel = await Promise.all(Array.from({ length: 12 }, () => call('/api/state', { headers })));
  for (const result of parallel) {
    assert.equal(result.body, publicState.body);
    assert.equal(result.headers['set-cookie'], undefined);
  }
  const apollo = required(state.cases.find(item => item.broker === 'apollo'), 'Apollo sample case is missing.');
  const detail = await call('/api/cases/' + apollo.id, { headers });
  assert.equal(detail.status, 200);
  assert.equal(parseJson(detail.body, z.object({ identifierCoverage: z.array(z.unknown()) })).identifierCoverage.length, 2);
  assert.equal(storedWorkspaces(), 0);

  const local = await call('/api/state');
  const localCookie = firstCookie(local.headers);
  const localCase = required(parseJson(local.body, caseList).cases[0], 'Local preview case is missing.').id;
  assert.equal(storedWorkspaces(), 1);
  // A local preview cookie cannot target its private or locally editable data on the public host.
  const oldCookie = { ...headers, Cookie: localCookie };
  assert.equal((await call('/api/state', { headers: oldCookie })).body, publicState.body);
  assert.equal((await call('/api/cases/' + localCase, { headers: oldCookie })).status, 404);
  assert.equal((await call('/api/export', { headers: oldCookie })).status, 401);
  assert.equal((await call('/api/state?account=required', { headers: oldCookie })).status, 401);
  assert.equal((await call('/api/profile', {
    method: 'POST', headers: { ...oldCookie, Origin: publicOrigin, 'Content-Type': 'application/json' }, body: {},
  })).status, 401);
  assert.equal((await call('/api/cases/' + localCase, { headers: { Host: new URL(localOrigin).host, Cookie: localCookie } })).status, 200);
  assert.equal(storedWorkspaces(), 1);
});

test('opening the demo while signed in keeps the account out of the preview', { timeout: 10000 }, async t => {
  const { call, localOrigin, storedWorkspaces } = await startApi(t);
  const credentials = { email: 'account-for-demo@example.invalid', password: 'Local test passport 9123' };
  const writeHeaders = { Origin: localOrigin, 'Content-Type': 'application/json' };
  const signup = await call('/api/auth/signup', { method: 'POST', body: credentials, headers: writeHeaders });
  assert.equal(signup.status, 200);
  const Cookie = firstCookie(signup.headers);
  const setup = await call('/api/profile', {
    method: 'POST', headers: { ...writeHeaders, Cookie }, body: {
      name: 'Fiktives Konto', email: credentials.email, country: 'DE', brokers: ['apollo'],
      workEmail: true, consent: true, signature: { name: 'Fiktives Konto', version: 2, agent: 'Vergissmich (Testbetrieb)' },
    },
  });
  assert.equal(setup.status, 200);
  const ownState = parseJson(setup.body, caseList);
  const casePath = '/api/cases/' + required(ownState.cases[0], 'Account case is missing.').id;
  assert.equal((await call(casePath, { headers: { Cookie } })).status, 200);
  assert.equal((await call(casePath + '?demo=public', { headers: { Cookie } })).status, 404);
  const demo = await call('/api/state?demo=public', { headers: { Cookie } });
  assert.equal(demo.status, 200);
  assert.equal(parseJson(demo.body, previewFlag).readOnlyDemo, true);
  assert.ok(!demo.body.includes(credentials.email));
  assert.equal(storedWorkspaces(), 1);
});

test('only an explicitly enabled production demo provides read-only examples', { timeout: 10000 }, async t => {
  const { call, storedWorkspaces } = await startApi(t, publicOrigin, {
    PRIVACY_DEPLOYMENT: 'production', PRIVACY_PUBLIC_DEMO_ENABLED: '1',
  });
  const headers = { Host: publicHost };
  const login = await call('/anmelden', { headers });
  assert.match(login.body, /href="\/demo">Demo kostenlos ansehen/);
  const landing = await call('/', { headers });
  assert.doesNotMatch(landing.body, /Fallakte · Beispiel|mika@/);
  const demo = await call('/demo', { headers });
  assert.equal(demo.status, 200);
  assert.equal(demo.headers['x-robots-tag'], 'noindex');
  assert.equal(demo.headers['set-cookie'], undefined);
  assert.match(demo.body, /data-public-demo="true"/);

  const state = await call('/api/state?demo=public', { headers });
  assert.equal(state.status, 200);
  assert.equal(state.headers['set-cookie'], undefined);
  const preview = parseJson(state.body, previewWorkspace);
  assert.equal(preview.readOnlyDemo, true);
  assert.equal(preview.profile, null);
  const withCookie = { ...headers, Cookie: '__Host-vergissmich=' + 'x'.repeat(43) };
  assert.equal((await call('/api/state?demo=public', { headers: withCookie })).body, state.body);
  const caseId = required(preview.cases[0], 'Production preview case is missing.').id;
  assert.equal((await call('/api/cases/' + caseId + '?demo=public', { headers: withCookie })).status, 200);
  assert.equal((await call('/api/cases/unknown?demo=public', { headers })).status, 404);
  assert.equal((await call('/api/state', { headers })).status, 401);
  for (const path of ['/api/state?demo=public&account=required', '/api/export?demo=public', '/index.html', '/api/gmail/start'])
    assert.equal((await call(path, { headers })).status, 404, path);
  for (const path of ['/api/state?demo=public', '/api/profile?demo=public', '/api/auth/signup?demo=public', '/api/sample']) {
    const write = await call(path, { method: 'POST', body: {}, headers: {
      ...headers, Origin: publicOrigin, 'Content-Type': 'application/json',
    } });
    assert.equal(write.status, 404, path);
    assert.equal(write.headers['set-cookie'], undefined);
  }
  assert.equal(storedWorkspaces(), 0);
});

test('account pages negotiate language and keep sign-in errors generic for unknown accounts', async (t) => {
  const { call, localOrigin } = await startApi(t);
  const browser = { 'Accept-Language': 'fr-FR, de;q=0.4, en-GB;q=0.9' };
  const english = await call('/anmelden', { headers: browser });
  assert.equal(english.headers['content-language'], 'en');
  assert.match(responseHeader(english.headers, 'vary'), /Accept-Language/i);
  assert.match(english.body, /<html lang="en">/);
  assert.match(english.body, /Welcome back/);
  const german = await call('/registrieren?lang=de', { headers: browser });
  assert.equal(german.headers['content-language'], 'de');
  assert.match(german.body, /Konto erstellen/);
  assert.doesNotMatch(german.body, /{{[A-Za-z]+}}/);

  const invalid = await call('/api/auth/login', {
    method: 'POST',
    headers: { ...browser, Origin: localOrigin, 'Content-Type': 'application/json' },
    body: { email: 'unknown@example.invalid', password: 'a-local-test-password' },
  });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers['content-language'], 'en');
  const error = parseJson(invalid.body, z.object({ code: z.string(), error: z.string() }));
  assert.equal(error.code, 'auth_invalid_credentials');
  assert.match(error.error, /Check your email and password/);
  assert.doesNotMatch(error.error, /unknown@example/);
});
