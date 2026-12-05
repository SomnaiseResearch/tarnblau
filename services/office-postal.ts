import { latestPostalOfficeTask } from './broker-reply-queue.ts';
import { coverageStatuses, lastSubmittedPostalTarget } from './identifier-rounds.ts';
import { identifierKeys, identifierTargetEntries, identifiersForBroker, withinIdentifierScope } from './identifiers.ts';
import { db, seal, unseal } from './store.ts';
import type { Broker, MailDraft, Profile } from './engine-types.ts';

interface PostalCycleEntry {
  key: string;
  values: { name: string; address: string };
}

export function postalCycleTargets(caseId: string): string[] | null {
  const stored = db.prepare('SELECT remaining FROM office_postal_progress WHERE case_id=?').get(caseId)?.remaining;
  if (stored === undefined || stored === null) return null;
  const targets = typeof stored === 'string' ? unseal<unknown>(stored) : null;
  if (!Array.isArray(targets) || !targets.every((key): key is string => typeof key === 'string'))
    throw new Error('Ungültiger Anschriftenlauf.');
  return targets;
}

function savePostalTargets(caseId: string, targets: readonly string[]) {
  db.prepare(`
    INSERT INTO office_postal_progress(case_id,remaining) VALUES(?,?)
    ON CONFLICT(case_id) DO UPDATE SET remaining=excluded.remaining
  `).run(caseId, targets.length ? seal(targets) : null);
}

export function rememberPostalCycle(caseId: string, entries: readonly Pick<PostalCycleEntry, 'key'>[]) {
  savePostalTargets(caseId, entries.map(({ key }) => key));
}

function currentPostalAddresses(caseId: string, broker: Broker, profile: Profile): PostalCycleEntry[] {
  const { values, missing } = identifiersForBroker(broker, profile);
  const { name } = values;
  if (missing.length || typeof name !== 'string') return [];
  const coverage = coverageStatuses(caseId);
  return identifierTargetEntries(values).filter(({ field, key }) => field === 'address' && coverage.get(key) !== 'suppressed')
    .map(({ key, value }) => ({ key, values: { name, address: value } }));
}

export function postalCycleEntries(caseId: string, broker: Broker, profile: Profile, roundTargets?: readonly string[]) {
  const remaining = postalCycleTargets(caseId);
  const targets = roundTargets && new Set(roundTargets);
  const pending = remaining && new Set(remaining);
  return currentPostalAddresses(caseId, broker, profile).filter(({ key }) =>
    (!targets || targets.has(key)) && (!pending || pending.has(key)));
}

export function finishPostalTarget(caseId: string) {
  const remaining = postalCycleTargets(caseId);
  if (!remaining) return;
  const completed = lastSubmittedPostalTarget(caseId);
  if (typeof completed === 'string' && completed) savePostalTargets(caseId, remaining.filter((key) => key !== completed));
}

export function stopPostalCycle(caseId: string) {
  db.prepare('UPDATE office_postal_progress SET remaining=NULL WHERE case_id=? AND remaining IS NOT NULL').run(caseId);
}

export function postalReplyNeedsReference(caseId: string) {
  return !!db.prepare(`
    SELECT 1 FROM cases c JOIN office_postal_progress q ON q.case_id=c.id
    JOIN office_tasks t ON t.id=${latestPostalOfficeTask}
    LEFT JOIN office_outbox o ON o.task=t.id
    WHERE c.id=? AND (o.postal_target IS NOT NULL OR (o.job IS NULL AND t.stage<>'submitted'))
  `).get(caseId);
}

export function matchesPostalDraft(
  caseId: string,
  broker: Broker,
  profile: Profile,
  payload: Pick<MailDraft, 'identifierKeys' | 'targetedIdentifierKeys'>,
  pinnedTarget: string | null,
) {
  return currentPostalAddresses(caseId, broker, profile).some(({ key, values }) =>
    (!pinnedTarget || pinnedTarget === key) &&
    withinIdentifierScope(payload.identifierKeys, new Set(identifierKeys(values)), true) &&
    (!pinnedTarget && payload.targetedIdentifierKeys === undefined ||
      withinIdentifierScope(payload.targetedIdentifierKeys, new Set([key]), true)));
}
