import { randomBytes, randomUUID } from 'node:crypto';
import type { ActiveAccount } from './accounts.ts';
import { terminalOutcomes } from './case-outcomes.ts';
import { gmailConnected } from './gmail.ts';
import { automaticProtectionStatus, pilotExpiry } from './pilot.ts';
import { db, digest, privateIndex, transaction, unseal } from './store.ts';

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
`);

transaction(() => {
  const previous = db.prepare('PRAGMA table_info(family_invites)').all();
  if (!previous.some(({ name }) => name === 'applicant')) {
    db.exec(`
      CREATE TABLE family_invites_next (
        id TEXT PRIMARY KEY, family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        token_hash TEXT UNIQUE, legacy_email_key TEXT, expires INTEGER NOT NULL,
        applicant TEXT UNIQUE REFERENCES accounts(id) ON DELETE CASCADE, requested_at INTEGER,
        share_summary INTEGER NOT NULL DEFAULT 0 CHECK(share_summary IN (0,1)),
        CHECK ((applicant IS NULL AND token_hash IS NOT NULL AND requested_at IS NULL AND share_summary=0) OR
          (applicant IS NOT NULL AND token_hash IS NULL AND requested_at IS NOT NULL AND legacy_email_key IS NULL))
      );
    `);
    if (previous.length) {
      // The private index is enough to honor existing address-bound links until their original expiry.
      db.prepare(`INSERT INTO family_invites_next(id,family,token_hash,legacy_email_key,expires)
        SELECT id,family,token_hash,email_key,expires FROM family_invites WHERE expires>?`).run(Date.now());
      db.exec('DROP TABLE family_invites');
    }
    db.exec('ALTER TABLE family_invites_next RENAME TO family_invites');
  }
  db.exec(`CREATE INDEX IF NOT EXISTS family_invite_expiry ON family_invites(expires);
    CREATE INDEX IF NOT EXISTS family_invites_group ON family_invites(family,expires)`);
});

const invitationLifetime = 7 * 86400000;
const openInvitationLimit = 12;
const invitationWindow = 60 * 60000;
const invitationWindowLimit = 24;
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const familyEmailKey = (email: string) => privateIndex('family invitation email', email);
const terminal = [...terminalOutcomes, 'remote_revoked'].map((status) => "'" + status + "'").join(',');

type Session = ActiveAccount | null | undefined;
type FamilyIdentity = Pick<ActiveAccount, 'id' | 'email'>;
type SharingFlag = 0 | 1;

interface MembershipRow {
  id: string;
  family: string;
  manager: string;
  share_summary: SharingFlag;
}

interface ProtectionRow {
  space: string;
  demo: number;
  mode: string;
  mandate: number | null;
  paused: number | null;
  signed: number;
}

interface ProtectionSummary {
  active: boolean;
  open: number;
  completed: number;
}

type FamilyInvite = { id: string; expiresAt: number } & (
  | { requested: true; requestedAt: number; requestEmail: string }
  | { requested?: never }
);

type PrivateFamilyState = { summaryShared: false; members: []; invites: [] };

export type FamilyState =
  | (PrivateFamilyState & { role: null })
  | (PrivateFamilyState & { role: 'applicant'; expiresAt: number })
  | { role: 'member'; summaryShared: boolean; members: (FamilyIdentity & { summary: null })[]; invites: [] }
  | { role: 'manager'; summaryShared: false; members: (FamilyIdentity & { summary: ProtectionSummary | null })[]; invites: FamilyInvite[] };

function problem(message: string, status: number): never {
  throw Object.assign(new Error(message), { status });
}

function verifiedIdentity(account: Session, at: number): FamilyIdentity {
  if (!account?.emailVerified) problem('Melde dich mit bestätigter Konto-E-Mail an.', 401);
  const identity = db.prepare(`
    SELECT a.id,a.email FROM accounts a JOIN account_sessions x ON x.account=a.id
    JOIN account_email_verifications v ON v.account=a.id
    WHERE a.id=? AND a.space=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, account.space, account.sessionHash, at) as FamilyIdentity | undefined;
  if (!identity) problem('Melde dich erneut an, um deine Familiengruppe zu verwalten.', 401);
  return { id: identity.id, email: unseal<string>(identity.email) };
}

function membership(id: string) {
  return db.prepare(`
    SELECT m.id,m.family,m.share_summary,f.manager FROM family_members m
    JOIN families f ON f.id=m.family WHERE m.account=?
  `).get(id) as MembershipRow | undefined;
}

function managerMembership(id: string) {
  const current = membership(id);
  if (current?.manager !== id)
    problem('Für diese Aktion brauchst du eine eigene Familiengruppe.', 403);
  return current;
}

