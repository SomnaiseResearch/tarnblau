import { messages } from '@forget-me/db';
import { memoryTransport } from '@forget-me/mail';
import { createUser, memoryLogger, type OutboundContent, queueOutbound } from '@forget-me/platform';
import { createTestPlatform } from '@forget-me/platform/testing';
import { encryptJson } from '@forget-me/security';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DispatcherContext, sendMessage } from '../src/send.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let ctx: DispatcherContext;
const transport = memoryTransport();
let userId: string;

const content = (overrides: Partial<OutboundContent> = {}): OutboundContent => ({
  from: { name: 'Forget Me', address: 'hello@forget-me.example' },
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
    const row = await queueOutbound(t.db, t.vault, {
      userId,
      kind: 'notification',
      content: content({ html }),
      messageIdDomain: 'forget-me.example',
    });
    expect(await sendMessage(ctx, row.id)).toBe('sent');
    const sent = transport.sent.at(-1)!;
    expect(sent.html).toBe(html);
    expect(sent.text).toBe('Hello, your password was changed.');
    expect(sent.headers).toEqual({ 'Auto-Submitted': 'auto-generated' });
  });

  it('still sends messages that were stored before HTML mails, as text only', async () => {
    const row = await queueOutbound(t.db, t.vault, {
      userId,
      kind: 'notification',
      content: content(),
      messageIdDomain: 'forget-me.example',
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
