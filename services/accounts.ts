import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { db, digest, log, now, privateIndex, seal, transaction, unseal } from './store.ts';
import { replaceRecoveryCodeInTransaction } from './recovery.ts';
import {
  beginVerification,
  completeVerification,
  requireVerificationSender,
} from './account-verification.ts';
import type { SignupVerification } from './account-verification.ts';
import type { AccountLocale, AuthErrorCode } from '../src/account/copy.ts';

const randomToken = () => randomBytes(32).toString('base64url');
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const emailFormat = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const profileSalt = randomBytes(16);
const dummyHash = randomBytes(32);
const accountWindow = 15 * 60 * 1000;
export const accountSessionSeconds = 7 * 86400;
let activeDerivations = 0;

function error(code: AuthErrorCode, message: string, status: number) {
  return Object.assign(new Error(message), { code, status });
}
const invalidCredentials = () => error('auth_invalid_credentials',
  'Die Anmeldung ist fehlgeschlagen. Prüfe deine E-Mail-Adresse und dein Passwort oder stelle deinen Zugang wieder her.', 401);
const expiredSession = () => error('auth_session_expired',
  'Deine Sitzung ist beendet. Bitte melde dich erneut an.', 401);
const wrongPassword = (status: number) => error('auth_wrong_password',
  'Das Passwort stimmt nicht. Bitte prüfe deine Eingabe.', status);
const invalidRecoveryCode = () => error('auth_invalid_recovery_code',
  'Der Wiederherstellungscode ist ungültig oder wurde bereits verwendet. Prüfe deine Eingabe.', 403);

function readEmail(value: unknown) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!emailFormat.test(email) || email.length > 200 || /[\x00-\x1f\x7f]/.test(email))
    throw error('auth_invalid_email', 'Bitte gib eine gültige E-Mail-Adresse ein.', 400);
  return email;
}
function readPassword(password: unknown, isNew: boolean) {
  if (typeof password !== 'string' || Buffer.byteLength(password) > 1024 || !password.length)
    throw error('auth_invalid_password', 'Dein Passwort fehlt oder ist zu lang. Bitte prüfe deine Eingabe.', 400);
  if (isNew && [...password].length < 15)
    throw error('auth_password_too_short', 'Wähle ein Passwort mit mindestens 15 Zeichen.', 400);
  return password;
}
function limit(scope: string, key: string, max: number, window = accountWindow) {
  const at = Date.now();
  transaction(() => {
    db.prepare('DELETE FROM account_limits WHERE expires<=?').run(at);
    const bucket = privateIndex('account attempt ' + scope, key);
    db.prepare(`INSERT INTO account_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1`).run(
      bucket,
      at + window,
    );
    const current = db.prepare('SELECT count FROM account_limits WHERE key=?').get(bucket);
    if (!current || typeof current.count !== 'number') throw new Error('Account limit could not be read.');
    if (current.count > max)
      throw error('auth_rate_limited', 'Zu viele Versuche. Bitte warte, bevor du es erneut versuchst.', 429);
  });
}
export { readEmail as readAccountEmail, limit as limitAccountOperation };
async function hash(password: string, salt: Buffer) {
  if (activeDerivations >= 4)
    throw error('auth_temporarily_unavailable',
      'Die Passwortprüfung ist gerade ausgelastet. Bitte versuche es in Kürze erneut.', 503);
  activeDerivations += 1;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
  } finally {
    activeDerivations -= 1;
  }
}
async function newVerifier(password: string) {
  const salt = randomBytes(16);
  const key = await hash(password, salt);
  return salt.toString('base64url') + '.' + key.toString('base64url');
}
async function checkPassword(password: string, verifier: unknown) {
  const [salt, key] = typeof verifier === 'string'
    ? verifier.split('.').map((part) => Buffer.from(part, 'base64url'))
    : [];
  const usable = salt?.length === 16 && key?.length === 32;
  const actual = await hash(password, usable ? salt : profileSalt);
  const matches = timingSafeEqual(actual, usable ? key : dummyHash);
  return usable && matches;
}
const emailIndex = (email: string) => privateIndex('account email v1', email);
function addSession(account: string, existingSession?: string | null) {
  if (existingSession && tokenFormat.test(existingSession))
    db.prepare('DELETE FROM account_sessions WHERE token_hash=?').run(digest(existingSession));
  const at = Date.now();
  db.prepare('DELETE FROM account_sessions WHERE expires<=?').run(at);
  const token = randomToken();
  db.prepare('INSERT INTO account_sessions VALUES(?,?,?)').run(
    digest(token),
    account,
    at + accountSessionSeconds * 1000,
  );
  return token;
}
function freshSpace() {
  const id = randomUUID();
  db.prepare('INSERT INTO spaces(id,demo,created) VALUES(?,1,?)').run(id, now());
  return id;
}
export interface ActiveAccount {
  id: string;
  email: string;
  space: string;
  sessionHash: string;
  emailVerified: boolean;
}

