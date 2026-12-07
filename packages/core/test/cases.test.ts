import { describe, expect, it } from 'vitest';
import { addMonths, onDeadline, onReply, responseDeadline } from '../src/index.ts';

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
    expect(responseDeadline(new Date('2026-05-01T00:00:00Z'), 'ccpa').toISOString()).toBe('2026-06-15T00:00:00.000Z');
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
    expect(t.request).toMatchObject({ status: 'replied', dueAt: new Date('2027-02-01T00:00:00Z') });
    expect(t.actions).toEqual([{ type: 'schedule-deadline', at: new Date('2027-02-01T00:00:00Z') }]);
    const swiss = { ...base, request: { ...base.request, jurisdiction: 'ch-fadp' as const } };
    const review = onReply(swiss, { label: 'extension', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    expect(review.actions).toEqual([{ type: 'review', reason: 'extension' }]);
  });

  it('answers the first identity request itself and escalates the second', () => {
    const first = onReply(base, { label: 'identity-required', confidence: 0.8, rule: 'x' }, now, { intervalMonths: 3 });
    expect(first.actions).toEqual([{ type: 'send-identity-reply' }]);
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
      onReply(base, { label: 'auto-reply', confidence: 0.9, rule: 'x' }, now, { intervalMonths: 3 }).actions,
    ).toEqual([]);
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
