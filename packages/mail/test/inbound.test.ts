import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  extractPdfText,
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
  'To: r-abcdefghijklmnopqrst@in.tarnblau.example',
  'Subject: Re: Erasure request · TB-ABCD-EFGH',
  'Message-ID: <reply-1@broker.example>',
  'In-Reply-To: <req-1@tarnblau.example>',
  'References: <req-1@tarnblau.example>',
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
    expect(mail.to).toEqual(['r-abcdefghijklmnopqrst@in.tarnblau.example']);
    expect(mail.inReplyTo).toBe('<req-1@tarnblau.example>');
    expect(mail.references).toEqual(['<req-1@tarnblau.example>']);
    expect(mail.text).toBe('Your data has been deleted.');
    expect(mail.authentication).toEqual({ dkim: 'pass', dmarc: 'pass', spf: 'pass' });
    expect(replyTokenFrom(mail.to, 'in.tarnblau.example')).toBe('abcdefghijklmnopqrst');
    expect(replyTokenFrom(mail.to, 'other.example')).toBeNull();
    expect(replyAddress('abcdefghijklmnopqrst', 'in.tarnblau.example')).toBe(mail.to[0]);
  });

  it('decodes character references once and never throws on bad ones', () => {
    expect(htmlToText('&amp;lt;b&amp;gt; &#x41;&#66; &#1114112; &#55296; &#99999999; &unknown; &quot;ok&quot;')).toBe(
      '&lt;b&gt; AB \uFFFD \uFFFD &#99999999; &unknown; "ok"',
    );
    expect(htmlToText('<!-- <p>hidden</p> --><style>p{}</style><div>Kept</div><style>no end')).toBe('Kept\nno end');
    expect(htmlToText('<td>a</td><td>b</td><tr></tr>Line   \n\n\n\nNext')).toBe('a b\nLine\n\nNext');
  });

  it('converts crafted markup in linear time', () => {
    const crafted = [
      '<head'.repeat(40_000),
      '<'.repeat(200_000),
      '<script>'.repeat(40_000),
      '&#'.repeat(50_000),
      '<a href="https://example.org/x">x</a>'.repeat(10_000),
    ];
    for (const html of crafted) {
      const started = performance.now();
      htmlToText(html);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });

  it('preserves https and mailto link targets in HTML replies while ignoring unsafe schemes', () => {
    expect(
      htmlToText(
        '<p>Please click the button:</p><p><a href="https://privacy.broker.example/confirm?token=abc&amp;v=1">Confirm my request</a></p>',
      ),
    ).toBe('Please click the button:\nConfirm my request (https://privacy.broker.example/confirm?token=abc&v=1)');
    // Does not duplicate when the link text already shows the URL or address.
    expect(htmlToText('<a href="https://broker.example/privacy">https://broker.example/privacy</a>')).toBe(
      'https://broker.example/privacy',
    );
    expect(htmlToText('<a href="mailto:dpo@broker.example">privacy team</a>')).toBe(
      'privacy team (dpo@broker.example)',
    );
    expect(htmlToText('<a href="mailto:dpo@broker.example">dpo@broker.example</a>')).toBe('dpo@broker.example');
    expect(htmlToText('<a href="javascript:alert(1)">Click</a> <a href="http://insecure.example">Plain</a>')).toBe(
      'Click Plain',
    );
  });

  it('extracts readable text from FlateDecode and ToUnicode PDF attachments while skipping authorisation.pdf', async () => {
    const contentStream = deflateSync(
      Buffer.from(
        'BT /F1 12 Tf 72 720 Td (Sehr geehrte Damen und Herren,) Tj T* (Ihre Daten wurden vollst\\344ndig gel\\366scht.) Tj ET',
        'latin1',
      ),
    );
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length '),
      Buffer.from(String(contentStream.length)),
      Buffer.from(' /Filter /FlateDecode >>\nstream\n'),
      contentStream,
      Buffer.from('\nendstream\nendobj\n%%EOF'),
    ]);
    expect(extractPdfText(pdf)).toContain('Ihre Daten wurden vollständig gelöscht.');

    // Subset font with ToUnicode CMap (hex glyph IDs).
    const cmapStream = deflateSync(
      Buffer.from(
        'begincmap\n2 beginbfchar\n<0001> <004F>\n<0002> <004B>\nendbfchar\n1 beginbfrange\n<0003> <0004> <00E4>\nendbfrange\nendcmap',
        'latin1',
      ),
    );
    const glyphContent = deflateSync(Buffer.from('BT /F2 12 Tf <0001000200030004> Tj ET', 'latin1'));
    const cmapPdf = Buffer.concat([
      Buffer.from(
        '%PDF-1.4\n1 0 obj << /Font << /F2 2 0 R >> >> endobj\n2 0 obj << /Type /Font /ToUnicode 3 0 R >> endobj\n3 0 obj << /Filter /FlateDecode >>\nstream\n',
      ),
      cmapStream,
      Buffer.from('\nendstream\nendobj\n4 0 obj << /Filter /FlateDecode >>\nstream\n'),
      glyphContent,
      Buffer.from('\nendstream\nendobj\n%%EOF'),
    ]);
    expect(extractPdfText(cmapPdf)).toBe('OKäå');

    // Malformed / non-PDF inputs return empty string safely.
    expect(extractPdfText(Buffer.from('not a pdf'))).toBe('');
    expect(extractPdfText(Buffer.from('%PDF-1.4\n<< /Filter /FlateDecode >>\nstream\n\x00\xff\nendstream'))).toBe('');

    // End-to-end MIME mail with PDF reply attachment + echoed authorisation.pdf (which must be skipped).
    const mime = [
      'From: Datenschutz <privacy@broker.example>',
      'To: r-abcdefghijklmnopqrst@in.tarnblau.example',
      'Subject: AW: Antrag · TB-ABCD-EFGH',
      'Message-ID: <pdf-reply-1@broker.example>',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="mix"',
      '',
      '--mix',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Im Anhang erhalten Sie unsere Antwort.',
      '--mix',
      'Content-Type: application/pdf; name="Loeschbestaetigung.pdf"',
      'Content-Disposition: attachment; filename="Loeschbestaetigung.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      pdf.toString('base64'),
      '--mix',
      'Content-Type: application/pdf; name="authorisation.pdf"',
      'Content-Disposition: attachment; filename="authorisation.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      cmapPdf.toString('base64'),
      '--mix--',
    ].join('\r\n');
    const parsed = await parseRawMail(mime);
    expect(parsed.text).toContain('Im Anhang erhalten Sie unsere Antwort.');
    expect(parsed.text).toContain('[Attachment: Loeschbestaetigung.pdf]');
    expect(parsed.text).toContain('Ihre Daten wurden vollständig gelöscht.');
    expect(parsed.text).not.toContain('authorisation.pdf');
    expect(parsed.text).not.toContain('OKäå');
  });

  it('reads delivery status notifications about our own messages', async () => {
    const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
    expect((await parseRawMail(fixture('dsn-postfix-failed.eml'))).delivery).toEqual({
      action: 'failed',
      status: '5.1.1',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ab@letters.tarnblau.test>',
    });
    expect((await parseRawMail(fixture('dsn-gmail-delayed.eml'))).delivery).toEqual({
      action: 'delayed',
      status: '4.4.1',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ac@letters.tarnblau.test>',
    });
    expect((await parseRawMail(fixture('dsn-exchange-failed.eml'))).delivery).toEqual({
      action: 'failed',
      status: '5.1.10',
      originalMessageId: '<0193a5b2-7c00-7abc-8def-0123456789ad@letters.tarnblau.test>',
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
      to: ['r-abcdefghijklmnopqrst@in.tarnblau.example'],
      subject: 'Re: x',
      text: null,
      html: '<div>No data found</div>',
      headers: { 'In-Reply-To': '<req-1@tarnblau.example>' },
      authentication: { dkim: 'pass', dmarc: 'pass' },
      attachments: [],
    });
    expect(mail.from).toBe('privacy@broker.example');
    expect(mail.text).toBe('No data found');
    expect(mail.inReplyTo).toBe('<req-1@tarnblau.example>');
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
      from: { name: 'Tarnblau', address: 'requests@tarnblau.example' },
      to: ['privacy@broker.example'],
      subject: 's',
      text: 't',
      messageId: '<m@x>',
      idempotencyKey: 'k',
    });
    expect(transport.sent).toHaveLength(1);
  });
});
