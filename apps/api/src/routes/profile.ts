import {
  brokersFor,
  type Country,
  identifierKinds as detailKinds,
  residenceCountries,
  transferBasis,
} from '@tarnblau/catalog';
import { isCreditBureau, planRequests, robotBlocker } from '@tarnblau/core';
import { brokerExclusions, brokerOverrides, enqueue, identifiers, profiles } from '@tarnblau/db';
import { AUTHORIZATION_VERSION, authorizationText } from '@tarnblau/documents';
import {
  AccountError,
  addIdentifier,
  agentFrom,
  audit,
  authorizationDocument,
  consumeCode,
  currentAuthorization,
  fullName,
  type IdentifierInput,
  issueCode,
  listIdentifiers,
  loadProfile,
  loadSubject,
  markIdentifierVerified,
  operatesForThemselves,
  QUEUES,
  removeIdentifier,
  revokeAuthorization,
  saveProfile,
  setOptionalKinds,
  signAuthorization,
  unattendedFormsAuthorized,
  userEmail,
} from '@tarnblau/platform';
import { and, eq } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { sendAccountMail } from '../mails.ts';
import { body, limit, requireSession } from '../security.ts';
import { seedLoginIdentifier } from './auth.ts';

export const country = z.enum(residenceCountries);
const name = z.string().trim().min(1).max(120);

const profileInput = z.object({
  country,
  california: z.boolean().default(false),
  name: z.object({ given: name, family: name, alternates: z.array(name).max(5).default([]) }),
  birthDate: z.iso.date().nullable().default(null),
  intervalMonths: z.union([z.literal(2), z.literal(3), z.literal(6)]).default(3),
  includeNewBrokers: z.boolean().default(true),
});

