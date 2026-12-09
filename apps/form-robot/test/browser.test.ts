import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FormRecipe } from '@tarnblau/catalog';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captchaRequest, withBrowser } from '../src/browser.ts';
import { runRecipe } from '../src/run.ts';

// The browser is installed in CI and in the image; elsewhere this suite runs once `npx playwright-core install
// --only-shell chromium` has fetched it.
const available = await chromium
  .launch({ headless: true })
  .then(async (browser) => {
    await browser.close();
    return true;
  })
  .catch(() => false);

const page = (port: number) => `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>Datenschutzanfrage</title>
<script src="http://localhost:${port}/tracker.js"></script></head>
<body>
<form id="request">
  <select id="salutation" name="salutation" required><option value="">Anrede</option><option>Frau</option><option>Herr</option></select>
  <input id="name" name="name" required>
  <input id="email" name="email" type="email" required>
  <label><input id="erasure" name="erasure" type="checkbox" value="loeschen"> Löschung</label>
  <label class="styled"><input id="privacy" name="privacy" type="checkbox" value="1" required style="opacity:0;position:absolute;width:1px;height:1px">
    Datenschutzhinweise gelesen</label>
  <textarea id="message" name="message"></textarea>
  <button type="submit">Absenden</button>
</form>
<p id="done" hidden>Vielen Dank, Ihre Anfrage ist eingegangen.</p>
<script>
  document.getElementById('request').addEventListener('submit', async (event) => {
    event.preventDefault();
    const response = await fetch('/api/submit', { method: 'POST', body: new URLSearchParams(new FormData(event.target)) });
    if (response.ok) { event.target.hidden = true; document.getElementById('done').hidden = false; }
  });
</script>
</body></html>`;

let port = 0;
let trackerHits = 0;
const posted: URLSearchParams[] = [];
const server = createServer(async (req: IncomingMessage, res) => {
  if (req.url === '/tracker.js') {
    trackerHits++;
    res.writeHead(200, { 'content-type': 'text/javascript' }).end('window.tracked = true;');
  } else if (req.url === '/guarded') {
    res
      .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      .end(
        '<!doctype html><html><head><script src="https://www.google.com/recaptcha/api.js" async></script></head>' +
          '<body><form><input id="email" type="email"><button type="submit">Send</button></form></body></html>',
      );
  } else if (req.url === '/privacy') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(port));
  } else if (req.url === '/api/submit' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    posted.push(new URLSearchParams(body));
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  } else {
    res.writeHead(404).end();
  }
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.close();
});

describe.skipIf(!available)('the robot in a real browser', () => {
  it('fills and submits the form, confirms it from the answer and keeps third parties out', async () => {
    const recipe = {
      url: `http://127.0.0.1:${port}/privacy`,
      hosts: ['127.0.0.1'],
      replies: 'us',
      steps: [
        {
          action: 'ask',
          selector: '#salutation',
          question: 'salutation',
          options: [
            { value: 'Frau', label: { de: 'Frau', en: 'Ms' } },
            { value: 'Herr', label: { de: 'Herr', en: 'Mr' } },
          ],
        },
        { action: 'fill', selector: '#name', value: 'name.full' },
        { action: 'fill', selector: '#email', value: 'agent.email' },
        { action: 'choose', selector: '#erasure' },
        { action: 'declare', selector: '#privacy', declaration: 'privacy-notice-read' },
        { action: 'fill', selector: '#message', value: 'request.text' },
        { action: 'submit', selector: 'button[type=submit]' },
      ],
      success: { response: '/api/submit', text: ['Vielen Dank'] },
      checkedAt: '2026-12-08',
    } as FormRecipe;
    const { result, blocked } = await withBrowser(recipe.hosts, 'de-DE', 60_000, async (session) => ({
      result: await runRecipe(session.driver, {
        recipe,
        values: {
          'name.full': 'Sam Selbst',
          'agent.email': 'r-abcdefghijklmnopqrst@letters.tarnblau.example',
          'request.text': 'Ich verlange die Löschung meiner Daten.',
        },
        declarations: ['privacy-notice-read'],
        answers: { salutation: 'Frau' },
      }),
      blocked: [...session.blocked],
    }));
    expect(result).toMatchObject({ status: 'submitted', responseStatus: 200 });
    expect(result.status === 'submitted' && result.confirmation).toContain('Vielen Dank');
    expect(posted).toHaveLength(1);
    expect(Object.fromEntries(posted[0]!)).toEqual({
      salutation: 'Frau',
      name: 'Sam Selbst',
      email: 'r-abcdefghijklmnopqrst@letters.tarnblau.example',
      erasure: 'loeschen',
      privacy: '1',
      message: 'Ich verlange die Löschung meiner Daten.',
    });
    expect(trackerHits).toBe(0);
    expect(blocked).toContain('localhost');
  }, 90_000);

  it('treats a blocked captcha script as a captcha and leaves the form to the person', async () => {
    const recipe = {
      url: `http://127.0.0.1:${port}/guarded`,
      hosts: ['127.0.0.1'],
      replies: 'us',
      steps: [
        { action: 'fill', selector: '#email', value: 'agent.email' },
        { action: 'submit', selector: 'button[type=submit]' },
      ],
      success: { text: ['Thanks'] },
      checkedAt: '2026-12-09',
    } as FormRecipe;
    const { result, blocked } = await withBrowser(recipe.hosts, 'en-GB', 60_000, async (session) => ({
      result: await runRecipe(session.driver, {
        recipe,
        values: { 'agent.email': 'r-abcdefghijklmnopqrst@letters.tarnblau.example' },
        declarations: [],
        answers: {},
      }),
      blocked: [...session.blocked],
    }));
    expect(result).toEqual({ status: 'needs-person', reason: 'captcha' });
    expect(blocked).toContain('www.google.com');
  }, 60_000);
});

describe('captcha requests', () => {
  it('recognises captcha and challenge services by their requests', () => {
    expect(captchaRequest(new URL('https://www.google.com/recaptcha/api.js'))).toBe(true);
    expect(captchaRequest(new URL('https://challenges.cloudflare.com/turnstile/v0/api.js'))).toBe(true);
    expect(captchaRequest(new URL('https://js.hcaptcha.com/1/api.js'))).toBe(true);
    expect(captchaRequest(new URL('https://www.google.com/maps/embed'))).toBe(false);
    expect(captchaRequest(new URL('https://broker.example/privacy'))).toBe(false);
  });
});
