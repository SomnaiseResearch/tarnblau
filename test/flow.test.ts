import { z } from 'zod';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';
import type { MailDraft, Profile } from '../services/engine-types.ts';
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const runtime = mkdtempSync(join(tmpdir(), 'privacy-test-'));
process.env.PRIVACY_DATA = runtime;
for (const k of [
  'PRIVACY_PILOT_EMAIL',
  'PRIVACY_FROM',
  'PRIVACY_REPLY_TO',
  'PRIVACY_INBOUND_DOMAIN',
  'RESEND_API_KEY',
  'PRIVACY_PARTNER_KEYS',
])
  delete process.env[k];
process.env.PRIVACY_MANDATE_AGENT = 'Fiktiver Datenschutzdienst GmbH';
const { db, brokers, digest, now, seal, unseal, nextMonth } = await import('../services/store.ts');
const {
  session: openSession,
  snapshot,
  createProfile,
  exportSpace,
  pause,
  withdraw,
  recordReply,
  caseDetail,
  changeInterval,
  scheduleCycles,
  scheduleDueFollowups,
} = await import('../services/flow.ts');
const { tick } = await import('../services/worker.ts');
const { flagDue } = await import('../services/scheduler.ts');
const { acceptPartner } = await import('../services/partner.ts');
const fetchOrig = globalThis.fetch;
function mockPilotTransport() {
  Object.assign(process.env, {
    RESEND_API_KEY: 'synthetic-test-only',
    PRIVACY_FROM: 'test@example.invalid',
    PRIVACY_REPLY_TO: 'test@example.invalid',
  });
}

function session(cookie?: string, canCreate = true) {
  const result = openSession(cookie, canCreate);
  return { ...result, space: required(result.space) };
}

const capturedEmail = z.object({
  to: z.string(), text: z.string(), subject: z.string(), reply_to: z.string(),
  attachments: z.array(z.object({ filename: z.string(), content: z.string() })).optional(),
  headers: z.record(z.string(), z.string()).optional(),
});

function requestJson(init?: RequestInit): unknown {
  if (typeof init?.body !== 'string') assert.fail('Expected a JSON body');
  return JSON.parse(init.body);
}

