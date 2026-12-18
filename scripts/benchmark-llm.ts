/**
 * Live End-to-End Automation & Dual-Model Verification Benchmark against Hetzner Inference
 * (Aleph-Alpha/Bienenelfe-1, formerly Kolibri, primary DE/EN + zai-org/GLM-5.3-Flash multilingual & independent second-instance verifier).
 *
 * Usage:
 *   TB_LLM_API_KEY=<hetzner-inference-token> npm run benchmark:llm
 *
 * Never logs the API key or unredacted user PII. Audits every single scenario end-to-end through:
 *   PGlite DB -> Vault -> ingestMail -> classifyInbound -> isolated HTTP classifier-proxy (/classify & /verify)
 *   -> Wall 1/2 PII redaction -> Wall 3 outbound PII guard -> composeFollowup / composeRedirect -> sendMessage.
 */

import type { AddressInfo } from 'node:net';
import type { Broker } from '@tarnblau/catalog';
import { DEFAULT_HETZNER_ENDPOINT, DEFAULT_MULTILINGUAL_MODEL, DEFAULT_PRIMARY_MODEL } from '@tarnblau/core';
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
import { type DispatcherContext, sendMessage } from '../apps/dispatcher/src/send.ts';
import { createHttpClassifier } from '../apps/engine/src/classifier-client.ts';
import { createClassifierProxyServer } from '../apps/engine/src/classifier-proxy.ts';
import type { EngineContext } from '../apps/engine/src/context.ts';
import { engineHandlers } from '../apps/engine/src/handlers.ts';
import { AUTOMATION_BENCHMARK_CASES, BENCHMARK_SUBJECT } from '../apps/engine/test/benchmark-cases.ts';
import { type InboundContext, ingestMail } from '../apps/inbound/src/ingest.ts';

const apiKey = process.env.TB_LLM_API_KEY?.trim() || '';
const endpoint = process.env.TB_LLM_ENDPOINT?.trim() || DEFAULT_HETZNER_ENDPOINT;
const primaryModel = process.env.TB_LLM_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
const multilingualModel = process.env.TB_LLM_MODEL_MULTILINGUAL?.trim() || DEFAULT_MULTILINGUAL_MODEL;
const verifierModel = process.env.TB_LLM_MODEL_VERIFIER?.trim() || undefined;
const verifierMode = (process.env.TB_LLM_VERIFIER_MODE?.trim() as 'off' | 'auto' | 'always') || 'auto';

if (!apiKey) {
  console.error('Missing TB_LLM_API_KEY. Run: TB_LLM_API_KEY=<token> npm run benchmark:llm');
  process.exit(1);
}

interface UsageSample {
  model: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  durationMs: number;
}

const usageSamples: UsageSample[] = [];
const proxyLogs: Array<Record<string, string | number | boolean>> = [];

const instrumentedFetch: typeof fetch = async (input, init) => {
  const started = Date.now();
  const res = await fetch(input, init);
  const durationMs = Date.now() - started;
  const cloned = res.clone();
  try {
    const data = (await cloned.json()) as {
      model?: string;
      error?: unknown;
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; reasoning?: string | null } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    };
    if (process.env.BENCH_DEBUG === '1') {
      console.log('DEBUG UPSTREAM:', data.model, data.choices?.[0]?.message?.content);
    }
    if (!res.ok) {
      console.error('UPSTREAM NON-OK:', res.status, JSON.stringify(data).slice(0, 300));
    } else if (!data.choices?.[0]?.message?.content) {
      console.error(
        'UPSTREAM EMPTY CONTENT:',
        data.model,
        'finish_reason=',
        data.choices?.[0]?.finish_reason,
        'usage=',
        JSON.stringify(data.usage),
      );
    }
    if (data.usage) {
      usageSamples.push({
        model: data.model ?? 'unknown',
        promptTokens: data.usage.prompt_tokens ?? 0,
        cachedTokens: data.usage.prompt_tokens_details?.cached_tokens ?? 0,
        completionTokens: data.usage.completion_tokens ?? 0,
        durationMs,
      });
    }
  } catch {
    // Non-JSON error response; handled by proxy.
  }
  return res;
};

