import { pathToFileURL } from 'node:url';
import { discardExpiredVerifications } from './account-verification.js';
import { db, transaction, log, now } from './store.js';
import { scheduleChangedMail, scheduleCoverage, scheduleCycles, scheduleDueFollowups, scheduleProfileRetries } from './flow.js';
import { discardExpiredFamilyInvites } from './family.js';
import { processOfficeAutomation } from './office.js';
import { scheduleRecipientFollowups } from './recipient-notices.js';
export function flagDue() {
  transaction(() => {
    const due = db
      .prepare(
        `SELECT c.* FROM cases c JOIN spaces s ON s.id=c.space WHERE s.demo=0 AND s.paused=0 AND s.mandate IS NOT NULL
      AND c.due IS NOT NULL AND c.due<=? AND c.status IN ('delivered','received','action')
      AND NOT EXISTS (SELECT 1 FROM events e WHERE e.case_id=c.id AND e.kind='deadline' AND e.at>=c.due)`,
      )
      .all(now());
    for (const c of due)
      log(
        c.space,
        c.id,
        'deadline',
        'Die Wiedervorlage ist fällig. Der Dienst prüft den Vorgang.',
      );
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Kalenderdienst bereit.');
  let officeCursor = 0;
  for (;;) {
    scheduleCoverage();
    scheduleChangedMail();
    scheduleProfileRetries();
    scheduleCycles();
    scheduleDueFollowups();
    scheduleRecipientFollowups();
    officeCursor = processOfficeAutomation(officeCursor);
    flagDue();
    discardExpiredVerifications();
    discardExpiredFamilyInvites();
    await new Promise((resolve) => setTimeout(resolve, 30000));
  }
}
