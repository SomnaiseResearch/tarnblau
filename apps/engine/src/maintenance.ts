import { addMonths, responseDeadline } from '@tarnblau/core';
import {
  auditEvents,
  cases,
  type Db,
  enqueue,
  identifiers,
  jobs,
  messages,
  profiles,
  requests,
  users,
} from '@tarnblau/db';
import {
  cleanupExpired,
  encryptContent,
  findOrigin,
  type InboundContent,
  messageContent,
  QUEUES,
  SYSTEM_SUBJECT,
} from '@tarnblau/platform';
import { and, eq, inArray, isNotNull, isNull, lt, lte, notExists, sql } from 'drizzle-orm';
import type { EngineContext } from './context.ts';
import { robotCanFile } from './form.ts';
import { dueProfiles } from './planning.ts';
import { latestRequest, recordEvent } from './state.ts';

/**
 * Retention periods in days, as the privacy notice states them (docs/privacy/retention.md). Metadata (dates, states,
 * digests) stays while the account exists; the letter and reply texts go after their period.
 */
export const RETENTION = {
  outboundDays: 400,
  inboundDays: 180,
  unmatchedInboundDays: 30,
  deadJobDays: 30,
  unverifiedAccountDays: 7,
  unverifiedIdentifierDays: 30,
} as const;

/** Queues planning for every profile whose cycle is due. */
export async function scheduleCycles(ctx: EngineContext): Promise<number> {
  const due = await dueProfiles(ctx.db, ctx.now());
  for (const userId of due) await enqueue(ctx.db, QUEUES.planUser, { userId }, { uniqueKey: `plan:${userId}` });
  return due.length;
}

const WATCHDOG_GRACE_MS = 15 * 60_000;
const UNCOMPOSED_GRACE_MS = 3600_000;

/**
 * Self-healing watchdog for work that could otherwise sit silently stranded (for example after a dead-lettered job or
 * transient outage): re-queues overdue request deadlines, due repeat rounds and uncomposed queued requests for active
 * profiles. Uses day-bucketed unique keys so each case is nudged at most once per UTC day.
 */
export async function sweepStalled(
  ctx: EngineContext,
  limit = 200,
): Promise<{ deadlines: number; rounds: number; compositions: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const dayKey = now.toISOString().slice(0, 10);
  const graceCutoff = new Date(now.getTime() - WATCHDOG_GRACE_MS);
  const composeCutoff = new Date(now.getTime() - UNCOMPOSED_GRACE_MS);

  const overdue = await db
    .select({ requestId: requests.id })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'awaiting-reply'),
        inArray(requests.status, ['sent', 'delivered', 'replied', 'overdue']),
        isNotNull(requests.dueAt),
        lte(requests.dueAt, graceCutoff),
      ),
    )
    .limit(limit);
  let deadlines = 0;
  for (const row of overdue) {
    if (
      await enqueue(
        db,
        QUEUES.requestDeadline,
        { requestId: row.requestId },
        { uniqueKey: `watchdog:deadline:${row.requestId}:${dayKey}` },
      )
    ) {
      deadlines++;
    }
  }

  const dueRounds = await db
    .select({ caseId: cases.id, round: cases.round })
    .from(cases)
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'completed'),
        isNotNull(cases.nextActionAt),
        lte(cases.nextActionAt, graceCutoff),
      ),
    )
    .limit(limit);
  let rounds = 0;
  for (const row of dueRounds) {
    if (
      await enqueue(
        db,
        QUEUES.caseRound,
        { caseId: row.caseId },
        { uniqueKey: `watchdog:round:${row.caseId}:${row.round + 1}:${dayKey}` },
      )
    ) {
      rounds++;
    }
  }

  const uncomposed = await db
    .select({ requestId: requests.id })
    .from(requests)
    .innerJoin(cases, eq(cases.id, requests.caseId))
    .innerJoin(profiles, eq(profiles.userId, cases.userId))
    .where(
      and(
        eq(profiles.status, 'active'),
        eq(cases.status, 'queued'),
        eq(requests.status, 'queued'),
        eq(requests.channel, 'email'),
        lte(requests.createdAt, composeCutoff),
        notExists(
          db
            .select({ id: messages.id })
            .from(messages)
            .where(
              and(
                eq(messages.requestId, requests.id),
                eq(messages.direction, 'outbound'),
                eq(messages.kind, 'request'),
              ),
            ),
        ),
      ),
    )
    .limit(limit);
  let compositions = 0;
  for (const row of uncomposed) {
    if (
      await enqueue(
        db,
        QUEUES.composeRequest,
        { requestId: row.requestId },
        { uniqueKey: `watchdog:compose:${row.requestId}:${dayKey}` },
      )
    ) {
      compositions++;
    }
  }

  return { deadlines, rounds, compositions };
}

