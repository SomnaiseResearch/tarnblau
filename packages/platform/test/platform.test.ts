import { createHash } from 'node:crypto';
import { jobs, messages, oneTimeCodes, users } from '@tarnblau/db';
import { hashToken } from '@tarnblau/security';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addIdentifier,
  authorizationDocument,
  consumeCode,
  createLogger,
  createSession,
  createUser,
  currentAuthorization,
  findUserByEmail,
  issueCode,
  listIdentifiers,
  loadConfig,
  loadSubject,
  mailSettings,
  mayCreateAccount,
  messageContent,
  type OutboundContent,
  publicSignup,
  queueNotification,
  queueOutbound,
  rateLimit,
  replaceRecoveryCodes,
  resolveSession,
  saveProfile,
  signAuthorization,
  useRecoveryCode,
  userEmail,
} from '../src/index.ts';
import { createTestPlatform } from '../src/testing.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
beforeAll(async () => {
  t = await createTestPlatform();
});
afterAll(async () => {
  await t.close();
});

describe('accounts', () => {
  it('stores the e-mail encrypted and finds the user through the blind index', async () => {
    const user = await createUser(t.db, t.vault, {
      email: ' Mika@Example.org ',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    const [row] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(row!.emailEnc.toString('utf8')).not.toContain('mika');
    expect(await userEmail(t.vault, row!)).toBe('mika@example.org');
    expect((await findUserByEmail(t.db, t.vault, 'MIKA@example.org'))?.id).toBe(user.id);
    await expect(
      createUser(t.db, t.vault, { email: 'mika@example.org', password: 'x'.repeat(12), locale: 'en' }),
    ).rejects.toThrow('email-taken');
  });

  it('creates sessions stored as digests, with expiry', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'session@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const { token, session } = await createSession(t.db, user.id, 'full', 'test-agent');
    expect(session.id).not.toBe(token);
    expect((await resolveSession(t.db, token))?.user.id).toBe(user.id);
    expect(await resolveSession(t.db, token, new Date(Date.now() + 31 * 86_400_000))).toBeNull();
    expect(await resolveSession(t.db, 'not-a-token')).toBeNull();
  });

  it('checks one-time codes with an attempt limit', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'codes@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const code = await issueCode(t.db, t.vault, user.id, 'verify-email');
    expect(await consumeCode(t.db, t.vault, user.id, 'verify-email', '00000000')).toEqual({ ok: false });
    expect(await consumeCode(t.db, t.vault, user.id, 'verify-email', code)).toEqual({ ok: true, targetId: null });
    expect(await consumeCode(t.db, t.vault, user.id, 'verify-email', code)).toEqual({ ok: false });
    // Only a keyed hash is stored: the 8 digits cannot be recovered from a copy of the database.
    const [stored] = await t.db.select().from(oneTimeCodes).where(eq(oneTimeCodes.userId, user.id));
    expect(stored!.codeHash).not.toBe(hashToken(`verify-email::${code}`));
    expect(stored!.codeHash).toMatch(/^[0-9a-f]{64}$/);
    const burned = await issueCode(t.db, t.vault, user.id, 'verify-email');
    for (let i = 0; i < 5; i++) await consumeCode(t.db, t.vault, user.id, 'verify-email', '11111111');
    expect(await consumeCode(t.db, t.vault, user.id, 'verify-email', burned)).toEqual({ ok: false });
  });

  it('uses recovery codes once and limits rates per window', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'recovery@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const codes = await replaceRecoveryCodes(t.db, t.vault, user.id);
    expect(codes).toHaveLength(10);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(await useRecoveryCode(t.db, t.vault, user.id, codes[0]!)).toBe(true);
    expect(await useRecoveryCode(t.db, t.vault, user.id, codes[0]!)).toBe(false);
    const now = new Date('2026-12-06T10:00:00Z');
    expect(await rateLimit(t.db, 'login:x', 2, 60, now)).toBe(true);
    expect(await rateLimit(t.db, 'login:x', 2, 60, now)).toBe(true);
    expect(await rateLimit(t.db, 'login:x', 2, 60, now)).toBe(false);
    expect(await rateLimit(t.db, 'login:x', 2, 60, new Date(now.getTime() + 61_000))).toBe(true);
  });
});

