import { deflateSync } from 'node:zlib';
import type { Broker } from '@tarnblau/catalog';
import { requestReference, uuidv7 } from '@tarnblau/core';
import {
  brokerOverrides,
  caseEvents,
  cases,
  claim,
  complete,
  jobs,
  messages,
  profiles,
  requests,
  users,
} from '@tarnblau/db';
import { memoryTransport, parseRawMail } from '@tarnblau/mail';
import { mailProblems, visibleText } from '@tarnblau/mail/testing';
import {
  addIdentifier,
  createUser,
  encryptContent,
  memoryLogger,
  QUEUES,
  revokeAuthorization,
  SYSTEM_SUBJECT,
  saveProfile,
  setOptionalKinds,
  signAuthorization,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type DispatcherContext, sendMessage } from '../../dispatcher/src/send.ts';
import { type InboundContext, ingestMail } from '../../inbound/src/ingest.ts';
import { composeRequest } from '../src/compose.ts';
import type { EngineContext } from '../src/context.ts';
import { sendDigests } from '../src/digest.ts';
import { engineHandlers } from '../src/handlers.ts';
import { sweepUnmatched } from '../src/maintenance.ts';
import { checkDeadline, classifyInbound, onMessageEvent } from '../src/replies.ts';

function broker(id: string, overrides: Partial<Broker> = {}): Broker {
  return {
    id,
    name: `${id} GmbH`,
    legalName: null,
    website: `https://${id}.example`,
    categories: ['address-trading'],
    audience: 'consumers',
    jurisdictions: ['EU'],
    headquarters: 'DE',
    summary: { en: 'Test broker.', de: 'Testanbieter.' },
    dataCategories: [],
    removal: {
      email: `privacy@${id}.example`,
      emailLanguages: ['de'],
      replyDomains: [],
      formUrl: null,
      postal: null,
      identifiers: ['name', 'email'],
      optionalIdentifiers: ['address'],
      agents: 'accepted',
      identityCheck: 'none',
      suppressionList: null,
      notes: null,
    },
    automation: 'email',
    status: 'active',
    sources: [{ url: `https://${id}.example/privacy`, supports: ['email'], checkedAt: '2026-12-06' }],
    verifiedAt: '2026-12-06',
    verification: 'verified',
    ...overrides,
  };
}

const catalog = [
  broker('alpha'),
  broker('beta', { removal: { ...broker('beta').removal, emailLanguages: ['en'] } }),
  broker('gamma', {
    automation: 'assisted',
    removal: { ...broker('gamma').removal, email: null, formUrl: 'https://gamma.example/form' },
  }),
  broker('uk-only', { jurisdictions: ['GB'] }),
  broker('delta'),
  broker('epsilon'),
  broker('zeta', { headquarters: 'US' }),
  broker('eta', { categories: ['credit-bureau'] }),
  broker('theta', { categories: ['b2b-contacts'], audience: 'professionals' }),
];

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let engine: EngineContext;
let dispatcher: DispatcherContext;
let inbound: InboundContext;
const transport = memoryTransport();
let clock = new Date('2026-12-06T09:00:00Z');

async function drain(rounds = 20) {
  const handlers = engineHandlers(engine);
  for (let i = 0; i < rounds; i++) {
    const batch = await claim(t.db, [...Object.keys(handlers), QUEUES.sendMessage], 'test', { limit: 50 });
    if (!batch.length) return;
    for (const job of batch) {
      if (job.queue === QUEUES.sendMessage) await sendMessage(dispatcher, job.payload.messageId as string, job);
      else await handlers[job.queue]!(job);
      await complete(t.db, job);
    }
  }
  throw new Error('queue did not drain');
}

async function brokerReply(index: number, body: string, extra: string[] = []) {
  const original = transport.sent[index]!;
  const headers = [
    `From: Datenschutz <${original.to[0]}>`,
    `To: ${original.replyTo}`,
    `Subject: Re: ${original.subject}`,
    `Message-ID: <reply-${index}-${transport.sent.length}@broker.example>`,
    `In-Reply-To: ${original.messageId}`,
    ...extra,
    'Content-Type: text/plain; charset=utf-8',
  ];
  return ingestMail(inbound, await parseRawMail([...headers, '', body].join('\r\n')));
}

/** A Postfix-style delivery status notification that returns the headers of one of our messages. */
function deliveryFailure(messageId: string): string {
  return [
    'From: MAILER-DAEMON@mail.provider.example (Mail Delivery System)',
    'To: requests@letters.tarnblau.test',
    'Subject: Undelivered Mail Returned to Sender',
    `Message-ID: <dsn-${messageId.slice(1, -1).split('@')[0]}@mail.provider.example>`,
    'MIME-Version: 1.0',
    'Content-Type: multipart/report; report-type=delivery-status; boundary="dsn"',
    '',
    '--dsn',
    'Content-Type: text/plain; charset=us-ascii',
    '',
    'Your message could not be delivered.',
    '',
    '--dsn',
    'Content-Type: message/delivery-status',
    '',
    'Reporting-MTA: dns; mail.provider.example',
    '',
    'Final-Recipient: rfc822; privacy@broker.example',
    'Action: failed',
    'Status: 5.1.1',
    '',
    '--dsn',
    'Content-Type: text/rfc822-headers',
    '',
    'From: Tarnblau <requests@letters.tarnblau.test>',
    `Message-ID: ${messageId}`,
    '',
    '--dsn--',
  ].join('\r\n');
}

let userId: string;

beforeAll(async () => {
  // The job queue reads the system time. It stays on the day of the first round, so a job that is planned
  // for later never comes due in the middle of a test, whatever day the suite runs on.
  vi.useFakeTimers({ now: clock, toFake: ['Date'] });
  t = await createTestPlatform();
  const logger = memoryLogger();
  engine = {
    db: t.db,
    vault: t.vault,
    config: t.config,
    logger,
    catalog,
    brokerById: new Map(catalog.map((b) => [b.id, b])),
    now: () => clock,
  };
  dispatcher = {
    db: t.db,
    vault: t.vault,
    transport,
    config: t.config,
    logger,
    perDomainHourly: 100,
    now: () => clock,
  };
  inbound = {
    db: t.db,
    vault: t.vault,
    logger,
    inboundDomain: t.config.TB_INBOUND_DOMAIN,
    now: () => clock,
    catalog,
  };

  const user = await createUser(t.db, t.vault, {
    email: 'mika@example.org',
    password: 'lange sichere passphrase',
    locale: 'de',
  });
  userId = user.id;
  await saveProfile(t.db, t.vault, userId, {
    country: 'DE',
    california: false,
    name: { given: 'Mika', family: 'Muster', alternates: ['Mika Altname'] },
    birthDate: null,
    intervalMonths: 3,
    includeNewBrokers: true,
  });
  await addIdentifier(t.db, t.vault, userId, 'DE', { kind: 'email', value: 'mika@example.org' }, true);
  await addIdentifier(t.db, t.vault, userId, 'DE', {
    kind: 'address',
    value: { street: 'Musterweg 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' },
  });
  // The test brokers list the address as helpful only; Mika allows it, so it goes into the letters.
  await setOptionalKinds(t.db, userId, ['address']);
  await signAuthorization(t.db, t.vault, t.config, userId, { signedName: 'Mika Muster', locale: 'de' });
});

