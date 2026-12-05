import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { createServer } from 'node:net';
import { z } from 'zod';
import { required } from './sql.ts';

export interface HttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

interface HttpRequestOptions {
  method?: string;
  headers?: OutgoingHttpHeaders;
  body?: unknown;
}

export async function availablePort(): Promise<number> {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string', 'Expected a loopback listener address.');
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

export function requestHttp(address: string | URL, {
  method = 'GET', headers = {}, body,
}: HttpRequestOptions = {}): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = request(address, { method, headers }, (response) => {
      const { statusCode, headers: responseHeaders } = response;
      if (statusCode === undefined) {
        response.resume();
        reject(new Error('HTTP response omitted its status.'));
        return;
      }
      response.setEncoding('utf8');
      let text = '';
      response.on('data', (chunk: string) => { text += chunk; });
      response.on('end', () => resolve({ status: statusCode, headers: responseHeaders, body: text }));
      response.on('error', reject);
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

export function responseHeader(headers: IncomingHttpHeaders | Headers, name: string): string {
  const value = headers instanceof Headers ? headers.get(name) : headers[name.toLowerCase()];
  assert.ok(typeof value === 'string', 'Expected a single HTTP header: ' + name);
  return value;
}

export function firstCookie(headers: IncomingHttpHeaders | Headers): string {
  const cookies = headers instanceof Headers ? headers.getSetCookie() : headers['set-cookie'];
  const [cookie] = required(cookies?.[0], 'Expected a Set-Cookie header.').split(';', 1);
  assert.ok(cookie, 'Expected a cookie in the Set-Cookie header.');
  return cookie;
}

export function parseJson<T extends z.ZodType>(body: string, schema: T): z.output<T> {
  const value: unknown = JSON.parse(body);
  return schema.parse(value);
}

export async function responseJson<T extends z.ZodType>(response: Response, schema: T): Promise<z.output<T>> {
  const value: unknown = await response.json();
  return schema.parse(value);
}

export const caseSummary = z.object({ broker: z.string(), id: z.string(), status: z.string() });
