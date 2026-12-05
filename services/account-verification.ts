import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { db, digest, privateIndex, seal, transaction, unseal } from './store.ts';
import type { AccountLocale, AuthErrorCode } from '../src/account/copy.ts';

export type SignupVerification = {
  kind: 'signup';
  email: string;
  verifier: string;
  guestHash: string | null;
  locale?: AccountLocale;
};

type LoginVerification = { kind: 'login'; id: string; email: string; verifier: string; locale?: AccountLocale };
type LinkedEmailVerification = { kind: 'linked-email'; email: string; professional: boolean; locale?: AccountLocale };
type AccountVerification = SignupVerification | LoginVerification;
type VerificationIntent = AccountVerification | LinkedEmailVerification;
type VerificationOwner = { sessionHash: string; space: string };

type StoredIntent = {
  browser_hash: string;
  intent: string;
  code_hash: string;
  expires: number;
  resend_at: number;
  sends: number;
  attempts: number;
  stage: string;
};

const minute = 60000;
const maxAttempts = 5;
const maxSends = 3;
export const verificationSeconds = 15 * 60;
const browserFormat = /^[A-Za-z0-9_-]{43}$/;
const codeFormat = /^\d{8}$/;
const senderFormat = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const hashCode = (browserHash: string, code: string) => privateIndex('account verification code ' + browserHash, code);
const newCode = () => String(randomInt(100000000)).padStart(8, '0');

function verificationError(code: AuthErrorCode, message: string, status: number) {
  return Object.assign(new Error(message), { code, status });
}
const invalid = () => verificationError('auth_invalid_verification_code',
  'Der Bestätigungscode ist ungültig oder abgelaufen. Prüfe den Code in der aktuellen E-Mail oder starte eine neue Bestätigung.', 403);

