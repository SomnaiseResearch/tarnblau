import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActiveAccount } from '../services/accounts.ts';

const data = mkdtempSync(join(tmpdir(), 'privacy-family-'));
process.env.PRIVACY_DATA = data;
process.env.PRIVACY_PILOT_VALID_UNTIL = '2099-01-01';
const { db, now, seal } = await import('../services/store.ts');
const { activeAccount, registerAccount, removeAccount, resetAccountWorkspace, signOutAccount } =
  await import('../services/accounts.ts');
const {
  approveFamilyRequest,
  cancelFamilyRequest,
  createFamily,
  discardExpiredFamilyInvites,
  familyState,
  inviteFamilyMember,
  joinFamily,
  leaveFamily,
  previewFamilyInvite,
  removeFamilyMember,
  revokeFamilyInvite,
  setFamilySharing,
} = await import('../services/family.ts');

after(() => {
  db.close();
  rmSync(data, { force: true, recursive: true });
});
const password = 'Test-only family password 63';

async function account(email: string, verify = true) {
  const signup = await registerAccount({ email, password }, {});
  assert.ok('token' in signup);
  const { token } = signup;
  let user = activeAccount(token);
  assert.ok(user);
  if (verify) {
    db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(user.id, Date.now());
    user = activeAccount(token);
    assert.ok(user?.emailVerified);
  }
  return { token, user };
}

function protection(user: ActiveAccount) {
  db.prepare("UPDATE spaces SET demo=0,mode='live',mandate=?,profile=? WHERE id=?")
    .run(Date.now(), seal({ name: 'Fiktives Familienmitglied', email: user.email,
      workEmailAddress: 'person-job@example.invalid', address: 'Fiktive Privatanschrift' }), user.space);
  db.prepare('INSERT INTO authorizations(space,signed_at,document) VALUES(?,?,?)')
    .run(user.space, now(), seal({ pdf: 'fiktive-vollmacht' }));
  const insert = db.prepare('INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,?,?,?,?)');
  for (const [broker, status] of [['privater-broker-1', 'confirmed'], ['privater-broker-2', 'declined'], ['privater-broker-3', 'sent']])
    insert.run(user.space + broker, user.space, broker, status, now(), now());
}

test('Einladungslinks sind anonym und führen nur nach Bestätigung zur Mitgliedschaft', async () => {
  const owner = (await account('family-manager@example.invalid')).user;
  const member = (await account('family-recipient@example.invalid')).user;
  const outsider = await account('family-outsider@example.invalid');
  const unverified = (await account('family-not-verified@example.invalid', false)).user;
  assert.throws(() => createFamily(unverified), { status: 401 });
  assert.throws(() => createFamily({ ...unverified, emailVerified: true }), { status: 401 });
  assert.equal(createFamily(owner).role, 'manager');
  assert.throws(() => createFamily(owner), { status: 409 });
  const { invitation: { id, expiresAt, token }, family } = inviteFamilyMember(owner);
  assert.deepEqual(family.invites, [{ id, expiresAt }]);
  assert.doesNotMatch(JSON.stringify(family), new RegExp(token));
  assert.throws(() => approveFamilyRequest(owner, { inviteId: id }), { status: 404 });
  assert.throws(() => joinFamily(owner, { token }), { status: 409 });
  assert.throws(() => previewFamilyInvite(unverified, { token }), { status: 401 });
  assert.throws(() => joinFamily(unverified, { token }), { status: 401 });
  assert.deepEqual(previewFamilyInvite(member, { token }), { expiresAt });
  assert.deepEqual(previewFamilyInvite(outsider.user, { token }), { expiresAt });
  const stored = db.prepare('SELECT * FROM family_invites WHERE id=?').get(id);
  assert.ok(stored);
  assert.notEqual(stored.token_hash, token);
  assert.equal(stored.applicant, null);
  assert.equal(stored.legacy_email_key, null);
  assert.deepEqual(joinFamily(member, { token }), {
    role: 'applicant', summaryShared: false, members: [], invites: [], expiresAt,
  });
  assert.deepEqual(familyState(owner).members, []);
  const [request] = familyState(owner).invites;
  assert.ok(request?.requested);
  assert.deepEqual(request, { id, expiresAt, requested: true, requestEmail: member.email, requestedAt: request.requestedAt });
  assert.ok(Number.isInteger(request.requestedAt));
  assert.equal(db.prepare('SELECT token_hash FROM family_invites WHERE id=?').get(id)?.token_hash, null);
  assert.throws(() => previewFamilyInvite(outsider.user, { token }), { status: 403 });
  assert.throws(() => joinFamily(outsider.user, { token }), { status: 403 });
  assert.throws(() => joinFamily(member, { token }), { status: 409 });
  assert.throws(() => createFamily(member), { status: 409 });
  assert.throws(() => setFamilySharing(member, { enabled: true }), { status: 403 });
  assert.throws(() => approveFamilyRequest(outsider.user, { inviteId: id }), { status: 403 });
  assert.equal(approveFamilyRequest(owner, { inviteId: id }).members[0].email, member.email);
  assert.throws(() => approveFamilyRequest(owner, { inviteId: id }), { status: 404 });
  const joined = familyState(member);
  assert.equal(joined.role, 'member');
  assert.equal(joined.members[0].email, owner.email);
  assert.equal(joined.summaryShared, false);
  assert.equal(familyState(owner).invites.length, 0);
  assert.equal(familyState(owner).members[0].summary, null);
  leaveFamily(member);
  assert.throws(() => joinFamily(member, { token }), { status: 403 });
  const expired = inviteFamilyMember(owner, Date.now() - 86400000);
  assert.throws(() => joinFamily(member, { token: expired.invitation.token }, expired.invitation.expiresAt), { status: 403 });
  discardExpiredFamilyInvites(expired.invitation.expiresAt);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM family_invites').get()?.n, 0);
  signOutAccount(outsider.user);
  assert.throws(() => familyState(outsider.user), { status: 401 });
});

