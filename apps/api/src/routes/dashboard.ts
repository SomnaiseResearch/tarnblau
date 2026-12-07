import { caseEvents, cases, enqueue, messages, profiles, requests } from '@forget-me/db';
import { type InboundContent, messageContent, type OutboundContent, QUEUES } from '@forget-me/platform';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type ApiEnv, ApiError } from '../context.ts';
import { requireSession } from '../security.ts';

const caseStatus = ['queued', 'sent', 'awaiting-reply', 'action-needed', 'completed', 'failed', 'cancelled'] as const;

/** Read models for the dashboard: progress, the case list and a case with its full timeline. */
export const dashboardRoutes = new Hono<ApiEnv>()
  .use('*', requireSession())
  .get('/summary', async (c) => {
    const { db } = c.get('deps');
    const user = c.get('user');
    const counts = await db
      .select({ status: cases.status, outcome: cases.outcome, n: sql<number>`count(*)::int` })
      .from(cases)
      .where(eq(cases.userId, user.id))
      .groupBy(cases.status, cases.outcome);
    const total = counts.filter((row) => row.status !== 'cancelled').reduce((sum, row) => sum + row.n, 0);
    const by = (predicate: (row: (typeof counts)[number]) => boolean) =>
      counts.filter(predicate).reduce((sum, row) => sum + row.n, 0);
    const resolved = by(
      (row) => row.status === 'completed' && ['deleted', 'no-data', 'suppressed'].includes(row.outcome ?? ''),
    );
    // Brokers that accept only a form or a letter: nobody files those yet, so they count neither as contacted nor
    // as "with our team" (the person can file them from the case page).
    const waiting = await db
      .select({ brokerId: cases.brokerId })
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.status, 'action-needed')));
    const selfService = waiting.filter(
      (row) => c.get('deps').brokerById.get(row.brokerId)?.automation === 'assisted',
    ).length;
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
      .where(eq(caseEvents.userId, user.id))
      .orderBy(desc(caseEvents.createdAt))
      .limit(20);
    const history = await db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${caseEvents.createdAt}), 'YYYY-MM-DD')`,
        type: caseEvents.type,
        n: sql<number>`count(*)::int`,
      })
      .from(caseEvents)
      .where(and(eq(caseEvents.userId, user.id), inArray(caseEvents.type, ['request.sent', 'case.completed'])))
      .groupBy(sql`1`, caseEvents.type)
      .orderBy(asc(sql`1`));
    const { brokerById } = c.get('deps');
    return c.json({
      profile: profile ?? null,
      totals: {
        brokers: total - selfService,
        resolved,
        inProgress: by((row) => ['queued', 'sent', 'awaiting-reply'].includes(row.status)),
        handledByTeam: by((row) => row.status === 'action-needed') - selfService,
        selfService,
        deleted: by((row) => row.outcome === 'deleted'),
        noData: by((row) => row.outcome === 'no-data'),
        suppressed: by((row) => row.outcome === 'suppressed'),
        rejected: by((row) => row.outcome === 'rejected'),
        unresponsive: by((row) => row.outcome === 'unresponsive'),
      },
      progress: total - selfService ? Math.round((resolved / (total - selfService)) * 100) : 0,
      recent: recent.map((event) => ({ ...event, brokerName: brokerById.get(event.brokerId)?.name ?? event.brokerId })),
      history,
    });
  })
  .get('/cases', async (c) => {
    const { db, brokerById } = c.get('deps');
    const user = c.get('user');
    const status = c.req.query('status');
    const filter =
      status && (caseStatus as readonly string[]).includes(status)
        ? and(eq(cases.userId, user.id), eq(cases.status, status as (typeof caseStatus)[number]))
        : eq(cases.userId, user.id);
    const rows = await db.select().from(cases).where(filter).orderBy(desc(cases.lastEventAt)).limit(1000);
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
          selfService: row.status === 'action-needed' && broker?.automation === 'assisted',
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
      case: row,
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
  // A refused request is not repeated on our own; the person may start a new round here.
  .post('/cases/:id/repeat', async (c) => {
    const { db } = c.get('deps');
    const user = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(and(eq(cases.id, c.req.param('id')), eq(cases.userId, user.id)));
    if (!row) throw new ApiError(404, 'not-found');
    if (row.status !== 'completed' || row.outcome !== 'rejected') throw new ApiError(409, 'not-refused');
    await enqueue(db, QUEUES.caseRound, { caseId: row.id }, { uniqueKey: `round:${row.id}:${row.round + 1}` });
    return c.json({ status: 'queued' }, 202);
  });