type ProfileFixture = Partial<Pick<Profile, 'name' | 'email' | 'address' | 'birthDate' | 'phone'>> & Record<string, unknown>;
const input = (extras: ProfileFixture = {}) => ({
  name: 'Testperson Beispiel',
  signature: {
    name: extras.name ?? 'Testperson Beispiel',
    version: 2,
    agent: process.env.PRIVACY_MANDATE_AGENT,
  },
  email: 'synthetic@example.invalid',
  country: 'DE',
  workEmail: true,
  consent: true,
  brokers: ['apollo'],
  intervalMonths: 2,
  ...extras,
});
const newSpace = async (extras: Record<string, unknown> = {}) => {
  const s = session().space.id;
  await createProfile(s, input(extras));
  return s;
};
const cleanup = (s: string) => db.prepare('DELETE FROM spaces WHERE id=?').run(s);
after(() => {
  globalThis.fetch = fetchOrig;
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});
before(() => {
  globalThis.fetch = async () => {
    throw Error('Network access disabled during tests');
  };
});
test('Sessions trennen Arbeitsbereiche, Falltexte und Testdaten', () => {
  const a = session(),
    b = session();
  assert.equal(session(a.token).space.id, a.space.id);
  assert.notEqual(a.space.id, b.space.id);
  assert.equal(snapshot(a.space.id).cases.length, brokers.length);
  assert.throws(() => caseDetail(b.space.id, snapshot(a.space.id).cases[0].id), /nicht gefunden/);
  assert.throws(() => session('unbekannt', false), /abgelaufen/);
  cleanup(a.space.id);
  cleanup(b.space.id);
});
test('Auftrag prüft Region, ausdrückliche Freigabe und eindeutiges Profil', async () => {
  const s = session().space.id;
  await assert.rejects(() => createProfile(s, input({ consent: false })), /bestätige/);
  await assert.rejects(
    () => createProfile(s, input({ signature: { ...input().signature, name: 'Anderer Name' } })),
    /unterschreibe/,
  );
  await assert.rejects(
    () => createProfile(s, input({ signature: { ...input().signature, version: 0 } })),
    /unterschreibe/,
  );
  await assert.rejects(() => createProfile(s, input({ brokers: ['unknown'] })), /passenden/);
  await assert.rejects(() => createProfile(s, input({ country: 'FR', brokers: ['az-direct'] })), /passenden/);
  await assert.rejects(() => createProfile(s, input({ mode: 'live' })), /Versand durch den Dienst/);
  await createProfile(s, input());
  await assert.rejects(() => createProfile(s, input()), /bereits/);
  assert.equal(snapshot(s).cases.length, 1);
  cleanup(s);
});
test('Personenbezogene Inhalte sind verschlüsselt, Schlüssel nur für Besitzer lesbar', async () => {
  const s = await newSpace();
  const saved = db.prepare('SELECT profile FROM spaces WHERE id=?').get(s);
  const encryptedProfile = sqlText(saved, 'profile');
  assert.ok(!encryptedProfile.includes('synthetic'));
  assert.equal(unseal<Profile>(encryptedProfile).email, 'synthetic@example.invalid');
  assert.ok(
    db
      .prepare('SELECT payload FROM jobs')
      .all()
      .every((x) => !sqlText(x, 'payload').includes('example.invalid')),
  );
  const blob = seal('vertraulich'),
    bytes = Buffer.from(blob, 'base64');
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => unseal(bytes.toString('base64')));
  assert.equal(statSync(join(runtime, 'workspace.key')).mode & 0o777, 0o600);
  cleanup(s);
});
test('Lokale Zustellung, Wiedervorlage, Antwort und neuer Schutzlauf bleiben eindeutig', async () => {
  const s = await newSpace(),
    c = snapshot(s).cases[0];
  let deliveries = 0;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /^http:\/\/127\.0\.0\.1:/);
    deliveries++;
    return Response.json({ id: z.object({ id: z.string() }).parse(requestJson(init)).id });
  };
  await Promise.all([tick(), tick()]);
  assert.equal(deliveries, 1);
  assert.equal(snapshot(s).cases[0].status, 'testing');
  recordReply(s, c.id, { status: 'received', note: 'Lokaler Eingangsbeleg' }, 'dashboard');
  db.prepare('UPDATE cases SET due=? WHERE id=?').run('2020-01-01', c.id);
  flagDue();
  flagDue();
  assert.equal(snapshot(s).events.filter((x) => x.kind === 'deadline').length, 1);
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(s);
  scheduleCycles();
  assert.equal(await tick(), true);
  assert.equal(deliveries, 2);
  recordReply(s, c.id, { status: 'confirmed', note: 'Synthetische Löschbestätigung' }, 'dashboard');
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(s);
  scheduleCycles();
  scheduleCycles();
  await tick();
  assert.equal(deliveries, 3);
  assert.equal(snapshot(s).cases.length, 1);
  const { authorization } = exportSpace(s);
  const messages = db.prepare('SELECT kind,payload FROM jobs WHERE case_id=? ORDER BY rowid').all(c.id);
  assert.deepEqual(
    messages.map(({ kind }) => kind),
    ['initial', 'followup', 'initial'],
  );
  assert.ok(authorization);
  for (const message of messages)
    assert.equal(unseal<MailDraft>(sqlText(message, 'payload')).attachments?.[0]?.content, authorization.pdf);
  cleanup(s);
});
test('Monatsende, Zweimonatswahl, Pause und Widerruf', async () => {
  assert.equal(nextMonth('2028-01-31T12:00:00Z'), '2028-02-29T12:00:00.000Z');
  assert.equal(nextMonth('2026-12-31T12:00:00Z', 2), '2027-02-28T12:00:00.000Z');
  const s = await newSpace();
  changeInterval(s, 3);
  assert.equal(snapshot(s).intervalMonths, 3);
  pause(s, true);
  assert.equal(await tick(), false);
  pause(s, false);
  withdraw(s);
  assert.throws(() => pause(s, false), /widerrufen/);
  assert.equal(await tick(), false);
  cleanup(s);
});
test('Ausbleibender Beleg löst Wiederholung und nach begrenzten Versuchen Prüfung aus', async () => {
  const s = await newSpace();
  globalThis.fetch = async () => new Response('', { status: 503 });
  for (let i = 0; i < 5; i++) {
    db.prepare('UPDATE jobs SET next_at=0').run();
    await tick();
  }
  assert.equal(snapshot(s).cases[0].status, 'review');
  assert.equal(await tick(), false);
  cleanup(s);
});
test('Signierte Vollmacht wird nur dem bestimmten Broker als PDF beigefügt', async () => {
  const content = Buffer.from('%PDF-1.4\nsynthetic test document').toString('base64');
  const s = await newSpace({ brokers: ['apollo', 'hunter'], proof: { broker: 'hunter', content } });
  const jobs = db
    .prepare('SELECT c.broker,j.payload FROM jobs j JOIN cases c ON c.id=j.case_id WHERE c.space=?')
    .all(s);
  assert.equal(jobs.length, 2);
  for (const j of jobs)
    assert.equal(
      unseal<MailDraft>(sqlText(j, 'payload')).attachments?.[0]?.content,
      j.broker === 'hunter' ? content : required(exportSpace(s).authorization).pdf,
    );
  const c = snapshot(s).cases.find((c) => c.broker === 'hunter');
  assert.ok(c);
  const attachment = required(caseDetail(s, c.id).message?.attachments?.[0]);
  assert.equal(Object.hasOwn(attachment, 'content'), false);
  cleanup(s);
});
test('Persönlicher Einmalcode, echte Providerannahme und signierte Fallbestätigung im isolierten Adaptertest', async () => {
  Object.assign(process.env, {
    PRIVACY_PILOT_EMAIL: 'synthetic@example.invalid',
    PRIVACY_PILOT_NAME: 'Testperson Beispiel',
    PRIVACY_PILOT_BROKERS: 'apollo',
    PRIVACY_PILOT_VALID_UNTIL: '2099-01-01',
    PRIVACY_FROM: 'test@example.invalid',
    PRIVACY_REPLY_TO: 'test@example.invalid',
    PRIVACY_INBOUND_DOMAIN: 'reply.example.invalid',
    RESEND_API_KEY: 'synthetic-test-only',
  });
  const auth = session().space.id,
    token = 'one-time-secret';
  db.prepare('INSERT INTO pilot_grants VALUES(?,?,?)').run(
    digest(token),
    Date.now() + 60000,
    digest(required(process.env.PRIVACY_PILOT_EMAIL)),
  );
  await assert.rejects(() => createProfile(auth, input({ mode: 'live', pilotCode: 'invalid' })), /Pilotcode/);
  await createProfile(auth, input({ mode: 'live', pilotCode: token }));
  const second = session().space.id;
  await assert.rejects(() => createProfile(second, input({ mode: 'live', pilotCode: token })), /Pilotcode/);
  cleanup(second);
  let delivery = '';
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(capturedEmail.parse(requestJson(init)).to, 'privacy@apollo.io');
    delivery = required(new Headers(init?.headers).get('Idempotency-Key'));
    return Response.json({ id: 'synthetic-provider-id' });
  };
  await tick();
  const c = snapshot(auth).cases[0];
  assert.equal(c.status, 'sent');
  assert.throws(
    () => recordReply(auth, c.id, { status: 'confirmed', note: 'ungeprüft' }, 'dashboard'),
    /Betreiberprüfung/,
  );
  const { providerEvent } = await import('../services/inbound.ts');
  const whKey = Buffer.alloc(32, 31);
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + whKey.toString('base64');
  process.env.PRIVACY_INBOUND_DOMAIN = 'reply.example.invalid';
  const mailHook = (type: string, data: unknown, id: string) => {
    const raw = JSON.stringify({ type, data }),
      stamp = String(Math.floor(Date.now() / 1000));
    const signature =
      'v1,' +
      createHmac('sha256', whKey)
        .update(id + '.' + stamp + '.' + raw)
        .digest('base64');
    return providerEvent(raw, { 'svix-id': id, 'svix-timestamp': stamp, 'svix-signature': signature });
  };
  assert.throws(() => providerEvent('{}', {}), /Signatur/);
  assert.partialDeepStrictEqual(mailHook('email.delivered', { email_id: 'synthetic-provider-id' }, 'evt1'), { accepted: true });
  assert.partialDeepStrictEqual(mailHook('email.delivered', { email_id: 'synthetic-provider-id' }, 'evt1'), { duplicate: true });
  assert.equal(snapshot(auth).cases[0].status, 'delivered');
  assert.ok(snapshot(auth).cases[0].due);
  assert.partialDeepStrictEqual(
    mailHook(
      'email.received',
      { email_id: 'synthetic-inbound', to: [delivery + '@reply.example.invalid'] },
      'evt2',
    ),
    { accepted: true }
  );
  assert.equal(snapshot(auth).cases[0].status, 'delivered');
  assert.equal(snapshot(auth).cases[0].replyPending, 1);
  const key = 'x'.repeat(48),
    keys = { apollo: key },
    ts = String(Math.floor(Date.now() / 1000));
  const sign = (body: string) =>
    createHmac('sha256', key)
      .update(ts + '.' + body)
      .digest('hex');
  const raw = JSON.stringify({
    caseId: c.id,
    deliveryId: delivery,
    status: 'confirmed',
    eventId: 'evt-1',
    note: 'Synthetischer Partnerbeleg',
  });
  assert.throws(() => acceptPartner('apollo', raw, ts, 'a'.repeat(64), keys), /authentifiziert/);
  const wrong = raw.replace(delivery, 'old-job');
  assert.throws(() => acceptPartner('apollo', wrong, ts, sign(wrong), keys), /aktuellen Versand/);
  assert.partialDeepStrictEqual(acceptPartner('apollo', raw, ts, sign(raw), keys), { accepted: true });
  assert.partialDeepStrictEqual(acceptPartner('apollo', raw, ts, sign(raw), keys), { duplicate: true });
  assert.equal(snapshot(auth).cases[0].status, 'confirmed');
  const suppression = {
    ...JSON.parse(raw),
    eventId: 'evt-suppression',
    status: 'suppressed',
    note: 'Synthetischer Beleg eines dauerhaften Ausschlusses',
  };
  const sendSuppression = (body: unknown) => {
    const json = JSON.stringify(body);
    return acceptPartner('apollo', json, ts, sign(json), keys);
  };
  assert.throws(() => sendSuppression(suppression), /belegte Datenbestand/);
  const scoped = { ...suppression, suppressionScope: 'Contributor Database' };
  assert.partialDeepStrictEqual(sendSuppression(scoped), { accepted: true });
  assert.partialDeepStrictEqual(sendSuppression(scoped), { duplicate: true });
  assert.equal(snapshot(auth).cases[0].status, 'suppressed');
  assert.equal(snapshot(auth).cases[0].erasureConfirmed, 1);
  assert.equal(required(caseDetail(auth, c.id).suppression).scope, 'Contributor Database');
  assert.equal(required(exportSpace(auth).cases[0].suppression).erasureConfirmed, true);
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(auth);
  scheduleCycles();
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE case_id=?').get(c.id), 'n'), 1);
  assert.equal(snapshot(auth).cases[0].due, null);
  cleanup(auth);
});
test('Eine neue Löschbestätigung lässt eine bereits belegte dauerhafte Sperre bestehen', async () => {
  const space = await newSpace({ brokers: ['az-direct'] });
  const c = snapshot(space).cases[0];
  try {
    recordReply(
      space,
      c.id,
      {
        status: 'suppressed',
        suppressionScope: 'Testverzeichnis',
        note: 'Synthetische Sperre ohne vorhandenen Eintrag',
      },
      'operator',
    );
    assert.equal(required(caseDetail(space, c.id).suppression).erasureConfirmed, false);
    assert.throws(
      () => recordReply(space, c.id, { status: 'received', note: 'Veraltete Rückmeldung' }, 'operator'),
      /keine Antwort/,
    );
    recordReply(
      space,
      c.id,
      { status: 'confirmed', note: 'Separate synthetische Löschbestätigung' },
      'operator',
    );
    assert.equal(snapshot(space).cases[0].status, 'suppressed');
    assert.equal(required(caseDetail(space, c.id).suppression).erasureConfirmed, true);
  } finally {
    cleanup(space);
  }
});
test('Fallpost wartet auf einen authentifizierten Treffer und blockiert reservierbare Nachfragen', async () => {
  mockPilotTransport();
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { providerEvent } = await import('../services/inbound.ts');
  const { brokerReplyTick, inspectBrokerReply, pendingBrokerReplies, replyRules, replyFingerprint, resolveBrokerReply } =
    await import('../services/broker-replies.ts');
  process.env.PRIVACY_INBOUND_DOMAIN = 'case-replies.example.invalid';
  const profile = input({ email: 'structured-reply@example.invalid' });
  const s = session().space.id;
  const token = makePilotInvite({ ...profile, validUntil: '2099-01-01T00:00:00Z' }).token;
  const key = Buffer.alloc(32, 54);
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + key.toString('base64');
  const ackText = 'Synthetische Eingangsbestätigung.';
  const resultText = 'Synthetischer Ausschluss und Löschbestätigung.';
  const recipientText = 'Synthetische Meldung, dass es keine Empfänger gab.';
  const rules = replyRules(JSON.stringify({
    validUntil: '2099-01-01T00:00:00Z',
    rules: [
      { broker: 'apollo', status: 'received', textSha256: replyFingerprint(ackText) },
      { broker: 'apollo', status: 'suppressed', textSha256: replyFingerprint(resultText),
        suppressionScope: 'Fiktives Verzeichnis', erasureConfirmed: true },
      { broker: 'apollo', status: 'recipients', textSha256: replyFingerprint(recipientText),
        recipientReport: { kind: 'none' } },
    ],
  }));
  const original = '<structured-test@relay.example.invalid>';
  let outbound = 0, address = '', reads = 0;
  let replyBody: unknown, onRead: (() => void) | null = null;
  globalThis.fetch = async (target, init) => {
    if (target === 'https://api.resend.com/emails') {
      outbound++;
      address = capturedEmail.parse(requestJson(init)).reply_to;
      return Response.json({ id: 'structured-outbound' });
    }
    assert.ok(String(target).startsWith('https://api.resend.com/emails/receiving/'));
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-inbound-key');
    assert.equal(init?.redirect, 'error');
    reads++;
    onRead?.();
    return Response.json(replyBody);
  };
  function hook(token: string, type: string, data: unknown, at = now()) {
    const raw = JSON.stringify({ type, created_at: at, data });
    const stamp = String(Math.floor(Date.now() / 1000));
    const sign = createHmac('sha256', key).update(token + '.' + stamp + '.' + raw).digest('base64');
    return providerEvent(raw, { 'svix-id': token, 'svix-timestamp': stamp, 'svix-signature': 'v1,' + sign });
  }
  const receive = (id: string, event = id, to = address) =>
    hook(event, 'email.received', { email_id: id, to: [to], subject: 'Ungeprüfte Löschbestätigung' });
  const result = () => snapshot(s).cases[0];
  const mail = (id: string, text: string | null) => ({
    object: 'email', id, to: [address], from: 'privacy@apollo.io', text, html: null,
    authentication: { dkim: 'pass', dmarc: 'pass' },
    headers: { 'In-Reply-To': original }, attachments: [],
  });
  const processReply = () => brokerReplyTick('synthetic-inbound-key', rules);
  try {
    await createProfile(s, { ...profile, mode: 'live', pilotCode: token });
    assert.equal(await tick(), true);
    const deliveredAt = new Date(Date.now() - 45 * 86400000).toISOString();
    hook('structured-delivered', 'email.delivered', { email_id: 'structured-outbound', message_id: original }, deliveredAt);
    const due = required(result().due);
    scheduleDueFollowups(due);
    assert.equal(sqlNumber(db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE case_id=? AND kind='followup'").get(result().id), 'n'), 1);
    assert.partialDeepStrictEqual(receive('wrong-alias', 'wrong-alias', address.replace('@', '@different.')), { ignored: true });
    assert.partialDeepStrictEqual(receive('no-auth'), { accepted: true });
    assert.partialDeepStrictEqual(receive('no-auth', 'new-hook-id'), { duplicate: true });
    assert.equal(snapshot(s).events.filter(({ kind }) => kind === 'reply').length, 1);
    assert.equal(await tick(), false);
    assert.equal(outbound, 1);
    replyBody = { ...mail('no-auth', resultText), authentication: { dkim: 'fail', dmarc: 'pass' } };
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'delivered');
    assert.equal(result().replyPending, 1);
    const unverified = pendingBrokerReplies()[0];
    assert.equal(unverified.stage, 'manual');
    assert.equal(unverified.providerReceipt, 'no-auth');
    assert.ok(!sqlText(db.prepare('SELECT receipt FROM broker_replies WHERE id=?').get(unverified.id), 'receipt').includes('no-auth'));
    assert.ok(!JSON.stringify(exportSpace(s)).includes('no-auth'));
    assert.equal(resolveBrokerReply({ id: unverified.id, status: 'discard' }).resolved, true);
    assert.equal(result().replyPending, 0);

    receive('wrong-thread');
    replyBody = { ...mail('wrong-thread', resultText), headers: { 'In-Reply-To': '<unrelated@relay.example.invalid>' } };
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'delivered');
    resolveBrokerReply({ id: pendingBrokerReplies()[0].id, status: 'discard' });

    receive('extra-html');
    replyBody = { ...mail('extra-html', resultText), html: '<p>Ungeprüfter Zusatz</p>' };
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'delivered');
    resolveBrokerReply({ id: pendingBrokerReplies()[0].id, status: 'discard' });

    receive('handled-concurrently');
    replyBody = mail('handled-concurrently', resultText);
    onRead = () => resolveBrokerReply({ id: pendingBrokerReplies()[0].id, status: 'discard' });
    assert.equal(await processReply(), true);
    onRead = null;
    assert.equal(result().status, 'delivered');

    receive('auth-ack');
    replyBody = mail('auth-ack', ackText);
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'received');
    assert.equal(result().due, due);
    assert.equal(result().replyPending, 0);

    receive('reviewed-html');
    replyBody = { ...mail('reviewed-html', null), html: '<p>Antwort an ' + address + '</p>',
      subject: 'Bestätigung für ' + result().id };
    const pending = pendingBrokerReplies()[0];
    const captured = await inspectBrokerReply(pending.id, 'synthetic-inbound-key');
    assert.equal(captured.broker, 'apollo');
    assert.ok(captured.referenced);
    assert.equal(captured.referenced.referenceMode, 'case-v1');
    assert.equal(captured.referenced.textSha256, null);
    for (const secret of [address, result().id, 'Antwort an', 'Bestätigung für'])
      assert.equal(JSON.stringify(captured).includes(secret), false);
    assert.deepEqual(pendingBrokerReplies()[0], pending);
    const htmlRules = replyRules(JSON.stringify({ validUntil: '2099-01-01', rules: [
      { broker: captured.broker, status: 'received', ...captured.referenced },
    ] }));
    assert.equal(await brokerReplyTick('synthetic-inbound-key', htmlRules), true);
    assert.equal(result().replyPending, 0);
    assert.equal(result().status, 'received');
    await assert.rejects(inspectBrokerReply(pending.id, 'synthetic-inbound-key'), { status: 404 });

    receive('closed-during-inspection');
    replyBody = mail('closed-during-inspection', ackText);
    const closed = pendingBrokerReplies()[0].id;
    onRead = () => resolveBrokerReply({ id: closed, status: 'discard' });
    await assert.rejects(inspectBrokerReply(closed, 'synthetic-inbound-key'), { status: 409 });
    onRead = null;

    receive('unsettled-job');
    replyBody = mail('unsettled-job', resultText);
    const job = sqlText(db.prepare("SELECT id FROM jobs WHERE case_id=? AND kind='initial'").get(result().id), 'id');
    db.prepare("UPDATE jobs SET stage='failed' WHERE id=?").run(job);
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'received');
    assert.equal(pendingBrokerReplies()[0].stage, 'manual');
    assert.equal(caseDetail(s, result().id).suppression, null);
    resolveBrokerReply({ id: pendingBrokerReplies()[0].id, status: 'discard' });
    db.prepare("UPDATE jobs SET stage='done' WHERE id=?").run(job);

    receive('auth-suppressed');
    replyBody = mail('auth-suppressed', resultText);
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'suppressed');
    assert.equal(result().due, null);
    assert.equal(result().replyPending, 0);
    assert.equal(required(caseDetail(s, result().id).suppression).scope, 'Fiktives Verzeichnis');
    assert.equal(result().erasureConfirmed, 1);
    receive('auth-recipient-notice');
    replyBody = mail('auth-recipient-notice', recipientText);
    assert.equal(await processReply(), true);
    assert.equal(result().status, 'suppressed');
    const recipient = caseDetail(s, result().id).recipientHistory[0];
    assert.equal(recipient.requestStatus, 'voluntary');
    assert.equal(recipient.reports[0].kind, 'none');
    assert.equal(await processReply(), false);
    assert.equal(await tick(), false);
    assert.equal(outbound, 1);
    assert.equal(reads, 11);
  } finally {
    delete process.env.PRIVACY_INBOUND_DOMAIN;
    cleanup(s);
    globalThis.fetch = fetchOrig;
  }
});
test('Zustellbeleg löst eine einzige Nachfassmail im ursprünglichen Thread aus', async () => {
  mockPilotTransport();
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { providerEvent } = await import('../services/inbound.ts');
  const profile = input({ email: 'mail-followup@example.invalid' });
  const s = session().space.id;
  const token = makePilotInvite({ ...profile, validUntil: '2099-01-01T00:00:00Z' }).token;
  const deliveredAt = new Date(Date.now() - 45 * 86400000).toISOString();
  const due = nextMonth(deliveredAt);
  const key = Buffer.alloc(32, 24);
  const out: z.infer<typeof capturedEmail>[] = [];
  process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + key.toString('base64');
  globalThis.fetch = async (target, init) => {
    assert.equal(target, 'https://api.resend.com/emails');
    out.push(capturedEmail.parse(requestJson(init)));
    return Response.json({ id: 'timed-delivery-' + out.length });
  };
  function mailHook(eventId: string, type: string, data: unknown, at = deliveredAt) {
    const raw = JSON.stringify({ type, created_at: at, data });
    const stamp = String(Math.floor(Date.now() / 1000));
    const sign = createHmac('sha256', key)
      .update(eventId + '.' + stamp + '.' + raw)
      .digest('base64');
    return providerEvent(raw, {
      'svix-id': eventId,
      'svix-timestamp': stamp,
      'svix-signature': 'v1,' + sign,
    });
  }
  try {
    await createProfile(s, { ...profile, mode: 'live', pilotCode: token });
    const cid = snapshot(s).cases[0].id;
    await tick();
    assert.equal(snapshot(s).cases[0].due, null);
    const evidence = {
      email_id: 'timed-delivery-1',
      message_id: '<initial-msg@relay.example.invalid>',
      to: ['privacy@apollo.io'],
    };
    assert.partialDeepStrictEqual(
      mailHook('timed-wrong', 'email.delivered', { ...evidence, to: ['stranger@example.invalid'] }),
      { ignored: true }
    );
    assert.equal(snapshot(s).cases[0].status, 'sent');
    assert.partialDeepStrictEqual(
      mailHook('timed-invalid-id', 'email.sent', {
        ...evidence,
        message_id: '<initial@relay.example.invalid>\r\nBcc: other@example.invalid',
      }),
      { accepted: true }
    );
    assert.equal(required(db.prepare('SELECT message_id FROM broker_mail_evidence').get()).message_id, null);
    assert.partialDeepStrictEqual(mailHook('timed-origin', 'email.sent', evidence), { accepted: true });
    assert.partialDeepStrictEqual(mailHook('timed-one', 'email.delivered', evidence), { accepted: true });
    assert.partialDeepStrictEqual(mailHook('timed-repeat', 'email.delivered', evidence, now()), { accepted: true });
    assert.equal(snapshot(s).cases[0].status, 'delivered');
    assert.equal(snapshot(s).cases[0].due, due);
    assert.equal(snapshot(s).events.filter(({ kind }) => kind === 'delivered').length, 1);
    const count = () => sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE case_id=?').get(cid), 'n');
    scheduleDueFollowups(new Date(Date.parse(due) - 1).toISOString());
    pause(s, true);
    scheduleDueFollowups(due);
    assert.equal(count(), 1);
    pause(s, false);
    scheduleDueFollowups(due);
    scheduleDueFollowups(due);
    assert.equal(count(), 2);
    assert.equal(await tick(), true);
    assert.equal(out.length, 2);
    assert.deepEqual(out[1].attachments, out[0].attachments);
    assert.equal(out[1].subject, 'Re: ' + out[0].subject);
    assert.deepEqual(out[1].headers, {
      'In-Reply-To': evidence.message_id,
      References: evidence.message_id,
    });
    const nextDue = required(snapshot(s).cases[0].due);
    assert.ok(nextDue > now());
    scheduleDueFollowups(now());
    assert.equal(count(), 2);
    scheduleDueFollowups(nextDue);
    assert.equal(snapshot(s).cases[0].status, 'review');
    assert.equal(count(), 2);
  } finally {
    cleanup(s);
    globalThis.fetch = fetchOrig;
  }
});
test('Einmalig ergänzte berufliche Adresse startet bestehende Prüffälle ohne Duplikate', async () => {
  const { supplement } = await import('../services/flow.ts');
  const s = await newSpace({ workEmail: false }),
    id = snapshot(s).cases[0].id;
  assert.equal(snapshot(s).cases[0].status, 'review');
  supplement(s, { workEmail: true });
  assert.equal(snapshot(s).cases[0].status, 'queued');
  assert.equal(snapshot(s).cases[0].id, id);
  supplement(s, { address: 'Beispielstraße 1, 12345 Musterstadt' });
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE case_id=?').get(id), 'n'), 1);
  cleanup(s);
});
test('Gemeldete Verlängerung verschiebt Nachfragen, bestätigte Sperre zählt separat', async () => {
  const s = await newSpace({ brokers: ['az-direct'] }),
    c = snapshot(s).cases[0];
  recordReply(
    s,
    c.id,
    { status: 'extended', dueDate: '2099-01-19', note: 'Späterer Prüftermin' },
    'dashboard',
  );
  assert.equal(snapshot(s).cases[0].due, '2099-01-19T12:00:00.000Z');
  recordReply(s, c.id, { status: 'restricted', note: 'Ausschließlich Werbesperre bestätigt' }, 'dashboard');
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(s);
  scheduleCycles();
  assert.equal(snapshot(s).cases[0].status, 'restricted');
  assert.equal(snapshot(s).cases[0].due, null);
  cleanup(s);
});