describe('profiles, identifiers and the authorisation', () => {
  it('keeps everything encrypted, signs the authorisation and shreds on deletion', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'owner@example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    await saveProfile(t.db, t.vault, user.id, {
      country: 'DE',
      california: true,
      name: { given: ' Mika ', family: 'Muster', alternates: ['Mika Beispiel'] },
      birthDate: null,
      intervalMonths: 3,
      includeNewBrokers: true,
    });
    await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: 'owner@example.org' }, true);
    const phone = await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'phone', value: '0151 12345678' });
    const again = await addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'phone', value: '+49 151 12345678' });
    expect(again).toEqual({ id: phone.id, created: false });
    await expect(addIdentifier(t.db, t.vault, user.id, 'DE', { kind: 'email', value: 'nope' })).rejects.toThrow(
      'invalid-email',
    );

    const subject = await loadSubject(t.db, t.vault, user.id);
    expect(subject?.name).toEqual({ given: 'Mika', family: 'Muster', alternates: ['Mika Beispiel'] });
    expect(subject?.california).toBe(false);
    expect(subject?.identifiers.map((i) => [i.kind, i.verified])).toEqual([
      ['email', true],
      ['phone', true],
    ]);

    await expect(
      signAuthorization(t.db, t.vault, t.config, user.id, { signedName: 'Someone Else', locale: 'de' }),
    ).rejects.toThrow('signature-mismatch');
    const signed = await signAuthorization(t.db, t.vault, t.config, user.id, {
      signedName: 'mika  muster',
      locale: 'de',
    });
    expect(signed.documentSha256).toMatch(/^[0-9a-f]{64}$/);
    const current = await currentAuthorization(t.db, user.id);
    expect((await authorizationDocument(t.vault, current!)).subarray(0, 5).toString()).toBe('%PDF-');

    await t.vault.shred(user.id);
    await expect(listIdentifiers(t.db, t.vault, user.id)).rejects.toThrow();
  });

  it('queues outbound messages with encrypted content', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'mail@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const row = await queueNotification(t.db, t.vault, {
      userId: user.id,
      content: {
        from: { name: 'Tarnblau', address: 'hello@tarnblau.example' },
        to: ['mail@example.org'],
        replyTo: null,
        subject: 'Your code',
        text: 'Code 12345678',
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
      },
      messageIdDomain: 'tarnblau.example',
    });
    expect(row.messageIdHeader).toBe(`<${row.id}@tarnblau.example>`);
    const [stored] = await t.db.select().from(messages).where(eq(messages.id, row.id));
    expect(stored!.contentEnc!.toString('utf8')).not.toContain('12345678');
    expect((await messageContent(t.vault, stored!))?.subject).toBe('Your code');
    // Account mails can carry codes, so they keep no digest at all; letters keep a keyed one.
    expect(stored!.contentSha256).toBeNull();
    const queued = await t.db.select().from(jobs).where(eq(jobs.queue, 'message.send'));
    expect(queued.some((job) => job.payload.messageId === row.id)).toBe(true);
    // Messages stored before HTML mails have no html field and still decrypt.
    expect((await messageContent<OutboundContent>(t.vault, stored!))?.html).toBeUndefined();
  });

  it('stores the HTML part encrypted next to the text', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'html@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const html = '<!DOCTYPE html><html lang="en"><body><p>Code 87654321</p></body></html>';
    const row = await queueNotification(t.db, t.vault, {
      userId: user.id,
      content: {
        from: { name: 'Tarnblau', address: 'hello@tarnblau.example' },
        to: ['html@example.org'],
        replyTo: null,
        subject: 'Your code',
        text: 'Code 87654321',
        html,
        inReplyTo: null,
        references: [],
        attachAuthorization: null,
      },
      messageIdDomain: 'tarnblau.example',
    });
    const [stored] = await t.db.select().from(messages).where(eq(messages.id, row.id));
    expect(stored!.contentEnc!.toString('utf8')).not.toContain('<html');
    expect((await messageContent<OutboundContent>(t.vault, stored!))?.html).toBe(html);
  });

  it('keeps a keyed digest of letters', async () => {
    const user = await createUser(t.db, t.vault, {
      email: 'letter@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const content = {
      from: { name: 'Tarnblau', address: 'requests@tarnblau.example' },
      to: ['privacy@broker.example'],
      replyTo: 'r-abcdefghijklmnopqrst@in.tarnblau.example',
      subject: 'Erasure request',
      text: 'Please erase the data of Erika Mustermann.',
      inReplyTo: null,
      references: [],
      attachAuthorization: null,
    };
    const letter = await queueOutbound(t.db, t.vault, {
      userId: user.id,
      kind: 'request',
      content,
      messageIdDomain: 'tarnblau.example',
    });
    const plain = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    expect(letter.contentSha256).toBe(t.vault.index('messages.content', JSON.stringify(content)).toString('hex'));
    expect(letter.contentSha256).not.toBe(plain);
  });
});