test('Zwölf offene Einladungen zählen auch offene Anfragen bis zur Entscheidung', async () => {
  const owner = (await account('family-open-limit@example.invalid')).user;
  const member = (await account('family-open-limit-member@example.invalid')).user;
  const at = Date.now();
  createFamily(owner, at);
  const original = inviteFamilyMember(owner, at).invitation;
  const others = Array.from({ length: 11 }, (_, i) =>
    inviteFamilyMember(owner, at + i).invitation,
  );
  assert.throws(() => inviteFamilyMember(owner, at), {
    status: 409,
    message: /12 Einladungen offen/,
  });

  assert.equal(joinFamily(member, { token: original.token }, at).role, 'applicant');
  assert.throws(() => inviteFamilyMember(owner, at), { status: 409 });
  assert.throws(() => previewFamilyInvite(member, { token: original.token }, at), { status: 403 });
  approveFamilyRequest(owner, { inviteId: original.id }, at);
  assert.equal(familyState(owner, at).invites.length, 11);

  const refilled = inviteFamilyMember(owner, at);
  assert.equal(refilled.family.invites.length, 12);
  assert.equal(revokeFamilyInvite(owner, { inviteId: others[0].id }, at).invites.length, 11);
  assert.equal(inviteFamilyMember(owner, at).family.invites.length, 12);

  db.prepare('UPDATE family_invites SET expires=? WHERE id=?').run(at, others[1].id);
  const state = inviteFamilyMember(owner, at).family;
  assert.equal(state.invites.length, 12);
  assert.equal(state.invites.some(({ id }) => id === others[1].id), false);
  assert.deepEqual(state.members.map(({ email }) => email), [member.email]);
  leaveFamily(owner, at);
});

test('Einladungsfenster gilt pro Verwaltungskonto und überlebt Widerruf und Auflösen der Gruppe', async () => {
  const owner = (await account('family-issuance-limit@example.invalid')).user;
  const member = (await account('family-issuance-member@example.invalid')).user;
  const otherOwner = (await account('family-other-quota@example.invalid')).user;
  const at = Date.now();
  const oneHour = 60 * 60000;
  const beforeRenewal = at + oneHour - 1;
  createFamily(owner, at);
  createFamily(otherOwner, at);
  const separate = inviteFamilyMember(owner, at).invitation;
  let latest: typeof separate | undefined;
  for (let i = 0; i < 23; i++) {
    if (latest) revokeFamilyInvite(owner, { inviteId: latest.id }, at);
    latest = inviteFamilyMember(owner, at).invitation;
  }
  assert.ok(latest);

  assert.throws(() => inviteFamilyMember(owner, beforeRenewal), {
    status: 429,
    message: /zu viele Einladungen/,
  });
  assert.deepEqual(previewFamilyInvite(member, { token: latest.token }, beforeRenewal), { expiresAt: latest.expiresAt });
  revokeFamilyInvite(owner, { inviteId: separate.id }, beforeRenewal);
  assert.throws(() => inviteFamilyMember(owner, beforeRenewal), { status: 429 });
  assert.equal(joinFamily(member, { token: latest.token }, beforeRenewal).role, 'applicant');
  approveFamilyRequest(owner, { inviteId: latest.id }, beforeRenewal);
  assert.equal(inviteFamilyMember(otherOwner, beforeRenewal).family.invites.length, 1);

  leaveFamily(owner, beforeRenewal);
  createFamily(owner, beforeRenewal);
  assert.throws(() => inviteFamilyMember(owner, beforeRenewal), { status: 429 });
  assert.equal(inviteFamilyMember(owner, at + oneHour).family.invites.length, 1);
  leaveFamily(owner, at + oneHour);
  leaveFamily(otherOwner, at + oneHour);
});