function protectionSummary(person: ProtectionRow, at: number): ProtectionSummary {
  if (person.demo || (person.mode !== 'live' && person.mode !== 'gmail'))
    return { active: false, open: 0, completed: 0 };
  const counts = db.prepare(`
    SELECT COUNT(*) AS all_cases,COUNT(CASE WHEN status IN (${terminal}) THEN 1 END) AS completed
    FROM cases WHERE space=?
  `).get(person.space) as { all_cases: number; completed: number };
  const active = counts.all_cases > 0 && !!person.mandate && !person.paused && (
    person.mode === 'live' ? !!person.signed && (pilotExpiry(person.space, true) ?? 0) > at &&
      !automaticProtectionStatus(person.space, true, at).automaticDeliveryUnavailable : gmailConnected(person.space)
  );
  return { active, open: counts.all_cases - counts.completed, completed: counts.completed };
}

function readState(identity: FamilyIdentity, at: number): FamilyState {
  const current = membership(identity.id);
  if (!current) {
    const request = db.prepare('SELECT expires AS expiresAt FROM family_invites WHERE applicant=? AND expires>?')
      .get(identity.id, at) as { expiresAt: number } | undefined;
    const empty: PrivateFamilyState = { summaryShared: false, members: [], invites: [] };
    return request ? { role: 'applicant', ...empty, expiresAt: request.expiresAt } : { role: null, ...empty };
  }
  if (current.manager !== identity.id) {
    const manager = db.prepare(`
      SELECT m.id,a.email FROM family_members m JOIN accounts a ON a.id=m.account
      WHERE m.family=? AND m.account=?
    `).get(current.family, current.manager) as FamilyIdentity | undefined;
    return {
      role: 'member',
      summaryShared: !!current.share_summary,
      members: manager ? [{ id: manager.id, email: unseal<string>(manager.email), summary: null }] : [],
      invites: [],
    };
  }
  const memberRows = db.prepare(`
    SELECT m.id,m.share_summary,a.email,a.space,s.demo,s.mode,s.mandate,s.paused,
      EXISTS (SELECT 1 FROM authorizations h WHERE h.space=s.id) AS signed
    FROM family_members m JOIN accounts a ON a.id=m.account JOIN spaces s ON s.id=a.space
    WHERE m.family=? AND m.account<>?
  `).all(current.family, identity.id) as unknown as (ProtectionRow & FamilyIdentity & { share_summary: SharingFlag })[];
  const members = memberRows.map((person) => ({
    id: person.id,
    email: unseal<string>(person.email),
    summary: person.share_summary ? protectionSummary(person, at) : null,
  })).sort((a, b) => a.email.localeCompare(b.email));
  const inviteRows = db.prepare(`
    SELECT i.id,i.expires AS expiresAt,i.requested_at AS requestedAt,a.email
    FROM family_invites i LEFT JOIN accounts a ON a.id=i.applicant
    WHERE i.family=? AND i.expires>? ORDER BY i.expires,i.id
  `).all(current.family, at) as unknown as ({ id: string; expiresAt: number } & (
    { requestedAt: null; email: null } | { requestedAt: number; email: string }
  ))[];
  const invites = inviteRows.map(({ id, expiresAt, requestedAt, email }): FamilyInvite => requestedAt === null
    ? { id, expiresAt }
    : { id, expiresAt, requested: true, requestedAt, requestEmail: unseal<string>(email) });
  return { role: 'manager', summaryShared: false, members, invites };
}

function actingFor<Result>(account: Session, action: (identity: FamilyIdentity, at: number) => Result, at: number): Result {
  return transaction(() => {
    const identity = verifiedIdentity(account, at);
    return action(identity, at);
  });
}

