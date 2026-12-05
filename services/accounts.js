import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, digest, log, now, privateIndex, seal, transaction, unseal } from './store.js';
import { replaceRecoveryCodeInTransaction } from './recovery.js';
import {
  beginVerification,
  completeVerification,
  requireVerificationSender,
} from './account-verification.js';

const derive = promisify(scrypt);
const randomToken = () => randomBytes(32).toString('base64url');
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const emailFormat = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const profileSalt = randomBytes(16);
const dummyHash = randomBytes(32);
const accountWindow = 15 * 60 * 1000;
export const accountSessionSeconds = 7 * 86400;
let activeDerivations = 0;

function error(message, status) {
  return Object.assign(new Error(message), { status });
}
function readEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!emailFormat.test(email) || email.length > 200 || /[\x00-\x1f\x7f]/.test(email))
    throw error('Gib eine gültige E-Mail-Adresse ein.', 400);
  return email;
}
function readPassword(password, isNew) {
  if (typeof password !== 'string' || Buffer.byteLength(password) > 1024 || !password.length)
    throw error('Gib ein gültiges Passwort ein.', 400);
  if (isNew && [...password].length < 15) throw error('Wähle mindestens 15 Zeichen.', 400);
  return password;
}
function limit(scope, key, max, window = accountWindow) {
  const at = Date.now();
  transaction(() => {
    db.prepare('DELETE FROM account_limits WHERE expires<=?').run(at);
    const bucket = privateIndex('account attempt ' + scope, key);
    db.prepare(`INSERT INTO account_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1`).run(
      bucket,
      at + window,
    );
    if (db.prepare('SELECT count FROM account_limits WHERE key=?').get(bucket).count > max)
      throw error('Zu viele Versuche. Bitte warte etwas, bevor du es erneut versuchst.', 429);
  });
}
export { readEmail as readAccountEmail, limit as limitAccountOperation };
async function hash(password, salt) {
  if (activeDerivations >= 4) throw error('Anmeldung gerade ausgelastet. Bitte versuche es erneut.', 503);
  activeDerivations += 1;
  try {
    return await derive(password, salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  } finally {
    activeDerivations -= 1;
  }
}
async function newVerifier(password) {
  const salt = randomBytes(16);
  const key = await hash(password, salt);
  return salt.toString('base64url') + '.' + key.toString('base64url');
}
async function checkPassword(password, verifier) {
  const [salt, key] = verifier?.split('.').map((part) => Buffer.from(part, 'base64url')) ?? [];
  return timingSafeEqual(await hash(password, salt ?? profileSalt), key ?? dummyHash);
}
const emailIndex = (email) => privateIndex('account email v1', email);
function addSession(account, existingSession) {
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
export function activeAccount(token) {
  if (!tokenFormat.test(token ?? '')) return null;
  const row = db
    .prepare(
      `SELECT a.id,a.email,a.space,t.token_hash,
       EXISTS(SELECT 1 FROM account_email_verifications v WHERE v.account=a.id) AS email_verified
       FROM accounts a JOIN account_sessions t ON a.id=t.account
     WHERE t.token_hash=? AND t.expires>?`,
    )
    .get(digest(token), Date.now());
  return row
    ? {
        id: row.id,
        email: unseal(row.email),
        space: row.space,
        sessionHash: row.token_hash,
        emailVerified: !!row.email_verified,
      }
    : null;
}
export function activeWorkspaceAccount(account, space, at = Date.now()) {
  return !!account && account.space === space && !!db.prepare(`
    SELECT 1 FROM accounts a JOIN account_sessions x ON x.account=a.id
    WHERE a.id=? AND a.space=? AND x.token_hash=? AND x.expires>?
  `).get(account.id, space, account.sessionHash, at);
}
function createAccount({ email, verifier, guestHash }, oldSession, verified) {
  const emailKey = emailIndex(email);
  if (db.prepare('SELECT 1 FROM accounts WHERE email_key=?').get(emailKey))
    throw error('Konto konnte nicht angelegt werden. Wenn du bereits registriert bist, melde dich an.', 409);
  const previous = guestHash && process.env.PRIVACY_DEPLOYMENT !== 'production'
    ? db.prepare('SELECT id,demo,profile FROM spaces WHERE session_hash=?').get(guestHash)
    : null;
  if (previous && !previous.demo && unseal(previous.profile).email !== email)
    throw error('Das bestehende Schutzprofil gehört zu einer anderen E-Mail-Adresse.', 409);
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
function markVerified(id) {
  return (
    db.prepare('INSERT OR IGNORE INTO account_email_verifications VALUES(?,?)').run(id, Date.now())
      .changes === 1
  );
}
export async function registerAccount(input, { guest, oldSession, verifyEmail, browser }) {
  if (verifyEmail) requireVerificationSender();
  const email = readEmail(input.email);
  const password = readPassword(input.password, true);
  limit('register-global', 'all', 30, 60000);
  limit('register', email, 5);
  const verifier = await newVerifier(password);
  const intent = {
    kind: 'signup',
    email,
    verifier,
    guestHash: tokenFormat.test(guest ?? '') ? digest(guest) : null,
  };
  if (verifyEmail) return beginVerification(intent, browser);
  return { token: transaction(() => createAccount(intent, oldSession, false)) };
}
function checkCurrentPassword(id, verifier) {
  const current = db.prepare('SELECT password FROM accounts WHERE id=?').get(id);
  if (current?.password !== verifier) throw error('E-Mail oder Passwort stimmt nicht.', 401);
}
export async function loginAccount(input, { oldSession, verifyEmail, browser }) {
  const email = readEmail(input.email);
  const password = readPassword(input.password, false);
  limit('login-global', 'all', 40, 60000);
  limit('login', email, 8);
  const row = db
    .prepare(
      `SELECT id,password,EXISTS(SELECT 1 FROM account_email_verifications WHERE account=accounts.id) AS email_verified
     FROM accounts WHERE email_key=?`,
    )
    .get(emailIndex(email));
  const matches = await checkPassword(password, row?.password);
  if (!row || !matches) throw error('E-Mail oder Passwort stimmt nicht.', 401);
  if (verifyEmail && !row.email_verified) {
    limit('verify-login', email, 4);
    return beginVerification({ kind: 'login', id: row.id, email, verifier: row.password }, browser);
  }
  const token = transaction(() => {
    checkCurrentPassword(row.id, row.password);
    return addSession(row.id, oldSession);
  });
  return { token };
}
export function verifyAccountEmail(browser, code, oldSession) {
  return completeVerification(browser, code, (intent) => {
    if (intent.kind === 'signup') return createAccount(intent, oldSession, true);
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
export function signOutAccount(account) {
  if (account) db.prepare('DELETE FROM account_sessions WHERE token_hash=?').run(account.sessionHash);
}
export function resetAccountWorkspace(account) {
  return transaction(() => {
    const current = db.prepare('SELECT space FROM accounts WHERE id=?').get(account.id);
    if (current?.space !== account.space || !activeAccountByHash(account.sessionHash, account.id))
      throw error('Deine Sitzung ist abgelaufen. Melde dich erneut an.', 401);
    const space = freshSpace();
    db.prepare('UPDATE accounts SET space=? WHERE id=?').run(space, account.id);
    db.prepare('UPDATE recovery_credentials SET space=? WHERE space=?').run(space, current.space);
    db.prepare('DELETE FROM spaces WHERE id=?').run(current.space);
    return space;
  });
}
export async function issueAccountRecoveryCode(account, input) {
  const password = readPassword(input.password, false);
  if (!activeWorkspaceAccount(account, account?.space))
    throw error('Deine Sitzung ist abgelaufen. Melde dich erneut an.', 401);
  limit('recovery-issue', account.id, 5);
  const passwordLookup = db.prepare('SELECT password FROM accounts WHERE id=?');
  const verifier = passwordLookup.get(account.id)?.password;
  const matches = await checkPassword(password, verifier);
  if (!verifier || !matches) throw error('Das Passwort stimmt nicht.', 403);

  return transaction(() => {
    if (!activeWorkspaceAccount(account, account.space) || passwordLookup.get(account.id)?.password !== verifier)
      throw error('Deine Sitzung ist abgelaufen. Melde dich erneut an.', 401);
    return replaceRecoveryCodeInTransaction(account.space);
  });
}
export async function recoverAccount(input, oldSession) {
  if (typeof input.code !== 'string' || !/^restore-[A-Za-z0-9_-]{43}$/.test(input.code))
    throw error('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
  const password = readPassword(input.password, true);
  limit('recovery-global', 'all', 30, 60000);
  const codeHash = digest(input.code);
  const newPassword = await newVerifier(password);
  return transaction(() => {
    const found = db
      .prepare(
        `SELECT a.id,a.space FROM recovery_credentials r JOIN accounts a ON a.space=r.space WHERE r.token_hash=?`,
      )
      .get(codeHash);
    if (!found) throw error('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
    db.prepare('DELETE FROM recovery_credentials WHERE space=?').run(found.space);
    db.prepare('DELETE FROM account_sessions WHERE account=?').run(found.id);
    db.prepare('DELETE FROM gmail_oauth WHERE space=?').run(found.space);
    db.prepare('UPDATE accounts SET password=? WHERE id=?').run(newPassword, found.id);
    log(found.space, null, 'profile', 'Kontozugang wiederhergestellt. Frühere Anmeldungen wurden beendet.');
    return addSession(found.id, oldSession);
  });
}
export async function removeAccount(account, input) {
  const password = readPassword(input.password, false);
  limit('delete', account.id, 5);
  const row = db.prepare('SELECT password FROM accounts WHERE id=?').get(account.id);
  const matches = await checkPassword(password, row?.password);
  if (!row || !matches) throw error('Das Passwort stimmt nicht.', 401);
  transaction(() => {
    const current = db.prepare('SELECT space,password FROM accounts WHERE id=?').get(account.id);
    if (current?.password !== row.password || !activeAccountByHash(account.sessionHash, account.id))
      throw error('Deine Sitzung ist abgelaufen. Melde dich erneut an.', 401);
    db.prepare('DELETE FROM spaces WHERE id=?').run(current.space);
  });
}
function activeAccountByHash(hash, id) {
  return db
    .prepare('SELECT 1 FROM account_sessions WHERE token_hash=? AND account=? AND expires>?')
    .get(hash, id, Date.now());
}
