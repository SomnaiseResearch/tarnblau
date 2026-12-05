import { beginVerification, completeVerification, resendVerification, verificationState } from './account-verification.js';
import { limitAccountOperation, readAccountEmail } from './accounts.js';
import { randomUUID } from 'node:crypto';
import { db, log, now, privateIndex, seal, transaction, unseal } from './store.js';
import { requestProfileRetry } from './identifier-rounds.js';

function problem(message, status) {
  throw Object.assign(new Error(message), { status });
}

function requireProfileOwner(account, at = Date.now()) {
  if (!account?.emailVerified) problem('Melde dich mit einer bestätigten Konto-E-Mail an.', 401);
  const workspace = db.prepare(`
    SELECT 1 FROM accounts a JOIN spaces s ON s.id=a.space JOIN account_sessions x ON x.account=a.id
    WHERE a.id=? AND s.id=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, account.space, account.sessionHash, at);
  if (!workspace) problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
}

export function profileValues(space) {
  return db.prepare(`
    SELECT id,kind,value,professional FROM profile_values WHERE space=? ORDER BY created_at,id
  `).all(space).map(({ id, kind, value, professional }) => ({
    id, kind, value: unseal(value), professional: !!professional,
  }));
}
export function linkedProfessionalCount(space) {
  return db.prepare("SELECT COUNT(*) AS count FROM profile_values WHERE space=? AND kind='email' AND professional=1")
    .get(space).count;
}

export function withProfileData(space, profile) {
  const values = profileValues(space);
  return {
    ...profile,
    linkedEmails: values.filter(({ kind }) => kind === 'email').map(({ value }) => value),
    linkedWorkEmails: values.filter(({ kind, professional }) => kind === 'email' && professional)
      .map(({ value }) => value),
    linkedAddresses: values.filter(({ kind }) => kind === 'address').map(({ value }) => value),
    linkedPhones: values.filter(({ kind }) => kind === 'phone').map(({ value }) => value),
  };
}

export function profileDataState(account, browser, at = Date.now()) {
  requireProfileOwner(account, at);
  const profile = db.prepare('SELECT profile FROM spaces WHERE id=?').get(account.space)?.profile;
  const base = profile && unseal(profile);
  const items = profileValues(account.space);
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

function lookup(space, kind, value) {
  return privateIndex('profile data ' + space + ':' + kind, value);
}
function remember(space, kind, value, professional) {
  const inserted = db.prepare(`
    INSERT INTO profile_values(id,space,kind,lookup,value,professional,created_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(space,kind,lookup) DO NOTHING
  `).run(randomUUID(), space, kind, lookup(space, kind, value), seal(value), +professional, now());
  if (inserted.changes) {
    log(space, null, 'profile', {
      email: 'Eine weitere E-Mail-Adresse wurde bestätigt und verknüpft.',
      address: 'Eine Anschrift wurde im Schutzprofil ergänzt.',
      phone: 'Eine Telefonnummer wurde im Schutzprofil ergänzt.',
    }[kind]);
    requestProfileRetry(space);
  }
}

export function beginLinkedEmail(account, value, professional, at = Date.now()) {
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

export function resendLinkedEmail(account, browser, at = Date.now()) {
  requireProfileOwner(account, at);
  return { verification: resendVerification(browser, at, account) };
}

export function verifyLinkedEmail(account, browser, code, at = Date.now()) {
  requireProfileOwner(account, at);
  completeVerification(browser, code, (intent) => {
    requireProfileOwner(account, at);
    remember(account.space, 'email', intent.email, intent.professional);
  }, at, account);
  return profileDataState(account);
}

export function addProfileData(account, kind, raw) {
  requireProfileOwner(account);
  const value = typeof raw === 'string' && !/[\x00-\x1f\x7f]/.test(raw) ? raw.trim() : '';
  let normalized = value;
  if (kind === 'address') {
    if (!value || value.length > 240) problem('Gib eine vollständige Anschrift ein.', 400);
  } else if (kind === 'phone') {
    normalized = value.replace(/[ ()-]/g, '');
    if (!/^\+[1-9]\d{6,14}$/.test(normalized)) problem('Gib die Telefonnummer mit Ländervorwahl ein.', 400);
  } else problem('Diese Angabe kann nicht ergänzt werden.', 400);
  transaction(() => {
    requireProfileOwner(account);
    remember(account.space, kind, normalized, false);
  });
  return profileDataState(account);
}

export function removeProfileData(account, id) {
  requireProfileOwner(account);
  if (typeof id !== 'string' || !/^(?:[a-f0-9-]{36}|legacy-address|legacy-phone)$/.test(id))
    problem('Gib an, welche Angabe entfernt werden soll.', 400);
  transaction(() => {
    requireProfileOwner(account);
    const saved = db.prepare('SELECT profile FROM spaces WHERE id=?').get(account.space)?.profile;
    const profile = saved && unseal(saved);
    const item = db.prepare('DELETE FROM profile_values WHERE id=? AND space=? RETURNING kind,value')
      .get(id, account.space);
    const field = id === 'legacy-address' || item?.kind === 'address' ? 'address'
      : id === 'legacy-phone' || item?.kind === 'phone' ? 'phone' : null;
    const removesBaseValue = field && profile?.[field] && (!item || unseal(item.value) === profile[field]);
    if (removesBaseValue) {
      profile[field] = '';
      db.prepare('UPDATE spaces SET profile=? WHERE id=?').run(seal(profile), account.space);
    }
    if (item || removesBaseValue) log(account.space, null, 'profile', 'Eine Angabe wurde aus dem Schutzprofil entfernt.');
  });
  return profileDataState(account);
}
