import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  CLASSIFIER_JSON_SCHEMA,
  CLASSIFIER_SYSTEM_PROMPT,
  DEFAULT_HETZNER_ENDPOINT,
  DEFAULT_MULTILINGUAL_MODEL,
  DEFAULT_PRIMARY_MODEL,
  type DetectedLanguage,
  describePlannedAction,
  findUnredactedPii,
  type ModelPrediction,
  parseModelPrediction,
  parseVerifierDecision,
  selectClassifierModel,
  selectVerifierModel,
  VERIFIER_JSON_SCHEMA,
  VERIFIER_SYSTEM_PROMPT,
  type VerifierDecision,
} from '@tarnblau/core';

export interface ClassifierProxyOptions {
  /** Base URL of the OpenAI-compatible EU inference endpoint (default: https://inference.hetzner.com/v1). */
  endpoint?: string;
  /** API key for the inference endpoint (e.g. Hetzner Inference token). */
  apiKey: string;
  /** Primary model for DE/EN replies (default: Aleph-Alpha/Bienenelfe-1). */
  primaryModel?: string;
  /** Optional multilingual fallback model on the same endpoint for FR/ES/IT/NL/PL (default: zai-org/GLM-5.3-Flash). */
  multilingualModel?: string;
  /** Optional explicit second-instance verifier model; when unset, automatically pairs the complementary model family. */
  verifierModel?: string;
  /** Optional shared bearer token required from the engine container on the internal classifier network. */
  internalToken?: string;
  /** Upstream request timeout in milliseconds. */
  timeoutMs?: number;
  /** Injectable fetch implementation for tests. */
  fetchFn?: typeof fetch;
  /** Minimal privacy-safe logger that only receives metadata (never prompts, quotes or keys). */
  onLog?: (entry: Record<string, string | number | boolean>) => void;
}

const MAX_BODY_BYTES = 16 * 1024;
const ALLOWED_LANGUAGES = new Set<DetectedLanguage>(['de', 'en', 'fr', 'es', 'it', 'nl', 'pl', 'other']);

function safeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > maxBytes) throw new Error('body-too-large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function extractJsonText(content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith('```')) {
    const firstNewline = trimmed.indexOf('\n');
    const lastFence = trimmed.lastIndexOf('```');
    if (firstNewline > 0 && lastFence > firstNewline) {
      return trimmed.slice(firstNewline + 1, lastFence).trim();
    }
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) return trimmed.slice(start, end + 1);
  return trimmed;
}

export function validateEndpointUrl(raw: string): string {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  const isLocal =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || !host.includes('.') || host.endsWith('.internal');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error(`TB_LLM_ENDPOINT must use https:// for remote hosts (got ${url.protocol}//${url.hostname})`);
  }
  return raw.replace(/\/+$/, '');
}

async function callOpenAiJson(
  params: {
    model: string;
    systemPrompt: string;
    userContent: string;
    jsonSchema: Record<string, unknown>;
  },
  options: Required<Pick<ClassifierProxyOptions, 'endpoint' | 'apiKey' | 'timeoutMs' | 'fetchFn'>>,
): Promise<unknown> {
  const url = `${options.endpoint}/chat/completions`;
  const send = async (payloadOptions: { responseFormat: Record<string, unknown>; includeReasoningEffort: boolean }) =>
    options.fetchFn(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: params.model,
        temperature: 0,
        max_tokens: 4096,
        ...(payloadOptions.includeReasoningEffort ? { reasoning_effort: 'none' } : {}),
        store: false,
        response_format: payloadOptions.responseFormat,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userContent },
        ],
      }),
      signal: AbortSignal.timeout(options.timeoutMs),
    });

  let responseFormat: Record<string, unknown> = { type: 'json_schema', json_schema: params.jsonSchema };
  let includeReasoningEffort = true;
  let response = await send({ responseFormat, includeReasoningEffort });
  if (response.status === 400) {
    const errText = await response.text().catch(() => '');
    const dropReasoning = /reasoning_effort/i.test(errText);
    const dropSchema = /response_format|json_schema/i.test(errText);
    if (dropReasoning || dropSchema) {
      if (dropReasoning) includeReasoningEffort = false;
      if (dropSchema) responseFormat = { type: 'json_object' };
      response = await send({ responseFormat, includeReasoningEffort });
    } else {
      throw new Error('upstream-http-400');
    }
  }
  if (!response.ok) {
    throw new Error(`upstream-http-${response.status}`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('upstream-empty-content');
  }
  try {
    return JSON.parse(extractJsonText(content));
  } catch {
    throw new Error('upstream-invalid-json');
  }
}

