import { type DetectedLanguage, type ModelPrediction, parseModelPrediction } from '@tarnblau/core';
import type { Logger } from '@tarnblau/platform';

export interface ClassifyModelRequest {
  text: string;
  language: DetectedLanguage;
  brokerDomain: string;
}

export interface ReplyModelClassifier {
  classify(request: ClassifyModelRequest): Promise<ModelPrediction | null>;
}

/**
 * Talks solely to the isolated internal classifier-proxy over the `classifier` network. Fails closed (returns null)
 * on any timeout, spend cap (HTTP 429) or error so broker replies fall back safely to operator review.
 */
export function createHttpClassifier(options: {
  url: string;
  token?: string;
  timeoutMs?: number;
  logger?: Logger;
  fetchFn?: typeof fetch;
}): ReplyModelClassifier {
  const endpoint = `${options.url.replace(/\/+$/, '')}/classify`;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const fetchFn = options.fetchFn ?? fetch;

  return {
    async classify(request) {
      try {
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (options.token) headers.authorization = `Bearer ${options.token}`;
        const response = await fetchFn(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          options.logger?.warn('model classifier proxy returned non-2xx', { status: response.status });
          return null;
        }
        const payload = (await response.json()) as { model?: unknown } & Record<string, unknown>;
        const model =
          typeof payload.model === 'string' && payload.model.trim() ? payload.model.trim() : 'unknown-model';
        return parseModelPrediction(payload, model);
      } catch (error) {
        options.logger?.warn('model classifier proxy unavailable', {
          error: error instanceof Error ? error.message : 'unknown-error',
        });
        return null;
      }
    },
  };
}
