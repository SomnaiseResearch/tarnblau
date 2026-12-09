import { describe, expect, it } from 'vitest';
import { HISTORY_DAYS, progressHistory } from '../src/routes/dashboard.ts';

const at = (iso: string) => new Date(iso);
const row = (id: string, created: string, status: string, outcome: string | null, last = created) => ({
  id,
  status,
  outcome,
  createdAt: at(created),
  lastEventAt: at(last),
});
const event = (caseId: string, type: string, created: string, outcome: string | null = null) => ({
  caseId,
  type,
  outcome,
  createdAt: at(created),
});

describe('progress history', () => {
  it('starts from zero, counts per day and ends on the current state', () => {
    const series = progressHistory(
      [
        row('a', '2026-12-01T09:00:00Z', 'completed', 'deleted'),
        row('b', '2026-12-01T10:00:00Z', 'awaiting-reply', null),
        row('c', '2026-12-02T08:00:00Z', 'completed', 'rejected'),
      ],
      [
        event('a', 'case.completed', '2026-12-03T12:00:00Z', 'deleted'),
        // A refusal repeats at the next round: in progress all along.
        event('c', 'case.completed', '2026-12-03T13:00:00Z', 'rejected'),
      ],
      at('2026-12-04T18:00:00Z'),
    );
    expect(series).toEqual([
      { day: '2026-11-30', total: 0, done: 0 },
      { day: '2026-12-01', total: 2, done: 0 },
      { day: '2026-12-02', total: 3, done: 0 },
      { day: '2026-12-03', total: 3, done: 1 },
      { day: '2026-12-04', total: 3, done: 1 },
    ]);
  });

  it('takes a done case back to in progress when its next round is queued', () => {
    const series = progressHistory(
      [row('a', '2026-12-01T09:00:00Z', 'awaiting-reply', null)],
      [
        event('a', 'request.queued', '2026-12-01T09:00:00Z'),
        event('a', 'case.completed', '2026-12-02T09:00:00Z', 'no-data'),
        event('a', 'request.queued', '2026-12-04T09:00:00Z'),
      ],
      at('2026-12-05T09:00:00Z'),
    );
    expect(series.map((point) => point.done)).toEqual([0, 0, 1, 1, 0, 0]);
  });

  it('lets the current state win where the events do not show a step', () => {
    // Resolved without a completion event (a case resumed from an earlier review): done from its last change on.
    const series = progressHistory(
      [row('a', '2026-12-01T09:00:00Z', 'completed', 'suppressed', '2026-12-02T15:00:00Z')],
      [],
      at('2026-12-03T09:00:00Z'),
    );
    expect(series.at(-1)).toEqual({ day: '2026-12-03', total: 1, done: 1 });
    expect(series.map((point) => point.done)).toEqual([0, 0, 1, 1]);
  });

  it('keeps at most a year and folds what came before into its first day', () => {
    const series = progressHistory(
      [row('a', '2024-01-01T09:00:00Z', 'awaiting-reply', null)],
      [],
      at('2026-12-01T09:00:00Z'),
    );
    expect(series).toHaveLength(HISTORY_DAYS + 1);
    expect(series[0]).toEqual({ day: '2025-12-01', total: 1, done: 0 });
  });

  it('ends on every case even when the clock is behind a case', () => {
    const series = progressHistory(
      [row('a', '2026-12-09T09:00:00Z', 'completed', 'deleted')],
      [],
      at('2026-12-01T09:00:00Z'),
    );
    expect(series.at(-1)).toEqual({ day: '2026-12-01', total: 1, done: 1 });
    expect(progressHistory([], [], at('2026-12-01T09:00:00Z'))).toEqual([]);
  });
});