test('Abgelehnte und zurückgezogene Anfragen geben den verbrauchten Link nicht wieder frei', async () => {
  const owner = (await account('request-family-manager@example.invalid')).user;
  const member = (await account('request-family-member@example.invalid')).user;
  const outsider = (await account('request-family-outsider@example.invalid')).user;
  createFamily(owner);
  createFamily(outsider);

  const first = inviteFamilyMember(owner).invitation;
  joinFamily(member, { token: first.token, shareSummary: true });
  assert.throws(() => approveFamilyRequest(outsider, { inviteId: first.id }), { status: 404 });
  assert.throws(() => revokeFamilyInvite(outsider, { inviteId: first.id }), { status: 404 });
  cancelFamilyRequest(outsider);
  assert.equal(familyState(member).role, 'applicant');
  revokeFamilyInvite(owner, { inviteId: first.id });
  assert.equal(familyState(member).role, null);
  assert.throws(() => previewFamilyInvite(member, { token: first.token }), { status: 403 });
  assert.throws(() => approveFamilyRequest(owner, { inviteId: first.id }), { status: 404 });

  const second = inviteFamilyMember(owner).invitation;
  joinFamily(member, { token: second.token });
  assert.equal(cancelFamilyRequest(member).role, null);
  assert.deepEqual(familyState(owner).invites, []);
  assert.throws(() => joinFamily(member, { token: second.token }), { status: 403 });
  assert.throws(() => approveFamilyRequest(owner, { inviteId: second.id }), { status: 404 });
});

