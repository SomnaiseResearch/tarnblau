import type { Broker } from '@tarnblau/catalog';
import { type ModelPrediction, uuidv7, type VerifierDecision } from '@tarnblau/core';
import {
  brokerOverrides,
  brokerTemplateCache,
  caseEvents,
  cases,
  claim,
  complete,
  messages,
  users,
} from '@tarnblau/db';
import { memoryTransport, parseRawMail } from '@tarnblau/mail';
import { addIdentifier, createUser, memoryLogger, QUEUES, saveProfile, signAuthorization } from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DispatcherContext, sendMessage } from '../../dispatcher/src/send.ts';
import { type InboundContext, ingestMail } from '../../inbound/src/ingest.ts';
import type { ClassifyModelRequest } from '../src/classifier-client.ts';
import type { EngineContext } from '../src/context.ts';
import { engineHandlers } from '../src/handlers.ts';
import { sweepWaitingCases } from '../src/maintenance.ts';
import { classifyInbound } from '../src/replies.ts';

function testBroker(id: string): Broker {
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
      email: `privacy@${id}.example`,
      emailLanguages: ['de'],
      replyDomains: [],
      formUrl: null,
      postal: null,
      identifiers: ['name', 'email'],
      optionalIdentifiers: ['address'],
      agents: 'accepted',
      identityCheck: 'none',
      suppressionList: null,
      notes: null,
    },
    automation: 'email',
    status: 'active',
    sources: [{ url: `https://${id}.example/privacy`, supports: ['email'], checkedAt: '2026-12-06' }],
    verifiedAt: '2026-12-06',
    verification: 'verified',
  };
}

const catalog = [testBroker('alpha'), testBroker('beta')];
const transport = memoryTransport();
let t: Awaited<ReturnType<typeof createTestPlatform>>;
let dispatcher: DispatcherContext;
let inbound: InboundContext;
const clock = new Date('2026-12-08T12:00:00Z');