/**
 * Moves cases still waiting in the old `action-needed` state (from before every step ran automatically) back onto the
 * autopilot. Replies that were held for review are classified again: today every reading ends in an automatic step. A
 * form-only broker gets the robot, or the case ends quietly when the robot cannot file there for the person. A request
 * that did not go out gets the next round, and a running one waits for the broker's deadline.
 */
export async function sweepWaitingCases(ctx: EngineContext, limit = 50): Promise<number> {
  const { db } = ctx;
  const now = ctx.now();
  const waiting = await db.select().from(cases).where(eq(cases.status, 'action-needed')).limit(limit);
  let moved = 0;
  for (const row of waiting) {
    const held = await db
      .select({ id: messages.id, classification: messages.classification })
      .from(messages)
      .where(
        and(
          eq(messages.caseId, row.id),
          eq(messages.direction, 'inbound'),
          eq(messages.status, 'review'),
          isNotNull(messages.requestId),
          isNotNull(messages.contentEnc),
        ),
      );
    const reclassify = held.filter((message) => message.classification?.method !== 'operator');
    if (reclassify.length) {
      for (const message of reclassify) {
        await enqueue(
          db,
          QUEUES.classifyReply,
          { messageId: message.id, reprocess: true },
          { uniqueKey: `autopilot:${message.id}` },
        );
      }
      continue;
    }
    const request = await latestRequest(db, row.id);
    const broker = ctx.brokerById.get(row.brokerId);
    const robot =
      request?.status === 'draft' || request?.status === 'replied' || request?.status === 'overdue'
        ? await robotCanFile(ctx, row.userId, broker)
        : false;
    const interval = await intervalMonths(db, row.userId);
    const claimed = await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      /** Moves the case on, unless another engine already did; then nothing else happens here. */
      const take = async (changes: Partial<typeof cases.$inferInsert>, event: string, data = {}) => {
        const taken = await t
          .update(cases)
          .set({ ...changes, lastEventAt: now, updatedAt: now })
          .where(and(eq(cases.id, row.id), eq(cases.status, 'action-needed')))
          .returning({ id: cases.id });
        if (taken.length) await recordEvent(t, row, event, data, now);
        return taken.length > 0;
      };
      if (!request || request.status === 'draft') {
        // A broker that takes requests only through its form or by post.
        if (request && robot) {
          if (!(await take({ status: 'queued', nextActionAt: null }, 'case.resumed'))) return false;
          await t.update(requests).set({ status: 'queued' }).where(eq(requests.id, request.id));
          await enqueue(t, QUEUES.formSubmit, { requestId: request.id }, { uniqueKey: `form:${request.id}` });
          return true;
        }
        if (!(await take({ status: 'cancelled', nextActionAt: null }, 'case.cancelled', { reason: 'manual-only' }))) {
          return false;
        }
        if (request) {
          await t.update(requests).set({ status: 'closed', closedAt: now }).where(eq(requests.id, request.id));
        }
        return true;
      }
      if (request.status === 'failed') {
        if (!(await take({ status: 'awaiting-reply', nextActionAt: now }, 'case.resumed'))) return false;
        await enqueue(t, QUEUES.caseRound, { caseId: row.id }, { uniqueKey: `round:${row.id}:${row.round + 1}` });
        return true;
      }
      if (request.status === 'closed') {
        const next = addMonths(now, interval);
        const outcome = request.outcome ?? 'unresponsive';
        if (!(await take({ status: 'completed', outcome, nextActionAt: next }, 'case.resumed'))) return false;
        await enqueue(
          t,
          QUEUES.caseRound,
          { caseId: row.id },
          { runAt: next, uniqueKey: `round:${row.id}:${row.round + 1}` },
        );
        return true;
      }
      if (request.status === 'queued') {
        if (!(await take({ status: 'queued', nextActionAt: null }, 'case.resumed'))) return false;
        await enqueue(t, QUEUES.composeRequest, { requestId: request.id }, { uniqueKey: `compose:${request.id}` });
        return true;
      }
      const due = request.dueAt ?? responseDeadline(request.sentAt ?? now, request.jurisdiction);
      if (!(await take({ status: 'awaiting-reply', nextActionAt: due }, 'case.resumed'))) return false;
      await enqueue(
        t,
        QUEUES.requestDeadline,
        { requestId: request.id },
        { runAt: due, uniqueKey: `deadline:${request.id}:${due.getTime()}` },
      );
      // A broker that insisted on its form while nobody could file there: our robot may be able to now.
      if (robot) {
        const insisted = await t
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              eq(messages.requestId, request.id),
              eq(messages.direction, 'inbound'),
              sql`${messages.classification}->>'label' = 'use-form'`,
            ),
          )
          .limit(1);
        if (insisted.length) {
          await enqueue(t, QUEUES.formSubmit, { requestId: request.id }, { uniqueKey: `form:${request.id}` });
        }
      }
      return true;
    });
    if (!claimed) continue;
    moved += 1;
  }
  return moved;
}

