import type { Broker, FormRecipe } from '@tarnblau/catalog';
import { uuidv7 } from '@tarnblau/core';
import { authorizations, caseEvents, cases, claim, complete, messages, requests } from '@tarnblau/db';
import {
  addIdentifier,
  createUser,
  memoryLogger,
  messageContent,
  type OutboundContent,
  QUEUES,
  saveProfile,
  signAuthorization,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EngineContext } from '../src/context.ts';
import { fileByRobot } from '../src/form.ts';
import { engineHandlers } from '../src/handlers.ts';
import { sweepWaitingCases } from '../src/maintenance.ts';
import { type RobotResult, type RobotSubmission, RobotTransientError } from '../src/robot-client.ts';

const recipe: FormRecipe = {
  url: 'https://formbroker.example/datenschutz',
  hosts: ['formbroker.example'],
  replies: 'us',
  steps: [
    { action: 'fill', selector: '#name', value: 'name.full' },
    { action: 'fill', selector: '#adresse', value: 'address.full' },
    { action: 'fill', selector: '#mail', value: 'agent.email' },
    { action: 'fill', selector: '#text', value: 'request.text' },
    { action: 'submit', selector: 'button' },
  ],
  success: { response: '/submit', text: [] },
  checkedAt: '2026-12-08',
};
/** A form that makes the sender tick a statement: the authorisation for unattended forms covers it, the robot ticks it. */
const declaringRecipe: FormRecipe = {
  ...recipe,
  url: 'https://declaringbroker.example/datenschutz',
  hosts: ['declaringbroker.example'],
  steps: [
    ...recipe.steps.slice(0, -1),
    { action: 'declare', selector: '#ds', declaration: 'privacy-notice-read' },
    recipe.steps.at(-1)!,
  ],
};

function broker(id: string, withRecipe: FormRecipe): Broker {
  return {
    id,
    name: `${id} GmbH`,
    legalName: null,
    website: `https://${id}.example`,
    categories: ['address-trading'],
    audience: 'consumers',
    jurisdictions: ['EU'],
    headquarters: 'DE',
    summary: { en: 'Test broker.', de: 'Testanbieter.' },
    dataCategories: [],
    removal: {
      email: null,
      emailLanguages: ['de'],
      replyDomains: [],
      formUrl: withRecipe.url,
      postal: null,
      identifiers: ['name', 'address'],
      optionalIdentifiers: [],
      agents: 'unclear',
      identityCheck: 'none',
      suppressionList: null,
      notes: null,
      formRecipe: withRecipe,
    },
    automation: 'assisted',
    status: 'active',
    sources: [{ url: `https://${id}.example/datenschutz`, supports: ['formUrl'], checkedAt: '2026-12-06' }],
    verifiedAt: '2026-12-06',
    verification: 'verified',
  };
}

const phoneRecipe: FormRecipe = {
  ...recipe,
  url: 'https://phonebroker.example/datenschutz',
  hosts: ['phonebroker.example'],
  steps: [{ action: 'fill', selector: '#tel', value: 'phone' }, ...recipe.steps],
};
const workRecipe: FormRecipe = {
  url: 'https://workbroker.example/opt-out',
  hosts: ['workbroker.example'],
  replies: 'person',
  outcome: 'deleted',
  steps: [
    { action: 'fill', selector: '#email', value: 'workEmail' },
    { action: 'submit', selector: 'button' },
  ],
  success: { text: ['You are removed'] },
  checkedAt: '2026-12-09',
};
/** A form with a question only the person can answer: the robot never asks, so it does not run there. */
const askingRecipe: FormRecipe = {
  ...recipe,
  url: 'https://askingbroker.example/datenschutz',
  hosts: ['askingbroker.example'],
  steps: [
    {
      action: 'ask',
      selector: '#anrede',
      question: 'salutation',
      options: [
        { value: 'Frau', label: { de: 'Frau', en: 'Ms' } },
        { value: 'Herr', label: { de: 'Herr', en: 'Mr' } },
      ],
    },
    ...recipe.steps,
  ],
};
const workBroker = broker('workbroker', workRecipe);
workBroker.removal.identifiers = ['workEmail'];
const catalog = [
  broker('formbroker', recipe),
  broker('phonebroker', phoneRecipe),
  broker('declaringbroker', declaringRecipe),
  broker('askingbroker', askingRecipe),
  workBroker,
];

let t: Awaited<ReturnType<typeof createTestPlatform>>;
const clock = new Date('2026-12-08T12:00:00Z');
const submissions: RobotSubmission[] = [];
let answer: RobotResult | Error = {
  status: 'submitted',
  confirmation: '',
  responseStatus: 200,
  filled: [],
  blockedHosts: 0,
};

