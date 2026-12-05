import { latestSingleTargetOfficeTask } from './broker-reply-queue.ts';
import { coverageStatuses, lastSubmittedOfficeTarget } from './identifier-rounds.ts';
import { identifierKeys, identifierTargetEntries, identifiersForBroker, withinIdentifierScope } from './identifiers.ts';
import { db, seal, unseal } from './store.ts';
import { directoryPhoneRoute, privateEmailRoute } from './office-mail-policy.ts';
import type { Broker, IdentifierValues, MailDraft, Profile } from './engine-types.ts';

type CycleEntry = { key: string; values: IdentifierValues };

// These pre-existing columns store opaque identifier keys, including legacy postal rounds.
export function officeCycleTargets(caseId: string): string[] | null {
  const stored = db.prepare('SELECT remaining FROM office_postal_progress WHERE case_id=?').get(caseId)?.remaining;
  if (stored === undefined || stored === null) return null;
  const targets = typeof stored === 'string' ? unseal<unknown>(stored) : null;
  if (!Array.isArray(targets) || !targets.every((key): key is string => typeof key === 'string'))
    throw new Error('Ungültige Kennungen im Schutzlauf.');
  return targets;
}

function saveCycleTargets(caseId: string, targets: readonly string[]) {
  db.prepare(`
    INSERT INTO office_postal_progress(case_id,remaining) VALUES(?,?)
    ON CONFLICT(case_id) DO UPDATE SET remaining=excluded.remaining
  `).run(caseId, targets.length ? seal(targets) : null);
}

export function rememberOfficeCycle(caseId: string, entries: readonly Pick<CycleEntry, 'key'>[]) {
  saveCycleTargets(caseId, entries.map(({ key }) => key));
}

function currentTargets(caseId: string, broker: Broker, profile: Profile): CycleEntry[] {
  const { values, missing } = identifiersForBroker(broker, profile);
  if (missing.length) return [];
  const coverage = coverageStatuses(caseId);
  const singlePrivateEmail = privateEmailRoute(broker);
  const directory = directoryPhoneRoute(broker);
  const entries: CycleEntry[] = [];
  for (const { field, key, value } of identifierTargetEntries(values)) {
    if (coverage.get(key) === 'suppressed') continue;
    if (directory) {
      if (field === 'phone' && typeof values.name === 'string')
        entries.push({ key, values: { name: values.name, phone: value } });
    } else if (field === 'email' && singlePrivateEmail)
      entries.push({ key, values: typeof values.name === 'string' ? { name: values.name, email: value } : { email: value } });
    else if (field === 'advertisingId' && broker.identifiers.length === 1)
      entries.push({ key, values: { advertisingId: value } });
    else if (field === 'address' && typeof values.name === 'string')
      entries.push({ key, values: { name: values.name, address: value } });
  }
  return entries;
}

export function officeCycleEntries(caseId: string, broker: Broker, profile: Profile, roundTargets?: readonly string[]) {
  const remaining = officeCycleTargets(caseId);
  const targets = roundTargets && new Set(roundTargets);
  const pending = remaining && new Set(remaining);
  return currentTargets(caseId, broker, profile).filter(({ key }) =>
    (!targets || targets.has(key)) && (!pending || pending.has(key)));
}

export function finishOfficeTarget(caseId: string) {
  const remaining = officeCycleTargets(caseId);
  if (!remaining) return;
  const completed = lastSubmittedOfficeTarget(caseId);
  if (typeof completed === 'string' && completed) saveCycleTargets(caseId, remaining.filter((key) => key !== completed));
}

export function stopOfficeCycle(caseId: string) {
  db.prepare('UPDATE office_postal_progress SET remaining=NULL WHERE case_id=? AND remaining IS NOT NULL').run(caseId);
}

export function officeReplyNeedsReference(caseId: string) {
  return !!db.prepare(`
    SELECT 1 FROM cases c JOIN office_postal_progress q ON q.case_id=c.id
    JOIN office_tasks t ON t.id=${latestSingleTargetOfficeTask}
    LEFT JOIN office_outbox o ON o.task=t.id
    WHERE c.id=? AND (o.postal_target IS NOT NULL OR (o.job IS NULL AND t.stage<>'submitted'))
  `).get(caseId);
}

export function matchesOfficeTarget(
  caseId: string,
  broker: Broker,
  profile: Profile,
  payload: Pick<MailDraft, 'identifierKeys' | 'targetedIdentifierKeys'>,
  pinnedTarget: string | null,
) {
  if ((directoryPhoneRoute(broker) || privateEmailRoute(broker) || broker.identifiers.includes('advertisingId')) &&
      !pinnedTarget) return false;
  return currentTargets(caseId, broker, profile).some(({ key, values }) =>
    (!pinnedTarget || pinnedTarget === key) &&
    withinIdentifierScope(payload.identifierKeys, new Set(identifierKeys(values)), true) &&
    (!pinnedTarget && payload.targetedIdentifierKeys === undefined ||
      withinIdentifierScope(payload.targetedIdentifierKeys, new Set([key]), true)));
}
