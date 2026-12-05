import type { Broker, CaseRecord, MailDraft, Profile } from './engine-types.ts';
import { db, now, seal, setStatus, unseal } from './store.ts';
import { latestMailRound } from './broker-reply-queue.ts';
import {
  identifierKeys, identifierTargetEntries, identifierTargets, identifiersForBroker, selectIdentifiers, withinIdentifierScope,
} from './identifiers.ts';

export function requestProfileRetry(space: string, at = Date.now()) {
  db.prepare(`
    INSERT INTO profile_retry(space,next_at) VALUES(?,?)
    ON CONFLICT(space) DO UPDATE SET next_at=MIN(profile_retry.next_at,excluded.next_at)
  `).run(space, at);
}

export function identifierRound(caseId: string) {
  const saved = db.prepare('SELECT * FROM case_identifier_rounds WHERE case_id=?').get(caseId) as
    { case_id: string; targets: string; previous_status: string; archived_suppression: number | null } | undefined;
  return saved ? { ...saved, targets: unseal<string[]>(saved.targets) } : null;
}

export function identifiersForRound(caseId: string, broker: Broker, profile: Profile) {
  const { values, missing } = identifiersForBroker(broker, profile);
  const round = identifierRound(caseId);
  if (!round) return { values, missing, targeted: false as const };
  const current = new Set(identifierTargets(values));
  const targets = round.targets.filter((key) => current.has(key));
  return { values: selectIdentifiers(values, targets), missing, targeted: true as const, targets };
}

function latestIdentifierRequest(caseId: string) {
  return db.prepare(`
    SELECT j.id,j.payload,j.stage,j.mode,p.receipt,e.failed_at,o.postal_target FROM jobs j
    JOIN cases c ON c.id=j.case_id LEFT JOIN office_outbox o ON o.job=j.id
    LEFT JOIN provider_receipts p ON p.job=j.id LEFT JOIN broker_mail_evidence e ON e.job=j.id
    WHERE j.case_id=? AND j.kind='initial' AND j.rowid=${latestMailRound}
  `).get(caseId) as { id: string; stage: string; mode: string; payload: string; receipt: string | null;
    failed_at: string | null; postal_target: string | null } | undefined;
}

function requestedKeys({ identifierKeys: keysInMail, targetedIdentifierKeys }: Pick<MailDraft, 'identifierKeys' | 'targetedIdentifierKeys'>) {
  const keys = targetedIdentifierKeys ?? keysInMail;
  return Array.isArray(keys) ? keys : null;
}

export function lastSubmittedIdentifiers(caseId: string) {
  const last = latestIdentifierRequest(caseId);
  if (last?.stage !== 'done' || last.mode !== 'live' || !last.receipt) return null;
  return requestedKeys(unseal<MailDraft>(last.payload));
}

export function lastSubmittedPostalTarget(caseId: string) {
  const last = latestIdentifierRequest(caseId);
  return last?.stage === 'done' && last.mode === 'live' && last.receipt ? last.postal_target : null;
}

const coveredStatuses = new Set(['confirmed', 'no_match', 'restricted', 'suppressed', 'declined']);
export function recordIdentifierOutcome(c: Pick<CaseRecord, 'id' | 'space'>, status: string, wake = true) {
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

export function coverageStatuses(caseId: string) {
  const rows = db.prepare('SELECT identifier_key,status FROM case_identifier_results WHERE case_id=?')
    .all(caseId) as { identifier_key: string; status: string }[];
  return new Map(rows.map(({ identifier_key, status }) => [identifier_key, status]));
}

// Match only current profile values against the case's stored evidence and latest explicit targets.
export function identifierCoverage(c: Pick<CaseRecord, 'id' | 'status'>, broker: Broker, profile: Profile, canQueue: boolean) {
  const last = latestIdentifierRequest(c.id);
  const payload: Partial<MailDraft> = last?.mode === 'live' ? unseal<MailDraft>(last.payload) : {};
  const targets = requestedKeys(payload);
  const results = coverageStatuses(c.id);
  if (!targets?.length && !results.size) return [];
  const { values, missing } = identifiersForBroker(broker, profile);
  const currentOfficeJob = broker.dispatch === 'assisted' && db.prepare(`
    SELECT o.job FROM office_tasks t LEFT JOIN office_outbox o ON o.task=t.id
    WHERE t.case_id=? AND t.kind='initial' ORDER BY t.rowid DESC LIMIT 1
  `).get(c.id)?.job;
  const queued = canQueue && !missing.length && c.status === 'queued' && (last?.stage === 'waiting' || last?.stage === 'leased') &&
    withinIdentifierScope(payload.identifierKeys, new Set(identifierKeys(values)), !payload.targetedIdentifierKeys);
  const awaiting = ['sent', 'delivered', 'received'].includes(c.status) && last?.stage === 'done' &&
    !!last.receipt && !last.failed_at;
  const correspondsToCurrentRoute = broker.dispatch !== 'assisted' || (!!last && currentOfficeJob === last.id);
  const open = new Set(correspondsToCurrentRoute && (queued || awaiting) ? targets : null);
  return identifierTargetEntries(values).map(({ field, value, key }) => ({
    field, value, result: results.get(key) ?? null, requestOpen: open.has(key),
  }));
}

export function beginIdentifierRound(c: Pick<CaseRecord, 'id' | 'status'>, targets: string[]) {
  const archived = db.prepare(`
    INSERT INTO case_suppression_history(case_id,scope,confirmed_at,erased)
    SELECT case_id,scope,confirmed_at,erased FROM case_suppressions WHERE case_id=? RETURNING id
  `).get(c.id);
  if (archived) db.prepare('DELETE FROM case_suppressions WHERE case_id=?').run(c.id);
  db.prepare(`
    INSERT INTO case_identifier_rounds(case_id,targets,previous_status,archived_suppression) VALUES(?,?,?,?)
  `).run(c.id, seal(targets), c.status, archived?.id ?? null);
}

export function finishIdentifierRound(caseId: string) {
  db.prepare('DELETE FROM case_identifier_rounds WHERE case_id=?').run(caseId);
}

export function cancelUndeliveredIdentifierRound(c: Pick<CaseRecord, 'id' | 'space'>, at = now()) {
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
  requestProfileRetry(c.space, Date.parse(at));
}
