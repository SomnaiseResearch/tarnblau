import { composeComplaintDraft, requestReference } from '@tarnblau/core';
import { caseEvents, cases, messages, profiles, requests } from '@tarnblau/db';
import {
  fullName,
  type InboundContent,
  loadSubject,
  messageContent,
  type OutboundContent,
  userEmail,
} from '@tarnblau/platform';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type ApiEnv, ApiError } from '../context.ts';
import { requireSession } from '../security.ts';

/** Outcomes that end a round with what the person wants: the data is gone, there was none, or it is blocked. */
const DONE_OUTCOMES = ['deleted', 'no-data', 'suppressed'] as const;

/**
 * The person sees two states only: done (deleted, no data held, or blocked for further use) and in progress. Every
 * other state, including a round that ended without an answer or with a refusal, is in progress: the next step or
 * round runs on its own.
 */
function stateOf(row: { status: string; outcome: string | null }): 'done' | 'active' {
  return row.status === 'completed' && (DONE_OUTCOMES as readonly string[]).includes(row.outcome ?? '')
    ? 'done'
    : 'active';
}

/** Days the progress chart covers at most; what came before is part of its first day. */
export const HISTORY_DAYS = 365;

const DAY_MS = 86_400_000;

interface HistoryCase {
  id: string;
  status: string;
  outcome: string | null;
  createdAt: Date;
  lastEventAt: Date;
}

interface HistoryEvent {
  caseId: string;
  type: string;
  outcome: string | null;
  createdAt: Date;
}

/**
 * Progress per day for the chart, counted the way the tiles count: every case that is not cancelled, and how many of
 * them were done at the end of each day. A case turns done when a round ends with a done outcome and in progress again
 * when a later round is queued. The last day is the current state, so the chart ends exactly on the tiles' numbers.
 */
export function progressHistory(
  rows: HistoryCase[],
  events: HistoryEvent[],
  now: Date,
): Array<{ day: string; total: number; done: number }> {
  if (!rows.length) return [];
  const changes: Array<{ at: number; total: number; done: number }> = [];
  const byCase = new Map<string, HistoryEvent[]>();
  for (const event of events) {
    const list = byCase.get(event.caseId);
    if (list) list.push(event);
    else byCase.set(event.caseId, [event]);
  }
  for (const row of rows) {
    changes.push({ at: row.createdAt.getTime(), total: 1, done: 0 });
    let done = false;
    let last = row.createdAt.getTime();
    for (const event of (byCase.get(row.id) ?? []).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      const at = Math.max(event.createdAt.getTime(), last);
      const finished =
        event.type === 'case.completed' && stateOf({ status: 'completed', outcome: event.outcome }) === 'done';
      if (!done && finished) {
        changes.push({ at, total: 0, done: 1 });
        done = true;
        last = at;
      } else if (done && event.type === 'request.queued') {
        changes.push({ at, total: 0, done: -1 });
        done = false;
        last = at;
      }
    }
    // The case's state now has the last word: a step the events do not show lands on its last change.
    const doneNow = stateOf(row) === 'done';
    if (doneNow !== done) {
      changes.push({ at: Math.max(row.lastEventAt.getTime(), last), total: 0, done: doneNow ? 1 : -1 });
    }
  }
  changes.sort((a, b) => a.at - b.at);
  const today = Math.floor(now.getTime() / DAY_MS);
  // One empty day before the first case, so the chart starts from zero; the last day takes every change there is.
  const first = Math.min(today - 1, Math.max(Math.floor(changes[0]!.at / DAY_MS) - 1, today - HISTORY_DAYS));
  const series: Array<{ day: string; total: number; done: number }> = [];
  let total = 0;
  let done = 0;
  let next = 0;
  for (let day = first; day <= today; day++) {
    const end = day === today ? Number.POSITIVE_INFINITY : (day + 1) * DAY_MS;
    while (next < changes.length && changes[next]!.at < end) {
      total += changes[next]!.total;
      done += changes[next]!.done;
      next += 1;
    }
    series.push({ day: new Date(day * DAY_MS).toISOString().slice(0, 10), total, done });
  }
  return series;
}

