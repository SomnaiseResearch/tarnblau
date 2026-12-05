import { db } from './store.js';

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

function expirationCleanup(table) {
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
