import { describe, expect, it } from 'vitest';
import {
  addMonths,
  isNonWorkingDay,
  onDeadline,
  onReply,
  onRobotFiled,
  periodEnd,
  responseDeadline,
} from '../src/index.ts';

const now = new Date('2026-12-06T12:00:00Z');
const base = {
  case: { status: 'sent' as const, outcome: null, round: 1 },
  request: {
    status: 'delivered' as const,
    jurisdiction: 'gdpr' as const,
    sentAt: new Date('2026-11-01T00:00:00Z'),
    dueAt: new Date('2026-12-01T00:00:00Z'),
    followupsSent: 0,
    identityRepliesSent: 0,
  },
};

describe('deadlines', () => {
  it('adds calendar months and clamps to the month end', () => {
    expect(addMonths(new Date('2026-01-31T00:00:00Z'), 1).toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(addMonths(new Date('2026-03-15T08:00:00Z'), 3).toISOString()).toBe('2026-06-15T08:00:00.000Z');
  });

  it('ends a period after its last day, moved past weekends and shared holidays, plus one working day', () => {
    // Received Monday 2 November 2026: one month ends with Wednesday 2 December. A national holiday could carry it
    // to Thursday the 3rd, so a reminder may go out on the 4th.
    expect(periodEnd(new Date('2026-11-02T15:00:00Z'), { months: 1 }).toISOString()).toBe('2026-12-04T12:00:00.000Z');
    // The month ends on Saturday 5 December: the period runs to Monday the 7th, at most to Tuesday the 8th.
    expect(periodEnd(new Date('2026-11-05T09:00:00Z'), { months: 1 }).toISOString()).toBe('2026-12-09T12:00:00.000Z');
    // 25 and 26 December 2026 are a Friday and a Saturday: the period runs to Monday the 28th, at most the 29th.
    expect(periodEnd(new Date('2026-11-25T09:00:00Z'), { months: 1 }).toISOString()).toBe('2026-12-30T12:00:00.000Z');
    // Easter 2027 is on 28 March: Good Friday the 26th, the weekend and Easter Monday move it to Tuesday the 30th.
    expect(periodEnd(new Date('2027-02-26T09:00:00Z'), { months: 1 }).toISOString()).toBe('2027-04-01T12:00:00.000Z');
    // Tuesday 3 October 2028 is a holiday in Germany only: there the period runs to Wednesday the 4th.
    expect(periodEnd(new Date('2028-09-03T10:00:00Z'), { months: 1 }).toISOString()).toBe('2028-10-05T12:00:00.000Z');
    expect(responseDeadline(new Date('2026-05-01T00:00:00Z'), 'ccpa').toISOString()).toBe('2026-06-17T12:00:00.000Z');
    expect(responseDeadline(new Date('2026-11-02T10:00:00Z'), 'ch-fadp').toISOString()).toBe(
      '2026-12-04T12:00:00.000Z',
    );
    expect(responseDeadline(new Date('2026-11-02T10:00:00Z'), 'gdpr').toISOString()).toBe('2026-12-04T12:00:00.000Z');
  });

  it('knows the holidays that move a deadline', () => {
    for (const day of [
      '2026-01-01',
      '2026-04-03',
      '2026-04-06',
      '2026-05-01',
      '2026-05-14',
      '2026-05-25',
      '2026-12-25',
    ]) {
      expect(isNonWorkingDay(new Date(`${day}T10:00:00Z`)), day).toBe(true);
    }
    for (const day of ['2026-04-02', '2026-04-07', '2026-10-05', '2026-12-28']) {
      expect(isNonWorkingDay(new Date(`${day}T10:00:00Z`)), day).toBe(false);
    }
  });
});

describe('onReply', () => {
  const due = base.request.dueAt;
  const waitsFor = (at: Date) => ({ type: 'schedule-deadline', at });

  it('completes the case on a confirmed deletion and plans the next round', () => {
    const t = onReply(base, { label: 'deleted', confidence: 0.85, rule: 'x' }, now, { intervalMonths: 3 });
    expect(t.case).toMatchObject({ status: 'completed', outcome: 'deleted' });
    expect(t.request).toMatchObject({ status: 'closed', outcome: 'deleted' });
    expect(t.actions).toContainEqual({ type: 'schedule-next-round', at: new Date('2027-03-06T12:00:00Z') });
  });

  it('records a refusal and repeats the request at the next round on its own', () => {
    const t = onReply(base, { label: 'rejected', confidence: 0.85, rule: 'x' }, now, { intervalMonths: 3 });
    const next = new Date('2027-03-06T12:00:00Z');
    expect(t.case).toMatchObject({ status: 'completed', outcome: 'rejected', nextActionAt: next });
    expect(t.actions).toEqual([{ type: 'schedule-next-round', at: next }]);
    expect(t.event.type).toBe('case.rejected');
  });

  it('moves the deadline to the end of an announced extension, at most 90 days where the law sets none', () => {
    const t = onReply(base, { label: 'extension', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    // Three months from Sunday 1 November 2026 end with Monday 1 February 2027, at most with Tuesday the 2nd.
    expect(t.request).toMatchObject({ status: 'replied', dueAt: new Date('2027-02-03T12:00:00Z') });
    expect(t.actions).toEqual([waitsFor(new Date('2027-02-03T12:00:00Z'))]);
    const swiss = { ...base, request: { ...base.request, jurisdiction: 'ch-fadp' as const } };
    const capped = onReply(swiss, { label: 'extension', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    // 90 days from 1 November 2026 end with Saturday 30 January 2027: Monday 1 February, at most Tuesday the 2nd.
    expect(capped.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: new Date('2027-02-03T12:00:00Z') });
  });

  it('pushes back once on form demands, lets the robot file where it can, and then waits for the deadline', () => {
    for (const jurisdiction of ['gdpr', 'uk-gdpr', 'ch-fadp'] as const) {
      const current = { ...base, request: { ...base.request, jurisdiction } };
      const first = onReply(current, { label: 'use-form', confidence: 0.75, rule: 'x' }, now, { intervalMonths: 3 });
      expect(first.case.status).toBe('awaiting-reply');
      expect(first.request).toMatchObject({ status: 'replied', formRepliesSent: 1, dueAt: due });
      expect(first.actions).toEqual([{ type: 'send-form-pushback' }, waitsFor(due)]);
      expect(first.event.type).toBe('reply.form-pushback');

      const second = onReply(
        { ...current, request: { ...current.request, formRepliesSent: 1 } },
        { label: 'use-form', confidence: 0.75, rule: 'x' },
        now,
        { intervalMonths: 3 },
      );
      expect(second.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: due });
      expect(second.actions).toEqual([waitsFor(due)]);
      expect(second.event.type).toBe('reply.form-required');
    }
    // Under the CCPA and for other requests there is no pushback: the deadline takes its course.
    const ccpa = onReply(
      { ...base, request: { ...base.request, jurisdiction: 'ccpa' as const } },
      { label: 'use-form', confidence: 0.75, rule: 'x' },
      now,
      { intervalMonths: 3 },
    );
    expect(ccpa.case.status).toBe('awaiting-reply');
    expect(ccpa.actions).toEqual([waitsFor(due)]);
    // Where our robot can use the broker's form, it files there right away.
    const robot = onReply(base, { label: 'use-form', confidence: 0.75, rule: 'x' }, now, {
      intervalMonths: 3,
      formRobot: true,
    });
    expect(robot.actions).toEqual([{ type: 'file-form' }, waitsFor(due)]);
    expect(robot.event.type).toBe('reply.form-robot');
  });

  it('answers a demand for an original authorisation once and waits for a confirmation link to take its course', () => {
    const original = onReply(base, { label: 'authorization-original', confidence: 0.8, rule: 'x' }, now, {
      intervalMonths: 3,
    });
    expect(original.case.status).toBe('awaiting-reply');
    expect(original.actions).toEqual([{ type: 'send-form-pushback' }, waitsFor(due)]);
    const again = onReply(
      { ...base, request: { ...base.request, formRepliesSent: 1 } },
      { label: 'authorization-original', confidence: 0.8, rule: 'x' },
      now,
      { intervalMonths: 3 },
    );
    expect(again.actions).toEqual([waitsFor(due)]);
    expect(again.event.type).toBe('reply.authorization-original');
    const link = onReply(base, { label: 'confirmation-link', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    expect(link.case.status).toBe('awaiting-reply');
    expect(link.actions).toEqual([waitsFor(due)]);
  });

  it('answers the first identity request itself and ends the round when the broker insists', () => {
    const first = onReply(base, { label: 'identity-required', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    // The period runs again from our answer on Sunday 6 December: one month ends with Wednesday 6 January, at most
    // with Thursday the 7th.
    const restarted = new Date('2027-01-08T12:00:00Z');
    expect(first.actions).toEqual([{ type: 'send-identity-reply' }, waitsFor(restarted)]);
    expect(first.request).toMatchObject({ identityRepliesSent: 1, dueAt: restarted });
    const second = onReply(
      { ...base, request: { ...base.request, identityRepliesSent: 1 } },
      { label: 'identity-required', confidence: 0.8, rule: 'x' },
      now,
      { intervalMonths: 3 },
    );
    expect(second.case).toMatchObject({ status: 'completed', outcome: 'rejected' });
    expect(second.actions).toEqual([{ type: 'schedule-next-round', at: new Date('2027-03-06T12:00:00Z') }]);
    expect(second.event.type).toBe('reply.identity-insisted');
  });

  it('asks once for a clear answer to an unclear reply, ignores auto-replies and untrusted mail', () => {
    const unclear = onReply(base, { label: 'unknown', confidence: 0, rule: null }, now, { intervalMonths: 3 });
    expect(unclear.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: due });
    expect(unclear.actions).toEqual([{ type: 'send-clarification' }, waitsFor(due)]);
    expect(unclear.event.type).toBe('reply.unclear');
    const weak = onReply(base, { label: 'deleted', confidence: 0.4, rule: 'x' }, now, { intervalMonths: 3 });
    expect(weak.case.status).toBe('awaiting-reply');
    expect(weak.actions).toEqual([{ type: 'send-clarification' }, waitsFor(due)]);
    const again = onReply(base, { label: 'unknown', confidence: 0, rule: null }, now, {
      intervalMonths: 3,
      clarificationSent: true,
    });
    expect(again.actions).toEqual([waitsFor(due)]);
    expect(again.event.type).toBe('reply.noted');
    const untrusted = onReply(base, { label: 'deleted', confidence: 0.9, rule: 'x' }, now, {
      intervalMonths: 3,
      untrusted: true,
    });
    expect(untrusted).toMatchObject({ case: {}, request: {}, actions: [], event: { type: 'reply.unverified' } });
    expect(
      onReply(base, { label: 'auto-reply', confidence: 0.9, rule: 'x' }, now, { intervalMonths: 3 }).actions,
    ).toEqual([]);
  });

  it('retries a bounced request after a while instead of waiting for anybody', () => {
    const t = onReply(base, { label: 'bounce', confidence: 0.95, rule: 'bounce' }, now, { intervalMonths: 3 });
    const retry = new Date('2026-12-20T12:00:00Z');
    expect(t.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: retry });
    expect(t.request).toMatchObject({ status: 'failed' });
    expect(t.actions).toEqual([{ type: 'schedule-next-round', at: retry }]);
  });

  it('lets an operator reopen a wrongly closed case', () => {
    const wronglyClosed = {
      case: { status: 'completed' as const, outcome: 'rejected' as const, round: 1 },
      request: { ...base.request, status: 'closed' as const },
    };
    const reopened = onReply(wronglyClosed, { label: 'acknowledged', confidence: 1, rule: 'operator' }, now, {
      intervalMonths: 3,
      fromOperator: true,
    });
    expect(reopened.case).toMatchObject({ status: 'awaiting-reply', outcome: null });
    expect(reopened.request).toMatchObject({ status: 'replied', outcome: null, closedAt: null });
  });
});

describe('onDeadline', () => {
  it('sends one reminder, then marks the broker unresponsive and plans the next round', () => {
    const first = onDeadline(base, now, { intervalMonths: 3 })!;
    expect(first.actions[0]).toEqual({ type: 'send-followup' });
    expect(first.request.followupsSent).toBe(1);
    const later = onDeadline(
      {
        ...base,
        request: {
          ...base.request,
          status: 'overdue' as const,
          followupsSent: 1,
          dueAt: new Date('2026-12-05T00:00:00Z'),
        },
      },
      now,
      { intervalMonths: 3 },
    )!;
    expect(later.case).toMatchObject({ status: 'completed', outcome: 'unresponsive' });
    expect(later.actions).toEqual([{ type: 'schedule-next-round', at: new Date('2027-03-06T12:00:00Z') }]);
    expect(
      onDeadline({ ...base, request: { ...base.request, status: 'closed' as const, followupsSent: 1 } }, now, {
        intervalMonths: 3,
      }),
    ).toBeNull();
  });

  it('ends the round without a reminder where the broker answers the person, not us', () => {
    const filed = { ...base, request: { ...base.request, repliesTo: 'person' as const } };
    const t = onDeadline(filed, now, { intervalMonths: 3 })!;
    expect(t.case).toMatchObject({ status: 'completed', outcome: 'unresponsive' });
    expect(t.actions.some((action) => action.type === 'send-followup')).toBe(false);
  });

  it('does nothing before the deadline', () => {
    expect(
      onDeadline({ ...base, request: { ...base.request, dueAt: new Date('2027-01-01T00:00:00Z') } }, now, {
        intervalMonths: 3,
      }),
    ).toBeNull();
  });
});

describe('onRobotFiled', () => {
  it('starts the deadline, or completes the round when the page itself confirms the removal', () => {
    const queued = { ...base, request: { ...base.request, status: 'queued' as const, sentAt: null, dueAt: null } };
    const waiting = onRobotFiled(queued, now, { repliesTo: 'us', intervalMonths: 3 });
    expect(waiting.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: responseDeadline(now, 'gdpr') });
    expect(waiting.request).toMatchObject({ status: 'sent', submittedBy: 'robot', sentAt: now, repliesTo: null });
    const confirmed = onRobotFiled(queued, now, { repliesTo: 'person', outcome: 'deleted', intervalMonths: 3 });
    expect(confirmed.case).toMatchObject({ status: 'completed', outcome: 'deleted' });
    expect(confirmed.request).toMatchObject({ status: 'closed', outcome: 'deleted', repliesTo: 'person' });
    expect(confirmed.actions).toContainEqual({ type: 'schedule-next-round', at: new Date('2027-03-06T12:00:00Z') });
  });
});
