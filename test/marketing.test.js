import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const publicHost = 'privacy-site.example.invalid';
const publicOrigin = 'https://' + publicHost;
const publicPages = [
  '/', '/so-funktionierts', '/datenbroker', '/sicherheit', '/familie', '/wissen',
  '/wissen/datenbroker-loeschen', '/wissen/loeschrecht-dsgvo', '/wissen/dauerhafte-sperre',
  '/wissen/telefonbuch-eintrag-loeschen', '/wissen/berufliche-kontaktdaten',
  '/wissen/werbesperre-datenbroker', '/wissen/familie-datenschutz', '/wissen/mehrere-email-adressen',
];

async function startApi(t, configuredOrigin = '') {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const data = await mkdtemp(join(tmpdir(), 'privacy-marketing-'));
  const localOrigin = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../services/api.js', import.meta.url))], {
    env: { ...process.env, PORT: String(port), PRIVACY_DATA: data,
      PRIVACY_PUBLIC_ORIGIN: configuredOrigin, PRIVACY_ACCOUNT_VERIFY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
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
    call(path, { method = 'GET', body, headers = {} } = {}) {
      return new Promise((resolve, reject) => {
        const req = request(localOrigin + path, { method, headers }, res => {
          res.setEncoding('utf8');
          let text = '';
          res.on('data', chunk => { text += chunk; });
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }));
          res.on('error', reject);
        });
        req.on('error', reject);
        req.end(body === undefined ? undefined : JSON.stringify(body));
      });
    },
  };
}

test('local public pages issue no cookies and stay outside search indexing', { timeout: 10000 }, async t => {
  const { call, localOrigin } = await startApi(t);
  const home = await call('/');
  assert.equal(home.status, 200);
  assert.match(home.headers['content-type'], /^text\/html\b/);
  assert.equal(home.headers['x-robots-tag'], 'noindex');
  assert.equal(home.headers['set-cookie'], undefined);
  assert.doesNotMatch(home.body, /<link[^>]+rel=["']canonical["']/i);
  const robots = await call('/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(robots.headers['content-type'], /^text\/plain\b/);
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
  const cookie = signedUp.headers['set-cookie'][0].split(';')[0];
  const loggedIn = await call('/api/auth/session', { headers: { Cookie: cookie } });
  assert.equal(JSON.parse(loggedIn.body).account.email, credentials.email);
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
  const titles = new Set();
  const descriptions = new Set();
  const internalLinks = new Set();
  for (const path of publicPages) {
    const page = await call(path, { headers });
    assert.equal(page.status, 200, path);
    assert.match(page.headers['content-type'], /^text\/html\b/);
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
  assert.match(head.headers['content-security-policy'], /default-src 'self'/);
  for (const [path, type] of [
    ['/landing.css', /^text\/css\b/], ['/assets/pixel-postlicht.svg', /^image\/svg\+xml\b/],
  ]) {
    const asset = await call(path, { headers });
    assert.equal(asset.status, 200, path);
    assert.match(asset.headers['content-type'], type, path);
    assert.equal(asset.headers['set-cookie'], undefined);
  }
  const robots = await call('/robots.txt', { headers });
  assert.equal(robots.status, 200);
  assert.deepEqual(robots.body.split(/\r?\n/).filter(line => /^Disallow:/i.test(line)), ['Disallow: /api/']);
  assert.ok(robots.body.includes('Sitemap: ' + publicOrigin + '/sitemap.xml'));
  const sitemap = await call('/sitemap.xml', { headers });
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers['content-type'], /^(?:application|text)\/xml\b/);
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

test('application, sign-in, demo, API, and Gmail handoff expose noindex', { timeout: 10000 }, async t => {
  const { call } = await startApi(t, publicOrigin);
  const headers = { Host: publicHost };
  for (const [path, status] of [
    ['/app', 303], ['/demo', 200], ['/anmelden', 200], ['/registrieren', 200],
    ['/konto-wiederherstellen', 200], ['/email-bestaetigen', 200], ['/api/auth/session', 200],
    ['/api/catalog', 200], ['/missing-page', 404],
  ]) {
    const page = await call(path, { headers });
    assert.equal(page.status, status, path);
    assert.equal(page.headers['x-robots-tag'], 'noindex', path);
  }
  const callback = await call('/api/gmail/callback', { headers });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers['x-robots-tag'], 'noindex');
  const back = await call(callback.headers.location.split('#')[0], { headers });
  assert.equal(back.status, 200);
  assert.match(back.body, /src=["']\/account\.js["']/);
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
  for (const path of ['/', '/anmelden', '/registrieren', '/demo']) {
    const page = await call(path, { headers });
    assert.match(page.body, /href="\/impressum"/);
    assert.match(page.body, /href="\/datenschutz"/);
  }
});
