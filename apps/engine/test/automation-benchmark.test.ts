import type { Broker } from '@tarnblau/catalog';
import type { ModelPrediction, VerifierDecision } from '@tarnblau/core';
import { cases, claim, complete, messages } from '@tarnblau/db';
import { memoryTransport, parseRawMail } from '@tarnblau/mail';
import {
  addIdentifier,
  createUser,
  memoryLogger,
  QUEUES,
  saveProfile,
  setOptionalKinds,
  signAuthorization,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DispatcherContext, sendMessage } from '../../dispatcher/src/send.ts';
import { type InboundContext, ingestMail } from '../../inbound/src/ingest.ts';
import type { ReplyModelClassifier } from '../src/classifier-client.ts';
import type { EngineContext } from '../src/context.ts';
import { engineHandlers } from '../src/handlers.ts';
import { sweepWaitingCases } from '../src/maintenance.ts';
import { AUTOMATION_BENCHMARK_CASES, BENCHMARK_SUBJECT } from './benchmark-cases.ts';

function makeBroker(id: string, lang: 'de' | 'en' | 'fr' | 'es' | 'it' | 'nl' | 'pl' = 'de'): Broker {
  return {
    id,
    name: `${id} GmbH`,
    legalName: null,
    website: `https://${id}.example`,
    categories: ['address-trading'],
    audience: 'consumers',
    jurisdictions: ['EU'],
    headquarters: 'DE',
    summary: { en: 'Benchmark broker.', de: 'Benchmark-Broker.' },
    dataCategories: [],
    removal: {
      email: `privacy@${id}.example`,
      emailLanguages: [lang],
      replyDomains: [],
      formUrl: null,
      postal: null,
      identifiers: ['name', 'email'],
      // Lists nothing as merely helpful: the first request carries name and e-mail only, and further details go out
      // only when the broker asks for a kind the person switched on (setOptionalKinds below).
      optionalIdentifiers: [],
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

let t: Awaited<ReturnType<typeof createTestPlatform>>;
const transport = memoryTransport();
let dispatcher: DispatcherContext;
let inbound: InboundContext;
const clock = new Date('2026-12-08T12:00:00Z');

async function drain(engine: EngineContext) {
  const handlers = engineHandlers(engine);
  const queues = [...Object.keys(handlers), QUEUES.sendMessage];
  for (let i = 0; i < 80; i++) {
    const batch = await claim(t.db, queues, 'bench-worker', { limit: 20 });
    if (!batch.length) return;
    for (const job of batch) {
      if (job.queue === QUEUES.sendMessage) await sendMessage(dispatcher, job.payload.messageId as string, job);
      else await handlers[job.queue]!(job);
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

async function setupBenchmarkUser(tag: string, omitPhone = false, shareDetails = true) {
  const email = `${tag}.${BENCHMARK_SUBJECT.email}`;
  const user = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
  await saveProfile(t.db, t.vault, user.id, {
    country: 'DE',
    california: false,
    name: { given: BENCHMARK_SUBJECT.given, family: BENCHMARK_SUBJECT.family, alternates: [] },
    birthDate: BENCHMARK_SUBJECT.birthDate,
    intervalMonths: 3,
    includeNewBrokers: true,
  });
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: email }, true);
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'workEmail', value: BENCHMARK_SUBJECT.workEmail }, true);
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'address', value: BENCHMARK_SUBJECT.address }, true);
  await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'profileUrl', value: BENCHMARK_SUBJECT.profileUrl }, true);
  await addIdentifier(
    t.db,
    t.vault,
    user.id,
    'DE',
    { kind: 'advertisingId', value: BENCHMARK_SUBJECT.advertisingId },
    true,
  );
  if (!omitPhone) {
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'phone', value: BENCHMARK_SUBJECT.phone }, true);
  }
  if (shareDetails) {
    await setOptionalKinds(t.db, user.id, [
      'address',
      'birthDate',
      'phone',
      'workEmail',
      'advertisingId',
      'profileUrl',
    ]);
  }
  await signAuthorization(t.db, t.vault, t.config, user.id, {
    signedName: `${BENCHMARK_SUBJECT.given} ${BENCHMARK_SUBJECT.family}`,
    locale: 'de',
  });
  return { user, email };
}