export const identifierInput = z.discriminatedUnion('kind', [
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

/**
 * A signature drawn on screen: strokes of points in 0..1 of the pad. It has to be a real line, not a dot or a tap:
 * at least as long as the pad is high, once the width is scaled by the pad's aspect ratio.
 */
const drawnSignature = z
  .object({
    aspect: z.number().min(1).max(8),
    strokes: z
      .array(
        z
          .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
          .min(1)
          .max(1000),
      )
      .min(1)
      .max(60),
  })
  .refine((value) => value.strokes.reduce((sum, stroke) => sum + stroke.length, 0) <= 3000, 'too-many-points')
  .refine(
    (value) =>
      value.strokes.reduce(
        (sum, stroke) =>
          sum +
          stroke
            .slice(1)
            .reduce(
              (length, [x, y], index) =>
                length + Math.hypot((x - stroke[index]![0]) * value.aspect, y - stroke[index]![1]),
              0,
            ),
        0,
      ) >= 1,
    'signature-too-short',
  );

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
    const { db, vault, config } = c.get('deps');
    const user = c.get('user');
    const profile = await loadProfile(db, vault, user.id);
    const subject = await loadSubject(db, vault, user.id);
    const list = await listIdentifiers(db, vault, user.id);
    const authorization = await currentAuthorization(db, user.id);
    const loginEmail = await userEmail(vault, user);
    return c.json({
      loginEmail,
      usesLoginEmail: list.some((item) => item.kind === 'email' && item.value === loginEmail),
      profile: profile && {
        country: profile.country,
        california: profile.california,
        name: profile.name,
        birthDate: profile.birthDate,
        status: profile.status,
        intervalMonths: profile.intervalMonths,
        includeNewBrokers: profile.includeNewBrokers,
        optionalKinds: profile.optionalKinds,
        thirdCountryConsentAt: profile.thirdCountryConsentAt,
        creditBureausAt: profile.creditBureausAt,
        professionalListingsAt: profile.professionalListingsAt,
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
      // A newer text of the authorisation: the signed one stays valid until the person signs the new one.
      authorizationVersion: AUTHORIZATION_VERSION,
      // Whether the signed authorisation lets the service file through broker forms on its own. Without it, brokers
      // that take requests only through their form get none for this person.
      unattendedForms: Boolean(subject && unattendedFormsAuthorized(authorization, fullName(subject), config)),
    });
  })
  .put('/', async (c) => {
    const input = await body(c, profileInput);
    const { db, vault } = c.get('deps');
    const user = c.get('user');
    const existing = await loadProfile(db, vault, user.id);
    await saveProfile(db, vault, user.id, input).catch(accountError);
    if (existing?.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.updated' });
    return c.json({ status: 'saved' });
  })
  // Explicit consent (Art. 49(1)(a) GDPR) to requests to brokers outside the EEA without an adequacy decision. Given
  // and withdrawn at any time; without it those brokers get no further letters.
  .put('/third-country-consent', async (c) => {
    const input = await body(c, z.object({ consent: z.boolean() }));
    const profile = await requireProfile(c);
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await db
      .update(profiles)
      .set({ thirdCountryConsentAt: input.consent ? now() : null, updatedAt: now() })
      .where(eq(profiles.userId, user.id));
    await audit(db, {
      userId: user.id,
      actor: 'user',
      actorId: user.id,
      action: 'profile.updated',
      meta: { thirdCountryConsent: input.consent },
    });
    if (profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    return c.json({ consent: input.consent });
  })
  // Credit bureaus only on request: a deletion there can affect credit reports. Switching it off ends open cases.
  .put('/credit-bureaus', async (c) => {
    const input = await body(c, z.object({ include: z.boolean() }));
    const profile = await requireProfile(c);
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await db
      .update(profiles)
      .set({ creditBureausAt: input.include ? now() : null, updatedAt: now() })
      .where(eq(profiles.userId, user.id));
    await audit(db, {
      userId: user.id,
      actor: 'user',
      actorId: user.id,
      action: 'profile.updated',
      meta: { creditBureaus: input.include },
    });
    if (profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    return c.json({ include: input.include });
  })
  // Brokers whose data is only about people at work, only on request: they hold nothing about a private person.
  // Switching it off ends open cases with them.
  .put('/professional-listings', async (c) => {
    const input = await body(c, z.object({ include: z.boolean() }));
    const profile = await requireProfile(c);
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await db
      .update(profiles)
      .set({ professionalListingsAt: input.include ? now() : null, updatedAt: now() })
      .where(eq(profiles.userId, user.id));
    await audit(db, {
      userId: user.id,
      actor: 'user',
      actorId: user.id,
      action: 'profile.updated',
      meta: { professionalListings: input.include },
    });
    if (profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    return c.json({ include: input.include });
  })
  // Details a broker only lists as helpful go to it only for the kinds the person switched on.
  .put('/optional-kinds', async (c) => {
    const input = await body(c, z.object({ kinds: z.array(z.enum(detailKinds)).max(detailKinds.length) }));
    const profile = await requireProfile(c);
    const { db } = c.get('deps');
    const user = c.get('user');
    const kinds = await setOptionalKinds(db, user.id, input.kinds);
    if (profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'profile.updated' });
    return c.json({ optionalKinds: kinds });
  })
  // The account e-mail address goes into requests only when the person ticks it during setup or in My data.
  .put('/login-email', async (c) => {
    const input = await body(c, z.object({ use: z.boolean() }));
    const profile = await requireProfile(c);
    const { db, vault } = c.get('deps');
    const user = c.get('user');
    const loginEmail = await userEmail(vault, user);
    const list = await listIdentifiers(db, vault, user.id);
    const current = list.find((item) => item.kind === 'email' && item.value === loginEmail);
    if (input.use && !current) await seedLoginIdentifier(c, profile.country as Country);
    if (!input.use && current) await removeIdentifier(db, user.id, current.id);
    if (input.use !== !!current && profile.status === 'active') {
      await enqueue(db, QUEUES.planUser, { userId: user.id }, { uniqueKey: `plan:${user.id}` });
    }
    return c.json({ usesLoginEmail: input.use });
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
    // Every detail can be removed, the last e-mail address too; brokers that need one are then skipped.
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
    const profile = await requireProfile(c);
    const { planned, skipped } = planRequests(subject, relevant, {
      excluded: new Set(excludedRows.map((row) => row.brokerId)),
      paused: new Set(pausedRows.map((row) => row.brokerId)),
      allowUnverified: config.TB_SEND_TO_UNVERIFIED_BROKERS,
      thirdCountryConsent: !!profile.thirdCountryConsentAt,
      creditBureaus: !!profile.creditBureausAt,
      professionals: !!profile.professionalListingsAt,
      selfOperated: operatesForThemselves(subject, config),
      // As with the current authorisation, which covers filing through forms: the robot files where its recipe runs
      // unattended for this person.
      formRobot: (broker) =>
        Boolean(config.TB_ROBOT_URL) &&
        robotBlocker(broker, subject) === null &&
        (broker.removal.formRecipe?.replies === 'person' || config.TB_MAIL_MODE !== 'mailbox'),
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
        helps: broker.removal.identifiers.length ? broker.removal.optionalIdentifiers : ['email'],
        country: broker.headquarters,
        transfer: transferBasis(broker),
        creditBureau: isCreditBureau(broker),
        audience: broker.audience,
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
      lead: text.lead,
      parties: text.parties,
      sections: text.sections,
      paragraphs: text.paragraphs,
      agent: agentFrom(config).name,
      brand: agentFrom(config).brand,
      expectedName: `${profile.name.given} ${profile.name.family}`,
    });
  })
  .post('/authorization', async (c) => {
    // A drawn signature, or the typed name alone as the accessible alternative the person has to choose explicitly.
    const input = await body(
      c,
      z.union([
        z.object({
          signedName: name,
          locale: z.enum(['de', 'en']),
          accept: z.literal(true),
          signature: drawnSignature,
        }),
        z.object({ signedName: name, locale: z.enum(['de', 'en']), accept: z.literal(true), typed: z.literal(true) }),
      ]),
    );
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
