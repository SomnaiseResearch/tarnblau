import {
  brokerOverrides,
  caseEvents,
  cases,
  catalogChecks,
  type Db,
  enqueue,
  jobs,
  messages,
  profiles,
} from '@tarnblau/db';
import {
  AccountError,
  audit,
  createInvitation,
  findIdentifierHolders,
  type IdentifierInput,
  INVITATION_DAYS,
  listInvitations,
  QUEUES,
  removeIdentifier,
  revokeAuthorization,
  revokeInvitation,
} from '@tarnblau/platform';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, max, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { body, requireRole, requireSession } from '../security.ts';
import { country, identifierInput } from './profile.ts';

/**
 * Operations console: how the service runs, the catalog's health, invitations and abuse reports. Every case runs on
 * its own, so nothing here waits for an operator. Every look at personal data is written to the audit log.
 */

/** Domains an operator confirmed as the broker's own. */
async function trustedDomainsOf(db: Db, brokerId: string): Promise<string[]> {
  const [row] = await db
    .select({ replyDomains: brokerOverrides.replyDomains })
    .from(brokerOverrides)
    .where(eq(brokerOverrides.brokerId, brokerId));
  return row?.replyDomains ?? [];
}

export const adminRoutes = new Hono<ApiEnv>()
  .use('*', requireSession(), requireRole('operator', 'admin'))
  // Abuse reports: the person a detail belongs to says someone else entered it. The operator finds the accounts that
  // hold it through its keyed index, can remove it there and can stop all requests of an account. All logged.
  .post('/abuse/lookup', async (c) => {
    const input = await body(c, z.object({ country, identifier: identifierInput }));
    const { db, vault } = c.get('deps');
    let holders: Awaited<ReturnType<typeof findIdentifierHolders>>;
    try {
      holders = await findIdentifierHolders(db, vault, input.country, input.identifier as IdentifierInput);
    } catch (error) {
      if (error instanceof AccountError) throw new ApiError(422, error.code);
      throw error;
    }
    const statuses = holders.length
      ? await db
          .select({ userId: profiles.userId, status: profiles.status })
          .from(profiles)
          .where(inArray(profiles.userId, [...new Set(holders.map((holder) => holder.userId))]))
      : [];
    await audit(db, {
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.abuse-lookup',
      meta: { kind: input.identifier.kind, matches: holders.length },
    });
    return c.json({
      holders: holders.map((holder) => ({
        ...holder,
        profileStatus: statuses.find((row) => row.userId === holder.userId)?.status ?? null,
      })),
    });
  })
  .post('/abuse/remove-identifier', async (c) => {
    const input = await body(c, z.object({ userId: z.uuid(), identifierId: z.uuid() }));
    const { db } = c.get('deps');
    if (!(await removeIdentifier(db, input.userId, input.identifierId))) throw new ApiError(404, 'not-found');
    await audit(db, {
      userId: input.userId,
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.removed-identifier',
      targetType: 'identifier',
      targetId: input.identifierId,
    });
    await enqueue(db, QUEUES.planUser, { userId: input.userId }, { uniqueKey: `plan:${input.userId}` });
    return c.json({ status: 'removed' });
  })
  .post('/abuse/revoke', async (c) => {
    const input = await body(c, z.object({ userId: z.uuid() }));
    const { db, now } = c.get('deps');
    await revokeAuthorization(db, input.userId, now());
    await audit(db, {
      userId: input.userId,
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.revoked-authorization',
    });
    return c.json({ status: 'revoked' });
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
  .delete('/brokers/:id/reply-domains/:domain', async (c) => {
    const { db, brokerById, now } = c.get('deps');
    const brokerId = c.req.param('id');
    if (!brokerById.has(brokerId)) throw new ApiError(404, 'not-found');
    const domain = c.req.param('domain').toLowerCase();
    const trusted = await trustedDomainsOf(db, brokerId);
    if (!trusted.includes(domain)) throw new ApiError(404, 'not-found');
    const domains = trusted.filter((item) => item !== domain);
    const operatorId = c.get('user').id;
    await db
      .update(brokerOverrides)
      .set({ replyDomains: domains, updatedBy: operatorId, updatedAt: now() })
      .where(eq(brokerOverrides.brokerId, brokerId));
    await audit(db, {
      actor: 'operator',
      actorId: operatorId,
      action: 'operator.removed-reply-domain',
      targetType: 'broker',
      targetId: brokerId,
      meta: { domain },
    });
    return c.json({ domains });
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
    const confirmed = await db
      .select({ brokerId: brokerOverrides.brokerId, replyDomains: brokerOverrides.replyDomains })
      .from(brokerOverrides)
      .where(sql`jsonb_array_length(${brokerOverrides.replyDomains}) > 0`);
    const [last] = await db.select({ at: max(catalogChecks.checkedAt) }).from(catalogChecks);
    return c.json({
      lastCheckedAt: last?.at ?? null,
      failing: failing.map((row) => ({ ...row, brokerName: name(row.brokerId) })),
      paused: paused.map((row) => ({
        brokerId: row.brokerId,
        brokerName: name(row.brokerId),
        reason: row.reason,
        automatic:
          row.updatedBy === null &&
          ((row.reason ?? '').startsWith('catalog-monitor: ') || (row.reason ?? '').startsWith('bounce-monitor: ')),
        updatedAt: row.updatedAt,
      })),
      replyDomains: confirmed.map((row) => ({
        brokerId: row.brokerId,
        brokerName: name(row.brokerId),
        domains: row.replyDomains,
      })),
    });
  })
  // How the service runs: figures, waiting jobs and mail that fits no request. Nothing here waits for anybody.
  .get('/overview', async (c) => {
    const { db, config, now } = c.get('deps');
    const since = new Date(now().getTime() - 7 * 86_400_000);
    const [people] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(profiles)
      .where(eq(profiles.status, 'active'));
    const caseCounts = await db
      .select({ status: cases.status, outcome: cases.outcome, n: sql<number>`count(*)::int` })
      .from(cases)
      .where(ne(cases.status, 'cancelled'))
      .groupBy(cases.status, cases.outcome);
    const done = caseCounts
      .filter((row) => row.status === 'completed' && ['deleted', 'no-data', 'suppressed'].includes(row.outcome ?? ''))
      .reduce((sum, row) => sum + row.n, 0);
    const total = caseCounts.reduce((sum, row) => sum + row.n, 0);
    const events = await db
      .select({ type: caseEvents.type, n: sql<number>`count(*)::int` })
      .from(caseEvents)
      .where(gte(caseEvents.createdAt, since))
      .groupBy(caseEvents.type);
    const count = (...types: string[]) =>
      events.filter((row) => types.includes(row.type)).reduce((sum, row) => sum + row.n, 0);
    const [replies] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), isNotNull(messages.userId), gte(messages.receivedAt, since)));
    const [queues] = await db
      .select({
        waiting: sql<number>`count(*) filter (where ${jobs.deadAt} is null and ${jobs.runAt} <= now())::int`,
        dead: sql<number>`count(*) filter (where ${jobs.deadAt} is not null)::int`,
      })
      .from(jobs);
    // Mail no request fits: the rules read it on arrival and the hourly sweep keeps trying to assign it, so the list
    // is for information; it empties as the retention period passes.
    const unmatched = await db
      .select({
        id: messages.id,
        senderDomain: messages.senderDomain,
        receivedAt: messages.receivedAt,
        label: sql<string | null>`${messages.classification}->>'label'`,
      })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), isNull(messages.userId), isNotNull(messages.contentEnc)))
      .orderBy(desc(messages.receivedAt))
      .limit(100);
    return c.json({
      people: people?.n ?? 0,
      cases: { done, active: total - done },
      week: {
        sent: count('request.sent'),
        replies: replies?.n ?? 0,
        resolved: count('case.completed'),
        clarifications: count('request.clarification-reply', 'request.form-pushback', 'request.identity-reply'),
        robotFiled: count('request.submitted-by-robot'),
        robotFailed: count('request.robot-failed'),
        bounced: count('request.bounced', 'request.failed'),
      },
      queues: { waiting: queues?.waiting ?? 0, dead: queues?.dead ?? 0 },
      unmatched,
      aiMode: config.TB_LLM_MODE,
    });
  })
  // Invitations while public sign-up is closed: admins only. The audit log notes who invited, not whom.
  .get('/invitations', requireRole('admin'), async (c) => {
    const { db, vault, now } = c.get('deps');
    return c.json({ invitations: await listInvitations(db, vault, now()), days: INVITATION_DAYS });
  })
  .post('/invitations', requireRole('admin'), async (c) => {
    const input = await body(c, z.object({ email: z.string().trim().min(3).max(254), locale: z.enum(['de', 'en']) }));
    const { db, vault, now } = c.get('deps');
    const user = c.get('user');
    try {
      const invitation = await createInvitation(db, vault, { ...input, invitedBy: user.id, now: now() });
      await audit(db, { userId: null, actor: 'operator', actorId: user.id, action: 'operator.invited' });
      return c.json({ invitation }, 201);
    } catch (error) {
      if (error instanceof AccountError && (error.code === 'invalid-email' || error.code === 'email-taken')) {
        throw new ApiError(422, error.code);
      }
      throw error;
    }
  })
  .delete('/invitations/:id', requireRole('admin'), async (c) => {
    const id = z.uuid().safeParse(c.req.param('id'));
    if (!id.success) throw new ApiError(404, 'not-found');
    const { db } = c.get('deps');
    if (!(await revokeInvitation(db, id.data))) throw new ApiError(404, 'not-found');
    const user = c.get('user');
    await audit(db, { userId: null, actor: 'operator', actorId: user.id, action: 'operator.revoked-invitation' });
    return c.json({ ok: true });
  });