afterAll(async () => {
  await t.close();
  vi.useRealTimers();
});

describe('automatic removal flow', () => {
  it('plans cases and sends one letter per automated broker without any user action', async () => {
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
    await drain();

    const rows = await t.db.select().from(cases).where(eq(cases.userId, userId));
    // gamma takes requests only by form or post and has no robot recipe: it gets no case that would wait for Mika.
    expect(Object.fromEntries(rows.map((r) => [r.brokerId, r.status]))).toEqual({
      alpha: 'awaiting-reply',
      beta: 'awaiting-reply',
      delta: 'awaiting-reply',
      epsilon: 'awaiting-reply',
    });
    expect(transport.sent).toHaveLength(4);
    const [alpha, beta] = [...transport.sent].sort((a, b) => a.to[0]!.localeCompare(b.to[0]!));
    expect(alpha!.subject).toMatch(/^Antrag auf Löschung nach Art\. 17 DSGVO · TB-/);
    expect(beta!.subject).toMatch(/^Erasure request under Article 17 GDPR/);
    expect(alpha!.text).toContain('Musterweg 1, 72762 Reutlingen');
    expect(alpha!.text).toContain('Weitere Namen: Mika Altname');
    expect(alpha!.text).toContain('mika@example.org');
    expect(alpha!.attachments?.[0]?.content.subarray(0, 5).toString()).toBe('%PDF-');
    // The HTML part shows the same letter: every paragraph of the text, in the formal layout.
    expect(mailProblems(alpha!.html!, { lang: 'de' })).toEqual([]);
    const shown = visibleText(alpha!.html!).replace(/\s+/g, ' ');
    for (const paragraph of alpha!.text.split(/\n{2,}/)) expect(shown).toContain(paragraph.replace(/\s+/g, ' ').trim());
    expect(beta!.html).toContain('<html lang="en"');
    expect(alpha!.replyTo).toMatch(new RegExp(`^r-[a-z2-7]{20}@${t.config.TB_INBOUND_DOMAIN}$`));
    const [request] = await t.db
      .select()
      .from(requests)
      .where(eq(requests.caseId, rows.find((r) => r.brokerId === 'alpha')!.id));
    // Sent on Sunday 6 December: the month ends with Wednesday 6 January, at most with Thursday the 7th, so
    // reminders may go out from the 8th.
    expect(request!.dueAt!.toISOString()).toBe('2027-01-08T12:00:00.000Z');
  });

  it('closes a case when the broker confirms the deletion', async () => {
    const index = transport.sent.findIndex((m) => m.to[0] === 'privacy@alpha.example');
    const result = await brokerReply(
      index,
      'Guten Tag,\n\nIhre Daten wurden vollständig gelöscht.\n\nMit freundlichen Grüßen',
    );
    expect(result.status).toBe('matched');
    await drain();
    const [row] = await t.db.select().from(cases).where(eq(cases.brokerId, 'alpha'));
    expect(row).toMatchObject({ status: 'completed', outcome: 'deleted' });
    expect(row!.nextActionAt?.toISOString()).toBe('2027-03-06T09:00:00.000Z');
    const queued = await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.caseRound));
    expect(queued).toHaveLength(1);
    const stored = await t.db.select().from(messages).where(eq(messages.direction, 'inbound'));
    expect(stored[0]!.contentEnc!.toString('utf8')).not.toContain('gelöscht');
  });

  it('keeps ticketing-system acknowledgments awaiting reply, and lets foreign deletion claims change nothing', async () => {
    const original = transport.sent.find((m) => m.to[0] === 'privacy@delta.example')!;
    const ackRaw = [
      'From: Support <support@delta-helpdesk.zendesk.example>',
      `To: ${original.replyTo}`,
      `Subject: Re: ${original.subject}`,
      'Message-ID: <foreign-ack-1@delta-helpdesk.zendesk.example>',
      `In-Reply-To: ${original.messageId}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'We have received your request. Your ticket number is #4210.',
    ].join('\r\n');
    expect((await ingestMail(inbound, await parseRawMail(ackRaw))).status).toBe('matched');
    await drain();
    const [afterAck] = await t.db.select().from(cases).where(eq(cases.brokerId, 'delta'));
    expect(afterAck).toMatchObject({ status: 'awaiting-reply', outcome: null });

    const raw = [
      'From: Support <help@evil-delta.example>',
      `To: ${original.replyTo}`,
      `Subject: Re: ${original.subject}`,
      'Message-ID: <foreign-1@evil-delta.example>',
      `In-Reply-To: ${original.messageId}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Guten Tag,\n\nIhre Daten wurden vollständig gelöscht.',
    ].join('\r\n');
    expect((await ingestMail(inbound, await parseRawMail(raw))).status).toBe('matched');
    await drain();
    const [row] = await t.db.select().from(cases).where(eq(cases.brokerId, 'delta'));
    expect(row).toMatchObject({ status: 'awaiting-reply', outcome: null });
    const [reply] = await t.db
      .select()
      .from(messages)
      .where(eq(messages.messageIdHeader, '<foreign-1@evil-delta.example>'));
    expect(reply).toMatchObject({ status: 'classified' });
    const timeline = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, row!.id));
    expect(timeline.map((event) => event.type)).toContain('reply.unverified');
  });

  it('marks a letter failed when a delivery status notification reports it as undeliverable', async () => {
    const original = transport.sent.find((m) => m.to[0] === 'privacy@epsilon.example')!;
    const result = await ingestMail(inbound, await parseRawMail(deliveryFailure(original.messageId!)));
    expect(result.status).toBe('bounce');
    await drain();
    const [row] = await t.db.select().from(cases).where(eq(cases.brokerId, 'epsilon'));
    // The request goes out again in 14 days, by when the bounce breaker or the catalog may have fixed the address.
    expect(row).toMatchObject({ status: 'awaiting-reply', nextActionAt: new Date('2026-12-20T09:00:00Z') });
    const [request] = await t.db.select().from(requests).where(eq(requests.caseId, row!.id));
    expect(request).toMatchObject({ status: 'failed' });
    const retries = await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.caseRound));
    expect(retries.some((job) => job.payload.caseId === row!.id)).toBe(true);
    const [letter] = await t.db.select().from(messages).where(eq(messages.messageIdHeader, original.messageId!));
    expect(letter).toMatchObject({ status: 'bounced' });
    const [report] = await t.db.select().from(messages).where(eq(messages.id, result.messageId!));
    expect(report).toMatchObject({ kind: 'bounce', status: 'received', requestId: request!.id, classification: null });
  });

  it('sends one weekly digest with counts when something happened', async () => {
    const before = transport.sent.length;
    expect(await sendDigests(engine)).toBe(1);
    expect(await sendDigests(engine)).toBe(0);
    await drain();
    const digest = transport.sent.slice(before).find((m) => m.subject.startsWith('Deine Woche'));
    expect(digest?.to).toEqual(['mika@example.org']);
    expect(digest?.text).toContain('Löschung bestätigt');
    // The opt-out is a signed one-click link, also offered to mail clients as List-Unsubscribe.
    expect(digest?.text).toMatch(/http:\/\/localhost:3000\/api\/unsubscribe\/digest\?u=[0-9a-f-]{36}&t=[\w-]+/);
    expect(digest?.headers?.['List-Unsubscribe']).toMatch(/^<http:\/\/localhost:3000\/api\/unsubscribe\/digest\?/);
    expect(digest?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(digest?.text).not.toContain('alpha');
    expect(mailProblems(digest!.html!, { lang: 'de' })).toEqual([]);
    expect(visibleText(digest!.html!)).toContain('Löschung bestätigt');
    expect(digest!.html).not.toContain('alpha');
  });

  it('answers an identity request automatically, then reminds and gives up on silence', async () => {
    const index = transport.sent.findIndex((m) => m.to[0] === 'privacy@beta.example');
    await brokerReply(
      index,
      'Hello, before we can proceed we need to verify your identity. Please send a copy of your ID.',
    );
    await drain();
    const beforeIdentity = transport.sent.length;
    const identity = transport.sent.at(-1)!;
    expect(identity.to).toEqual(['privacy@beta.example']);
    expect(identity.subject).toMatch(/^Re: Erasure request · TB-/);
    expect(identity.text).toContain('Article 12(6) GDPR');
    expect(identity.inReplyTo).toMatch(/^<reply-/);
    expect(identity.attachments?.[0]?.filename).toBe('authorisation.pdf');

    const [betaCase] = await t.db.select().from(cases).where(eq(cases.brokerId, 'beta'));
    const [betaRequest] = await t.db.select().from(requests).where(eq(requests.caseId, betaCase!.id));
    // Our answer restarted the period; until it has ended, no reminder goes out.
    clock = new Date('2027-01-08T09:00:00Z');
    expect(await checkDeadline(engine, betaRequest!.id)).toBe(false);
    clock = new Date('2027-01-08T13:00:00Z');
    expect(await checkDeadline(engine, betaRequest!.id)).toBe(true);
    await drain();
    expect(transport.sent).toHaveLength(beforeIdentity + 1);
    expect(transport.sent.at(-1)!.subject).toMatch(/^Reminder: erasure request of/);
    expect(transport.sent.at(-1)!.text).toContain('Erasure request under Article 17 GDPR');
    expect(visibleText(transport.sent.at(-1)!.html!)).toContain('Erasure request under Article 17 GDPR');

    // The reminder asks for 14 days: they end with Friday 22 January, at most with Monday the 25th.
    clock = new Date('2027-01-26T09:00:00Z');
    expect(await checkDeadline(engine, betaRequest!.id)).toBe(false);
    clock = new Date('2027-01-26T13:00:00Z');
    expect(await checkDeadline(engine, betaRequest!.id)).toBe(true);
    const [after] = await t.db.select().from(cases).where(eq(cases.id, betaCase!.id));
    expect(after).toMatchObject({ status: 'completed', outcome: 'unresponsive' });
    const timeline = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, betaCase!.id));
    expect(timeline.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        'case.created',
        'request.sent',
        'reply.identity-requested',
        'request.overdue',
        'case.unresponsive',
      ]),
    );

    // A slow broker that confirms deletion after being marked unresponsive resolves the case automatically.
    await brokerReply(index, 'Hello, your personal data has been permanently deleted from our systems.');
    await drain();
    const [resolvedLate] = await t.db.select().from(cases).where(eq(cases.id, betaCase!.id));
    expect(resolvedLate).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // An out-of-order "sent" event must not regress an already completed case back to awaiting-reply.
    const [origLetter] = await t.db
      .select()
      .from(messages)
      .where(eq(messages.messageIdHeader, transport.sent[index]!.messageId!));
    await onMessageEvent(engine, origLetter!.id, 'sent');
    const [stillResolved] = await t.db.select().from(cases).where(eq(cases.id, betaCase!.id));
    expect(stillResolved).toMatchObject({ status: 'completed', outcome: 'deleted' });
  });

  it('reads mail that fits no request right away, without anybody reviewing it', async () => {
    const result = await ingestMail(inbound, {
      messageId: '<spam@else.example>',
      inReplyTo: null,
      references: [],
      from: 'someone@else.example',
      to: [`random@${t.config.TB_INBOUND_DOMAIN}`],
      cc: [],
      subject: 'Hello',
      text: 'Unrelated',
      headers: {},
      attachments: [],
      authentication: { dkim: null, dmarc: null, spf: null },
    });
    expect(result.status).toBe('unmatched');
    const [row] = await t.db.select().from(messages).where(eq(messages.id, result.messageId!));
    expect(row).toMatchObject({ status: 'classified', userId: null, kind: 'unmatched' });
    expect(row!.classification).toMatchObject({ label: 'unknown', method: 'rules' });
  });

  it('matches a reply through the reference in its subject when the reply address and thread are gone', async () => {
    const original = transport.sent.find((m) => m.to[0] === 'privacy@delta.example')!;
    const reference = original.subject.match(/TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)![0];
    const result = await ingestMail(inbound, {
      messageId: '<ticket-7@delta.example>',
      inReplyTo: null,
      references: [],
      from: 'privacy@delta.example',
      to: [t.config.TB_REQUESTS_FROM],
      cc: [],
      subject: `[Ticket #7] Your request ${reference}`,
      text: 'We received your request.',
      headers: {},
      attachments: [],
      authentication: { dkim: null, dmarc: null, spf: null },
    });
    expect(result.status).toBe('matched');
    const [reply] = await t.db.select().from(messages).where(eq(messages.id, result.messageId!));
    const [letter] = await t.db.select().from(messages).where(eq(messages.messageIdHeader, original.messageId!));
    expect(reply).toMatchObject({ kind: 'broker-reply', requestId: letter!.requestId, caseId: letter!.caseId });
  });

  it('matches an unambiguous request reference in the body and leaves ambiguous ones unmatched', async () => {
    const delta = transport.sent.find((m) => m.to[0] === 'privacy@delta.example')!;
    const alpha = transport.sent.find((m) => m.to[0] === 'privacy@alpha.example')!;
    const deltaRef = delta.subject.match(/TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)![0];
    const alphaRef = alpha.subject.match(/TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}/)![0];
    const single = await ingestMail(inbound, {
      messageId: '<ticket-body-1@delta.example>',
      inReplyTo: null,
      references: [],
      from: 'privacy@delta.example',
      to: [t.config.TB_REQUESTS_FROM],
      cc: [],
      subject: '[Ticket #99] Ihre Datenschutzanfrage',
      text: `Bezugnehmend auf Ihr Zeichen ${deltaRef} bearbeiten wir Ihren Antrag.`,
      headers: {},
      attachments: [],
      authentication: { dkim: null, dmarc: null, spf: null },
    });
    expect(single.status).toBe('matched');
    const [letter] = await t.db.select().from(messages).where(eq(messages.messageIdHeader, delta.messageId!));
    const [matched] = await t.db.select().from(messages).where(eq(messages.id, single.messageId!));
    expect(matched).toMatchObject({ kind: 'broker-reply', requestId: letter!.requestId, caseId: letter!.caseId });

    // Two distinct references in one mail are ambiguous and stay unmatched for an operator.
    const ambiguous = await ingestMail(inbound, {
      messageId: '<ticket-body-2@delta.example>',
      inReplyTo: null,
      references: [],
      from: 'privacy@delta.example',
      to: [t.config.TB_REQUESTS_FROM],
      cc: [],
      subject: '[Ticket #100] Ihre Anfragen',
      text: `Betrifft ${deltaRef} und ${alphaRef}.`,
      headers: {},
      attachments: [],
      authentication: { dkim: null, dmarc: null, spf: null },
    });
    expect(ambiguous.status).toBe('unmatched');
  });

  it('neither stores nor answers unrelated mail in mailbox mode', async () => {
    const result = await ingestMail(
      { ...inbound, keepUnmatched: false },
      {
        messageId: '<newsletter@else.example>',
        inReplyTo: null,
        references: [],
        from: 'news@else.example',
        to: [t.config.TB_REQUESTS_FROM],
        cc: [],
        subject: 'Our offers',
        text: 'Unrelated',
        headers: {},
        attachments: [],
        authentication: { dkim: null, dmarc: null, spf: null },
      },
    );
    expect(result).toEqual({ status: 'unmatched', messageId: null });
    const rows = await t.db.select().from(messages).where(eq(messages.messageIdHeader, '<newsletter@else.example>'));
    expect(rows).toHaveLength(0);
  });

  it('ignores a delivery failure report for a request that is already settled', async () => {
    const original = transport.sent.find((m) => m.to[0] === 'privacy@alpha.example')!;
    const [before] = await t.db.select().from(cases).where(eq(cases.brokerId, 'alpha'));
    expect((await ingestMail(inbound, await parseRawMail(deliveryFailure(original.messageId!)))).status).toBe('bounce');
    await drain();
    const [after] = await t.db.select().from(cases).where(eq(cases.brokerId, 'alpha'));
    expect(after).toMatchObject({ status: before!.status, outcome: before!.outcome });
  });

  it('writes to a broker outside the EEA only with consent, and stops when it is withdrawn', async () => {
    const zeta = async () => (await t.db.select().from(cases).where(eq(cases.brokerId, 'zeta')))[0];
    expect(await zeta()).toBeUndefined();
    await t.db.update(profiles).set({ thirdCountryConsentAt: clock }).where(eq(profiles.userId, userId));
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
    await drain();
    expect(await zeta()).toMatchObject({ status: 'awaiting-reply' });
    expect(transport.sent.some((m) => m.to[0] === 'privacy@zeta.example')).toBe(true);
    await t.db.update(profiles).set({ thirdCountryConsentAt: null }).where(eq(profiles.userId, userId));
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
    await drain();
    expect(await zeta()).toMatchObject({ status: 'cancelled' });
  });

  it('writes to a credit bureau only once the person includes them, and stops when they are left out again', async () => {
    const eta = async () => (await t.db.select().from(cases).where(eq(cases.brokerId, 'eta')))[0];
    expect(await eta()).toBeUndefined();
    await t.db.update(profiles).set({ creditBureausAt: clock }).where(eq(profiles.userId, userId));
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
    await drain();
    expect(await eta()).toMatchObject({ status: 'awaiting-reply' });
    await t.db.update(profiles).set({ creditBureausAt: null }).where(eq(profiles.userId, userId));
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
    await drain();
    const cancelled = await eta();
    expect(cancelled).toMatchObject({ status: 'cancelled' });
    const events = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, cancelled!.id));
    expect(events.find((event) => event.type === 'case.cancelled')?.data).toEqual({ reason: 'credit-bureau' });
  });

  it('refers to the earlier request when a later round starts', async () => {
    clock = new Date('2027-03-06T09:00:00Z');
    const [betaCase] = await t.db.select().from(cases).where(eq(cases.brokerId, 'beta'));
    const before = transport.sent.length;
    await engineHandlers(engine)[QUEUES.caseRound]!({ payload: { caseId: betaCase!.id } } as never);
    await drain();
    const renewed = transport.sent.slice(before).find((m) => m.to[0] === 'privacy@beta.example');
    expect(renewed?.text).toContain('This is a renewed request.');
    expect(renewed?.text).toContain('since my request of 6 December 2026');
    expect(visibleText(renewed!.html!)).toContain('This is a renewed request.');
  });

  it('stops sending after the authorisation is revoked', async () => {
    clock = new Date('2027-03-07T09:00:00Z');
    await engineHandlers(engine)[QUEUES.caseRound]!({
      payload: { caseId: (await t.db.select().from(cases).where(eq(cases.brokerId, 'alpha')))[0]!.id },
    } as never);
    const before = transport.sent.length;
    await revokeAuthorization(t.db, userId);
    await drain();
    expect(transport.sent.length).toBe(before);
  });
});

