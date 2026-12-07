import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  fromResendReceived,
  htmlToText,
  memoryTransport,
  parseRawMail,
  replyAddress,
  replyTokenFrom,
  signRelayBody,
  verifyRelaySignature,
  verifySvix,
} from '../src/index.ts';

const raw = [
  'From: Privacy Team <privacy@broker.example>',
  'To: r-abcdefghijklmnopqrst@in.vergissmich.example',
  'Subject: Re: Erasure request · FM-ABCD-EFGH',
  'Message-ID: <reply-1@broker.example>',
  'In-Reply-To: <req-1@vergissmich.example>',
  'References: <req-1@vergissmich.example>',
  'Authentication-Results: mx.example; dkim=pass header.d=broker.example; spf=pass; dmarc=pass',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Your data has been deleted.',
  '',
].join('\r\n');

describe('inbound parsing', () => {
  it('parses raw mail with threading and authentication results', async () => {
    const mail = await parseRawMail(raw);
    expect(mail.from).toBe('privacy@broker.example');
    expect(mail.to).toEqual(['r-abcdefghijklmnopqrst@in.vergissmich.example']);
    expect(mail.inReplyTo).toBe('<req-1@vergissmich.example>');
    expect(mail.references).toEqual(['<req-1@vergissmich.example>']);
    expect(mail.text).toBe('Your data has been deleted.');
    expect(mail.authentication).toEqual({ dkim: 'pass', dmarc: 'pass', spf: 'pass' });
    expect(replyTokenFrom(mail.to, 'in.vergissmich.example')).toBe('abcdefghijklmnopqrst');
    expect(replyTokenFrom(mail.to, 'other.example')).toBeNull();
    expect(replyAddress('abcdefghijklmnopqrst', 'in.vergissmich.example')).toBe(mail.to[0]);
  });

  it('decodes character references once and never throws on bad ones', () => {
    expect(htmlToText('&amp;lt;b&amp;gt; &#x41;&#66; &#1114112; &#55296; &#99999999; &unknown; &quot;ok&quot;')).toBe(
      '&lt;b&gt; AB \uFFFD \uFFFD &#99999999; &unknown; "ok"',
    );
    expect(htmlToText('<!-- <p>hidden</p> --><style>p{}</style><div>Kept</div><style>no end')).toBe('Kept\nno end');
    expect(htmlToText('<td>a</td><td>b</td><tr></tr>Line   \n\n\n\nNext')).toBe('a b\nLine\n\nNext');
  });

  it('converts crafted markup in linear time', () => {
    const crafted = ['<head'.repeat(40_000), '<'.repeat(200_000), '<script>'.repeat(40_000), '&#'.repeat(50_000)];
    for (const html of crafted) {
      const started = performance.now();
      htmlToText(html);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });

  it('reads delivery status notifications about our own messages', async () => {
    const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
    expect((await parseRawMail(fixture('dsn-postfix-failed.eml'))).delivery).toEqual({
      action: 'failed',
      status: '5.1.1',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ab@letters.forgetme.test>',
    });
    expect((await parseRawMail(fixture('dsn-gmail-delayed.eml'))).delivery).toEqual({
      action: 'delayed',
      status: '4.4.1',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ac@letters.forgetme.test>',
    });
    expect((await parseRawMail(fixture('dsn-exchange-failed.eml'))).delivery).toEqual({
      action: 'failed',
      status: '5.1.10',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ad@letters.forgetme.test>',
    });
    expect((await parseRawMail(raw)).delivery).toBeNull();
  });

  it('converts HTML bodies and Resend JSON', () => {
    expect(htmlToText('<p>Hello&nbsp;there</p><script>x()</script><br>Done &amp; dusted')).toBe(
      'Hello there\n\nDone & dusted',
    );
    const mail = fromResendReceived({
      object: 'email',
      from: 'Privacy <privacy@broker.example>',
      to: ['r-abcdefghijklmnopqrst@in.vergissmich.example'],
      subject: 'Re: x',
      text: null,
      html: '<div>No data found</div>',
      headers: { 'In-Reply-To': '<req-1@vergissmich.example>' },
      authentication: { dkim: 'pass', dmarc: 'pass' },
      attachments: [],
    });
    expect(mail.from).toBe('privacy@broker.example');
    expect(mail.text).toBe('No data found');
    expect(mail.inReplyTo).toBe('<req-1@vergissmich.example>');
    expect(mail.authentication.dmarc).toBe('pass');
  });
});

describe('webhook signatures', () => {
  it('verifies Svix signatures within the time window', () => {
    const key = Buffer.alloc(24, 1);
    const secret = `whsec_${key.toString('base64')}`;
    const now = 1_765_000_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const body = '{"type":"email.delivered"}';
    const signature = createHmac('sha256', key).update(`msg_1.${timestamp}.${body}`).digest('base64');
    const headers = { 'svix-id': 'msg_1', 'svix-timestamp': timestamp, 'svix-signature': `v1,bad v1,${signature}` };
    expect(verifySvix(secret, headers, body, now)).toBe(true);
    expect(verifySvix(secret, headers, `${body} `, now)).toBe(false);
    expect(verifySvix(secret, headers, body, now + 600_000)).toBe(false);
  });

  it('verifies relay signatures', () => {
    const body = Buffer.from(raw);
    const now = 1_765_000_000_000;
    const header = signRelayBody('relay-secret', body, now);
    expect(verifyRelaySignature('relay-secret', header, body, now)).toBe(true);
    expect(verifyRelaySignature('other', header, body, now)).toBe(false);
    expect(verifyRelaySignature('relay-secret', header, Buffer.from(`${raw}x`), now)).toBe(false);
  });

  it('records messages in the memory transport', async () => {
    const transport = memoryTransport();
    await transport.send({
      from: { name: 'Vergissmich', address: 'requests@vergissmich.example' },
      to: ['privacy@broker.example'],
      subject: 's',
      text: 't',
      messageId: '<m@x>',
      idempotencyKey: 'k',
    });
    expect(transport.sent).toHaveLength(1);
  });
});
