import { randomBytes, randomUUID } from 'node:crypto';
import { readAccountEmail } from './accounts.js';
import { terminalOutcomes } from './case-outcomes.js';
import { gmailConnected } from './gmail.js';
import { pilotExpiry } from './pilot.js';
import { db, digest, privateIndex, seal, transaction, unseal } from './store.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS families (
    id TEXT PRIMARY KEY, manager TEXT UNIQUE NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS family_members (
    id TEXT PRIMARY KEY, account TEXT UNIQUE NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    share_summary INTEGER NOT NULL DEFAULT 0 CHECK(share_summary IN (0,1))
  );
  CREATE INDEX IF NOT EXISTS family_members_by_family ON family_members(family);
  CREATE TABLE IF NOT EXISTS family_invites (
    id TEXT PRIMARY KEY, family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
    email_key TEXT NOT NULL, email TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL,
    UNIQUE(family, email_key)
  );
  CREATE INDEX IF NOT EXISTS family_invite_expiry ON family_invites(expires);
`);

const invitationLifetime = 7 * 86400000;
const openInvitationLimit = 12;
const invitationWindow = 60 * 60000;
const invitationWindowLimit = 24;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const familyEmailKey = (email) => privateIndex('family invitation email', email);
const terminal = [...terminalOutcomes, 'remote_revoked'].map((status) => "'" + status + "'").join(',');

function problem(message, status) {
  throw Object.assign(new Error(message), { status });
}

function verifiedIdentity(account, at) {
  if (!account?.emailVerified) problem('Melde dich mit bestätigter Konto-E-Mail an.', 401);
  const identity = db.prepare(`
    SELECT a.id,a.email FROM accounts a JOIN account_sessions x ON x.account=a.id
    JOIN account_email_verifications v ON v.account=a.id
    WHERE a.id=? AND a.space=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, account.space, account.sessionHash, at);
  if (!identity) problem('Melde dich erneut an, um deine Familiengruppe zu verwalten.', 401);
  return { id: identity.id, email: unseal(identity.email) };
}

function membership(id) {
  return db.prepare(`
    SELECT m.id,m.family,m.share_summary,f.manager FROM family_members m
    JOIN families f ON f.id=m.family WHERE m.account=?
  `).get(id);
}

function managerMembership(id) {
  const current = membership(id);
  if (current?.manager !== id)
    problem('Für diese Aktion brauchst du eine eigene Familiengruppe.', 403);
  return current;
}

function protectionSummary(person, at) {
  if (person.demo || (person.mode !== 'live' && person.mode !== 'gmail'))
    return { active: false, open: 0, completed: 0 };
  const active = !!person.mandate && !person.paused && (
    person.mode === 'live' ? !!person.signed && pilotExpiry(person.space, true) > at : gmailConnected(person.space)
  );
  const counts = db.prepare(`
    SELECT COUNT(*) AS all_cases,COUNT(CASE WHEN status IN (${terminal}) THEN 1 END) AS completed
    FROM cases WHERE space=?
  `).get(person.space);
  return { active, open: counts.all_cases - counts.completed, completed: counts.completed };
}

function readState(identity, at) {
  const current = membership(identity.id);
  if (!current) return { role: null, summaryShared: false, members: [], invites: [] };
  if (current.manager !== identity.id) {
    const manager = db.prepare(`
      SELECT m.id,a.email FROM family_members m JOIN accounts a ON a.id=m.account
      WHERE m.family=? AND m.account=?
    `).get(current.family, current.manager);
    return {
      role: 'member',
      summaryShared: !!current.share_summary,
      members: manager ? [{ id: manager.id, email: unseal(manager.email), summary: null }] : [],
      invites: [],
    };
  }
  const members = db.prepare(`
    SELECT m.id,m.share_summary,a.email,a.space,s.demo,s.mode,s.mandate,s.paused,
      EXISTS (SELECT 1 FROM authorizations h WHERE h.space=s.id) AS signed
    FROM family_members m JOIN accounts a ON a.id=m.account JOIN spaces s ON s.id=a.space
    WHERE m.family=? AND m.account<>?
  `).all(current.family, identity.id).map((person) => ({
    id: person.id,
    email: unseal(person.email),
    summary: person.share_summary ? protectionSummary(person, at) : null,
  })).sort((a, b) => a.email.localeCompare(b.email));
  const invites = db.prepare(`
    SELECT id,email,expires AS expiresAt FROM family_invites WHERE family=? AND expires>? ORDER BY expires,id
  `).all(current.family, at).map((invite) => ({ ...invite, email: unseal(invite.email) }));
  return { role: 'manager', summaryShared: false, members, invites };
}

function actingFor(account, action, at) {
  return transaction(() => {
    const identity = verifiedIdentity(account, at);
    return action(identity, at);
  });
}

