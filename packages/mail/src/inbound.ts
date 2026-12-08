import { createHmac, timingSafeEqual } from 'node:crypto';
import { type AddressObject, type ParsedMail, simpleParser } from 'mailparser';
import { extractPdfText } from './pdf.ts';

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
  /** Set when the mail is a delivery status notification (RFC 3464) about a message we sent. */
  delivery?: DeliveryReport | null;
}

/** The parts of a delivery status notification the inbound service acts on. */
export interface DeliveryReport {
  /** "failed" if any recipient failed for good, else "delayed" if any is delayed, else the first action reported. */
  action: 'failed' | 'delayed' | 'delivered' | 'relayed' | 'expanded' | null;
  /** First status code of the worst action, for example "5.1.1". */
  status: string | null;
  /** Message-ID of the message the report is about, with angle brackets. */
  originalMessageId: string | null;
}

const MAX_TEXT = 200_000;
const REPORT_TYPES = new Set(['delivery-status', 'global-delivery-status']);
const ORIGINAL_PARTS = new Set(['message/rfc822', 'text/rfc822-headers', 'message/global', 'message/global-headers']);
const ACTIONS = ['failed', 'delayed', 'delivered', 'relayed', 'expanded'] as const;

/** The header block of an attached message, unfolded enough to read one Message-ID. */
function messageIdOf(part: Buffer): string | null {
  const text = part.subarray(0, 64 * 1024).toString('utf8');
  const end = text.search(/\r?\n\r?\n/);
  const headers = end === -1 ? text : text.slice(0, end);
  return /^message-id:\s*(<[^<>\s]{1,500}>)/im.exec(headers)?.[1] ?? null;
}

/**
 * Reads a delivery status notification: a multipart/report of type delivery-status. mailparser puts the
 * machine-readable status fields into the text and the returned message (or its headers) into the attachments.
 */
export function deliveryReport(parsed: Pick<ParsedMail, 'headers' | 'text' | 'attachments'>): DeliveryReport | null {
  const type = parsed.headers.get('content-type') as { value?: string; params?: Record<string, string> } | undefined;
  const reportType = type?.params?.['report-type']?.toLowerCase() ?? '';
  if (type?.value?.toLowerCase() !== 'multipart/report' || !REPORT_TYPES.has(reportType)) return null;
  const found: Array<{ action: (typeof ACTIONS)[number]; status: string | null }> = [];
  let pending: (typeof ACTIONS)[number] | null = null;
  let status: string | null = null;
  for (const line of (parsed.text ?? '').split(/\r?\n/)) {
    const field = /^(action|status):\s*(\S+)/i.exec(line.trim());
    if (!field) continue;
    const value = field[2]!.toLowerCase();
    if (field[1]!.toLowerCase() === 'action') {
      if (pending) found.push({ action: pending, status });
      pending = (ACTIONS as readonly string[]).includes(value) ? (value as (typeof ACTIONS)[number]) : null;
      status = null;
    } else if (/^[245]\.\d{1,3}\.\d{1,3}$/.test(value)) {
      status = value;
    }
  }
  if (pending) found.push({ action: pending, status });
  const worst = found.find((r) => r.action === 'failed') ?? found.find((r) => r.action === 'delayed') ?? found[0];
  const original = parsed.attachments.find((part) => ORIGINAL_PARTS.has(part.contentType.toLowerCase()));
  return {
    action: worst?.action ?? null,
    status: worst?.status ?? null,
    originalMessageId: original ? messageIdOf(original.content) : null,
  };
}