function engine(): EngineContext {
  return {
    db: t.db,
    vault: t.vault,
    config: { ...t.config, TB_LLM_MODE: 'off' },
    logger: memoryLogger(),
    catalog,
    brokerById: new Map(catalog.map((b) => [b.id, b])),
    now: () => clock,
    robot: {
      async submit(submission) {
        submissions.push(submission);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

/** Runs due jobs; a job that throws (a busy robot) stays claimed, as a worker would leave it for its retry. */
async function drain(ctx: EngineContext) {
  const handlers = engineHandlers(ctx);
  for (let i = 0; i < 30; i++) {
    const batch = await claim(t.db, Object.keys(handlers), 'test-worker', { limit: 20 });
    if (!batch.length) return;
    for (const job of batch) {
      try {
        await handlers[job.queue]!(job);
      } catch (error) {
        if (error instanceof RobotTransientError) continue;
        throw error;
      }
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

/** A person with a verified address and their plan: cases open and the robot runs as the engine would run it. */
async function personWithPlan(tag: string, options: { workEmail?: string; version?: string; plan?: boolean } = {}) {
  const user = await createUser(t.db, t.vault, {
    email: `${tag}@example.org`,
    password: 'lange sichere passphrase',
    locale: 'de',
  });
  await saveProfile(t.db, t.vault, user.id, {
    country: 'DE',
    california: false,
    name: { given: 'Rita', family: 'Robo', alternates: [] },
    birthDate: '1990-02-03',
    intervalMonths: 3,
    includeNewBrokers: true,
  });
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: `${tag}@example.org` }, true);
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'phone', value: '+49 151 11122233' }, true);
  await addIdentifier(
    t.db,
    t.vault,
    user.id,
    'DE',
    { kind: 'address', value: { street: 'Robotergasse 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' } },
    true,
  );
  if (options.workEmail) {
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'workEmail', value: options.workEmail }, true);
  }
  await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: 'Rita Robo', locale: 'de' });
  if (options.version) {
    await t.db.update(authorizations).set({ version: options.version }).where(eq(authorizations.userId, user.id));
  }
  const ctx = engine();
  if (options.plan !== false) {
    await engineHandlers(ctx)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
    await drain(ctx);
  }
  const found = async (brokerId: string) => {
    const [row] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.brokerId, brokerId)));
    if (!row) return null;
    const [request] = await t.db.select().from(requests).where(eq(requests.caseId, row.id));
    return { row, request: request! };
  };
  return { user, found };
}

beforeAll(async () => {
  // The job queue reads the system time. It stays on the day of the engine, so the suite does the same on
  // whatever day it runs.
  vi.useFakeTimers({ now: clock, toFake: ['Date'] });
  t = await createTestPlatform();
});
afterAll(async () => {
  await t.close();
  vi.useRealTimers();
});

