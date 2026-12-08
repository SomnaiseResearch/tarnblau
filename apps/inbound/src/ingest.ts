import { emailDomain, findReference, findReferences, referenceTail, uuidv7 } from '@tarnblau/core';
import { type Db, enqueue, messages } from '@tarnblau/db';
import { type InboundMail, replyTokenFrom } from '@tarnblau/mail';
import { encryptContent, inboundHeaders, type Logger, QUEUES, SYSTEM_SUBJECT, type Vault } from '@tarnblau/platform';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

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
}

export type IngestResult = {
  status: 'matched' | 'unmatched' | 'duplicate' | 'bounce';
  messageId: string | null;
};

type MessageRow = typeof messages.$inferSelect;

/** Outbound states a delivery failure may still change; later ones (bounced, failed) stay as they are. */
const UNSETTLED = ['queued', 'sending', 'sent', 'delivered'] as const;

/** Matches an unambiguous request reference tail against our outbound request letters. */
async function matchByReferenceTail(db: Db, tail: string): Promise<MessageRow | undefined> {
  const letters = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.direction, 'outbound'),
        eq(messages.kind, 'request'),
        sql`right(${messages.requestId}::text, 10) = ${tail}`,
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(5);
  // A reference names one request; two requests with the same tail would be ambiguous, so neither is taken.
  return letters.length && letters.every((letter) => letter.requestId === letters[0]!.requestId)
    ? letters[0]
    : undefined;
}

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
  let origin: MessageRow | undefined;
  let via: 'report' | 'token' | 'thread' | 'reference' | 'body-reference' | 'none' = 'none';
  const reported = mail.delivery?.originalMessageId;
  if (reported) {
    [origin] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.direction, 'outbound'), eq(messages.messageIdHeader, reported)));
    if (origin) via = 'report';
  }
  const token = origin ? null : replyTokenFrom([...mail.to, ...mail.cc], ctx.inboundDomain);
  if (token) {
    [origin] = await db.select().from(messages).where(eq(messages.replyToken, token));
    if (origin) via = 'token';
  }
  if (!origin) {
    const ids = [mail.inReplyTo, ...mail.references].filter((id): id is string => !!id);
    if (ids.length) {
      [origin] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.direction, 'outbound'), inArray(messages.messageIdHeader, ids)));
      if (origin) via = 'thread';
    }
  }
  if (!origin) {
    const tail = referenceTail(findReference(mail.subject) ?? '');
    if (tail) {
      origin = await matchByReferenceTail(db, tail);
      if (origin) via = 'reference';
    }
  }
  if (!origin) {
    const refs = findReferences(mail.text);
    if (refs.length === 1) {
      const tail = referenceTail(refs[0]!);
      if (tail) {
        origin = await matchByReferenceTail(db, tail);
        if (origin) via = 'body-reference';
      }
    }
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
        status: bounce ? 'received' : dmarcFailed || !origin ? 'review' : 'received',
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
