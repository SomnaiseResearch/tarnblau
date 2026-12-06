import { parseRawMail } from '@forget-me/mail';
import { ImapFlow } from 'imapflow';
import { type InboundContext, ingestMail } from './ingest.ts';

/**
 * Polls a mailbox over IMAP, for self-hosters whose provider has no inbound webhook. Each fetched message is
 * stored and then moved to the "Processed" folder (created if missing), so nothing is processed twice.
 */
export async function pollImap(
  ctx: InboundContext,
  url: string,
  signal: AbortSignal,
  intervalMs = 60_000,
): Promise<void> {
  const parsed = new URL(url);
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
        const uids: number[] = [];
        for await (const message of client.fetch({ seen: false }, { uid: true, source: true })) {
          if (!message.source) continue;
          await ingestMail(ctx, await parseRawMail(message.source));
          uids.push(message.uid);
        }
        if (uids.length) {
          await client.mailboxCreate('Processed').catch(() => undefined);
          await client.messageMove(uids, 'Processed', { uid: true });
        }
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
