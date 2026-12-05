import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'privacy-family-'));
process.env.PRIVACY_DATA = data;
process.env.PRIVACY_PILOT_VALID_UNTIL = '2099-01-01';
const { db, now, seal } = await import('../services/store.js');
const { activeAccount, registerAccount, removeAccount, resetAccountWorkspace, signOutAccount } =
  await import('../services/accounts.js');
const {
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
} = await import('../services/family.js');

after(() => {
  db.close();
  rmSync(data, { force: true, recursive: true });
});
const password = 'Test-only family password 63';

async function account(email, verify = true) {
  const { token } = await registerAccount({ email, password }, {});
  const user = activeAccount(token);
  if (verify)
    db.prepare('INSERT INTO account_email_verifications VALUES(?,?)').run(user.id, Date.now());
  return { token, user: activeAccount(token) };
}

function protection(user) {
  db.prepare("UPDATE spaces SET demo=0,mode='live',mandate=?,profile=? WHERE id=?")
    .run(Date.now(), seal({ name: 'Fiktives Familienmitglied', email: user.email,
      workEmailAddress: 'person-job@example.invalid', address: 'Fiktive Privatanschrift' }), user.space);
  db.prepare('INSERT INTO authorizations(space,signed_at,document) VALUES(?,?,?)')
    .run(user.space, now(), seal({ pdf: 'fiktive-vollmacht' }));
  const insert = db.prepare('INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,?,?,?,?)');
  for (const [broker, status] of [['privater-broker-1', 'confirmed'], ['privater-broker-2', 'declined'], ['privater-broker-3', 'sent']])
    insert.run(user.space + broker, user.space, broker, status, now(), now());
}

test('Familieneinladungen binden den Einmalcode an das verifizierte Zielkonto und seine Sitzung', async () => {
  const owner = (await account('family-manager@example.invalid')).user;
  const member = (await account('family-recipient@example.invalid')).user;
  const outsider = await account('family-outsider@example.invalid');
  const unverified = (await account('family-not-verified@example.invalid', false)).user;
  assert.throws(() => createFamily(unverified), { status: 401 });
  assert.throws(() => createFamily({ ...unverified, emailVerified: true }), { status: 401 });
  assert.equal(createFamily(owner).role, 'manager');
  assert.throws(() => createFamily(owner), { status: 409 });
  assert.throws(() => inviteFamilyMember(owner, { email: owner.email }), { status: 409 });
  const older = inviteFamilyMember(owner, { email: member.email });
  const renewed = inviteFamilyMember(owner, { email: member.email.toUpperCase() });
  assert.equal(renewed.family.invites.length, 1);
  assert.equal(renewed.invitation.email, member.email);
  assert.notEqual(renewed.invitation.token, older.invitation.token);
  assert.doesNotMatch(JSON.stringify(renewed.family), new RegExp(renewed.invitation.token));
  assert.throws(() => previewFamilyInvite(member, { token: older.invitation.token }), { status: 403 });
  assert.throws(() => previewFamilyInvite(outsider.user, { token: renewed.invitation.token }), { status: 403 });
  assert.throws(() => joinFamily(outsider.user, { token: renewed.invitation.token }), { status: 403 });
  assert.deepEqual(previewFamilyInvite(member, { token: renewed.invitation.token }), {
    email: owner.email, expiresAt: renewed.invitation.expiresAt,
  });
  const stored = db.prepare('SELECT email,token_hash FROM family_invites WHERE id=?').get(renewed.invitation.id);
  assert.notEqual(stored.email, member.email);
  assert.notEqual(stored.token_hash, renewed.invitation.token);
  const joined = joinFamily(member, { token: renewed.invitation.token });
  assert.equal(joined.role, 'member');
  assert.equal(joined.members[0].email, owner.email);
  assert.equal(joined.summaryShared, false);
  assert.equal(familyState(owner).invites.length, 0);
  assert.equal(familyState(owner).members[0].summary, null);
  leaveFamily(member);
  assert.throws(() => joinFamily(member, { token: renewed.invitation.token }), { status: 403 });
  const expired = inviteFamilyMember(owner, { email: member.email }, Date.now() - 86400000);
  assert.throws(() => joinFamily(member, { token: expired.invitation.token }, expired.invitation.expiresAt), { status: 403 });
  discardExpiredFamilyInvites(expired.invitation.expiresAt);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM family_invites').get().n, 0);
  signOutAccount(outsider.user);
  assert.throws(() => familyState(outsider.user), { status: 401 });
});

