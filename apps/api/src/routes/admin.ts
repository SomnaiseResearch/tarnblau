import { replyLabels } from '@forget-me/core';
import { brokerOverrides, cases, catalogChecks, enqueue, jobs, messages } from '@forget-me/db';
import { audit, type InboundContent, messageContent, QUEUES } from '@forget-me/platform';
import { and, asc, desc, eq, isNotNull, isNull, max, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { body, requireRole, requireSession } from '../security.ts';

/**
 * Operator console: replies the classifier could not decide, routes that need a person (web forms), bounces and
 * broker switches. Every look at personal data is written to the audit log.
 */
export const adminRoutes = new Hono<ApiEnv>()
  .use('*', requireSession(), requireRole('operator', 'admin'))
  .get('/review', async (c) => {
    const { db, brokerById } = c.get('deps');
    const waiting = await db
      .select({
        id: cases.id,
        brokerId: cases.brokerId,
        status: cases.status,
        round: cases.round,
        lastEventAt: cases.lastEventAt,
      })
      .from(cases)
      .where(eq(cases.status, 'action-needed'))
      .orderBy(asc(cases.lastEventAt))
      .limit(200);
    const unmatched = await db
      .select({ id: messages.id, senderDomain: messages.senderDomain, receivedAt: messages.receivedAt })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), isNull(messages.userId), eq(messages.status, 'review')))
      .limit(100);
    return c.json({
      cases: waiting.map((row) => {
        const broker = brokerById.get(row.brokerId);
        return {
          ...row,
          brokerName: broker?.name ?? row.brokerId,
          automation: broker?.automation ?? null,
          formUrl: broker?.removal.formUrl ?? null,
        };
      }),
      unmatched,
    });
  })
  .get('/cases/:id', async (c) => {
    const { db, vault, brokerById } = c.get('deps');
    const operator = c.get('user');
    const [row] = await db
      .select()
      .from(cases)
      .where(eq(cases.id, c.req.param('id')));
    if (!row) throw new ApiError(404, 'not-found');
    const replies = await db
      .select()
      .from(messages)
      .where(and(eq(messages.caseId, row.id), eq(messages.direction, 'inbound')))
      .orderBy(asc(messages.createdAt));
    await audit(db, {
      userId: row.userId,
      actor: 'operator',
      actorId: operator.id,
      action: 'operator.viewed-case',
      targetType: 'case',
      targetId: row.id,
    });
    return c.json({
      case: { id: row.id, brokerId: row.brokerId, status: row.status, outcome: row.outcome, round: row.round },
      broker: brokerById.get(row.brokerId) ?? null,
      replies: await Promise.all(
        replies.map(async (message) => {
          const content = message.contentEnc ? await messageContent<InboundContent>(vault, message) : null;
          return {
            id: message.id,
            status: message.status,
            classification: message.classification,
            receivedAt: message.receivedAt,
            senderDomain: message.senderDomain,
            subject: content?.subject ?? null,
            text: content?.text ?? null,
          };
        }),
      ),
    });
  })
  .post('/messages/:id/label', async (c) => {
    const input = await body(c, z.object({ label: z.enum(replyLabels) }));
    const { db } = c.get('deps');
    const [message] = await db
      .select({ id: messages.id, caseId: messages.caseId })
      .from(messages)
      .where(eq(messages.id, c.req.param('id')));
    if (!message?.caseId) throw new ApiError(404, 'not-found');
    await db.update(messages).set({ classification: null }).where(eq(messages.id, message.id));
    await enqueue(db, QUEUES.classifyReply, {
      messageId: message.id,
      label: input.label,
      operatorId: c.get('user').id,
    });
    return c.json({ status: 'queued' }, 202);
  })
  .post('/cases/:id/action', async (c) => {
    const input = await body(
      c,
      z.object({
        action: z.enum(['submitted', 'resolve', 'cancel', 'retry']),
        outcome: z.enum(['deleted', 'no-data', 'suppressed', 'rejected', 'unsupported']).optional(),
      }),
    );
    if (input.action === 'resolve' && !input.outcome) throw new ApiError(422, 'outcome-required');
    const { db } = c.get('deps');
    const [row] = await db
      .select({ id: cases.id, userId: cases.userId })
      .from(cases)
      .where(eq(cases.id, c.req.param('id')));
    if (!row) throw new ApiError(404, 'not-found');
    const operatorId = c.get('user').id;
    await enqueue(db, QUEUES.operatorAction, {
      caseId: row.id,
      action: input.action,
      outcome: input.outcome ?? null,
      operatorId,
    });
    await audit(db, {
      userId: row.userId,
      actor: 'operator',
      actorId: operatorId,
      action: 'operator.resolved-case',
      targetType: 'case',
      targetId: row.id,
      meta: { action: input.action },
    });
    return c.json({ status: 'queued' }, 202);
  })
  .put('/brokers/:id', async (c) => {
    const input = await body(c, z.object({ paused: z.boolean(), reason: z.string().trim().max(300).optional() }));
    const { db, brokerById, now } = c.get('deps');
    const brokerId = c.req.param('id');
    if (!brokerById.has(brokerId)) throw new ApiError(404, 'not-found');
    const operatorId = c.get('user').id;
    await db
      .insert(brokerOverrides)
      .values({ brokerId, paused: input.paused, reason: input.reason ?? null, updatedBy: operatorId })
      .onConflictDoUpdate({
        target: brokerOverrides.brokerId,
        set: { paused: input.paused, reason: input.reason ?? null, updatedBy: operatorId, updatedAt: now() },
      });
    await audit(db, {
      actor: 'operator',
      actorId: operatorId,
      action: 'operator.paused-broker',
      targetType: 'broker',
      targetId: brokerId,
      meta: { paused: input.paused },
    });
    return c.json({ status: 'saved' });
  })
  .get('/catalog-health', async (c) => {
    const { db, brokerById } = c.get('deps');
    const name = (id: string) => brokerById.get(id)?.name ?? id;
    const failing = await db
      .select()
      .from(catalogChecks)
      .where(eq(catalogChecks.status, 'failed'))
      .orderBy(desc(catalogChecks.consecutiveFailures), asc(catalogChecks.brokerId))
      .limit(200);
    const paused = await db.select().from(brokerOverrides).where(eq(brokerOverrides.paused, true));
    const [last] = await db.select({ at: max(catalogChecks.checkedAt) }).from(catalogChecks);
    return c.json({
      lastCheckedAt: last?.at ?? null,
      failing: failing.map((row) => ({ ...row, brokerName: name(row.brokerId) })),
      paused: paused.map((row) => ({
        brokerId: row.brokerId,
        brokerName: name(row.brokerId),
        reason: row.reason,
        automatic: row.updatedBy === null && (row.reason ?? '').startsWith('catalog-monitor: '),
        updatedAt: row.updatedAt,
      })),
    });
  })
  .get('/stats', async (c) => {
    const { db } = c.get('deps');
    const queues = await db
      .select({
        queue: jobs.queue,
        waiting: sql<number>`count(*) filter (where ${jobs.deadAt} is null)::int`,
        dead: sql<number>`count(*) filter (where ${jobs.deadAt} is not null)::int`,
      })
      .from(jobs)
      .groupBy(jobs.queue);
    const caseCounts = await db
      .select({ status: cases.status, n: sql<number>`count(*)::int` })
      .from(cases)
      .groupBy(cases.status);
    const review = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), or(eq(messages.status, 'review'), isNotNull(messages.lastError))));
    return c.json({ queues, cases: caseCounts, repliesInReview: review[0]?.n ?? 0 });
  });
