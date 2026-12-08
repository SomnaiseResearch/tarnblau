import type { MailSettings } from '@tarnblau/mail';
import { mailProblems, visibleText } from '@tarnblau/mail/testing';
import { describe, expect, it } from 'vitest';
import { type DigestCounts, digestCounts, digestMail, digestPeriod } from '../src/digest.ts';

const settings: MailSettings = {
  brand: 'Tarnblau',
  origin: 'https://tarnblau.example',
  operator: { name: 'Example Operator GmbH', address: 'Example Street 1, 10115 Berlin', legal: ['HRB 1'] },
};
const period = { from: new Date('2026-11-30T07:00:00Z'), to: new Date('2026-12-07T07:00:00Z') };
const none: DigestCounts = { replies: 0, deleted: 0, noData: 0, sent: 0, late: 0, team: 0, you: 0 };
const flat = (value: string) => value.replace(/\s+/g, ' ').trim();

describe('weekly digest', () => {
  it('counts replies, outcomes and deadlines from the timeline', () => {
    expect(
      digestCounts([
        { type: 'case.completed', outcome: 'deleted', n: 2 },
        { type: 'case.completed', outcome: 'suppressed', n: 1 },
        { type: 'case.completed', outcome: 'no-data', n: 3 },
        { type: 'case.rejected', outcome: null, n: 1 },
        { type: 'reply.acknowledged', outcome: null, n: 4 },
        { type: 'reply.review', outcome: null, n: 1 },
        { type: 'request.sent', outcome: null, n: 20 },
        { type: 'request.overdue', outcome: null, n: 2 },
        { type: 'case.unresponsive', outcome: null, n: 1 },
        { type: 'request.bounced', outcome: null, n: 1 },
        { type: 'request.failed', outcome: null, n: 1 },
        { type: 'case.created', outcome: null, n: 20 },
        { type: 'reply.form-pushback', outcome: null, n: 1 },
        { type: 'reply.info-provided', outcome: null, n: 1 },
        { type: 'request.redirected', outcome: null, n: 1 },
        { type: 'reply.confirmation-link', outcome: null, n: 1 },
        { type: 'reply.form-required', outcome: null, n: 1 },
        { type: 'reply.authorization-original', outcome: null, n: 1 },
      ]),
    ).toEqual({ replies: 16, deleted: 3, noData: 3, sent: 20, late: 3, team: 3, you: 3 });
  });

  for (const locale of ['de', 'en'] as const) {
    for (const [name, counts, tiles] of [
      ['one tile', { ...none, sent: 14 }, 1],
      ['two tiles', { ...none, replies: 3, deleted: 2 }, 2],
      ['three tiles', { ...none, replies: 3, deleted: 1, late: 1 }, 3],
      ['every tile', { replies: 9, deleted: 4, noData: 3, sent: 38, late: 2, team: 1, you: 1 }, 7],
    ] as const) {
      it(`renders ${name} in ${locale}`, () => {
        const mail = digestMail(counts, locale, settings, period);
        expect(mailProblems(mail.html, { lang: locale, maxBytes: 55 * 1024 })).toEqual([]);
        expect(mail.html.match(/<td class="tile /g)).toHaveLength(tiles);
        // An odd number of tiles ends with one tile across the row.
        expect(mail.html.match(/<td class="tile [^"]*" width="48%"/g)?.length ?? 0).toBe(tiles % 2 ? tiles - 1 : tiles);
        const settingsPath = locale === 'de' ? '/de/einstellungen' : '/en/settings';
        const overviewPath = locale === 'de' ? '/de/uebersicht' : '/en/overview';
        expect(mail.html).toContain(`href="https://tarnblau.example${settingsPath}"`);
        expect(mail.html).toContain(`href="https://tarnblau.example${overviewPath}"`);
        expect(mail.text).toContain(`https://tarnblau.example${settingsPath}`);
        expect(`${mail.subject}${mail.text}`).not.toMatch(/[\u2013\u2014]/);
        const visible = flat(visibleText(mail.html));
        for (const line of mail.text.split('\n').filter((value) => value.length > 25 && !value.includes('http'))) {
          expect(visible).toContain(flat(line.replace(/^ *\d+ {2}(.*) · (.*)$/, '$1 $2')));
        }
      });
    }
  }

  it('links replies and deletions in one sentence, because deletions are among the replies', () => {
    const en = digestMail({ ...none, replies: 3, deleted: 2 }, 'en', settings, period);
    expect(en.subject).toBe('Your week with Tarnblau: 3 new replies');
    expect(en.text).toContain(
      'Hello, 3 replies from brokers came in this week, and 2 of them confirm that your data is deleted or blocked.',
    );
    const de = digestMail({ ...none, replies: 1, deleted: 1 }, 'de', settings, period);
    expect(de.subject).toBe('Deine Woche bei Tarnblau: 1 neue Antwort');
    expect(de.text).toContain('Sie bestätigt, dass deine Daten gelöscht oder gesperrt sind.');
    const quiet = digestMail({ ...none, sent: 14 }, 'en', settings, period);
    expect(quiet.subject).toBe('Your week with Tarnblau: 14 requests sent');
    expect(quiet.text).toContain('Hello, here’s what happened this week. You don’t need to do anything.');
  });

  it('leads with brokers that wait for the person and never says there is nothing to do then', () => {
    const de = digestMail({ ...none, you: 2, replies: 2 }, 'de', settings, period);
    expect(de.subject).toBe('Deine Woche bei Tarnblau: 2 Broker warten auf dich');
    expect(de.text).toContain('2 Broker warten auf dich. Was du tun kannst, steht im Dashboard.');
    expect(de.text).not.toContain('Du musst nichts tun.');
    const en = digestMail({ ...none, you: 1 }, 'en', settings, period);
    expect(en.text).toContain('One broker is waiting for you. Your dashboard shows what you can do.');
    expect(en.text).not.toContain('You don’t need to do anything.');
  });

  it('separates headline parts for screen readers and keeps the period on its own line', () => {
    const mail = digestMail({ ...none, replies: 3 }, 'en', settings, period);
    expect(visibleText(mail.html)).toContain('Your week:\n3 new replies.');
    expect(visibleText(mail.html)).toContain('30 November to 7 December 2026');
  });

  it('writes periods without dashes', () => {
    const day = (value: string) => new Date(`${value}T08:00:00Z`);
    expect(digestPeriod(day('2026-12-01'), day('2026-12-07'), 'en')).toBe('1 to 7 December 2026');
    expect(digestPeriod(day('2026-12-01'), day('2026-12-07'), 'de')).toBe('1. bis 7. Dezember 2026');
    expect(digestPeriod(day('2026-11-30'), day('2026-12-07'), 'de')).toBe('30. November bis 7. Dezember 2026');
    expect(digestPeriod(day('2026-12-28'), day('2027-01-04'), 'en')).toBe('28 December 2026 to 4 January 2027');
  });
});
