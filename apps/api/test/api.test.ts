import type { Broker } from '@tarnblau/catalog';
import { requestReference, TERMS_VERSION, uuidv7 } from '@tarnblau/core';
import {
  auditEvents,
  authorizations,
  brokerOverrides,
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
  findUserByEmail,
  isInvited,
  memoryLogger,
  messageContent,
  type OutboundContent,
} from '@tarnblau/platform';
import { createTestPlatform } from '@tarnblau/platform/testing';
import { base32Decode, hotp } from '@tarnblau/security';
import { desc, eq, isNotNull } from 'drizzle-orm';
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
    expect(stored).toMatchObject({ signatureMethod: 'drawn', version: '2026-12-9' });
    expect(stored!.signatureEnc).not.toBeNull();
    // The current text covers filing through broker forms on its own; an older one does not, and the app says so.
    expect((await client.call('GET', '/api/profile')).body.unattendedForms).toBe(true);
    await t.db.update(authorizations).set({ version: '2026-12-5' }).where(eq(authorizations.id, stored!.id));
    expect((await client.call('GET', '/api/profile')).body.unattendedForms).toBe(false);
    await t.db.update(authorizations).set({ version: '2026-12-9' }).where(eq(authorizations.id, stored!.id));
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
    expect((await client.call('GET', '/api/admin/overview')).status).toBe(403);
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

describe('what the person sees of their cases', () => {
  it('shows two states only, done and in progress, and leaves out cases that ended without a request', async () => {
    const client = await signedIn('waiting@example.org');
    const userId: string = (await client.call('GET', '/api/auth/session')).body.user.id;
    const open = async (
      brokerId: string,
      status: 'awaiting-reply' | 'action-needed' | 'completed' | 'cancelled',
      outcome: 'deleted' | 'no-data' | 'suppressed' | 'rejected' | 'unresponsive' | null = null,
      events: string[] = [],
    ) => {
      const id = uuidv7();
      await t.db.insert(cases).values({ id, userId, brokerId, status, outcome });
      for (const [index, type] of events.entries()) {
        const createdAt = new Date(clock.getTime() + index * 1000);
        await t.db.insert(caseEvents).values({ id: uuidv7(), caseId: id, userId, type, data: {}, createdAt });
      }
      return id;
    };
    const waiting = await open('mail-a', 'awaiting-reply', null, ['request.sent']);
    // A case from before every step ran automatically: in progress until the engine resumes it.
    const legacy = await open('mail-b', 'action-needed', null, ['request.sent', 'reply.review']);
    const deleted = await open('mail-c', 'completed', 'deleted');
    const noData = await open('mail-d', 'completed', 'no-data');
    const suppressed = await open('mail-e', 'completed', 'suppressed');
    // A refusal or silence repeats at the next round: still in progress.
    const refused = await open('mail-f', 'completed', 'rejected', ['case.rejected']);
    const silent = await open('mail-g', 'completed', 'unresponsive');
    const cancelled = await open('form-only', 'cancelled', 'deleted', ['case.cancelled']);
    const list = (await client.call('GET', '/api/dashboard/cases')).body.cases as Array<{
      id: string;
      state: string;
      selfService?: unknown;
    }>;
    const state = (id: string) => list.find((item) => item.id === id)?.state;
    expect([waiting, legacy, deleted, noData, suppressed, refused, silent].map(state)).toEqual([
      'active',
      'active',
      'done',
      'done',
      'done',
      'active',
      'active',
    ]);
    expect(list.some((item) => item.id === cancelled)).toBe(false);
    expect(list.every((item) => item.selfService === undefined)).toBe(true);
    const { totals, progress, history } = (await client.call('GET', '/api/dashboard/summary')).body;
    expect(totals).toEqual({ brokers: 7, resolved: 3, inProgress: 4, deleted: 1, noData: 1, suppressed: 1 });
    expect(progress).toBe(43);
    // The chart ends on the tiles' numbers.
    expect(history.at(-1)).toMatchObject({ total: totals.brokers, done: totals.resolved });
    expect((await client.call('GET', `/api/dashboard/cases/${refused}`)).body.case).toMatchObject({
      state: 'active',
      outcome: 'rejected',
    });

    // Nothing is left for the person to do: the endpoints for filing, approving and reporting are gone.
    for (const path of ['done', 'robot', 'outcome', 'repeat']) {
      expect((await client.call('POST', `/api/dashboard/cases/${legacy}/${path}`, {})).status).toBe(404);
    }
  });
});

describe('professional listings', () => {
  it('keeps brokers about people at work apart and writes to them only once switched on', async () => {
    const client = await signedIn('beruf@example.org');
    await client.call('PUT', '/api/profile', { country: 'DE', name: { given: 'Bea', family: 'Beruf' } });
    const coverage = async () =>
      (await client.call('GET', '/api/profile/coverage')).body.brokers as Array<{
        id: string;
        audience: string;
        skipped: string | null;
      }>;
    expect((await coverage()).find((broker) => broker.id === 'cognism')).toMatchObject({
      audience: 'professionals',
      skipped: 'professional',
    });
    expect((await coverage()).find((broker) => broker.id === 'dastelefonbuch')?.audience).toBe('consumers');
    const toggled = await client.call('PUT', '/api/profile/professional-listings', { include: true });
    expect(toggled.body).toEqual({ include: true });
    expect((await client.call('GET', '/api/profile')).body.profile.professionalListingsAt).not.toBeNull();
    expect((await coverage()).find((broker) => broker.id === 'cognism')?.skipped).not.toBe('professional');
  });
});

describe('operations page', () => {
  it('shows figures and unmatched mail to operators only, with nothing waiting for them', async () => {
    const person = await signedIn('ops-person@example.org');
    expect((await person.call('GET', '/api/admin/overview')).status).toBe(403);
    const operator = await signedIn('ops-operator@example.org');
    const operatorId: string = (await operator.call('GET', '/api/auth/session')).body.user.id;
    await t.db.update(users).set({ role: 'operator' }).where(eq(users.id, operatorId));
    const mailId = uuidv7();
    await t.db.insert(messages).values({
      id: mailId,
      direction: 'inbound',
      kind: 'unmatched',
      status: 'classified',
      senderDomain: 'broker.example',
      receivedAt: clock,
      classification: { label: 'acknowledged', confidence: 0.75, rule: 'acknowledged#0', method: 'rules' },
      contentEnc: Buffer.from('ciphertext'),
    });
    const overview = await operator.call('GET', '/api/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body).toMatchObject({
      cases: { done: expect.any(Number), active: expect.any(Number) },
      week: { sent: expect.any(Number), replies: expect.any(Number), robotFiled: expect.any(Number) },
      queues: { waiting: expect.any(Number), dead: expect.any(Number) },
    });
    expect(overview.body.unmatched).toContainEqual(
      expect.objectContaining({ id: mailId, senderDomain: 'broker.example', label: 'acknowledged' }),
    );
    // The review queue and the case tools are gone.
    for (const path of ['/api/admin/review', `/api/admin/messages/${mailId}`]) {
      expect((await operator.call('GET', path)).status).toBe(404);
    }
    // A reply domain confirmed earlier can still be removed.
    brokerById.set('ops-broker', { id: 'ops-broker', name: 'Ops Broker' } as Broker);
    await t.db.insert(brokerOverrides).values({ brokerId: 'ops-broker', replyDomains: ['dpo.example'] });
    expect((await operator.call('DELETE', '/api/admin/brokers/ops-broker/reply-domains/dpo.example')).status).toBe(200);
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