/**
 * Calls an OpenAI-compatible inference endpoint (Hetzner Inference by default) with strict json_schema output,
 * zero-storage hints and automatic language-based model selection.
 */
export async function classifyViaOpenAiEndpoint(
  input: { text: string; language: DetectedLanguage; brokerDomain: string },
  options: Required<Pick<ClassifierProxyOptions, 'endpoint' | 'apiKey' | 'primaryModel' | 'timeoutMs' | 'fetchFn'>> & {
    multilingualModel?: string;
  },
): Promise<ModelPrediction> {
  const model = selectClassifierModel(input.language, options.primaryModel, options.multilingualModel);
  const userContent = `Broker domain: ${input.brokerDomain}\n\nRedacted broker reply:\n${input.text}`;
  const parsedJson = await callOpenAiJson(
    {
      model,
      systemPrompt: CLASSIFIER_SYSTEM_PROMPT,
      userContent,
      jsonSchema: CLASSIFIER_JSON_SCHEMA,
    },
    options,
  );
  const prediction = parseModelPrediction(parsedJson, model);
  if (!prediction) throw new Error('upstream-invalid-schema');
  return prediction;
}

/**
 * Runs an independent second-instance cross-model verification pass on a proposed classification before executing an
 * automated action (sending PII, sending a legal pushback, redirecting, or closing a case).
 */
export async function verifyViaOpenAiEndpoint(
  input: {
    text: string;
    language: DetectedLanguage;
    brokerDomain: string;
    prediction: ModelPrediction;
    plannedAction?: string;
  },
  options: Required<Pick<ClassifierProxyOptions, 'endpoint' | 'apiKey' | 'primaryModel' | 'timeoutMs' | 'fetchFn'>> & {
    multilingualModel?: string;
    verifierModel?: string;
  },
): Promise<VerifierDecision> {
  const model = selectVerifierModel(input.language, input.prediction.model, {
    verifierModel: options.verifierModel,
    primaryModel: options.primaryModel,
    multilingualModel: options.multilingualModel,
  });
  const action = input.plannedAction?.trim() || describePlannedAction(input.prediction);
  const userContent = [
    `Broker domain: ${input.brokerDomain}`,
    `Proposed classification by ${input.prediction.model}: ${JSON.stringify({
      label: input.prediction.label,
      requestedDetails: input.prediction.requestedDetails,
      redirectEmailIndex: input.prediction.redirectEmailIndex ?? 0,
      confidence: input.prediction.confidence,
    })}`,
    `Planned automated action: ${action}`,
    '',
    'Redacted broker reply:',
    input.text,
  ].join('\n');
  const parsedJson = await callOpenAiJson(
    {
      model,
      systemPrompt: VERIFIER_SYSTEM_PROMPT,
      userContent,
      jsonSchema: VERIFIER_JSON_SCHEMA,
    },
    options,
  );
  const decision = parseVerifierDecision(parsedJson, model);
  if (!decision) throw new Error('upstream-invalid-verifier-schema');
  return decision;
}

/**
 * Isolated HTTP proxy between the air-gapped engine and a single configured EU inference endpoint. Holds neither
 * database credentials nor vault keys, enforces a second PII redaction check before anything leaves the host and
 * never logs prompt content or API keys.
 */