test('Personengebundener Pilot nimmt mehrere Arbeitsbereiche an und fixiert Empfänger und Frist', async () => {
  mockPilotTransport();
  const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
  const broker = brokers.find(({ id }) => id === 'apollo');
  const validUntil = '2099-01-01T00:00:00Z';
  const firstProfile = input({ name: 'Pilot Beispiel A', email: 'pilot-a@example.invalid' });
  const nextProfile = input({
    name: 'Pilot Beispiel B',
    email: 'pilot-b@example.invalid',
    country: 'FR',
    brokers: ['vatengi'],
  });
  const first = session().space.id,
    second = session().space.id,
    extra = session().space.id;
  const firstInvite = makePilotInvite({ ...firstProfile, validUntil });
  const nextInvite = makePilotInvite({ ...nextProfile, validUntil });
  assert.deepEqual(previewPilotInvite(nextInvite.token), {
    country: 'FR',
    brokers: ['vatengi'],
    validUntil: Date.parse(validUntil),
  });
  const firstInput = { ...firstProfile, mode: 'live', pilotCode: firstInvite.token };
  await assert.rejects(() => createProfile(extra, { ...firstInput, country: 'FR' }), /persönlichen Freigabe/);
  await assert.rejects(
    () => createProfile(extra, { ...firstInput, brokers: ['achivix'] }),
    /persönlichen Freigabe/,
  );
  await createProfile(first, firstInput);
  await createProfile(second, { ...nextProfile, mode: 'live', pilotCode: nextInvite.token });
  await assert.rejects(() => createProfile(extra, firstInput), /Pilotcode/);
  assert.throws(() => makePilotInvite({ ...firstProfile, validUntil }), /bereits/);
  assert.equal(snapshot(first).pilotValidUntil, Date.parse(validUntil));
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM pilot_invites').get(), 'n'), 0);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM pilot_scopes').all()).includes('@example.invalid'));
  let providerCalls = 0;
  globalThis.fetch = async (_url, init) => {
    providerCalls++;
    const body = capturedEmail.parse(requestJson(init));
    assert.equal(body.to, 'privacy@vatengi.com');
    assert.match(body.text, /pilot-b@example\.invalid/);
    assert.doesNotMatch(body.text, /pilot-a@example\.invalid|Pilot Beispiel B/);
    return Response.json({ id: 'synthetic-scope-receipt' });
  };
  assert.ok(broker);
  const oldEmail = broker.email;
  try {
    broker.email = 'different@example.invalid';
    await tick();
    assert.equal(snapshot(first).cases[0].status, 'review');
    assert.equal(providerCalls, 0);
  } finally {
    broker.email = oldEmail;
  }
  await tick();
  assert.equal(providerCalls, 1);
  assert.equal(snapshot(second).cases[0].status, 'sent');
  const beyond = '2099-01-02T00:00:00.000Z';
  scheduleCycles(beyond);
  assert.equal(snapshot(second).nextRun, null);
  assert.equal(await tick(), false);
  for (const s of [first, second, extra]) cleanup(s);
});

