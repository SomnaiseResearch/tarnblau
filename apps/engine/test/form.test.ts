import type { Broker, FormRecipe } from '@tarnblau/catalog';
import { uuidv7 } from '@tarnblau/core';
import { caseEvents, cases, claim, complete, messages, requests } from '@tarnblau/db';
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
import { encryptJson, randomMailToken } from '@tarnblau/security';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineContext } from '../src/context.ts';
import { submitForm } from '../src/form.ts';
import { engineHandlers } from '../src/handlers.ts';
import { type RobotResult, type RobotSubmission, RobotTransientError } from '../src/robot-client.ts';

const recipe: FormRecipe = {
  url: 'https://formbroker.example/datenschutz',
  hosts: ['formbroker.example'],
  replies: 'us',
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
    { action: 'fill', selector: '#name', value: 'name.full' },
    { action: 'fill', selector: '#adresse', value: 'address.full' },
    { action: 'fill', selector: '#mail', value: 'agent.email' },
    { action: 'fill', selector: '#text', value: 'request.text' },
    { action: 'declare', selector: '#ds', declaration: 'privacy-notice-read' },
    { action: 'submit', selector: 'button' },
  ],
  success: { response: '/submit', text: [] },
  checkedAt: '2026-12-08',
};

function broker(id: string, withRecipe: FormRecipe): Broker {
  return {
    id,
    name: `${id} GmbH`,
    legalName: null,
    website: `https://${id}.example`,
    categories: ['address-trading'],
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
  steps: [
    { action: 'fill', selector: '#email', value: 'workEmail' },
    { action: 'submit', selector: 'button' },
  ],
  success: { text: ['You are removed'] },
  checkedAt: '2026-12-09',
};
const workBroker = broker('workbroker', workRecipe);
workBroker.removal.identifiers = ['workEmail'];
const catalog = [broker('formbroker', recipe), { ...broker('phonebroker', phoneRecipe) }, workBroker];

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

/** A person with a verified address, and their case with the broker, waiting for them. */
async function personWithCase(tag: string, brokerId: string, workEmail?: string) {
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
  if (workEmail) await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'workEmail', value: workEmail }, true);
  await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: 'Rita Robo', locale: 'de' });
  const ctx = engine();
  await engineHandlers(ctx)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
  await drain(ctx);
  const [row] = await t.db
    .select()
    .from(cases)
    .where(and(eq(cases.userId, user.id), eq(cases.brokerId, brokerId)));
  const [request] = await t.db.select().from(requests).where(eq(requests.caseId, row!.id));
  return { user, row: row!, request: request! };
}

/** What POST /api/dashboard/cases/:id/robot stores: the approval, encrypted with the person's key. */
async function approve(userId: string, caseId: string, requestId: string) {
  const id = uuidv7(clock.getTime());
  const content = {
    from: { name: 'Tarnblau', address: 'antraege@letters.tarnblau.example' },
    to: [],
    replyTo: null,
    subject: '',
    text: '',
    inReplyTo: null,
    references: [],
    attachAuthorization: null,
    approval: { declarations: ['privacy-notice-read'], answers: { salutation: 'Frau' } },
  };
  await t.db.insert(messages).values({
    id,
    userId,
    caseId,
    requestId,
    direction: 'outbound',
    kind: 'form-submission',
    status: 'queued',
    replyToken: randomMailToken(),
    contentEnc: encryptJson(await t.vault.get(userId), `messages.content:${id}`, content),
  });
  return id;
}

beforeAll(async () => {
  t = await createTestPlatform();
});
afterAll(async () => {
  await t.close();
});

