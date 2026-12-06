import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backoff, claim, complete, enqueue, fail, jobs, postpone } from '../src/index.ts';
import { createTestDb } from '../src/testing.ts';

let t: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe('job queue', () => {
  it('claims due jobs once and completes them', async () => {
    await enqueue(t.db, 'send', { messageId: 'm1' });
    await enqueue(t.db, 'send', { messageId: 'm2' }, { runAt: new Date(Date.now() + 60_000) });
    await enqueue(t.db, 'other', { x: 1 });
    const first = await claim(t.db, ['send'], 'w1');
    expect(first.map((j) => j.payload)).toEqual([{ messageId: 'm1' }]);
    expect(first[0]!.attempts).toBe(1);
    expect(await claim(t.db, ['send'], 'w2')).toEqual([]);
    await complete(t.db, { id: first[0]!.id, lockedBy: 'w2' });
    expect((await t.db.select().from(jobs)).length).toBe(3);
    await complete(t.db, first[0]!);
    expect((await t.db.select().from(jobs)).length).toBe(2);
  });

  it('deduplicates by unique key while a job waits', async () => {
    expect(await enqueue(t.db, 'plan', { userId: 'u' }, { uniqueKey: 'plan:u' })).toBe(true);
    expect(await enqueue(t.db, 'plan', { userId: 'u' }, { uniqueKey: 'plan:u' })).toBe(false);
    const [job] = await claim(t.db, ['plan'], 'w');
    await complete(t.db, job!);
    expect(await enqueue(t.db, 'plan', { userId: 'u' }, { uniqueKey: 'plan:u' })).toBe(true);
  });

  it('retries with backoff, marks dead after the last attempt and postpones without spending attempts', async () => {
    await enqueue(t.db, 'flaky', {}, { maxAttempts: 2 });
    const [a] = await claim(t.db, ['flaky'], 'w');
    expect(await fail(t.db, a!, 'boom', 0)).toBe('retry');
    const [b] = await claim(t.db, ['flaky'], 'w');
    expect(b!.attempts).toBe(2);
    expect(await fail(t.db, b!, 'boom again', 0)).toBe('dead');
    expect(await claim(t.db, ['flaky'], 'w')).toEqual([]);

    await enqueue(t.db, 'paced', {});
    const [c] = await claim(t.db, ['paced'], 'w');
    await postpone(t.db, c!, new Date(Date.now() - 1));
    const [d] = await claim(t.db, ['paced'], 'w');
    expect(d!.attempts).toBe(1);
  });

  it('lets another worker take over an expired lease', async () => {
    await enqueue(t.db, 'lease', {});
    const [a] = await claim(t.db, ['lease'], 'crashed', { leaseSeconds: -1 });
    const [b] = await claim(t.db, ['lease'], 'rescuer');
    expect(b!.id).toBe(a!.id);
    expect(b!.lockedBy).toBe('rescuer');
  });

  it('grows the backoff exponentially with a cap', () => {
    expect(backoff(1, 0.5)).toBe(30_000);
    expect(backoff(3, 0.5)).toBe(120_000);
    expect(backoff(30, 0.5)).toBe(6 * 3600_000);
  });
});
