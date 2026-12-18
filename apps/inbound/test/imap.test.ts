import { messages } from '@tarnblau/db';
import { memoryLogger, type Vault } from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { afterIngestFrom, drainInbox, type InboxClient } from '../src/imap.ts';
import type { InboundContext } from '../src/ingest.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let ctx: InboundContext;

function raw(id: string, to = 'antraege@inbound.localhost.test'): Buffer {
  return Buffer.from(
    [
      'From: Datenschutz <privacy@broker.example>',
      `To: ${to}`,
      'Subject: Re: Request',
      `Message-ID: <${id}@broker.example>`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'We deleted your data.',
    ].join('\r\n'),
  );
}

/** An inbox with the given messages that records what the poller does with them. */
function inbox(list: Array<{ uid: number; source?: Buffer }>) {
  const calls: { deleted: number[][]; moved: Array<[number[], string]>; created: string[] } = {
    deleted: [],
    moved: [],
    created: [],
  };
  const client: InboxClient = {
    async *fetch() {
      yield* list;
    },
    async messageDelete(range) {
      calls.deleted.push(range);
    },
    async messageMove(range, destination) {
      calls.moved.push([range, destination]);
    },
    async mailboxCreate(path) {
      calls.created.push(path);
    },
  };
  return { client, calls };
}

async function storedCount(id: string) {
  const rows = await t.db
    .select()
    .from(messages)
    .where(eq(messages.messageIdHeader, `<${id}@broker.example>`));
  return rows.length;
}

beforeAll(async () => {
  t = await createTestPlatform();
  ctx = {
    db: t.db,
    vault: t.vault,
    logger: memoryLogger(),
    inboundDomain: 'inbound.localhost.test',
    now: () => new Date('2026-12-07T09:00:00Z'),
  };
});

afterAll(async () => {
  await t.close();
});

describe('IMAP polling', () => {
  it('deletes messages from the mailbox once they are stored', async () => {
    const { client, calls } = inbox([
      { uid: 11, source: raw('delete-1') },
      { uid: 12, source: raw('delete-2') },
    ]);
    expect(await drainInbox(ctx, client, 'delete')).toEqual({ stored: 2, failed: 0 });
    expect(calls.deleted).toEqual([[11, 12]]);
    expect(calls.moved).toEqual([]);
    expect(await storedCount('delete-1')).toBe(1);
    expect(await storedCount('delete-2')).toBe(1);
  });

  it('moves stored messages to Processed when asked to', async () => {
    const { client, calls } = inbox([{ uid: 21, source: raw('move-1') }]);
    expect(await drainInbox(ctx, client, 'move')).toEqual({ stored: 1, failed: 0 });
    expect(calls.created).toEqual(['Processed']);
    expect(calls.moved).toEqual([[[21], 'Processed']]);
    expect(calls.deleted).toEqual([]);
  });

  it('leaves a message that fails to store in the inbox and still handles the others', async () => {
    let calls = 0;
    const flaky = Object.create(t.vault) as Vault;
    flaky.ensure = async (...args: Parameters<Vault['ensure']>) => {
      calls += 1;
      if (calls === 1) throw new Error('vault unavailable');
      return t.vault.ensure(...args);
    };
    flaky.index = (...args: Parameters<Vault['index']>) => t.vault.index(...args);
    const { client, calls: inboxCalls } = inbox([
      { uid: 31, source: raw('flaky-1') },
      { uid: 32, source: raw('flaky-2') },
      { uid: 33 },
    ]);
    expect(await drainInbox({ ...ctx, vault: flaky }, client, 'delete')).toEqual({ stored: 1, failed: 1 });
    expect(inboxCalls.deleted).toEqual([[32]]);
    expect(await storedCount('flaky-1')).toBe(0);
    expect(await storedCount('flaky-2')).toBe(1);
  });

  it('stores a mail once when two pollers fetch it at the same time', async () => {
    const first = inbox([{ uid: 41, source: raw('race-1') }]);
    const second = inbox([{ uid: 41, source: raw('race-1') }]);
    const results = await Promise.all([
      drainInbox(ctx, first.client, 'delete'),
      drainInbox(ctx, second.client, 'delete'),
    ]);
    expect(results.map((r) => r.failed)).toEqual([0, 0]);
    expect(await storedCount('race-1')).toBe(1);
    expect([...first.calls.deleted, ...second.calls.deleted]).toEqual([[41], [41]]);
  });

  it('lets the database refuse a second copy of a received mail', async () => {
    const row = (id: string, direction: 'inbound' | 'outbound') => ({
      id,
      userId: null,
      direction,
      kind: direction === 'inbound' ? ('unmatched' as const) : ('notification' as const),
      status: 'received' as const,
      messageIdHeader: '<same@broker.example>',
    });
    await t.db.insert(messages).values(row('01938a00-0000-7000-8000-000000000001', 'inbound'));
    await expect(
      t.db.insert(messages).values(row('01938a00-0000-7000-8000-000000000002', 'inbound')),
    ).rejects.toThrow();
    await t.db.insert(messages).values(row('01938a00-0000-7000-8000-000000000003', 'outbound'));
  });

  it('leaves mail that belongs to no request in the mailbox in mailbox mode', async () => {
    const { client, calls } = inbox([{ uid: 21, source: raw('mailbox-1') }]);
    expect(await drainInbox({ ...ctx, keepUnmatched: false }, client, 'delete')).toEqual({ stored: 0, failed: 0 });
    expect(calls.deleted).toEqual([]);
    expect(calls.moved).toEqual([]);
    expect(await storedCount('mailbox-1')).toBe(0);
  });

  it('clears mail to a reply address no request has any more from the mailbox without storing it', async () => {
    // The reply address of a request whose account was deleted: the mail is nobody's.
    const { client, calls } = inbox([
      { uid: 51, source: raw('orphan-1', 'r-abcdefghijklmnopqrst@inbound.localhost.test') },
    ]);
    expect(await drainInbox(ctx, client, 'delete')).toEqual({ stored: 0, failed: 0 });
    expect(calls.deleted).toEqual([[51]]);
    expect(await storedCount('orphan-1')).toBe(0);
  });

  it('touches nothing when the inbox is empty', async () => {
    const { client, calls } = inbox([]);
    expect(await drainInbox(ctx, client, 'delete')).toEqual({ stored: 0, failed: 0 });
    expect(calls).toEqual({ deleted: [], moved: [], created: [] });
  });

  it('reads TB_IMAP_AFTER_INGEST', () => {
    expect(afterIngestFrom(undefined)).toBe('delete');
    expect(afterIngestFrom('')).toBe('delete');
    expect(afterIngestFrom('delete')).toBe('delete');
    expect(afterIngestFrom('move')).toBe('move');
    expect(() => afterIngestFrom('archive')).toThrow(/TB_IMAP_AFTER_INGEST/);
  });
});