export function verificationSender() {
  const from = process.env.PRIVACY_ACCOUNT_FROM;
  const key = process.env.PRIVACY_ACCOUNT_RESEND_KEY;
  return validSender(from) && typeof key === 'string' && /^[\x21-\x7e]{8,512}$/.test(key)
    ? { from, key }
    : null;
}
const validSender = (from: unknown): from is string => typeof from === 'string' && from.length <= 200 && senderFormat.test(from);
export function verificationAvailable() {
  return !!verificationSender() || (process.env.PRIVACY_DEPLOYMENT === 'production' &&
    process.env.PRIVACY_ACCOUNT_MAIL_WORKER === '1' && validSender(process.env.PRIVACY_ACCOUNT_FROM));
}
export function requireVerificationSender() {
  const from = process.env.PRIVACY_ACCOUNT_FROM;
  if (!validSender(from) || !verificationAvailable())
    throw verificationError('auth_verification_unavailable',
      'Die E-Mail-Bestätigung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.', 503);
  return { from };
}
export function discardExpiredVerifications(at = Date.now()) {
  const limit = 100;
  const removed = db.prepare(`
    DELETE FROM account_verification_intents WHERE rowid IN (
      SELECT rowid FROM account_verification_intents WHERE expires<=? ORDER BY expires LIMIT ?)
  `).run(at, limit);
  return removed.changes === limit;
}
function browserKey(browser: unknown) {
  return typeof browser === 'string' && browserFormat.test(browser) ? digest(browser) : null;
}
function currentIntent(browser: unknown, at: number, owner?: VerificationOwner) {
  const key = browserKey(browser);
  return key
    ? db.prepare(`
      SELECT * FROM account_verification_intents WHERE browser_hash=? AND expires>?
      AND owner_session IS ? AND owner_space IS ?
    `).get(key, at, owner?.sessionHash ?? null, owner?.space ?? null) as StoredIntent | undefined
    : null;
}
function publicState(row: StoredIntent, at: number) {
  const { email } = unseal<VerificationIntent>(row.intent);
  const separator = email.lastIndexOf('@');
  const delivery = row.stage === 'accepted' ? 'accepted' : row.stage === 'failed' ? 'failed' : 'queued';
  return {
    email: email.slice(0, 1) + '•••' + email.slice(separator),
    expiresAt: row.expires,
    resendAt: row.resend_at,
    canResend:
      row.sends < maxSends && row.expires - at > minute && ['accepted', 'failed'].includes(row.stage),
    delivery,
  };
}
export function verificationState(browser: unknown, at = Date.now(), owner?: VerificationOwner) {
  const row = currentIntent(browser, at, owner);
  return row ? publicState(row, at) : null;
}
function nextMail(intent: VerificationIntent, from: string, browserHash: string, previousHash: string | null = null) {
  const { email, locale } = intent;
  let code, hash;
  do {
    code = newCode();
    hash = hashCode(browserHash, code);
  } while (hash === previousHash);
  return {
    hash,
    id: randomUUID(),
    contents: seal({ from, email, code, locale, ...(intent.kind === 'linked-email' ? { workEmail: true } : {}) }),
  };
}
export function beginVerification(intent: VerificationIntent, previous: unknown, at = Date.now(), owner?: VerificationOwner) {
  const { from } = requireVerificationSender();
  const browser = randomBytes(32).toString('base64url');
  const key = digest(browser);
  const next = nextMail(intent, from, key);
  transaction(() => {
    discardExpiredVerifications(at);
    const prior = browserKey(previous);
    if (owner)
      db.prepare('DELETE FROM account_verification_intents WHERE owner_session=?').run(owner.sessionHash);
    else if (prior)
      db.prepare('DELETE FROM account_verification_intents WHERE browser_hash=? AND owner_session IS NULL').run(prior);
    db.prepare(
      `INSERT INTO account_verification_intents
       (browser_hash,intent,code_hash,expires,resend_at,delivery_id,stage,mail,next_at,owner_session,owner_space)
       VALUES (?,?,?,?,?,?,'queued',?,?,?,?)`,
    ).run(
      key,
      seal(intent),
      next.hash,
      at + verificationSeconds * 1000,
      at + minute,
      next.id,
      next.contents,
      at,
      owner?.sessionHash ?? null,
      owner?.space ?? null,
    );
  });
  return { browser, verification: verificationState(browser, at, owner) };
}
export function resendVerification(browser: unknown, at = Date.now(), owner?: VerificationOwner) {
  const { from } = requireVerificationSender();
  return transaction(() => {
    const row = currentIntent(browser, at, owner);
    if (!row) throw invalid();
    if (row.resend_at > at || !publicState(row, at).canResend)
      throw verificationError('auth_verification_resend_limited',
        'Ein neuer Code kann gerade nicht gesendet werden. Warte auf die aktuelle E-Mail oder starte die Bestätigung erneut.', 429);
    const intent = unseal<VerificationIntent>(row.intent);
    const next = nextMail(intent, from, row.browser_hash, row.code_hash);
    db.prepare(
      `UPDATE account_verification_intents SET code_hash=?,resend_at=?,sends=sends+1,delivery_id=?,
       stage='queued',mail=?,next_at=?,tries=0,lease=NULL,lease_until=0 WHERE browser_hash=?`,
    ).run(next.hash, at + minute, next.id, next.contents, at, row.browser_hash);
    return verificationState(browser, at, owner);
  });
}
export function completeVerification<T>(
  browser: unknown,
  code: unknown,
  activate: (intent: VerificationIntent) => T,
  at = Date.now(),
  owner?: VerificationOwner,
): T {
  if (typeof code !== 'string' || !codeFormat.test(code)) throw invalid();
  const result = transaction(() => {
    const row = currentIntent(browser, at, owner);
    if (!row) return { error: invalid() };
    const supplied = Buffer.from(hashCode(row.browser_hash, code), 'hex');
    if (!timingSafeEqual(supplied, Buffer.from(row.code_hash, 'hex'))) {
      if (row.attempts + 1 >= maxAttempts)
        db.prepare('DELETE FROM account_verification_intents WHERE browser_hash=?').run(row.browser_hash);
      else
        db.prepare('UPDATE account_verification_intents SET attempts=attempts+1 WHERE browser_hash=?').run(
          row.browser_hash,
        );
      return { error: invalid() };
    }
    db.prepare('DELETE FROM account_verification_intents WHERE browser_hash=?').run(row.browser_hash);
    try {
      return { token: activate(unseal<VerificationIntent>(row.intent)) };
    } catch (error) {
      if (error instanceof Error && 'status' in error && (error.status === 409 || error.status === 401)) return { error };
      throw error;
    }
  });
  if ('error' in result && result.error) throw result.error;
  return result.token;
}