export function createClassifierProxyHandler(options: ClassifierProxyOptions) {
  const endpoint = validateEndpointUrl(options.endpoint ?? DEFAULT_HETZNER_ENDPOINT);
  const endpointHost = new URL(endpoint).host;
  const primaryModel = options.primaryModel?.trim() || DEFAULT_PRIMARY_MODEL;
  const multilingualModel =
    options.multilingualModel === undefined ? DEFAULT_MULTILINGUAL_MODEL : options.multilingualModel.trim();
  const verifierModel = options.verifierModel?.trim() || undefined;
  const timeoutMs = options.timeoutMs ?? 45_000;
  const fetchFn = options.fetchFn ?? fetch;
  const log = options.onLog ?? (() => undefined);

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const path = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && path === '/healthz') {
      sendJson(res, 200, {
        ok: true,
        configured: Boolean(options.apiKey.trim()),
        endpointHost,
        primaryModel,
        multilingualModel: multilingualModel || null,
        verifierModel: verifierModel ?? null,
      });
      return;
    }

    if (req.method !== 'POST' || (path !== '/classify' && path !== '/verify')) {
      sendJson(res, 404, { error: 'not-found' });
      return;
    }

    if (options.internalToken) {
      const header = req.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token || !safeTokenMatch(token, options.internalToken)) {
        sendJson(res, 401, { error: 'unauthorized' });
        return;
      }
    }

    if (!options.apiKey.trim()) {
      sendJson(res, 503, { error: 'classifier-unconfigured' });
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readBody(req, MAX_BODY_BYTES);
    } catch {
      sendJson(res, 413, { error: 'payload-too-large' });
      return;
    }

    let body: {
      text?: unknown;
      language?: unknown;
      brokerDomain?: unknown;
      prediction?: unknown;
      plannedAction?: unknown;
    };
    try {
      body = JSON.parse(rawBody) as typeof body;
    } catch {
      sendJson(res, 400, { error: 'invalid-json' });
      return;
    }

    if (typeof body.text !== 'string' || body.text.trim().length < 10) {
      sendJson(res, 400, { error: 'invalid-text' });
      return;
    }
    const language: DetectedLanguage =
      typeof body.language === 'string' && ALLOWED_LANGUAGES.has(body.language as DetectedLanguage)
        ? (body.language as DetectedLanguage)
        : 'other';
    const brokerDomain =
      typeof body.brokerDomain === 'string' && /^[a-z0-9.-]{1,120}$/i.test(body.brokerDomain.trim())
        ? body.brokerDomain.trim().toLowerCase()
        : 'unknown';

    // Second-wall PII defense: reject any unredacted email, URL, Tarnblau reference or IBAN before egress.
    const findings = findUnredactedPii(body.text);
    if (findings.length) {
      log({ event: 'classifier.rejected_pii', path, count: findings.length, language });
      sendJson(res, 400, { error: 'unredacted-pii', findings });
      return;
    }

    const started = Date.now();
    if (path === '/verify') {
      const rawPred = body.prediction as { model?: unknown } | undefined;
      const predModel =
        rawPred && typeof rawPred === 'object' && typeof rawPred.model === 'string' && rawPred.model.trim()
          ? rawPred.model.trim()
          : primaryModel;
      const prediction = parseModelPrediction(body.prediction, predModel);
      if (!prediction) {
        sendJson(res, 400, { error: 'invalid-prediction' });
        return;
      }
      const plannedAction =
        typeof body.plannedAction === 'string' ? body.plannedAction.trim().slice(0, 300) : undefined;
      if (plannedAction && findUnredactedPii(plannedAction).length) {
        log({ event: 'verifier.rejected_pii', language });
        sendJson(res, 400, { error: 'unredacted-pii' });
        return;
      }
      try {
        const decision = await verifyViaOpenAiEndpoint(
          { text: body.text, language, brokerDomain, prediction, plannedAction },
          {
            endpoint,
            apiKey: options.apiKey,
            primaryModel,
            multilingualModel,
            verifierModel,
            timeoutMs,
            fetchFn,
          },
        );
        log({
          event: 'verifier.ok',
          model: decision.model,
          language,
          approved: decision.approved,
          label: decision.label,
          confidence: decision.confidence,
          durationMs: Date.now() - started,
        });
        sendJson(res, 200, decision);
      } catch (error) {
        const code = error instanceof Error ? error.message : 'upstream-error';
        log({ event: 'verifier.error', language, error: code, durationMs: Date.now() - started });
        sendJson(res, 502, { error: 'upstream-failed', code });
      }
      return;
    }

    try {
      const prediction = await classifyViaOpenAiEndpoint(
        { text: body.text, language, brokerDomain },
        {
          endpoint,
          apiKey: options.apiKey,
          primaryModel,
          multilingualModel,
          timeoutMs,
          fetchFn,
        },
      );
      log({
        event: 'classifier.ok',
        model: prediction.model,
        language,
        label: prediction.label,
        confidence: prediction.confidence,
        durationMs: Date.now() - started,
      });
      sendJson(res, 200, prediction);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'upstream-error';
      log({ event: 'classifier.error', language, error: code, durationMs: Date.now() - started });
      sendJson(res, 502, { error: 'upstream-failed', code });
    }
  };
}

export function createClassifierProxyServer(options: ClassifierProxyOptions): Server {
  return createServer(createClassifierProxyHandler(options));
}
