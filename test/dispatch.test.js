import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fingerprintKey } from '../services/dispatch-config.js';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-dispatch-'));
const provider = 'fixture-provider-credential';
const tokens = { north: 'A'.repeat(43), south: 'B'.repeat(43) };
Object.assign(process.env, {
  PRIVACY_DATA: runtime,
  PRIVACY_MANDATE_AGENT: 'Fiktive Datenschutz GmbH',
  PRIVACY_FROM: 'service@example.invalid',
  PRIVACY_REPLY_TO: 'reply@example.invalid',
  PRIVACY_DISPATCH_KEYS: JSON.stringify(tokens),
  PRIVACY_DISPATCH_RESEND_SHA256: fingerprintKey(provider),
});
delete process.env.RESEND_API_KEY;
delete process.env.PRIVACY_INBOUND_DOMAIN;

const { db } = await import('../services/store.js');
const { storedAuthorization } = await import('../services/authorization.js');
const { dispatchServer } = await import('../services/dispatch-api.js');
const {
  session,
  createProfile,
  snapshot,
  withdraw,
  recordReply,
  scheduleCycles,
  scheduleDueFollowups,
  signExistingMandate,
} = await import('../services/flow.js');
const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.js');
const { tick } = await import('../services/worker.js');

const server = dispatchServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

async function enroll(alias, broker = 'apollo') {
  const profile = {
    name: 'Fiktive Person',
    email: alias + '@example.invalid',
    country: 'DE',
    brokers: [broker],
    validUntil: '2099-01-01T00:00:00Z',
    consent: true,
    workEmail: true,
    mode: 'live',
    intervalMonths: 2,
    signature: { name: 'Fiktive Person', version: 2, agent: process.env.PRIVACY_MANDATE_AGENT },
  };
  const space = session().space.id;
  const invite = makePilotInvite({
    ...profile,
    ...(broker === 'hunter' ? { inlineMandateBrokers: [broker] } : {}),
  });
  if (broker === 'hunter') assert.deepEqual(previewPilotInvite(invite.token).inlineMandateBrokers, [broker]);
  const payload = { ...profile, pilotCode: invite.token };
  await assert.rejects(() => createProfile(space, { ...payload, signature: null }), /unterschreibe/);
  assert.equal(storedAuthorization(space), null);
  await createProfile(space, payload);
  return { space, caseId: snapshot(space).cases[0].id, signature: profile.signature };
}
const cleanup = (space) => db.prepare('DELETE FROM spaces WHERE id=?').run(space);
const gateway = (path, fields, worker = 'north', token = tokens[worker]) =>
  fetch(origin + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'X-Dispatch-Worker': worker,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ providerKey: fingerprintKey(provider), ...fields }),
  });
const claim = async (worker) => (await gateway('/claim', {}, worker)).json();
const permit = async (grant, worker) => (await gateway('/permit', grant, worker)).json();

test('Worker erhält erst nach erneuter Prüfung Inhalt, und Widerruf zwischen Reservierung und Freigabe greift', async () => {
  const { space } = await enroll('withdrawal');
  try {
    assert.equal(await tick(), false);
    assert.equal((await gateway('/claim', {}, 'north', 'wrong')).status, 401);
    assert.equal((await gateway('/claim', { providerKey: 'wrong' })).status, 403);
    const grant = await claim();
    assert.deepEqual(Object.keys(grant).sort(), ['id', 'lease', 'sendBefore']);
    assert.equal((await gateway('/permit', grant, 'south')).status, 409);
    assert.equal(
      (await gateway('/result', { ...grant, outcome: 'accepted', receipt: 'fake-receipt' })).status,
      409,
    );
    withdraw(space);
    assert.equal((await gateway('/permit', grant)).status, 409);
    assert.equal((await gateway('/claim', {})).status, 204);
  } finally {
    cleanup(space);
  }
});

test('Freigabe der Online-Vollmacht bleibt bei Wiederholungen und neuen Schutzläufen identisch', async () => {
  const { space, caseId } = await enroll('renew', 'hunter');
  try {
    const old = await claim();
    const { payload } = await permit(old);
    assert.equal(payload.attachments[0].content, storedAuthorization(space).pdf);
    assert.equal(payload.attachments[0].filename, 'Vollmacht.pdf');
    db.prepare('UPDATE jobs SET next_at=0 WHERE id=?').run(old.id);
    const reclaimed = await claim('south');
    assert.equal(reclaimed.id, old.id);
    assert.notEqual(reclaimed.lease, old.lease);
    assert.deepEqual((await permit(reclaimed, 'south')).payload, payload);
    const result = { ...reclaimed, outcome: 'accepted', receipt: 'synthetic-receipt' };
    assert.equal((await gateway('/result', { ...result, lease: old.lease })).status, 409);
    assert.equal((await gateway('/result', result, 'south')).status, 200);
    assert.equal((await gateway('/result', result, 'south')).status, 200);
    assert.equal((await gateway('/result', { ...result, receipt: 'another-receipt' }, 'south')).status, 409);
    assert.equal(snapshot(space).cases[0].status, 'sent');

    recordReply(space, caseId, { status: 'confirmed', note: 'Synthetische Antwort' }, 'operator');
    db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(space);
    scheduleCycles();
    const cycle = await claim();
    assert.notEqual(cycle.id, old.id);
    assert.deepEqual((await permit(cycle)).payload.attachments, payload.attachments);
  } finally {
    cleanup(space);
  }
});