test('Vollmacht gehört zum hinterlegten Dokument und zum freigegebenen Broker', async () => {
  const { makePilotInvite } = await import('../services/pilot.ts');
  const content = Buffer.from('%PDF-1.4\nsynthetic approved document').toString('base64');
  const changed = Buffer.from('%PDF-1.4\nsynthetic changed document').toString('base64');
  const profile = input({ email: 'proof@example.invalid', brokers: ['hunter'] });
  const validUntil = '2099-01-01T00:00:00Z';
  assert.throws(() => makePilotInvite({ ...profile, validUntil }), /Prüfabdruck/);
  const grant = makePilotInvite({
    ...profile,
    validUntil,
    documentHashes: { hunter: digest(Buffer.from(content, 'base64')) },
  });
  const s = session().space.id;
  const enrollment = { ...profile, mode: 'live', pilotCode: grant.token };
  await assert.rejects(
    () => createProfile(s, { ...enrollment, proof: { broker: 'hunter', content: changed } }),
    /persönlichen Freigabe/,
  );
  await createProfile(s, { ...enrollment, proof: { broker: 'hunter', content } });
  let seen = false;
  globalThis.fetch = async (_url, init) => {
    seen = true;
    const body = capturedEmail.parse(requestJson(init));
    assert.equal(body.to, 'privacy@hunter.io');
    assert.equal(body.attachments?.[0]?.content, content);
    return Response.json({ id: 'synthetic-proof-receipt' });
  };
  await tick();
  assert.equal(seen, true);
  cleanup(s);
});

