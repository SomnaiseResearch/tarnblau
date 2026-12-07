import { messages } from '@tarnblau/db';
import { memoryTransport } from '@tarnblau/mail';
import { createUser, memoryLogger, type OutboundContent, queueNotification } from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { encryptJson } from '@tarnblau/security';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DispatcherContext, nextSendSlot, sendMessage } from '../src/send.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let ctx: DispatcherContext;
const transport = memoryTransport();
let userId: string;

const content = (overrides: Partial<OutboundContent> = {}): OutboundContent => ({
  from: { name: 'Tarnblau', address: 'hello@tarnblau.example' },
  to: ['mika@example.org'],
  replyTo: null,
  subject: 'Your password was changed',
  text: 'Hello, your password was changed.',
  inReplyTo: null,
  references: [],
  attachAuthorization: null,
  ...overrides,
});

beforeAll(async () => {
  t = await createTestPlatform();
  ctx = {
    db: t.db,
    vault: t.vault,
    transport,
    config: t.config,
    logger: memoryLogger(),
    perDomainHourly: 100,
    now: () => new Date('2026-12-07T09:00:00Z'),
  };
  userId = (
    await createUser(t.db, t.vault, { email: 'mika@example.org', password: 'lange sichere passphrase', locale: 'en' })
  ).id;
});

afterAll(async () => {
  await t.close();
});

describe('sendMessage', () => {
  it('sends the HTML part together with the text', async () => {
    const html = '<!DOCTYPE html><html lang="en"><body><p>Hello</p></body></html>';
    const row = await queueNotification(t.db, t.vault, {
      userId,
      content: content({ html }),
      messageIdDomain: 'tarnblau.example',
    });
    expect(await sendMessage(ctx, row.id)).toBe('sent');
    const sent = transport.sent.at(-1)!;
    expect(sent.html).toBe(html);
    expect(sent.text).toBe('Hello, your password was changed.');
    expect(sent.headers).toEqual({ 'Auto-Submitted': 'auto-generated' });
  });

  it('still sends messages that were stored before HTML mails, as text only', async () => {
    const row = await queueNotification(t.db, t.vault, {
      userId,
      content: content(),
      messageIdDomain: 'tarnblau.example',
    });
    // Rewrite the row with content exactly as the previous version stored it: no html key at all.
    const legacy = content();
    expect('html' in legacy).toBe(false);
    const key = await t.vault.get(userId);
    await t.db
      .update(messages)
      .set({ contentEnc: encryptJson(key, `messages.content:${row.id}`, legacy) })
      .where(eq(messages.id, row.id));
    expect(await sendMessage(ctx, row.id)).toBe('sent');
    const sent = transport.sent.at(-1)!;
    expect(sent.html).toBeUndefined();
    expect(sent.text).toBe('Hello, your password was changed.');
  });
});

describe('nextSendSlot', () => {
  it('holds letters for the next UTC day once the daily limit is reached', async () => {
    const now = new Date('2026-12-07T15:30:00Z');
    const limits = { perDomainHourly: 100, daily: 2 };
    expect(await nextSendSlot(t.db, 'a.example', limits, now, () => 0)).toBeNull();
    expect(await nextSendSlot(t.db, 'b.example', limits, now, () => 0)).toBeNull();
    expect(await nextSendSlot(t.db, 'c.example', limits, now, () => 0)).toEqual({
      at: new Date('2026-12-08T00:00:00Z'),
      reason: 'daily sending limit',
    });
    // A new day starts with a new allowance.
    expect(await nextSendSlot(t.db, 'c.example', limits, new Date('2026-12-08T00:10:00Z'), () => 0)).toBeNull();
  });

  it('paces each broker domain per hour, and has no daily limit unless one is set', async () => {
    const now = new Date('2026-12-07T10:20:00Z');
    const limits = { perDomainHourly: 1, daily: 0 };
    expect(await nextSendSlot(t.db, 'slow.example', limits, now, () => 0)).toBeNull();
    expect(await nextSendSlot(t.db, 'slow.example', limits, now, () => 0)).toEqual({
      at: new Date('2026-12-07T11:00:00Z'),
      reason: 'pacing slow.example',
    });
    expect(await nextSendSlot(t.db, 'other.example', limits, now, () => 0)).toBeNull();
  });
});
