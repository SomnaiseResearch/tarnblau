import {
  AUTOMATIC_CONFIDENCE,
  brokerDomains,
  findReference,
  isSharedMailDomain,
  referenceTail,
  replyLabels,
  senderMatchesDomains,
} from '@tarnblau/core';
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
  requests,
} from '@tarnblau/db';
import {
  AccountError,
  audit,
  createInvitation,
  encryptContent,
  findIdentifierHolders,
  type IdentifierInput,
  INVITATION_DAYS,
  type InboundContent,
  listInvitations,
  messageContent,
  QUEUES,
  removeIdentifier,
  revokeAuthorization,
  revokeInvitation,
} from '@tarnblau/platform';
import { and, asc, desc, eq, inArray, isNotNull, isNull, max, notInArray, or, sql } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { body, requireRole, requireSession } from '../security.ts';
import { country, identifierInput } from './profile.ts';

/**
 * Operator console: replies the classifier could not decide, routes that need a person (web forms), bounces and
 * broker switches. Every look at personal data is written to the audit log.
 */

/** What the receiving mail server recorded about DMARC for a reply. */
function dmarcOf(content: InboundContent | null): 'pass' | 'fail' | 'none' {
  const results = (content?.headers['authentication-results'] ?? '').toLowerCase();
  if (/\bdmarc=pass\b/.test(results)) return 'pass';
  if (/\bdmarc=fail\b/.test(results)) return 'fail';
  return 'none';
}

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
  .get('/review', async (c) => {
    const { db, brokerById, config } = c.get('deps');
    const assistedIds = [...brokerById.values()]
      .filter((broker) => broker.automation === 'assisted')
      .map((broker) => broker.id);
    // Email cases that need review (unclear replies, bounces, unexpected senders) come before assisted form/post
    // routes so large numbers of assisted brokers never push real replies past the 200-case limit.
    const primary = await db
      .select({
        id: cases.id,
        brokerId: cases.brokerId,
        status: cases.status,
        round: cases.round,
        lastEventAt: cases.lastEventAt,
      })
      .from(cases)
      .where(
        assistedIds.length
          ? and(eq(cases.status, 'action-needed'), notInArray(cases.brokerId, assistedIds))
          : eq(cases.status, 'action-needed'),
      )
      .orderBy(asc(cases.lastEventAt))
      .limit(200);
    const remaining = 200 - primary.length;
    const assisted =
      remaining > 0 && assistedIds.length
        ? await db
            .select({
              id: cases.id,
              brokerId: cases.brokerId,
              status: cases.status,
              round: cases.round,
              lastEventAt: cases.lastEventAt,
            })
            .from(cases)
            .where(and(eq(cases.status, 'action-needed'), inArray(cases.brokerId, assistedIds)))
            .orderBy(asc(cases.lastEventAt))
            .limit(remaining)
        : [];
    const waiting = [...primary, ...assisted];
    const waitingIds = waiting.map((row) => row.id);
    const reviewEventTypes = [
      'reply.review',
      'reply.form-required',
      'reply.authorization-original',
      'reply.identity-insisted',
      'reply.confirmation-link',
      'reply.extension',
      'request.bounced',
      'request.failed',
      'request.held',
      'request.assisted',
    ];
    const latestEvents = waitingIds.length
      ? await db
          .selectDistinctOn([caseEvents.caseId], {
            caseId: caseEvents.caseId,
            type: caseEvents.type,
            data: caseEvents.data,
          })
          .from(caseEvents)
          .where(
            and(
              inArray(caseEvents.caseId, waitingIds),
              inArray(caseEvents.type, [...reviewEventTypes, 'request.outcome-asked']),
            ),
          )
          .orderBy(caseEvents.caseId, desc(caseEvents.createdAt))
      : [];
    const eventByCase = new Map(latestEvents.map((event) => [event.caseId, event]));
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
    // A case whose broker answers the person, past its deadline, waits for the person's report, not for the team.
    const forTeam = waiting.filter((row) => eventByCase.get(row.id)?.type !== 'request.outcome-asked');
    return c.json({
      cases: forTeam.map((row) => {
        const broker = brokerById.get(row.brokerId);
        const latest = eventByCase.get(row.id);
        const reason =
          latest?.data && typeof latest.data.reason === 'string' ? latest.data.reason : (latest?.type ?? null);
        return {
          ...row,
          brokerName: broker?.name ?? row.brokerId,
          automation: broker?.automation ?? null,
          formUrl: broker?.removal?.formUrl ?? null,
          reviewEvent: latest?.type ?? null,
          reviewReason: reason,
        };
      }),
      unmatched,
      aiMode: config.TB_LLM_MODE,
      verifierMode: config.TB_LLM_VERIFIER_MODE,
    });
  })
  // Re-queues stuck open team-review replies for automatic autopilot classification + cross-model verification.
  .post('/review/reprocess', async (c) => {
    const { db, config, now } = c.get('deps');
    if (config.TB_LLM_MODE !== 'safe' && config.TB_LLM_MODE !== 'full') {
      throw new ApiError(409, 'ai-disabled');
    }
    const candidates = await db
      .select({ id: messages.id, classification: messages.classification })
      .from(messages)
      .innerJoin(cases, eq(cases.id, messages.caseId))
      .innerJoin(profiles, eq(profiles.userId, cases.userId))
      .where(
        and(
          eq(profiles.status, 'active'),
          eq(cases.status, 'action-needed'),
          eq(messages.direction, 'inbound'),
          eq(messages.kind, 'broker-reply'),
          eq(messages.status, 'review'),
          isNotNull(messages.userId),
          isNotNull(messages.requestId),
          isNotNull(messages.contentEnc),
        ),
      )
      .orderBy(desc(messages.receivedAt))
      .limit(200);

    let queued = 0;
    const stamp = now().getTime();
    for (const row of candidates) {
      const cls = row.classification;
      if (cls?.method === 'operator') continue;
      if (cls && cls.label !== 'unknown' && cls.confidence >= AUTOMATIC_CONFIDENCE) continue;
      const inserted = await enqueue(
        db,
        QUEUES.classifyReply,
        { messageId: row.id, reprocess: true },
        { uniqueKey: `reprocess-manual:${row.id}:${stamp}` },
      );
      if (inserted) queued += 1;
    }
    await audit(db, {
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.reprocessed-review',
      meta: { queued },
    });
    return c.json({ status: 'queued', queued }, 202);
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
    const sent = await db
      .select({ recipientDomain: messages.recipientDomain })
      .from(messages)
      .where(and(eq(messages.caseId, row.id), eq(messages.direction, 'outbound')));
    const trusted = await trustedDomainsOf(db, row.brokerId);
    const own = brokerDomains(brokerById.get(row.brokerId), sent, trusted);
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
      trustedDomains: trusted,
      replies: await Promise.all(
        replies.map(async (message) => {
          const content = message.contentEnc ? await messageContent<InboundContent>(vault, message) : null;
          return {
            id: message.id,
            status: message.status,
            classification: message.classification,
            receivedAt: message.receivedAt,
            senderDomain: message.senderDomain,
            dmarc: dmarcOf(content),
            ownDomain: senderMatchesDomains(content?.from ?? null, own),
            subject: content?.subject ?? null,
            text: content?.text ?? null,
          };
        }),
      ),
    });
  })
  // Mail that matched no request: an operator may read it (logged) and assign it to the request its reference names.
  .get('/messages/:id', async (c) => {
    const { db, vault } = c.get('deps');
    const row = await unmatched(c, c.req.param('id'));
    const content = await messageContent<InboundContent>(vault, row);
    await audit(db, {
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.viewed-message',
      targetType: 'message',
      targetId: row.id,
    });
    const text = `${content?.subject ?? ''}\n${content?.text ?? ''}`;
    return c.json({
      id: row.id,
      receivedAt: row.receivedAt,
      senderDomain: row.senderDomain,
      from: content?.from ?? null,
      subject: content?.subject ?? null,
      text: content?.text ?? null,
      reference: findReference(text),
    });
  })
  .post('/messages/:id/assign', async (c) => {
    const input = await body(c, z.object({ reference: z.string().trim().max(20) }));
    const { db, vault } = c.get('deps');
    const row = await unmatched(c, c.req.param('id'));
    const tail = referenceTail(input.reference);
    if (!tail) throw new ApiError(422, 'invalid-reference');
    const found = await db
      .select({ id: requests.id, caseId: requests.caseId, userId: cases.userId })
      .from(requests)
      .innerJoin(cases, eq(cases.id, requests.caseId))
      .where(sql`right(${requests.id}::text, 10) = ${tail}`)
      .limit(2);
    if (found.length > 1) throw new ApiError(409, 'ambiguous-reference');
    const request = found[0];
    if (!request) throw new ApiError(404, 'not-found');
    const content = await messageContent<InboundContent>(vault, row);
    if (!content) throw new ApiError(409, 'content-purged');
    // From the system key to the person's key, as every mail of a case.
    const sealed = encryptContent(vault, await vault.get(request.userId), row.id, content);
    await db.transaction(async (tx) => {
      const t = tx as unknown as typeof db;
      await t
        .update(messages)
        .set({
          userId: request.userId,
          caseId: request.caseId,
          requestId: request.id,
          kind: 'broker-reply',
          status: 'received',
          ...sealed,
        })
        .where(eq(messages.id, row.id));
      await enqueue(t, QUEUES.classifyReply, { messageId: row.id }, { uniqueKey: `classify:${row.id}` });
      await audit(t, {
        userId: request.userId,
        actor: 'operator',
        actorId: c.get('user').id,
        action: 'operator.assigned-message',
        targetType: 'case',
        targetId: request.caseId,
      });
    });
    return c.json({ status: 'assigned', caseId: request.caseId }, 202);
  })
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
  .post('/messages/:id/label', async (c) => {
    const input = await body(c, z.object({ label: z.enum(replyLabels) }));
    const { db } = c.get('deps');
    const [message] = await db
      .select({ id: messages.id, caseId: messages.caseId, userId: messages.userId })
      .from(messages)
      .where(eq(messages.id, c.req.param('id')));
    if (!message?.caseId) throw new ApiError(404, 'not-found');
    // A label set by hand can close a case, so it is logged like every other operator action on a person's data.
    await audit(db, {
      userId: message.userId,
      actor: 'operator',
      actorId: c.get('user').id,
      action: 'operator.labeled-message',
      targetType: 'message',
      targetId: message.id,
      meta: { label: input.label },
    });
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
  // An operator confirms the sender domain of a reply as the broker's own, for every person: a reply that passed
  // DMARC, from a domain that is neither the broker's yet nor a public mailbox provider. Logged; the replies of that
  // broker from there that wait for review are checked again right away.
  .post('/brokers/:id/reply-domains', async (c) => {
    const input = await body(c, z.object({ messageId: z.uuid() }));
    const { db, vault, brokerById, now } = c.get('deps');
    const brokerId = c.req.param('id');
    const broker = brokerById.get(brokerId);
    if (!broker) throw new ApiError(404, 'not-found');
    const [reply] = await db
      .select({ message: messages, brokerId: cases.brokerId })
      .from(messages)
      .innerJoin(cases, eq(cases.id, messages.caseId))
      .where(and(eq(messages.id, input.messageId), eq(messages.direction, 'inbound')));
    if (!reply || reply.brokerId !== brokerId) throw new ApiError(404, 'not-found');
    const content = reply.message.contentEnc ? await messageContent<InboundContent>(vault, reply.message) : null;
    const domain = reply.message.senderDomain?.toLowerCase() ?? null;
    if (!domain || !content) throw new ApiError(409, 'no-sender');
    if (isSharedMailDomain(domain)) throw new ApiError(409, 'shared-mail-domain');
    if (dmarcOf(content) !== 'pass') throw new ApiError(409, 'dmarc-not-passed');
    const trusted = await trustedDomainsOf(db, brokerId);
    if (senderMatchesDomains(content.from, brokerDomains(broker, [], trusted))) throw new ApiError(409, 'already-own');
    const domains = [...trusted, domain].slice(-10);
    const operatorId = c.get('user').id;
    await db
      .insert(brokerOverrides)
      .values({ brokerId, replyDomains: domains, updatedBy: operatorId })
      .onConflictDoUpdate({
        target: brokerOverrides.brokerId,
        set: { replyDomains: domains, updatedBy: operatorId, updatedAt: now() },
      });
    await audit(db, {
      actor: 'operator',
      actorId: operatorId,
      action: 'operator.trusted-reply-domain',
      targetType: 'broker',
      targetId: brokerId,
      meta: { domain, messageId: reply.message.id },
    });
    const waiting = await db
      .select({ id: messages.id })
      .from(messages)
      .innerJoin(cases, eq(cases.id, messages.caseId))
      .where(
        and(
          eq(cases.brokerId, brokerId),
          eq(messages.direction, 'inbound'),
          eq(messages.status, 'review'),
          eq(messages.senderDomain, domain),
        ),
      );
    const stamp = now().getTime();
    for (const row of waiting) {
      await enqueue(
        db,
        QUEUES.classifyReply,
        { messageId: row.id, reprocess: true },
        { uniqueKey: `reprocess-trusted:${row.id}:${stamp}` },
      );
    }
    return c.json({ domains, requeued: waiting.length });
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

/** An inbound mail that matched no request; anything else is not the operator's to read here. */
async function unmatched(c: Context<ApiEnv>, id: string) {
  const { db } = c.get('deps');
  const [row] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.direction, 'inbound'), isNull(messages.userId)));
  if (!row) throw new ApiError(404, 'not-found');
  return row;
}