describe('filing through a broker form with the robot', () => {
  it('files with a form-only broker on its own, sends only what the form needs and starts the deadline', async () => {
    answer = {
      status: 'submitted',
      confirmation: 'Vielen Dank, Ihre Anfrage ist eingegangen.',
      responseStatus: 200,
      filled: ['name.full', 'address.full', 'agent.email', 'request.text'],
      blockedHosts: 3,
    };
    const before = submissions.length;
    const { found } = await personWithPlan('robot-ok');
    const filed = (await found('formbroker'))!;
    expect(submissions.length).toBe(before + 2);
    const sent = submissions.slice(before).find((item) => item.recipe.url === recipe.url)!;
    // The statement the other form asks for is ticked under the authorisation, and only that one.
    const declared = submissions.slice(before).find((item) => item.recipe.url === declaringRecipe.url)!;
    expect(declared.declarations).toEqual(['privacy-notice-read']);
    expect(Object.keys(sent.values).sort()).toEqual(['address.full', 'agent.email', 'name.full', 'request.text']);
    expect(sent.values['address.full']).toBe('Robotergasse 1, 72762 Reutlingen, DE');
    expect(sent.values['agent.email']).toMatch(/^r-[a-z2-7]{20}@/);
    expect(sent.values['request.text']).toContain('Art. 17 DSGVO');
    expect(sent).toMatchObject({ declarations: [], answers: {} });

    expect(filed.request).toMatchObject({ status: 'sent', submittedBy: 'robot', repliesTo: null });
    expect(filed.row.status).toBe('awaiting-reply');
    const [evidence] = await t.db
      .select()
      .from(messages)
      .where(and(eq(messages.requestId, filed.request.id), eq(messages.kind, 'form-submission')));
    expect(evidence?.status).toBe('sent');
    const content = await messageContent<OutboundContent>(t.vault, evidence!);
    expect(content?.text).toContain('Robotergasse 1');
    expect(content?.text).toContain('Vielen Dank, Ihre Anfrage ist eingegangen.');
    expect(content?.subject).toMatch(/^Antrag über das Formular · TB-/);

    // A second job for the same request changes nothing.
    expect(await fileByRobot(engine(), filed.request.id)).toBe('skipped');
    expect((await found('declaringbroker'))?.request).toMatchObject({ status: 'sent', submittedBy: 'robot' });
    // No case for brokers the robot cannot serve unattended: a question for the person, or a detail the person keeps.
    expect(await found('askingbroker')).toBeNull();
    expect(await found('phonebroker')).toBeNull();
  });

  it('types only the work address a B2B form asks for and completes the round when the page confirms the removal', async () => {
    answer = {
      status: 'submitted',
      confirmation: 'You are removed.',
      responseStatus: 200,
      filled: ['workEmail'],
      blockedHosts: 0,
    };
    const { found } = await personWithPlan('robot-work', { workEmail: 'rita.robo@firma.example' });
    const filed = (await found('workbroker'))!;
    expect(submissions.at(-1)!.values).toEqual({ workEmail: 'rita.robo@firma.example' });
    expect(filed.request).toMatchObject({
      status: 'closed',
      submittedBy: 'robot',
      repliesTo: 'person',
      outcome: 'deleted',
    });
    expect(filed.row).toMatchObject({ status: 'completed', outcome: 'deleted' });
  });

  it('tries again with the next round when the robot stops, without anybody stepping in', async () => {
    answer = { status: 'needs-person', reason: 'captcha' };
    const { found } = await personWithPlan('robot-captcha');
    const filed = (await found('formbroker'))!;
    const [attempt] = await t.db
      .select()
      .from(messages)
      .where(and(eq(messages.requestId, filed.request.id), eq(messages.kind, 'form-submission')));
    expect(attempt).toMatchObject({ status: 'failed', lastError: 'captcha' });
    expect(filed.request.status).toBe('failed');
    expect(filed.row).toMatchObject({ status: 'awaiting-reply', nextActionAt: new Date('2027-03-08T12:00:00Z') });
    const events = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, filed.row.id));
    expect(events.find((event) => event.type === 'request.robot-failed')?.data).toEqual({ reason: 'captcha' });
  });

  it('retries a busy robot later and leaves no attempt behind', async () => {
    answer = new RobotTransientError('http-429');
    const { found } = await personWithPlan('robot-busy');
    const waiting = (await found('formbroker'))!;
    expect(waiting.request.status).toBe('queued');
    expect(
      await t.db
        .select()
        .from(messages)
        .where(and(eq(messages.requestId, waiting.request.id), eq(messages.kind, 'form-submission'))),
    ).toEqual([]);
    answer = { status: 'submitted', confirmation: 'Danke.', responseStatus: 200, filled: [], blockedHosts: 0 };
    expect(await fileByRobot(engine(), waiting.request.id)).toBe('submitted');
  });

  it('moves form-only cases left waiting for the person onto the robot, or ends them quietly', async () => {
    answer = { status: 'submitted', confirmation: 'Danke.', responseStatus: 200, filled: [], blockedHosts: 0 };
    const { user, found } = await personWithPlan('robot-legacy', { plan: false });
    // Cases as they were opened before every step ran automatically: waiting for the person, request in draft.
    for (const brokerId of ['formbroker', 'declaringbroker', 'askingbroker']) {
      const caseId = uuidv7(clock.getTime());
      await t.db.insert(cases).values({ id: caseId, userId: user.id, brokerId, status: 'action-needed' });
      await t.db.insert(requests).values({
        id: uuidv7(clock.getTime()),
        caseId,
        round: 1,
        channel: 'assisted',
        status: 'draft',
        language: 'de',
        jurisdiction: 'gdpr',
        identifierIds: [],
      });
    }
    expect(await sweepWaitingCases(engine())).toBe(3);
    await drain(engine());
    for (const brokerId of ['formbroker', 'declaringbroker']) {
      const filed = (await found(brokerId))!;
      expect(filed.row.status).toBe('awaiting-reply');
      expect(filed.request).toMatchObject({ status: 'sent', submittedBy: 'robot' });
    }
    const ended = (await found('askingbroker'))!;
    expect(ended.row.status).toBe('cancelled');
    expect(ended.request.status).toBe('closed');
    const events = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, ended.row.id));
    expect(events.find((event) => event.type === 'case.cancelled')?.data).toEqual({ reason: 'manual-only' });
    expect(await sweepWaitingCases(engine())).toBe(0);
  });

  it('does not file through forms under an authorisation that limits forms to approved filings', async () => {
    const before = submissions.length;
    const { found } = await personWithPlan('robot-old', { version: '2026-12-5' });
    expect(await found('formbroker')).toBeNull();
    expect(submissions.length).toBe(before);
  });
});
