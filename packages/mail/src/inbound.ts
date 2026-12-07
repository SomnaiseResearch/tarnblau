import { createHmac, timingSafeEqual } from 'node:crypto';
import { type AddressObject, simpleParser } from 'mailparser';

/** A received e-mail, normalized from raw MIME or from a provider's JSON. */
export interface InboundMail {
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  /** Header names in lower case. */
  headers: Record<string, string>;
  attachments: Array<{ filename: string | null; contentType: string; size: number }>;
  authentication: { dkim: string | null; dmarc: string | null; spf: string | null };
}

const MAX_TEXT = 200_000;

function addresses(value: AddressObject | AddressObject[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((group) => group.value.map((entry) => entry.address?.toLowerCase() ?? '')).filter(Boolean);
}

/** Converts HTML mail bodies to readable text without executing or fetching anything. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function authenticationResults(header: string | undefined) {
  const pick = (method: string) => header?.match(new RegExp(`\\b${method}=(\\w+)`, 'i'))?.[1]?.toLowerCase() ?? null;
  return { dkim: pick('dkim'), dmarc: pick('dmarc'), spf: pick('spf') };
}

/** Parses a raw RFC 5322 message. */
export async function parseRawMail(raw: Buffer | string): Promise<InboundMail> {
  const parsed = await simpleParser(raw, { skipHtmlToText: true, skipTextToHtml: true, skipImageLinks: true });
  const headers: Record<string, string> = {};
  for (const line of parsed.headerLines) {
    const value = line.line.slice(line.line.indexOf(':') + 1).trim();
    headers[line.key] = headers[line.key] ? `${headers[line.key]}, ${value}` : value;
  }
  const references = Array.isArray(parsed.references)
    ? parsed.references
    : parsed.references
      ? [parsed.references]
      : [];
  const text = parsed.text?.trim() || (typeof parsed.html === 'string' ? htmlToText(parsed.html) : '');
  return {
    messageId: parsed.messageId ?? null,
    inReplyTo: parsed.inReplyTo ?? null,
    references,
    from: addresses(parsed.from)[0] ?? '',
    to: addresses(parsed.to),
    cc: addresses(parsed.cc),
    subject: parsed.subject ?? '',
    text: text.slice(0, MAX_TEXT),
    headers,
    attachments: parsed.attachments.map((a) => ({
      filename: a.filename ?? null,
      contentType: a.contentType,
      size: a.size,
    })),
    authentication: authenticationResults(headers['authentication-results']),
  };
}

/** Normalizes a received e-mail as returned by Resend's receiving API. */
export function fromResendReceived(mail: Record<string, unknown>): InboundMail {
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  const rawHeaders = (mail.headers && typeof mail.headers === 'object' ? mail.headers : {}) as Record<string, unknown>;
  const headers = Object.fromEntries(
    Object.entries(rawHeaders).map(([key, value]) => [key.toLowerCase(), String(value)]),
  ) as Record<string, string>;
  const auth = (mail.authentication && typeof mail.authentication === 'object' ? mail.authentication : {}) as Record<
    string,
    unknown
  >;
  const html = typeof mail.html === 'string' ? mail.html : '';
  const text = (typeof mail.text === 'string' && mail.text.trim()) || htmlToText(html);
  const extract = (value: string) => value.match(/<([^>]+)>/)?.[1] ?? value;
  return {
    messageId: headers['message-id'] ?? null,
    inReplyTo: headers['in-reply-to'] ?? null,
    references: (headers.references ?? '').split(/\s+/).filter(Boolean),
    from: extract(String(mail.from ?? '')).toLowerCase(),
    to: strings(mail.to).map((v) => extract(v).toLowerCase()),
    cc: strings(mail.cc).map((v) => extract(v).toLowerCase()),
    subject: typeof mail.subject === 'string' ? mail.subject : '',
    text: text.slice(0, MAX_TEXT),
    headers,
    attachments: Array.isArray(mail.attachments)
      ? mail.attachments.map((a: Record<string, unknown>) => ({
          filename: typeof a.filename === 'string' ? a.filename : null,
          contentType: typeof a.content_type === 'string' ? a.content_type : 'application/octet-stream',
          size: typeof a.size === 'number' ? a.size : 0,
        }))
      : [],
    authentication: {
      dkim: typeof auth.dkim === 'string' ? auth.dkim : null,
      dmarc: typeof auth.dmarc === 'string' ? auth.dmarc : null,
      spf: typeof auth.spf === 'string' ? auth.spf : null,
    },
  };
}

/** Builds the per-message reply address: r-<token>@<inbound domain>. */
export function replyAddress(token: string, inboundDomain: string): string {
  return `r-${token}@${inboundDomain}`;
}

/** Finds our reply token among the recipients of an inbound mail. */
export function replyTokenFrom(recipients: readonly string[], inboundDomain: string): string | null {
  const domain = inboundDomain.toLowerCase();
  for (const recipient of recipients) {
    const match = /^r-([a-z2-7]{20})@(.+)$/.exec(recipient.toLowerCase());
    if (match && match[2] === domain) return match[1]!;
  }
  return null;
}

/**
 * Verifies a Svix-signed webhook (used by Resend). The secret has the form `whsec_<base64>`; signatures cover
 * `id.timestamp.body` and must be younger than five minutes.
 */
export function verifySvix(
  secret: string,
  headers: Readonly<Record<string, string | undefined>>,
  body: string,
  now = Date.now(),
): boolean {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = headers['svix-signature'];
  if (!secret.startsWith('whsec_') || !id || !timestamp || !signatures || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.slice(6), 'base64');
  if (key.byteLength < 16) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(' ').some((entry) => {
    const [version, signature] = entry.split(',');
    if (version !== 'v1' || !signature) return false;
    const value = Buffer.from(signature, 'base64');
    return value.byteLength === expected.byteLength && timingSafeEqual(value, expected);
  });
}

/**
 * Verifies the generic inbound endpoint used by mail relays (Postfix pipe, Cloudflare Email Workers):
 * header `x-forget-me-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`.
 */
export function verifyRelaySignature(
  secret: string,
  header: string | undefined,
  body: Buffer,
  now = Date.now(),
): boolean {
  const parts = Object.fromEntries((header ?? '').split(',').map((part) => part.split('=', 2) as [string, string]));
  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest();
  return timingSafeEqual(Buffer.from(signature, 'hex'), expected);
}

/** Signs a body for {@link verifyRelaySignature}; used by the relay script and tests. */
export function signRelayBody(secret: string, body: Buffer, now = Date.now()): string {
  const timestamp = Math.floor(now / 1000);
  const signature = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}