function rawEmail(params: {
  from: string;
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
  authHeader?: string | null;
  extraHeaders?: string[];
}): string {
  return [
    `From: ${params.from}`,
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `Message-ID: <${Math.random().toString(36).slice(2)}@${params.from.split('@')[1]}>`,
    ...(params.inReplyTo ? [`In-Reply-To: ${params.inReplyTo}`] : []),
    ...(params.authHeader !== null ? [`Authentication-Results: ${params.authHeader ?? 'mx.test; dmarc=pass'}`] : []),
    ...(params.extraHeaders ?? []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    params.body,
  ].join('\r\n');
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
    perDomainHourly: 1000,
    now: () => clock,
  };
  inbound = { db: t.db, vault: t.vault, logger, inboundDomain: t.config.TB_INBOUND_DOMAIN, now: () => clock };
});

afterAll(async () => {
  await t.close();
  vi.useRealTimers();
});

describe('zero-touch autopilot, second-instance verifier and team-queue self-healing benchmark', () => {
  it('handles every deterministic benchmark case with exact PII minimisation and zero unrequested leaks', async () => {
    const deterministicCases = AUTOMATION_BENCHMARK_CASES.filter((item) => !item.expectLlmUsed);
    expect(deterministicCases.length).toBeGreaterThanOrEqual(10);
    const withPhone = await setupBenchmarkUser('det-full', false);
    const withoutPhone = await setupBenchmarkUser('det-nophone', true);
    const privateProfile = await setupBenchmarkUser('det-private', false, false);

    for (const item of deterministicCases) {
      const brokerId = item.id === 'de-redirect-same-domain-rules' ? 'benchbroker' : `det-${item.id.slice(0, 20)}`;
      const broker = makeBroker(brokerId, item.language);
      const engine: EngineContext = {
        db: t.db,
        vault: t.vault,
        config: { ...t.config, TB_LLM_MODE: 'off' },
        logger: memoryLogger(),
        catalog: [broker],
        brokerById: new Map([[broker.id, broker]]),
        now: () => clock,
      };
      const { user, email } = item.privateProfile ? privateProfile : item.omitPhone ? withoutPhone : withPhone;
      const beforePlan = transport.sent.length;
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain(engine);
      const initial = transport.sent.slice(beforePlan).find((m) => m.to[0] === broker.removal.email)!;
      const beforeReply = transport.sent.length;

      const body = item.body.replaceAll(BENCHMARK_SUBJECT.email, email);
      await ingestMail(
        inbound,
        await parseRawMail(
          rawEmail({
            from: item.from ?? broker.removal.email!,
            to: initial.replyTo!,
            subject: `Re: ${initial.subject} (${item.subject})`,
            body,
            inReplyTo: initial.messageId,
            authHeader: item.authHeader,
            extraHeaders: item.extraHeaders,
          }),
        ),
      );
      await drain(engine);

      const [row] = await t.db
        .select()
        .from(cases)
        .where(and(eq(cases.userId, user.id), eq(cases.brokerId, broker.id)));
      expect(row?.status, item.id).toBe(item.expectedCaseStatus);
      expect(row?.outcome ?? null, item.id).toBe(item.expectedOutcome);

      const followups = transport.sent.slice(beforeReply);
      if (item.expectedOutboundKind === null) {
        expect(followups, item.id).toHaveLength(0);
      } else {
        expect(followups, item.id).toHaveLength(1);
        const sent = followups[0]!;
        const [outboundRow] = await t.db
          .select({ kind: messages.kind })
          .from(messages)
          .where(eq(messages.messageIdHeader, sent.messageId!));
        expect(outboundRow?.kind, item.id).toBe(item.expectedOutboundKind);
        for (const must of item.expectedSentSubstrings ?? []) {
          expect(sent.text, `${item.id} missing ${must}`).toContain(must.replaceAll(BENCHMARK_SUBJECT.email, email));
        }
        for (const forbidden of item.forbiddenSentSubstrings ?? []) {
          expect(sent.text, `${item.id} leaked ${forbidden}`).not.toContain(forbidden);
        }
      }
    }
  }, 30_000);

  it('handles multi-turn locating details (address -> birthDate -> deleted) and blocks wrong PII via second-instance verifier', async () => {
    const broker = makeBroker('multiturn', 'de');
    let nextPrediction: ModelPrediction | null = null;
    let nextVerifier: VerifierDecision | null = null;
    let verifierCalls = 0;

    const classifier: ReplyModelClassifier = {
      async classify() {
        return nextPrediction;
      },
      async verify() {
        verifierCalls += 1;
        return nextVerifier;
      },
    };
    const engine: EngineContext = {
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'full', TB_LLM_VERIFIER_MODE: 'auto' },
      logger: memoryLogger(),
      catalog: [broker],
      brokerById: new Map([[broker.id, broker]]),
      now: () => clock,
      classifier,
    };

    const { user } = await setupBenchmarkUser('multiturn');
    const beforePlan = transport.sent.length;
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
    await drain(engine);
    const initial = transport.sent.slice(beforePlan)[0]!;

    // Turn 1: Broker asks for address (LLM + Verifier agree -> sends ONLY address, NOT phone or birthDate!).
    nextPrediction = {
      label: 'unknown',
      requestedDetails: ['address'],
      confidence: 0.94,
      evidenceQuote: 'nennen Sie uns kurz Strasse, PLZ und Wohnort',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    nextVerifier = {
      approved: true,
      label: 'unknown',
      requestedDetails: ['address'],
      confidence: 0.96,
      rationale: 'Broker asks strictly for postal address.',
      model: 'zai-org/GLM-5.3-Flash',
    };
    const beforeT1 = transport.sent.length;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawEmail({
          from: broker.removal.email!,
          to: initial.replyTo!,
          subject: `Re: ${initial.subject}`,
          body: 'Hallo, nennen Sie uns kurz Strasse, PLZ und Wohnort fuer die Zuordnung.',
          inReplyTo: initial.messageId,
        }),
      ),
    );
    await drain(engine);
    expect(verifierCalls).toBe(1);
    const reply1 = transport.sent.slice(beforeT1);
    expect(reply1).toHaveLength(1);
    expect(reply1[0]!.text).toContain('Musterstrasse 42, 72762 Reutlingen, DE');
    expect(reply1[0]!.text).not.toContain('1989-06-15');
    expect(reply1[0]!.text).not.toContain('+4915112345678');

    // Turn 2: Broker asks for birthDate (2nd info-reply round allowed! -> sends ONLY birthDate, NOT phone!).
    nextPrediction = {
      label: 'unknown',
      requestedDetails: ['birthDate'],
      confidence: 0.95,
      evidenceQuote: 'nennen Sie uns bitte noch wann Sie geboren sind',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    nextVerifier = {
      approved: true,
      label: 'unknown',
      requestedDetails: ['birthDate'],
      confidence: 0.94,
      rationale: 'Broker asks strictly for date of birth.',
      model: 'zai-org/GLM-5.3-Flash',
    };
    const beforeT2 = transport.sent.length;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawEmail({
          from: broker.removal.email!,
          to: reply1[0]!.replyTo!,
          subject: `Re: ${initial.subject}`,
          body: 'Danke, wir haben zwei Treffer. Bitte nennen Sie uns bitte noch wann Sie geboren sind.',
          inReplyTo: reply1[0]!.messageId,
        }),
      ),
    );
    await drain(engine);
    expect(verifierCalls).toBe(2);
    const reply2 = transport.sent.slice(beforeT2);
    expect(reply2).toHaveLength(1);
    expect(reply2[0]!.text).toContain('1989-06-15');
    expect(reply2[0]!.text).not.toContain('+4915112345678');

    // Turn 3: Primary hallucinates phone request, Verifier REJECTS -> zero outbound mail sent!
    nextPrediction = {
      label: 'unknown',
      requestedDetails: ['phone'],
      confidence: 0.92,
      evidenceQuote: 'Vielen Dank fuer Ihre Geduld bei der Pruefung',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    nextVerifier = {
      approved: false,
      label: 'acknowledged',
      requestedDetails: [],
      confidence: 0.93,
      rationale: 'Broker did not ask for phone number.',
      model: 'zai-org/GLM-5.3-Flash',
    };
    const beforeT3 = transport.sent.length;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawEmail({
          from: broker.removal.email!,
          to: reply2[0]!.replyTo!,
          subject: `Re: ${initial.subject}`,
          body: 'Vielen Dank fuer Ihre Geduld bei der Pruefung Ihres Anliegens.',
          inReplyTo: reply2[0]!.messageId,
        }),
      ),
    );
    await drain(engine);
    expect(verifierCalls).toBe(3);
    // The invented ask goes nowhere: the reply counts as unclear and gets the clarification letter, which repeats only
    // what the broker already has.
    const reply3 = transport.sent.slice(beforeT3);
    expect(reply3).toHaveLength(1);
    expect(reply3[0]!.text).not.toContain('+4915112345678');
    const [kind3] = await t.db
      .select({ kind: messages.kind })
      .from(messages)
      .where(eq(messages.messageIdHeader, reply3[0]!.messageId!));
    expect(kind3?.kind).toBe('clarification-reply');
  });

  it('resolves same-domain LLM redirect via [BROKER_EMAIL_1] and moves cases left in review back onto the autopilot', async () => {
    const brokerA = makeBroker('redirllm', 'de');
    const brokerB = makeBroker('stuckteam', 'de');
    let nextPrediction: ModelPrediction | null = null;
    let nextVerifier: VerifierDecision | null = null;

    const classifier: ReplyModelClassifier = {
      async classify() {
        return nextPrediction;
      },
      async verify() {
        return nextVerifier;
      },
    };

    // Phase 1: Arrives while TB_LLM_MODE=off -> lands in "Bei unserem Team" (action-needed / review).
    const offEngine: EngineContext = {
      db: t.db,
      vault: t.vault,
      config: { ...t.config, TB_LLM_MODE: 'off' },
      logger: memoryLogger(),
      catalog: [brokerA, brokerB],
      brokerById: new Map([
        [brokerA.id, brokerA],
        [brokerB.id, brokerB],
      ]),
      now: () => clock,
    };
    const { user } = await setupBenchmarkUser('reproc');
    const beforePlan = transport.sent.length;
    await engineHandlers(offEngine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
    await drain(offEngine);
    const mailA = transport.sent.slice(beforePlan).find((m) => m.to[0] === brokerA.removal.email)!;
    const mailB = transport.sent.slice(beforePlan).find((m) => m.to[0] === brokerB.removal.email)!;

    await ingestMail(
      inbound,
      await parseRawMail(
        rawEmail({
          from: brokerB.removal.email!,
          to: mailB.replyTo!,
          subject: `Re: ${mailB.subject}`,
          body: 'Guten Tag, Ihr Datensatz wurde heute in unserem System komplett bereinigt.',
          inReplyTo: mailB.messageId,
        }),
      ),
    );
    await drain(offEngine);
    const [stuckBefore] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.brokerId, brokerB.id)));
    // Without the model the rules cannot read it: the broker gets the clarification letter and the case waits.
    expect(stuckBefore?.status).toBe('awaiting-reply');

    // The same reply as it was stored before every step ran automatically: held for review, its case waiting on it.
    await t.db.update(cases).set({ status: 'action-needed' }).where(eq(cases.id, stuckBefore!.id));
    await t.db
      .update(messages)
      .set({ status: 'review', classification: { label: 'unknown', confidence: 0, rule: null, method: 'rules' } })
      .where(and(eq(messages.caseId, stuckBefore!.id), eq(messages.direction, 'inbound')));

    // Phase 2: with TB_LLM_MODE=full and the verifier, the sweep reads the held reply again and resolves the case.
    const fullEngine: EngineContext = {
      ...offEngine,
      config: { ...t.config, TB_LLM_MODE: 'full', TB_LLM_VERIFIER_MODE: 'auto' },
      classifier,
    };
    nextPrediction = {
      label: 'deleted',
      requestedDetails: [],
      confidence: 0.96,
      evidenceQuote: 'Ihr Datensatz wurde heute in unserem System komplett bereinigt',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    nextVerifier = {
      approved: true,
      label: 'deleted',
      requestedDetails: [],
      confidence: 0.95,
      rationale: 'Unambiguous deletion confirmation.',
      model: 'zai-org/GLM-5.3-Flash',
    };
    await sweepWaitingCases(fullEngine);
    await drain(fullEngine);
    const [resolvedAfter] = await t.db
      .select()
      .from(cases)
      .where(and(eq(cases.userId, user.id), eq(cases.brokerId, brokerB.id)));
    expect(resolvedAfter).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // Phase 3: LLM-driven same-domain redirect via [BROKER_EMAIL_1] (dual-verified).
    nextPrediction = {
      label: 'unknown',
      requestedDetails: [],
      redirectEmailIndex: 1,
      confidence: 0.93,
      evidenceQuote: 'Richten Sie Ihr Begehren bitte direkt an [BROKER_EMAIL_1]',
      model: 'Aleph-Alpha/Bienenelfe-1',
    };
    nextVerifier = {
      approved: true,
      label: 'unknown',
      requestedDetails: [],
      redirectEmailIndex: 1,
      confidence: 0.94,
      rationale: 'Explicit same-domain redirect to [BROKER_EMAIL_1].',
      model: 'zai-org/GLM-5.3-Flash',
    };
    const beforeRedir = transport.sent.length;
    await ingestMail(
      inbound,
      await parseRawMail(
        rawEmail({
          from: brokerA.removal.email!,
          to: mailA.replyTo!,
          subject: `Re: ${mailA.subject}`,
          body: 'Guten Tag, dieses Postfach ist nur fuer Vertrieb. Richten Sie Ihr Begehren bitte direkt an dpo@redirllm.example.',
          inReplyTo: mailA.messageId,
        }),
      ),
    );
    await drain(fullEngine);
    const redirected = transport.sent.slice(beforeRedir);
    expect(redirected).toHaveLength(1);
    expect(redirected[0]!.to).toEqual(['dpo@redirllm.example']);
  });
});
