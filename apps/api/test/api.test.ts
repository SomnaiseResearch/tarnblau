import type { Broker } from '@tarnblau/catalog';
import { requestReference, TERMS_VERSION, uuidv7 } from '@tarnblau/core';
import {
  auditEvents,
  authorizations,
  caseEvents,
  cases,
  dataKeys,
  jobs,
  messages,
  requests,
  sessions,
  users,
} from '@tarnblau/db';
import { visibleText } from '@tarnblau/mail/testing';
import {
  addIdentifier,
  createInvitation,
  createUser,
  digestUnsubscribeUrl,
  encryptContent,
  findUserByEmail,
  type InboundContent,
  isInvited,
  memoryLogger,
  messageContent,
  type OutboundContent,
  QUEUES,
  SYSTEM_SUBJECT,
  saveProfile,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { base32Decode, hotp } from '@tarnblau/security';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';

const origin = 'http://localhost:3000';
let t: Awaited<ReturnType<typeof createTestPlatform>>;
let app: ReturnType<typeof createApp>;
let clock = new Date('2026-12-06T10:00:00Z');
let ip = 1;

const catalog: Broker[] = [];
const brokerById = new Map<string, Broker>();

beforeAll(async () => {
  t = await createTestPlatform();
  app = createApp({
    db: t.db,
    vault: t.vault,
    config: t.config,
    logger: memoryLogger(),
    catalog,
    brokerById,
    now: () => clock,
    trustProxy: true,
  });
});
afterAll(async () => {
  await t.close();
});

// biome-ignore lint/suspicious/noExplicitAny: JSON responses are asserted field by field in the tests.
type Json = any;

class Client {
  cookie = '';
  readonly forwarded = `203.0.113.${ip++}`;
  async call(
    method: string,
    path: string,
    json?: unknown,
    headers: Record<string, string> = {},
  ): Promise<{ status: number; body: Json; headers: Headers }> {
    const response = await app.request(path, {
      method,
      headers: {
        origin,
        'x-forwarded-for': this.forwarded,
        ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : undefined,
    });
    const set = response.headers.get('set-cookie');
    if (set) {
      const value = set.split(';')[0]!;
      this.cookie = value.endsWith('=') ? '' : value;
    }
    const type = response.headers.get('content-type') ?? '';
    return {
      status: response.status,
      body: type.includes('json') ? await response.json() : await response.arrayBuffer(),
      headers: response.headers,
    };
  }
}

async function lastMail(): Promise<OutboundContent> {
  const [row] = await t.db
    .select()
    .from(messages)
    .where(eq(messages.kind, 'notification'))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  return (await messageContent<OutboundContent>(t.vault, row!))!;
}

async function lastCode(): Promise<string> {
  return (await lastMail()).text.match(/\b(\d{8})\b/)![1]!;
}

/** What the sign-up form sends with every account: the accepted terms and the confirmed age. */
const consent = { acceptTerms: true, adult: true } as const;

async function signedIn(email: string) {
  const client = new Client();
  await client.call('POST', '/api/auth/signup', {
    ...consent,
    email,
    password: 'lange sichere passphrase',
    locale: 'de',
  });
  const result = await client.call('POST', '/api/auth/verify', { email, code: await lastCode() });
  expect(result.body).toEqual({ status: 'signed-in' });
  return client;
}

describe('sign-up on a private instance', () => {
  function privateApp(allowlist: string[]) {
    const config = { ...t.config, TB_PUBLIC_SIGNUP: '0' as const, TB_SIGNUP_ALLOWLIST: new Set(allowlist) };
    const instance = createApp({
      db: t.db,
      vault: t.vault,
      config,
      logger: memoryLogger(),
      catalog,
      brokerById,
      now: () => clock,
      trustProxy: true,
    });
    const post = (path: string, payload: object) =>
      instance.request(path, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${ip++}` },
        body: JSON.stringify(payload),
      });
    const signup = (email: string, password = 'lange sichere passphrase') =>
      post('/api/auth/signup', { ...consent, email, password, locale: 'de' });
    return Object.assign(signup, {
      verify: (email: string, code: string) => post('/api/auth/verify', { email, code }),
    });
  }

  it('is closed without an allowlist', async () => {
    expect((await privateApp([])('erika.privat@example.org')).status).toBe(403);
  });

  it('accepts only listed addresses and answers everyone else alike', async () => {
    // The allowlist arrives normalised from loadConfig; the typed address may differ in case.
    const signup = privateApp(['eingeladen@example.org']);
    const invited = await signup('Eingeladen@Example.org');
    expect(invited.status).toBe(202);
    expect(await findUserByEmail(t.db, t.vault, 'eingeladen@example.org')).not.toBeNull();
    expect((await lastMail()).to).toEqual(['eingeladen@example.org']);

    const stranger = await signup('fremd@example.org');
    expect(stranger.status).toBe(202);
    expect(await stranger.json()).toEqual({ status: 'verification-sent' });
    expect(await findUserByEmail(t.db, t.vault, 'fremd@example.org')).toBeNull();
    expect((await lastMail()).to).toEqual(['eingeladen@example.org']);
    // A weak password is refused for listed and unlisted addresses alike.
    expect((await signup('fremd@example.org', '12345678')).status).toBe(422);
  });

  it('lets an invited address join without an allowlist and uses the invitation up once verified', async () => {
    const host = await createUser(t.db, t.vault, {
      email: 'gastgeber@example.org',
      password: 'x'.repeat(16),
      locale: 'de',
    });
    await createInvitation(t.db, t.vault, { email: 'gast@example.org', locale: 'de', invitedBy: host.id, now: clock });
    const signup = privateApp([]);
    expect((await signup('Gast@example.org')).status).toBe(202);
    expect(await findUserByEmail(t.db, t.vault, 'gast@example.org')).not.toBeNull();
    const code = await lastCode();
    const stranger = await signup('ungeladen@example.org');
    expect(await stranger.json()).toEqual({ status: 'verification-sent' });
    expect(await findUserByEmail(t.db, t.vault, 'ungeladen@example.org')).toBeNull();
    expect((await signup.verify('gast@example.org', code)).status).toBe(200);
    expect(await isInvited(t.db, t.vault, 'gast@example.org', clock)).toBe(false);
    // With no invitation open, the private instance is closed again.
    expect((await signup('spaeter@example.org')).status).toBe(403);
  });
});

describe('sign-up and sign-in', () => {
  it('replaces the session of a browser that signs in again', async () => {
    const client = await signedIn('zweimal@example.org');
    const user = await findUserByEmail(t.db, t.vault, 'zweimal@example.org');
    const count = async () => (await t.db.select().from(sessions).where(eq(sessions.userId, user!.id))).length;
    expect(await count()).toBe(1);
    const again = await client.call('POST', '/api/auth/login', {
      email: 'zweimal@example.org',
      password: 'lange sichere passphrase',
    });
    expect(again.body).toEqual({ status: 'signed-in' });
    expect(await count()).toBe(1);
    // A second browser keeps its own session.
    const other = new Client();
    await other.call('POST', '/api/auth/login', { email: 'zweimal@example.org', password: 'lange sichere passphrase' });
    expect(await count()).toBe(2);

    // Signing in again from the same browser User-Agent (even without the old cookie, e.g. after clearing cookies)
    // replaces that browser's existing session instead of accumulating duplicate device entries, while a different
    // browser/device keeps its own session.
    const chromeUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0';
    const safariUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1';
    const chrome1 = new Client();
    await chrome1.call(
      'POST',
      '/api/auth/login',
      { email: 'zweimal@example.org', password: 'lange sichere passphrase' },
      { 'user-agent': chromeUa },
    );
    const chrome2 = new Client();
    await chrome2.call(
      'POST',
      '/api/auth/login',
      { email: 'zweimal@example.org', password: 'lange sichere passphrase' },
      { 'user-agent': chromeUa },
    );
    const safari = new Client();
    await safari.call(
      'POST',
      '/api/auth/login',
      { email: 'zweimal@example.org', password: 'lange sichere passphrase' },
      { 'user-agent': safariUa },
    );
    const acc = await safari.call('GET', '/api/account');
    const chromeSessions = acc.body.sessions.filter((s: { userAgent: string | null }) => s.userAgent === chromeUa);
    const safariSessions = acc.body.sessions.filter((s: { userAgent: string | null }) => s.userAgent === safariUa);
    expect(chromeSessions).toHaveLength(1);
    expect(safariSessions).toHaveLength(1);
  });

  it('verifies the address with a code and starts a session', async () => {
    const client = new Client();
    const signup = await client.call('POST', '/api/auth/signup', {
      ...consent,
      email: 'Mika@Example.org',
      password: 'lange sichere passphrase',
      locale: 'de',
    });
    expect(signup.status).toBe(202);
    expect(client.cookie).toBe('');
    const mail = await lastMail();
    expect(mail.to).toEqual(['mika@example.org']);
    expect(mail.subject).toBe('Bestätige deine E-Mail-Adresse');
    // The HTML part is stored encrypted next to the text and shows the same code.
    expect(visibleText(mail.html ?? '')).toContain(await lastCode());
    expect(mail.html).toContain('<html lang="de"');
    expect(
      (await client.call('POST', '/api/auth/verify', { email: 'mika@example.org', code: '00000000' })).status,
    ).toBe(400);
    const verified = await client.call('POST', '/api/auth/verify', {
      email: 'mika@example.org',
      code: await lastCode(),
    });
    expect(verified.body).toEqual({ status: 'signed-in' });
    expect(client.cookie).toMatch(/^tb_session=/);
    const session = await client.call('GET', '/api/auth/session');
    expect(session.body.user).toMatchObject({ email: 'mika@example.org', verified: true, mfa: false, locale: 'de' });
  });

  it('stores the accepted terms version and the confirmed age, and needs both', async () => {
    const client = new Client();
    const missing = await client.call('POST', '/api/auth/signup', {
      email: 'terms@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    expect(missing.status).toBe(422);
    await client.call('POST', '/api/auth/signup', {
      ...consent,
      email: 'terms@example.org',
      password: 'lange sichere passphrase',
      locale: 'en',
    });
    const [row] = await t.db
      .select()
      .from(users)
      .where(isNotNull(users.termsAcceptedAt))
      .orderBy(desc(users.createdAt))
      .limit(1);
    expect(row).toMatchObject({ termsVersion: TERMS_VERSION, termsLocale: 'en' });
    expect(row!.adultConfirmedAt).toEqual(row!.termsAcceptedAt);
  });

  it('renews the session cookie whenever the server extends the session', async () => {
    const client = await signedIn('renew@example.org');
    clock = new Date(clock.getTime() + 2 * 3600_000);
    const response = await client.call('GET', '/api/profile');
    expect(response.status).toBe(200);
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toMatch(/^tb_session=/);
    const maxAge = Number(/Max-Age=(\d+)/.exec(header)?.[1]);
    expect(maxAge).toBeGreaterThan(14 * 86_400 - 120);
    expect(maxAge).toBeLessThanOrEqual(14 * 86_400);
    // Within the same minute nothing changes, so no cookie is sent.
    expect((await client.call('GET', '/api/profile')).headers.get('set-cookie')).toBeNull();
  });

  it('answers a duplicate sign-up like a new one and mails the owner instead', async () => {
    const client = new Client();
    const result = await client.call('POST', '/api/auth/signup', {
      ...consent,
      email: 'mika@example.org',
      password: 'andere sichere passphrase',
      locale: 'en',
    });
    expect(result).toMatchObject({ status: 202, body: { status: 'verification-sent' } });
    expect((await lastMail()).subject).toBe('Registrierungsversuch bei Tarnblau');
  });

  it('rejects weak passwords, cross-origin writes and wrong credentials', async () => {
    const client = new Client();
    expect(
      (
        await client.call('POST', '/api/auth/signup', {
          ...consent,
          email: 'weak@example.org',
          password: 'short',
          locale: 'en',
        })
      ).body,
    ).toEqual({
      error: 'password-too-short',
    });
    expect(
      (
        await client.call(
          'POST',
          '/api/auth/login',
          { email: 'x@example.org', password: 'y' },
          { origin: 'https://evil.example' },
        )
      ).status,
    ).toBe(403);
    const wrong = await client.call('POST', '/api/auth/login', {
      email: 'mika@example.org',
      password: 'falsches passwort!',
    });
    expect(wrong).toMatchObject({ status: 401, body: { error: 'invalid-credentials' } });
    const unknown = await client.call('POST', '/api/auth/login', {
      email: 'nobody@example.org',
      password: 'falsches passwort!',
    });
    expect(unknown).toMatchObject({ status: 401, body: { error: 'invalid-credentials' } });
  });

  it('limits sign-up attempts per client', async () => {
    const client = new Client();
    let last = 0;
    for (let i = 0; i < 11; i++) {
      last = (
        await client.call('POST', '/api/auth/signup', {
          ...consent,
          email: `burst${i}@example.org`,
          password: 'lange sichere passphrase',
          locale: 'en',
        })
      ).status;
    }
    expect(last).toBe(429);
  });

  it('requires the second factor once TOTP is enabled', async () => {
    const client = await signedIn('mfa@example.org');
    const setup = await client.call('POST', '/api/account/mfa/setup', {});
    const secret = base32Decode(setup.body.secret);
    const counter = Math.floor(clock.getTime() / 30_000);
    const confirm = await client.call('POST', '/api/account/mfa/confirm', { code: hotp(secret, counter) });
    expect(confirm.body.recoveryCodes).toHaveLength(10);
    await client.call('POST', '/api/auth/logout', {});
    const login = await client.call('POST', '/api/auth/login', {
      email: 'mfa@example.org',
      password: 'lange sichere passphrase',
    });
    expect(login.body).toEqual({ status: 'mfa-required' });
    expect((await client.call('GET', '/api/profile')).status).toBe(401);
    expect((await client.call('POST', '/api/auth/mfa', { code: hotp(secret, counter) })).status).toBe(400);
    clock = new Date(clock.getTime() + 30_000);
    const second = await client.call('POST', '/api/auth/mfa', { code: hotp(secret, counter + 1) });
    expect(second.body).toEqual({ status: 'signed-in' });
    expect((await client.call('GET', '/api/profile')).status).toBe(200);
  });

  it('resets a forgotten password with a mailed code and signs out other devices', async () => {
    const first = await signedIn('reset@example.org');
    const other = new Client();
    await other.call('POST', '/api/auth/reset/request', { email: 'reset@example.org' });
    const reset = await other.call('POST', '/api/auth/reset/confirm', {
      email: 'reset@example.org',
      code: await lastCode(),
      password: 'neue sichere passphrase',
    });
    expect(reset.body).toEqual({ status: 'signed-in' });
    expect((await first.call('GET', '/api/profile')).status).toBe(401);
    expect((await lastMail()).subject).toBe('Dein Passwort wurde geändert');
  });
});

describe('onboarding', () => {
  it('collects the data once, verifies extra addresses and activates with the signed authorisation', async () => {
    const client = await signedIn('owner@example.org');
    expect((await client.call('GET', '/api/profile')).body.profile).toBeNull();
    const saved = await client.call('PUT', '/api/profile', {
      country: 'DE',
      name: { given: 'Mika', family: 'Muster' },
      intervalMonths: 3,
    });
    expect(saved.status).toBe(200);
    // The account address goes into requests only after an explicit choice (Art. 25(2) GDPR).
    expect((await client.call('GET', '/api/profile')).body).toMatchObject({
      loginEmail: 'owner@example.org',
      usesLoginEmail: false,
      identifiers: [],
    });
    expect((await client.call('PUT', '/api/profile/login-email', { use: true })).body).toEqual({
      usesLoginEmail: true,
    });
    const address = await client.call('POST', '/api/profile/identifiers', {
      kind: 'address',
      value: { street: 'Musterweg 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' },
    });
    expect(address.status).toBe(201);
    const extra = await client.call('POST', '/api/profile/identifiers', { kind: 'email', value: 'old@example.org' });
    expect((await lastMail()).to).toEqual(['old@example.org']);
    expect(
      (await client.call('POST', `/api/profile/identifiers/${extra.body.id}/verify`, { code: '12345678' })).status,
    ).toBe(400);
    expect(
      (await client.call('POST', `/api/profile/identifiers/${extra.body.id}/verify`, { code: await lastCode() }))
        .status,
    ).toBe(200);
    const profile = await client.call('GET', '/api/profile');
    expect(profile.body.identifiers.map((i: { kind: string; verified: boolean }) => [i.kind, i.verified])).toEqual([
      ['email', true],
      ['address', true],
      ['email', true],
    ]);
    expect(profile.body.profile.optionalKinds).toEqual([]);
    const optional = await client.call('PUT', '/api/profile/optional-kinds', { kinds: ['address', 'phone', 'name'] });
    expect(optional.body).toEqual({ optionalKinds: ['address', 'phone'] });
    expect((await client.call('PUT', '/api/profile/optional-kinds', { kinds: ['passport'] })).status).toBe(422);
    // Every e-mail address can be removed, the last one too.
    for (const item of profile.body.identifiers.filter((i: { kind: string }) => i.kind === 'email')) {
      expect((await client.call('DELETE', `/api/profile/identifiers/${item.id}`)).status).toBe(200);
    }
    expect((await client.call('GET', '/api/profile')).body.usesLoginEmail).toBe(false);
    await client.call('PUT', '/api/profile/login-email', { use: true });

    const sign = { signedName: 'Mika Muster', locale: 'de', accept: true };
    expect(
      (await client.call('POST', '/api/profile/authorization', { ...sign, signedName: 'Someone', typed: true })).body,
    ).toEqual({ error: 'signature-mismatch' });
    // Without a drawn signature the typed name counts only when the person chose that alternative.
    expect((await client.call('POST', '/api/profile/authorization', sign)).status).toBe(422);
    // A dot is not a signature.
    const dot = { aspect: 3, strokes: [[[0.5, 0.5]]] };
    expect((await client.call('POST', '/api/profile/authorization', { ...sign, signature: dot })).status).toBe(422);
    const signature = {
      aspect: 3,
      strokes: [
        [
          [0.1, 0.6],
          [0.25, 0.2],
          [0.4, 0.7],
          [0.6, 0.3],
          [0.85, 0.55],
        ],
      ],
    };
    const signed = await client.call('POST', '/api/profile/authorization', { ...sign, signature });
    expect(signed).toMatchObject({ status: 201, body: { status: 'active' } });
    const [stored] = await t.db.select().from(authorizations).where(eq(authorizations.id, signed.body.authorizationId));
    expect(stored).toMatchObject({ signatureMethod: 'drawn', version: '2026-12-5' });
    expect(stored!.signatureEnc).not.toBeNull();
    const queued = await t.db.select().from(jobs).where(eq(jobs.queue, 'plan.user'));
    expect(queued.length).toBeGreaterThan(0);
    const pdf = await client.call('GET', '/api/profile/authorization/pdf');
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(
      Buffer.from(pdf.body as ArrayBuffer)
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    const summary = await client.call('GET', '/api/dashboard/summary');
    expect(summary.body.profile.status).toBe('active');
    expect((await client.call('GET', '/api/admin/review')).status).toBe(403);
    const missing = await client.call('POST', '/api/dashboard/cases/01938a00-0000-7000-8000-00000000abcd/repeat', {});
    expect(missing.status).toBe(404);
  });
});

describe('changed terms', () => {
  it('reports the accepted and the current version and records a new consent', async () => {
    const client = await signedIn('changed-terms@example.org');
    const session = await client.call('GET', '/api/auth/session');
    expect(session.body.terms).toEqual({ accepted: TERMS_VERSION, current: TERMS_VERSION });
    await t.db.update(users).set({ termsVersion: '2026-01-01' }).where(eq(users.id, session.body.user.id));
    expect((await client.call('GET', '/api/auth/session')).body.terms.accepted).toBe('2026-01-01');
    expect((await client.call('POST', '/api/account/terms', { accept: false, locale: 'de' })).status).toBe(422);
    const accepted = await client.call('POST', '/api/account/terms', { accept: true, locale: 'en' });
    expect(accepted.body).toEqual({ status: 'accepted', version: TERMS_VERSION });
    const [row] = await t.db.select().from(users).where(eq(users.id, session.body.user.id));
    expect(row).toMatchObject({ termsVersion: TERMS_VERSION, termsLocale: 'en' });
    expect((await client.call('GET', '/api/auth/session')).body.terms.accepted).toBe(TERMS_VERSION);
  });
});

describe('cases that wait for the person', () => {
  it('tells form and post brokers and demands for a form or an original apart from cases with our team', async () => {
    const client = await signedIn('waiting@example.org');
    const userId: string = (await client.call('GET', '/api/auth/session')).body.user.id;
    brokerById.set('post-only', { id: 'post-only', name: 'Post Only', automation: 'assisted' } as Broker);
    const open = async (brokerId: string, types: string[]) => {
      const id = uuidv7();
      await t.db.insert(cases).values({ id, userId, brokerId, status: 'action-needed' });
      for (const [index, type] of types.entries()) {
        const createdAt = new Date(clock.getTime() + index * 1000);
        await t.db.insert(caseEvents).values({ id: uuidv7(), caseId: id, userId, type, data: {}, createdAt });
      }
      return id;
    };
    const form = await open('mail-a', ['request.sent', 'reply.form-required']);
    const original = await open('mail-b', ['request.sent', 'reply.authorization-original', 'reply.ignored']);
    // A later reply or delivery failure that needs our team takes over from an earlier demand for the form.
    const team = await open('mail-c', ['reply.form-required', 'reply.review']);
    const failed = await open('mail-e', ['reply.form-required', 'request.failed']);
    const post = await open('post-only', ['case.created']);
    const identity = await open('mail-d', ['request.sent', 'reply.identity-requested', 'reply.identity-insisted']);
    // A cancelled case that used to have an outcome must not inflate completed outcome totals.
    await t.db.insert(cases).values({
      id: uuidv7(),
      userId,
      brokerId: 'cancelled-old',
      status: 'cancelled',
      outcome: 'deleted',
    });
    const list = (await client.call('GET', '/api/dashboard/cases')).body.cases as Array<{
      id: string;
      selfService: string;
    }>;
    const reason = (id: string) => list.find((item) => item.id === id)?.selfService;
    expect([reason(form), reason(original), reason(team), reason(failed), reason(post), reason(identity)]).toEqual([
      'form',
      'original',
      null,
      null,
      'assisted',
      'identity',
    ]);
    const { totals } = (await client.call('GET', '/api/dashboard/summary')).body;
    expect(totals).toMatchObject({ needsYou: 3, selfService: 1, handledByTeam: 2, brokers: 5, deleted: 0 });
    expect((await client.call('GET', `/api/dashboard/cases/${original}`)).body.case.selfService).toBe('original');

    // The operator review queue puts email cases needing review ahead of assisted form/post routes.
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, userId));
    const review = await client.call('GET', '/api/admin/review');
    const reviewIds = (review.body.cases as Array<{ id: string }>).map((item) => item.id);
    expect(reviewIds.indexOf(team)).toBeLessThan(reviewIds.indexOf(post));
    expect(reviewIds.indexOf(failed)).toBeLessThan(reviewIds.indexOf(post));
    expect(
      (review.body.cases as Array<{ id: string; reviewEvent: string }>).find((item) => item.id === failed),
    ).toMatchObject({
      reviewEvent: 'request.failed',
    });
  });
});

describe('requests the person files themselves', () => {
  it('queues the step for the engine and accepts only reports that fit the request', async () => {
    const client = await signedIn('selbst@example.org');
    const userId: string = (await client.call('GET', '/api/auth/session')).body.user.id;
    brokerById.set('self-form', { id: 'self-form', name: 'Self Form', automation: 'assisted' } as Broker);
    const caseId = uuidv7();
    const requestId = uuidv7();
    await t.db.insert(cases).values({ id: caseId, userId, brokerId: 'self-form', status: 'action-needed' });
    await t.db
      .insert(caseEvents)
      .values({ id: uuidv7(), caseId, userId, type: 'case.created', data: {}, createdAt: clock });
    await t.db.insert(requests).values({
      id: requestId,
      caseId,
      round: 1,
      channel: 'assisted',
      status: 'draft',
      language: 'de',
      jurisdiction: 'gdpr',
      identifierIds: [],
    });
    const queued = async () =>
      (await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.personAction)).orderBy(asc(jobs.id))).map(
        (job) => job.payload,
      );

    // Nothing filed yet: no report.
    expect((await client.call('POST', `/api/dashboard/cases/${caseId}/outcome`, { outcome: 'deleted' })).status).toBe(
      409,
    );
    expect((await client.call('POST', `/api/dashboard/cases/${caseId}/done`, {})).status).toBe(202);
    expect(await queued()).toContainEqual({ caseId, userId, action: 'filed', filing: 'assisted' });
    await t.db.delete(jobs).where(eq(jobs.queue, QUEUES.personAction));

    // Filed by the person, deadline still open: answers yes, "no answer" not yet, an extension only once.
    const sentAt = new Date(clock.getTime() - 5 * 86_400_000);
    await t.db
      .update(requests)
      .set({ status: 'sent', submittedBy: 'person', sentAt, dueAt: new Date(clock.getTime() + 20 * 86_400_000) })
      .where(eq(requests.id, requestId));
    await t.db.update(cases).set({ status: 'awaiting-reply' }).where(eq(cases.id, caseId));
    const report = (outcome: string) => client.call('POST', `/api/dashboard/cases/${caseId}/outcome`, { outcome });
    expect((await report('unresponsive')).status).toBe(409);
    expect((await report('whatever')).status).toBe(422);
    expect((await report('extended')).status).toBe(202);
    expect((await report('deleted')).status).toBe(202);
    // Two reports, both queued in order for the engine.
    expect(await queued()).toEqual([
      { caseId, userId, action: 'outcome', outcome: 'extended' },
      { caseId, userId, action: 'outcome', outcome: 'deleted' },
    ]);
    await t.db.delete(jobs).where(eq(jobs.queue, QUEUES.personAction));
    await t.db
      .update(requests)
      .set({ dueAt: new Date(sentAt.getTime() + 100 * 86_400_000) })
      .where(eq(requests.id, requestId));
    expect((await report('extended')).status).toBe(409);

    // Only the owner, and only for steps that are the person's.
    const other = await signedIn('nachbar@example.org');
    expect((await other.call('POST', `/api/dashboard/cases/${caseId}/done`, {})).status).toBe(404);
    expect((await other.call('POST', `/api/dashboard/cases/${caseId}/outcome`, { outcome: 'deleted' })).status).toBe(
      404,
    );
    const teamCase = uuidv7();
    await t.db.insert(cases).values({ id: teamCase, userId, brokerId: 'mail-x', status: 'action-needed' });
    await t.db
      .insert(caseEvents)
      .values({ id: uuidv7(), caseId: teamCase, userId, type: 'reply.review', data: {}, createdAt: clock });
    expect((await client.call('POST', `/api/dashboard/cases/${teamCase}/done`, {})).status).toBe(409);

    // Past the deadline the case waits for the person's report: it is not the team's to review.
    await t.db.update(cases).set({ status: 'action-needed' }).where(eq(cases.id, caseId));
    await t.db
      .insert(caseEvents)
      .values({ id: uuidv7(), caseId, userId, type: 'request.outcome-asked', data: {}, createdAt: clock });
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, userId));
    const queue = (await client.call('GET', '/api/admin/review')).body.cases as Array<{ id: string }>;
    expect(queue.map((item) => item.id)).toContain(teamCase);
    expect(queue.map((item) => item.id)).not.toContain(caseId);
  });
});

describe('the form robot on the case page', () => {
  it('offers the robot only with a recipe, checks the approval and queues one filing', async () => {
    const config = t.config as { TB_ROBOT_URL?: string };
    const original = config.TB_ROBOT_URL;
    try {
      const client = await signedIn('robot-person@example.org');
      const userId: string = (await client.call('GET', '/api/auth/session')).body.user.id;
      await saveProfile(t.db, t.vault, userId, {
        country: 'DE',
        california: false,
        name: { given: 'Rita', family: 'Robo', alternates: [] },
        birthDate: null,
        intervalMonths: 3,
        includeNewBrokers: true,
      });
      await addIdentifier(
        t.db,
        t.vault,
        userId,
        'DE',
        {
          kind: 'address',
          value: { street: 'Robotergasse 1', postalCode: '72762', city: 'Reutlingen', country: 'DE' },
        },
        true,
      );
      const recipe = {
        url: 'https://robo-form.example/datenschutz',
        hosts: ['robo-form.example'],
        replies: 'us',
        steps: [
          {
            action: 'ask',
            selector: '#anrede',
            question: 'salutation',
            options: [
              { value: 'Frau', label: { de: 'Frau', en: 'Ms' } },
              { value: 'Herr', label: { de: 'Herr', en: 'Mr' } },
            ],
          },
          { action: 'fill', selector: '#name', value: 'name.full' },
          { action: 'fill', selector: '#adresse', value: 'address.full' },
          { action: 'fill', selector: '#mail', value: 'agent.email' },
          { action: 'declare', selector: '#ds', declaration: 'privacy-notice-read' },
          { action: 'submit', selector: 'button' },
        ],
        success: { response: '/submit', text: [] },
        checkedAt: '2026-12-08',
      };
      brokerById.set('robo-form', {
        id: 'robo-form',
        name: 'Robo Form GmbH',
        website: 'https://robo-form.example',
        automation: 'assisted',
        status: 'active',
        sources: [{ url: 'https://robo-form.example/datenschutz', supports: ['formUrl'], checkedAt: '2026-12-06' }],
        removal: {
          email: null,
          formUrl: recipe.url,
          postal: null,
          identifiers: ['name', 'address'],
          optionalIdentifiers: [],
          replyDomains: [],
          agents: 'unclear',
          formRecipe: recipe,
        },
      } as unknown as Broker);
      const caseId = uuidv7();
      await t.db.insert(cases).values({ id: caseId, userId, brokerId: 'robo-form', status: 'action-needed' });
      await t.db
        .insert(caseEvents)
        .values({ id: uuidv7(), caseId, userId, type: 'case.created', data: {}, createdAt: clock });
      await t.db.insert(requests).values({
        id: uuidv7(),
        caseId,
        round: 1,
        channel: 'assisted',
        status: 'draft',
        language: 'de',
        jurisdiction: 'gdpr',
        identifierIds: [],
      });
      const offer = async () => (await client.call('GET', `/api/dashboard/cases/${caseId}`)).body.case.robot;

      // No robot on this instance: nothing is offered and nothing can be approved.
      config.TB_ROBOT_URL = undefined;
      expect(await offer()).toBeNull();
      const approve = (body: unknown) => client.call('POST', `/api/dashboard/cases/${caseId}/robot`, body);
      const valid = { declarations: ['privacy-notice-read'], answers: { salutation: 'Frau' } };
      expect((await approve(valid)).body.error).toBe('no-robot');

      config.TB_ROBOT_URL = 'http://form-robot:4006';
      expect(await offer()).toMatchObject({
        blocker: null,
        pending: false,
        replies: 'us',
        fields: ['name', 'address'],
        declarations: ['privacy-notice-read'],
        questions: [{ question: 'salutation' }],
      });
      // This form has no message field: no request text goes to the broker, so the page shows none.
      expect((await offer()).text).toBeNull();
      const broker = brokerById.get('robo-form')!;
      const withText = {
        ...recipe,
        steps: [{ action: 'fill', selector: '#text', value: 'request.text' }, ...recipe.steps],
      };
      brokerById.set('robo-form', { ...broker, removal: { ...broker.removal, formRecipe: withText } } as Broker);
      expect((await offer()).text).toContain('Art. 17 DSGVO');

      expect((await approve({ ...valid, declarations: [] })).body.error).toBe('declarations');
      expect((await approve({ ...valid, answers: { salutation: 'Divers' } })).body.error).toBe('answers');
      expect((await approve({ ...valid, answers: { salutation: 'Frau', extra: 'x' } })).body.error).toBe('answers');
      const other = await signedIn('robot-neighbour@example.org');
      expect((await other.call('POST', `/api/dashboard/cases/${caseId}/robot`, valid)).status).toBe(404);

      expect((await approve(valid)).status).toBe(202);
      const [stored] = await t.db
        .select()
        .from(messages)
        .where(and(eq(messages.caseId, caseId), eq(messages.kind, 'form-submission')));
      expect(stored).toMatchObject({ status: 'queued', direction: 'outbound', recipientDomain: 'robo-form.example' });
      expect(stored?.replyToken).toBeTruthy();
      const approval = await messageContent<OutboundContent & { approval: unknown }>(t.vault, stored!);
      expect(approval?.approval).toEqual({ declarations: ['privacy-notice-read'], answers: { salutation: 'Frau' } });
      const queuedJobs = await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.formSubmit));
      expect(queuedJobs.map((job) => job.payload)).toContainEqual({ messageId: stored!.id });
      const [logged] = await t.db
        .select()
        .from(auditEvents)
        .where(and(eq(auditEvents.action, 'request.robot-approved'), eq(auditEvents.targetId, caseId)));
      expect(logged?.meta).toMatchObject({ broker: 'robo-form', declarations: 1 });

      // One filing at a time.
      expect((await approve(valid)).body.error).toBe('robot-pending');
      expect((await offer()).pending).toBe(true);
    } finally {
      config.TB_ROBOT_URL = original;
    }
  });
});

describe('reply domains an operator confirms', () => {
  it('confirms a domain only from a reply that passed DMARC, logs it, rechecks waiting replies and can undo it', async () => {
    const person = await signedIn('dpo-case@example.org');
    const userId: string = (await person.call('GET', '/api/auth/session')).body.user.id;
    brokerById.set('trusty', {
      id: 'trusty',
      name: 'Trusty Data',
      website: 'https://trusty.example',
      automation: 'email',
      removal: { email: 'privacy@trusty.example', replyDomains: [] },
    } as unknown as Broker);
    const caseId = uuidv7();
    await t.db.insert(cases).values({ id: caseId, userId, brokerId: 'trusty', status: 'action-needed' });
    const key = await t.vault.ensure(userId);
    const reply = async (from: string, dmarc: string | null) => {
      const id = uuidv7();
      const content = {
        from,
        to: ['r-abcdefghijklmnopqrst@letters.tarnblau.example'],
        cc: [],
        subject: 'Re: Erasure request',
        text: 'We have deleted your data.',
        headers: dmarc ? { 'authentication-results': `dmarc=${dmarc}` } : {},
        attachments: [],
      } as InboundContent;
      await t.db.insert(messages).values({
        id,
        userId,
        caseId,
        direction: 'inbound',
        kind: 'broker-reply',
        status: 'review',
        senderDomain: from.split('@')[1],
        receivedAt: clock,
        ...encryptContent(t.vault, key, id, content),
      } as never);
      return id;
    };
    const fromDpo = await reply('privacy@dpo-service.example', 'pass');
    const unchecked = await reply('privacy@other-dpo.example', 'fail');
    const freemail = await reply('trusty.privacy@gmail.com', 'pass');
    const own = await reply('privacy@trusty.example', 'pass');

    const operator = await signedIn('operator-domains@example.org');
    const operatorId: string = (await operator.call('GET', '/api/auth/session')).body.user.id;
    const confirm = (messageId: string, brokerId = 'trusty') =>
      operator.call('POST', `/api/admin/brokers/${brokerId}/reply-domains`, { messageId });
    expect((await confirm(fromDpo)).status).toBe(403);
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, operatorId));

    const panel = (await operator.call('GET', `/api/admin/cases/${caseId}`)).body;
    const shown = (id: string) => panel.replies.find((item: { id: string }) => item.id === id);
    expect(shown(fromDpo)).toMatchObject({ dmarc: 'pass', ownDomain: false });
    expect(shown(unchecked)).toMatchObject({ dmarc: 'fail', ownDomain: false });
    expect(shown(own)).toMatchObject({ ownDomain: true });

    expect((await confirm(unchecked)).body.error).toBe('dmarc-not-passed');
    expect((await confirm(freemail)).body.error).toBe('shared-mail-domain');
    expect((await confirm(own)).body.error).toBe('already-own');
    expect((await confirm(fromDpo, 'someone-else')).status).toBe(404);

    const confirmed = await confirm(fromDpo);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toEqual({ domains: ['dpo-service.example'], requeued: 1 });
    expect((await confirm(fromDpo)).body.error).toBe('already-own');
    const [logged] = await t.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'operator.trusted-reply-domain'));
    expect(logged).toMatchObject({ actorId: operatorId, targetId: 'trusty' });
    expect(logged?.meta).toMatchObject({ domain: 'dpo-service.example' });
    const rechecks = (await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.classifyReply))).map(
      (job) => job.payload,
    );
    expect(rechecks).toContainEqual({ messageId: fromDpo, reprocess: true });
    expect(rechecks).not.toContainEqual({ messageId: unchecked, reprocess: true });
    expect(
      (await operator.call('GET', `/api/admin/cases/${caseId}`)).body.replies.find(
        (item: { id: string }) => item.id === fromDpo,
      ),
    ).toMatchObject({ ownDomain: true });
    expect((await operator.call('GET', '/api/admin/catalog-health')).body.replyDomains).toContainEqual({
      brokerId: 'trusty',
      brokerName: 'Trusty Data',
      domains: ['dpo-service.example'],
    });

    const removed = await operator.call('DELETE', '/api/admin/brokers/trusty/reply-domains/dpo-service.example');
    expect(removed.body).toEqual({ domains: [] });
    expect((await operator.call('DELETE', '/api/admin/brokers/trusty/reply-domains/dpo-service.example')).status).toBe(
      404,
    );
    const [unlogged] = await t.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, 'operator.removed-reply-domain'));
    expect(unlogged?.meta).toMatchObject({ domain: 'dpo-service.example' });
  });
});

describe('mail that matched no request', () => {
  it('lets an operator read it, logged, and assign it by the reference it names', async () => {
    const person = await signedIn('unmatched-owner@example.org');
    const userId: string = (await person.call('GET', '/api/auth/session')).body.user.id;
    const caseId = uuidv7();
    const requestId = uuidv7();
    await t.db.insert(cases).values({ id: caseId, userId, brokerId: 'mail-x', status: 'awaiting-reply' });
    await t.db.insert(requests).values({
      id: requestId,
      caseId,
      userId,
      round: 1,
      channel: 'email',
      status: 'sent',
      language: 'en',
      jurisdiction: 'gdpr',
      identifierIds: [],
    } as never);
    const reference = requestReference(requestId);
    const mailId = uuidv7();
    const content: InboundContent = {
      from: 'privacy@other-domain.example',
      to: ['support@tarnblau.example'],
      cc: [],
      subject: `Your request ${reference}`,
      text: 'We have deleted the data.',
      headers: {},
      attachments: [],
    } as InboundContent;
    await t.db.insert(messages).values({
      id: mailId,
      direction: 'inbound',
      kind: 'unmatched',
      status: 'review',
      senderDomain: 'other-domain.example',
      receivedAt: clock,
      ...encryptContent(t.vault, await t.vault.ensure(SYSTEM_SUBJECT), mailId, content),
    } as never);

    const operator = await signedIn('operator-unmatched@example.org');
    const operatorId: string = (await operator.call('GET', '/api/auth/session')).body.user.id;
    expect((await person.call('GET', `/api/admin/messages/${mailId}`)).status).toBe(403);
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, operatorId));
    const shown = await operator.call('GET', `/api/admin/messages/${mailId}`);
    expect(shown.body).toMatchObject({ subject: `Your request ${reference}`, reference });
    expect(
      (await operator.call('POST', `/api/admin/messages/${mailId}/assign`, { reference: 'TB-0000-0000' })).status,
    ).toBe(422);
    const assigned = await operator.call('POST', `/api/admin/messages/${mailId}/assign`, { reference });
    expect(assigned).toMatchObject({ status: 202, body: { status: 'assigned', caseId } });
    const [row] = await t.db.select().from(messages).where(eq(messages.id, mailId));
    expect(row).toMatchObject({ userId, caseId, requestId, kind: 'broker-reply', status: 'received' });
    // Now readable with the person's key only, and queued for classification.
    expect((await messageContent<InboundContent>(t.vault, row!))?.text).toBe('We have deleted the data.');
    const queued = await t.db.select().from(jobs).where(eq(jobs.queue, QUEUES.classifyReply));
    expect(queued.some((job) => (job.payload as { messageId?: string }).messageId === mailId)).toBe(true);
    const logged = await t.db.select().from(auditEvents).where(eq(auditEvents.actorId, operatorId));
    expect(logged.map((event) => event.action)).toEqual(
      expect.arrayContaining(['operator.viewed-message', 'operator.assigned-message']),
    );
    // Assigned mail is no longer unmatched.
    expect((await operator.call('GET', `/api/admin/messages/${mailId}`)).status).toBe(404);
  });
});

describe('supervisory complaint draft', () => {
  it('generates a ready-to-submit complaint draft only for unresponsive or refused cases of the owner', async () => {
    const owner = await signedIn('complaint-owner@example.org');
    const other = await signedIn('complaint-other@example.org');
    const ownerId: string = (await owner.call('GET', '/api/auth/session')).body.user.id;
    await owner.call('PUT', '/api/profile', { country: 'DE', name: { given: 'Mika', family: 'Muster' } });
    const broker = {
      id: 'silent-broker',
      name: 'Silent Data',
      legalName: 'Silent Data GmbH',
      website: 'https://silent-data.example',
      automation: 'email',
      removal: { email: 'privacy@silent-data.example', postal: 'Musterstr. 2, 10115 Berlin' },
    } as Broker;
    brokerById.set(broker.id, broker);
    try {
      const unrespCaseId = uuidv7();
      const unrespReqId = uuidv7();
      await t.db.insert(cases).values({
        id: unrespCaseId,
        userId: ownerId,
        brokerId: broker.id,
        status: 'completed',
        outcome: 'unresponsive',
        round: 1,
      });
      await t.db.insert(requests).values({
        id: unrespReqId,
        caseId: unrespCaseId,
        round: 1,
        channel: 'email',
        status: 'closed',
        language: 'de',
        jurisdiction: 'gdpr',
        identifierIds: [],
        sentAt: new Date('2026-11-01T10:00:00Z'),
        closedAt: new Date('2026-12-20T10:00:00Z'),
        outcome: 'unresponsive',
      });

      const draft = await owner.call('GET', `/api/dashboard/cases/${unrespCaseId}/complaint?locale=de`);
      expect(draft.status).toBe(200);
      expect(draft.body.subject).toContain(requestReference(unrespReqId));
      expect(draft.body.text).toContain('Mika Muster');
      expect(draft.body.text).toContain('Silent Data GmbH');
      expect(draft.body.authority.portalUrl).toMatch(/^https:\/\//);

      // Another user cannot access the draft, and a resolved deletion case cannot be escalated.
      expect((await other.call('GET', `/api/dashboard/cases/${unrespCaseId}/complaint`)).status).toBe(404);
      const deletedCaseId = uuidv7();
      await t.db.insert(cases).values({
        id: deletedCaseId,
        userId: ownerId,
        brokerId: `${broker.id}-deleted`,
        status: 'completed',
        outcome: 'deleted',
        round: 1,
      });
      expect((await owner.call('GET', `/api/dashboard/cases/${deletedCaseId}/complaint`)).status).toBe(409);
    } finally {
      brokerById.delete(broker.id);
    }
  });
});

describe('abuse reports', () => {
  it('finds the accounts that entered a detail, removes it there and stops their requests, all logged', async () => {
    const holder = await signedIn('abuse-holder@example.org');
    const holderId: string = (await holder.call('GET', '/api/auth/session')).body.user.id;
    await addIdentifier(t.db, t.vault, holderId, 'DE', { kind: 'phone', value: '+49 30 1234567' });
    const operator = await signedIn('abuse-operator@example.org');
    const operatorId: string = (await operator.call('GET', '/api/auth/session')).body.user.id;
    const lookup = { country: 'DE', identifier: { kind: 'phone', value: '+49 30 1234567' } };
    expect((await operator.call('POST', '/api/admin/abuse/lookup', lookup)).status).toBe(403);
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, operatorId));
    const found = await operator.call('POST', '/api/admin/abuse/lookup', lookup);
    expect(found.body.holders).toEqual([expect.objectContaining({ userId: holderId, verified: true })]);
    const identifierId: string = found.body.holders[0].identifierId;
    const removed = await operator.call('POST', '/api/admin/abuse/remove-identifier', {
      userId: holderId,
      identifierId,
    });
    expect(removed.body).toEqual({ status: 'removed' });
    expect((await operator.call('POST', '/api/admin/abuse/lookup', lookup)).body.holders).toEqual([]);
    expect((await operator.call('POST', '/api/admin/abuse/revoke', { userId: holderId })).body).toEqual({
      status: 'revoked',
    });
    const logged = await t.db.select().from(auditEvents).where(eq(auditEvents.actorId, operatorId));
    expect(logged.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        'operator.abuse-lookup',
        'operator.removed-identifier',
        'operator.revoked-authorization',
      ]),
    );
  });
});

describe('one-click unsubscribe', () => {
  it('turns off the weekly summary with a signed link and nothing else', async () => {
    const client = await signedIn('summary@example.org');
    const session = await client.call('GET', '/api/auth/session');
    const userId: string = session.body.user.id;
    const url = new URL(digestUnsubscribeUrl('http://localhost:3000', t.vault, userId));
    const path = `${url.pathname}${url.search}`;
    const anonymous = new Client();
    const shown = await anonymous.call('GET', path);
    expect(shown.status).toBe(200);
    expect(shown.headers.get('content-security-policy')).toContain("form-action 'self'");
    const page = await (await app.request(path)).text();
    expect(page).toContain('<html lang="de">');
    expect(page).toContain('Wöchentliche Zusammenfassung abschalten');
    expect((await t.db.select().from(users).where(eq(users.id, userId)))[0]!.notifyDigest).toBe(true);
    // The mail client's one-click POST has no Origin header and no session.
    const response = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    });
    expect(response.status).toBe(200);
    expect((await t.db.select().from(users).where(eq(users.id, userId)))[0]!.notifyDigest).toBe(false);
    const forged = await app.request(`/api/unsubscribe/digest?u=${userId}&t=${'A'.repeat(43)}`, { method: 'POST' });
    expect(forged.status).toBe(404);
  });
});

describe('export and deletion', () => {
  it('exports everything after a password confirmation and shreds the key on deletion', async () => {
    const client = await signedIn('leaving@example.org');
    await client.call('PUT', '/api/profile', { country: 'AT', name: { given: 'Lea', family: 'Ving' } });
    // Signing in counts as a fresh confirmation for ten minutes.
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await client.call('GET', '/api/account/export')).status).toBe(403);
    expect((await client.call('POST', '/api/account/reauth', { password: 'falsch falsch falsch' })).status).toBe(401);
    await client.call('POST', '/api/account/reauth', { password: 'lange sichere passphrase' });
    const exported = await client.call('GET', '/api/account/export');
    expect(exported.body.account.email).toBe('leaving@example.org');
    expect(exported.body.profile.name).toEqual({ given: 'Lea', family: 'Ving', alternates: [] });
    expect(exported.body.identifiers).toEqual([]);
    // Everything Art. 15 covers: terms and age confirmation, settings, sessions, the full security log.
    expect(exported.body.account).toMatchObject({ termsVersion: TERMS_VERSION, weeklySummary: true });
    expect(exported.body.profile.optionalDetails).toEqual([]);
    expect(exported.body.authorizations).toEqual([]);
    expect(exported.body.excludedBrokers).toEqual([]);
    expect(exported.body.sessions.length).toBeGreaterThan(0);
    expect(exported.body.sessions[0]).not.toHaveProperty('id');
    expect(exported.body.securityLog.map((entry: { action: string }) => entry.action)).toContain('account.created');

    const userId = exported.body.cases.length === 0 ? (await client.call('GET', '/api/auth/session')).body.user.id : '';
    const deleted = await client.call('DELETE', '/api/account');
    expect(deleted.body).toEqual({ status: 'deleted' });
    expect(await t.db.select().from(users).where(eq(users.id, userId))).toEqual([]);
    expect(await t.db.select().from(dataKeys).where(eq(dataKeys.subject, userId))).toEqual([]);
    expect((await lastMail()).subject).toBe('Dein Konto wurde gelöscht');
    expect((await client.call('GET', '/api/auth/session')).status).toBe(401);
  });
});