/** Read models for the dashboard: progress, the case list and a case with its full timeline. */
export const dashboardRoutes = new Hono<ApiEnv>()
  .use('*', requireSession())
  .get('/summary', async (c) => {
    const { db } = c.get('deps');
    const user = c.get('user');
    // The tiles and the chart count the same rows, so they cannot disagree: every case that is not cancelled.
    const counted = await db
      .select({
        id: cases.id,
        status: cases.status,
        outcome: cases.outcome,
        createdAt: cases.createdAt,
        lastEventAt: cases.lastEventAt,
      })
      .from(cases)
      .where(and(eq(cases.userId, user.id), ne(cases.status, 'cancelled')));
    const total = counted.length;
    const by = (predicate: (row: (typeof counted)[number]) => boolean) => counted.filter(predicate).length;
    const resolved = by((row) => stateOf(row) === 'done');
    const [profile] = await db
      .select({
        status: profiles.status,
        nextCycleAt: profiles.nextCycleAt,
        intervalMonths: profiles.intervalMonths,
        activatedAt: profiles.activatedAt,
      })
      .from(profiles)
      .where(eq(profiles.userId, user.id));
    const recent = await db
      .select({
        id: caseEvents.id,
        caseId: caseEvents.caseId,
        type: caseEvents.type,
        data: caseEvents.data,
        createdAt: caseEvents.createdAt,
        brokerId: cases.brokerId,
      })
      .from(caseEvents)
      .innerJoin(cases, eq(cases.id, caseEvents.caseId))
      .where(and(eq(caseEvents.userId, user.id), ne(cases.status, 'cancelled')))
      .orderBy(desc(caseEvents.createdAt))
      .limit(20);
    const steps = await db
      .select({
        caseId: caseEvents.caseId,
        type: caseEvents.type,
        outcome: sql<string | null>`${caseEvents.data}->>'outcome'`,
        createdAt: caseEvents.createdAt,
      })
      .from(caseEvents)
      .innerJoin(cases, eq(cases.id, caseEvents.caseId))
      .where(
        and(
          eq(caseEvents.userId, user.id),
          ne(cases.status, 'cancelled'),
          inArray(caseEvents.type, ['case.completed', 'request.queued']),
        ),
      );
    const { brokerById, now } = c.get('deps');
    return c.json({
      profile: profile ?? null,
      totals: {
        brokers: total,
        resolved,
        inProgress: total - resolved,
        deleted: by((row) => row.status === 'completed' && row.outcome === 'deleted'),
        noData: by((row) => row.status === 'completed' && row.outcome === 'no-data'),
        suppressed: by((row) => row.status === 'completed' && row.outcome === 'suppressed'),
      },
      progress: total ? Math.round((resolved / total) * 100) : 0,
      recent: recent.map((event) => ({ ...event, brokerName: brokerById.get(event.brokerId)?.name ?? event.brokerId })),
      history: progressHistory(counted, steps, now()),
    });
  })
  .get('/cases', async (c) => {
    const { db, brokerById } = c.get('deps');
    const user = c.get('user');
    // Cases that ended because the person excluded the broker, or because it cannot be reached automatically, are
    // not part of the person's list.
    const rows = await db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), ne(cases.status, 'cancelled')))
      .orderBy(desc(cases.lastEventAt))
      .limit(1000);
    return c.json({
      cases: rows.map((row) => {
        const broker = brokerById.get(row.brokerId);
        return {
          id: row.id,
          brokerId: row.brokerId,
          brokerName: broker?.name ?? row.brokerId,
          categories: broker?.categories ?? [],
          status: row.status,
          outcome: row.outcome,
          state: stateOf(row),
          round: row.round,
          nextActionAt: row.nextActionAt,
          lastEventAt: row.lastEventAt,
        };
      }),
    });
  })
  .get('/cases/:id', async (c) => {
    const { db, vault, brokerById } = c.get('deps');
    const user = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(and(eq(cases.id, c.req.param('id')), eq(cases.userId, user.id)));
    if (!row) throw new ApiError(404, 'not-found');
    const broker = brokerById.get(row.brokerId);
    const rounds = await db.select().from(requests).where(eq(requests.caseId, row.id)).orderBy(asc(requests.round));
    const events = await db
      .select()
      .from(caseEvents)
      .where(eq(caseEvents.caseId, row.id))
      .orderBy(asc(caseEvents.createdAt));
    const mail = await db.select().from(messages).where(eq(messages.caseId, row.id)).orderBy(asc(messages.createdAt));
    return c.json({
      case: { ...row, state: stateOf(row) },
      broker: broker && {
        id: broker.id,
        name: broker.name,
        website: broker.website,
        categories: broker.categories,
        summary: broker.summary,
        automation: broker.automation,
        removal: { email: broker.removal.email, formUrl: broker.removal.formUrl, postal: broker.removal.postal },
      },
      rounds,
      events,
      messages: await Promise.all(
        mail.map(async (message) => {
          const content = message.contentEnc
            ? await messageContent<OutboundContent | InboundContent>(vault, message)
            : null;
          return {
            id: message.id,
            requestId: message.requestId,
            direction: message.direction,
            kind: message.kind,
            status: message.status,
            createdAt: message.createdAt,
            sentAt: message.sentAt,
            receivedAt: message.receivedAt,
            classification: message.classification,
            subject: content?.subject ?? null,
            text: content?.text ?? null,
            purged: !!message.contentPurgedAt,
          };
        }),
      ),
    });
  })
  // Generates a ready-to-submit supervisory authority complaint draft when a broker ignores the statutory deadline
  // and reminder ("unresponsive") or refuses erasure ("rejected").
  .get('/cases/:id/complaint', async (c) => {
    const { db, vault, brokerById, config } = c.get('deps');
    const user = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(and(eq(cases.id, c.req.param('id')), eq(cases.userId, user.id)));
    if (!row) throw new ApiError(404, 'not-found');
    if (row.status !== 'completed' || (row.outcome !== 'unresponsive' && row.outcome !== 'rejected')) {
      throw new ApiError(409, 'not-escalatable');
    }
    const broker = brokerById.get(row.brokerId);
    const subject = await loadSubject(db, vault, user.id);
    const [latest] = await db
      .select()
      .from(requests)
      .where(eq(requests.caseId, row.id))
      .orderBy(desc(requests.round))
      .limit(1);
    if (!broker || !subject || !latest) throw new ApiError(404, 'not-found');
    const events = await db
      .select({ type: caseEvents.type, createdAt: caseEvents.createdAt })
      .from(caseEvents)
      .where(eq(caseEvents.caseId, row.id))
      .orderBy(desc(caseEvents.createdAt));
    const reminderAt = events.find((e) => e.type === 'request.reminder' || e.type === 'request.overdue')?.createdAt;
    const rejectedAt = events.find((e) => e.type === 'case.rejected')?.createdAt ?? latest.closedAt;
    const requestedLocale = c.req.query('locale');
    const locale =
      requestedLocale === 'de' ? 'de' : requestedLocale === 'en' ? 'en' : user.locale === 'de' ? 'de' : 'en';
    const draft = composeComplaintDraft({
      locale,
      country: subject.country,
      california: subject.california,
      jurisdiction: latest.jurisdiction,
      outcome: row.outcome,
      reference: requestReference(latest.id),
      subjectName: fullName(subject),
      subjectEmail: await userEmail(vault, user),
      brokerName: broker.name,
      brokerLegalName: broker.legalName,
      brokerWebsite: broker.website,
      brokerEmail: broker.removal?.email ?? null,
      brokerPostal: broker.removal?.postal ?? null,
      sentAt: latest.sentAt ?? latest.createdAt,
      reminderAt: reminderAt ?? null,
      rejectedAt: row.outcome === 'rejected' ? (rejectedAt ?? null) : null,
      brand: config.TB_BRAND_NAME,
      filedByPerson: latest.submittedBy === 'person',
    });
    return c.json(draft);
  });
