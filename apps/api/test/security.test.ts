import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { type ApiDeps, type ApiEnv, ApiError } from '../src/context.ts';
import { sameOrigin } from '../src/security.ts';

/** A minimal app with only the origin check, configured with the given origins. */
function appWith(config: { TB_PUBLIC_ORIGIN: string; TB_APP_ORIGIN?: string }) {
  const app = new Hono<ApiEnv>();
  app.use('*', async (c, next) => {
    c.set('deps', { config } as unknown as ApiDeps);
    await next();
  });
  app.use('*', sameOrigin);
  app.post('/write', (c) => c.json({ ok: true }));
  app.onError((error, c) =>
    error instanceof ApiError ? c.json({ error: error.code }, error.status) : c.text('', 500),
  );
  return app;
}

const post = (app: Hono<ApiEnv>, origin: string) =>
  app.request('/write', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: '{}' });

describe('origin check for writes', () => {
  it('accepts the website and, when set, the app host, and nothing else', async () => {
    const split = appWith({
      TB_PUBLIC_ORIGIN: 'https://tarnblau.example',
      TB_APP_ORIGIN: 'https://app.tarnblau.example',
    });
    expect((await post(split, 'https://tarnblau.example')).status).toBe(200);
    expect((await post(split, 'https://app.tarnblau.example')).status).toBe(200);
    expect((await post(split, 'https://evil.example')).status).toBe(403);
    expect((await post(split, 'https://other.tarnblau.example')).status).toBe(403);
  });

  it('accepts only the website without an app host', async () => {
    const single = appWith({ TB_PUBLIC_ORIGIN: 'https://tarnblau.example/' });
    expect((await post(single, 'https://tarnblau.example')).status).toBe(200);
    expect((await post(single, 'https://app.tarnblau.example')).status).toBe(403);
  });
});
