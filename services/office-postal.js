import { latestPostalOfficeTask } from './broker-reply-queue.js';
import { coverageStatuses, lastSubmittedPostalTarget } from './identifier-rounds.js';
import { identifierKeys, identifierTargetEntries, identifiersForBroker, withinIdentifierScope } from './identifiers.js';
import { db, seal, unseal } from './store.js';

export function postalCycleTargets(caseId) {
  const row = db.prepare('SELECT remaining FROM office_postal_progress WHERE case_id=?').get(caseId);
  return row?.remaining ? unseal(row.remaining) : null;
}

function savePostalTargets(caseId, targets) {
  db.prepare(`
    INSERT INTO office_postal_progress(case_id,remaining) VALUES(?,?)
    ON CONFLICT(case_id) DO UPDATE SET remaining=excluded.remaining
  `).run(caseId, targets.length ? seal(targets) : null);
}

export function rememberPostalCycle(caseId, entries) {
  savePostalTargets(caseId, entries.map(({ key }) => key));
}

function currentPostalAddresses(caseId, broker, profile) {
  const { values, missing } = identifiersForBroker(broker, profile);
  if (missing.length) return [];
  const coverage = coverageStatuses(caseId);
  return identifierTargetEntries(values).filter(({ field, key }) => field === 'address' && coverage.get(key) !== 'suppressed')
    .map(({ key, value }) => ({ key, values: { name: values.name, address: value } }));
}

export function postalCycleEntries(caseId, broker, profile, roundTargets) {
  const remaining = postalCycleTargets(caseId);
  const targets = roundTargets && new Set(roundTargets);
  const pending = remaining && new Set(remaining);
  return currentPostalAddresses(caseId, broker, profile).filter(({ key }) =>
    (!targets || targets.has(key)) && (!pending || pending.has(key)));
}

export function finishPostalTarget(caseId) {
  const remaining = postalCycleTargets(caseId);
  if (!remaining) return;
  const completed = lastSubmittedPostalTarget(caseId);
  if (completed) savePostalTargets(caseId, remaining.filter((key) => key !== completed));
}

export function stopPostalCycle(caseId) {
  db.prepare('UPDATE office_postal_progress SET remaining=NULL WHERE case_id=? AND remaining IS NOT NULL').run(caseId);
}

export function postalReplyNeedsReference(caseId) {
  return !!db.prepare(`
    SELECT 1 FROM cases c JOIN office_postal_progress q ON q.case_id=c.id
    JOIN office_tasks t ON t.id=${latestPostalOfficeTask}
    LEFT JOIN office_outbox o ON o.task=t.id
    WHERE c.id=? AND (o.postal_target IS NOT NULL OR (o.job IS NULL AND t.stage<>'submitted'))
  `).get(caseId);
}

export function matchesPostalDraft(caseId, broker, profile, payload, pinnedTarget) {
  return currentPostalAddresses(caseId, broker, profile).some(({ key, values }) =>
    (!pinnedTarget || pinnedTarget === key) &&
    withinIdentifierScope(payload.identifierKeys, new Set(identifierKeys(values)), true) &&
    (!pinnedTarget && payload.targetedIdentifierKeys === undefined ||
      withinIdentifierScope(payload.targetedIdentifierKeys, new Set([key]), true)));
}