test('Familienstatus enthält nur freigegebene Zahlen und Austritte wirken sich nicht auf Schutzaufträge aus', async () => {
  const owner = (await account('other-family-manager@example.invalid')).user;
  const member = (await account('other-family-member@example.invalid')).user;
  const alternate = (await account('other-family-alternate@example.invalid')).user;
  const outsider = (await account('outside-team@example.invalid')).user;
  createFamily(owner);
  createFamily(outsider);
  protection(member);
  const invite = inviteFamilyMember(owner).invitation;
  joinFamily(member, { token: invite.token });
  approveFamilyRequest(owner, { inviteId: invite.id });
  assert.equal(familyState(owner).members[0].summary, null);
  setFamilySharing(member, { enabled: true });
  const shared = familyState(owner).members[0];
  assert.deepEqual(shared.summary, { active: true, open: 1, completed: 2 });
  assert.deepEqual(Object.keys(shared).sort(), ['email', 'id', 'summary']);
  assert.doesNotMatch(JSON.stringify(familyState(owner)), /Privatanschrift|person-job|privater-broker|vollmacht/i);
  assert.throws(() => removeFamilyMember(outsider, { memberId: shared.id }), { status: 404 });
  assert.throws(() => removeFamilyMember(member, { memberId: shared.id }), { status: 403 });
  assert.throws(() => setFamilySharing(owner, { enabled: true }), { status: 403 });
  const anotherInvite = inviteFamilyMember(owner).invitation;
  assert.deepEqual(familyState(member).invites, []);
  assert.throws(() => revokeFamilyInvite(outsider, { inviteId: anotherInvite.id }), { status: 404 });
  revokeFamilyInvite(owner, { inviteId: anotherInvite.id });
  assert.throws(() => joinFamily(alternate, { token: anotherInvite.token }), { status: 403 });
  setFamilySharing(member, { enabled: false });
  assert.equal(familyState(owner).members[0].summary, null);
  removeFamilyMember(owner, { memberId: shared.id });
  assert.equal(familyState(member).role, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases WHERE space=?').get(member.space)?.n, 3);
  const reInvite = inviteFamilyMember(owner).invitation;
  joinFamily(member, { token: reInvite.token, shareSummary: true });
  assert.deepEqual(familyState(owner).members, []);
  approveFamilyRequest(owner, { inviteId: reInvite.id });
  assert.equal(familyState(owner).members[0].summary?.active, true);
  leaveFamily(owner);
  assert.equal(familyState(member).role, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases WHERE space=?').get(member.space)?.n, 3);
});

test('Konto-Neustart und Löschung greifen über Kontogrenzen hinweg nur auf die Familienzuordnung zu', async () => {
  const owner = (await account('cleanup-family-manager@example.invalid')).user;
  const memberSession = await account('cleanup-family-member@example.invalid');
  const { user: member } = memberSession;
  protection(member);
  createFamily(owner);
  const invite = inviteFamilyMember(owner).invitation;
  joinFamily(member, { token: invite.token, shareSummary: true });
  approveFamilyRequest(owner, { inviteId: invite.id });
  assert.equal(familyState(owner).members[0].summary?.completed, 2);
  resetAccountWorkspace(member);
  const reset = activeAccount(memberSession.token);
  assert.equal(familyState(reset).role, 'member');
  assert.deepEqual(familyState(owner).members[0].summary, { active: false, open: 0, completed: 0 });
  await removeAccount(owner, { password });
  assert.equal(familyState(reset).role, null);
  assert.ok(activeAccount(memberSession.token));
});

test('Migration behält offene Altlinks nur mit ihrer HMAC-Bindung bis zum Ablauf', (t) => {
  const legacyData = mkdtempSync(join(tmpdir(), 'privacy-family-legacy-'));
  t.after(() => rmSync(legacyData, { force: true, recursive: true }));
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { randomBytes } from 'node:crypto';
    import { db, digest, privateIndex, seal } from './services/store.ts';
    import { activeAccount, registerAccount } from './services/accounts.ts';

    async function verified(email) {
      const { token } = await registerAccount({ email, password: 'Legacy fixture test password 72' }, {});
      const account = activeAccount(token);
      db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(account.id, Date.now());
      return activeAccount(token);
    }

    const owner = await verified('legacy-owner@example.invalid');
    const member = await verified('legacy-member@example.invalid');
    const outsider = await verified('legacy-outsider@example.invalid');
    db.exec(\`
      CREATE TABLE families (
        id TEXT PRIMARY KEY, manager TEXT UNIQUE NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
      );
      CREATE TABLE family_members (
        id TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        share_summary INTEGER NOT NULL DEFAULT 0 CHECK(share_summary IN (0,1))
      );
      CREATE TABLE family_invites (
        id TEXT PRIMARY KEY, family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        email_key TEXT NOT NULL, email TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL,
        UNIQUE(family, email_key)
      );
      CREATE INDEX family_invite_expiry ON family_invites(expires);
    \`);
    db.prepare("INSERT INTO families VALUES ('group', ?)").run(owner.id);
    db.prepare("INSERT INTO family_members VALUES ('manager', ?, 'group', 0)").run(owner.id);
    const token = randomBytes(32).toString('base64url');
    const deadline = Date.now() + 3600000;
    const memberKey = privateIndex('family invitation email', member.email);
    const oldCiphertext = seal(member.email);
    db.prepare("INSERT INTO family_invites VALUES ('live', 'group', ?, ?, ?, ?)")
      .run(memberKey, oldCiphertext, digest(token), deadline);
    db.prepare("INSERT INTO family_invites VALUES ('expired', 'group', ?, ?, ?, ?)")
      .run(privateIndex('family invitation email', outsider.email), seal(outsider.email), digest('expired'), Date.now() - 1);

    const { approveFamilyRequest, familyState, joinFamily, previewFamilyInvite } = await import('./services/family.ts');
    const columns = db.prepare('PRAGMA table_info(family_invites)').all().map(row => row.name);
    assert.ok(!columns.includes('email') && !columns.includes('email_key'));
    const rows = db.prepare('SELECT * FROM family_invites').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].legacy_email_key, memberKey);
    assert.ok(!JSON.stringify(rows).includes(oldCiphertext));
    assert.deepEqual(familyState(owner).invites, [{ id: 'live', expiresAt: deadline }]);
    assert.throws(() => previewFamilyInvite(outsider, { token }), { status: 403 });
    assert.throws(() => joinFamily(outsider, { token }), { status: 403 });
    assert.deepEqual(previewFamilyInvite(member, { token }), { expiresAt: deadline });
    assert.throws(() => previewFamilyInvite(member, { token }, deadline), { status: 403 });
    assert.equal(joinFamily(member, { token }).role, 'applicant');
    assert.deepEqual(familyState(owner).members, []);
    assert.equal(db.prepare("SELECT legacy_email_key FROM family_invites WHERE id='live'").get().legacy_email_key, null);
    approveFamilyRequest(owner, { inviteId: 'live' });
    assert.equal(familyState(member).role, 'member');
    assert.throws(() => previewFamilyInvite(member, { token }), { status: 403 });
    db.close();
  `], { cwd: new URL('../', import.meta.url), env: { ...process.env, PRIVACY_DATA: legacyData }, stdio: 'pipe' });
});
