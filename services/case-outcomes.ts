import type { SQLOutputValue } from 'node:sqlite';
import type { Broker, CaseRecord } from './engine-types.ts';
import { db, log, now, seal, setStatus, unseal } from './store.ts';

type SuppressionCase = Pick<CaseRecord, 'id' | 'space'> & Partial<Pick<CaseRecord, 'status'>>;
type SuppressionInput = { suppressionScope?: unknown; erasureConfirmed?: unknown };
type SuppressionRow = { scope: string; confirmed_at: string; erased: number };

export const terminalOutcomes: readonly string[] = ['confirmed', 'no_match', 'declined', 'restricted', 'suppressed', 'unlisted'];
export function supportsOutcome(broker: Pick<Broker, 'removalScope'> | undefined, status: string) {
  return status !== 'unlisted' || broker?.removalScope === 'directory_listing';
}
export function suppressionRequest(broker: Pick<Broker, 'suppression'> | undefined) {
  const confirmation = ' Please confirm the scope of any suppression separately from erasure.';
  if (broker?.suppression === 'preventive')
    return (
      'Please add the minimum identifier necessary to your do-not-collect list even if you hold no matching profile today.' +
      confirmation
    );
  return (
    'If you offer an ongoing suppression list, please prevent this profile from being listed again using only the minimum identifier necessary.' +
    confirmation
  );
}

export function permitsNewOutcome(current: string, requested: string) {
  return (
    !terminalOutcomes.includes(current) ||
    (['confirmed', 'restricted'].includes(current) && requested === 'suppressed') ||
    (current === 'suppressed' && requested === 'confirmed') ||
    (current === 'unlisted' && ['confirmed', 'suppressed'].includes(requested))
  );
}

function suppressionData(row: SuppressionRow) {
  return { scope: unseal<string>(row.scope), confirmedAt: row.confirmed_at, erasureConfirmed: !!row.erased };
}

export function suppressionDetails(caseId: unknown) {
  if (typeof caseId !== 'string') return null;
  const row = db
    .prepare('SELECT scope,confirmed_at,erased FROM case_suppressions WHERE case_id=?')
    .get(caseId) as SuppressionRow | undefined;
  return row ? suppressionData(row) : null;
}
export function pastSuppressions(caseId: unknown) {
  if (typeof caseId !== 'string') return [];
  const rows = db.prepare(`
    SELECT scope,confirmed_at,erased FROM case_suppression_history WHERE case_id=? ORDER BY id DESC
  `).all(caseId) as SuppressionRow[];
  return rows.map(suppressionData);
}

// Use only inside the same transaction that verifies the response and its association with the case.
export function applySuppressionOutcome(
  c: SuppressionCase | Readonly<Record<string, SQLOutputValue>>,
  status: string,
  input: SuppressionInput,
  note: string,
  at = now(),
) {
  if (status !== 'suppressed' && (c.status !== 'suppressed' || status !== 'confirmed')) return null;
  const { id, space } = c;
  if (typeof id !== 'string' || typeof space !== 'string') throw new Error('Ungültiger Vorgang.');
  if (status === 'suppressed') {
    const scope = typeof input.suppressionScope === 'string' ? input.suppressionScope.trim() : '';
    if (!scope || scope.length > 200 || /[\x00-\x1f\x7f]/.test(scope))
      throw Object.assign(
        new Error('Für eine dauerhafte Sperre wird der belegte Datenbestand oder Dienst benötigt.'),
        { status: 400 },
      );
    const erased = c.status === 'confirmed' || input.erasureConfirmed === true;
    db.prepare('INSERT INTO case_suppressions(case_id,scope,confirmed_at,erased) VALUES(?,?,?,?)').run(
      id,
      seal(scope),
      at,
      +erased,
    );
    const events = [];
    if (erased && c.status !== 'confirmed') events.push(log(space, id, 'confirmed', note, at));
    events.push(setStatus({ id, space }, 'suppressed', note, at));
    return events;
  }
  const changed = db
    .prepare('UPDATE case_suppressions SET erased=1 WHERE case_id=? AND erased=0')
    .run(id);
  return changed.changes ? [log(space, id, 'confirmed', note, at)] : [];
}