test('Fällige Wiederholungen und abgelaufene Leases kommen vor neu eingereihten Anfragen', async () => {
  const spaces = [];
  try {
    for (const alias of ['fair-retry', 'fair-expired']) {
      const { space } = await enroll(alias);
      spaces.push(space);
    }
    const retry = await claim('north');
    const expired = await claim('south');
    assert.ok((await permit(retry, 'north')).payload);
    assert.ok((await permit(expired, 'south')).payload);
    assert.equal((await gateway('/result', { ...retry, outcome: 'retry' }, 'north')).status, 200);

    const at = Date.now();
    const reschedule = db.prepare('UPDATE jobs SET next_at=? WHERE id=?');
    reschedule.run(at - 10_000, retry.id);
    reschedule.run(at - 5_000, expired.id);
    const fresh = await enroll('fair-new');
    spaces.push(fresh.space);
    const queued = db.prepare('SELECT id,next_at FROM jobs WHERE case_id=?').get(fresh.caseId);

    assert.equal((await claim('north')).id, retry.id);
    const recovered = await claim('south');
    assert.equal(recovered.id, expired.id);
    assert.notEqual(recovered.lease, expired.lease);
    assert.equal((await claim('north')).id, queued.id);
    assert.ok(queued.next_at >= at);
  } finally {
    for (const space of spaces) cleanup(space);
  }
});

test('Eine neue Frist hält auch eine bereits reservierte Nachfrage zurück', async () => {
  const { space, caseId } = await enroll('extended');
  try {
    const initial = await claim();
    await permit(initial);
    assert.equal(
      (await gateway('/result', { ...initial, outcome: 'accepted', receipt: 'initial-extension-receipt' }))
        .status,
      200,
    );
    recordReply(space, caseId, { status: 'received', note: 'Synthetischer Eingang' }, 'operator');
    db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(caseId);
    scheduleDueFollowups();
    const reminder = await claim();

    recordReply(
      space,
      caseId,
      { status: 'extended', note: 'Synthetische Fristverlängerung', dueDate: '2098-01-19' },
      'operator',
    );
    assert.equal((await gateway('/permit', reminder)).status, 409);
    assert.equal((await gateway('/result', { ...reminder, outcome: 'not-started' })).status, 200);
    const job = db.prepare('SELECT tries,first_attempt FROM jobs WHERE id=?').get(reminder.id);
    assert.equal(job.tries, 0);
    assert.equal(job.first_attempt, null);
    db.prepare('UPDATE jobs SET next_at=0 WHERE id=?').run(reminder.id);
    assert.equal((await gateway('/claim', {})).status, 204);
    db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(caseId);
    scheduleDueFollowups();
    assert.equal((await claim()).id, reminder.id);
  } finally {
    cleanup(space);
  }
});

test('Aus einem separaten Prozess erfolgt der Versand ohne Datenbankzugriff', async () => {
  const { space, signature } = await enroll('process');
  try {
    db.prepare('DELETE FROM authorizations WHERE space=?').run(space);
    assert.equal(snapshot(space).signatureRequired, true);
    assert.equal((await gateway('/claim', {})).status, 204);
    await signExistingMandate(space, signature);
    assert.equal(snapshot(space).signatureRequired, false);
    const script = `
      import assert from 'node:assert/strict';
      import { dispatchClientConfig } from '${new URL('../services/dispatch-config.js', import.meta.url)}';
      import { brokerDeliveryTick } from '${new URL('../services/broker-worker.js', import.meta.url)}';
      const request = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        if (url.startsWith(process.env.PRIVACY_DISPATCH_ORIGIN)) return request(url, init);
        assert.equal(url, 'https://api.resend.com/emails');
        assert.equal(init.headers.Authorization, 'Bearer ' + process.env.RESEND_API_KEY);
        const message = JSON.parse(init.body);
        assert.equal(message.to, 'privacy@apollo.io');
        assert.equal(message.attachments[0].filename, 'Vollmacht.pdf');
        return Response.json({ id: 'independent-worker-receipt' });
      };
      assert.equal(await brokerDeliveryTick(dispatchClientConfig()), true);
    `;
    const workerRuntime = join(runtime, 'worker-no-database');
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env: {
        ...process.env,
        PRIVACY_DISPATCH_ORIGIN: origin,
        PRIVACY_DISPATCH_WORKER_ID: 'north',
        PRIVACY_DISPATCH_WORKER_TOKEN: tokens.north,
        PRIVACY_DATA: workerRuntime,
        RESEND_API_KEY: provider,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (data) => (errors += data));
    const [exit] = await once(child, 'close');
    assert.equal(exit, 0, errors);
    assert.equal(existsSync(workerRuntime), false);
    assert.equal(snapshot(space).cases[0].status, 'sent');
  } finally {
    cleanup(space);
  }
});
