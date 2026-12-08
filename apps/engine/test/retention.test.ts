import { auditEvents, cases, dataKeys, identifiers, jobs, messages, profiles, requests, users } from '@tarnblau/db';
import {
  addIdentifier,
  createUser,
  encryptContent,
  memoryLogger,
  QUEUES,
  queueNotification,
  saveProfile,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineContext } from '../src/context.ts';
import { sweepRetention, sweepStalled } from '../src/maintenance.ts';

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
      messageIdDomain: 'tarnblau.example',
      content: {
        from: { name: 'Tarnblau', address: 'hello@tarnblau.example' },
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
      messageIdDomain: 'tarnblau.example',
      content: {
        from: { name: 'Tarnblau', address: 'hello@tarnblau.example' },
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

  it('recovers stalled deadlines, due repeat rounds and uncomposed queued requests idempotently', async () => {
    const activeId = await user('stalled-active@example.org', true, daysAgo(10));
    await saveProfile(t.db, t.vault, activeId, {
      country: 'DE',
      california: false,
      name: { given: 'Sam', family: 'Steady', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await t.db.update(profiles).set({ status: 'active' }).where(eq(profiles.userId, activeId));

    const pausedId = await user('stalled-paused@example.org', true, daysAgo(10));
    await saveProfile(t.db, t.vault, pausedId, {
      country: 'DE',
      california: false,
      name: { given: 'Pat', family: 'Paused', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await t.db.update(profiles).set({ status: 'paused' }).where(eq(profiles.userId, pausedId));

    // 1. Overdue awaiting-reply request.
    const overdueCaseId = crypto.randomUUID();
    const overdueReqId = crypto.randomUUID();
    await t.db.insert(cases).values({
      id: overdueCaseId,
      userId: activeId,
      brokerId: 'overdue-broker',
      status: 'awaiting-reply',
      round: 1,
    });
    await t.db.insert(requests).values({
      id: overdueReqId,
      caseId: overdueCaseId,
      round: 1,
      channel: 'email',
      status: 'sent',
      language: 'de',
      jurisdiction: 'gdpr',
      identifierIds: [],
      dueAt: new Date(now.getTime() - 3600_000),
    });

    // 2. Completed case whose next round is overdue.
    const roundCaseId = crypto.randomUUID();
    await t.db.insert(cases).values({
      id: roundCaseId,
      userId: activeId,
      brokerId: 'round-broker',
      status: 'completed',
      outcome: 'deleted',
      round: 1,
      nextActionAt: new Date(now.getTime() - 3600_000),
    });

    // 3. Queued email request with no outbound message after >1h.
    const queuedCaseId = crypto.randomUUID();
    const queuedReqId = crypto.randomUUID();
    await t.db.insert(cases).values({
      id: queuedCaseId,
      userId: activeId,
      brokerId: 'queued-broker',
      status: 'queued',
      round: 1,
    });
    await t.db.insert(requests).values({
      id: queuedReqId,
      caseId: queuedCaseId,
      round: 1,
      channel: 'email',
      status: 'queued',
      language: 'de',
      jurisdiction: 'gdpr',
      identifierIds: [],
      createdAt: new Date(now.getTime() - 2 * 3600_000),
    });

    // 4. Paused user's overdue case must NOT be nudged.
    const pausedCaseId = crypto.randomUUID();
    await t.db.insert(cases).values({
      id: pausedCaseId,
      userId: pausedId,
      brokerId: 'paused-broker',
      status: 'completed',
      outcome: 'deleted',
      round: 1,
      nextActionAt: new Date(now.getTime() - 3600_000),
    });

    const first = await sweepStalled(ctx);
    expect(first).toEqual({ deadlines: 1, rounds: 1, compositions: 1 });
    // Second run on the same day is completely idempotent.
    expect(await sweepStalled(ctx)).toEqual({ deadlines: 0, rounds: 0, compositions: 0 });

    const queuedJobs = await t.db.select().from(jobs);
    expect(
      queuedJobs.some(
        (job) =>
          job.queue === QUEUES.requestDeadline && (job.payload as { requestId?: string }).requestId === overdueReqId,
      ),
    ).toBe(true);
    expect(
      queuedJobs.some(
        (job) => job.queue === QUEUES.caseRound && (job.payload as { caseId?: string }).caseId === roundCaseId,
      ),
    ).toBe(true);
    expect(
      queuedJobs.some(
        (job) =>
          job.queue === QUEUES.composeRequest && (job.payload as { requestId?: string }).requestId === queuedReqId,
      ),
    ).toBe(true);
    expect(
      queuedJobs.some(
        (job) => job.queue === QUEUES.caseRound && (job.payload as { caseId?: string }).caseId === pausedCaseId,
      ),
    ).toBe(false);
  });
});
