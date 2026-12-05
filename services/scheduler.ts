import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { discardExpiredVerifications } from './account-verification.ts';
import { db, transaction, log, now } from './store.ts';
import { scheduleChangedMail, scheduleCoverage, scheduleCycles, scheduleDueFollowups, scheduleProfileRetries } from './flow.ts';
import { discardExpiredFamilyInvites } from './family.ts';
import { processOfficeAutomation } from './office.ts';
import { scheduleAutomaticMail } from './pilot.ts';
import { scheduleRecipientFollowups } from './recipient-notices.ts';
import { mailCopyRetentionDays } from './production-check.ts';
import {
  discardExpiredAccountLimits, discardExpiredAccountSessions, discardExpiredGmailChallenges, discardExpiredGuestDemos,
  discardExpiredMailCopies,
} from './retention.ts';
export function flagDue(at = now()) {
  const limit = 50;
  return transaction(() => {
    const due = db
      .prepare(
        `SELECT c.id,c.space FROM cases c JOIN spaces s ON s.id=c.space WHERE s.demo=0 AND s.paused=0 AND s.mandate IS NOT NULL
      ${process.env.PRIVACY_DEPLOYMENT === 'production' ? "AND s.mode='live'" : ''}
      AND c.due IS NOT NULL AND c.due<=? AND c.status IN ('delivered','received','action')
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.case_id=c.id AND e.kind='deadline' AND e.at>=c.due)
      ORDER BY c.due,c.id LIMIT ?`,
      )
      .all(at, limit) as { id: string; space: string }[];
    for (const c of due)
      log(
        c.space,
        c.id,
        'deadline',
        'Die Wiedervorlage ist fällig. Der Dienst prüft den Vorgang.',
        at,
      );
    return due.length === limit;
  });
}

function withCursor<T>(initial: T, advance: (cursor: T) => T) {
  let cursor = initial;
  return () => {
    cursor = advance(cursor);
    return Boolean(cursor);
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const retentionDays = mailCopyRetentionDays();
  console.log('Kalenderdienst bereit.');
  const idleMs = 30_000;
  const backlogMs = 250;
  const tasks = [
    () => scheduleCoverage(),
    () => scheduleAutomaticMail(),
    withCursor(0, scheduleChangedMail),
    () => scheduleProfileRetries(),
    () => scheduleCycles(),
    withCursor<ReturnType<typeof scheduleDueFollowups>>(null, cursor => scheduleDueFollowups(now(), cursor)),
    () => scheduleRecipientFollowups(),
    withCursor(0, processOfficeAutomation),
    () => flagDue(),
    () => discardExpiredVerifications(),
    () => discardExpiredFamilyInvites(),
    () => discardExpiredAccountSessions(),
    () => discardExpiredAccountLimits(),
    () => discardExpiredGmailChallenges(),
    () => discardExpiredGuestDemos(),
    () => discardExpiredMailCopies(retentionDays),
  ].map((run) => ({ run, next: 0 }));

  for (;;) {
    const time = performance.now();
    for (const task of tasks) {
      if (task.next > time) continue;
      try {
        const more = task.run();
        task.next = performance.now() + (more ? backlogMs : idleMs);
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR' &&
          'errcode' in error && typeof error.errcode === 'number')) throw error;
        const code = error.errcode & 255;
        if (code !== 5 && code !== 6) throw error;
        task.next = performance.now() + 1000 + Math.random() * 500;
      }
    }
    await delay(Math.max(0, Math.min(...tasks.map(({ next }) => next)) - performance.now()));
  }
}
