import type { Profile } from './engine-types.ts';
import { db, nextMonth, now, unseal } from './store.ts';

export const awaitingReply = ['sent', 'delivered', 'received', 'testing'];
export const awaitingReplySql = '(' + awaitingReply.map((status) => "'" + status + "'").join(',') + ')';

export function initialReviewDeadline(space: string, at: string) {
  const row = db.prepare('SELECT mode,profile FROM spaces WHERE id=?').get(space);
  if (row?.mode === 'live' && typeof row.profile === 'string' && unseal<Profile>(row.profile).country === 'US-CA')
    return new Date(Date.parse(at) + 45 * 86400000).toISOString();
  return nextMonth(at);
}

export function advanceAfterFollowup(caseId: string, at = now()) {
  db.prepare(
    `
    UPDATE cases SET due=? WHERE id=? AND status IN ${awaitingReplySql} AND (due IS NULL OR due<=?)
  `,
  ).run(nextMonth(at), caseId, at);
}
