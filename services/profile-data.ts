import { beginVerification, completeVerification, resendVerification, verificationState } from './account-verification.ts';
import { limitAccountOperation, readAccountEmail } from './accounts.ts';
import type { ActiveAccount } from './accounts.ts';
import { randomUUID } from 'node:crypto';
import { db, log, now, privateIndex, seal, transaction, unseal } from './store.ts';
import { requestProfileRetry } from './identifier-rounds.ts';
import { normalizeAdvertisingId } from './advertising-id.ts';
import type { AdvertisingId, Profile } from './engine-types.ts';
import { normalizePhone, samePhoneTarget } from './phone.ts';

type Session = ActiveAccount | null | undefined;
type ProfileValueData =
  | { kind: 'email' | 'address' | 'phone'; value: string }
  | ({ kind: 'advertisingId' } & AdvertisingId);
type ProfileValueKind = ProfileValueData['kind'];
type ProfileValue = ProfileValueData & { id: string; professional: boolean };
type ProfileValueRow = { id: string; kind: ProfileValueKind; value: string; professional: 0 | 1 };
type LegacyValue =
  | { id: 'legacy-address'; kind: 'address'; value: string }
  | { id: 'legacy-phone'; kind: 'phone'; value: string };

interface ProfileDataState {
  items: (ProfileValue | LegacyValue)[];
  verification: ReturnType<typeof verificationState>;
  primaryEmail: string;
  primaryProfessional: boolean;
}

function problem(message: string, status: number): never {
  throw Object.assign(new Error(message), { status });
}

