import type { DeliveryMode, MailDraft } from '../services/engine-types.ts';
import { required, sqlNumber, sqlText } from './helpers/sql.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const runtime = mkdtempSync(join(tmpdir(), 'privacy-retention-'));
process.env.PRIVACY_DATA = runtime;
process.env.PRIVACY_ACCOUNT_FROM = 'verification@example.invalid';
process.env.PRIVACY_ACCOUNT_RESEND_KEY = 'synthetic-retention-account-key';
const { db, digest, seal, transaction, unseal } = await import('../services/store.ts');
const { activeAccount, registerAccount, verifyAccountEmail } = await import('../services/accounts.ts');
const { beginVerification } = await import('../services/account-verification.ts');
const { discardExpiredGuestDemos, discardExpiredMailCopies } = await import('../services/retention.ts');

after(() => {
  db.close();
  rmSync(runtime, { recursive: true, force: true });
});

const dayMs = 86400000;
const timestamp = (at: number, age: number) => new Date(at - age * dayMs).toISOString();
const insertSpace = db.prepare(`
  INSERT INTO spaces(id,session_hash,demo,profile,mandate,paused,mode,created) VALUES(?,?,?,?,?,?,?,?)
`);
const getSpace = db.prepare('SELECT * FROM spaces WHERE id=?');
function space(id: string, created: string, {
  sessionHash = 'synthetic-session-' + id, demo = 1, profile = null, mandate = null, paused = 0, mode = 'test',
}: { sessionHash?: string | null; demo?: number; profile?: string | null; mandate?: number | null; paused?: number; mode?: DeliveryMode } = {}) {
  insertSpace.run(id, sessionHash, demo, profile, mandate, paused, mode, created);
}

function account(id: string, spaceId: string) {
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)')
    .run(id, spaceId, 'synthetic-account-index-' + id, seal(id + '@example.invalid'), 'synthetic-fixture-password');
}

function demoCase(id: string, spaceId: string, at: string) {
  db.prepare("INSERT INTO cases(id,space,broker,status,created,updated,due) VALUES(?,?,'apollo','received',?,?,?)")
    .run(id, spaceId, at, at, at);
  db.prepare("INSERT INTO events(space,case_id,kind,detail,at) VALUES(?,?,'received',?,?)")
    .run(spaceId, id, seal('Synthetischer Demo-Eingang'), at);
}

function verificationCode(browser: string) {
  return unseal<{ code: string }>(sqlText(db.prepare('SELECT mail FROM account_verification_intents WHERE browser_hash=?')
    .get(digest(browser)), 'mail')).code;
}

