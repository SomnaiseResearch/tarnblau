import { brokersFor, type Country, residenceCountries } from '@forget-me/catalog';
import { planRequests } from '@forget-me/core';
import { brokerExclusions, brokerOverrides, enqueue, identifiers, profiles } from '@forget-me/db';
import { authorizationText } from '@forget-me/documents';
import {
  AccountError,
  addIdentifier,
  agentFrom,
  audit,
  authorizationDocument,
  consumeCode,
  currentAuthorization,
  type IdentifierInput,
  issueCode,
  listIdentifiers,
  loadProfile,
  loadSubject,
  markIdentifierVerified,
  QUEUES,
  removeIdentifier,
  revokeAuthorization,
  saveProfile,
  signAuthorization,
} from '@forget-me/platform';
import { and, eq } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { sendAccountMail } from '../mails.ts';
import { body, limit, requireSession } from '../security.ts';
import { seedLoginIdentifier } from './auth.ts';

const country = z.enum(residenceCountries);
const name = z.string().trim().min(1).max(120);

const profileInput = z.object({
  country,
  california: z.boolean().default(false),
  name: z.object({ given: name, family: name, alternates: z.array(name).max(5).default([]) }),
  birthDate: z.iso.date().nullable().default(null),
  intervalMonths: z.union([z.literal(2), z.literal(3), z.literal(6)]).default(3),
  includeNewBrokers: z.boolean().default(true),
});

const identifierInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['email', 'workEmail', 'phone', 'profileUrl']), value: z.string().trim().min(3).max(500) }),
  z.object({
    kind: z.literal('address'),
    value: z.object({
      street: z.string().trim().min(2).max(160),
      postalCode: z.string().trim().min(2).max(16),
      city: z.string().trim().min(1).max(80),
      country,
    }),
  }),
  z.object({
    kind: z.literal('advertisingId'),
    value: z.object({ id: z.string().trim().min(36).max(36), platform: z.enum(['ios', 'android']) }),
  }),
]);

function accountError(error: unknown): never {
  if (error instanceof AccountError) throw new ApiError(422, error.code);
  throw error;
}

async function requireProfile(c: Context<ApiEnv>) {
  const { db, vault } = c.get('deps');
  const profile = await loadProfile(db, vault, c.get('user').id);
  if (!profile) throw new ApiError(404, 'profile-missing');
  return profile;
}