test('Geprüfte Broker-Vollmacht wird vom Dienst hinterlegt und beim Start automatisch beigefügt', async () => {
  mockPilotTransport();
  const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
  const profile = input({ email: 'prepared-proof@example.invalid', brokers: ['hunter'] });
  const proof = Buffer.from('%PDF-1.6\nsynthetic-reviewed-example').toString('base64');
  const validUntil = '2099-01-01T00:00:00Z';
  const code = makePilotInvite({ ...profile, validUntil, reviewedMandates: { hunter: proof } }).token;
  const preview = previewPilotInvite(code);
  assert.deepEqual(preview.reviewedMandateBrokers, ['hunter']);
  assert.ok(!JSON.stringify(preview).includes(proof));
  const space = session().space.id;
  try {
    await createProfile(space, { ...profile, mode: 'live', pilotCode: code });
    const c = snapshot(space).cases[0];
    assert.equal(c.status, 'queued');
    const job = db.prepare('SELECT payload FROM jobs WHERE case_id=?').get(c.id);
    assert.equal(unseal<MailDraft>(sqlText(job, 'payload')).attachments?.[0]?.content, proof);
    const scope = db.prepare('SELECT scope FROM pilot_scopes WHERE space=?').get(space);
    assert.equal(unseal<Record<string, unknown>>(sqlText(scope, 'scope')).reviewedMandates, undefined);
  } finally {
    cleanup(space);
  }
});

