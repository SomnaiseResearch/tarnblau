import nodemailer, { type Transporter } from 'nodemailer';
import { headerSafe } from './html/escape.ts';

/** A message ready for delivery: plain text with an optional HTML alternative; attachments are small PDFs. */
export interface OutboundMessage {
  from: { name: string; address: string };
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  /** HTML alternative with the same content as `text`. Clients that cannot show HTML fall back to the text. */
  html?: string;
  /** Our own Message-ID including angle brackets, used to thread replies. */
  messageId: string;
  inReplyTo?: string;
  references?: string[];
  headers?: Record<string, string>;
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>;
  /** Stable per message, so a retry after a timeout cannot send twice where the provider supports it. */
  idempotencyKey: string;
}

export interface SendResult {
  provider: string;
  providerId: string | null;
}

export interface MailTransport {
  readonly name: string;
  send(message: OutboundMessage): Promise<SendResult>;
}

/** The provider refused the message for good (invalid recipient, rejected content). Do not retry. */
export class PermanentMailError extends Error {
  override name = 'PermanentMailError';
}

/** The provider asked us to slow down. Retry after the given time without counting an attempt. */
export class RateLimitedError extends Error {
  override name = 'RateLimitedError';
  readonly until: Date;
  constructor(until: Date) {
    super(`rate limited until ${until.toISOString()}`);
    this.until = until;
  }
}

/** Header values never carry line breaks, whatever ends up in a brand name or subject. */
function safeHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!headers) return undefined;
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.replace(/[^\w-]/g, ''), headerSafe(value)]),
  );
}

/** SMTP delivery, for any provider (and Mailpit during development). Tests pass a nodemailer stream transport. */
export function smtpTransport(target: string | Transporter): MailTransport {
  const transporter = typeof target === 'string' ? nodemailer.createTransport(target) : target;
  return {
    name: 'smtp',
    async send(message) {
      try {
        const info = await transporter.sendMail({
          from: { name: headerSafe(message.from.name), address: message.from.address },
          to: message.to,
          replyTo: message.replyTo,
          subject: headerSafe(message.subject),
          text: message.text,
          html: message.html,
          messageId: message.messageId,
          inReplyTo: message.inReplyTo,
          references: message.references,
          headers: safeHeaders(message.headers),
          attachments: message.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType,
          })),
        });
        return { provider: 'smtp', providerId: info.messageId ?? null };
      } catch (error) {
        const code = (error as { responseCode?: number }).responseCode;
        if (code && code >= 500 && code < 600 && code !== 503) throw new PermanentMailError((error as Error).message);
        throw error;
      }
    },
  };
}

/** Resend HTTP API with idempotency keys and Retry-After handling. */
export function resendTransport(apiKey: string, baseUrl = 'https://api.resend.com'): MailTransport {
  return {
    name: 'resend',
    async send(message) {
      const response = await fetch(`${baseUrl}/emails`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          'idempotency-key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: `"${headerSafe(message.from.name).replace(/[\\"]/g, '')}" <${message.from.address}>`,
          to: message.to,
          reply_to: message.replyTo,
          subject: headerSafe(message.subject),
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
          headers: {
            'Message-ID': message.messageId,
            ...(message.inReplyTo ? { 'In-Reply-To': message.inReplyTo } : {}),
            ...(message.references?.length ? { References: message.references.join(' ') } : {}),
            ...safeHeaders(message.headers),
          },
          attachments: message.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content.toString('base64'),
            content_type: a.contentType,
          })),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get('retry-after'));
        const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 86_400) : 60;
        throw new RateLimitedError(new Date(Date.now() + seconds * 1000));
      }
      const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
      if (response.status >= 400 && response.status < 500) {
        throw new PermanentMailError(`resend ${response.status}: ${body.message ?? 'rejected'}`);
      }
      if (!response.ok) throw new Error(`resend ${response.status}: ${body.message ?? 'error'}`);
      return { provider: 'resend', providerId: body.id ?? null };
    },
  };
}

/** Keeps messages in memory, for tests and the local demo. */
export function memoryTransport(): MailTransport & { sent: OutboundMessage[] } {
  const sent: OutboundMessage[] = [];
  return {
    name: 'memory',
    sent,
    async send(message) {
      sent.push(message);
      return { provider: 'memory', providerId: `mem-${sent.length}` };
    },
  };
}

/**
 * Picks the transport from the environment: `TB_MAIL_TRANSPORT` is `smtp` (with `TB_SMTP_URL`), `resend`
 * (with `TB_RESEND_API_KEY`) or `memory`.
 */
export function transportFromEnv(env: NodeJS.ProcessEnv = process.env, prefix = 'FM'): MailTransport {
  const kind = env[`${prefix}_MAIL_TRANSPORT`] ?? 'smtp';
  if (kind === 'smtp') {
    const url = env[`${prefix}_SMTP_URL`];
    if (!url) throw new Error(`${prefix}_SMTP_URL is not set`);
    return smtpTransport(url);
  }
  if (kind === 'resend') {
    const key = env[`${prefix}_RESEND_API_KEY`];
    if (!key) throw new Error(`${prefix}_RESEND_API_KEY is not set`);
    return resendTransport(key);
  }
  if (kind === 'memory') return memoryTransport();
  throw new Error(`unknown mail transport "${kind}"`);
}
