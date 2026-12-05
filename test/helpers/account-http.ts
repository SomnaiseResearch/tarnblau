import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { availablePort, requestHttp } from './http.ts';
import type { HttpResponse } from './http.ts';
import { required } from './sql.ts';

export type AccountApiCall = (
  path: string, body?: unknown, cookie?: string, host?: string, source?: string,
) => Promise<HttpResponse>;

export function accountApiCall(origin: string, defaultHost: string, defaultSource: string): AccountApiCall {
  return (path, body, cookie = '', host = defaultHost, source = defaultSource) =>
    requestHttp(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Host: host, Origin: source, Cookie: cookie, 'Content-Type': 'application/json' },
      body,
    });
}

export function namedCookie(headers: readonly string[], name: string) {
  return required(headers.find((header) => header.startsWith(name + '=')), 'Expected cookie ' + name).split(';')[0];
}

export function cookies(response: HttpResponse) {
  return required(response.headers['set-cookie'], 'Expected Set-Cookie');
}

type MailRequest = Omit<RequestInit, 'headers' | 'body'> & { headers: Headers; body: string };

export function mailFetch(handler: (target: Parameters<typeof fetch>[0], input: MailRequest) => Response | Promise<Response>): typeof fetch {
  return async (target, input) => {
    assert.ok(typeof input?.body === 'string', 'Expected a JSON request body');
    return handler(target, { ...input, body: input.body, headers: new Headers(input.headers) });
  };
}

export const publicHost = 'privacy-verification.example.invalid';
const publicOrigin = 'https://' + publicHost;

export async function spawnApi(run: (call: AccountApiCall, origin: string) => Promise<void>, overrides: NodeJS.ProcessEnv = {}) {
  const port = await availablePort();
  const origin = 'http://127.0.0.1:' + port;
  const env = { ...process.env, PORT: String(port), PRIVACY_PUBLIC_ORIGIN: publicOrigin, ...overrides };
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../services/api.ts', import.meta.url))], {
    env,
    stdio: 'ignore',
  });
  const ended = once(child, 'exit');
  const call = accountApiCall(origin, publicHost, publicOrigin);
  try {
    let ready;
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        ready = (await call('/api/auth/session')).status === 200;
      } catch {}
      if (ready) break;
      await delay(50);
    }
    assert.ok(ready);
    await run(call, origin);
  } finally {
    child.kill('SIGTERM');
    await ended;
  }
}