test('Angaben im Startprofil gelten nur für Anbieter, die sie für die Zuordnung benötigen', async () => {
  mockPilotTransport();
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { claimOfficeTask, finishOfficeTask } = await import('../services/office.ts');
  const profile = input({
    email: 'id-setup@example.invalid',
    country: 'AT',
    brokers: ['post-at', 'firmensicht-at', 'meapp'],
    address: 'Beispielstraße 1, 1010 Wien',
    birthDate: '1985-09-10',
    phone: '+43 000 123456',
    profileUrl: 'https://firmensicht.at/person/testprofil#kontakt',
  });
  const space = session().space.id;
  const code = makePilotInvite({ ...profile, assisted: true, validUntil: '2099-01-01T00:00:00Z' }).token;
  const enrollment = { ...profile, mode: 'live', pilotCode: code };
  try {
    await assert.rejects(
      () => createProfile(space, { ...enrollment, birthDate: '1985-02-31' }),
      /Geburtsdatum/,
    );
    await assert.rejects(
      () =>
        createProfile(space, { ...enrollment, profileUrl: 'https://firmensicht.at.example.invalid/test' }),
      /Link/,
    );
    assert.equal(snapshot(space).demo, true);
    await createProfile(space, enrollment);
    const id = (broker: string) => required(snapshot(space).cases.find((c) => c.broker === broker)).id;
    const post = claimOfficeTask(id('post-at'));
    assert.deepEqual(post.identifiers, {
      name: profile.name,
      address: profile.address,
      birthDate: profile.birthDate,
    });
    assert.deepEqual(claimOfficeTask(id('firmensicht-at')).identifiers, {
      name: profile.name,
      profileUrl: 'https://firmensicht.at/person/testprofil',
    });
    assert.deepEqual(claimOfficeTask(id('meapp')).identifiers, { phone: '+43000123456' });
    finishOfficeTask({
      ...post,
      result: 'queue-email',
      evidence: 'Synthetische Prüfung des Vertretungswegs',
    });
    globalThis.fetch = async (target, init) => {
      assert.equal(target, 'https://api.resend.com/emails');
      const body = capturedEmail.parse(requestJson(init));
      assert.equal(body.to, 'team-datenschutz@post.at');
      assert.match(body.text, /Date of birth: 1985-09-10/);
      assert.doesNotMatch(body.text, /firmensicht\.at|43000123456|id-setup@example.invalid/);
      return Response.json({ id: 'synthetic-prefilled-post-receipt' });
    };
    assert.equal(await tick(), true);
    assert.equal(required(snapshot(space).cases.find((c) => c.broker === 'post-at')).status, 'sent');
    const local = await newSpace({
      phone: profile.phone,
      birthDate: profile.birthDate,
      address: profile.address,
    });
    assert.equal(required(snapshot(local).profile).birthDate, undefined);
    assert.equal(required(snapshot(local).profile).phone, undefined);
    assert.equal(required(snapshot(local).profile).address, '');
    cleanup(local);
  } finally {
    cleanup(space);
    delete process.env.PRIVACY_OFFICE_ENABLED;
  }
});

test('Ein Verlängerungscode erhält Fallakten und gilt nur für den bereits autorisierten Arbeitsbereich', async () => {
  mockPilotTransport();
  const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
  const { renewPilot } = await import('../services/flow.ts');
  const profile = input({ email: 'renew@example.invalid' });
  const validUntil = '2099-01-01T00:00:00Z';
  const space = session().space.id;
  const code = makePilotInvite({ ...profile, validUntil }).token;
  await createProfile(space, { ...profile, mode: 'live', pilotCode: code });
  const original = snapshot(space).cases[0].id;
  const renewedUntil = '2100-01-10T00:00:00Z';
  assert.throws(
    () => makePilotInvite({ ...profile, renew: true, brokers: ['achivix'], validUntil: renewedUntil }),
    /dieselben Empfänger/,
  );
  const renewCode = makePilotInvite({ ...profile, renew: true, validUntil: renewedUntil }).token;
  assert.throws(() => previewPilotInvite(renewCode), /Pilotcode/);
  assert.deepEqual(previewPilotInvite(renewCode, space).brokers, ['apollo']);
  const other = session().space.id;
  await assert.rejects(
    () => createProfile(other, { ...profile, mode: 'live', pilotCode: renewCode }),
    /persönlichen Freigabe/,
  );
  assert.throws(() => renewPilot(space, { pilotCode: renewCode, consent: false }), /bestätige/);
  db.prepare('UPDATE spaces SET next_run=NULL,paused=1 WHERE id=?').run(space);
  renewPilot(space, { pilotCode: renewCode, consent: true });
  assert.equal(snapshot(space).pilotValidUntil, Date.parse(renewedUntil));
  assert.equal(snapshot(space).cases[0].id, original);
  assert.equal(snapshot(space).paused, true);
  assert.ok(snapshot(space).nextRun);
  assert.throws(() => renewPilot(space, { pilotCode: renewCode, consent: true }), /Verlängerungscode/);
  cleanup(space);
  cleanup(other);
});

test('Mit fortlaufender Vollmacht verlängert der Dienst eine Versandfreigabe ohne weitere Bestätigung', async () => {
  mockPilotTransport();
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { renewPilotByService } = await import('../services/flow.ts');
  const profile = input({ email: 'service-renewal@example.invalid' });
  const space = session().space.id;
  const validUntil = '2098-01-01T00:00:00Z';
  const later = { ...profile, validUntil: '2099-01-01T00:00:00Z', renew: true };
  try {
    const start = makePilotInvite({ ...profile, validUntil });
    await createProfile(space, { ...profile, mode: 'live', pilotCode: start.token });
    pause(space, true);
    const signed = required(exportSpace(space).authorization);
    const authorization = db.prepare('UPDATE authorizations SET document=?,revision=? WHERE space=?');
    const renewal = makePilotInvite(later);
    authorization.run(seal({ ...signed, version: 1 }), 1, space);
    assert.throws(() => renewPilotByService(renewal.token), /fortlaufende Vollmacht/);
    assert.equal(snapshot(space).pilotValidUntil, Date.parse(validUntil));
    authorization.run(seal(signed), 2, space);
    const applyNewScope = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../services/pilot-code.ts', import.meta.url)), '--apply-renewal'],
      { input: JSON.stringify(later), encoding: 'utf8' },
    );
    assert.equal(applyNewScope.status, 0, applyNewScope.stderr);
    assert.equal(JSON.parse(applyNewScope.stdout).renewed, true);
    assert.equal(snapshot(space).pilotValidUntil, Date.parse(later.validUntil));
    assert.equal(snapshot(space).pilotCanRenew, false);
    assert.equal(snapshot(space).paused, true);
    assert.equal(required(exportSpace(space).authorization).sha256, signed.sha256);
  } finally {
    cleanup(space);
  }
});

