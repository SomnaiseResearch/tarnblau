import { describe, expect, it } from 'vitest';
import {
  addMonths,
  extendedDeadline,
  isNonWorkingDay,
  onDeadline,
  onPersonFiled,
  onPersonOutcome,
  onReply,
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
  it('completes the case on a confirmed deletion and plans the next round', () => {
    const t = onReply(base, { label: 'deleted', confidence: 0.85, rule: 'x' }, now, { intervalMonths: 3 });
    expect(t.case).toMatchObject({ status: 'completed', outcome: 'deleted' });
    expect(t.request).toMatchObject({ status: 'closed', outcome: 'deleted' });
    expect(t.actions).toContainEqual({ type: 'schedule-next-round', at: new Date('2027-03-06T12:00:00Z') });
  });

  it('shows a refusal and does not repeat it on its own', () => {
    const t = onReply(base, { label: 'rejected', confidence: 0.85, rule: 'x' }, now, { intervalMonths: 3 });
    expect(t.case).toMatchObject({ status: 'completed', outcome: 'rejected', nextActionAt: null });
    expect(t.actions.some((action) => action.type === 'schedule-next-round')).toBe(false);
  });

  it('moves the deadline to the end of an announced extension', () => {
    const t = onReply(base, { label: 'extension', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    // Three months from Sunday 1 November 2026 end with Monday 1 February 2027, at most with Tuesday the 2nd.
    expect(t.request).toMatchObject({ status: 'replied', dueAt: new Date('2027-02-03T12:00:00Z') });
    expect(t.actions).toEqual([{ type: 'schedule-deadline', at: new Date('2027-02-03T12:00:00Z') }]);
    const swiss = { ...base, request: { ...base.request, jurisdiction: 'ch-fadp' as const } };
    const review = onReply(swiss, { label: 'extension', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    expect(review.actions).toEqual([{ type: 'review', reason: 'extension' }]);
  });

  it('pushes back once on GDPR/UK/Swiss form demands under Art. 12(2) and escalates if the broker insists', () => {
    for (const jurisdiction of ['gdpr', 'uk-gdpr', 'ch-fadp'] as const) {
      const current = { ...base, request: { ...base.request, jurisdiction } };
      const first = onReply(current, { label: 'use-form', confidence: 0.75, rule: 'x' }, now, { intervalMonths: 3 });
      expect(first.case.status).toBe('awaiting-reply');
      expect(first.request).toMatchObject({ status: 'replied', formRepliesSent: 1, dueAt: base.request.dueAt });
      expect(first.actions).toEqual([
        { type: 'send-form-pushback' },
        { type: 'schedule-deadline', at: base.request.dueAt },
      ]);
      expect(first.event.type).toBe('reply.form-pushback');

      const second = onReply(
        { ...current, request: { ...current.request, formRepliesSent: 1 } },
        { label: 'use-form', confidence: 0.75, rule: 'x' },
        now,
        { intervalMonths: 3 },
      );
      expect(second.case.status).toBe('action-needed');
      expect(second.actions).toEqual([
        { type: 'review', reason: 'form-required' },
        { type: 'notify', event: 'action-needed' },
      ]);
      expect(second.event.type).toBe('reply.form-required');
    }
    // Under CCPA and generic requests, escalate directly.
    const ccpa = onReply(
      { ...base, request: { ...base.request, jurisdiction: 'ccpa' as const } },
      { label: 'use-form', confidence: 0.75, rule: 'x' },
      now,
      { intervalMonths: 3 },
    );
    expect(ccpa.case.status).toBe('action-needed');
    expect(ccpa.actions).toEqual([
      { type: 'review', reason: 'form-required' },
      { type: 'notify', event: 'action-needed' },
    ]);
  });

  it('hands a demand for an original authorisation or a confirmation link to the person', () => {
    for (const [label, reason, eventType] of [
      ['authorization-original', 'authorization-original', 'reply.authorization-original'],
      ['confirmation-link', 'confirmation-link', 'reply.confirmation-link'],
    ] as const) {
      const t = onReply(base, { label, confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
      expect(t.case.status).toBe('action-needed');
      expect(t.event.type).toBe(eventType);
      expect(t.actions).toEqual([
        { type: 'review', reason },
        { type: 'notify', event: 'action-needed' },
      ]);
    }
    // No reminder while the person decides.
    expect(onDeadline({ ...base, case: { ...base.case, status: 'action-needed' } }, now, { intervalMonths: 3 })).toBe(
      null,
    );
  });

  it('answers the first identity request itself and escalates the second', () => {
    const first = onReply(base, { label: 'identity-required', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    // The period runs again from our answer on Sunday 6 December: one month ends with Wednesday 6 January, at most
    // with Thursday the 7th.
    const restarted = new Date('2027-01-08T12:00:00Z');
    expect(first.actions).toEqual([{ type: 'send-identity-reply' }, { type: 'schedule-deadline', at: restarted }]);
    expect(first.request).toMatchObject({ identityRepliesSent: 1, dueAt: restarted });
    const second = onReply(
      { ...base, request: { ...base.request, identityRepliesSent: 1 } },
      { label: 'identity-required', confidence: 0.8, rule: 'x' },
      now,
      { intervalMonths: 3 },
    );
    expect(second.case.status).toBe('action-needed');
    expect(second.actions).toContainEqual({ type: 'review', reason: 'identity-insisted' });
  });

  it('sends unknown and low-confidence replies to review and ignores auto-replies', () => {
    expect(onReply(base, { label: 'unknown', confidence: 0, rule: null }, now, { intervalMonths: 3 }).actions).toEqual([
      { type: 'review', reason: 'unknown-reply' },
    ]);
    expect(onReply(base, { label: 'deleted', confidence: 0.4, rule: 'x' }, now, { intervalMonths: 3 }).actions).toEqual(
      [{ type: 'review', reason: 'low-confidence' }],
    );
    expect(
      onReply(base, { label: 'deleted', confidence: 0.5, rule: 'x' }, now, {
        intervalMonths: 3,
        reviewReason: 'unexpected-sender',
      }),
    ).toMatchObject({
      actions: [{ type: 'review', reason: 'unexpected-sender' }],
      event: { type: 'reply.review', data: { reason: 'unexpected-sender' } },
    });
    expect(
      onReply(base, { label: 'auto-reply', confidence: 0.9, rule: 'x' }, now, { intervalMonths: 3 }).actions,
    ).toEqual([]);
  });

  it('does not let a delayed acknowledgment or extension overwrite an action-needed case, except after confirmation-link', () => {
    const waiting = { ...base, case: { ...base.case, status: 'action-needed' as const } };
    const ack = onReply(waiting, { label: 'acknowledged', confidence: 0.75, rule: 'x' }, now, {
      intervalMonths: 3,
      waitingEvent: 'reply.form-required',
    });
    expect(ack.case).toEqual({});
    expect(ack.actions).toEqual([]);
    const ext = onReply(waiting, { label: 'extension', confidence: 0.8, rule: 'x' }, now, {
      intervalMonths: 3,
      waitingEvent: 'reply.review',
    });
    expect(ext.case).toEqual({});
    expect(ext.request.dueAt?.toISOString()).toBe('2027-02-03T12:00:00.000Z');

    // After the user clicks a confirmation link, the broker's processing receipt restores awaiting-reply automatically.
    const resumed = onReply(waiting, { label: 'acknowledged', confidence: 0.75, rule: 'x' }, now, {
      intervalMonths: 3,
      waitingEvent: 'reply.confirmation-link',
    });
    const restarted = new Date('2027-01-08T12:00:00Z');
    expect(resumed.case).toMatchObject({ status: 'awaiting-reply', nextActionAt: restarted });
    expect(resumed.request).toMatchObject({ status: 'replied', dueAt: restarted });
    expect(resumed.actions).toEqual([{ type: 'schedule-deadline', at: restarted }]);
  });

  it('lets an operator recover an action-needed or wrongly closed case via auto-reply or acknowledged', () => {
    const waiting = { ...base, case: { ...base.case, status: 'action-needed' as const } };
    const recovered = onReply(waiting, { label: 'auto-reply', confidence: 1, rule: 'operator' }, now, {
      intervalMonths: 3,
      fromOperator: true,
    });
    expect(recovered.case).toMatchObject({ status: 'awaiting-reply', outcome: null });
    expect(recovered.actions).toEqual([{ type: 'schedule-deadline', at: base.request.dueAt }]);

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
  it('sends one reminder, then marks the broker unresponsive', () => {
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
    expect(
      onDeadline({ ...base, request: { ...base.request, status: 'closed' as const, followupsSent: 1 } }, now, {
        intervalMonths: 3,
      }),
    ).toBeNull();
    const replied = onDeadline(
      {
        ...base,
        request: {
          ...base.request,
          status: 'replied' as const,
          followupsSent: 1,
          dueAt: new Date('2026-12-05T00:00:00Z'),
        },
      },
      now,
      { intervalMonths: 3 },
    )!;
    expect(replied.case).toMatchObject({ status: 'completed', outcome: 'unresponsive' });
  });

  it('sends no reminder while an operator looks at the case', () => {
    const inReview = { ...base, case: { ...base.case, status: 'action-needed' as const } };
    expect(onDeadline(inReview, now, { intervalMonths: 3 })).toBeNull();
  });

  it('does nothing before the deadline', () => {
    expect(
      onDeadline({ ...base, request: { ...base.request, dueAt: new Date('2027-01-01T00:00:00Z') } }, now, {
        intervalMonths: 3,
      }),
    ).toBeNull();
  });
});

describe('requests the person files themselves', () => {
  const waiting = {
    case: { status: 'action-needed' as const, outcome: null, round: 1 },
    request: { ...base.request, status: 'draft' as const, sentAt: null, dueAt: null, submittedBy: null },
  };

  it('starts the deadline when the person files a form or letter, and lets the broker answer them', () => {
    const filed = onPersonFiled(waiting, 'assisted', now);
    const due = responseDeadline(now, 'gdpr');
    expect(filed.case).toMatchObject({ status: 'awaiting-reply', outcome: null, nextActionAt: due });
    expect(filed.request).toMatchObject({ status: 'sent', sentAt: now, dueAt: due, submittedBy: 'person' });
    expect(filed.actions).toEqual([{ type: 'schedule-deadline', at: due }]);
    expect(filed.event).toEqual({ type: 'request.filed-by-person', data: { reason: 'assisted' } });
  });

  it('carries on with the broker after a confirmed link, without taking the request over', () => {
    const confirmed = onPersonFiled({ ...waiting, request: { ...base.request } }, 'confirmation', now);
    expect(confirmed.request).toEqual({ status: 'replied', dueAt: responseDeadline(now, 'gdpr') });
    expect(confirmed.event.type).toBe('request.confirmed-by-person');
  });

  it('asks the person at the deadline instead of reminding the broker', () => {
    const filedRequest = { ...base.request, status: 'sent' as const, submittedBy: 'person' as const };
    const asked = onDeadline({ case: { ...base.case, status: 'awaiting-reply' }, request: filedRequest }, now, {
      intervalMonths: 3,
    });
    expect(asked?.actions).toEqual([{ type: 'notify', event: 'action-needed' }]);
    expect(asked?.case.status).toBe('action-needed');
    expect(asked?.event.type).toBe('request.outcome-asked');
    // Our team's filings keep the reminder.
    const team = onDeadline(
      { case: { ...base.case, status: 'awaiting-reply' }, request: { ...filedRequest, submittedBy: 'team' } },
      now,
      { intervalMonths: 3 },
    );
    expect(team?.actions[0]).toEqual({ type: 'send-followup' });
  });

  it('records what the person reports, and refuses reports that do not fit', () => {
    const filed = {
      case: { status: 'awaiting-reply' as const, outcome: null, round: 1 },
      request: {
        ...base.request,
        status: 'sent' as const,
        sentAt: new Date('2026-11-20T10:00:00Z'),
        dueAt: new Date('2026-12-22T12:00:00Z'),
        submittedBy: 'person' as const,
      },
    };
    const options = { intervalMonths: 3 };
    const deleted = onPersonOutcome(filed, 'deleted', now, options);
    expect(deleted?.case).toEqual({ status: 'completed', outcome: 'deleted', nextActionAt: addMonths(now, 3) });
    expect(deleted?.actions).toContainEqual({ type: 'schedule-next-round', at: addMonths(now, 3) });
    expect(deleted?.event).toEqual({ type: 'case.completed', data: { outcome: 'deleted', by: 'person' } });
    // A refusal is not repeated on its own.
    const refused = onPersonOutcome(filed, 'rejected', now, options);
    expect(refused?.case).toMatchObject({ status: 'completed', outcome: 'rejected', nextActionAt: null });
    expect(refused?.actions.some((action) => action.type === 'schedule-next-round')).toBe(false);
    // "No answer" only once the deadline has passed.
    expect(onPersonOutcome(filed, 'unresponsive', now, options)).toBeNull();
    const late = new Date('2026-12-23T09:00:00Z');
    expect(onPersonOutcome(filed, 'unresponsive', late, options)?.case).toMatchObject({
      status: 'completed',
      outcome: 'unresponsive',
    });
    // An extension moves the deadline to three months after the request went out, once.
    const extended = onPersonOutcome(filed, 'extended', now, options);
    expect(extended?.request.dueAt).toEqual(extendedDeadline(filed.request));
    expect(extended?.request.dueAt).toEqual(periodEnd(filed.request.sentAt, { months: 3 }));
    expect(
      onPersonOutcome(
        { ...filed, request: { ...filed.request, dueAt: extended!.request.dueAt! } },
        'extended',
        now,
        options,
      ),
    ).toBeNull();
    expect(extendedDeadline({ jurisdiction: 'ch-fadp', sentAt: filed.request.sentAt })).toBeNull();
    // Only for requests the person filed, and only while the case is open.
    expect(
      onPersonOutcome({ ...filed, request: { ...filed.request, submittedBy: null } }, 'deleted', now, options),
    ).toBeNull();
    expect(
      onPersonOutcome({ ...filed, case: { ...filed.case, status: 'completed' } }, 'deleted', now, options),
    ).toBeNull();
  });
});
