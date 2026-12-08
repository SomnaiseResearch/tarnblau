import { DEFAULT_HETZNER_ENDPOINT, DEFAULT_MULTILINGUAL_MODEL, DEFAULT_PRIMARY_MODEL } from '@tarnblau/core';
import { createClassifierProxyServer } from './classifier-proxy.ts';

/**
 * Isolated egress-only classifier proxy container. Holds zero database credentials and zero vault keys; only
 * forwards already-redacted broker replies to a single configured EU inference endpoint (Hetzner Inference by
 * default). Never logs prompts, quotes or API keys.
 */
const port = Number(process.env.PORT || 4005);
const bind = process.env.TB_BIND || '0.0.0.0';
const endpoint = process.env.TB_LLM_ENDPOINT?.trim() || DEFAULT_HETZNER_ENDPOINT;
const apiKey = process.env.TB_LLM_API_KEY?.trim() || '';
const primaryModel = process.env.TB_LLM_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
const multilingualModel =
  process.env.TB_LLM_MODEL_MULTILINGUAL !== undefined
    ? process.env.TB_LLM_MODEL_MULTILINGUAL.trim()
    : DEFAULT_MULTILINGUAL_MODEL;
const verifierModel = process.env.TB_LLM_MODEL_VERIFIER?.trim() || undefined;
const internalToken = process.env.TB_CLASSIFIER_TOKEN?.trim() || undefined;
const timeoutMs = Number(process.env.TB_LLM_TIMEOUT_MS || 45_000);

const server = createClassifierProxyServer({
  endpoint,
  apiKey,
  primaryModel,
  multilingualModel,
  verifierModel,
  internalToken,
  timeoutMs,
  onLog: (entry) => {
    console.log(JSON.stringify({ service: 'classifier-proxy', time: new Date().toISOString(), ...entry }));
  },
});

server.listen(port, bind, () => {
  console.log(
    JSON.stringify({
      service: 'classifier-proxy',
      event: 'started',
      port,
      endpointHost: new URL(endpoint).host,
      primaryModel,
      multilingualModel: multilingualModel || null,
      verifierModel: verifierModel ?? null,
      configured: Boolean(apiKey),
    }),
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