export function activeAccount(token: string | null | undefined): ActiveAccount | null {
  if (typeof token !== 'string' || !tokenFormat.test(token)) return null;
  const row = db
    .prepare(
      `SELECT a.id,a.email,a.space,t.token_hash,
       EXISTS(SELECT 1 FROM account_email_verifications v WHERE v.account=a.id) AS email_verified
       FROM accounts a JOIN account_sessions t ON a.id=t.account
     WHERE t.token_hash=? AND t.expires>?`,
    )
    .get(digest(token), Date.now()) as {
      id: string; email: string; space: string; token_hash: string; email_verified: number;
    } | undefined;
  return row
    ? {
        id: row.id,
        email: unseal<string>(row.email),
        space: row.space,
        sessionHash: row.token_hash,
        emailVerified: !!row.email_verified,
      }
    : null;
}
export function activeWorkspaceAccount(account: ActiveAccount | null | undefined, space: string | undefined, at = Date.now()) {
  return !!account && account.space === space && !!db.prepare(`
    SELECT 1 FROM accounts a JOIN account_sessions x ON x.account=a.id
    WHERE a.id=? AND a.space=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, space, account.sessionHash, at);
}
function createAccount({ email, verifier, guestHash }: SignupVerification, oldSession: string | null | undefined, verified: boolean) {
  const emailKey = emailIndex(email);
  if (db.prepare('SELECT 1 FROM accounts WHERE email_key=?').get(emailKey))
    throw error('auth_registration_failed',
      'Dein Konto konnte nicht erstellt werden. Falls du schon ein Konto hast, melde dich an oder stelle deinen Zugang wieder her.', 409);
  const previous = guestHash && process.env.PRIVACY_DEPLOYMENT !== 'production'
    ? db.prepare('SELECT id,demo,profile FROM spaces WHERE session_hash=?').get(guestHash) as { id: string; demo: number; profile: string } | undefined
    : null;
  if (previous && !previous.demo && unseal<{ email: string }>(previous.profile).email !== email)
    throw error('auth_profile_email_mismatch', 'Verwende die E-Mail-Adresse deines bestehenden Schutzprofils.', 409);
  const space = previous && !previous.demo ? previous.id : freshSpace();
  if (previous) {
    db.prepare('DELETE FROM spaces WHERE id=? AND demo=1').run(previous.id);
    db.prepare('UPDATE spaces SET session_hash=NULL WHERE id=?').run(space);
  }
  const id = randomUUID();
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?,?)').run(id, space, emailKey, seal(email), verifier);
  if (verified) markVerified(id);
  return addSession(id, oldSession);
}
function markVerified(id: string) {
  return (
    db.prepare('INSERT OR IGNORE INTO account_email_verifications VALUES(?,?)').run(id, Date.now())
      .changes === 1
  );
}
type AccountInput = Record<string, unknown>;
type SessionOptions = { guest?: string; oldSession?: string | null; verifyEmail?: boolean; browser?: string; locale?: AccountLocale };

export async function registerAccount(input: AccountInput, { guest, oldSession, verifyEmail, browser, locale }: SessionOptions) {
  if (verifyEmail) requireVerificationSender();
  const email = readEmail(input.email);
  const password = readPassword(input.password, true);
  limit('register-global', 'all', 30, 60000);
  limit('register', email, 5);
  const verifier = await newVerifier(password);
  const intent: SignupVerification = {
    kind: 'signup',
    email,
    locale,
    verifier,
    guestHash: guest && tokenFormat.test(guest) ? digest(guest) : null,
  };
  if (verifyEmail) return beginVerification(intent, browser);
  return { token: transaction(() => createAccount(intent, oldSession, false)) };
}
function checkCurrentPassword(id: string, verifier: string) {
  const current = db.prepare('SELECT password FROM accounts WHERE id=?').get(id);
  if (current?.password !== verifier) throw invalidCredentials();
}
export async function loginAccount(input: AccountInput, { oldSession, verifyEmail, browser, locale }: SessionOptions) {
  const email = readEmail(input.email);
  const password = readPassword(input.password, false);
  limit('login-global', 'all', 40, 60000);
  limit('login', email, 8);
  const row = db
    .prepare(
      `SELECT id,password,EXISTS(SELECT 1 FROM account_email_verifications WHERE account=accounts.id) AS email_verified
     FROM accounts WHERE email_key=?`,
    )
    .get(emailIndex(email)) as { id: string; password: string; email_verified: number } | undefined;
  const matches = await checkPassword(password, row?.password);
  if (!row || !matches) throw invalidCredentials();
  if (verifyEmail && !row.email_verified) {
    limit('verify-login', email, 4);
    return beginVerification({ kind: 'login', id: row.id, email, locale, verifier: row.password }, browser);
  }
  const token = transaction(() => {
    checkCurrentPassword(row.id, row.password);
    return addSession(row.id, oldSession);
  });
  return { token };
}
export function verifyAccountEmail(browser: unknown, code: unknown, oldSession?: string) {
  return completeVerification(browser, code, (intent) => {
    if (intent.kind === 'signup') return createAccount(intent, oldSession, true);
    if (intent.kind !== 'login') throw invalidCredentials();
    checkCurrentPassword(intent.id, intent.verifier);
    if (markVerified(intent.id)) {
      db.prepare('DELETE FROM account_sessions WHERE account=?').run(intent.id);
      db.prepare('DELETE FROM gmail_oauth WHERE space=(SELECT space FROM accounts WHERE id=?)').run(
        intent.id,
      );
    }
    return addSession(intent.id, oldSession);
  });
}
export function signOutAccount(account: ActiveAccount | null) {
  if (account) db.prepare('DELETE FROM account_sessions WHERE token_hash=?').run(account.sessionHash);
}
export function resetAccountWorkspace(account: ActiveAccount) {
  return transaction(() => {
    const current = db.prepare('SELECT space FROM accounts WHERE id=?').get(account.id);
    if (!current || current.space !== account.space || !activeAccountByHash(account.sessionHash, account.id))
      throw expiredSession();
    const space = freshSpace();
    db.prepare('UPDATE accounts SET space=? WHERE id=?').run(space, account.id);
    db.prepare('UPDATE recovery_credentials SET space=? WHERE space=?').run(space, current.space);
    db.prepare('DELETE FROM spaces WHERE id=?').run(current.space);
    return space;
  });
}
export async function issueAccountRecoveryCode(account: ActiveAccount, input: AccountInput) {
  const password = readPassword(input.password, false);
  if (!activeWorkspaceAccount(account, account?.space))
    throw expiredSession();
  limit('recovery-issue', account.id, 5);
  const passwordLookup = db.prepare('SELECT password FROM accounts WHERE id=?');
  const verifier = passwordLookup.get(account.id)?.password;
  const matches = await checkPassword(password, verifier);
  if (!verifier || !matches) throw wrongPassword(403);

  return transaction(() => {
    if (!activeWorkspaceAccount(account, account.space) || passwordLookup.get(account.id)?.password !== verifier)
      throw expiredSession();
    return replaceRecoveryCodeInTransaction(account.space);
  });
}
export async function recoverAccount(input: AccountInput, oldSession?: string) {
  if (typeof input.code !== 'string' || !/^restore-[A-Za-z0-9_-]{43}$/.test(input.code))
    throw invalidRecoveryCode();
  const password = readPassword(input.password, true);
  limit('recovery-global', 'all', 30, 60000);
  const codeHash = digest(input.code);
  const newPassword = await newVerifier(password);
  return transaction(() => {
    const found = db
      .prepare(
        `SELECT a.id,a.space FROM recovery_credentials r JOIN accounts a ON a.space=r.space WHERE r.token_hash=?`,
      )
      .get(codeHash) as { id: string; space: string } | undefined;
    if (!found) throw invalidRecoveryCode();
    db.prepare('DELETE FROM recovery_credentials WHERE space=?').run(found.space);
    db.prepare('DELETE FROM account_sessions WHERE account=?').run(found.id);
    db.prepare('DELETE FROM gmail_oauth WHERE space=?').run(found.space);
    db.prepare('UPDATE accounts SET password=? WHERE id=?').run(newPassword, found.id);
    log(found.space, null, 'profile', 'Kontozugang wiederhergestellt. Frühere Anmeldungen wurden beendet.');
    return addSession(found.id, oldSession);
  });
}
export async function removeAccount(account: ActiveAccount, input: AccountInput) {
  const password = readPassword(input.password, false);
  limit('delete', account.id, 5);
  const row = db.prepare('SELECT password FROM accounts WHERE id=?').get(account.id);
  const matches = await checkPassword(password, row?.password);
  if (!row || !matches) throw wrongPassword(401);
  transaction(() => {
    const current = db.prepare('SELECT space,password FROM accounts WHERE id=?').get(account.id);
    if (!current || current.password !== row.password || !activeAccountByHash(account.sessionHash, account.id))
      throw expiredSession();
    db.prepare('DELETE FROM spaces WHERE id=?').run(current.space);
  });
}
function activeAccountByHash(hash: string, id: string) {
  return db
    .prepare('SELECT 1 FROM account_sessions WHERE token_hash=? AND account=? AND expires>?')
    .get(hash, id, Date.now());
}
