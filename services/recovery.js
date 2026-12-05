import { randomBytes } from 'node:crypto';
import { db, digest, log, transaction } from './store.js';
import { problem } from './flow.js';

const recoveryCode = () => 'restore-' + randomBytes(32).toString('base64url');

export function issueRecovery(space) {
  const code = recoveryCode();
  transaction(() => {
    const owner = db
      .prepare(
        'SELECT demo,EXISTS(SELECT 1 FROM accounts WHERE space=spaces.id) AS account FROM spaces WHERE id=?',
      )
      .get(space);
    if (!owner || (owner.demo && !owner.account)) problem('Lege zuerst dein eigenes Profil an.', 409);
    db.prepare('INSERT OR REPLACE INTO recovery_credentials(space,token_hash) VALUES(?,?)').run(
      space,
      digest(code),
    );
    log(space, null, 'profile', 'Neuer Wiederherstellungscode eingerichtet.');
  });
  return code;
}

export function recoverWorkspace(demoSpace, code) {
  if (typeof code !== 'string' || !/^restore-[A-Za-z0-9_-]{43}$/.test(code))
    problem('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
  const token = randomBytes(32).toString('base64url');
  const nextCode = recoveryCode();
  return transaction(() => {
    if (!db.prepare('SELECT 1 FROM spaces WHERE id=? AND demo=1').get(demoSpace))
      problem('Die Wiederherstellung startet aus dem Demo-Arbeitsbereich.', 409);
    const credential = db
      .prepare(
        'SELECT space FROM recovery_credentials r WHERE token_hash=? AND NOT EXISTS(SELECT 1 FROM accounts WHERE space=r.space)',
      )
      .get(digest(code));
    if (!credential) problem('Der Wiederherstellungscode konnte nicht geprüft werden.', 403);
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