test('Zwölf offene Einladungen lassen Platz für gültiges Ersetzen, Einlösen und Widerrufen', async () => {
  const owner = (await account('family-open-limit@example.invalid')).user;
  const member = (await account('family-open-limit-member@example.invalid')).user;
  const at = Date.now();
  createFamily(owner, at);
  const original = inviteFamilyMember(owner, { email: member.email }, at).invitation;
  const others = Array.from({ length: 11 }, (_, i) =>
    inviteFamilyMember(owner, { email: `family-open-${i}@example.invalid` }, at).invitation,
  );
  assert.throws(() => inviteFamilyMember(owner, { email: 'family-over-limit@example.invalid' }, at), {
    status: 409,
    message: /12 Einladungen offen/,
  });

  const replacement = inviteFamilyMember(owner, { email: member.email.toUpperCase() }, at);
  assert.equal(replacement.family.invites.length, 12);
  assert.notEqual(replacement.invitation.token, original.token);
  assert.throws(() => previewFamilyInvite(member, { token: original.token }, at), { status: 403 });
  assert.equal(joinFamily(member, { token: replacement.invitation.token }, at).role, 'member');
  assert.equal(familyState(owner, at).invites.length, 11);

  const refilled = inviteFamilyMember(owner, { email: 'family-slot-reused@example.invalid' }, at);
  assert.equal(refilled.family.invites.length, 12);
  assert.equal(revokeFamilyInvite(owner, { inviteId: others[0].id }, at).invites.length, 11);
  assert.equal(inviteFamilyMember(owner, { email: 'family-after-revoking@example.invalid' }, at).family.invites.length, 12);

  db.prepare('UPDATE family_invites SET expires=? WHERE id=?').run(at, others[1].id);
  const state = inviteFamilyMember(owner, { email: 'family-after-expiry@example.invalid' }, at).family;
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
  const separate = inviteFamilyMember(owner, { email: 'family-revoke-at-quota@example.invalid' }, at).invitation;
  let latest;
  for (let i = 0; i < 23; i++)
    latest = inviteFamilyMember(owner, { email: member.email }, at).invitation;

  assert.throws(() => inviteFamilyMember(owner, { email: member.email }, beforeRenewal), {
    status: 429,
    message: /zu viele Einladungen/,
  });
  assert.equal(previewFamilyInvite(member, { token: latest.token }, beforeRenewal).email, owner.email);
  revokeFamilyInvite(owner, { inviteId: separate.id }, beforeRenewal);
  assert.throws(
    () => inviteFamilyMember(owner, { email: 'family-still-throttled@example.invalid' }, beforeRenewal),
    { status: 429 },
  );
  assert.equal(joinFamily(member, { token: latest.token }, beforeRenewal).role, 'member');
  assert.equal(inviteFamilyMember(otherOwner, { email: 'family-independent@example.invalid' }, beforeRenewal).family.invites.length, 1);

  leaveFamily(owner, beforeRenewal);
  createFamily(owner, beforeRenewal);
  assert.throws(
    () => inviteFamilyMember(owner, { email: 'family-new-group@example.invalid' }, beforeRenewal),
    { status: 429 },
  );
  assert.equal(inviteFamilyMember(owner, { email: 'family-new-group@example.invalid' }, at + oneHour).family.invites.length, 1);
  leaveFamily(owner, at + oneHour);
  leaveFamily(otherOwner, at + oneHour);
});

test('Familienstatus enthält nur freigegebene Zahlen und Austritte wirken sich nicht auf Schutzaufträge aus', async () => {
  const owner = (await account('other-family-manager@example.invalid')).user;
  const member = (await account('other-family-member@example.invalid')).user;
  const alternate = (await account('other-family-alternate@example.invalid')).user;
  const outsider = (await account('outside-team@example.invalid')).user;
  createFamily(owner);
  createFamily(outsider);
  protection(member);
  const invite = inviteFamilyMember(owner, { email: member.email }).invitation;
  joinFamily(member, { token: invite.token });
  assert.equal(familyState(owner).members[0].summary, null);
  setFamilySharing(member, { enabled: true });
  const shared = familyState(owner).members[0];
  assert.deepEqual(shared.summary, { active: true, open: 1, completed: 2 });
  assert.deepEqual(Object.keys(shared).sort(), ['email', 'id', 'summary']);
  assert.doesNotMatch(JSON.stringify(familyState(owner)), /Privatanschrift|person-job|privater-broker|vollmacht/i);
  assert.throws(() => removeFamilyMember(outsider, { memberId: shared.id }), { status: 404 });
  assert.throws(() => removeFamilyMember(member, { memberId: shared.id }), { status: 403 });
  assert.throws(() => setFamilySharing(owner, { enabled: true }), { status: 403 });
  const anotherInvite = inviteFamilyMember(owner, { email: alternate.email }).invitation;
  assert.deepEqual(familyState(member).invites, []);
  assert.throws(() => revokeFamilyInvite(outsider, { inviteId: anotherInvite.id }), { status: 404 });
  revokeFamilyInvite(owner, { inviteId: anotherInvite.id });
  assert.throws(() => joinFamily(alternate, { token: anotherInvite.token }), { status: 403 });
  setFamilySharing(member, { enabled: false });
  assert.equal(familyState(owner).members[0].summary, null);
  removeFamilyMember(owner, { memberId: shared.id });
  assert.equal(familyState(member).role, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases WHERE space=?').get(member.space).n, 3);
  const reInvite = inviteFamilyMember(owner, { email: member.email }).invitation;
  joinFamily(member, { token: reInvite.token, shareSummary: true });
  assert.equal(familyState(owner).members[0].summary.active, true);
  leaveFamily(owner);
  assert.equal(familyState(member).role, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cases WHERE space=?').get(member.space).n, 3);
});

test('Konto-Neustart und Löschung greifen über Kontogrenzen hinweg nur auf die Familienzuordnung zu', async () => {
  const owner = (await account('cleanup-family-manager@example.invalid')).user;
  const memberSession = await account('cleanup-family-member@example.invalid');
  const { user: member } = memberSession;
  protection(member);
  createFamily(owner);
  const invite = inviteFamilyMember(owner, { email: member.email }).invitation;
  joinFamily(member, { token: invite.token, shareSummary: true });
  assert.equal(familyState(owner).members[0].summary.completed, 2);
  resetAccountWorkspace(member);
  const reset = activeAccount(memberSession.token);
  assert.equal(familyState(reset).role, 'member');
  assert.deepEqual(familyState(owner).members[0].summary, { active: false, open: 0, completed: 0 });
  await removeAccount(owner, { password });
  assert.equal(familyState(reset).role, null);
  assert.ok(activeAccount(memberSession.token));
});
