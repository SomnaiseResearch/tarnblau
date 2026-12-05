import { randomBytes } from 'node:crypto';
import { db, digest, log, transaction } from './store.ts';

const recoveryCode = () => 'restore-' + randomBytes(32).toString('base64url');
const error = (message: string, status: number) => Object.assign(new Error(message), { status });

export function replaceRecoveryCodeInTransaction(space: string) {
  const code = recoveryCode();
  db.prepare('INSERT OR REPLACE INTO recovery_credentials(space,token_hash) VALUES(?,?)').run(
    space,
    digest(code),
  );
  log(space, null, 'profile', 'Neuer Wiederherstellungscode eingerichtet.');
  return code;
}

export function issueRecovery(space: string) {
  return transaction(() => {
    const guest = db.prepare(`
      SELECT 1 FROM spaces s WHERE s.id=? AND s.demo=0
      AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.space=s.id)
    `).get(space);
    if (!guest) throw error('Lege zuerst dein eigenes Profil an.', 409);
    return replaceRecoveryCodeInTransaction(space);
  });
}

export function recoverWorkspace(demoSpace: string, code: unknown) {
  if (typeof code !== 'string' || !/^restore-[A-Za-z0-9_-]{43}$/.test(code))
    throw error('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
  const token = randomBytes(32).toString('base64url');
  const nextCode = recoveryCode();
  return transaction(() => {
    if (!db.prepare('SELECT 1 FROM spaces WHERE id=? AND demo=1').get(demoSpace))
      throw error('Die Wiederherstellung startet aus dem Demo-Arbeitsbereich.', 409);
    const credential = db
      .prepare(
        'SELECT space FROM recovery_credentials r WHERE token_hash=? AND NOT EXISTS(SELECT 1 FROM accounts WHERE space=r.space)',
      )
      .get(digest(code));
    if (typeof credential?.space !== 'string') throw error('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
    db.prepare('UPDATE recovery_credentials SET token_hash=? WHERE space=?').run(
      digest(nextCode),
      credential.space,
    );
    db.prepare('UPDATE spaces SET session_hash=? WHERE id=?').run(digest(token), credential.space);
    db.prepare('DELETE FROM spaces WHERE id=? AND demo=1').run(demoSpace);
    log(credential.space, null, 'profile', 'Arbeitsbereich wiederhergestellt und frühere Sitzung beendet.');
    return { space: credential.space, token, nextCode };
  });
}
