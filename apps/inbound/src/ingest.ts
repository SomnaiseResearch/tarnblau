import { emailDomain, uuidv7 } from '@forget-me/core';
import { type Db, enqueue, messages } from '@forget-me/db';
import { type InboundMail, replyTokenFrom } from '@forget-me/mail';
import { encryptContent, inboundHeaders, type Logger, QUEUES, SYSTEM_SUBJECT, type Vault } from '@forget-me/platform';
import { and, eq, inArray } from 'drizzle-orm';

export interface InboundContext {
  db: Db;
  vault: Vault;
  logger: Logger;
  inboundDomain: string;
  now: () => Date;
}

export type IngestResult = { status: 'matched' | 'unmatched' | 'duplicate'; messageId: string | null };

/**
 * Stores a received mail and queues it for classification. Replies are matched through the per-message reply
 * address (unguessable token) or, failing that, through In-Reply-To/References against our Message-IDs.
 * Unmatched mail is kept encrypted with the system key for a short time so an operator can look at it.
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
  const token = replyTokenFrom([...mail.to, ...mail.cc], ctx.inboundDomain);
  let origin: typeof messages.$inferSelect | undefined;
  if (token) [origin] = await db.select().from(messages).where(eq(messages.replyToken, token));
  if (!origin) {
    const ids = [mail.inReplyTo, ...mail.references].filter((id): id is string => !!id);
    if (ids.length) {
      [origin] = await db
        .select()
        .from(messages)
        .where(and(eq(messages.direction, 'outbound'), inArray(messages.messageIdHeader, ids)));
    }
  }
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
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.insert(messages).values({
      id,
      userId,
      caseId: origin?.caseId ?? null,
      requestId: origin?.requestId ?? null,
      direction: 'inbound',
      kind: origin ? 'broker-reply' : 'unmatched',
      status: dmarcFailed || !origin ? 'review' : 'received',
      messageIdHeader: mail.messageId,
      inReplyTo: mail.inReplyTo,
      senderDomain: mail.from ? emailDomain(mail.from) : null,
      receivedAt: ctx.now(),
      ...encryptContent(vault, key, id, content),
    });
    if (origin) await enqueue(t, QUEUES.classifyReply, { messageId: id }, { uniqueKey: `classify:${id}` });
  });
  ctx.logger.info('inbound mail stored', {
    message: id,
    matched: !!origin,
    via: token ? 'token' : origin ? 'thread' : 'none',
  });
  return { status: origin ? 'matched' : 'unmatched', messageId: id };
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
