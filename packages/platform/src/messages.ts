import { uuidv7 } from '@tarnblau/core';
import { type Db, enqueue, messages } from '@tarnblau/db';
import { decryptJson, encryptJson } from '@tarnblau/security';
import { eq } from 'drizzle-orm';
import { QUEUES } from './queues.ts';
import type { Vault } from './vault.ts';

export type MessageRow = typeof messages.$inferSelect;

/** Encrypted body of an outbound message. Attachments are referenced, not copied, to keep rows small. */
export interface OutboundContent {
  from: { name: string; address: string };
  to: string[];
  replyTo: string | null;
  subject: string;
  text: string;
  /** HTML alternative of `text`, encrypted with it. Messages stored before HTML mails have none. */
  html?: string | null;
  inReplyTo: string | null;
  references: string[];
  attachAuthorization: string | null;
  /** One-click unsubscribe link (RFC 8058), sent as List-Unsubscribe with the weekly summary. */
  unsubscribeUrl?: string;
}

/** Encrypted body of an inbound message. */
export interface InboundContent {
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  headers: Record<string, string>;
  attachments: Array<{ filename: string | null; contentType: string; size: number }>;
}

const KEEP_HEADERS = [
  'auto-submitted',
  'precedence',
  'x-autoreply',
  'x-autorespond',
  'content-type',
  'list-id',
  'authentication-results',
];

export function inboundHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(KEEP_HEADERS.filter((name) => headers[name]).map((name) => [name, headers[name]!]));
}

/**
 * Keyed digest of a message body (HMAC-SHA256 under a blind-index key), kept as evidence after the text itself is
 * purged. A plain hash would let anyone with a copy of the database confirm guesses about a letter or a reply.
 */
function contentDigest(vault: Pick<Vault, 'index'>, content: OutboundContent | InboundContent): string {
  return vault.index('messages.content', JSON.stringify(content)).toString('hex');
}

interface OutboundInput {
  /** Owner of the message, or null for system mail (for example the confirmation after an account deletion). */
  userId: string | null;
  caseId?: string | null;
  requestId?: string | null;
  content: OutboundContent;
  replyToken?: string | null;
  messageIdDomain: string;
  runAt?: Date;
}

async function insertOutbound(
  db: Db,
  vault: Vault,
  input: OutboundInput & { kind: MessageRow['kind'] },
  digest: string | null,
): Promise<MessageRow> {
  const id = uuidv7();
  const key = input.userId ? await vault.get(input.userId) : await vault.ensure('system');
  const [row] = await db
    .insert(messages)
    .values({
      id,
      userId: input.userId,
      caseId: input.caseId ?? null,
      requestId: input.requestId ?? null,
      direction: 'outbound',
      kind: input.kind,
      status: 'queued',
      replyToken: input.replyToken ?? null,
      messageIdHeader: `<${id}@${input.messageIdDomain}>`,
      inReplyTo: input.content.inReplyTo,
      recipientDomain: input.content.to[0]?.split('@')[1]?.toLowerCase() ?? null,
      contentEnc: encryptJson(key, `messages.content:${id}`, input.content),
      contentSha256: digest,
    })
    .returning();
  await enqueue(db, QUEUES.sendMessage, { messageId: id }, { runAt: input.runAt, uniqueKey: `send:${id}` });
  return row!;
}

export type OutboundLetterKind =
  | 'request'
  | 'followup'
  | 'identity-reply'
  | 'form-pushback'
  | 'info-reply'
  | 'clarification-reply'
  | 'redirect';

/** Stores a letter to a broker and queues it for the dispatcher, with a keyed digest of its content as evidence. */
export async function queueOutbound(
  db: Db,
  vault: Vault,
  input: OutboundInput & { kind: OutboundLetterKind },
): Promise<MessageRow> {
  return insertOutbound(db, vault, input, contentDigest(vault, input.content));
}

/**
 * Stores an account mail or a summary and queues it for the dispatcher. These keep no digest: they can carry
 * one-time codes and prove nothing anybody needs later.
 */
export async function queueNotification(db: Db, vault: Vault, input: OutboundInput): Promise<MessageRow> {
  return insertOutbound(db, vault, { ...input, kind: 'notification' }, null);
}

export async function loadMessage(db: Db, id: string): Promise<MessageRow | null> {
  const [row] = await db.select().from(messages).where(eq(messages.id, id));
  return row ?? null;
}

/** Decrypts a message body. Inbound mail that matched no user is encrypted with the system key. */
export async function messageContent<T extends OutboundContent | InboundContent>(
  vault: Vault,
  row: Pick<MessageRow, 'id' | 'userId' | 'contentEnc'>,
  subject = row.userId ?? 'system',
): Promise<T | null> {
  if (!row.contentEnc) return null;
  return decryptJson<T>(await vault.get(subject), `messages.content:${row.id}`, row.contentEnc);
}

export function encryptContent(
  vault: Pick<Vault, 'index'>,
  key: Awaited<ReturnType<Vault['get']>>,
  id: string,
  content: OutboundContent | InboundContent,
): { contentEnc: Buffer; contentSha256: string } {
  return {
    contentEnc: encryptJson(key, `messages.content:${id}`, content),
    contentSha256: contentDigest(vault, content),
  };
}
