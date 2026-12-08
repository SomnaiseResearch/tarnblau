import type { Broker } from '@tarnblau/catalog';
import { composeComplaintDraft, extendedDeadline, personOutcomes, requestReference } from '@tarnblau/core';
import { caseEvents, cases, type Db, enqueue, messages, profiles, requests } from '@tarnblau/db';
import {
  fullName,
  type InboundContent,
  loadSubject,
  messageContent,
  type OutboundContent,
  QUEUES,
  userEmail,
} from '@tarnblau/platform';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { body, requireSession } from '../security.ts';

const caseStatus = ['queued', 'sent', 'awaiting-reply', 'action-needed', 'completed', 'failed', 'cancelled'] as const;

/**
 * Why a waiting case needs the person rather than our team: the broker accepts only a form or a letter ("assisted"),
 * or answered our e-mail by asking for its form or for an authorisation on paper. We file neither yet. "outcome": the
 * person filed the request themselves, its deadline has passed, and only they know the broker's answer.
 */
type SelfService = 'assisted' | 'form' | 'original' | 'identity' | 'confirmation' | 'outcome';

const SELF_SERVICE_EVENTS: Record<string, SelfService> = {
  'reply.form-required': 'form',
  'reply.authorization-original': 'original',
  // The broker insists on more about the person's identity: only they can answer it.
  'reply.identity-insisted': 'identity',
  // The broker sent a confirmation link (e.g. OneTrust/TrustArc): we never auto-click external links.
  'reply.confirmation-link': 'confirmation',
  'request.outcome-asked': 'outcome',
};

/** Events that move a case to "action needed"; the latest one says why it waits. */
const WAITING_EVENTS = [
  ...Object.keys(SELF_SERVICE_EVENTS),
  'reply.review',
  'reply.extension',
  'request.held',
  'request.bounced',
  'request.failed',
  'request.assisted',
  'request.retried',
  'case.rejected',
];

/** For each waiting case of the person: whether, and why, the person can file it themselves. */
async function selfServiceOf(
  db: Db,
  brokerById: ReadonlyMap<string, Broker>,
  userId: string,
): Promise<Map<string, SelfService>> {
  const waiting = await db
    .selectDistinctOn([caseEvents.caseId], { caseId: caseEvents.caseId, type: caseEvents.type })
    .from(caseEvents)
    .innerJoin(cases, eq(cases.id, caseEvents.caseId))
    .where(and(eq(cases.userId, userId), eq(cases.status, 'action-needed'), inArray(caseEvents.type, WAITING_EVENTS)))
    .orderBy(caseEvents.caseId, desc(caseEvents.createdAt));
  const latest = new Map(waiting.map((row) => [row.caseId, row.type]));
  const open = await db
    .select({ id: cases.id, brokerId: cases.brokerId })
    .from(cases)
    .where(and(eq(cases.userId, userId), eq(cases.status, 'action-needed')));
  const result = new Map<string, SelfService>();
  for (const row of open) {
    const reason = SELF_SERVICE_EVENTS[latest.get(row.id) ?? ''];
    if (reason) result.set(row.id, reason);
    else if (brokerById.get(row.brokerId)?.automation === 'assisted') result.set(row.id, 'assisted');
  }
  return result;
}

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
    // as "with our team" (the person can file them from the case page). Brokers that answered by asking for their
    // form or an original authorisation were contacted, but wait for the person as well.
    const reasons = [...(await selfServiceOf(db, c.get('deps').brokerById, user.id)).values()];
    const selfService = reasons.filter((reason) => reason === 'assisted').length;
    const needsYou = reasons.length - selfService;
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
        handledByTeam: Math.max(
          0,
          by((row) => row.status === 'action-needed' || row.status === 'failed') - selfService - needsYou,
        ),
        selfService,
        needsYou,
        deleted: by((row) => row.status === 'completed' && row.outcome === 'deleted'),
        noData: by((row) => row.status === 'completed' && row.outcome === 'no-data'),
        suppressed: by((row) => row.status === 'completed' && row.outcome === 'suppressed'),
        rejected: by((row) => row.status === 'completed' && row.outcome === 'rejected'),
        unresponsive: by((row) => row.status === 'completed' && row.outcome === 'unresponsive'),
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
    const selfService = await selfServiceOf(db, brokerById, user.id);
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
          selfService: selfService.get(row.id) ?? null,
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
    const selfService = (await selfServiceOf(db, brokerById, user.id)).get(row.id) ?? null;
    return c.json({
      case: { ...row, selfService },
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
  })
  // The person did what only they can do for a waiting case: filed it on the broker's form or by letter, answered an
  // identity question themselves, or confirmed the broker's link. The engine moves the case on.
  .post('/cases/:id/done', async (c) => {
    const { db, brokerById } = c.get('deps');
    const user = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(and(eq(cases.id, c.req.param('id')), eq(cases.userId, user.id)));
    if (!row) throw new ApiError(404, 'not-found');
    const reason = (await selfServiceOf(db, brokerById, user.id)).get(row.id);
    if (!reason || reason === 'outcome') throw new ApiError(409, 'nothing-to-file');
    await enqueue(
      db,
      QUEUES.personAction,
      { caseId: row.id, userId: user.id, action: 'filed', filing: reason },
      { uniqueKey: `person:${row.id}:filed` },
    );
    return c.json({ status: 'queued' }, 202);
  })
  // How a request the person filed themselves went: the broker answers them, not us.
  .post('/cases/:id/outcome', async (c) => {
    const input = await body(c, z.object({ outcome: z.enum(personOutcomes) }));
    const { db, now } = c.get('deps');
    const user = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(and(eq(cases.id, c.req.param('id')), eq(cases.userId, user.id)));
    if (!row) throw new ApiError(404, 'not-found');
    const [request] = await db
      .select()
      .from(requests)
      .where(eq(requests.caseId, row.id))
      .orderBy(desc(requests.round))
      .limit(1);
    if (request?.submittedBy !== 'person' || (row.status !== 'awaiting-reply' && row.status !== 'action-needed')) {
      throw new ApiError(409, 'not-filed-by-person');
    }
    if (input.outcome === 'unresponsive' && (!request.dueAt || request.dueAt > now())) {
      throw new ApiError(409, 'deadline-open');
    }
    if (input.outcome === 'extended') {
      const extended = extendedDeadline(request);
      if (!extended || (request.dueAt && extended <= request.dueAt)) throw new ApiError(409, 'cannot-extend');
    }
    // No unique key: an extension and then an answer are two reports, applied in order; a repeated report finds the
    // case closed and changes nothing.
    await enqueue(db, QUEUES.personAction, {
      caseId: row.id,
      userId: user.id,
      action: 'outcome',
      outcome: input.outcome,
    });
    return c.json({ status: 'queued' }, 202);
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
