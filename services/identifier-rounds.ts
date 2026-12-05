import type { Broker, CaseRecord, MailDraft, Profile } from './engine-types.ts';
import { db, now, seal, setStatus, unseal } from './store.ts';
import { identifierHistory, saveIdentifierOutcome } from './identifier-evidence.ts';
import { terminalOutcomes } from './case-outcomes.ts';
import { currentDirectorySubmission, latestMailRound } from './broker-reply-queue.ts';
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
  const manual = currentDirectorySubmission(caseId);
  if (manual) return [manual.target];
  const last = latestIdentifierRequest(caseId);
  if (last?.stage !== 'done' || last.mode !== 'live' || !last.receipt) return null;
  return requestedKeys(unseal<MailDraft>(last.payload));
}

export function lastSubmittedOfficeTarget(caseId: string) {
  const manual = currentDirectorySubmission(caseId);
  if (manual) return manual.target;
  const last = latestIdentifierRequest(caseId);
  return last?.stage === 'done' && last.mode === 'live' && last.receipt ? last.postal_target : null;
}

export function recordIdentifierOutcome(c: Pick<CaseRecord, 'id' | 'space'>, status: string, wake = true, events: readonly number[] = []) {
  if (!terminalOutcomes.includes(status)) return;
  const round = identifierRound(c.id);
  const sent = lastSubmittedIdentifiers(c.id);
  // Only an outcome for a submitted message can establish the coverage of its identifiers.
  if (sent) {
    const targets = round ? sent.filter((key) => round.targets.includes(key)) : sent;
    for (const key of targets) saveIdentifierOutcome(c, key, status, events);
    if (wake) requestProfileRetry(c.space);
  }
}

export function coverageStatuses(caseId: string) {
  const rows = db.prepare('SELECT identifier_key,status FROM case_identifier_results WHERE case_id=?')
    .all(caseId) as { identifier_key: string; status: string }[];
  return new Map(rows.map(({ identifier_key, status }) => [identifier_key, status]));
}

function identifierCoverageEntry(
  { field, value, key }: ReturnType<typeof identifierTargetEntries>[number],
  requestOpen: boolean,
  results: ReadonlyMap<string, string>,
  history: ReturnType<typeof identifierHistory>,
) {
  const result = results.get(key) ?? null;
  return {
    field, value, result, requestOpen,
    history: history.get(key) ?? (result === null ? [] : [{ status: result, at: null, eventId: null }]),
  };
}

// Match only current profile values against the case's stored evidence and latest explicit targets.
export function identifierCoverage(c: Pick<CaseRecord, 'id' | 'status'>, broker: Broker, profile: Profile, canQueue: boolean) {
  const drpTargets = db.prepare(`
    SELECT t.identifier_key,d.stage FROM drp_requests d JOIN drp_request_targets t ON t.request_id=d.id
    WHERE d.case_id=?
  `).all(c.id);
  const results = coverageStatuses(c.id);
  if (drpTargets.length) {
    const [email] = identifierTargetEntries({ email: profile.email });
    const matching = drpTargets.filter(({ identifier_key }) => identifier_key === email.key);
    if (!matching.length) return [];
    const pending = ['sent', 'delivered', 'received'].includes(c.status) && matching.some(({ stage }) => stage === 'open');
    return [identifierCoverageEntry(email, pending, results, identifierHistory(c.id))];
  }
  const manual = broker.id === 'dastelefonbuch' ? currentDirectorySubmission(c.id) : null;
  const last = latestIdentifierRequest(c.id);
  const payload: Partial<MailDraft> = last?.mode === 'live' ? unseal<MailDraft>(last.payload) : {};
  const targets = manual ? [manual.target] : requestedKeys(payload);
  if (!targets?.length && !results.size) return [];
  const { values, missing } = identifiersForBroker(broker, profile);
  const currentOfficeJob = broker.dispatch === 'assisted' && db.prepare(`
    SELECT o.job FROM office_tasks t LEFT JOIN office_outbox o ON o.task=t.id
    WHERE t.case_id=? AND t.kind='initial' ORDER BY t.rowid DESC LIMIT 1
  `).get(c.id)?.job;
  const queued = canQueue && !missing.length && c.status === 'queued' && (last?.stage === 'waiting' || last?.stage === 'leased') &&
    withinIdentifierScope(payload.identifierKeys, new Set(identifierKeys(values)), !payload.targetedIdentifierKeys);
  const awaiting = ['sent', 'delivered', 'received'].includes(c.status) &&
    (manual !== null || (last?.stage === 'done' && !!last.receipt && !last.failed_at));
  const correspondsToCurrentRoute = manual !== null || broker.dispatch !== 'assisted' || (!!last && currentOfficeJob === last.id);
  const open = new Set(correspondsToCurrentRoute && (queued || awaiting) ? targets : null);
  const history = identifierHistory(c.id);
  return identifierTargetEntries(values).map((entry) => identifierCoverageEntry(entry, open.has(entry.key), results, history));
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