describe('filing through a broker form with the robot', () => {
  it('sends only what the form needs, keeps the evidence and starts the deadline', async () => {
    const { user, row, request } = await personWithCase('robot-ok', 'formbroker');
    expect(row.status).toBe('action-needed');
    const messageId = await approve(user.id, row.id, request.id);
    answer = {
      status: 'submitted',
      confirmation: 'Vielen Dank, Ihre Anfrage ist eingegangen.',
      responseStatus: 200,
      filled: ['name.full', 'address.full', 'agent.email', 'request.text', 'declaration:privacy-notice-read'],
      blockedHosts: 3,
    };
    expect(await submitForm(engine(), messageId)).toBe('submitted');

    const sent = submissions.at(-1)!;
    expect(Object.keys(sent.values).sort()).toEqual(['address.full', 'agent.email', 'name.full', 'request.text']);
    expect(sent.values['address.full']).toBe('Robotergasse 1, 72762 Reutlingen, DE');
    expect(sent.values['agent.email']).toMatch(/^r-[a-z2-7]{20}@/);
    expect(sent.values['request.text']).toContain('Art. 17 DSGVO');
    expect(sent.values['request.text']).toContain('sendet Ihnen meine unterschriebene Vollmacht auf Anfrage');
    expect(sent).toMatchObject({ declarations: ['privacy-notice-read'], answers: { salutation: 'Frau' } });

    const [filed] = await t.db.select().from(requests).where(eq(requests.id, request.id));
    expect(filed).toMatchObject({ status: 'sent', submittedBy: 'robot', repliesTo: null });
    expect((await t.db.select().from(cases).where(eq(cases.id, row.id)))[0]?.status).toBe('awaiting-reply');
    const [evidence] = await t.db.select().from(messages).where(eq(messages.id, messageId));
    expect(evidence?.status).toBe('sent');
    const content = await messageContent<OutboundContent>(t.vault, evidence!);
    expect(content?.text).toContain('Robotergasse 1');
    expect(content?.text).toContain('Vielen Dank, Ihre Anfrage ist eingegangen.');
    expect(content?.subject).toMatch(/^Antrag über das Formular · TB-/);

    // A second job for the same message changes nothing.
    expect(await submitForm(engine(), messageId)).toBe('skipped');
  });

  it('types only the work address a B2B form asks for, and lets the broker answer the person', async () => {
    const { user, row, request } = await personWithCase('robot-work', 'workbroker', 'rita.robo@firma.example');
    const messageId = await approve(user.id, row.id, request.id);
    answer = {
      status: 'submitted',
      confirmation: 'You are removed.',
      responseStatus: 200,
      filled: ['workEmail'],
      blockedHosts: 0,
    };
    expect(await submitForm(engine(), messageId)).toBe('submitted');
    expect(submissions.at(-1)!.values).toEqual({ workEmail: 'rita.robo@firma.example' });
    const [filed] = await t.db.select().from(requests).where(eq(requests.id, request.id));
    expect(filed).toMatchObject({ status: 'sent', submittedBy: 'robot', repliesTo: 'person' });
  });

  it('leaves the case with the person when the robot stops, and says why', async () => {
    const { user, row, request } = await personWithCase('robot-captcha', 'formbroker');
    const messageId = await approve(user.id, row.id, request.id);
    answer = { status: 'needs-person', reason: 'captcha' };
    expect(await submitForm(engine(), messageId)).toBe('needs-person');
    expect((await t.db.select().from(messages).where(eq(messages.id, messageId)))[0]).toMatchObject({
      status: 'failed',
      lastError: 'captcha',
    });
    expect((await t.db.select().from(cases).where(eq(cases.id, row.id)))[0]?.status).toBe('action-needed');
    const events = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, row.id));
    expect(events.find((event) => event.type === 'request.robot-needs-you')?.data).toEqual({ reason: 'captcha' });
  });

  it('never calls the robot for details the person has not shared, and retries a busy robot later', async () => {
    const before = submissions.length;
    const { user, row, request } = await personWithCase('robot-phone', 'phonebroker');
    const messageId = await approve(user.id, row.id, request.id);
    expect(await submitForm(engine(), messageId)).toBe('needs-person');
    expect(submissions.length).toBe(before);
    expect((await t.db.select().from(messages).where(eq(messages.id, messageId)))[0]?.lastError).toBe(
      'detail-not-shared',
    );

    const busy = await personWithCase('robot-busy', 'formbroker');
    const again = await approve(busy.user.id, busy.row.id, busy.request.id);
    answer = new RobotTransientError('http-429');
    await expect(submitForm(engine(), again)).rejects.toThrow('http-429');
    expect((await t.db.select().from(messages).where(eq(messages.id, again)))[0]?.status).toBe('queued');
  });
});