/**
 * Tries mail that matched no request again: a later catalog update, or a name that now tells two people apart, may let
 * the sender's broker and the person be found. A match moves the mail into the person's account, encrypted with their
 * key, and it is classified like any reply. What still fits nobody is purged with the unmatched mail's retention.
 */
export async function sweepUnmatched(ctx: EngineContext, limit = 100): Promise<number> {
  const { db, vault } = ctx;
  const rows = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.direction, 'inbound'),
        isNull(messages.userId),
        eq(messages.kind, 'unmatched'),
        isNotNull(messages.contentEnc),
      ),
    )
    .limit(limit);
  let moved = 0;
  for (const row of rows) {
    const content = await messageContent<InboundContent>(vault, row, SYSTEM_SUBJECT);
    if (!content) continue;
    const { origin, via } = await findOrigin(
      db,
      vault,
      {
        from: content.from,
        to: content.to,
        cc: content.cc,
        subject: content.subject,
        text: content.text,
        inReplyTo: row.inReplyTo,
        references: [],
      },
      ctx.config.TB_INBOUND_DOMAIN,
      ctx.catalog,
      { ignoreNames: [ctx.config.TB_OPERATOR_NAME, ctx.config.TB_OPERATOR_REPRESENTATIVE ?? ''].filter(Boolean) },
    );
    // About a request of a deleted account: nobody's, so it goes now instead of after the retention period.
    if (via === 'orphan') {
      await db.delete(messages).where(and(eq(messages.id, row.id), isNull(messages.userId)));
      continue;
    }
    if (!origin?.userId || !origin.requestId || via === 'report') continue;
    const userId = origin.userId;
    const key = await vault.get(userId);
    const assigned = await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const done = await t
        .update(messages)
        .set({
          userId,
          caseId: origin.caseId,
          requestId: origin.requestId,
          kind: 'broker-reply',
          status: 'received',
          classification: null,
          ...encryptContent(vault, key, row.id, content),
        })
        .where(and(eq(messages.id, row.id), isNull(messages.userId)))
        .returning({ id: messages.id });
      if (done.length) {
        await enqueue(t, QUEUES.classifyReply, { messageId: row.id }, { uniqueKey: `classify:${row.id}` });
      }
      return done.length > 0;
    });
    if (assigned) {
      moved += 1;
      ctx.logger.info('unmatched mail assigned', { messageId: row.id, via });
    }
  }
  return moved;
}

