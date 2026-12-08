import { TERMS_VERSION } from '@tarnblau/core';
import {
  auditEvents,
  authorizations,
  brokerExclusions,
  caseEvents,
  cases,
  messages,
  requests,
  sessions,
  users,
} from '@tarnblau/db';
import {
  audit,
  authorizationDocument,
  authorizationSignedName,
  deleteOtherSessions,
  type InboundContent,
  listIdentifiers,
  loadProfile,
  messageContent,
  type OutboundContent,
  replaceRecoveryCodes,
  SESSION_ABSOLUTE_MS,
  userEmail,
} from '@tarnblau/platform';
import {
  decryptField,
  encryptField,
  generateTotpSecret,
  hashPassword,
  passwordProblem,
  totpUri,
  verifyPassword,
  verifyTotp,
} from '@tarnblau/security';
import { and, desc, eq, gt, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { sendAccountMail } from '../mails.ts';
import { body, clearSessionCookie, limit, requireRecentAuth, requireSession } from '../security.ts';

const password = z.string().min(1).max(256);

/** Account settings, security, export (GDPR Art. 15 and 20) and deletion (Art. 17). */
export const accountRoutes = new Hono<ApiEnv>()
  .use('*', requireSession())
  .get('/', async (c) => {
    const user = c.get('user');
    const { db, vault, config, now } = c.get('deps');
    const currentTime = now();
    const absoluteCutoff = new Date(currentTime.getTime() - SESSION_ABSOLUTE_MS);
    const list = await db
      .select({
        id: sessions.id,
        userAgent: sessions.userAgent,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
      })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, user.id),
          eq(sessions.stage, 'full'),
          gt(sessions.expiresAt, currentTime),
          gt(sessions.createdAt, absoluteCutoff),
        ),
      )
      .orderBy(desc(sessions.lastSeenAt));
    return c.json({
      email: await userEmail(vault, user),
      locale: user.locale,
      mfa: !!user.totpEnabledAt,
      notifyDigest: user.notifyDigest,
      aiClassification: user.aiClassification,
      aiAvailable: config.TB_LLM_MODE !== 'off',
      createdAt: user.createdAt,
      sessions: list.map((s) => ({
        id: s.id.slice(0, 12),
        current: s.id === c.get('session').id,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
      })),
    });
  })
  .patch('/', async (c) => {
    const input = await body(
      c,
      z.object({
        locale: z.enum(['de', 'en']).optional(),
        notifyDigest: z.boolean().optional(),
        aiClassification: z.boolean().optional(),
      }),
    );
    const { db, now } = c.get('deps');
    await db
      .update(users)
      .set({ ...input, updatedAt: now() })
      .where(eq(users.id, c.get('user').id));
    return c.json({ status: 'saved' });
  })
  // Consent to a new version of the terms. Until then the version the person accepted earlier applies.
  .post('/terms', async (c) => {
    const input = await body(c, z.object({ accept: z.literal(true), locale: z.enum(['de', 'en']) }));
    const { db, now } = c.get('deps');
    const user = c.get('user');
    await db
      .update(users)
      .set({ termsVersion: TERMS_VERSION, termsAcceptedAt: now(), termsLocale: input.locale, updatedAt: now() })
      .where(eq(users.id, user.id));
    await audit(db, {
      userId: user.id,
      actor: 'user',
      actorId: user.id,
      action: 'account.terms-accepted',
      meta: { version: TERMS_VERSION },
    });
    return c.json({ status: 'accepted', version: TERMS_VERSION });
  })
  .post('/reauth', async (c) => {
    const input = await body(c, z.object({ password }));
    const user = c.get('user');
    await limit(c, 'reauth', user.id, 10, 900);
    if (!(await verifyPassword(input.password, user.passwordHash))) throw new ApiError(401, 'invalid-credentials');
    const { db, now } = c.get('deps');
    await db
      .update(sessions)
      .set({ reauthenticatedAt: now() })
      .where(eq(sessions.id, c.get('session').id));
    return c.json({ status: 'confirmed' });
  })
  .post('/password', async (c) => {
    const input = await body(c, z.object({ current: password, next: password }));
    const user = c.get('user');
    await limit(c, 'password', user.id, 10, 900);
    const { db, vault, config, now } = c.get('deps');
    if (!(await verifyPassword(input.current, user.passwordHash))) throw new ApiError(401, 'invalid-credentials');
    const email = await userEmail(vault, user);
    const problem = passwordProblem(input.next, [email.split('@')[0] ?? '']);
    if (problem) throw new ApiError(422, `password-${problem}`);
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(input.next), updatedAt: now() })
      .where(eq(users.id, user.id));
    await deleteOtherSessions(db, user.id, c.get('session').id);
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.password-changed' });
    await sendAccountMail(db, vault, config, {
      userId: user.id,
      to: email,
      locale: user.locale,
      kind: 'password-changed',
    });
    return c.json({ status: 'saved' });
  })
  .post('/mfa/setup', async (c) => {
    const user = c.get('user');
    if (user.totpEnabledAt) throw new ApiError(409, 'mfa-enabled');
    const { db, vault, config } = c.get('deps');
    const secret = generateTotpSecret();
    const key = await vault.get(user.id);
    await db
      .update(users)
      .set({ totpSecretEnc: encryptField(key, `users.totp:${user.id}`, secret) })
      .where(eq(users.id, user.id));
    return c.json({
      secret,
      uri: totpUri({ secret, account: await userEmail(vault, user), issuer: config.TB_BRAND_NAME }),
    });
  })
  .post('/mfa/confirm', async (c) => {
    const input = await body(c, z.object({ code: z.string().trim().min(6).max(8) }));
    const user = c.get('user');
    await limit(c, 'mfa-confirm', user.id, 10, 900);
    if (user.totpEnabledAt || !user.totpSecretEnc) throw new ApiError(409, 'mfa-not-pending');
    const { db, vault, now } = c.get('deps');
    const secret = decryptField(await vault.get(user.id), `users.totp:${user.id}`, user.totpSecretEnc);
    const result = verifyTotp(secret, input.code, { now: now().getTime() });
    if (!result.ok) throw new ApiError(400, 'invalid-code');
    await db.update(users).set({ totpEnabledAt: now(), totpLastCounter: result.counter }).where(eq(users.id, user.id));
    const recoveryCodes = await replaceRecoveryCodes(db, vault, user.id);
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.mfa-enabled' });
    return c.json({ status: 'enabled', recoveryCodes });
  })
  .post('/mfa/disable', async (c) => {
    requireRecentAuth(c);
    const user = c.get('user');
    const { db } = c.get('deps');
    await db
      .update(users)
      .set({ totpEnabledAt: null, totpSecretEnc: null, totpLastCounter: null })
      .where(eq(users.id, user.id));
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.mfa-disabled' });
    return c.json({ status: 'disabled' });
  })
  .delete('/sessions/:id', async (c) => {
    const prefix = c.req.param('id');
    const user = c.get('user');
    const { db } = c.get('deps');
    const list = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, user.id));
    const target = list.find((s) => s.id.startsWith(prefix) && prefix.length >= 12);
    if (!target) throw new ApiError(404, 'not-found');
    await db.delete(sessions).where(eq(sessions.id, target.id));
    return c.json({ status: 'signed-out' });
  })
  .get('/export', async (c) => {
    requireRecentAuth(c);
    const user = c.get('user');
    const { db, vault, brokerById, now } = c.get('deps');
    const profile = await loadProfile(db, vault, user.id);
    const caseRows = await db.select().from(cases).where(eq(cases.userId, user.id));
    const caseIds = caseRows.map((row) => row.id);
    const requestRows = caseIds.length ? await db.select().from(requests).where(inArray(requests.caseId, caseIds)) : [];
    const eventRows = await db.select().from(caseEvents).where(eq(caseEvents.userId, user.id));
    const messageRows = await db.select().from(messages).where(eq(messages.userId, user.id));
    const authorizationRows = await db
      .select()
      .from(authorizations)
      .where(eq(authorizations.userId, user.id))
      .orderBy(authorizations.signedAt);
    const sessionRows = await db.select().from(sessions).where(eq(sessions.userId, user.id));
    const exclusionRows = await db.select().from(brokerExclusions).where(eq(brokerExclusions.userId, user.id));
    const auditRows = await db.select().from(auditEvents).where(eq(auditEvents.userId, user.id));
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.export' });
    const exported = {
      exportedAt: now().toISOString(),
      account: {
        email: await userEmail(vault, user),
        locale: user.locale,
        createdAt: user.createdAt,
        emailVerifiedAt: user.emailVerifiedAt,
        twoFactor: !!user.totpEnabledAt,
        weeklySummary: user.notifyDigest,
        aiClassification: user.aiClassification,
        termsVersion: user.termsVersion,
        termsAcceptedAt: user.termsAcceptedAt,
        termsLocale: user.termsLocale,
        adultConfirmedAt: user.adultConfirmedAt,
      },
      profile: profile && {
        name: profile.name,
        birthDate: profile.birthDate,
        country: profile.country,
        california: profile.california,
        status: profile.status,
        intervalMonths: profile.intervalMonths,
        includeNewBrokers: profile.includeNewBrokers,
        optionalDetails: profile.optionalKinds,
        activatedAt: profile.activatedAt,
        nextCycleAt: profile.nextCycleAt,
      },
      identifiers: await listIdentifiers(db, vault, user.id),
      // Every authorisation ever signed, revoked ones included, with the signed PDF (base64).
      authorizations: await Promise.all(
        authorizationRows.map(async (row) => ({
          id: row.id,
          version: row.version,
          locale: row.locale,
          signedName: await authorizationSignedName(vault, row),
          scope: row.scope,
          signedAt: row.signedAt,
          revokedAt: row.revokedAt,
          documentSha256: row.documentSha256,
          pdfBase64: (await authorizationDocument(vault, row)).toString('base64'),
        })),
      ),
      excludedBrokers: exclusionRows.map((row) => ({
        brokerId: row.brokerId,
        brokerName: brokerById.get(row.brokerId)?.name ?? row.brokerId,
        createdAt: row.createdAt,
      })),
      sessions: sessionRows.map((row) => ({
        stage: row.stage,
        userAgent: row.userAgent,
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        expiresAt: row.expiresAt,
      })),
      cases: caseRows.map((row) => ({
        ...row,
        brokerName: brokerById.get(row.brokerId)?.name ?? row.brokerId,
        requests: requestRows.filter((r) => r.caseId === row.id),
        events: eventRows.filter((e) => e.caseId === row.id),
      })),
      messages: await Promise.all(
        messageRows.map(async (row) => ({
          id: row.id,
          caseId: row.caseId,
          direction: row.direction,
          kind: row.kind,
          status: row.status,
          messageId: row.messageIdHeader,
          inReplyTo: row.inReplyTo,
          recipientDomain: row.recipientDomain,
          senderDomain: row.senderDomain,
          provider: row.provider,
          contentDigest: row.contentSha256,
          createdAt: row.createdAt,
          sentAt: row.sentAt,
          receivedAt: row.receivedAt,
          classification: row.classification,
          content: row.contentEnc ? await messageContent<OutboundContent | InboundContent>(vault, row) : null,
          contentPurgedAt: row.contentPurgedAt,
        })),
      ),
      securityLog: auditRows.map((row) => ({
        action: row.action,
        actor: row.actor,
        target: row.targetType ? { type: row.targetType, id: row.targetId } : null,
        details: row.meta,
        createdAt: row.createdAt,
      })),
    };
    c.header('Content-Disposition', 'attachment; filename="tarnblau-export.json"');
    return c.json(exported);
  })
  .delete('/', async (c) => {
    requireRecentAuth(c);
    const user = c.get('user');
    const { db, vault, config } = c.get('deps');
    const email = await userEmail(vault, user);
    await db.transaction(async (tx) => {
      await tx.delete(users).where(eq(users.id, user.id));
      await vault.shred(user.id, tx as unknown as typeof db);
    });
    await audit(db, { actor: 'system', action: 'account.deleted' });
    await sendAccountMail(db, vault, config, { userId: null, to: email, locale: user.locale, kind: 'deleted' });
    clearSessionCookie(c);
    return c.json({ status: 'deleted' });
  });
