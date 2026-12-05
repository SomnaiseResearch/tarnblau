import { db, log, now, seal, setStatus, unseal } from './store.js';

export const terminalOutcomes = ['confirmed', 'no_match', 'declined', 'restricted', 'suppressed'];
export function suppressionRequest(broker) {
  const confirmation = ' Please confirm the scope of any suppression separately from erasure.';
  if (broker.suppression === 'preventive')
    return (
      'Please add the minimum identifier necessary to your do-not-collect list even if you hold no matching profile today.' +
      confirmation
    );
  return (
    'If you offer an ongoing suppression list, please prevent this profile from being listed again using only the minimum identifier necessary.' +
    confirmation
  );
}

export function permitsNewOutcome(current, requested) {
  return (
    !terminalOutcomes.includes(current) ||
    (['confirmed', 'restricted'].includes(current) && requested === 'suppressed') ||
    (current === 'suppressed' && requested === 'confirmed')
  );
}

export function suppressionDetails(caseId) {
  const row = db
    .prepare('SELECT scope,confirmed_at,erased FROM case_suppressions WHERE case_id=?')
    .get(caseId);
  return row
    ? { scope: unseal(row.scope), confirmedAt: row.confirmed_at, erasureConfirmed: !!row.erased }
    : null;
}
export function pastSuppressions(caseId) {
  return db.prepare(`
    SELECT scope,confirmed_at,erased FROM case_suppression_history WHERE case_id=? ORDER BY id DESC
  `).all(caseId).map((row) => ({
    scope: unseal(row.scope), confirmedAt: row.confirmed_at, erasureConfirmed: !!row.erased,
  }));
}

// Use only inside the same transaction that verifies the response and its association with the case.
export function applySuppressionOutcome(c, status, input, note, at = now()) {
  if (status === 'suppressed') {
    const scope = typeof input.suppressionScope === 'string' ? input.suppressionScope.trim() : '';
    if (!scope || scope.length > 200 || /[\x00-\x1f\x7f]/.test(scope))
      throw Object.assign(
        new Error('Für eine dauerhafte Sperre wird der belegte Datenbestand oder Dienst benötigt.'),
        { status: 400 },
      );
    const erased = c.status === 'confirmed' || input.erasureConfirmed === true;
    db.prepare('INSERT INTO case_suppressions(case_id,scope,confirmed_at,erased) VALUES(?,?,?,?)').run(
      c.id,
      seal(scope),
      at,
      +erased,
    );
    if (erased && c.status !== 'confirmed') log(c.space, c.id, 'confirmed', note, at);
    setStatus(c, 'suppressed', note, at);
    return true;
  }
  if (c.status === 'suppressed' && status === 'confirmed') {
    const changed = db
      .prepare('UPDATE case_suppressions SET erased=1 WHERE case_id=? AND erased=0')
      .run(c.id);
    if (changed.changes) log(c.space, c.id, 'confirmed', note, at);
    return true;
  }
  return false;
}