describe('configuration', () => {
  it('treats empty variables as unset and refuses an incomplete production setup', () => {
    const config = loadConfig({ TB_ENV: 'test', TB_OPERATOR_NAME: '', TB_RETENTION_SECURITY_LOG_MONTHS: ' ' });
    expect(config.TB_OPERATOR_NAME).toBe('Tarnblau (local development)');
    expect(config.TB_RETENTION_SECURITY_LOG_MONTHS).toBe(12);
    expect(() => loadConfig({ TB_ENV: 'production', TB_OPERATOR_NAME: '' })).toThrow(/TB_OPERATOR_NAME/);
  });

  it('needs no reply domain in mailbox mode', () => {
    const production = {
      TB_ENV: 'production',
      TB_PUBLIC_ORIGIN: 'https://tarnblau.example',
      TB_OPERATOR_NAME: 'Erika Beispiel',
      TB_OPERATOR_ADDRESS: 'Musterweg 1, 10115 Berlin',
      TB_OPERATOR_EMAIL: 'privacy@tarnblau.example',
      TB_REQUESTS_FROM: 'erika@mailbox.example',
      TB_ACCOUNT_FROM: 'erika@mailbox.example',
    };
    expect(() => loadConfig(production)).toThrow(/TB_INBOUND_DOMAIN/);
    expect(loadConfig({ ...production, TB_MAIL_MODE: 'mailbox' }).TB_MAIL_MODE).toBe('mailbox');
  });

  it('takes an own app host, https in production, and gives mails its origin', () => {
    const production = {
      TB_ENV: 'production',
      TB_PUBLIC_ORIGIN: 'https://tarnblau.example',
      TB_OPERATOR_NAME: 'Erika Beispiel',
      TB_OPERATOR_ADDRESS: 'Musterweg 1, 10115 Berlin',
      TB_OPERATOR_EMAIL: 'privacy@tarnblau.example',
      TB_REQUESTS_FROM: 'erika@mailbox.example',
      TB_ACCOUNT_FROM: 'erika@mailbox.example',
      TB_MAIL_MODE: 'mailbox',
    };
    expect(() => loadConfig({ ...production, TB_APP_ORIGIN: 'http://app.tarnblau.example' })).toThrow(/TB_APP_ORIGIN/);
    const split = loadConfig({ ...production, TB_APP_ORIGIN: 'https://app.tarnblau.example/' });
    expect(mailSettings(split).appOrigin).toBe('https://app.tarnblau.example');
    expect(mailSettings(loadConfig({ ...production, TB_APP_ORIGIN: '' })).appOrigin).toBe('https://tarnblau.example');
  });

  it('keeps public sign-up closed in production unless it is enabled', () => {
    expect(publicSignup({ TB_ENV: 'production', TB_PUBLIC_SIGNUP: undefined })).toBe(false);
    expect(publicSignup({ TB_ENV: 'production', TB_PUBLIC_SIGNUP: '1' })).toBe(true);
    expect(publicSignup({ TB_ENV: 'development', TB_PUBLIC_SIGNUP: undefined })).toBe(true);
    expect(publicSignup({ TB_ENV: 'test', TB_PUBLIC_SIGNUP: '0' })).toBe(false);
  });

  it('lets only listed addresses sign up while public sign-up is closed', () => {
    const closed = loadConfig({
      TB_ENV: 'test',
      TB_PUBLIC_SIGNUP: '0',
      TB_SIGNUP_ALLOWLIST: ' Erika@Example.org , mika@example.org,',
    });
    expect([...closed.TB_SIGNUP_ALLOWLIST]).toEqual(['erika@example.org', 'mika@example.org']);
    expect(mayCreateAccount(closed, ' ERIKA@example.org')).toBe(true);
    expect(mayCreateAccount(closed, 'someone@example.org')).toBe(false);
    expect(mayCreateAccount({ ...closed, TB_PUBLIC_SIGNUP: '1' }, 'someone@example.org')).toBe(true);
    expect(loadConfig({ TB_ENV: 'test' }).TB_SIGNUP_ALLOWLIST.size).toBe(0);
  });
});

describe('mail settings', () => {
  it('passes brand, origin and operator details to the HTML mails', () => {
    const config = loadConfig({
      TB_ENV: 'test',
      TB_BRAND_NAME: 'Erase Me',
      TB_PUBLIC_ORIGIN: 'https://erase.example/',
      TB_OPERATOR_NAME: 'Example Operator GmbH',
      TB_OPERATOR_ADDRESS: 'Example Street 1, 10115 Berlin',
      TB_OPERATOR_REGISTER: 'Amtsgericht Berlin, HRB 1',
      TB_OPERATOR_REPRESENTATIVE: ' ',
    });
    expect(mailSettings(config)).toEqual({
      brand: 'Erase Me',
      origin: 'https://erase.example',
      appOrigin: 'https://erase.example',
      operator: {
        name: 'Example Operator GmbH',
        address: 'Example Street 1, 10115 Berlin',
        legal: ['Amtsgericht Berlin, HRB 1'],
      },
    });
  });
});

describe('logger', () => {
  it('never lets a field replace the message, level or service of a line', () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      createLogger('test').info('stored', { message: 'm-1', level: 'debug', service: 'x', email: 'a@example.org' });
    } finally {
      spy.mockRestore();
    }
    expect(JSON.parse(writes[0]!)).toMatchObject({
      level: 'info',
      service: 'test',
      message: 'stored',
      field_message: 'm-1',
      field_level: 'debug',
      field_service: 'x',
      email: '[redacted]',
    });
  });
});