function addresses(value: AddressObject | AddressObject[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((group) => group.value.map((entry) => entry.address?.toLowerCase() ?? '')).filter(Boolean);
}

const NAMED_ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ENTITY = /&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,6});/gi;
const SKIPPED_ELEMENTS = new Set(['script', 'style', 'head']);
const LINE_ENDING_ELEMENTS = new Set(['p', 'div', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);
const TAG_NAME = /^\/?([a-z][a-z0-9]{0,15})/;

/** Decodes the common character references in one pass, so "&amp;lt;" stays "&lt;" instead of becoming "<". */
function decodeEntities(text: string): string {
  return text.replace(ENTITY, (match, name: string) => {
    if (name[0] !== '#') return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    const hex = name[1] === 'x' || name[1] === 'X';
    const code = hex ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
    return valid ? String.fromCodePoint(code) : '\uFFFD';
  });
}

/** Extracts a safe `https://` or `mailto:` href from an opening `<a ...>` tag slice in linear time. */
function extractAnchorHref(tagSlice: string): string | null {
  const lower = tagSlice.toLowerCase();
  let pos = 1;
  while (pos < lower.length) {
    const idx = lower.indexOf('href', pos);
    if (idx === -1) return null;
    const before = lower[idx - 1];
    if (before && !/[\s/]/.test(before)) {
      pos = idx + 4;
      continue;
    }
    let cur = idx + 4;
    while (cur < tagSlice.length && /\s/.test(tagSlice[cur]!)) cur++;
    if (tagSlice[cur] !== '=') {
      pos = cur;
      continue;
    }
    cur++;
    while (cur < tagSlice.length && /\s/.test(tagSlice[cur]!)) cur++;
    const quote = tagSlice[cur];
    let rawUrl: string;
    if (quote === '"' || quote === "'") {
      const end = tagSlice.indexOf(quote, cur + 1);
      if (end === -1) return null;
      rawUrl = tagSlice.slice(cur + 1, end);
    } else {
      let end = cur;
      while (end < tagSlice.length && !/[\s>]/.test(tagSlice[end]!)) end++;
      rawUrl = tagSlice.slice(cur, end);
    }
    const decoded = decodeEntities(rawUrl).trim();
    if (decoded.length > 500 || /\s/.test(decoded)) return null;
    for (let k = 0; k < decoded.length; k++) {
      if (decoded.charCodeAt(k) < 0x20) return null;
    }
    const lowered = decoded.toLowerCase();
    if (lowered.startsWith('https://') || lowered.startsWith('mailto:')) return decoded;
    return null;
  }
  return null;
}

/**
 * Converts HTML mail bodies to readable text without executing or fetching anything. One forward scan with
 * indexOf, so the work stays linear in the size of the mail whatever markup a sender crafts. Preserves `https://`
 * and `mailto:` link destinations when the visible link text does not already show them (so confirmation buttons
 * and privacy contact links remain actionable).
 */
export function htmlToText(html: string): string {
  const lower = html.toLowerCase();
  // Where the closing tag of a skipped element was last found; -1 once there is none left in the document.
  const closing = new Map<string, number>();
  let out = '';
  let i = 0;
  let pendingHref: string | null = null;
  let anchorText = '';
  const append = (chunk: string) => {
    out += chunk;
    if (pendingHref && anchorText.length < 600) anchorText += chunk;
  };
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open === -1) {
      append(decodeEntities(html.slice(i)));
      break;
    }
    append(decodeEntities(html.slice(i, open)));
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    const close = html.indexOf('>', open + 1);
    if (close === -1) {
      append(decodeEntities(html.slice(open)));
      break;
    }
    i = close + 1;
    const tag = lower.slice(open + 1, Math.min(close, open + 18));
    const name = TAG_NAME.exec(tag)?.[1];
    if (!name) continue;
    if (tag[0] === '/') {
      if (name === 'a' && pendingHref) {
        const visible = anchorText.trim();
        const isMailto = pendingHref.toLowerCase().startsWith('mailto:');
        const target = isMailto ? pendingHref.slice(7).split('?')[0]! : pendingHref;
        if (target && !visible.toLowerCase().includes(target.toLowerCase())) {
          out += visible ? ` (${target})` : target;
        }
        pendingHref = null;
        anchorText = '';
      } else if (LINE_ENDING_ELEMENTS.has(name)) {
        append('\n');
      } else if (name === 'td' || name === 'th') {
        append(' ');
      }
      continue;
    }
    if (name === 'a') {
      pendingHref = extractAnchorHref(html.slice(open + 1, close));
      anchorText = '';
      continue;
    }
    if (name === 'br') {
      append('\n');
      continue;
    }
    if (SKIPPED_ELEMENTS.has(name)) {
      let end = closing.get(name);
      if (end === undefined || (end !== -1 && end < i)) {
        end = lower.indexOf(`</${name}`, i);
        closing.set(name, end);
      }
      if (end === -1) continue;
      const after = html.indexOf('>', end);
      i = after === -1 ? html.length : after + 1;
    }
  }
  return out
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function authenticationResults(header: string | undefined) {
  const pick = (method: string) => header?.match(new RegExp(`\\b${method}=(\\w+)`, 'i'))?.[1]?.toLowerCase() ?? null;
  return { dkim: pick('dkim'), dmarc: pick('dmarc'), spf: pick('spf') };
}

const MAX_PDF_ATTACHMENTS = 3;
const OWN_AUTHORIZATION_PDF = /^authori[sz]ation\.pdf$/i;

function pdfAttachmentTexts(attachments: ParsedMail['attachments']): string[] {
  const sections: string[] = [];
  let checked = 0;
  for (const attachment of attachments) {
    if (checked >= MAX_PDF_ATTACHMENTS) break;
    const type = attachment.contentType.toLowerCase();
    const filename = attachment.filename?.trim() ?? '';
    const isPdf = type === 'application/pdf' || filename.toLowerCase().endsWith('.pdf');
    if (!isPdf || OWN_AUTHORIZATION_PDF.test(filename)) continue;
    checked++;
    const extracted = extractPdfText(attachment.content);
    if (!extracted) continue;
    const safeName = (filename || 'attachment.pdf').replace(/[\r\n[\]]/g, '').slice(0, 120);
    sections.push(`[Attachment: ${safeName}]\n${extracted}`);
  }
  return sections;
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
  const baseText = parsed.text?.trim() || (typeof parsed.html === 'string' ? htmlToText(parsed.html) : '');
  const pdfSections = pdfAttachmentTexts(parsed.attachments);
  const text = pdfSections.length ? [baseText, ...pdfSections].filter(Boolean).join('\n\n') : baseText;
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
    delivery: deliveryReport(parsed),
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
  const extract = (value: string) => {
    const open = value.indexOf('<');
    const close = open === -1 ? -1 : value.indexOf('>', open + 1);
    return close > open + 1 ? value.slice(open + 1, close) : value;
  };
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
 * header `x-tarnblau-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`.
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
