import assert from 'node:assert/strict';
import { requestHttp } from './http.ts';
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
