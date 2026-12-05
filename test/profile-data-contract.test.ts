import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const errorPayload = z.object({ error: z.string() });
const profilePayload = z.object({
  items: z.array(z.object({
    id: z.string(),
    value: z.string(),
    platform: z.enum(['ios', 'android']).optional(),
  })),
});

test('Profildaten-API validiert Aktionsformen und erhält die Geschäftsregeln', { timeout: 10000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'privacy-profile-http-'));
  const originalData = process.env.PRIVACY_DATA;
  process.env.PRIVACY_DATA = data;
  const { db } = await import('../services/store.ts');
  const { activeAccount, registerAccount } = await import('../services/accounts.ts');
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const { port } = address;
  await new Promise<void>((resolve) => listener.close(() => resolve()));

  const origin = 'http://127.0.0.1:' + port;
  const env = {
    ...process.env,
    PORT: String(port),
    PRIVACY_DEPLOYMENT: 'production',
    PRIVACY_PUBLIC_ORIGIN: '',
    PRIVACY_ACCOUNT_FROM: 'login@example.invalid',
    PRIVACY_ACCOUNT_RESEND_KEY: 'synthetic-profile-mail-key',
  };
  const api = spawn(process.execPath, [fileURLToPath(new URL('../services/api.ts', import.meta.url))], {
    env, stdio: 'ignore',
  });
  const ended = once(api, 'exit');
  try {
    const registration = await registerAccount(
      { email: 'profile-fixture@example.invalid', password: 'Local test passport 9123' }, {},
    );
    assert.ok('token' in registration);
    const token = registration.token;
    const account = activeAccount(token);
    assert.ok(account);
    db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(account.id, Date.now());
    const session = 'vergissmich=' + token;
    for (let attempt = 0; attempt < 50; attempt++) {
      if (await fetch(origin + '/healthz').then((r) => r.status === 204, () => false)) break;
      await delay(50);
    }

    const post = (body: unknown, cookie = session) => fetch(origin + '/api/profile-data', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const malformed = [
      [{ action: 'invalid' }, /Unbekannte Aktion/],
      [{ action: 'add', kind: 'email', value: 'extra@example.invalid' }, /kann nicht ergänzt werden/],
      [{ action: 'add', kind: 'address', value: { street: 'Musterstraße' } }, /Anschrift/],
      [{ action: 'add', kind: 'advertisingId', value: { value: 'invalid', platform: 'desktop' } }, /Android/],
      [{ action: 'remove' }, /entfernt werden soll/],
      [{ action: 'start', email: 'extra@example.invalid', professional: 'true' }, /beruflich/],
      [{ action: 'verify', code: 12345678 }, /Bestätigungscode/],
    ] as const;
    for (const [body, message] of malformed) {
      const result = await post(body);
      assert.equal(result.status, 400);
      assert.match(errorPayload.parse(await result.json()).error, message);
    }
    assert.equal((await post(malformed[2][0], '')).status, 401);
    assert.equal((await post({ action: 'verify', code: '12345678' })).status, 403);
    assert.equal((await post({ action: 'resend' })).status, 403);

    const id = '0ed67c50-228a-4765-a86b-82b628a14698';
    const advertising = (platform: string) => ({
      action: 'add', kind: 'advertisingId', value: { value: ' ' + id.toUpperCase() + ' ', platform },
    });
    const saved = await post(advertising('ios'));
    assert.equal(saved.status, 200);
    const [item] = profilePayload.parse(await saved.json()).items;
    assert.ok(item);
    assert.equal(item.value, id);
    assert.equal(item.platform, 'ios');
    assert.equal((await post(advertising('android'))).status, 409);

    const phone = await post({ action: 'add', kind: 'phone', value: '+49 (123) 456-7890', ignored: true });
    assert.equal(phone.status, 200);
    assert.ok(profilePayload.parse(await phone.json()).items.some(({ value }) => value === '+491234567890'));
    const removed = await post({ action: 'remove', id: item.id });
    assert.equal(removed.status, 200);
    assert.ok(!profilePayload.parse(await removed.json()).items.some(({ id: savedId }) => savedId === item.id));
    for (const legacyId of ['legacy-address', 'legacy-phone'])
      assert.equal((await post({ action: 'remove', id: legacyId })).status, 200);

    const link = await post({ action: 'start', email: 'extra@example.invalid' });
    assert.equal(link.status, 202);
    assert.match(link.headers.get('set-cookie') || '', /vergissmich-linked-email=/);
  } finally {
    api.kill('SIGTERM');
    await ended;
    db.close();
    if (originalData === undefined) delete process.env.PRIVACY_DATA;
    else process.env.PRIVACY_DATA = originalData;
    rmSync(data, { force: true, recursive: true });
  }
});