/** The protection profile: entered once during onboarding, then everything runs automatically. */
export const profileRoutes = new Hono<ApiEnv>()
  .use('*', requireSession())
  .get('/', async (c) => {
    const { db, vault } = c.get('deps');
    const user = c.get('user');
    const profile = await loadProfile(db, vault, user.id);
    const list = await listIdentifiers(db, vault, user.id);
    const authorization = await currentAuthorization(db, user.id);
    return c.json({
      profile: profile && {
        country: profile.country,
        california: profile.california,
        name: profile.name,
        birthDate: profile.birthDate,
        status: profile.status,
        intervalMonths: profile.intervalMonths,
        includeNewBrokers: profile.includeNewBrokers,
        activatedAt: profile.activatedAt,
        nextCycleAt: profile.nextCycleAt,
      },
      identifiers: list,
      authorization: authorization && {
        id: authorization.id,
        version: authorization.version,
        signedAt: authorization.signedAt,
        documentSha256: authorization.documentSha256,
      },
    });
  })
  .put('/', async (c) => {
    const input = await body(c, profileInput);
    const { db, vault } = c.get('deps');
    const user = c.get('user');
    const existing = await loadProfile(db, vault, user.id);
    await saveProfile(db, vault, user.id, input).catch(accountError);
    if (!existing) await seedLoginIdentifier(c, input.country);
    if (existing?.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.updated' });
    return c.json({ status: 'saved' });
  })
  .post('/identifiers', async (c) => {
    const input = (await body(c, identifierInput)) as IdentifierInput;
    const profile = await requireProfile(c);
    const { db, vault, config } = c.get('deps');
    const user = c.get('user');
    await limit(c, 'identifier-add', user.id, 60, 3600);
    const added = await addIdentifier(db, vault, user.id, profile.country as Country, input).catch(accountError);
    if (added.created && (input.kind === 'email' || input.kind === 'workEmail')) {
      const code = await issueCode(db, vault, user.id, 'verify-identifier', added.id);
      await sendAccountMail(db, vault, config, {
        userId: user.id,
        to: input.value,
        locale: user.locale,
        kind: 'identifier',
        code,
      });
    } else if (added.created && profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    return c.json({ id: added.id, created: added.created }, added.created ? 201 : 200);
  })
  .post('/identifiers/:id/verify', async (c) => {
    const input = await body(c, z.object({ code: z.string().trim().min(4).max(12) }));
    const { db, vault, now } = c.get('deps');
    const user = c.get('user');
    await limit(c, 'identifier-verify', user.id, 20, 3600);
    const result = await consumeCode(db, vault, user.id, 'verify-identifier', input.code, now());
    if (!result.ok || result.targetId !== c.req.param('id')) throw new ApiError(400, 'invalid-code');
    await markIdentifierVerified(db, user.id, c.req.param('id'));
    const [profile] = await db.select({ status: profiles.status }).from(profiles).where(eq(profiles.userId, user.id));
    if (profile?.status === 'active')
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    return c.json({ status: 'verified' });
  })
  .post('/identifiers/:id/resend', async (c) => {
    const { db, vault, config } = c.get('deps');
    const user = c.get('user');
    await limit(c, 'identifier-resend', user.id, 5, 3600);
    const list = await listIdentifiers(db, vault, user.id);
    const target = list.find((item) => item.id === c.req.param('id'));
    if (!target || target.verified || (target.kind !== 'email' && target.kind !== 'workEmail')) {
      throw new ApiError(404, 'not-found');
    }
    const code = await issueCode(db, vault, user.id, 'verify-identifier', target.id);
    await sendAccountMail(db, vault, config, {
      userId: user.id,
      to: target.value,
      locale: user.locale,
      kind: 'identifier',
      code,
    });
    return c.json({ status: 'sent' });
  })
  .delete('/identifiers/:id', async (c) => {
    const { db } = c.get('deps');
    const user = c.get('user');
    const remaining = await db
      .select({ id: identifiers.id, kind: identifiers.kind })
      .from(identifiers)
      .where(eq(identifiers.userId, user.id));
    const target = remaining.find((row) => row.id === c.req.param('id'));
    if (!target) throw new ApiError(404, 'not-found');
    if (target.kind === 'email' && remaining.filter((row) => row.kind === 'email').length === 1) {
      throw new ApiError(409, 'last-email');
    }
    await removeIdentifier(db, user.id, target.id);
    return c.json({ status: 'removed' });
  })
  .get('/coverage', async (c) => {
    const { db, vault, config } = c.get('deps');
    const user = c.get('user');
    const subject = await loadSubject(db, vault, user.id);
    if (!subject) throw new ApiError(404, 'profile-missing');
    const excludedRows = await db.select().from(brokerExclusions).where(eq(brokerExclusions.userId, user.id));
    const pausedRows = await db.select().from(brokerOverrides).where(eq(brokerOverrides.paused, true));
    const relevant = brokersFor(subject.country, { california: subject.california });
    const { planned, skipped } = planRequests(subject, relevant, {
      excluded: new Set(excludedRows.map((row) => row.brokerId)),
      paused: new Set(pausedRows.map((row) => row.brokerId)),
      allowUnverified: config.FM_SEND_TO_UNVERIFIED_BROKERS,
    });
    const plannedIds = new Map(planned.map((p) => [p.broker.id, p.channel]));
    const skippedIds = new Map(skipped.map((s) => [s.brokerId, s.reason]));
    return c.json({
      brokers: relevant.map((broker) => ({
        id: broker.id,
        name: broker.name,
        categories: broker.categories,
        automation: broker.automation,
        verification: broker.verification,
        route: plannedIds.get(broker.id) ?? null,
        skipped: skippedIds.get(broker.id) ?? null,
        needs: broker.removal.identifiers,
      })),
    });
  })
  .put('/exclusions', async (c) => {
    const input = await body(c, z.object({ brokerIds: z.array(z.string().max(80)).max(2000) }));
    const { db, brokerById } = c.get('deps');
    const user = c.get('user');
    const ids = [...new Set(input.brokerIds)].filter((id) => brokerById.has(id));
    await db.transaction(async (tx) => {
      await tx.delete(brokerExclusions).where(eq(brokerExclusions.userId, user.id));
      if (ids.length) await tx.insert(brokerExclusions).values(ids.map((brokerId) => ({ userId: user.id, brokerId })));
    });
    await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    return c.json({ status: 'saved', excluded: ids.length });
  })
  .get('/authorization/preview', async (c) => {
    const profile = await requireProfile(c);
    const { config, now } = c.get('deps');
    const locale = c.req.query('locale') === 'de' ? 'de' : 'en';
    const text = authorizationText(locale, {
      id: '(reference after signing)',
      signedName: `${profile.name.given} ${profile.name.family}`,
      signedAt: now(),
      country: profile.country as Country,
      california: profile.california,
      includeNewBrokers: profile.includeNewBrokers,
      agent: agentFrom(config),
      locale,
    });
    return c.json({
      title: text.title,
      subtitle: text.subtitle,
      paragraphs: text.paragraphs,
      expectedName: `${profile.name.given} ${profile.name.family}`,
    });
  })
  .post('/authorization', async (c) => {
    const input = await body(c, z.object({ signedName: name, locale: z.enum(['de', 'en']), accept: z.literal(true) }));
    const { db, vault, config, now } = c.get('deps');
    const user = c.get('user');
    await requireProfile(c);
    const signed = await signAuthorization(db, vault, config, user.id, input, now()).catch(accountError);
    await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    await audit(db, {
      userId: user.id,
      actor: 'user',
      actorId: user.id,
      action: 'authorization.signed',
      targetId: signed.id,
    });
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.activated' });
    return c.json({ status: 'active', authorizationId: signed.id }, 201);
  })
  .get('/authorization/pdf', async (c) => {
    const { db, vault } = c.get('deps');
    const authorization = await currentAuthorization(db, c.get('user').id);
    if (!authorization) throw new ApiError(404, 'not-found');
    const pdf = await authorizationDocument(vault, authorization);
    return c.body(new Uint8Array(pdf), 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="authorisation.pdf"',
    });
  })
  .post('/pause', async (c) => {
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await db
      .update(profiles)
      .set({ status: 'paused', updatedAt: now() })
      .where(and(eq(profiles.userId, user.id), eq(profiles.status, 'active')));
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.paused' });
    return c.json({ status: 'paused' });
  })
  .post('/resume', async (c) => {
    const { db, now } = c.get('deps');
    const user = c.get('user');
    if (!(await currentAuthorization(db, user.id))) throw new ApiError(409, 'authorization-missing');
    await db
      .update(profiles)
      .set({ status: 'active', nextCycleAt: now(), updatedAt: now() })
      .where(and(eq(profiles.userId, user.id), eq(profiles.status, 'paused')));
    await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.resumed' });
    return c.json({ status: 'active' });
  })
  .post('/revoke', async (c) => {
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await revokeAuthorization(db, user.id, now());
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'authorization.revoked' });
    return c.json({ status: 'revoked' });
  });
