import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { simpleParser } from 'mailparser';
import nodemailer, { type Transporter } from 'nodemailer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  memoryTransport,
  type OutboundMessage,
  resendTransport,
  smtpTransport,
  transportFromEnv,
} from '../src/index.ts';

const html = '<!DOCTYPE html><html lang="en"><body><p>Hello <b>Mika</b></p></body></html>';
const message: OutboundMessage = {
  from: { name: 'Tarnblau\r\nBcc: attacker@example.org', address: 'hello@tarnblau.example' },
  to: ['mika@example.org'],
  subject: 'Your code\r\nBcc: attacker@example.org',
  text: 'Hello Mika',
  html,
  messageId: '<m1@tarnblau.example>',
  headers: { 'Auto-Submitted': 'auto-generated\r\nBcc: attacker@example.org' },
  idempotencyKey: 'm1',
};

/** SMTP transport over a nodemailer stream transport that keeps the raw message. */
function capturingSmtp() {
  const stream = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
  const raw: Buffer[] = [];
  const spy = {
    async sendMail(options: Parameters<typeof stream.sendMail>[0]) {
      const info = await stream.sendMail(options);
      raw.push(info.message as Buffer);
      return info;
    },
  } as unknown as Transporter;
  return { transport: smtpTransport(spy), raw };
}

describe('smtp transport', () => {
  it('sends the HTML part next to the text part', async () => {
    const { transport, raw } = capturingSmtp();
    await transport.send(message);
    const parsed = await simpleParser(raw[0]!);
    expect(parsed.text?.trim()).toBe('Hello Mika');
    expect(parsed.html).toContain('<p>Hello <b>Mika</b></p>');
    expect(raw[0]!.toString()).toMatch(/multipart\/alternative/);
  });

  it('cannot be tricked into extra headers by line breaks', async () => {
    const { transport, raw } = capturingSmtp();
    await transport.send(message);
    const source = raw[0]!.toString();
    expect(source).not.toMatch(/^bcc:/im);
    const parsed = await simpleParser(raw[0]!);
    expect(parsed.bcc).toBeUndefined();
    expect(parsed.subject).toBe('Your code Bcc: attacker@example.org');
    expect(parsed.headers.get('auto-submitted')).toBe('auto-generated Bcc: attacker@example.org');
  });

  it('keeps sending text-only messages unchanged', async () => {
    const { transport, raw } = capturingSmtp();
    await transport.send({ ...message, html: undefined });
    const parsed = await simpleParser(raw[0]!);
    expect(parsed.html).toBe(false);
    expect(raw[0]!.toString()).not.toMatch(/text\/html/);
  });
});

describe('resend transport', () => {
  const bodies: Array<Record<string, unknown>> = [];
  let base = '';
  const server = createServer((request, response) => {
    let data = '';
    request.on('data', (chunk) => {
      data += chunk;
    });
    request.on('end', () => {
      bodies.push(JSON.parse(data));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ id: `re-${bodies.length}` }));
    });
  });
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('sends html and text and strips line breaks from headers', async () => {
    const result = await resendTransport('test-key', base).send(message);
    expect(result).toEqual({ provider: 'resend', providerId: 're-1' });
    const body = bodies[0]!;
    expect(body.html).toBe(html);
    expect(body.text).toBe('Hello Mika');
    expect(body.subject).toBe('Your code Bcc: attacker@example.org');
    expect(body.from).toBe('"Tarnblau Bcc: attacker@example.org" <hello@tarnblau.example>');
    expect((body.headers as Record<string, string>)['Auto-Submitted']).toBe('auto-generated Bcc: attacker@example.org');
  });

  it('leaves html out for text-only messages', async () => {
    await resendTransport('test-key', base).send({ ...message, html: undefined });
    expect(bodies.at(-1)).not.toHaveProperty('html');
  });
});

describe('memory transport', () => {
  it('keeps the html part', async () => {
    const transport = memoryTransport();
    await transport.send(message);
    expect(transport.sent[0]?.html).toBe(html);
  });
});

describe('transport from the environment', () => {
  it('reads the TB_ settings', () => {
    expect(transportFromEnv({ TB_MAIL_TRANSPORT: 'memory' })).toBeTruthy();
    expect(() => transportFromEnv({})).toThrow('TB_SMTP_URL is not set');
    expect(() => transportFromEnv({ TB_MAIL_TRANSPORT: 'resend' })).toThrow('TB_RESEND_API_KEY is not set');
  });
});
