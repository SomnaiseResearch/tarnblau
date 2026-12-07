import { authorizations, type Db, enqueue, type Job, messages, PostponeJob, profiles } from '@tarnblau/db';
import { type MailTransport, type OutboundMessage, PermanentMailError, RateLimitedError } from '@tarnblau/mail';
import {
  authorizationDocument,
  type Config,
  type Logger,
  messageContent,
  type OutboundContent,
  QUEUES,
  rateLimit,
  type Vault,
} from '@tarnblau/platform';
import { and, eq, inArray } from 'drizzle-orm';

export interface DispatcherContext {
  db: Db;
  vault: Vault;
  transport: MailTransport;
  config: Config;
  logger: Logger;
  /** Maximum messages per recipient domain and hour, so a broker's mail system is not flooded. */
  perDomainHourly: number;
  /** Maximum letters per UTC day across all brokers, to stay within a mailbox's sending quota; 0 or unset: no limit. */
  dailyLimit?: number;
  now: () => Date;
}

/**
 * The provider's error, kept in clear for operators, without the e-mail addresses that SMTP replies often quote
 * ("550 5.1.1 <name@example.org>: Recipient address rejected").
 */
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .slice(0, 2000)
    .split(/(\s+)/)
    .map((part) => (part.includes('@') ? '[address]' : part))
    .join('')
    .slice(0, 500);
}

/**
 * When a letter to this domain may go out: now (null), or at the start of the next hour (per-domain pacing) or of the
 * next UTC day (daily limit, TB_SEND_DAILY_LIMIT), each with a little jitter so held letters do not all leave at once.
 */
export async function nextSendSlot(
  db: Db,
  domain: string,
  limits: { perDomainHourly: number; daily: number },
  now: Date,
  random: () => number = Math.random,
): Promise<{ at: Date; reason: string } | null> {
  if (limits.daily > 0 && !(await rateLimit(db, 'send:letters', limits.daily, 86_400, now))) {
    const nextDay = Math.ceil(now.getTime() / 86_400_000) * 86_400_000;
    return { at: new Date(nextDay + Math.floor(random() * 1_800_000)), reason: 'daily sending limit' };
  }
  if (!(await rateLimit(db, `send:${domain}`, limits.perDomainHourly, 3600, now))) {
    const nextHour = Math.ceil(now.getTime() / 3600_000) * 3600_000;
    return { at: new Date(nextHour + Math.floor(random() * 300_000)), reason: `pacing ${domain}` };
  }
  return null;
}

/**
 * Delivers one stored message. Before sending, it re-checks that the person's authorisation is still valid,
 * because a revocation between composing and sending must stop the letter.
 */
export async function sendMessage(
  ctx: DispatcherContext,
  messageId: string,
  job?: Pick<Job, 'attempts' | 'maxAttempts'>,
) {
  const { db, vault, transport } = ctx;
  const [message] = await db.select().from(messages).where(eq(messages.id, messageId));
  if (message?.direction !== 'outbound' || !['queued', 'sending'].includes(message.status)) return 'skipped';
  if (!message.messageIdHeader) throw new Error('message lacks a Message-ID');
  if (!message.userId && message.kind !== 'notification') throw new Error('request message lacks an owner');
  const content = await messageContent<OutboundContent>(vault, message);
  if (!content) return 'skipped';

  let attachment: OutboundMessage['attachments'];
  if (message.kind !== 'notification') {
    const [profile] = await db.select().from(profiles).where(eq(profiles.userId, message.userId!));
    const [authorization] = content.attachAuthorization
      ? await db.select().from(authorizations).where(eq(authorizations.id, content.attachAuthorization))
      : [];
    if (profile?.status === 'paused') {
      throw new PostponeJob(new Date(ctx.now().getTime() + 6 * 3600_000), 'profile paused');
    }
    if (profile?.status !== 'active' || !authorization || authorization.revokedAt) {
      await db
        .update(messages)
        .set({ status: 'failed', lastError: 'authorisation no longer valid' })
        .where(eq(messages.id, messageId));
      return 'cancelled';
    }
    attachment = [
      {
        filename: 'authorisation.pdf',
        content: await authorizationDocument(vault, authorization),
        contentType: 'application/pdf',
      },
    ];
    const slot = await nextSendSlot(
      db,
      message.recipientDomain ?? 'unknown',
      { perDomainHourly: ctx.perDomainHourly, daily: ctx.dailyLimit ?? 0 },
      ctx.now(),
    );
    if (slot) throw new PostponeJob(slot.at, slot.reason);
  }

  await db
    .update(messages)
    .set({ status: 'sending', attempts: message.attempts + 1 })
    .where(and(eq(messages.id, messageId), inArray(messages.status, ['queued', 'sending'])));
  try {
    const result = await transport.send({
      from: content.from,
      to: content.to,
      replyTo: content.replyTo ?? undefined,
      subject: content.subject,
      text: content.text,
      // Messages stored before HTML mails carry text only and are sent as before.
      html: content.html ?? undefined,
      messageId: message.messageIdHeader,
      inReplyTo: content.inReplyTo ?? undefined,
      references: content.references.length ? content.references : undefined,
      headers:
        message.kind === 'notification'
          ? {
              'Auto-Submitted': 'auto-generated',
              // One-click unsubscribe (RFC 8058) for the weekly summary.
              ...(content.unsubscribeUrl
                ? {
                    'List-Unsubscribe': `<${content.unsubscribeUrl}>`,
                    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                  }
                : {}),
            }
          : undefined,
      attachments: attachment,
      idempotencyKey: message.id,
    });
    const sentAt = ctx.now();
    await db.transaction(async (tx) => {
      // System mail without an owner (the confirmation after an account deletion) leaves no trace once sent.
      if (message.kind === 'notification' && !message.userId) {
        await tx.delete(messages).where(eq(messages.id, messageId));
        return;
      }
      // Account mail (codes, notices) is not needed after delivery: drop its content right away.
      const purge = message.kind === 'notification' ? { contentEnc: null, contentPurgedAt: sentAt } : {};
      await tx
        .update(messages)
        .set({
          status: 'sent',
          sentAt,
          provider: result.provider,
          providerId: result.providerId,
          lastError: null,
          ...purge,
        })
        .where(eq(messages.id, messageId));
      await enqueue(tx as unknown as Db, QUEUES.messageEvent, { messageId, event: 'sent' });
    });
    ctx.logger.info('message sent', { messageId, kind: message.kind, provider: result.provider });
    return 'sent';
  } catch (error) {
    if (error instanceof RateLimitedError) {
      await db.update(messages).set({ status: 'queued' }).where(eq(messages.id, messageId));
      throw new PostponeJob(error.until, 'provider rate limit');
    }
    const permanent = error instanceof PermanentMailError;
    const lastAttempt = job ? job.attempts >= job.maxAttempts : false;
    if (permanent || lastAttempt) {
      await db.transaction(async (tx) => {
        // Account mail that finally failed is never needed again: its content goes at once.
        const purge = message.kind === 'notification' ? { contentEnc: null, contentPurgedAt: ctx.now() } : {};
        await tx
          .update(messages)
          .set({ status: 'failed', lastError: errorText(error), ...purge })
          .where(eq(messages.id, messageId));
        await enqueue(tx as unknown as Db, QUEUES.messageEvent, { messageId, event: 'failed' });
      });
      ctx.logger.error('message failed', { messageId, error });
      return 'failed';
    }
    await db
      .update(messages)
      .set({ status: 'queued', lastError: errorText(error) })
      .where(eq(messages.id, messageId));
    throw error;
  }
}
