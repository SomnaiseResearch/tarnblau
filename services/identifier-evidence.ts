import { db, unseal } from './store.ts';
import type { CaseRecord } from './engine-types.ts';
import type { EventRow } from './flow-types.ts';

type IdentifierEvent = {
  status: string;
  at: string | null;
  eventId: number | null;
};

// A database from an older release can establish a prior result without proving when it occurred.
const preservePriorResult = db.prepare(`
  INSERT INTO case_identifier_history(case_id,identifier_key,status,event_id)
  SELECT r.case_id,r.identifier_key,r.status,NULL FROM case_identifier_results r
  WHERE r.case_id=? AND r.identifier_key=? AND NOT EXISTS (
    SELECT 1 FROM case_identifier_history h WHERE h.case_id=r.case_id AND h.identifier_key=r.identifier_key
  )
`);
const linkEvent = db.prepare(`
  INSERT INTO case_identifier_history(case_id,identifier_key,status,event_id)
  SELECT case_id,?,kind,id FROM events WHERE id=? AND case_id=? AND space=?
  ON CONFLICT(case_id,identifier_key,event_id) DO NOTHING
`);

const setLatestOutcome = db.prepare(`
  INSERT INTO case_identifier_results(case_id,identifier_key,status) VALUES(?,?,?)
  ON CONFLICT(case_id,identifier_key) DO UPDATE SET status=excluded.status
  WHERE case_identifier_results.status<>'suppressed'
`);
export function saveIdentifierOutcome(c: Pick<CaseRecord, 'id' | 'space'>, key: string, status: string, events: readonly number[]) {
  if (events.length) {
    preservePriorResult.run(c.id, key);
    for (const event of events) linkEvent.run(key, event, c.id, c.space);
  }
  setLatestOutcome.run(c.id, key, status);
}

export function identifierHistory(caseId: string) {
  const rows = db.prepare(`
    SELECT h.identifier_key,h.status,e.at,h.event_id AS eventId FROM case_identifier_history h
    LEFT JOIN events e ON e.id=h.event_id AND e.case_id=h.case_id
    WHERE h.case_id=? ORDER BY h.id DESC
  `).all(caseId) as (IdentifierEvent & { identifier_key: string })[];
  const result = new Map<string, IdentifierEvent[]>();
  for (const { identifier_key: key, status, at, eventId } of rows) {
    const history = result.get(key);
    const entry = { status, at, eventId };
    if (history) history.push(entry);
    else result.set(key, [entry]);
  }
  return result;
}

export function visibleEvidenceEvents(space: string, caseId: string, coverage: readonly { history: IdentifierEvent[] }[]) {
  const ids = new Set(coverage.flatMap(({ history }) => history.flatMap(({ eventId }) => eventId === null ? [] : [eventId])));
  if (!ids.size) return [];
  const events = db.prepare(`
    SELECT e.id,e.case_id AS caseId,e.kind,e.detail,e.at FROM json_each(?) j JOIN events e ON e.id=j.value
    WHERE e.case_id=? AND e.space=? ORDER BY e.id DESC
  `).all(JSON.stringify([...ids]), caseId, space) as EventRow[];
  return events.map(event => ({ ...event, detail: unseal<string>(event.detail) }));
}