async function intervalMonths(db: Db, userId: string): Promise<number> {
  const [profile] = await db
    .select({ intervalMonths: profiles.intervalMonths })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return profile?.intervalMonths ?? 3;
}

/**
 * Applies the retention periods: purges message bodies past their period, deletes sign-ups and e-mail addresses that
 * were never confirmed, mail that matched no case, old security log entries, and expired technical records.
 */
export async function sweepRetention(ctx: EngineContext): Promise<{ purged: number; deleted: number }> {
  const { db, vault } = ctx;
  const now = ctx.now();
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
  let purged = 0;
  let deleted = 0;
  const purge = async (condition: ReturnType<typeof and>) => {
    const rows = await db
      .update(messages)
      .set({ contentEnc: null, contentPurgedAt: now })
      .where(and(condition, isNotNull(messages.contentEnc)))
      .returning({ id: messages.id });
    purged += rows.length;
  };
  await purge(and(eq(messages.direction, 'outbound'), lt(messages.createdAt, before(RETENTION.outboundDays))));
  await purge(and(eq(messages.direction, 'inbound'), lt(messages.createdAt, before(RETENTION.inboundDays))));
  // Account mail that finally failed is never needed again.
  await purge(and(eq(messages.kind, 'notification'), eq(messages.status, 'failed')));

  // Mail to our reply addresses that matched no case, including replies after an account was deleted: gone completely.
  const unmatched = await db
    .delete(messages)
    .where(
      and(
        eq(messages.direction, 'inbound'),
        isNull(messages.userId),
        lt(messages.createdAt, before(RETENTION.unmatchedInboundDays)),
      ),
    )
    .returning({ id: messages.id });
  deleted += unmatched.length;

  // System mail without an owner (the confirmation after an account deletion) that could not be sent.
  const orphaned = await db
    .delete(messages)
    .where(and(eq(messages.kind, 'notification'), isNull(messages.userId), lt(messages.createdAt, before(1))))
    .returning({ id: messages.id });
  deleted += orphaned.length;

  // Sign-ups that were never confirmed: the account and its data key.
  const unverified = await db
    .select({ id: users.id })
    .from(users)
    .where(and(isNull(users.emailVerifiedAt), lt(users.createdAt, before(RETENTION.unverifiedAccountDays))))
    .limit(500);
  for (const { id } of unverified) {
    await db.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.id, id));
      await vault.shred(id, tx as unknown as typeof db);
    });
  }
  deleted += unverified.length;

  // E-mail addresses added to a profile but never confirmed.
  const stale = await db
    .delete(identifiers)
    .where(
      and(
        isNull(identifiers.verifiedAt),
        inArray(identifiers.kind, ['email', 'workEmail']),
        lt(identifiers.createdAt, before(RETENTION.unverifiedIdentifierDays)),
      ),
    )
    .returning({ id: identifiers.id });
  deleted += stale.length;

  // Security log entries after the period the privacy notice names.
  const logged = await db
    .delete(auditEvents)
    .where(lt(auditEvents.createdAt, addMonths(now, -ctx.config.TB_RETENTION_SECURITY_LOG_MONTHS)))
    .returning({ id: auditEvents.id });
  deleted += logged.length;

  await cleanupExpired(db, now);
  await db.delete(jobs).where(and(isNotNull(jobs.deadAt), lt(jobs.deadAt, before(RETENTION.deadJobDays))));
  return { purged, deleted };
}

/** Re-wraps data keys after a key rotation, in batches. */
export async function rotateKeys(ctx: EngineContext): Promise<number> {
  return ctx.vault.rotate();
}
