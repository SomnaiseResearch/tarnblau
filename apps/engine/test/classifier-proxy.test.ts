import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  classifyViaOpenAiEndpoint,
  createClassifierProxyHandler,
  validateEndpointUrl,
} from '../src/classifier-proxy.ts';

async function invoke(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  req: { method: string; url: string; headers?: Record<string, string>; body?: string },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const stream = Readable.from(req.body !== undefined ? [Buffer.from(req.body)] : []);
  const incoming = Object.assign(stream, {
    method: req.method,
    url: req.url,
    headers: req.headers ?? {},
  }) as unknown as IncomingMessage;
  let status = 0;
  let body = '';
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk) body += chunk.toString();
    },
  } as unknown as ServerResponse;
  await handler(incoming, res);
  return { status, json: JSON.parse(body) as Record<string, unknown> };
}

describe('classifier proxy', () => {
  it('routes DE/EN to Bienenelfe-1 and FR to GLM-5.3-Flash with strict json_schema and zero-storage flag', async () => {
    const seen: Array<{ url: string; body: Record<string, unknown>; auth: string | null }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seen.push({
        url: String(input),
        body: parsed,
        auth: new Headers(init?.headers).get('authorization'),
      });
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  label: 'deleted',
                  requestedDetails: [],
                  confidence: 0.96,
                  evidenceQuote: 'Datensatz wurde vollständig bereinigt',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const deResult = await classifyViaOpenAiEndpoint(
      { text: 'Datensatz wurde vollständig bereinigt.', language: 'de', brokerDomain: 'alpha.example' },
      {
        endpoint: 'https://inference.hetzner.com/v1',
        apiKey: 'hetzner-secret-token',
        primaryModel: 'Aleph-Alpha/Bienenelfe-1',
        multilingualModel: 'zai-org/GLM-5.3-Flash',
        timeoutMs: 5000,
        fetchFn: fakeFetch,
      },
    );
    expect(deResult.model).toBe('Aleph-Alpha/Bienenelfe-1');
    expect(seen[0]?.url).toBe('https://inference.hetzner.com/v1/chat/completions');
    expect(seen[0]?.auth).toBe('Bearer hetzner-secret-token');
    expect(seen[0]?.body.store).toBe(false);
    expect(seen[0]?.body.reasoning_effort).toBe('none');
    expect(seen[0]?.body.max_tokens).toBe(4096);
    expect(seen[0]?.body.model).toBe('Aleph-Alpha/Bienenelfe-1');
    expect((seen[0]!.body.response_format as Record<string, unknown>).type).toBe('json_schema');

    const frResult = await classifyViaOpenAiEndpoint(
      { text: 'Vos donnees ont ete supprimees definitivement.', language: 'fr', brokerDomain: 'beta.fr' },
      {
        endpoint: 'https://inference.hetzner.com/v1',
        apiKey: 'hetzner-secret-token',
        primaryModel: 'Aleph-Alpha/Bienenelfe-1',
        multilingualModel: 'zai-org/GLM-5.3-Flash',
        timeoutMs: 5000,
        fetchFn: fakeFetch,
      },
    );
    expect(frResult.model).toBe('zai-org/GLM-5.3-Flash');
    expect(seen[1]?.body.model).toBe('zai-org/GLM-5.3-Flash');
  });

  it('enforces internal bearer auth and second-wall PII rejection without calling upstream or logging prompts', async () => {
    let upstreamCalled = 0;
    const logs: Array<Record<string, string | number | boolean>> = [];
    const handler = createClassifierProxyHandler({
      endpoint: 'https://inference.hetzner.com/v1',
      apiKey: 'hetzner-key',
      internalToken: 'internal-secret',
      fetchFn: async () => {
        upstreamCalled += 1;
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    label: 'acknowledged',
                    requestedDetails: [],
                    confidence: 0.9,
                    evidenceQuote: 'haben wir erhalten und bearbeiten es',
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        );
      },
      onLog: (entry) => logs.push(entry),
    });

    // Health endpoint never exposes API key.
    const health = await invoke(handler, { method: 'GET', url: '/healthz' });
    expect(health.status).toBe(200);
    expect(health.json).toMatchObject({ ok: true, configured: true, endpointHost: 'inference.hetzner.com' });
    expect(JSON.stringify(health.json)).not.toContain('hetzner-key');

    // Missing or wrong bearer token is rejected.
    const unauth = await invoke(handler, {
      method: 'POST',
      url: '/classify',
      body: JSON.stringify({ text: 'Clean redacted message text', language: 'de', brokerDomain: 'alpha.example' }),
    });
    expect(unauth.status).toBe(401);

    // Unredacted PII (email, URL, IBAN, TB reference) is blocked at Wall 2 with zero upstream calls.
    const leaked = await invoke(handler, {
      method: 'POST',
      url: '/classify',
      headers: { authorization: 'Bearer internal-secret' },
      body: JSON.stringify({
        text: 'Hallo erika@example.org, bitte klicken Sie https://portal.example/confirm für TB-A2B3-C4D5.',
        language: 'de',
        brokerDomain: 'alpha.example',
      }),
    });
    expect(leaked.status).toBe(400);
    expect(leaked.json.error).toBe('unredacted-pii');
    expect(leaked.json.findings).toEqual(expect.arrayContaining(['raw-email', 'raw-url', 'raw-reference']));
    expect(upstreamCalled).toBe(0);

    // Clean redacted payload succeeds and logs metadata only.
    const ok = await invoke(handler, {
      method: 'POST',
      url: '/classify',
      headers: { authorization: 'Bearer internal-secret' },
      body: JSON.stringify({
        text: 'Hallo [PERSON_NAME], Ihr Anliegen haben wir erhalten und bearbeiten es.',
        language: 'de',
        brokerDomain: 'alpha.example',
      }),
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ label: 'acknowledged', model: 'Aleph-Alpha/Bienenelfe-1' });
    expect(upstreamCalled).toBe(1);
    expect(JSON.stringify(logs)).not.toContain('erika@example.org');
    expect(JSON.stringify(logs)).not.toContain('haben wir erhalten');
    expect(JSON.stringify(logs)).not.toContain('hetzner-key');
  });

  it('rejects non-HTTPS remote endpoints while permitting local self-hosted inference hosts', () => {
    expect(validateEndpointUrl('https://inference.hetzner.com/v1/')).toBe('https://inference.hetzner.com/v1');
    expect(validateEndpointUrl('http://localhost:8080/v1')).toBe('http://localhost:8080/v1');
    expect(validateEndpointUrl('http://llama:8080/v1')).toBe('http://llama:8080/v1');
    expect(() => validateEndpointUrl('http://inference.hetzner.com/v1')).toThrow(/https:\/\//);
  });

  it('serves /verify with complementary cross-model pairing and enforces Wall 2 PII rejection', async () => {
    const modelsSeen: string[] = [];
    const handler = createClassifierProxyHandler({
      endpoint: 'https://inference.hetzner.com/v1',
      apiKey: 'hetzner-key',
      internalToken: 'internal-secret',
      fetchFn: async (_input, init) => {
        const parsed = JSON.parse(String(init?.body)) as { model: string };
        modelsSeen.push(parsed.model);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    approved: true,
                    label: 'unknown',
                    requestedDetails: ['address'],
                    redirectEmailIndex: 0,
                    confidence: 0.95,
                    rationale: 'Broker explicitly asked for postal address only.',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    const piiBlocked = await invoke(handler, {
      method: 'POST',
      url: '/verify',
      headers: { authorization: 'Bearer internal-secret' },
      body: JSON.stringify({
        text: 'Hallo max@example.org, bitte senden Sie Ihre Postanschrift.',
        language: 'de',
        brokerDomain: 'alpha.example',
        prediction: {
          label: 'unknown',
          requestedDetails: ['address'],
          confidence: 0.94,
          evidenceQuote: 'senden Sie Ihre Postanschrift',
          model: 'Aleph-Alpha/Bienenelfe-1',
        },
      }),
    });
    expect(piiBlocked.status).toBe(400);
    expect(piiBlocked.json.error).toBe('unredacted-pii');
    expect(modelsSeen).toHaveLength(0);

    const verified = await invoke(handler, {
      method: 'POST',
      url: '/verify',
      headers: { authorization: 'Bearer internal-secret' },
      body: JSON.stringify({
        text: 'Hallo [PERSON_NAME], bitte senden Sie Ihre Postanschrift zur Zuordnung.',
        language: 'de',
        brokerDomain: 'alpha.example',
        prediction: {
          label: 'unknown',
          requestedDetails: ['address'],
          confidence: 0.94,
          evidenceQuote: 'senden Sie Ihre Postanschrift zur Zuordnung',
          model: 'Aleph-Alpha/Bienenelfe-1',
        },
        plannedAction: 'Send verified postal address',
      }),
    });
    expect(verified.status).toBe(200);
    expect(verified.json).toMatchObject({
      approved: true,
      label: 'unknown',
      requestedDetails: ['address'],
      model: 'zai-org/GLM-5.3-Flash',
    });
    expect(modelsSeen).toEqual(['zai-org/GLM-5.3-Flash']);
  });
});