function rawReply(from: string, to: string, subject: string, body: string, inReplyTo?: string): string {
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    `Message-ID: <${Math.random().toString(36).slice(2)}@${from.split('@')[1]}>`,
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`] : []),
    'Authentication-Results: mx.test; dmarc=pass',
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');
}

async function setupUser(email: string, given: string, family: string, aiClassification = true) {
  const user = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
  if (!aiClassification) {
    await t.db.update(users).set({ aiClassification: false }).where(eq(users.id, user.id));
  }
  await saveProfile(t.db, t.vault, user.id, {
    country: 'DE',
    california: false,
    name: { given, family, alternates: [] },
    birthDate: '1989-06-15',
    intervalMonths: 3,
    includeNewBrokers: true,
  });
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: email }, true);
  await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: `${given} ${family}`, locale: 'de' });
  return user;
}

async function drain(engine: EngineContext) {
  const handlers = engineHandlers(engine);
  const queues = [...Object.keys(handlers), QUEUES.sendMessage];
  for (let i = 0; i < 60; i++) {
    const batch = await claim(t.db, queues, 'test-worker', { limit: 20 });
    if (!batch.length) return;
    for (const job of batch) {
      if (job.queue === QUEUES.sendMessage) await sendMessage(dispatcher, job.payload.messageId as string, job);
      else await handlers[job.queue]!(job);
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

beforeAll(async () => {
  // The job queue reads the system time. It stays on the day of the engine, so the suite does the same on
  // whatever day it runs.
  vi.useFakeTimers({ now: clock, toFake: ['Date'] });
  t = await createTestPlatform();
  const logger = memoryLogger();
  dispatcher = {
    db: t.db,
    vault: t.vault,
    transport,
    config: t.config,
    logger,
    perDomainHourly: 100,
    now: () => clock,
  };
  inbound = { db: t.db, vault: t.vault, logger, inboundDomain: t.config.TB_INBOUND_DOMAIN, now: () => clock };
});

afterAll(async () => {
  await t.close();
  vi.useRealTimers();
});

describe('redacted LLM fallback and anonymized template cache', () => {
  it('redacts PII, enforces shadow/safe/full guardrails, respects opt-out and reuses anonymized templates', async () => {
    const calls: ClassifyModelRequest[] = [];
    let nextResponse: ModelPrediction | null = null;
    const makeEngine = (mode: 'off' | 'shadow' | 'safe' | 'full'): EngineContext => ({
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: mode },
      logger: memoryLogger(),
      catalog,
      brokerById: new Map(catalog.map((b) => [b.id, b])),
      now: () => clock,
      classifier: {
        async classify(request) {
          calls.push(request);
          return nextResponse;
        },
      },
    });

    // 1. Shadow mode: classifies redacted text, never leaks PII, keeps the suggestion without closing the case, which
    //    gets the clarification letter like any unclear reply.
    const u1 = await setupUser('erika.shadow@example.org', 'Erika', 'Schatten');
    const shadowEngine = makeEngine('shadow');
    const before1 = transport.sent.length;
    await engineHandlers(shadowEngine)[QUEUES.planUser]!({ payload: { userId: u1.id } } as never);
    await drain(shadowEngine);
    const mail1 = transport.sent.slice(before1).find((m) => m.to[0] === 'privacy@alpha.example')!;

    nextResponse = {
      label: 'deleted',
      requestedDetails: [],
      confidence: 0.96,
      evidenceQuote: 'Ihr Datensatz im Vertriebsverzeichnis ist nun endgültig bereinigt',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    await ingestMail(
      inbound,
      await parseRawMail(
        rawReply(
          'privacy@alpha.example',
          mail1.replyTo!,
          `Re: ${mail1.subject}`,
          'Guten Tag Erika Schatten (erika.shadow@example.org, geb. 15.06.1989), Ihr Datensatz im Vertriebsverzeichnis ist nun endgültig bereinigt.',
          mail1.messageId,
        ),
      ),
    );
    await drain(shadowEngine);

    expect(calls).toHaveLength(1);
    expect(calls[0]!.language).toBe('de');
    expect(calls[0]!.text).not.toContain('Erika');
    expect(calls[0]!.text).not.toContain('Schatten');
    expect(calls[0]!.text).not.toContain('erika.shadow@example.org');
    expect(calls[0]!.text).not.toContain('15.06.1989');

    const [case1] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, u1.id), eq(cases.brokerId, 'alpha')));
    expect(case1?.status).toBe('awaiting-reply');
    expect(case1?.outcome).toBeNull();
    const [reply1] = await t.db
      .select()
      .from(messages)
      .where(and(eq(messages.caseId, case1!.id), eq(messages.direction, 'inbound')));
    expect(reply1?.classification?.suggestion).toMatchObject({
      label: 'deleted',
      confidence: 0.96,
      model: 'Aleph-Alpha/Bienenelfe-1',
      reason: 'shadow-mode',
    });

    // 2. Operator accepts the suggestion -> seeds anonymized broker_template_cache (zero plaintext!).
    await classifyInbound(shadowEngine, reply1!.id, { label: 'deleted', operatorId: u1.id });
    const cachedRows = await t.db.select().from(brokerTemplateCache);
    expect(cachedRows).toHaveLength(1);
    expect(cachedRows[0]).toMatchObject({ brokerDomain: 'alpha.example', label: 'deleted', source: 'operator' });

    // 3. A second user (even with AI opt-out!) receiving the exact same broker macro resolves locally via template cache
    //    with ZERO external model calls.
    const u2 = await setupUser('jonas.cache@example.org', 'Jonas', 'Cachemann', false);
    const fullEngine = makeEngine('full');
    const before2 = transport.sent.length;
    await engineHandlers(fullEngine)[QUEUES.planUser]!({ payload: { userId: u2.id } } as never);
    await drain(fullEngine);
    const mail2 = transport.sent.slice(before2).find((m) => m.to[0] === 'privacy@alpha.example')!;
    const callsBeforeCache = calls.length;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawReply(
          'privacy@alpha.example',
          mail2.replyTo!,
          `Re: ${mail2.subject}`,
          'Guten Tag Jonas Cachemann (jonas.cache@example.org, geb. 15.06.1989), Ihr Datensatz im Vertriebsverzeichnis ist nun endgültig bereinigt.',
          mail2.messageId,
        ),
      ),
    );
    await drain(fullEngine);
    expect(calls.length).toBe(callsBeforeCache);
    const [case2] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, u2.id), eq(cases.brokerId, 'alpha')));
    expect(case2).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // 4. User opt-out (aiClassification=false) guarantees 0 model calls on a new, uncached broker reply.
    const betaMail2 = transport.sent.slice(before2).find((m) => m.to[0] === 'privacy@beta.example')!;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawReply(
          'privacy@beta.example',
          betaMail2.replyTo!,
          `Re: ${betaMail2.subject}`,
          'Hallo Jonas Cachemann, unser Fachbereich hat das Anliegen abschließend im Archiv abgeschlossen.',
          betaMail2.messageId,
        ),
      ),
    );
    await drain(fullEngine);
    expect(calls.length).toBe(callsBeforeCache);
    const [betaCase2] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, u2.id), eq(cases.brokerId, 'beta')));
    expect(betaCase2?.status).toBe('awaiting-reply');

    // 5. Full mode auto-applies verified high-confidence model prediction (>= 0.92 + verbatim evidenceQuote).
    const u3 = await setupUser('clara.full@example.org', 'Clara', 'Vollauto', true);
    const before3 = transport.sent.length;
    await engineHandlers(fullEngine)[QUEUES.planUser]!({ payload: { userId: u3.id } } as never);
    await drain(fullEngine);
    const betaMail3 = transport.sent.slice(before3).find((m) => m.to[0] === 'privacy@beta.example')!;
    nextResponse = {
      label: 'deleted',
      requestedDetails: [],
      confidence: 0.95,
      evidenceQuote: 'Fachbereich hat das Anliegen abschließend im Archiv abgeschlossen',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    await ingestMail(
      inbound,
      await parseRawMail(
        rawReply(
          'privacy@beta.example',
          betaMail3.replyTo!,
          `Re: ${betaMail3.subject}`,
          'Hallo Clara Vollauto, unser Fachbereich hat das Anliegen abschließend im Archiv abgeschlossen.',
          betaMail3.messageId,
        ),
      ),
    );
    await drain(fullEngine);
    expect(calls.length).toBe(callsBeforeCache + 1);
    const [betaCase3] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, u3.id), eq(cases.brokerId, 'beta')));
    expect(betaCase3).toMatchObject({ status: 'completed', outcome: 'deleted' });
  });
});

describe('model cross-check of every reply (TB_LLM_SCOPE=all)', () => {
  it('keeps agreed rule results, applies a contested reading only with the second model and otherwise asks the broker', async () => {
    const calls: ClassifyModelRequest[] = [];
    let verifications = 0;
    let nextPrediction: ModelPrediction | null = null;
    let nextDecision: VerifierDecision | null = null;
    const makeEngine = (scope: 'unclear' | 'all'): EngineContext => ({
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'full', TB_LLM_SCOPE: scope },
      logger: memoryLogger(),
      catalog,
      brokerById: new Map(catalog.map((b) => [b.id, b])),
      now: () => clock,
      classifier: {
        async classify(request) {
          calls.push(request);
          return nextPrediction;
        },
        async verify() {
          verifications += 1;
          return nextDecision;
        },
      },
    });
    // The rules read this as a deletion with confidence (deleted#8, 0.85).
    const deletedText =
      'Guten Tag, wir haben Ihre personenbezogenen Daten vollständig gelöscht. Mit freundlichen Grüßen';
    const quote = 'wir haben Ihre personenbezogenen Daten vollständig gelöscht';
    const prediction = (label: ModelPrediction['label']): ModelPrediction => ({
      label,
      requestedDetails: [],
      confidence: 0.97,
      evidenceQuote: quote,
      model: 'Aleph-Alpha/Bienenelfe-1',
    });
    const decision = (label: VerifierDecision['label']): VerifierDecision => ({
      approved: true,
      label,
      requestedDetails: [],
      confidence: 0.95,
      rationale: 'The quoted sentence supports this reading.',
      model: 'zai-org/GLM-5.3-Flash',
    });
    const replyFromAlpha = async (engine: EngineContext, tag: string) => {
      const user = await setupUser(`${tag}@example.org`, 'Kim', tag);
      const before = transport.sent.length;
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain(engine);
      const letter = transport.sent.slice(before).find((m) => m.to[0] === 'privacy@alpha.example')!;
      const callsBefore = calls.length;
      const verificationsBefore = verifications;
      await ingestMail(
        inbound,
        await parseRawMail(
          rawReply('privacy@alpha.example', letter.replyTo!, `Re: ${letter.subject}`, deletedText, letter.messageId),
        ),
      );
      await drain(engine);
      const [row] = await t.db
        .select()
        .from(cases)
        .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'alpha')));
      const [reply] = await t.db
        .select()
        .from(messages)
        .where(and(eq(messages.caseId, row!.id), eq(messages.direction, 'inbound')));
      return {
        row: row!,
        reply: reply!,
        calls: calls.length - callsBefore,
        verifications: verifications - verificationsBefore,
      };
    };

    // 1. Default scope: a confident rule result needs no model.
    nextPrediction = prediction('acknowledged');
    const unclearOnly = await replyFromAlpha(makeEngine('unclear'), 'unclear');
    expect(unclearOnly.calls).toBe(0);
    expect(unclearOnly.row).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // 2. The model reads the reply like the rules: the rules' result stands, no second model.
    nextPrediction = prediction('deleted');
    const agreed = await replyFromAlpha(makeEngine('all'), 'agreed');
    expect(agreed.calls).toBe(1);
    expect(agreed.verifications).toBe(0);
    expect(agreed.row).toMatchObject({ status: 'completed', outcome: 'deleted' });
    expect(agreed.reply.classification).toMatchObject({ label: 'deleted', method: 'rules' });

    // 3. The model abstains: the rules' result stands.
    nextPrediction = { ...prediction('unknown'), confidence: 0.4 };
    const abstained = await replyFromAlpha(makeEngine('all'), 'abstained');
    expect(abstained.row).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // 4. The model contests and the second model confirms its reading: the model's reading applies.
    nextPrediction = prediction('acknowledged');
    nextDecision = decision('acknowledged');
    const confirmed = await replyFromAlpha(makeEngine('all'), 'confirmed');
    expect(confirmed.verifications).toBe(1);
    expect(confirmed.row.status).toBe('awaiting-reply');
    expect(confirmed.reply.classification).toMatchObject({ label: 'acknowledged', method: 'model' });

    // 5. The model contests, but the second model reads the reply like the rules: the rules' result stands.
    nextPrediction = prediction('acknowledged');
    nextDecision = { ...decision('deleted'), approved: false };
    const sidedWithRules = await replyFromAlpha(makeEngine('all'), 'sided');
    expect(sidedWithRules.row).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // 6. The model contests and the second model is unavailable: nothing closes, the reply counts as unclear and the
    // broker gets the clarification letter.
    nextPrediction = prediction('acknowledged');
    nextDecision = null;
    const sentBefore = transport.sent.length;
    const contested = await replyFromAlpha(makeEngine('all'), 'contested');
    expect(contested.row.status).toBe('awaiting-reply');
    expect(contested.row.outcome).toBeNull();
    expect(contested.reply.status).toBe('classified');
    expect(contested.reply.classification).toMatchObject({ label: 'deleted', method: 'rules', confidence: 0.5 });
    const clarification = transport.sent.slice(sentBefore).at(-1)!;
    expect(clarification.to).toEqual(['privacy@alpha.example']);
    expect(clarification.subject).toMatch(/^AW: Löschantrag · TB-/);
  }, 20_000);
});

describe('cases left waiting for review before every step ran automatically', () => {
  it('go back to waiting for the broker, also after a reply that failed DMARC', async () => {
    const engine: EngineContext = {
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'off' },
      logger: memoryLogger(),
      catalog,
      brokerById: new Map(catalog.map((b) => [b.id, b])),
      now: () => clock,
    };
    const user = await setupUser('resume@example.org', 'Rita', 'Wieder');
    const before = transport.sent.length;
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
    await drain(engine);
    const letter = transport.sent.slice(before).find((m) => m.to[0] === 'privacy@alpha.example')!;
    const raw = [
      'From: privacy@alpha.example',
      `To: ${letter.replyTo}`,
      `Subject: Automatische Antwort: ${letter.subject}`,
      'Message-ID: <auto-resume@alpha.example>',
      `In-Reply-To: ${letter.messageId}`,
      'Auto-Submitted: auto-replied',
      'Authentication-Results: mx.test; dmarc=fail',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Vielen Dank für Ihre Nachricht. Dies ist eine automatische Antwort.',
    ].join('\r\n');
    await ingestMail(inbound, await parseRawMail(raw));
    await drain(engine);
    const [row] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'alpha')));
    const [reply] = await t.db
      .select()
      .from(messages)
      .where(and(eq(messages.caseId, row!.id), eq(messages.direction, 'inbound')));

    // The state of a reply read before an auto-reply rule existed: held for review, its case waiting on that review.
    await t.db.update(cases).set({ status: 'action-needed' }).where(eq(cases.id, row!.id));
    await t.db
      .update(messages)
      .set({
        status: 'review',
        classification: { label: 'acknowledged', confidence: 0.5, rule: 'acknowledged#4', method: 'rules' },
      })
      .where(eq(messages.id, reply!.id));
    await t.db.insert(caseEvents).values({
      id: uuidv7(clock.getTime()),
      caseId: row!.id,
      userId: user.id,
      type: 'reply.review',
      data: { label: 'acknowledged', confidence: 0.5 },
      createdAt: clock,
    });

    // The sweep reads the held reply again, then hands the case back to the deadline.
    expect(await sweepWaitingCases(engine)).toBe(0);
    await drain(engine);
    expect(await sweepWaitingCases(engine)).toBe(1);
    await drain(engine);

    const [after] = await t.db.select().from(cases).where(eq(cases.id, row!.id));
    expect(after!.status).toBe('awaiting-reply');
    expect(after!.nextActionAt).not.toBeNull();
    const [replyAfter] = await t.db.select().from(messages).where(eq(messages.id, reply!.id));
    expect(replyAfter!.status).toBe('classified');
    expect(replyAfter!.classification).toMatchObject({ label: 'auto-reply' });
    const timeline = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, row!.id));
    expect(timeline.map((event) => event.type)).toContain('case.resumed');
  });
});

describe('helpdesk threads', () => {
  it('counts a helpdesk reply to its own receipt of our letter, but not one that starts a thread of its own', async () => {
    const engine: EngineContext = {
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'off' },
      logger: memoryLogger(),
      catalog,
      brokerById: new Map(catalog.map((b) => [b.id, b])),
      now: () => clock,
    };
    const raw = (lines: string[], body: string) =>
      [
        ...lines,
        'Authentication-Results: mx.test; dmarc=pass',
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
      ].join('\r\n');
    const run = async (tag: string, chained: boolean) => {
      const user = await setupUser(`${tag}@example.org`, 'Hanna', tag);
      const before = transport.sent.length;
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain(engine);
      const letter = transport.sent.slice(before).find((m) => m.to[0] === 'privacy@beta.example')!;
      // The helpdesk confirms receipt in our thread ...
      await ingestMail(
        inbound,
        await parseRawMail(
          raw(
            [
              'From: Support <support@beta-help.zendesk.com>',
              `To: ${letter.replyTo}`,
              `Subject: Re: ${letter.subject}`,
              `Message-ID: <receipt-${tag}@beta-help.zendesk.com>`,
              `In-Reply-To: ${letter.messageId}`,
            ],
            'Wir haben Ihre Anfrage erhalten. Ihre Ticketnummer ist 4711.',
          ),
        ),
      );
      // ... and later answers its own receipt, to our sender address, with the reference in the subject.
      await ingestMail(
        inbound,
        await parseRawMail(
          raw(
            [
              'From: Support <support@beta-help.zendesk.com>',
              'To: antraege@letters.tarnblau.example',
              `Subject: Re: ${letter.subject}`,
              `Message-ID: <answer-${tag}@beta-help.zendesk.com>`,
              ...(chained ? [`In-Reply-To: <receipt-${tag}@beta-help.zendesk.com>`] : []),
            ],
            'Guten Tag, Ihre Daten wurden vollständig gelöscht.',
          ),
        ),
      );
      await drain(engine);
      const [row] = await t.db
        .select()
        .from(cases)
        .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'beta')));
      return row!;
    };
    expect(await run('chain', true)).toMatchObject({ status: 'completed', outcome: 'deleted' });
    // Without a link to our thread the same text changes nothing.
    expect(await run('loose', false)).toMatchObject({ status: 'awaiting-reply', outcome: null });
  });
});

describe('reply domains an operator confirmed', () => {
  it('treats a reply from a confirmed domain like one from the broker itself', async () => {
    const engine: EngineContext = {
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'off' },
      logger: memoryLogger(),
      catalog,
      brokerById: new Map(catalog.map((b) => [b.id, b])),
      now: () => clock,
    };
    const replyFrom = async (tag: string, from: string) => {
      const user = await setupUser(`${tag}@example.org`, 'Dora', tag);
      const before = transport.sent.length;
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain(engine);
      const letter = transport.sent.slice(before).find((m) => m.to[0] === 'privacy@beta.example')!;
      await ingestMail(
        inbound,
        await parseRawMail(
          rawReply(
            from,
            letter.replyTo!,
            `Re: ${letter.subject}`,
            'Guten Tag, wir haben Ihre personenbezogenen Daten vollständig gelöscht. Mit freundlichen Grüßen',
            letter.messageId,
          ),
        ),
      );
      await drain(engine);
      const [row] = await t.db
        .select()
        .from(cases)
        .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'beta')));
      return row!;
    };

    // Before: a deletion confirmed from another domain changes nothing; the case keeps waiting for the broker.
    expect(await replyFrom('dpo-before', 'datenschutz@dpo-beta.example')).toMatchObject({
      status: 'awaiting-reply',
      outcome: null,
    });
    // After an operator confirmed the domain for this broker: it counts like the broker's own reply.
    await t.db.insert(brokerOverrides).values({ brokerId: 'beta', replyDomains: ['dpo-beta.example'] });
    expect(await replyFrom('dpo-after', 'datenschutz@dpo-beta.example')).toMatchObject({
      status: 'completed',
      outcome: 'deleted',
    });
  });
});