function requireProfileOwner(account: Session, at = Date.now()): asserts account is ActiveAccount {
  if (!account?.emailVerified) problem('Melde dich mit einer bestätigten Konto-E-Mail an.', 401);
  const workspace = db.prepare(`
    SELECT 1 FROM accounts a JOIN spaces s ON s.id=a.space JOIN account_sessions x ON x.account=a.id
    WHERE a.id=? AND s.id=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, account.space, account.sessionHash, at);
  if (!workspace) problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
}

function readAdvertisingId(raw: unknown): AdvertisingId {
  if (!raw || typeof raw !== 'object' || !('platform' in raw) ||
      (raw.platform !== 'ios' && raw.platform !== 'android'))
    problem('Gib an, ob die Werbe-ID zu iOS oder Android gehört.', 400);
  return {
    value: normalizeAdvertisingId('value' in raw ? raw.value : undefined),
    platform: raw.platform,
  };
}

export function profileValues(space: string): ProfileValue[] {
  const rows = db.prepare(`
    SELECT id,kind,value,professional FROM profile_values WHERE space=? ORDER BY created_at,id
  `).all(space) as unknown as ProfileValueRow[];
  return rows.map(({ id, kind, value, professional }) => kind === 'advertisingId'
    ? { id, kind, ...readAdvertisingId(unseal<unknown>(value)), professional: false }
    : { id, kind, value: unseal<string>(value), professional: !!professional });
}
export function linkedProfessionalCount(space: string) {
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM profile_values WHERE space=? AND kind='email' AND professional=1")
    .get(space) as { count: number };
  return count;
}

export function withProfileData(space: string, profile: Profile): Profile & { linkedAdvertisingIds: AdvertisingId[] } {
  const values = profileValues(space);
  return {
    ...profile,
    linkedEmails: values.filter(({ kind }) => kind === 'email').map(({ value }) => value),
    linkedWorkEmails: values.filter(({ kind, professional }) => kind === 'email' && professional)
      .map(({ value }) => value),
    linkedAddresses: values.filter(({ kind }) => kind === 'address').map(({ value }) => value),
    linkedPhones: values.filter(({ kind }) => kind === 'phone').map(({ value }) => value),
    linkedAdvertisingIds: values.filter((item) => item.kind === 'advertisingId')
      .map(({ value, platform }) => ({ value, platform })),
  };
}

function loadProfile(space: string): Profile | null {
  const saved = db.prepare('SELECT profile FROM spaces WHERE id=?').get(space) as { profile: string | null } | undefined;
  return saved?.profile ? unseal<Profile>(saved.profile) : null;
}

export function profileDataState(account: Session, browser?: string | null, at = Date.now()): ProfileDataState {
  requireProfileOwner(account, at);
  const base = loadProfile(account.space);
  const items: ProfileDataState['items'] = profileValues(account.space);
  if (base?.address && !items.some(({ kind, value }) => kind === 'address' && value === base.address))
    items.unshift({ id: 'legacy-address', kind: 'address', value: base.address });
  if (base?.phone && !items.some(({ kind, value }) => kind === 'phone' && value === base.phone))
    items.unshift({ id: 'legacy-phone', kind: 'phone', value: base.phone });
  return {
    items,
    verification: verificationState(browser, at, account),
    primaryEmail: account.email,
    primaryProfessional: base?.workEmail ?? false,
  };
}

function lookup(space: string, kind: ProfileValueKind, value: string) {
  return privateIndex('profile data ' + space + ':' + kind, value);
}

export function linkedPhoneExists(space: string, canonical: string) {
  const rows = db.prepare("SELECT value FROM profile_values WHERE space=? AND kind='phone'").iterate(space);
  for (const { value } of rows) {
    if (typeof value === 'string' && samePhoneTarget(unseal<string>(value), canonical)) return true;
  }
  return false;
}

function remember(space: string, item: ProfileValueData, professional = false) {
  const { kind, value } = item;
  const key = lookup(space, kind, value);
  const stored = kind === 'advertisingId' ? { value, platform: item.platform } : value;
  const inserted = db.prepare(`
    INSERT INTO profile_values(id,space,kind,lookup,value,professional,created_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(space,kind,lookup) DO NOTHING
  `).run(randomUUID(), space, kind, key, seal(stored), +professional, now());
  if (!inserted.changes && kind === 'advertisingId') {
    const existing = db.prepare('SELECT value FROM profile_values WHERE space=? AND kind=? AND lookup=?')
      .get(space, kind, key)?.value;
    if (typeof existing !== 'string' ||
        readAdvertisingId(unseal<unknown>(existing)).platform !== item.platform)
      problem('Diese Werbe-ID ist bereits für ein anderes Betriebssystem hinterlegt.', 409);
  }
  if (inserted.changes) {
    log(space, null, 'profile', {
      email: 'Eine weitere E-Mail-Adresse wurde bestätigt und verknüpft.',
      address: 'Eine Anschrift wurde im Schutzprofil ergänzt.',
      phone: 'Eine Telefonnummer wurde im Schutzprofil ergänzt.',
      advertisingId: 'Eine Werbe-ID wurde im Schutzprofil ergänzt.',
    }[kind]);
    requestProfileRetry(space);
  }
}

export function beginLinkedEmail(account: Session, value: unknown, professional: unknown, at = Date.now()) {
  requireProfileOwner(account, at);
  const email = readAccountEmail(value);
  if (email === account.email)
    problem('Diese Adresse gehört bereits zu deinem Konto.', 400);
  if (db.prepare("SELECT 1 FROM profile_values WHERE space=? AND kind='email' AND lookup=?")
    .get(account.space, lookup(account.space, 'email', email)))
    return profileDataState(account);
  limitAccountOperation('work-email-global', 'all', 30, 60000);
  limitAccountOperation('work-email-account', account.id, 4);
  limitAccountOperation('work-email-destination', email, 4);
  return beginVerification({ kind: 'linked-email', email, professional: professional === true }, null, at, account);
}

export function resendLinkedEmail(account: Session, browser: string | null | undefined, at = Date.now()) {
  requireProfileOwner(account, at);
  return { verification: resendVerification(browser, at, account) };
}

export function verifyLinkedEmail(account: Session, browser: string | null | undefined, code: unknown, at = Date.now()) {
  requireProfileOwner(account, at);
  completeVerification(browser, code, (intent) => {
    requireProfileOwner(account, at);
    if (intent.kind !== 'linked-email') problem('Dieser Bestätigungscode gehört zu einer anderen Aktion.', 403);
    remember(account.space, { kind: 'email', value: intent.email }, intent.professional);
  }, at, account);
  return profileDataState(account);
}

function readProfileValue(kind: unknown, raw: unknown, explicitCountry?: unknown, residence?: string): ProfileValueData {
  if (kind === 'advertisingId') return { kind, ...readAdvertisingId(raw) };
  if (kind === 'phone') return { kind, value: normalizePhone(raw, explicitCountry, residence) };
  if (kind === 'address') {
    const value = typeof raw === 'string' && !/[\x00-\x1f\x7f]/.test(raw) ? raw.trim() : '';
    if (!value || value.length > 240) problem('Gib eine vollständige Anschrift ein.', 400);
    return { kind, value };
  }
  problem('Diese Angabe kann nicht ergänzt werden.', 400);
}

export function addProfileData(account: Session, kind: unknown, raw: unknown, country?: unknown) {
  requireProfileOwner(account);
  transaction(() => {
    requireProfileOwner(account);
    const profile = kind === 'phone' ? loadProfile(account.space) : null;
    const item = readProfileValue(kind, raw, country, profile?.country);
    if (item.kind === 'phone' && ((profile?.phone && samePhoneTarget(profile.phone, item.value)) ||
        linkedPhoneExists(account.space, item.value))) return;
    remember(account.space, item);
  });
  return profileDataState(account);
}

export function removeProfileData(account: Session, id: unknown) {
  requireProfileOwner(account);
  if (typeof id !== 'string' || !/^(?:[a-f0-9-]{36}|legacy-address|legacy-phone)$/.test(id))
    problem('Gib an, welche Angabe entfernt werden soll.', 400);
  transaction(() => {
    requireProfileOwner(account);
    const item = db.prepare('DELETE FROM profile_values WHERE id=? AND space=? RETURNING kind,value')
      .get(id, account.space) as Pick<ProfileValueRow, 'kind' | 'value'> | undefined;
    const field = id === 'legacy-address' || item?.kind === 'address' ? 'address'
      : id === 'legacy-phone' || item?.kind === 'phone' ? 'phone' : null;
    const profile = field === null ? null : loadProfile(account.space);
    const removesBaseValue = field !== null && profile !== null && !!profile[field] &&
      (!item || unseal<string>(item.value) === profile[field]);
    if (removesBaseValue) {
      profile[field] = '';
      db.prepare('UPDATE spaces SET profile=? WHERE id=?').run(seal(profile), account.space);
    }
    if (item || removesBaseValue) log(account.space, null, 'profile', 'Eine Angabe wurde aus dem Schutzprofil entfernt.');
    if (item?.kind === 'advertisingId') requestProfileRetry(account.space);
  });
  return profileDataState(account);
}