export function familyState(account, at = Date.now()) {
  db.exec('BEGIN');
  try {
    const state = readState(verifiedIdentity(account, at), at);
    db.exec('COMMIT');
    return state;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function createFamily(account, at = Date.now()) {
  return actingFor(account, (identity) => {
    if (membership(identity.id)) problem('Du bist bereits Teil einer Familiengruppe.', 409);
    const family = randomUUID();
    db.prepare('INSERT INTO families(id,manager) VALUES(?,?)').run(family, identity.id);
    db.prepare('INSERT INTO family_members(id,account,family) VALUES(?,?,?)').run(randomUUID(), identity.id, family);
    return readState(identity, at);
  }, at);
}

export function discardExpiredFamilyInvites(at = Date.now()) {
  const limit = 100;
  const removed = db.prepare(`
    DELETE FROM family_invites WHERE rowid IN (
      SELECT rowid FROM family_invites WHERE expires<=? ORDER BY expires LIMIT ?)
  `).run(at, limit);
  return removed.changes === limit;
}

function countInvitationCreation(manager, at) {
  const bucket = privateIndex('account attempt family invitations', manager);
  const changed = db.prepare(`
    INSERT INTO account_limits(key,count,expires) VALUES(@bucket,1,@until)
    ON CONFLICT(key) DO UPDATE SET
      count=CASE WHEN account_limits.expires<=@at THEN 1 ELSE account_limits.count+1 END,
      expires=CASE WHEN account_limits.expires<=@at THEN excluded.expires ELSE account_limits.expires END
    WHERE account_limits.expires<=@at OR account_limits.count<@limit
  `).run({ bucket, at, until: at + invitationWindow, limit: invitationWindowLimit });
  if (!changed.changes)
    problem('Du hast in kurzer Zeit zu viele Einladungen erstellt. Versuche es später erneut.', 429);
}

export function inviteFamilyMember(account, { email: input }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    const email = readAccountEmail(input);
    const alreadyMember = db.prepare(`
      SELECT a.email FROM family_members m JOIN accounts a ON a.id=m.account WHERE m.family=?
    `).all(current.family).some((row) => unseal(row.email) === email);
    if (alreadyMember) problem('Diese E-Mail-Adresse gehört bereits zur Familiengruppe.', 409);
    const emailKey = familyEmailKey(email);
    const { pending, replacing } = db.prepare(`
      SELECT COUNT(*) AS pending, COUNT(*) FILTER (WHERE email_key=?) AS replacing
      FROM family_invites WHERE family=? AND expires>?
    `).get(emailKey, current.family, at);
    if (pending >= openInvitationLimit && !replacing)
      problem(`Es sind bereits ${openInvitationLimit} Einladungen offen. Warte, bis eine angenommen wird oder abläuft. Du kannst auch eine offene Einladung widerrufen.`, 409);
    countInvitationCreation(identity.id, at);
    discardExpiredFamilyInvites(at);
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const expiresAt = at + invitationLifetime;
    db.prepare(`
      INSERT INTO family_invites(id,family,email_key,email,token_hash,expires) VALUES(?,?,?,?,?,?)
      ON CONFLICT(family,email_key) DO UPDATE SET id=excluded.id,email=excluded.email,
        token_hash=excluded.token_hash,expires=excluded.expires
    `).run(id, current.family, emailKey, seal(email), digest(token), expiresAt);
    return { invitation: { id, email, expiresAt, token }, family: readState(identity, at) };
  }, at);
}

function findInvitation(token, email, at) {
  const invite = typeof token === 'string' && tokenFormat.test(token)
    ? db.prepare(`
      SELECT i.id,i.family,i.expires,a.email AS manager_email FROM family_invites i
      JOIN families f ON f.id=i.family JOIN accounts a ON a.id=f.manager
      WHERE i.token_hash=? AND i.email_key=? AND i.expires>?
    `).get(digest(token), familyEmailKey(email), at)
    : null;
  if (!invite) problem('Diese Einladung ist für dieses Konto ungültig oder abgelaufen.', 403);
  return invite;
}

export function previewFamilyInvite(account, { token }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const invite = findInvitation(token, identity.email, at);
    return { email: unseal(invite.manager_email), expiresAt: invite.expires };
  }, at);
}

export function joinFamily(account, { token, shareSummary }, at = Date.now()) {
  return actingFor(account, (identity) => {
    if (membership(identity.id)) problem('Du bist bereits Teil einer Familiengruppe.', 409);
    const invite = findInvitation(token, identity.email, at);
    db.prepare(`
      INSERT INTO family_members(id,account,family,share_summary) VALUES(?,?,?,?)
    `).run(randomUUID(), identity.id, invite.family, +(shareSummary === true));
    db.prepare('DELETE FROM family_invites WHERE id=?').run(invite.id);
    return readState(identity, at);
  }, at);
}

export function setFamilySharing(account, { enabled }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = membership(identity.id);
    if (!current || current.manager === identity.id)
      problem('Nur eingeladene Mitglieder können ihren Schutzstand freigeben.', 403);
    if (typeof enabled !== 'boolean') problem('Gib an, ob dein Schutzstand geteilt werden soll.', 400);
    db.prepare('UPDATE family_members SET share_summary=? WHERE account=?').run(+enabled, identity.id);
    return readState(identity, at);
  }, at);
}

export function removeFamilyMember(account, { memberId }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    if (typeof memberId !== 'string') problem('Familienmitglied nicht gefunden.', 404);
    const changed = db.prepare('DELETE FROM family_members WHERE id=? AND family=? AND account<>?')
      .run(memberId, current.family, identity.id);
    if (!changed.changes) problem('Familienmitglied nicht gefunden.', 404);
    return readState(identity, at);
  }, at);
}

export function revokeFamilyInvite(account, { inviteId }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    if (typeof inviteId !== 'string') problem('Einladung nicht gefunden.', 404);
    const changed = db.prepare('DELETE FROM family_invites WHERE id=? AND family=?').run(inviteId, current.family);
    if (!changed.changes) problem('Einladung nicht gefunden.', 404);
    return readState(identity, at);
  }, at);
}

export function leaveFamily(account, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = membership(identity.id);
    if (!current) problem('Du bist in keiner Familiengruppe.', 404);
    if (current.manager === identity.id) db.prepare('DELETE FROM families WHERE id=?').run(current.family);
    else db.prepare('DELETE FROM family_members WHERE account=?').run(identity.id);
    return readState(identity, at);
  }, at);
}
