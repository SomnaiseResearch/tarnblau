import { db, now, seal, setStatus, unseal } from './store.js';
import { identifierTargets, identifiersForBroker, selectIdentifiers } from './identifiers.js';

export function requestProfileRetry(space, at = Date.now()) {
  db.prepare(`
    INSERT INTO profile_retry(space,next_at) VALUES(?,?)
    ON CONFLICT(space) DO UPDATE SET next_at=MIN(profile_retry.next_at,excluded.next_at)
  `).run(space, at);
}

export function identifierRound(caseId) {
  const saved = db.prepare('SELECT * FROM case_identifier_rounds WHERE case_id=?').get(caseId);
  return saved ? { ...saved, targets: unseal(saved.targets) } : null;
}

export function identifiersForRound(caseId, broker, profile) {
  const { values, missing } = identifiersForBroker(broker, profile);
  const round = identifierRound(caseId);
  if (!round) return { values, missing, targeted: false };
  const current = new Set(identifierTargets(values));
  const targets = round.targets.filter((key) => current.has(key));
  return { values: selectIdentifiers(values, targets), missing, targeted: true, targets };
}

export function lastSubmittedIdentifiers(caseId) {
  const last = db.prepare(`
    SELECT j.payload,j.stage,j.mode,p.receipt FROM jobs j LEFT JOIN provider_receipts p ON p.job=j.id
    WHERE j.case_id=? AND j.kind='initial' ORDER BY j.rowid DESC LIMIT 1
  `).get(caseId);
  if (last?.stage !== 'done' || last.mode !== 'live' || !last.receipt) return null;
  const { identifierKeys, targetedIdentifierKeys } = unseal(last.payload);
  return targetedIdentifierKeys ?? identifierKeys ?? null;
}

const coveredStatuses = new Set(['confirmed', 'no_match', 'restricted', 'suppressed', 'declined']);
export function recordIdentifierOutcome(c, status, wake = true) {
  if (!coveredStatuses.has(status)) return;
  const round = identifierRound(c.id);
  const sent = lastSubmittedIdentifiers(c.id);
  // Only an outcome for a submitted message can establish the coverage of its identifiers.
  if (sent) {
    const evidence = db.prepare(`
      INSERT INTO case_identifier_results(case_id,identifier_key,status) VALUES(?,?,?)
      ON CONFLICT(case_id,identifier_key) DO UPDATE SET status=excluded.status
      WHERE case_identifier_results.status<>'suppressed'
    `);
    const targets = round ? sent.filter((key) => round.targets.includes(key)) : sent;
    for (const key of targets) evidence.run(c.id, key, status);
    if (wake) requestProfileRetry(c.space);
  }
}

export function coverageStatuses(caseId) {
  return new Map(db.prepare('SELECT identifier_key,status FROM case_identifier_results WHERE case_id=?')
    .all(caseId).map(({ identifier_key, status }) => [identifier_key, status]));
}

export function beginIdentifierRound(c, targets) {
  const archived = db.prepare(`
    INSERT INTO case_suppression_history(case_id,scope,confirmed_at,erased)
    SELECT case_id,scope,confirmed_at,erased FROM case_suppressions WHERE case_id=? RETURNING id
  `).get(c.id);
  if (archived) db.prepare('DELETE FROM case_suppressions WHERE case_id=?').run(c.id);
  db.prepare(`
    INSERT INTO case_identifier_rounds(case_id,targets,previous_status,archived_suppression) VALUES(?,?,?,?)
  `).run(c.id, seal(targets), c.status, archived?.id ?? null);
}

export function finishIdentifierRound(caseId) {
  db.prepare('DELETE FROM case_identifier_rounds WHERE case_id=?').run(caseId);
}

export function cancelUndeliveredIdentifierRound(c, at = now()) {
  const round = identifierRound(c.id);
  if (!round) return;
  if (round.archived_suppression) {
    db.prepare(`
      INSERT INTO case_suppressions(case_id,scope,confirmed_at,erased)
      SELECT case_id,scope,confirmed_at,erased FROM case_suppression_history WHERE id=?
    `).run(round.archived_suppression);
    db.prepare('DELETE FROM case_suppression_history WHERE id=?').run(round.archived_suppression);
  }
  finishIdentifierRound(c.id);
  setStatus(c, round.previous_status, 'Die neuen Angaben wurden vor dem Versand aus dem Profil entfernt.', at);
}