describe('zero-touch automation', () => {
  it('pushes back automatically on GDPR form demands and auto-replies with requested profile details', async () => {
    clock = new Date('2027-04-01T09:00:00Z');
    const autoUser = await createUser(t.db, t.vault, {
      email: 'alex@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, autoUser.id, {
      country: 'DE',
      california: false,
      name: { given: 'Alex', family: 'Beispiel', alternates: [] },
      birthDate: '1991-05-14',
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await addIdentifier(t.db, t.vault, autoUser.id, 'DE', { kind: 'email', value: 'alex@example.org' }, true);
    await addIdentifier(t.db, t.vault, autoUser.id, 'DE', {
      kind: 'address',
      value: { street: 'Hauptstr. 5', postalCode: '10115', city: 'Berlin', country: 'DE' },
    });
    await addIdentifier(t.db, t.vault, autoUser.id, 'DE', { kind: 'phone', value: '+49 151 99887766' });
    // Alex allows the birth date for brokers that say it helps, but neither the address nor the phone number.
    await setOptionalKinds(t.db, autoUser.id, ['birthDate']);
    await signAuthorization(t.db, t.vault, t.config, autoUser.id, { signedName: 'Alex Beispiel', locale: 'de' });

    const beforePlan = transport.sent.length;
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: autoUser.id } } as never);
    await drain();

    // 1. GDPR form demand triggers an automatic Art. 12(2) form-pushback; after a second insistence the deadline and
    // the reminder take their course.
    const alphaIdx = transport.sent.findIndex((m, idx) => idx >= beforePlan && m.to[0] === 'privacy@alpha.example');
    expect(alphaIdx).toBeGreaterThanOrEqual(beforePlan);
    const beforePushback = transport.sent.length;
    await brokerReply(alphaIdx, 'Bitte nutzen Sie unser Online-Formular für Datenschutzanfragen.');
    await drain();
    expect(transport.sent.length).toBe(beforePushback + 1);
    const pushback = transport.sent.at(-1)!;
    expect(pushback.to).toEqual(['privacy@alpha.example']);
    expect(pushback.text).toContain('Art. 12 Abs. 2 DSGVO');
    expect(pushback.attachments?.[0]?.filename).toBe('authorisation.pdf');
    const [alphaCaseAfterFirst] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'alpha'));
    expect(alphaCaseAfterFirst).toMatchObject({ status: 'awaiting-reply' });

    await brokerReply(alphaIdx, 'Bitte nutzen Sie zwingend unser Online-Formular.');
    await drain();
    expect(transport.sent.length).toBe(beforePushback + 1);
    const [alphaCaseAfterSecond] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'alpha'));
    expect(alphaCaseAfterSecond).toMatchObject({ status: 'awaiting-reply' });

    // 2. Broker asks for postal address and date of birth (not sent initially under data minimisation): Tarnblau
    // automatically supplies in-thread ONLY the requested details Alex agreed to share (the birth date, not the
    // address) and keeps the case awaiting reply.
    const betaIdx = transport.sent.findIndex((m, idx) => idx >= beforePlan && m.to[0] === 'privacy@beta.example');
    expect(betaIdx).toBeGreaterThanOrEqual(beforePlan);
    expect(transport.sent[betaIdx]!.text).not.toContain('Hauptstr. 5');
    expect(transport.sent[betaIdx]!.text).not.toContain('1991-05-14');
    const beforeInfo = transport.sent.length;
    await brokerReply(
      betaIdx,
      'We have received your request. To locate your record, please provide your postal address and date of birth.',
    );
    await drain();
    expect(transport.sent.length).toBe(beforeInfo + 1);
    const infoMail = transport.sent.at(-1)!;
    expect(infoMail.to).toEqual(['privacy@beta.example']);
    expect(infoMail.text).toContain('1991-05-14');
    // The address was requested, but Alex did not switch it on: it stays private.
    expect(infoMail.text).not.toContain('Hauptstr. 5');
    // Phone was not requested and must not be disclosed.
    expect(infoMail.text).not.toContain('99887766');
    expect(infoMail.attachments?.[0]?.filename).toBe('authorisation.pdf');
    const [betaCase] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'beta'));
    expect(betaCase).toMatchObject({ status: 'awaiting-reply' });
    const [betaReq] = await t.db.select().from(requests).where(eq(requests.caseId, betaCase!.id));
    expect(betaReq!.identifierIds.length).toBe(1);

    // 3. Unmonitored-mailbox reply pointing to another address on the broker's own domain automatically redirects the
    // full request once (and subsequent replies from that new address resolve the case).
    const deltaIdx = transport.sent.findIndex((m, idx) => idx >= beforePlan && m.to[0] === 'privacy@delta.example');
    expect(deltaIdx).toBeGreaterThanOrEqual(beforePlan);
    const beforeRedirect = transport.sent.length;
    await brokerReply(
      deltaIdx,
      'Dieses Postfach wird nicht mehr überwacht. Bitte senden Sie Ihren Antrag an dpo@delta.example.',
    );
    await drain();
    expect(transport.sent.length).toBe(beforeRedirect + 1);
    const redirected = transport.sent.at(-1)!;
    expect(redirected.to).toEqual(['dpo@delta.example']);
    expect(redirected.text).toContain('alex@example.org');
    expect(redirected.attachments?.[0]?.filename).toBe('authorisation.pdf');
    const [deltaCaseAfterRedirect] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'delta'));
    expect(deltaCaseAfterRedirect).toMatchObject({ status: 'awaiting-reply' });

    // Confirming deletion from the redirected address closes the case cleanly.
    await brokerReply(transport.sent.length - 1, 'Guten Tag, Ihre Daten wurden vollständig gelöscht.');
    await drain();
    const [deltaClosed] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'delta'));
    expect(deltaClosed).toMatchObject({ status: 'completed', outcome: 'deleted' });

    // 4. An HTML-only confirmation-link reply is recorded (preserving the https link) and the case keeps waiting for
    // the deadline; a later acknowledgment keeps it waiting as well.
    const epsIdx = transport.sent.findIndex((m, idx) => idx >= beforePlan && m.to[0] === 'privacy@epsilon.example');
    expect(epsIdx).toBeGreaterThanOrEqual(beforePlan);
    const beforeConfirm = transport.sent.length;
    const epsOriginal = transport.sent[epsIdx]!;
    const htmlConfirmMail = [
      `From: Datenschutz <${epsOriginal.to[0]}>`,
      `To: ${epsOriginal.replyTo}`,
      `Subject: Re: ${epsOriginal.subject}`,
      'Message-ID: <html-confirm-1@epsilon.example>',
      `In-Reply-To: ${epsOriginal.messageId}`,
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Bitte klicken Sie auf den Bestätigungslink, um Ihren Antrag zu bestätigen:</p><p><a href="https://epsilon.example/confirm/xyz">Antrag bestätigen</a></p>',
    ].join('\r\n');
    await ingestMail(inbound, await parseRawMail(htmlConfirmMail));
    await drain();
    expect(transport.sent.length).toBe(beforeConfirm);
    const [epsCase] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'epsilon'));
    expect(epsCase).toMatchObject({ status: 'awaiting-reply' });
    const epsEvents = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, epsCase!.id));
    expect(epsEvents.some((event) => event.type === 'reply.confirmation-link')).toBe(true);

    // The broker confirms processing: the case keeps waiting.
    await brokerReply(epsIdx, 'Vielen Dank, Ihr Antrag ist eingegangen und wird derzeit bearbeitet.');
    await drain();
    const [epsResumed] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'epsilon'));
    expect(epsResumed).toMatchObject({ status: 'awaiting-reply' });

    // 5. Broker sends deletion confirmation inside a PDF attachment ("Anbei unsere Antwort") -> auto-closed!
    const pdfBody = deflateSync(
      Buffer.from('BT /F1 12 Tf 72 720 Td (Ihre Daten wurden vollst\\344ndig gel\\366scht.) Tj ET', 'latin1'),
    );
    const pdfBuf = Buffer.concat([
      Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${pdfBody.length} /Filter /FlateDecode >>\nstream\n`),
      pdfBody,
      Buffer.from('\nendstream\nendobj\n%%EOF'),
    ]);
    const pdfReplyMime = [
      `From: Datenschutz <${epsOriginal.to[0]}>`,
      `To: ${epsOriginal.replyTo}`,
      `Subject: Re: ${epsOriginal.subject}`,
      'Message-ID: <pdf-deleted-1@epsilon.example>',
      `In-Reply-To: ${epsOriginal.messageId}`,
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="pdfreply"',
      '',
      '--pdfreply',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Sehr geehrte Damen und Herren, im Anhang finden Sie unsere Antwort.',
      '--pdfreply',
      'Content-Type: application/pdf; name="Loeschbestaetigung.pdf"',
      'Content-Disposition: attachment; filename="Loeschbestaetigung.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      pdfBuf.toString('base64'),
      '--pdfreply--',
    ].join('\r\n');
    await ingestMail(inbound, await parseRawMail(pdfReplyMime));
    await drain();
    const [epsDeleted] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.userId, autoUser.id))
      .then((rows) => rows.filter((r) => r.brokerId === 'epsilon'));
    expect(epsDeleted).toMatchObject({ status: 'completed', outcome: 'deleted' });
  });

  it('automatically pauses a broker after repeated hard bounces and self-heals held cases on planUser', async () => {
    clock = new Date('2027-04-10T09:00:00Z');
    // 1. Self-healing planUser: simulate a case previously held with request.held / status=failed.
    const healUser = await createUser(t.db, t.vault, {
      email: 'heal@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, healUser.id, {
      country: 'DE',
      california: false,
      name: { given: 'Heike', family: 'Heiler', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    const emailId = (
      await addIdentifier(t.db, t.vault, healUser.id, 'DE', { kind: 'email', value: 'heal@example.org' }, true)
    ).id;
    await signAuthorization(t.db, t.vault, t.config, healUser.id, { signedName: 'Heike Heiler', locale: 'de' });

    const heldCaseId = '01950000-0000-7000-8000-000000000001';
    const heldReqId = '01950000-0000-7000-8000-000000000002';
    await t.db.insert(cases).values({
      id: heldCaseId,
      userId: healUser.id,
      brokerId: 'alpha',
      status: 'action-needed',
      round: 1,
      createdAt: clock,
      lastEventAt: clock,
    });
    await t.db.insert(requests).values({
      id: heldReqId,
      caseId: heldCaseId,
      round: 1,
      channel: 'email',
      status: 'failed',
      language: 'de',
      jurisdiction: 'gdpr',
      identifierIds: [emailId],
      createdAt: clock,
    });
    await t.db.insert(caseEvents).values({
      id: '01950000-0000-7000-8000-000000000003',
      caseId: heldCaseId,
      userId: healUser.id,
      type: 'request.held',
      data: { reason: 'identifiers-removed' },
      createdAt: clock,
    });

    const beforeHeal = transport.sent.length;
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: healUser.id } } as never);
    await drain();
    const [healedCase] = await t.db.select().from(cases).where(eq(cases.id, heldCaseId));
    expect(healedCase).toMatchObject({ status: 'awaiting-reply', round: 2 });
    expect(transport.sent.slice(beforeHeal).some((m) => m.to[0] === 'privacy@alpha.example')).toBe(true);

    // 2. Hard-bounce circuit breaker: 3 bounces for epsilon within 30 days auto-pause epsilon in broker_overrides.
    const bounceUsers = await Promise.all(
      ['b1@example.org', 'b2@example.org', 'b3@example.org'].map(async (email) => {
        const u = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
        await saveProfile(t.db, t.vault, u.id, {
          country: 'DE',
          california: false,
          name: { given: 'Bea', family: 'Bouncer', alternates: [] },
          birthDate: null,
          intervalMonths: 3,
          includeNewBrokers: true,
        });
        await addIdentifier(t.db, t.vault, u.id, 'DE', { kind: 'email', value: email }, true);
        await signAuthorization(t.db, t.vault, t.config, u.id, { signedName: 'Bea Bouncer', locale: 'de' });
        return u;
      }),
    );
    for (const u of bounceUsers) {
      const start = transport.sent.length;
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: u.id } } as never);
      await drain();
      const epsMail = transport.sent.slice(start).find((m) => m.to[0] === 'privacy@epsilon.example')!;
      expect(epsMail).toBeDefined();
      await ingestMail(inbound, await parseRawMail(deliveryFailure(epsMail.messageId!)));
      await drain();
    }
    const [override] = await t.db.select().from(brokerOverrides).where(eq(brokerOverrides.brokerId, 'epsilon'));
    expect(override).toMatchObject({ paused: true, updatedBy: null });
    expect(override!.reason).toMatch(/^bounce-monitor: /);

    // A fourth user planned afterwards no longer receives a queued letter to paused epsilon.
    const fourth = await createUser(t.db, t.vault, {
      email: 'b4@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, fourth.id, {
      country: 'DE',
      california: false,
      name: { given: 'Berta', family: 'Vier', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await addIdentifier(t.db, t.vault, fourth.id, 'DE', { kind: 'email', value: 'b4@example.org' }, true);
    await signAuthorization(t.db, t.vault, t.config, fourth.id, { signedName: 'Berta Vier', locale: 'de' });
    const beforeFourth = transport.sent.length;
    await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: fourth.id } } as never);
    await drain();
    expect(transport.sent.slice(beforeFourth).some((m) => m.to[0] === 'privacy@epsilon.example')).toBe(false);
  });
});

describe('professional listings', () => {
  it('writes to brokers about people at work only when switched on, and ends those cases when switched off', async () => {
    clock = new Date('2027-05-01T09:00:00Z');
    const user = await createUser(t.db, t.vault, {
      email: 'pia@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, user.id, {
      country: 'DE',
      california: false,
      name: { given: 'Pia', family: 'Beruf', alternates: [] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: 'pia@example.org' }, true);
    await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: 'Pia Beruf', locale: 'de' });
    const plan = async () => {
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain();
    };
    const listing = async () =>
      (
        await t.db
          .select()
          .from(cases)
          .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'theta')))
      )[0];
    const professionals = (on: boolean) =>
      t.db
        .update(profiles)
        .set({ professionalListingsAt: on ? clock : null })
        .where(eq(profiles.userId, user.id));

    await plan();
    expect(await listing()).toBeUndefined();
    await professionals(true);
    await plan();
    expect((await listing())?.status).toBe('awaiting-reply');
    await professionals(false);
    await plan();
    expect(await listing()).toMatchObject({ status: 'cancelled' });
    const events = await t.db
      .select()
      .from(caseEvents)
      .where(eq(caseEvents.caseId, (await listing())!.id));
    expect(events.find((event) => event.type === 'case.cancelled')?.data).toEqual({ reason: 'professional' });

    // A round that ended without the person's result while the broker left their plan ends at its next round too.
    await professionals(true);
    await plan();
    const reopened = await listing();
    expect(reopened?.status).toBe('awaiting-reply');
    await t.db.update(cases).set({ status: 'completed', outcome: 'unresponsive' }).where(eq(cases.id, reopened!.id));
    await professionals(false);
    await engineHandlers(engine)[QUEUES.caseRound]!({ payload: { caseId: reopened!.id } } as never);
    expect(await listing()).toMatchObject({ status: 'cancelled' });
  });
});

describe('mail without our address, thread or reference', () => {
  it('finds the request by the broker domain and the person named, never by the domain alone', async () => {
    clock = new Date('2027-06-01T09:00:00Z');
    const person = async (email: string, given: string, family: string) => {
      const user = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
      await saveProfile(t.db, t.vault, user.id, {
        country: 'DE',
        california: false,
        name: { given, family, alternates: [] },
        birthDate: null,
        intervalMonths: 3,
        includeNewBrokers: true,
      });
      await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: email }, true);
      await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: `${given} ${family}`, locale: 'de' });
      return user;
    };
    const plan = async (userId: string) => {
      await engineHandlers(engine)[QUEUES.planUser]!({ payload: { userId } } as never);
      await drain();
    };
    const mail = (id: string, text: string) =>
      ingestMail(inbound, {
        messageId: `<${id}@alpha.example>`,
        inReplyTo: null,
        references: [],
        from: 'datenschutz@alpha.example',
        to: [t.config.TB_REQUESTS_FROM],
        cc: [],
        subject: 'Ihre Anfrage',
        text,
        headers: {},
        attachments: [],
        authentication: { dkim: null, dmarc: 'pass', spf: null },
      });
    const alphaRequest = async (userId: string) => {
      const [row] = await t.db
        .select({ id: requests.id, caseId: cases.id })
        .from(requests)
        .innerJoin(cases, eq(cases.id, requests.caseId))
        .where(and(eq(cases.userId, userId), eq(cases.brokerId, 'alpha')));
      return row!;
    };

    const ole = await person('ole@example.org', 'Ole', 'Sender');
    const ute = await person('ute@example.org', 'Ute', 'Absender');
    await plan(ole.id);

    // Only Ole has an open request at alpha, but a receipt that names nobody is still nobody's.
    const nameless = await mail('nameless', 'Guten Tag, wir haben Ihre Anfrage erhalten.');
    expect(nameless.status).toBe('unmatched');
    const [receipt] = await t.db.select().from(messages).where(eq(messages.id, nameless.messageId!));
    expect(receipt!.classification).toMatchObject({ label: 'acknowledged', method: 'rules' });

    // An answer from alpha's domain that names Ole belongs to his request.
    const named = await mail('named', 'Sehr geehrter Herr Ole Sender, Ihre Daten wurden vollständig gelöscht.');
    expect(named.status).toBe('matched');
    const [reply] = await t.db.select().from(messages).where(eq(messages.id, named.messageId!));
    expect(reply).toMatchObject({ userId: ole.id, requestId: (await alphaRequest(ole.id)).id, kind: 'broker-reply' });

    // An answer about Ute before her request went out fits nobody; once it has, the hourly sweep assigns it.
    const early = await mail('early', 'Sehr geehrte Frau Ute Absender, zu Ihnen haben wir keine Daten gespeichert.');
    expect(early.status).toBe('unmatched');
    await plan(ute.id);
    expect(await sweepUnmatched(engine)).toBe(1);
    await drain();
    const [moved] = await t.db.select().from(messages).where(eq(messages.id, early.messageId!));
    expect(moved).toMatchObject({ userId: ute.id, requestId: (await alphaRequest(ute.id)).id, kind: 'broker-reply' });
    const [uteCase] = await t.db
      .select()
      .from(cases)
      .where(eq(cases.id, (await alphaRequest(ute.id)).caseId));
    expect(uteCase).toMatchObject({ status: 'completed', outcome: 'no-data' });
    // The nameless receipt stays where it is.
    expect(await sweepUnmatched(engine)).toBe(0);
  });
});

describe('replies about a deleted account', () => {
  it('drops them, never lands them by the agent name in another account and never answers them', async () => {
    clock = new Date('2027-07-01T09:00:00Z');
    // The operator acts as every person's agent, so its name is in every letter; here it also has an account.
    const operator = { ...engine, config: { ...engine.config, TB_OPERATOR_NAME: 'Ivo Agent' } };
    const reader = { ...inbound, ignoreNames: ['Ivo Agent'] };
    const person = async (email: string, given: string, family: string) => {
      const user = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
      await saveProfile(t.db, t.vault, user.id, {
        country: 'DE',
        california: false,
        name: { given, family, alternates: [] },
        birthDate: null,
        intervalMonths: 3,
        includeNewBrokers: true,
      });
      await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: email }, true);
      await signAuthorization(t.db, t.vault, t.config, user.id, { signedName: `${given} ${family}`, locale: 'de' });
      await engineHandlers(operator)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      await drain();
      return user;
    };
    const letterAt = async (userId: string) => {
      const [row] = await t.db
        .select({ request: requests, letter: messages })
        .from(messages)
        .innerJoin(requests, eq(requests.id, messages.requestId))
        .innerJoin(cases, eq(cases.id, requests.caseId))
        .where(and(eq(cases.userId, userId), eq(cases.brokerId, 'alpha'), eq(messages.kind, 'request')));
      return row!;
    };
    const mail = (id: string, text: string, extra: { to?: string; subject?: string } = {}) =>
      ingestMail(reader, {
        messageId: `<${id}@alpha.example>`,
        inReplyTo: null,
        references: [],
        from: 'datenschutz@alpha.example',
        to: [extra.to ?? t.config.TB_REQUESTS_FROM],
        cc: [],
        subject: extra.subject ?? 'Ihre Anfrage',
        text,
        headers: {},
        attachments: [],
        authentication: { dkim: null, dmarc: 'pass', spf: null },
      });
    const stored = async (id: string) =>
      t.db
        .select()
        .from(messages)
        .where(eq(messages.messageIdHeader, `<${id}@alpha.example>`));

    const ivo = await person('ivo@example.org', 'Ivo', 'Agent');
    const dora = await person('dora@example.org', 'Dora', 'Gone');
    const doraLetter = await letterAt(dora.id);
    const doraAddress = `r-${doraLetter.letter.replyToken}@${t.config.TB_INBOUND_DOMAIN}`;
    const doraReference = requestReference(doraLetter.request.id);
    // Dora deletes her account, the way the app does it.
    await t.db.delete(users).where(eq(users.id, dora.id));
    await t.vault.shred(dora.id);

    // Her broker answers in her thread and names her and her agent: nobody's mail now, kept nowhere.
    const late = await mail('late', 'Dear Dora Gone, your agent Ivo Agent asked us. Please send your postal address.', {
      to: doraAddress,
      subject: `Re: Antrag · ${doraReference}`,
    });
    expect(late).toEqual({ status: 'ignored', messageId: null });
    expect(await stored('late')).toEqual([]);
    // With only her reference in the text it is just as much hers.
    const quoted = await mail('quoted', `Regarding ${doraReference}: request received. Ivo Agent`);
    expect(quoted.status).toBe('ignored');

    // One that reached Ivo's open case before (by his name as her agent) and carries her reference changes nothing
    // there: no answer with his details, no clarification, no status.
    const ivoLetter = await letterAt(ivo.id);
    const ivoKey = await t.vault.get(ivo.id);
    const strayId = uuidv7(clock.getTime() + 1);
    await t.db.insert(messages).values({
      id: strayId,
      userId: ivo.id,
      caseId: ivoLetter.request.caseId,
      requestId: ivoLetter.request.id,
      direction: 'inbound',
      kind: 'broker-reply',
      status: 'received',
      senderDomain: 'alpha.example',
      receivedAt: clock,
      ...encryptContent(t.vault, ivoKey, strayId, {
        from: 'datenschutz@alpha.example',
        to: [t.config.TB_REQUESTS_FROM],
        cc: [],
        subject: `Re: Antrag · ${doraReference}`,
        text: 'Dear Dora Gone, your agent Ivo Agent asked us. Please send your postal address.',
        headers: { 'authentication-results': 'dmarc=pass' },
        attachments: [],
      }),
    });
    const before = await t.db.select().from(messages).where(eq(messages.requestId, ivoLetter.request.id));
    await classifyInbound(operator, strayId);
    await drain();
    const after = await t.db.select().from(messages).where(eq(messages.requestId, ivoLetter.request.id));
    expect(after.filter((row) => row.direction === 'outbound')).toHaveLength(
      before.filter((row) => row.direction === 'outbound').length,
    );
    const events = await t.db.select().from(caseEvents).where(eq(caseEvents.caseId, ivoLetter.request.caseId));
    expect(events.at(-1)?.type).toBe('reply.unverified');

    // Without any mark, the agent's name alone assigns nothing, not even to the agent's own request ...
    const agentOnly = await mail('agent-only', 'Ihr Bevollmächtigter Ivo Agent hat uns geschrieben. Wir prüfen das.');
    expect(agentOnly.status).toBe('unmatched');
    // ... while the agent's own verified address does.
    const own = await mail('own', 'Zu ivo@example.org haben wir keine Daten gespeichert.');
    expect(own.status).toBe('matched');
    await drain();
    expect((await stored('own'))[0]).toMatchObject({ userId: ivo.id, requestId: (await letterAt(ivo.id)).request.id });

    // A reply to her stored before this rule existed goes with the next sweep.
    const key = await t.vault.ensure(SYSTEM_SUBJECT);
    const earlierId = uuidv7(clock.getTime());
    await t.db.insert(messages).values({
      id: earlierId,
      direction: 'inbound',
      kind: 'unmatched',
      status: 'classified',
      senderDomain: 'alpha.example',
      receivedAt: clock,
      ...encryptContent(t.vault, key, earlierId, {
        from: 'datenschutz@alpha.example',
        to: [doraAddress],
        cc: [],
        subject: `Re: Antrag · ${doraReference}`,
        text: 'Dear Dora Gone, your agent Ivo Agent asked us.',
        headers: {},
        attachments: [],
      }),
    });
    await sweepUnmatched(operator);
    expect(await t.db.select().from(messages).where(eq(messages.id, earlierId))).toEqual([]);
  });
});

describe("brokers that take only the person's own request", () => {
  it('get an e-mail from a person who runs the service themselves, and nothing from anybody else', async () => {
    clock = new Date('2027-08-01T09:00:00Z');
    const ownOnly: Broker = {
      ...catalog[0]!,
      id: 'ownonly',
      name: 'Own Only GmbH',
      website: 'https://ownonly.example',
      automation: 'assisted',
      removal: {
        ...catalog[0]!.removal,
        email: 'datenschutz@ownonly.example',
        formUrl: null,
        identifiers: ['name'],
        optionalIdentifiers: [],
        agents: 'not-accepted',
        identityCheck: 'may-request-id',
      },
    };
    const ctx: EngineContext = {
      ...engine,
      config: { ...engine.config, TB_OPERATOR_NAME: 'Selma Selbst' },
      catalog: [ownOnly],
      brokerById: new Map([[ownOnly.id, ownOnly]]),
    };
    const person = async (email: string, given: string, family: string) => {
      const user = await createUser(t.db, t.vault, { email, password: 'lange sichere passphrase', locale: 'de' });
      await saveProfile(t.db, t.vault, user.id, {
        country: 'DE',
        california: false,
        name: { given, family, alternates: [] },
        birthDate: null,
        intervalMonths: 3,
        includeNewBrokers: true,
      });
      await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: email }, true);
      await signAuthorization(t.db, t.vault, ctx.config, user.id, { signedName: `${given} ${family}`, locale: 'de' });
      await engineHandlers(ctx)[QUEUES.planUser]!({ payload: { userId: user.id } } as never);
      const [request] = await t.db
        .select({ id: requests.id, channel: requests.channel })
        .from(requests)
        .innerJoin(cases, eq(cases.id, requests.caseId))
        .where(and(eq(cases.userId, user.id), eq(cases.brokerId, 'ownonly')));
      return request;
    };

    // The operator's own request is their own, so it goes by e-mail and is written, not held.
    const selma = await person('selma@example.org', 'Selma', 'Selbst');
    expect(selma?.channel).toBe('email');
    expect(await composeRequest(ctx, selma!.id)).toBe('queued');
    const [letter] = await t.db
      .select()
      .from(messages)
      .where(and(eq(messages.requestId, selma!.id), eq(messages.kind, 'request')));
    expect(letter?.recipientDomain).toBe('ownonly.example');

    // Anybody else would write through an agent, which the broker refuses: no case at all.
    expect(await person('otto@example.org', 'Otto', 'Andere')).toBeUndefined();
  });
});
