import { createHash } from 'node:crypto';
import { uuidv7 } from '@forget-me/core';
import { type Db, enqueue, messages } from '@forget-me/db';
import { decryptJson, encryptJson } from '@forget-me/security';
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

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Stores an outbound message and queues it for the dispatcher. */
export async function queueOutbound(
  db: Db,
  vault: Vault,
  input: {
    /** Owner of the message, or null for system mail (for example the confirmation after an account deletion). */
    userId: string | null;
    caseId?: string | null;
    requestId?: string | null;
    kind: 'request' | 'followup' | 'identity-reply' | 'notification';
    content: OutboundContent;
    replyToken?: string | null;
    messageIdDomain: string;
    runAt?: Date;
  },
): Promise<MessageRow> {
  const id = uuidv7();
  const key = input.userId ? await vault.get(input.userId) : await vault.ensure('system');
  const serialized = JSON.stringify(input.content);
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
      contentSha256: sha256(serialized),
    })
    .returning();
  await enqueue(db, QUEUES.sendMessage, { messageId: id }, { runAt: input.runAt, uniqueKey: `send:${id}` });
  return row!;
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
  key: Awaited<ReturnType<Vault['get']>>,
  id: string,
  content: OutboundContent | InboundContent,
): { contentEnc: Buffer; contentSha256: string } {
  return {
    contentEnc: encryptJson(key, `messages.content:${id}`, content),
    contentSha256: sha256(JSON.stringify(content)),
  };
}
