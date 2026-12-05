import type { BrokerEnvelope, MailDraft } from './engine-types.ts';
import { db, seal, transaction, unseal } from './store.ts';

const expirationBatch = 100;
// Old guest cookies last 365 days. Leave a day of grace for requests near the expiry boundary.
const guestDemoLifetime = (365 + 1) * 86400000;
const guestDemoBatch = 5;

const deleteGuestDemos = db.prepare(`
  DELETE FROM spaces WHERE rowid IN (
    SELECT s.rowid FROM spaces s
    WHERE s.demo=1 AND s.mode='test' AND s.profile IS NULL AND s.mandate IS NULL
      AND s.next_run IS NULL AND s.paused=0 AND s.session_hash IS NOT NULL AND s.created<=?
      AND NOT EXISTS (SELECT 1 FROM accounts WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM recovery_credentials WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM authorizations WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM profile_values WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM documents WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM pilot_scopes WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM gmail_oauth WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM gmail_connections WHERE space=s.id)
      AND NOT EXISTS (SELECT 1 FROM cases c JOIN jobs j ON j.case_id=c.id WHERE c.space=s.id)
    ORDER BY s.created, s.rowid LIMIT ?
  )
`);

export function discardExpiredGuestDemos(at = Date.now()) {
  const cutoff = new Date(at - guestDemoLifetime).toISOString();
  return deleteGuestDemos.run(cutoff, guestDemoBatch).changes === guestDemoBatch;
}

function expirationCleanup(table: 'account_sessions' | 'account_limits' | 'gmail_oauth') {
  const deletion = db.prepare(`
    DELETE FROM ${table} WHERE rowid IN (
      SELECT rowid FROM ${table} WHERE expires<=? ORDER BY expires,rowid LIMIT ?
    )
  `);
  return (at = Date.now()) => deletion.run(at, expirationBatch).changes === expirationBatch;
}

export const discardExpiredAccountSessions = expirationCleanup('account_sessions');
export const discardExpiredAccountLimits = expirationCleanup('account_limits');
export const discardExpiredGmailChallenges = expirationCleanup('gmail_oauth');

const mailCopyBatch = 20;
const receivedMail = `FROM provider_receipts p JOIN jobs j ON j.id=p.job
  WHERE p.copies_removed_at IS NULL AND j.mode='live' AND j.stage='done' AND j.lease IS NULL`;
const undatedReceipts = db.prepare(`
  SELECT p.job ${receivedMail} AND p.accepted_at IS NULL ORDER BY p.job LIMIT ?
`);
const expiredMailCopies = db.prepare(`
  SELECT p.job ${receivedMail} AND p.accepted_at<=? ORDER BY p.accepted_at,p.job LIMIT ?
`);
const setReceiptAge = db.prepare(`UPDATE provider_receipts SET accepted_at=? WHERE job=? AND accepted_at IS NULL`);
const readMail = db.prepare(`
  SELECT j.payload,e.payload AS envelope FROM jobs j LEFT JOIN broker_delivery_envelopes e ON e.job=j.id WHERE j.id=?
`);
const replaceDraft = db.prepare('UPDATE jobs SET payload=? WHERE id=?');
const replaceEnvelope = db.prepare('UPDATE broker_delivery_envelopes SET payload=? WHERE job=?');
const markCopiesRemoved = db.prepare('UPDATE provider_receipts SET copies_removed_at=? WHERE job=?');

export function discardExpiredMailCopies(days: number | null, at = Date.now()) {
  if (days === null) return false;
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new RangeError('Ungültige Frist für Versandkopien.');
  const cutoff = at - days * 86400000;
  if (!undatedReceipts.get(1) && !expiredMailCopies.get(cutoff, 1)) return false;
  return transaction(() => {
    // Older releases did not record when a receipt was accepted. Start their retention clock now.
    const undated = undatedReceipts.all(mailCopyBatch);
    for (const { job } of undated) setReceiptAge.run(at, job);
    const expired = expiredMailCopies.all(cutoff, mailCopyBatch);
    const removedAt = new Date(at).toISOString();
    for (const { job } of expired) {
      const mail = readMail.get(job);
      if (typeof mail?.payload !== 'string') throw new Error('Versandentwurf fehlt.');
      const { to, subject, attachments, identifierKeys, targetedIdentifierKeys, recipientNoticeRequested } = unseal<MailDraft>(mail.payload);
      // Reviewed attachments can still be required by a follow-up on this request.
      replaceDraft.run(seal({ to, subject, attachments, identifierKeys, targetedIdentifierKeys, recipientNoticeRequested }), job);
      if (typeof mail.envelope === 'string') {
        const { to, from, reply_to, tags } = unseal<BrokerEnvelope>(mail.envelope);
        replaceEnvelope.run(seal({ to, from, reply_to, tags }), job);
      }
      markCopiesRemoved.run(removedAt, job);
    }
    return undated.length === mailCopyBatch || expired.length === mailCopyBatch;
  });
}
