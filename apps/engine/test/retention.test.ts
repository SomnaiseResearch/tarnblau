import { auditEvents, dataKeys, identifiers, messages, users } from '@forget-me/db';
import {
  addIdentifier,
  createUser,
  encryptContent,
  memoryLogger,
  queueNotification,
  saveProfile,
} from '@forget-me/platform';
import { createTestPlatform } from '@forget-me/platform/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineContext } from '../src/context.ts';
import { sweepRetention } from '../src/maintenance.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let ctx: EngineContext;
const now = new Date('2027-06-01T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

beforeAll(async () => {
  t = await createTestPlatform();
  ctx = {
    db: t.db,
    vault: t.vault,
    config: t.config,
    logger: memoryLogger(),
    catalog: [],
    brokerById: new Map(),
    now: () => now,
  };
});

afterAll(async () => {
  await t.close();
});

async function user(email: string, verified: boolean, createdAt: Date) {
  const created = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
  await t.db
    .update(users)
    .set({ createdAt, emailVerifiedAt: verified ? createdAt : null })
    .where(eq(users.id, created.id));
  return created.id;
}

async function inbound(createdAt: Date) {
  const id = crypto.randomUUID();
  const key = await t.vault.ensure('system');
  await t.db.insert(messages).values({
    id,
    userId: null,
    direction: 'inbound',
    kind: 'unmatched',
    status: 'review',
    createdAt,
    ...encryptContent(t.vault, key, id, {
      from: 'someone@else.example',
      to: [],
      cc: [],
      subject: 'Hello',
      text: 'Unrelated',
      headers: {},
      attachments: [],
    }),
  });
  return id;
}

describe('retention sweep', () => {
  it('deletes what the privacy notice says it deletes, and nothing earlier', async () => {
    const stale = await user('never-confirmed@example.org', false, daysAgo(8));
    const fresh = await user('just-signed-up@example.org', false, daysAgo(6));
    const active = await user('active@example.org', true, daysAgo(400));
    await saveProfile(t.db, t.vault, active, {
      country: 'DE',
      california: false,
      name: { given: 'Ada', family: 'Aktiv', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    const confirmed = await addIdentifier(
      t.db,
      t.vault,
      active,
      'DE',
      { kind: 'email', value: 'ada@example.org' },
      true,
    );
    const oldPending = await addIdentifier(t.db, t.vault, active, 'DE', { kind: 'email', value: 'old@example.org' });
    const newPending = await addIdentifier(t.db, t.vault, active, 'DE', { kind: 'email', value: 'new@example.org' });
    await t.db
      .update(identifiers)
      .set({ createdAt: daysAgo(31) })
      .where(eq(identifiers.id, oldPending.id));
    await t.db
      .update(identifiers)
      .set({ createdAt: daysAgo(29) })
      .where(eq(identifiers.id, newPending.id));
    await t.db
      .update(identifiers)
      .set({ createdAt: daysAgo(90) })
      .where(eq(identifiers.id, confirmed.id));

    const oldUnmatched = await inbound(daysAgo(31));
    const newUnmatched = await inbound(daysAgo(29));

    const failed = await queueNotification(t.db, t.vault, {
      userId: active,
      messageIdDomain: 'vergissmich.example',
      content: {
        from: { name: 'Vergissmich', address: 'hello@vergissmich.example' },
        to: ['active@example.org'],
        replyTo: null,
        subject: 'Your code',
        text: 'Code 12345678',
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
      },
    });
    await t.db.update(messages).set({ status: 'failed' }).where(eq(messages.id, failed.id));
    const orphan = await queueNotification(t.db, t.vault, {
      userId: null,
      messageIdDomain: 'vergissmich.example',
      content: {
        from: { name: 'Vergissmich', address: 'hello@vergissmich.example' },
        to: ['gone@example.org'],
        replyTo: null,
        subject: 'Your account was deleted',
        text: 'Deleted.',
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
      },
    });
    await t.db
      .update(messages)
      .set({ createdAt: daysAgo(2) })
      .where(eq(messages.id, orphan.id));

    await t.db.insert(auditEvents).values([
      { id: crypto.randomUUID(), actor: 'system', action: 'account.login', createdAt: daysAgo(13 * 31) },
      { id: crypto.randomUUID(), actor: 'system', action: 'account.logout', createdAt: daysAgo(11 * 30) },
    ]);

    const result = await sweepRetention(ctx);
    expect(result.deleted).toBeGreaterThanOrEqual(5);

    const ids = (await t.db.select({ id: users.id }).from(users)).map((row) => row.id);
    expect(ids).not.toContain(stale);
    expect(ids).toEqual(expect.arrayContaining([fresh, active]));
    expect(await t.db.select().from(dataKeys).where(eq(dataKeys.subject, stale))).toEqual([]);

    const left = (await t.db.select({ id: identifiers.id }).from(identifiers)).map((row) => row.id);
    expect(left).toEqual(expect.arrayContaining([confirmed.id, newPending.id]));
    expect(left).not.toContain(oldPending.id);

    const messageIds = (await t.db.select({ id: messages.id }).from(messages)).map((row) => row.id);
    expect(messageIds).not.toContain(oldUnmatched);
    expect(messageIds).not.toContain(orphan.id);
    expect(messageIds).toContain(newUnmatched);
    const [failedRow] = await t.db.select().from(messages).where(eq(messages.id, failed.id));
    expect(failedRow).toMatchObject({ contentEnc: null });

    const actions = (await t.db.select({ action: auditEvents.action }).from(auditEvents)).map((row) => row.action);
    expect(actions).toContain('account.logout');
    expect(actions).not.toContain('account.login');
  });
});