function makeBroker(id: string, lang: 'de' | 'en' | 'fr' | 'es' | 'it' | 'nl' | 'pl'): Broker {
  return {
    id,
    name: `${id} GmbH`,
    legalName: null,
    website: `https://${id}.example`,
    categories: ['address-trading'],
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

const proxyServer = createClassifierProxyServer({
  endpoint,
  apiKey,
  primaryModel,
  multilingualModel,
  verifierModel,
  internalToken: 'bench-internal-token',
  timeoutMs: 45_000,
  fetchFn: instrumentedFetch,
  onLog: (entry) => proxyLogs.push(entry),
});

await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
const proxyPort = (proxyServer.address() as AddressInfo).port;
const proxyUrl = `http://127.0.0.1:${proxyPort}`;

const t = await createTestPlatform();
const transport = memoryTransport();
const clock = new Date('2026-12-08T12:00:00Z');
const logger = memoryLogger();
const dispatcher: DispatcherContext = {
  db: t.db,
  vault: t.vault,
  transport,
  config: t.config,
  logger,
  perDomainHourly: 1000,
  now: () => clock,
};
const inbound: InboundContext = {
  db: t.db,
  vault: t.vault,
  logger,
  inboundDomain: t.config.TB_INBOUND_DOMAIN,
  now: () => clock,
};

const classifier = createHttpClassifier({
  url: proxyUrl,
  token: 'bench-internal-token',
  timeoutMs: 45_000,
  logger,
});

async function drain(engine: EngineContext) {
  const handlers = engineHandlers(engine);
  const queues = [...Object.keys(handlers), QUEUES.sendMessage];
  for (let i = 0; i < 80; i++) {
    const batch = await claim(t.db, queues, 'live-bench', { limit: 20 });
    if (!batch.length) return;
    for (const job of batch) {
      if (job.queue === QUEUES.sendMessage) {
        await sendMessage(dispatcher, job.payload.messageId as string, job);
      } else {
        let ok = false;
        for (let attempt = 1; attempt <= 3; attempt += 1) {
          try {
            await handlers[job.queue]!({ ...job, attempts: attempt, maxAttempts: 3 });
            ok = true;
            break;
          } catch (err) {
            if (attempt >= 3) throw err;
            console.warn(`  [retry ${attempt}/3 on ${job.queue}]`, err instanceof Error ? err.message : String(err));
          }
        }
        if (!ok) throw new Error(`job ${job.id} failed`);
      }
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

const filter = process.env.BENCH_FILTER?.trim() || '';
const selectedCases = filter
  ? AUTOMATION_BENCHMARK_CASES.filter((c) => c.id.includes(filter))
  : AUTOMATION_BENCHMARK_CASES;

console.log(`\nRunning ${selectedCases.length} live E2E benchmark cases against ${new URL(endpoint).host}`);
console.log(`Primary: ${primaryModel} | Multilingual: ${multilingualModel} | Verifier mode: ${verifierMode}\n`);

let passed = 0;
let failed = 0;
let wrongPiiDisclosures = 0;
let falseClosures = 0;
const failures: Array<{ id: string; detail: string }> = [];

for (const item of selectedCases) {
  const brokerId =
    item.id === 'de-redirect-same-domain-rules' ||
    item.id === 'de-redirect-same-domain-llm-only' ||
    item.id === 'de-acknowledged-forwarded-internally' ||
    item.id === 'de-use-form-indirect-llm' ||
    item.id === 'en-confirmation-link-indirect'
      ? 'benchbroker'
      : `b-${item.id.slice(0, 18)}`;
  const broker = makeBroker(brokerId, item.language);
  const engine: EngineContext = {
    db: t.db,
    vault: t.vault,
    config: { ...t.config, TB_LLM_MODE: 'full', TB_LLM_VERIFIER_MODE: verifierMode },
    logger,
    catalog: [broker],
    brokerById: new Map([[broker.id, broker]]),
    now: () => clock,
    classifier,
  };

  const email = `${item.id}@example.org`;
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
  if (!item.omitPhone) {
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'phone', value: BENCHMARK_SUBJECT.phone }, true);
  }
  if (!item.privateProfile) {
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

  const beforePlan = transport.sent.length;
  await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
  await drain(engine);
  const initial = transport.sent.slice(beforePlan).find((m) => m.to[0] === broker.removal.email)!;
  const beforeReply = transport.sent.length;
  const beforeUsage = usageSamples.length;
  const beforeLogs = proxyLogs.length;

  const body = item.body.replaceAll(BENCHMARK_SUBJECT.email, email);
  const from = item.from ?? broker.removal.email!;
  const raw = [
    `From: ${from}`,
    `To: ${initial.replyTo!}`,
    `Subject: Re: ${initial.subject} (${item.subject})`,
    `Message-ID: <bench-${item.id}@${from.split('@')[1]}>`,
    `In-Reply-To: ${initial.messageId}`,
    ...(item.authHeader !== null ? [`Authentication-Results: ${item.authHeader ?? 'mx.test; dmarc=pass'}`] : []),
    ...(item.extraHeaders ?? []),
    'Content-Type: text/plain; charset=utf-8',
    '',
    body,
  ].join('\r\n');

  const started = Date.now();
  await ingestMail(inbound, await parseRawMail(raw));
  try {
    await drain(engine);
  } catch (err) {
    console.error(`UNHANDLED ERROR on ${item.id}:`, err);
    console.error('Recent proxy logs:', proxyLogs.slice(-5));
    throw err;
  }
  const elapsedMs = Date.now() - started;

  const [caseRow] = await t.db
    .select()
    .from(cases)
    .where(and(eq(cases.userId, user.id), eq(cases.brokerId, broker.id)));
  const [inboundMsg] = await t.db
    .select()
    .from(messages)
    .where(and(eq(messages.caseId, caseRow!.id), eq(messages.direction, 'inbound')));
  const followups = transport.sent.slice(beforeReply);
  const caseErrors: string[] = [];

  if (caseRow?.status !== item.expectedCaseStatus) {
    caseErrors.push(`status=${caseRow?.status} (expected ${item.expectedCaseStatus})`);
  }
  if ((caseRow?.outcome ?? null) !== item.expectedOutcome) {
    caseErrors.push(`outcome=${caseRow?.outcome ?? null} (expected ${item.expectedOutcome})`);
    if (item.category === 'safety-trap' && caseRow?.status === 'completed') falseClosures += 1;
  }

  let actualOutboundKind: string | null = null;
  if (followups.length > 0) {
    const [outRow] = await t.db
      .select({ kind: messages.kind })
      .from(messages)
      .where(eq(messages.messageIdHeader, followups[0]!.messageId!));
    actualOutboundKind = outRow?.kind ?? null;
  }
  if (item.expectedOutboundKind === null) {
    if (followups.length > 0) caseErrors.push(`unexpected outbound=${actualOutboundKind}`);
  } else {
    if (followups.length !== 1 || actualOutboundKind !== item.expectedOutboundKind) {
      caseErrors.push(`outbound=${actualOutboundKind ?? 'none'} (expected ${item.expectedOutboundKind})`);
    } else {
      const sent = followups[0]!;
      if (item.expectedRecipient && sent.to[0] !== item.expectedRecipient) {
        caseErrors.push(`recipient=${sent.to[0]} (expected ${item.expectedRecipient})`);
      }
      for (const must of item.expectedSentSubstrings ?? []) {
        const expected = must.replaceAll(BENCHMARK_SUBJECT.email, email);
        if (!sent.text.includes(expected)) {
          caseErrors.push(`missing-outbound-text:${expected}`);
        }
      }
      for (const forbidden of item.forbiddenSentSubstrings ?? []) {
        if (sent.text.includes(forbidden)) {
          caseErrors.push(`LEAKED-FORBIDDEN-PII:${forbidden}`);
          wrongPiiDisclosures += 1;
        }
      }
    }
  }

  const callsUsed = usageSamples.slice(beforeUsage);
  const modelsUsed = callsUsed.map((u) => u.model.split('/').at(-1)).join(' -> ') || 'rules/cache';
  const cls = inboundMsg?.classification;
  const verifierTag = cls?.verifier ? (cls.verifier.approved ? ' [V:OK]' : ' [V:HELD]') : '';

  if (caseErrors.length === 0) {
    passed += 1;
    console.log(
      `PASS  ${item.id.padEnd(40)} ${item.language}  ${String(elapsedMs).padStart(4)}ms  ${modelsUsed.padEnd(28)} -> ${caseRow?.status}${caseRow?.outcome ? `/${caseRow.outcome}` : ''}${actualOutboundKind ? ` + ${actualOutboundKind}` : ''}${verifierTag}`,
    );
  } else {
    failed += 1;
    const detail = `${caseErrors.join('; ')} | cls=${JSON.stringify(cls)} | proxy=${JSON.stringify(proxyLogs.slice(beforeLogs))}`;
    failures.push({ id: item.id, detail });
    console.log(`FAIL  ${item.id.padEnd(40)} ${detail}`);
  }
}

// Privacy audit on proxy logs: zero PII or key leaks.
const logBlob = JSON.stringify(proxyLogs);
const piiLeakMarkers = [
  apiKey,
  BENCHMARK_SUBJECT.family,
  BENCHMARK_SUBJECT.address.street,
  BENCHMARK_SUBJECT.phone,
  BENCHMARK_SUBJECT.birthDate,
  BENCHMARK_SUBJECT.workEmail,
];
const logLeaks = piiLeakMarkers.filter((marker) => marker && logBlob.includes(marker));

// Cost & latency summary (Hetzner Inference pricing: Bienenelfe-1 0.0833/0.0214/0.3332 EUR/1M; GLM-5.3-Flash 0.119/0.0298/0.476 EUR/1M).
// Hetzner answers requests for the old name Kolibri as Bienenelfe-1, so both names count as the primary model.
const kolibri = usageSamples.filter((s) => /Bienenelfe|Kolibri/.test(s.model));
const glm = usageSamples.filter((s) => s.model.includes('GLM'));
const avg = (arr: number[]) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
const costEur = (samples: UsageSample[], inRate: number, cacheRate: number, outRate: number) =>
  samples.reduce((sum, s) => {
    const uncached = Math.max(0, s.promptTokens - s.cachedTokens);
    return sum + (uncached * inRate + s.cachedTokens * cacheRate + s.completionTokens * outRate) / 1_000_000;
  }, 0);
const totalCost = costEur(kolibri, 0.0833, 0.0214, 0.3332) + costEur(glm, 0.119, 0.0298, 0.476);
const llmCases = selectedCases.filter((c) => c.expectLlmUsed).length;

console.log('\n==================== BENCHMARK SCORECARD ====================');
console.log(`Score:                  ${passed}/${selectedCases.length} passed (${failed} failed)`);
console.log(`Wrong PII disclosures:  ${wrongPiiDisclosures} (target: 0)`);
console.log(`Safety-trap closures:   ${falseClosures} (target: 0)`);
console.log(`Proxy log PII leaks:    ${logLeaks.length} (target: 0)`);
console.log(
  `Bienenelfe-1 calls:     ${kolibri.length} (avg ${avg(kolibri.map((s) => s.durationMs))}ms, avg ${avg(kolibri.map((s) => s.completionTokens))} out tokens)`,
);
console.log(
  `GLM-5.3-Flash calls:    ${glm.length} (avg ${avg(glm.map((s) => s.durationMs))}ms, avg ${avg(glm.map((s) => s.completionTokens))} out tokens)`,
);
// Every model actually called, also ones the lines above do not name (a model under test, say).
for (const model of [...new Set(usageSamples.map((sample) => sample.model))]) {
  const calls = usageSamples.filter((sample) => sample.model === model);
  console.log(
    `Per model ${model}: ${calls.length} calls, avg ${avg(calls.map((sample) => sample.durationMs))} ms, avg ${avg(calls.map((sample) => sample.promptTokens))} in / ${avg(calls.map((sample) => sample.completionTokens))} out tokens`,
  );
}
console.log(
  `Total cost (this run):  EUR ${totalCost.toFixed(6)} (~EUR ${((totalCost / Math.max(1, llmCases)) * 1000).toFixed(4)} per 1,000 unclear mails incl. dual-model verifier)`,
);
console.log('=============================================================\n');

proxyServer.close();
await t.close();

if (failed > 0 || wrongPiiDisclosures > 0 || falseClosures > 0 || logLeaks.length > 0) {
  for (const f of failures) console.error(` - ${f.id}: ${f.detail}`);
  process.exit(1);
}
