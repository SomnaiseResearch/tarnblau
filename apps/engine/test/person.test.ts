import type { Broker } from '@tarnblau/catalog';
import { caseEvents, cases, claim, complete, enqueue, requests } from '@tarnblau/db';
import { addIdentifier, createUser, memoryLogger, QUEUES, saveProfile, signAuthorization } from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineContext } from '../src/context.ts';
import { engineHandlers } from '../src/handlers.ts';
import { checkDeadline } from '../src/replies.ts';

const formOnly: Broker = {
  id: 'formonly',
  name: 'Form Only GmbH',
  legalName: null,
  website: 'https://formonly.example',
  categories: ['address-trading'],
  jurisdictions: ['EU'],
  headquarters: 'DE',
  summary: { en: 'Test broker.', de: 'Testanbieter.' },
  dataCategories: [],
  removal: {
    email: null,
    emailLanguages: ['de'],
    replyDomains: [],
    formUrl: 'https://formonly.example/privacy',
    postal: null,
    identifiers: ['name', 'email'],
    optionalIdentifiers: [],
    agents: 'not-accepted',
    identityCheck: 'none',
    suppressionList: null,
    notes: null,
  },
  automation: 'assisted',
  status: 'active',
  sources: [{ url: 'https://formonly.example/privacy', supports: ['formUrl'], checkedAt: '2026-12-06' }],
  verifiedAt: '2026-12-06',
  verification: 'verified',
};

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let clock = new Date('2026-12-08T12:00:00Z');

function engine(): EngineContext {
  return {
    db: t.db,
    vault: t.vault,
    config: { ...t.config, TB_LLM_MODE: 'off' },
    logger: memoryLogger(),
    catalog: [formOnly],
    brokerById: new Map([[formOnly.id, formOnly]]),
    now: () => clock,
  };
}

async function drain(ctx: EngineContext) {
  const handlers = engineHandlers(ctx);
  for (let i = 0; i < 30; i++) {
    const batch = await claim(t.db, Object.keys(handlers), 'test-worker', { limit: 20 });
    if (!batch.length) return;
    for (const job of batch) {
      await handlers[job.queue]!(job);
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

beforeAll(async () => {
  t = await createTestPlatform();
});

afterAll(async () => {
  await t.close();
});

describe('a request the person files themselves', () => {
  it('waits for the broker after filing, asks the person at the deadline and records their report', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'selbst@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, user.id, {
      country: 'DE',
      california: false,
      name: { given: 'Sam', family: 'Selbst', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: 'selbst@example.org' }, true);
    await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: 'Sam Selbst', locale: 'de' });
    const ctx = engine();
    await engineHandlers(ctx)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
    await drain(ctx);
    const [row] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'formonly')));
    expect(row?.status).toBe('action-needed');

    // Somebody else's case is out of reach, even if the job names it.
    const stranger = await createUser(t.db, t.vault, {
      email: 'fremd@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await enqueue(t.db, QUEUES.personAction, {
      caseId: row!.id,
      userId: stranger.id,
      action: 'filed',
      filing: 'assisted',
    });
    await drain(ctx);
    expect((await t.db.select().from(cases).where(eq(cases.id, row!.id)))[0]?.status).toBe('action-needed');

    // 1. The person filed the broker's form.
    await enqueue(t.db, QUEUES.personAction, { caseId: row!.id, userId: user.id, action: 'filed', filing: 'assisted' });
    await drain(ctx);
    const [filedCase] = await t.db.select().from(cases).where(eq(cases.id, row!.id));
    const [request] = await t.db.select().from(requests).where(eq(requests.caseId, row!.id));
    expect(filedCase?.status).toBe('awaiting-reply');
    expect(request).toMatchObject({ status: 'sent', submittedBy: 'person', followupsSent: 0 });
    expect(request?.sentAt).toEqual(clock);
    expect(request?.dueAt?.getTime()).toBeGreaterThan(clock.getTime());

    // 2. The deadline passes: we ask the person, the broker gets no reminder from us.
    clock = new Date(request!.dueAt!.getTime() + 3_600_000);
    expect(await checkDeadline(engine(), request!.id)).toBe(true);
    const [asked] = await t.db.select().from(cases).where(eq(cases.id, row!.id));
    expect(asked?.status).toBe('action-needed');
    const [afterDeadline] = await t.db.select().from(requests).where(eq(requests.id, request!.id));
    expect(afterDeadline).toMatchObject({ status: 'overdue', followupsSent: 0 });

    // 3. The person reports that nothing came: the case closes as unanswered and the next round is planned.
    await enqueue(t.db, QUEUES.personAction, {
      caseId: row!.id,
      userId: user.id,
      action: 'outcome',
      outcome: 'unresponsive',
    });
    await drain(engine());
    const [closed] = await t.db.select().from(cases).where(eq(cases.id, row!.id));
    expect(closed).toMatchObject({ status: 'completed', outcome: 'unresponsive' });
    const timeline = await t.db
      .select({ type: caseEvents.type })
      .from(caseEvents)
      .where(eq(caseEvents.caseId, row!.id))
      .orderBy(asc(caseEvents.createdAt));
    expect(timeline.map((event) => event.type)).toEqual(
      expect.arrayContaining(['request.filed-by-person', 'request.outcome-asked', 'case.unresponsive']),
    );
  });
});
