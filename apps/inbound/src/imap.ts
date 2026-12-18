import { parseRawMail } from '@tarnblau/mail';
import { ImapFlow } from 'imapflow';
import { type InboundContext, ingestMail } from './ingest.ts';

/** What happens to a message in the mailbox once it is stored: deleted (default) or moved to "Processed". */
export type AfterIngest = 'delete' | 'move';

/** Reads `TB_IMAP_AFTER_INGEST`. */
export function afterIngestFrom(value: string | undefined): AfterIngest {
  if (value === undefined || value === '' || value === 'delete') return 'delete';
  if (value === 'move') return 'move';
  throw new Error(`TB_IMAP_AFTER_INGEST must be "delete" or "move", not "${value}"`);
}

/** The part of ImapFlow that {@link drainInbox} needs. */
export interface InboxClient {
  fetch(range: { seen: false }, query: { uid: true; source: true }): AsyncIterable<{ uid: number; source?: Buffer }>;
  messageDelete(range: number[], options: { uid: true }): Promise<unknown>;
  messageMove(range: number[], destination: string, options: { uid: true }): Promise<unknown>;
  mailboxCreate(path: string): Promise<unknown>;
}

/**
 * Stores every unseen message of the selected mailbox, then deletes the stored ones (or moves them to "Processed"),
 * so replies with personal data do not pile up on the mail server. Fetching does not mark messages as seen: one that
 * fails to store stays in the inbox for the next poll and does not hold up the others. In mailbox mode, mail that
 * belongs to no request is not stored and stays in the mailbox untouched.
 */
export async function drainInbox(
  ctx: InboundContext,
  client: InboxClient,
  afterIngest: AfterIngest,
): Promise<{ stored: number; failed: number }> {
  // Messages to clear from the mailbox: the stored ones and those about a deleted account, which are not stored.
  const done: number[] = [];
  let stored = 0;
  let failed = 0;
  for await (const message of client.fetch({ seen: false }, { uid: true, source: true })) {
    if (!message.source) continue;
    try {
      const result = await ingestMail(ctx, await parseRawMail(message.source));
      if (result.messageId) stored += 1;
      if (result.messageId || result.status === 'ignored') done.push(message.uid);
    } catch (error) {
      failed += 1;
      ctx.logger.error('imap message not stored, retrying with the next poll', { uid: message.uid, error });
    }
  }
  // IMAP commands may only run once the fetch above has finished.
  if (done.length && afterIngest === 'delete') {
    await client.messageDelete(done, { uid: true });
  } else if (done.length) {
    await client.mailboxCreate('Processed').catch(() => undefined);
    await client.messageMove(done, 'Processed', { uid: true });
  }
  return { stored, failed };
}

/**
 * Polls a mailbox over IMAP: the own mail server of the Compose profile "mail", or a provider without an inbound
 * webhook. Run it in one inbound replica only; replicas do not coordinate.
 */
export async function pollImap(
  ctx: InboundContext,
  url: string,
  signal: AbortSignal,
  options: { intervalMs?: number; afterIngest?: AfterIngest } = {},
): Promise<void> {
  const parsed = new URL(url);
  const intervalMs = options.intervalMs ?? 60_000;
  while (!signal.aborted) {
    const client = new ImapFlow({
      host: parsed.hostname,
      port: Number(parsed.port || 993),
      secure: parsed.protocol === 'imaps:',
      auth: { user: decodeURIComponent(parsed.username), pass: decodeURIComponent(parsed.password) },
      logger: false,
    });
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX');
      try {
        const result = await drainInbox(ctx, client, options.afterIngest ?? 'delete');
        if (result.stored || result.failed) ctx.logger.info('imap poll', result);
      } finally {
        lock.release();
      }
      await client.logout();
    } catch (error) {
      ctx.logger.error('imap poll failed', { error });
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs)).catch(() => undefined);
  }
}
