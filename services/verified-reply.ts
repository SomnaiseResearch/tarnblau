import { isBrokerReplyId } from './broker-reply-queue.ts';
import { isObject } from './reply-templates.ts';
import type { ReplyParts } from './reply-templates.ts';

export async function retrieveReply(receipt: string, key: string): Promise<unknown> {
  if (!isBrokerReplyId(receipt)) return null;
  const response = await fetch('https://api.resend.com/emails/receiving/' + receipt + '?html_format=cid', {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Postfach momentan nicht verfügbar.');
  }
  let length = 0;
  const chunks: Uint8Array[] = [];
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > 1048576) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

interface Correlation { receipt: string; address: string; sender: string; original: string }

export function verifiedReplyParts(mail: unknown, context: Correlation): ReplyParts | null {
  if (!isObject(mail) || mail.object !== 'email' || mail.id !== context.receipt ||
      !Array.isArray(mail.to) || mail.to.length !== 1 || typeof mail.to[0] !== 'string' ||
      mail.to[0].trim().toLowerCase() !== context.address ||
      [mail.cc, mail.bcc].some(list => list !== undefined && (!Array.isArray(list) || list.length > 0)) ||
      typeof mail.from !== 'string' || mail.from.toLowerCase() !== context.sender.toLowerCase() ||
      !isObject(mail.authentication) || mail.authentication.dkim !== 'pass' || mail.authentication.dmarc !== 'pass' ||
      !Array.isArray(mail.attachments) || mail.attachments.length || !isObject(mail.headers)) return null;

  const thread = Object.entries(mail.headers).filter(([name]) => name.toLowerCase() === 'in-reply-to');
  if (thread.length !== 1 || thread[0][1] !== context.original) return null;
  const { text, html, subject = null } = mail;
  if ((text !== null && typeof text !== 'string') || (html !== null && typeof html !== 'string') ||
      (subject !== null && typeof subject !== 'string') || (!text?.trim() && !html?.trim())) return null;
  return { text, html, subject };
}
