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
      .all(at, limit);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const retentionDays = mailCopyRetentionDays();
  console.log('Kalenderdienst bereit.');
  const idleMs = 30_000;
  const backlogMs = 250;
  const tasks = [
    () => scheduleCoverage(),
    () => scheduleAutomaticMail(),
    scheduleChangedMail,
    () => scheduleProfileRetries(),
    () => scheduleCycles(),
    (cursor) => scheduleDueFollowups(now(), cursor),
    () => scheduleRecipientFollowups(),
    processOfficeAutomation,
    () => flagDue(),
    () => discardExpiredVerifications(),
    () => discardExpiredFamilyInvites(),
    () => discardExpiredAccountSessions(),
    () => discardExpiredAccountLimits(),
    () => discardExpiredGmailChallenges(),
    () => discardExpiredGuestDemos(),
    () => discardExpiredMailCopies(retentionDays),
  ].map((run) => ({ run, cursor: undefined, next: 0 }));

  for (;;) {
    const time = performance.now();
    for (const task of tasks) {
      if (task.next > time) continue;
      try {
        task.cursor = task.run(task.cursor);
        task.next = performance.now() + (task.cursor ? backlogMs : idleMs);
      } catch (error) {
        const code = error.errcode & 255;
        if (error.code !== 'ERR_SQLITE_ERROR' || (code !== 5 && code !== 6)) throw error;
        task.next = performance.now() + 1000 + Math.random() * 500;
      }
    }
    await delay(Math.max(0, Math.min(...tasks.map(({ next }) => next)) - performance.now()));
  }
}
