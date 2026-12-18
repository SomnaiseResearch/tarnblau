import type { Broker } from '@tarnblau/catalog';
import { classifyReply, emailDomain, uuidv7 } from '@tarnblau/core';
import { type Db, enqueue, messages } from '@tarnblau/db';
import type { InboundMail } from '@tarnblau/mail';
import {
  encryptContent,
  findOrigin,
  inboundHeaders,
  type Logger,
  QUEUES,
  SYSTEM_SUBJECT,
  type Vault,
} from '@tarnblau/platform';
import { and, eq, inArray } from 'drizzle-orm';

export interface InboundContext {
  db: Db;
  vault: Vault;
  logger: Logger;
  inboundDomain: string;
  now: () => Date;
  /**
   * Whether mail that matches no request is kept for an operator (default). Mailbox mode turns this off: the mailbox
   * may hold other mail, which the service then neither stores nor deletes.
   */
  keepUnmatched?: boolean;
  /** Brokers whose domains a reply without our address, thread or reference is matched against; the catalog if absent. */
  catalog?: readonly Broker[];
  /** Names that never assign a reply by name: the operator's, which every letter carries as the person's agent. */
  ignoreNames?: readonly string[];
}

export type IngestResult = {
  /** `ignored`: about a request whose account was deleted; neither stored nor matched, removed from the mailbox. */
  status: 'matched' | 'unmatched' | 'duplicate' | 'bounce' | 'ignored';
  messageId: string | null;
};

/** Outbound states a delivery failure may still change; later ones (bounced, failed) stay as they are. */
const UNSETTLED = ['queued', 'sending', 'sent', 'delivered'] as const;

/**
 * Stores a received mail and queues it for classification. Replies are matched through the per-message reply
 * address (unguessable token), failing that through In-Reply-To/References against our Message-IDs, and last through
 * the request reference (TB-XXXX-XXXX) in the subject or unambiguously in the body. As for every reply, the engine
 * changes a case automatically only for mail from the broker's own domains (except harmless acknowledgments). A
 * delivery status notification about one of our messages is stored as a bounce of that message instead and never
 * classified. Unmatched mail is kept encrypted with the system key for a short time so an operator can look at it.
 */
export async function ingestMail(ctx: InboundContext, mail: InboundMail): Promise<IngestResult> {
  const { db, vault } = ctx;
  if (mail.messageId) {
    const [duplicate] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), eq(messages.messageIdHeader, mail.messageId)));
    if (duplicate) return { status: 'duplicate', messageId: duplicate.id };
  }
  const { origin, via } = await findOrigin(
    db,
    vault,
    {
      from: mail.from,
      to: mail.to,
      cc: mail.cc,
      subject: mail.subject,
      text: mail.text,
      inReplyTo: mail.inReplyTo,
      references: mail.references,
      reportedMessageId: mail.delivery?.originalMessageId ?? null,
    },
    ctx.inboundDomain,
    ctx.catalog,
    { ignoreNames: ctx.ignoreNames },
  );
  // A reply to a request of a deleted account: nobody's, so nothing of it is kept and nothing answers it.
  if (via === 'orphan') {
    ctx.logger.info('inbound mail ignored', { via, senderDomain: mail.from ? emailDomain(mail.from) : null });
    return { status: 'ignored', messageId: null };
  }
  if (!origin && ctx.keepUnmatched === false) return { status: 'unmatched', messageId: null };
  const bounce = via === 'report';
  const userId = origin?.userId ?? null;
  const id = uuidv7(ctx.now().getTime());
  const key = await (userId ? vault.get(userId) : vault.ensure(SYSTEM_SUBJECT));
  const content = {
    from: mail.from,
    to: mail.to,
    cc: mail.cc,
    subject: mail.subject.slice(0, 500),
    text: mail.text,
    headers: inboundHeaders({
      ...mail.headers,
      ...(mail.authentication.dmarc ? { 'authentication-results': `dmarc=${mail.authentication.dmarc}` } : {}),
    }),
    attachments: mail.attachments,
  };
  const dmarcFailed = mail.authentication.dmarc === 'fail';
  // Mail no request fits is read by the rules right away and needs nobody: a receipt changes nothing, and for an
  // answer the reminder at the deadline brings the broker back to its request. It stays listed for a short time.
  const reading =
    !origin && !bounce
      ? classifyReply({ from: mail.from, subject: mail.subject, text: mail.text, headers: content.headers })
      : null;
  const failed = bounce && mail.delivery?.action === 'failed';
  const stored = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    // The unique index on inbound Message-IDs makes this idempotent when two pollers fetch the same mail.
    const inserted = await t
      .insert(messages)
      .values({
        id,
        userId,
        caseId: origin?.caseId ?? null,
        requestId: origin?.requestId ?? null,
        direction: 'inbound',
        kind: bounce ? 'bounce' : origin ? 'broker-reply' : 'unmatched',
        status: bounce ? 'received' : !origin ? 'classified' : dmarcFailed ? 'review' : 'received',
        classification: reading ? { ...reading, method: 'rules' as const } : null,
        messageIdHeader: mail.messageId,
        inReplyTo: mail.inReplyTo,
        senderDomain: mail.from ? emailDomain(mail.from) : null,
        receivedAt: ctx.now(),
        ...encryptContent(vault, key, id, content),
      })
      .onConflictDoNothing()
      .returning({ id: messages.id });
    if (!inserted.length) return false;
    if (failed && origin) {
      const marked = await t
        .update(messages)
        .set({ status: 'bounced' })
        .where(and(eq(messages.id, origin.id), inArray(messages.status, [...UNSETTLED])))
        .returning({ id: messages.id });
      if (marked.length && origin.kind !== 'notification') {
        await enqueue(t, QUEUES.messageEvent, { messageId: origin.id, event: 'bounced' });
      }
    } else if (origin && !bounce) {
      await enqueue(t, QUEUES.classifyReply, { messageId: id }, { uniqueKey: `classify:${id}` });
    }
    return true;
  });
  if (!stored) {
    const [existing] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.direction, 'inbound'), eq(messages.messageIdHeader, mail.messageId ?? '')));
    return { status: 'duplicate', messageId: existing?.id ?? null };
  }
  ctx.logger.info('inbound mail stored', {
    messageId: id,
    matched: !!origin,
    via,
    ...(bounce ? { action: mail.delivery?.action ?? null, status: mail.delivery?.status ?? null } : {}),
  });
  return { status: bounce ? 'bounce' : origin ? 'matched' : 'unmatched', messageId: id };
}

/** Maps a provider delivery event (by provider message id) to the engine's message events. */
export async function deliveryEvent(
  ctx: InboundContext,
  provider: string,
  providerId: string,
  event: 'delivered' | 'bounced' | 'failed',
): Promise<boolean> {
  const [message] = await ctx.db
    .select({ id: messages.id, status: messages.status })
    .from(messages)
    .where(and(eq(messages.provider, provider), eq(messages.providerId, providerId)));
  if (!message) return false;
  await ctx.db
    .update(messages)
    .set({ status: event === 'delivered' ? 'delivered' : event === 'bounced' ? 'bounced' : 'failed' })
    .where(eq(messages.id, message.id));
  await enqueue(ctx.db, QUEUES.messageEvent, { messageId: message.id, event });
  return true;
}