export function familyState(account: Session, at = Date.now()) {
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

export function createFamily(account: Session, at = Date.now()) {
  return actingFor(account, (identity) => {
    if (membership(identity.id)) problem('Du bist bereits Teil einer Familiengruppe.', 409);
    if (db.prepare('SELECT 1 FROM family_invites WHERE applicant=? AND expires>?').get(identity.id, at))
      problem('Ziehe zuerst deine offene Beitrittsanfrage zurück.', 409);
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

function countInvitationCreation(manager: string, at: number) {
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

export function inviteFamilyMember(account: Session, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    const { pending } = db.prepare(`
      SELECT COUNT(*) AS pending
      FROM family_invites WHERE family=? AND expires>?
    `).get(current.family, at) as { pending: number };
    if (pending >= openInvitationLimit)
      problem(`Es sind bereits ${openInvitationLimit} Einladungen offen. Warte, bis eine angenommen wird oder abläuft. Du kannst auch eine offene Einladung widerrufen.`, 409);
    countInvitationCreation(identity.id, at);
    discardExpiredFamilyInvites(at);
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const expiresAt = at + invitationLifetime;
    db.prepare(`
      INSERT INTO family_invites(id,family,token_hash,expires) VALUES(?,?,?,?)
    `).run(id, current.family, digest(token), expiresAt);
    return { invitation: { id, expiresAt, token }, family: readState(identity, at) };
  }, at);
}

function findInvitation(token: unknown, email: string, at: number) {
  const invite = typeof token === 'string' && tokenFormat.test(token)
    ? db.prepare(`
      SELECT id,family,expires FROM family_invites WHERE token_hash=? AND expires>?
      AND (legacy_email_key IS NULL OR legacy_email_key=?)
    `).get(digest(token), at, familyEmailKey(email)) as { id: string; family: string; expires: number } | undefined
    : null;
  if (!invite) problem('Diese Einladung ist für dieses Konto ungültig oder abgelaufen.', 403);
  return invite;
}

export function previewFamilyInvite(account: Session, { token }: { token?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const invite = findInvitation(token, identity.email, at);
    return { expiresAt: invite.expires };
  }, at);
}

export function joinFamily(account: Session, { token, shareSummary }: { token?: unknown; shareSummary?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    if (membership(identity.id)) problem('Du bist bereits Teil einer Familiengruppe.', 409);
    db.prepare('DELETE FROM family_invites WHERE applicant=? AND expires<=?').run(identity.id, at);
    if (db.prepare('SELECT 1 FROM family_invites WHERE applicant=?').get(identity.id))
      problem('Du hast bereits eine offene Beitrittsanfrage.', 409);
    const invite = findInvitation(token, identity.email, at);
    db.prepare(`UPDATE family_invites SET token_hash=NULL,legacy_email_key=NULL,applicant=?,requested_at=?,share_summary=?
      WHERE id=?`).run(identity.id, at, +(shareSummary === true), invite.id);
    return readState(identity, at);
  }, at);
}

export function approveFamilyRequest(account: Session, { inviteId }: { inviteId?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    if (typeof inviteId !== 'string') problem('Diese Beitrittsanfrage ist nicht mehr verfügbar.', 404);
    const request = db.prepare(`
      SELECT i.applicant,i.share_summary FROM family_invites i JOIN account_email_verifications v ON v.account=i.applicant
      WHERE i.id=? AND i.family=? AND i.expires>?
    `).get(inviteId, current.family, at) as { applicant: string; share_summary: SharingFlag } | undefined;
    if (!request) problem('Diese Beitrittsanfrage ist nicht mehr verfügbar.', 404);
    if (membership(request.applicant)) problem('Dieses Konto gehört bereits zu einer Familiengruppe.', 409);
    db.prepare(`
      INSERT INTO family_members(id,account,family,share_summary) VALUES(?,?,?,?)
    `).run(randomUUID(), request.applicant, current.family, request.share_summary);
    db.prepare('DELETE FROM family_invites WHERE id=?').run(inviteId);
    return readState(identity, at);
  }, at);
}

export function cancelFamilyRequest(account: Session, at = Date.now()) {
  return actingFor(account, (identity) => {
    db.prepare('DELETE FROM family_invites WHERE applicant=?').run(identity.id);
    return readState(identity, at);
  }, at);
}

export function setFamilySharing(account: Session, { enabled }: { enabled?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = membership(identity.id);
    if (!current || current.manager === identity.id)
      problem('Nur eingeladene Mitglieder können ihren Schutzstand freigeben.', 403);
    if (typeof enabled !== 'boolean') problem('Gib an, ob dein Schutzstand geteilt werden soll.', 400);
    db.prepare('UPDATE family_members SET share_summary=? WHERE account=?').run(+enabled, identity.id);
    return readState(identity, at);
  }, at);
}

export function removeFamilyMember(account: Session, { memberId }: { memberId?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    if (typeof memberId !== 'string') problem('Familienmitglied nicht gefunden.', 404);
    const changed = db.prepare('DELETE FROM family_members WHERE id=? AND family=? AND account<>?')
      .run(memberId, current.family, identity.id);
    if (!changed.changes) problem('Familienmitglied nicht gefunden.', 404);
    return readState(identity, at);
  }, at);
}

export function revokeFamilyInvite(account: Session, { inviteId }: { inviteId?: unknown }, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = managerMembership(identity.id);
    if (typeof inviteId !== 'string') problem('Einladung nicht gefunden.', 404);
    const changed = db.prepare('DELETE FROM family_invites WHERE id=? AND family=?').run(inviteId, current.family);
    if (!changed.changes) problem('Einladung nicht gefunden.', 404);
    return readState(identity, at);
  }, at);
}

export function leaveFamily(account: Session, at = Date.now()) {
  return actingFor(account, (identity) => {
    const current = membership(identity.id);
    if (!current) problem('Du bist in keiner Familiengruppe.', 404);
    if (current.manager === identity.id) db.prepare('DELETE FROM families WHERE id=?').run(current.family);
    else db.prepare('DELETE FROM family_members WHERE account=?').run(identity.id);
    return readState(identity, at);
  }, at);
}