test('Der Dienst behält betreute Fälle bei besonderen Identitätsanforderungen und fragt fristgerecht nach', async () => {
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { claimOfficeTask, finishOfficeTask } = await import('../services/office.ts');
  delete process.env.RESEND_API_KEY;
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  const person = input({
    email: 'office@example.invalid',
    brokers: ['az-direct'],
    workEmail: false,
    address: 'Beispielstraße 1, 12345 Musterstadt',
  });
  const validUntil = '2099-01-01T00:00:00Z';
  assert.throws(() => makePilotInvite({ ...person, validUntil }), /freigegebenen E-Mail-Weg/);
  const grant = makePilotInvite({ ...person, validUntil, assisted: true });
  const office = session().space.id,
    stranger = session().space.id;
  await createProfile(office, { ...person, mode: 'live', pilotCode: grant.token });
  const cid = snapshot(office).cases[0].id;
  assert.equal(snapshot(office).cases[0].status, 'review');
  assert.equal(await tick(), false);
  const task = claimOfficeTask(cid);
  assert.deepEqual(task.identifiers, { name: person.name, address: person.address });
  assert.equal(task.channel, 'email');
  assert.throws(() => claimOfficeTask(cid), /bereits übernommen/);
  finishOfficeTask({
    ...task,
    result: 'needs-person',
    evidence: 'Synthetische persönliche Bestätigung erbeten',
  });
  assert.equal(sqlText(db.prepare('SELECT stage FROM office_tasks WHERE case_id=?').get(cid), 'stage'), 'unclear');
  assert.equal(Object.hasOwn(snapshot(office).cases[0], 'officeWaiting'), false);
  assert.equal(snapshot(office).cases[0].status, 'review');
  const claimed = claimOfficeTask(cid);
  finishOfficeTask({ ...claimed, result: 'submitted', evidence: 'Synthetischer Einreichungsbeleg' });
  assert.equal(snapshot(office).cases[0].status, 'sent');
  assert.throws(
    () => finishOfficeTask({ ...claimed, result: 'submitted', evidence: 'Doppelter Beleg' }),
    /passender Bearbeitungsauftrag/,
  );
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(office);
  scheduleCycles();
  const followup = claimOfficeTask(cid);
  assert.equal(followup.kind, 'followup');
  finishOfficeTask({ ...followup, result: 'submitted', evidence: 'Synthetische Nachfrage belegt' });
  recordReply(office, cid, { status: 'confirmed', note: 'Synthetische Brokerbestätigung' }, 'operator');
  db.prepare("UPDATE spaces SET next_run='2020-01-01' WHERE id=?").run(office);
  scheduleCycles();
  assert.equal(claimOfficeTask(cid).kind, 'initial');
  withdraw(office);
  assert.throws(() => claimOfficeTask(cid), /aktiver Auftrag/);
  cleanup(office);
  cleanup(stranger);
  delete process.env.PRIVACY_OFFICE_ENABLED;
});

test('Nach geprüfter Vertretung kann der Dienst selbst eine betreute E-Mail versenden', async () => {
  mockPilotTransport();
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { claimOfficeTask, finishOfficeTask } = await import('../services/office.ts');
  const person = input({
    email: 'central@example.invalid',
    brokers: ['az-direct'],
    workEmail: false,
    address: 'Beispielstraße 2, 12345 Musterstadt',
  });
  const validUntil = '2099-01-01T00:00:00Z';
  const grant = makePilotInvite({ ...person, validUntil, assisted: true });
  const office = session().space.id;
  await createProfile(office, { ...person, mode: 'live', pilotCode: grant.token });
  const cid = snapshot(office).cases[0].id;
  const task = claimOfficeTask(cid);
  assert.throws(() => finishOfficeTask({ ...task, result: 'queue-email' }), /Begründung/);
  finishOfficeTask({
    ...task,
    result: 'queue-email',
    evidence: 'Synthetische Bestätigung des Vertretungswegs',
  });
  assert.equal(snapshot(office).cases[0].status, 'queued');
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const payload = capturedEmail.parse(requestJson(init));
    assert.equal(payload.to, 'datenschutz@az-direct.com');
    assert.match(payload.text, /Beispielstraße 2/);
    assert.doesNotMatch(payload.text, /central@example.invalid/);
    calls++;
    return Response.json({ id: 'simulated-office-delivery' });
  };
  await Promise.all([tick(), tick()]);
  assert.equal(calls, 1);
  assert.equal(snapshot(office).cases[0].status, 'sent');
  assert.equal(sqlText(db.prepare('SELECT stage FROM office_tasks WHERE id=?').get(task.taskId), 'stage'), 'submitted');
  recordReply(office, cid, { status: 'received', note: 'Synthetischer Eingang' }, 'operator');
  db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(cid);
  scheduleDueFollowups();
  scheduleDueFollowups();
  assert.equal(
    sqlText(db.prepare("SELECT stage FROM office_tasks WHERE case_id=? AND kind='followup'").get(cid), 'stage'),
    'queued_delivery',
  );
  globalThis.fetch = async (target, init) => {
    assert.equal(target, 'https://api.resend.com/emails');
    const payload = capturedEmail.parse(requestJson(init));
    assert.equal(payload.to, 'datenschutz@az-direct.com');
    assert.match(payload.text, /Original transmission:/);
    assert.doesNotMatch(payload.text, /Beispielstraße|central@example.invalid/);
    assert.equal(payload.attachments?.[0]?.content, required(exportSpace(office).authorization).pdf);
    calls++;
    return Response.json({ id: 'simulated-office-followup' });
  };
  await Promise.all([tick(), tick()]);
  assert.equal(calls, 2);
  cleanup(office);
  delete process.env.PRIVACY_OFFICE_ENABLED;
});

test('Betreute Mail wird nach einer Adressänderung mit der neuen Anschrift erneut geprüft', async (t) => {
  mockPilotTransport();
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  const { activeAccount, registerAccount } = await import('../services/accounts.ts');
  const { scheduleChangedMail } = await import('../services/flow.ts');
  const { claimOfficeTask, finishOfficeTask } = await import('../services/office.ts');
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { addProfileData, removeProfileData } = await import('../services/profile-data.ts');
  const previousAddress = 'Beispielstraße 10, 12345 Musterstadt';
  const currentAddress = 'Beispielstraße 20, 12345 Musterstadt';
  const person = input({
    email: 'office-address-change@example.invalid',
    brokers: ['az-direct'],
    workEmail: false,
    address: previousAddress,
    mode: 'live',
  });
  const deliveries: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    assert.equal(url, 'https://api.resend.com/emails');
    const payload = capturedEmail.parse(requestJson(init));
    assert.equal(payload.to, 'datenschutz@az-direct.com');
    deliveries.push(payload.text);
    return Response.json({ id: 'synthetic-new-address-delivery' });
  });
  const signup = await registerAccount({ email: person.email, password: 'Fiktives-Testpasswort-20' }, {});
  assert.ok('token' in signup);
  const { token } = signup;
  const { id, space } = required(activeAccount(token));
  t.after(() => {
    db.prepare('DELETE FROM accounts WHERE id=?').run(id);
    cleanup(space);
    delete process.env.PRIVACY_OFFICE_ENABLED;
  });
  db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(id, Date.now());
  const account = activeAccount(token);
  const grant = makePilotInvite({ ...person, assisted: true, validUntil: '2099-01-01T00:00:00Z' });
  await createProfile(space, { ...person, pilotCode: grant.token }, false, account);
  const caseId = snapshot(space).cases[0].id;
  const originalTask = claimOfficeTask(caseId);
  assert.equal(originalTask.identifiers.address, previousAddress);
  const evidence = 'Synthetische Prüfung des Vertretungswegs.';
  finishOfficeTask({ ...originalTask, result: 'queue-email', evidence });
  const oldDraft = sqlText(db.prepare('SELECT job FROM office_outbox WHERE task=?').get(originalTask.taskId), 'job');
  removeProfileData(account, 'legacy-address');
  addProfileData(account, 'address', currentAddress);
  assert.equal(await tick(), true);
  assert.equal(deliveries.length, 0);
  assert.equal(sqlText(db.prepare('SELECT stage FROM jobs WHERE id=?').get(oldDraft), 'stage'), 'data_changed');

  const currentTask = claimOfficeTask(caseId);
  assert.equal(currentTask.identifiers.address, currentAddress);
  scheduleChangedMail();
  scheduleChangedMail();
  assert.equal(db.prepare('SELECT id FROM jobs WHERE id=?').get(oldDraft), undefined);
  assert.equal(db.prepare('SELECT job FROM office_outbox WHERE job=?').get(oldDraft), undefined);
  finishOfficeTask({ ...currentTask, result: 'queue-email', evidence });
  await Promise.all([tick(), tick()]);
  assert.equal(deliveries.length, 1);
  assert.ok(deliveries[0].includes(currentAddress));
  assert.ok(!deliveries[0].includes(previousAddress));
  assert.equal(snapshot(space).cases[0].status, 'sent');
});