test('only conclusively accepted live mail copies expire in bounded batches', () => {
  const at = Date.now();
  const day = timestamp(at, 0);
  space('mail-copy-space', day, { demo: 0, mode: 'live' });
  demoCase('mail-copy-case', 'mail-copy-space', day);
  const addJob = db.prepare(`INSERT INTO jobs(id,case_id,mode,payload,stage,lease)
    VALUES(?,'mail-copy-case',?,?,?,?)`);
  const addReceipt = db.prepare('INSERT INTO provider_receipts(receipt,job,accepted_at) VALUES(?,?,?)');
  const addEnvelope = db.prepare('INSERT INTO broker_delivery_envelopes VALUES(?,?,?)');
  const draft = { to: 'supplier@example.invalid', subject: 'Anfrage · Test', text: 'Synthetischer Versandtext',
    identifierKeys: ['fixture-private-index'], targetedIdentifierKeys: ['fixture-private-index'],
    recipientNoticeRequested: true, attachments: [{ filename: 'Geprüfter Beleg.pdf', content: 'fixture' }] };
  const envelope = { ...draft, reply_to: 'case@reply.example.invalid' };
  const older = at - 90 * dayMs;
  function fixture(id: string, { mode = 'live', stage = 'done', lease = null, accepted = older }: { mode?: DeliveryMode; stage?: string; lease?: string | null; accepted?: number | null | false } = {}) {
    addJob.run(id, mode, seal(draft), stage, lease);
    addEnvelope.run(id, seal(envelope), 'synthetic-provider-key');
    if (accepted !== false) addReceipt.run('receipt-' + id, id, accepted);
  }
  for (let n = 0; n < 21; n++) fixture('old-copy-' + n);
  fixture('legacy-copy', { accepted: null });
  fixture('new-copy', { accepted: at - dayMs });
  fixture('failed-copy', { stage: 'failed' });
  fixture('done-with-lease', { lease: 'running' });
  fixture('uncertain-copy', { stage: 'waiting', accepted: false });
  fixture('other-channel', { mode: 'test' });

  const count = () => sqlNumber(db.prepare('SELECT COUNT(*) AS n FROM provider_receipts WHERE copies_removed_at IS NOT NULL').get(), 'n');
  const body = (id: string) => unseal<Partial<MailDraft>>(sqlText(db.prepare('SELECT payload FROM jobs WHERE id=?').get(id), 'payload'));
  assert.equal(discardExpiredMailCopies(null, at), false);
  assert.equal(count(), 0);
  assert.equal(discardExpiredMailCopies(7, at), true);
  assert.equal(count(), 20);
  assert.equal(discardExpiredMailCopies(7, at), false);
  assert.equal(count(), 21);
  assert.equal(body('old-copy-0').text, undefined);
  assert.deepEqual(body('old-copy-0').identifierKeys, draft.identifierKeys);
  assert.deepEqual(body('old-copy-0').attachments, draft.attachments);
  const frozen = unseal(sqlText(db.prepare("SELECT payload FROM broker_delivery_envelopes WHERE job='old-copy-0'").get(), 'payload'));
  assert.deepEqual(frozen, { to: draft.to, reply_to: envelope.reply_to });
  for (const id of ['legacy-copy', 'new-copy', 'failed-copy', 'done-with-lease', 'uncertain-copy', 'other-channel'])
    assert.equal(body(id).text, draft.text, id);
  assert.equal(sqlNumber(db.prepare("SELECT accepted_at FROM provider_receipts WHERE job='legacy-copy'").get(), 'accepted_at'), at);
  assert.equal(discardExpiredMailCopies(7, at + 7 * dayMs), false);
  assert.equal(body('legacy-copy').text, undefined);
  assert.equal(body('failed-copy').text, draft.text);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('only expired guest demos are removed and ongoing signups retain their intended workspace', async () => {
  const at = Date.now();
  const old = timestamp(at, 366);
  for (let index = 0; index < 7; index++) space('old-demo-' + index, old);
  demoCase('old-demo-case', 'old-demo-0', old);
  space('demo-in-grace', timestamp(at, 365.5));
  space('shared-preview', old, { sessionHash: null });
  space('account-preview', old);
  account('pending-onboarding', 'account-preview');
  space('guest-with-recovery', old);
  db.prepare("INSERT INTO recovery_credentials VALUES('guest-with-recovery','synthetic-recovery')").run();
  space('guest-with-job', old);
  demoCase('guest-case-with-job', 'guest-with-job', old);
  db.prepare("INSERT INTO jobs(id,case_id,mode,payload) VALUES('retention-job','guest-case-with-job','test',?)")
    .run(seal({}));
  space('guest-with-paused-profile', old, { demo: 0, profile: seal({ name: 'Synthetisches Testprofil' }), paused: 1 });

  const signupDemoToken = randomBytes(32).toString('base64url');
  const signupProfileToken = randomBytes(32).toString('base64url');
  const migratingEmail = 'migrating-guest@example.invalid';
  space('signup-demo', old, { sessionHash: digest(signupDemoToken) });
  space('signup-profile', old, {
    sessionHash: digest(signupProfileToken), demo: 0, profile: seal({ email: migratingEmail }),
  });
  const password = 'Synthetic Test Account 6354!';
  const demoSignup = await registerAccount({ email: 'new-demo-account@example.invalid', password }, {
    guest: signupDemoToken, verifyEmail: true,
  });
  const migratedSignup = await registerAccount({ email: migratingEmail, password }, {
    guest: signupProfileToken, verifyEmail: true,
  });

  assert.equal(discardExpiredGuestDemos(at), true);
  assert.equal(sqlNumber(db.prepare("SELECT count(*) AS n FROM spaces WHERE id LIKE 'old-demo-%'").get(), 'n'), 2);
  assert.equal(discardExpiredGuestDemos(at), false);
  assert.equal(discardExpiredGuestDemos(at), false);
  assert.equal(getSpace.get('signup-demo'), undefined);
  assert.equal(db.prepare("SELECT id FROM cases WHERE id='old-demo-case'").get(), undefined);
  assert.equal(db.prepare("SELECT id FROM events WHERE case_id='old-demo-case'").get(), undefined);
  for (const id of [
    'demo-in-grace', 'shared-preview', 'account-preview', 'guest-with-recovery',
    'guest-with-job', 'guest-with-paused-profile', 'signup-profile',
  ]) assert.ok(getSpace.get(id), id);
  assert.ok('browser' in demoSignup && 'browser' in migratedSignup);
  assert.ok(activeAccount(verifyAccountEmail(demoSignup.browser, verificationCode(demoSignup.browser))));
  const migrated = activeAccount(verifyAccountEmail(migratedSignup.browser, verificationCode(migratedSignup.browser)));
  assert.ok(migrated);
  assert.equal(migrated.space, 'signup-profile');
  assert.equal(required(getSpace.get(migrated.space)).session_hash, null);
});

test('parallel schedulers retire expired session and mail copies while keeping active grants', {
  timeout: 10000,
}, async () => {
  const now = Date.now();
  const old = timestamp(now, 400);
  const validUntil = now + 60000;
  transaction(() => {
    space('expiry-account', old, { sessionHash: null });
    account('expiry-owner', 'expiry-account');
    const addSession = db.prepare("INSERT INTO account_sessions VALUES(?,'expiry-owner',?)");
    const addLimit = db.prepare('INSERT INTO account_limits VALUES(?,1,?)');
    for (let index = 0; index < 103; index++) {
      addSession.run('expiry-session-' + index, now);
      addLimit.run('expiry-limit-' + index, now);
    }
    addSession.run('valid-session', validUntil);
    addLimit.run('valid-limit', validUntil);
    const challenge = db.prepare('INSERT INTO gmail_oauth VALUES(?,?,?,?,?,?)');
    for (const [id, expires, verifier] of [
      ['expired-gmail', now, seal('expired-challenge')], ['open-gmail', validUntil, ''],
    ] as const) {
      space(id, old, { sessionHash: 'gmail-guest-' + id, demo: 0, paused: 1, mode: 'gmail' });
      challenge.run('challenge-' + id, id, 'synthetic-browser', 'gmail-guest-' + id, expires, verifier);
      db.prepare('INSERT INTO gmail_connections VALUES(?,?,?)').run(id, 'synthetic-grant-' + id, seal({}));
    }
    for (let index = 0; index < 7; index++) space('scheduler-old-demo-' + index, old);
    space('scheduler-mail-space', old, { demo: 0, mode: 'live' });
    demoCase('scheduler-mail-case', 'scheduler-mail-space', old);
    db.prepare(`INSERT INTO jobs(id,case_id,mode,payload,stage)
      VALUES('scheduler-mail','scheduler-mail-case','live',?,'done')`)
      .run(seal({ to: 'recipient@example.invalid', subject: 'Fiktive Anfrage', text: 'Abgelaufene Versandkopie' }));
    db.prepare(`INSERT INTO provider_receipts(receipt,job,accepted_at)
      VALUES('synthetic-scheduler-receipt','scheduler-mail',?)`).run(now - 8 * dayMs);
  });
  const linked = beginVerification(
    { kind: 'linked-email', email: 'linked-retention@example.invalid', professional: false }, undefined, now,
    { sessionHash: 'expiry-session-0', space: 'expiry-account' },
  );
  const signup = beginVerification(
    { kind: 'signup', email: 'pending-retention@example.invalid', verifier: 'fixture-verifier', guestHash: null }, undefined, now,
  );
  const script = fileURLToPath(new URL('../services/scheduler.ts', import.meta.url));
  let diagnostics = '';
  const schedulers = Array.from({ length: 2 }, () => {
    const child = spawn(process.execPath, [script], {
      env: { PRIVACY_DATA: runtime, PRIVACY_MAIL_COPY_RETENTION_DAYS: '7' }, stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics += chunk; });
    return { child, exited: once(child, 'exit') };
  });
  try {
    const expired = db.prepare(`
      SELECT (SELECT count(*) FROM account_sessions WHERE expires<=?) +
             (SELECT count(*) FROM account_limits WHERE expires<=?) +
             (SELECT count(*) FROM gmail_oauth WHERE expires<=?) +
             (SELECT count(*) FROM spaces WHERE id LIKE 'scheduler-old-demo-%') +
             (SELECT count(*) FROM provider_receipts WHERE job='scheduler-mail' AND copies_removed_at IS NULL) AS n
    `);
    const deadline = performance.now() + 7000;
    while (sqlNumber(expired.get(now, now, now), 'n') && performance.now() < deadline) await delay(50);
    assert.ok(schedulers.every(({ child }) => child.exitCode === null), diagnostics);
    assert.equal(sqlNumber(expired.get(now, now, now), 'n'), 0);
    const payload = sqlText(db.prepare("SELECT payload FROM jobs WHERE id='scheduler-mail' AND stage='done'").get(), 'payload');
    assert.deepEqual(unseal(payload), { to: 'recipient@example.invalid', subject: 'Fiktive Anfrage' });
    assert.ok(db.prepare("SELECT 1 FROM account_sessions WHERE token_hash='valid-session'").get());
    assert.ok(db.prepare("SELECT 1 FROM account_limits WHERE key='valid-limit'").get());
    assert.ok(db.prepare("SELECT 1 FROM gmail_oauth WHERE state_hash='challenge-open-gmail' AND verifier=''").get());
    assert.equal(sqlNumber(db.prepare('SELECT count(*) AS n FROM gmail_connections').get(), 'n'), 2);
    assert.ok(getSpace.get('expiry-account'));
    const intent = db.prepare('SELECT 1 FROM account_verification_intents WHERE browser_hash=?');
    assert.equal(intent.get(digest(linked.browser)), undefined);
    assert.ok(intent.get(digest(signup.browser)));
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  } finally {
    for (const { child } of schedulers) child.kill();
    await Promise.all(schedulers.map(({ exited }) => exited));
  }
});
