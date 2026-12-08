import {
  type DetectedLanguage,
  type ModelPrediction,
  parseModelPrediction,
  parseVerifierDecision,
  type VerifierDecision,
} from '@tarnblau/core';
import type { Logger } from '@tarnblau/platform';

export interface ClassifyModelRequest {
  text: string;
  language: DetectedLanguage;
  brokerDomain: string;
}

export interface VerifyModelRequest {
  text: string;
  language: DetectedLanguage;
  brokerDomain: string;
  prediction: ModelPrediction;
  plannedAction: string;
}

/**
 * Thrown on transient classifier-proxy or upstream errors (HTTP 429/502/503/504, timeout, network blip) so the
 * Postgres job queue can retry with backoff before falling back to operator review.
 */
export class ClassifierTransientError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ClassifierTransientError';
    this.status = status;
  }
}

export interface ReplyModelClassifier {
  classify(request: ClassifyModelRequest): Promise<ModelPrediction | null>;
  verify?(request: VerifyModelRequest): Promise<VerifierDecision | null>;
}

const TRANSIENT_STATUS = new Set([429, 502, 503, 504]);

/**
 * Talks solely to the isolated internal classifier-proxy over the `classifier` network. Distinguishes transient
 * upstream blips (429/502/503/504/network) so the queue can retry cleanly, while failing closed on schema/4xx errors.
 */
export function createHttpClassifier(options: {
  url: string;
  token?: string;
  timeoutMs?: number;
  logger?: Logger;
  fetchFn?: typeof fetch;
}): ReplyModelClassifier {
  const base = options.url.replace(/\/+$/, '');
  const classifyUrl = `${base}/classify`;
  const verifyUrl = `${base}/verify`;
  const timeoutMs = options.timeoutMs ?? 45_000;
  const fetchFn = options.fetchFn ?? fetch;

  const post = async (url: string, body: unknown, kind: 'classify' | 'verify') => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'network-error';
      options.logger?.warn(`model ${kind} proxy unavailable`, { error: msg });
      throw new ClassifierTransientError(`${kind}-network:${msg}`);
    }
    if (TRANSIENT_STATUS.has(response.status)) {
      options.logger?.warn(`model ${kind} proxy transient status`, { status: response.status });
      throw new ClassifierTransientError(`${kind}-http-${response.status}`, response.status);
    }
    if (!response.ok) {
      options.logger?.warn(`model ${kind} proxy returned non-2xx`, { status: response.status });
      return null;
    }
    return (await response.json()) as { model?: unknown } & Record<string, unknown>;
  };

  return {
    async classify(request) {
      const payload = await post(classifyUrl, request, 'classify');
      if (!payload) return null;
      const model = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : 'unknown-model';
      return parseModelPrediction(payload, model);
    },
    async verify(request) {
      const payload = await post(verifyUrl, request, 'verify');
      if (!payload) return null;
      const model = typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : 'unknown-model';
      return parseVerifierDecision(payload, model);
    },
  };
}