test('Nationale EU-Neuzugänge bleiben regional und gehen ohne Versandfreigabe in die Dienstprüfung', async () => {
  const { makePilotInvite, previewPilotInvite } = await import('../services/pilot.ts');
  const { claimOfficeTask } = await import('../services/office.ts');
  const person = input({
    email: 'eu-coverage@example.invalid',
    country: 'PT',
    brokers: ['informa-pt', 'racius-pt'],
    workEmail: false,
  });
  const validUntil = '2099-01-01T00:00:00Z';
  const space = session().space.id;
  const priorOffice = process.env.PRIVACY_OFFICE_ENABLED;
  const priorTransport = process.env.RESEND_API_KEY;
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  delete process.env.RESEND_API_KEY;
  try {
    assert.throws(
      () => makePilotInvite({ ...person, country: 'ES', validUntil, assisted: true }),
      /Wohnsitz/,
    );
    assert.throws(() => makePilotInvite({ ...person, validUntil }), /freigegebenen E-Mail-Weg/);
    const grant = makePilotInvite({ ...person, validUntil, assisted: true });
    assert.deepEqual(previewPilotInvite(grant.token).brokers, person.brokers);
    await createProfile(space, { ...person, mode: 'live', pilotCode: grant.token });
    const cases = snapshot(space).cases;
    assert.equal(cases.length, 2);
    assert.ok(cases.every((entry) => entry.status === 'review' && !Object.hasOwn(entry, 'officeWaiting')));
    const task = claimOfficeTask(required(cases.find((entry) => entry.broker === 'racius-pt')).id);
    assert.equal(task.contact, 'info+dpo@racius.com');
    assert.deepEqual(task.identifiers, {});
    assert.equal(
      sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM jobs j JOIN cases c ON c.id=j.case_id WHERE c.space=?').get(space), 'n'),
      0,
    );
  } finally {
    cleanup(space);
    if (priorOffice === undefined) delete process.env.PRIVACY_OFFICE_ENABLED;
    else process.env.PRIVACY_OFFICE_ENABLED = priorOffice;
    if (priorTransport === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = priorTransport;
  }
});

test('Adsquare erhält im betreuten Formular genau eine Gerätekennung und die Nachfrage folgt dem bestehenden Vorgang', async (t) => {
  const { activeAccount, registerAccount } = await import('../services/accounts.ts');
  const { claimOfficeTask, finishOfficeTask } = await import('../services/office.ts');
  const { makePilotInvite } = await import('../services/pilot.ts');
  const { addProfileData } = await import('../services/profile-data.ts');
  const priorOffice = process.env.PRIVACY_OFFICE_ENABLED;
  process.env.PRIVACY_OFFICE_ENABLED = '1';
  t.after(() => {
    if (priorOffice === undefined) delete process.env.PRIVACY_OFFICE_ENABLED;
    else process.env.PRIVACY_OFFICE_ENABLED = priorOffice;
  });
  t.mock.method(globalThis, 'fetch', async () => assert.fail('Ein betreutes Formular darf keinen E-Mail-Versand starten.'));

  const person = input({ email: 'adsquare-office@example.invalid', brokers: ['adsquare-eu'], mode: 'live', workEmail: false });
  const signup = await registerAccount({ email: person.email, password: 'Fiktives-Testpasswort-37' }, {});
  assert.ok('token' in signup);
  const { id, space } = required(activeAccount(signup.token));
  t.after(() => {
    db.prepare('DELETE FROM accounts WHERE id=?').run(id);
    cleanup(space);
  });
  db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(id, Date.now());
  const account = required(activeAccount(signup.token));
  const ios = { platform: 'ios', value: '01e3819d-7241-4054-b029-8ff3f13979a0' };
  const android = { platform: 'android', value: '2b71489e-f5a9-4ad0-9c2c-d70391e31e12' };
  const later = { platform: 'android', value: '67517fd5-6857-49d5-8440-fc3a9c42562d' };
  const address = 'Beispielstraße 5, 12345 Musterstadt';
  addProfileData(account, 'address', address);
  addProfileData(account, 'advertisingId', ios);
  addProfileData(account, 'advertisingId', android);

  const grant = makePilotInvite({ ...person, assisted: true, validUntil: '2099-01-01T00:00:00Z' });
  await createProfile(space, { ...person, pilotCode: grant.token }, false, account);
  const caseId = snapshot(space).cases[0].id;
  assert.equal(snapshot(space).cases[0].status, 'review');
  const preparation = required(caseDetail(space, caseId).preparation);
  assert.equal(preparation.channel, 'form');
  assert.deepEqual(preparation.missing, []);
  const presented = [ios.value, android.value].filter((value) => preparation.text.includes(value));
  assert.equal(presented.length, 1);
  assert.ok(!preparation.text.includes(person.email) && !preparation.text.includes(address));
  const initial = claimOfficeTask(caseId);
  assert.equal(initial.kind, 'initial');
  assert.equal(initial.channel, 'form');
  assert.equal(initial.url, 'https://adsquare.com/privacy');
  assert.equal(initial.contact, null);
  assert.deepEqual(initial.identifiers, { advertisingId: presented[0] });
  assert.equal(initial.authorization.filename, 'Vollmacht.pdf');
  assert.throws(() => finishOfficeTask({ ...initial, result: 'queue-email', evidence: 'Synthetische Prüfung' }),
    /kein freigegebener E-Mail-Weg/);
  finishOfficeTask({ ...initial, result: 'submitted', evidence: 'Synthetischer Formularbeleg' });
  assert.equal(snapshot(space).cases[0].status, 'sent');

  addProfileData(account, 'advertisingId', later);
  recordReply(space, caseId, { status: 'received', note: 'Synthetische Empfangsbestätigung' }, 'operator');
  db.prepare("UPDATE cases SET due='2020-01-01' WHERE id=?").run(caseId);
  scheduleDueFollowups();
  const reminder = required(caseDetail(space, caseId).preparation);
  assert.equal(reminder.channel, 'form');
  assert.match(reminder.text, /bereits eingereichten Vorgangs/);
  assert.ok(reminder.text.includes(caseId));
  for (const value of [ios.value, android.value, later.value, person.email, address])
    assert.ok(!reminder.text.includes(value));
  const followup = claimOfficeTask(caseId);
  assert.equal(followup.kind, 'followup');
  assert.equal(followup.caseId, initial.caseId);
  assert.notEqual(followup.taskId, initial.taskId);
  assert.equal(followup.contact, null);
  assert.deepEqual(followup.identifiers, {});
  assert.deepEqual(followup.missing, []);
  finishOfficeTask({ ...followup, result: 'submitted', evidence: 'Synthetische Nachfrage belegt' });
  assert.equal(sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE case_id=?').get(caseId), 'n'), 0);
  assert.equal(await tick(), false);
});
