import { TERMS_VERSION } from '@tarnblau/core';
import { sessions, users } from '@tarnblau/db';
import {
  AccountError,
  addIdentifier,
  audit,
  consumeCode,
  consumeInvitation,
  createSession,
  createUser,
  deleteOtherSessions,
  deleteSession,
  findUserByEmail,
  hasOpenInvitations,
  isInvited,
  issueCode,
  loadProfile,
  MFA_STAGE_MS,
  mayCreateAccount,
  publicSignup,
  SESSION_IDLE_MS,
  useRecoveryCode,
  userEmail,
} from '@tarnblau/platform';
import {
  decoyPasswordHash,
  decryptField,
  hashPassword,
  needsRehash,
  PASSWORD_MAX_LENGTH,
  passwordProblem,
  verifyPassword,
  verifyTotp,
} from '@tarnblau/security';
import { and, eq } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';
import { type ApiEnv, ApiError } from '../context.ts';
import { sendAccountMail } from '../mails.ts';
import {
  body,
  clearSessionCookie,
  cookieName,
  emailKey,
  limit,
  requireSession,
  setSessionCookie,
} from '../security.ts';

const email = z.string().trim().min(3).max(254);
const password = z.string().min(1).max(PASSWORD_MAX_LENGTH);
const code = z.string().trim().min(4).max(20);
const locale = z.enum(['de', 'en']).default('en');

async function replaceSameBrowserSessions(
  db: Context<ApiEnv>['var']['deps']['db'],
  userId: string,
  userAgent: string | null,
) {
  const normalized = userAgent?.slice(0, 200) ?? null;
  if (!normalized) return;
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), eq(sessions.stage, 'full'), eq(sessions.userAgent, normalized)));
}

async function startSession(c: Context<ApiEnv>, user: typeof users.$inferSelect) {
  const { db, now } = c.get('deps');
  // Signing in again in the same browser replaces that browser's session instead of leaving old entries behind.
  const previous = getCookie(c, cookieName(c));
  if (previous) await deleteSession(db, previous);
  const stage = user.totpEnabledAt ? 'mfa' : 'full';
  const userAgent = c.req.header('user-agent') ?? null;
  if (stage === 'full') await replaceSameBrowserSessions(db, user.id, userAgent);
  const { token } = await createSession(db, user.id, stage, userAgent, now());
  setSessionCookie(c, token, Math.floor((stage === 'mfa' ? MFA_STAGE_MS : SESSION_IDLE_MS) / 1000));
  if (stage === 'full') await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.login' });
  return stage;
}

/** Sign-up, verification, sign-in with optional TOTP, password reset. Responses never reveal whether an account exists. */
export const authRoutes = new Hono<ApiEnv>()
  .post('/signup', async (c) => {
    const { config: settings, db, vault, now } = c.get('deps');
    // A private instance closes public sign-up; listed addresses (TB_SIGNUP_ALLOWLIST) and invited ones can still join.
    const closed = !publicSignup(settings) && settings.TB_SIGNUP_ALLOWLIST.size === 0;
    if (closed && !(await hasOpenInvitations(db, now()))) throw new ApiError(403, 'signup-closed');
    const input = await body(
      c,
      z.object({ email, password, locale, acceptTerms: z.literal(true), adult: z.literal(true) }),
    );
    await limit(c, 'signup-ip', c.get('clientKey'), 10, 3600);
    await limit(c, 'signup-email', emailKey(c, input.email), 3, 3600);
    const problem = passwordProblem(input.password, [input.email.split('@')[0] ?? '']);
    if (problem) throw new ApiError(422, `password-${problem}`);
    // Any other address gets the usual answer and no mail, so the list and the invitations cannot be probed.
    const admitted = mayCreateAccount(settings, input.email) || (await isInvited(db, vault, input.email, now()));
    if (!admitted) return c.json({ status: 'verification-sent' }, 202);
    const { config } = c.get('deps');
    try {
      const user = await createUser(db, vault, {
        email: input.email,
        password: input.password,
        locale: input.locale,
        accepted: { termsVersion: TERMS_VERSION, at: c.get('deps').now() },
      });
      const codeValue = await issueCode(db, vault, user.id, 'verify-email');
      await sendAccountMail(db, vault, config, {
        userId: user.id,
        to: await userEmail(vault, user),
        locale: input.locale,
        kind: 'verify',
        code: codeValue,
      });
      await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.created' });
    } catch (error) {
      if (!(error instanceof AccountError)) throw error;
      if (error.code === 'invalid-email') throw new ApiError(422, 'invalid-email');
      const existing = await findUserByEmail(db, vault, input.email);
      if (existing) {
        const to = await userEmail(vault, existing);
        await sendAccountMail(db, vault, config, {
          userId: existing.id,
          to,
          locale: existing.locale,
          kind: 'account-exists',
        });
      }
    }
    return c.json({ status: 'verification-sent' }, 202);
  })
  .post('/verify', async (c) => {
    const input = await body(c, z.object({ email, code }));
    await limit(c, 'verify-ip', c.get('clientKey'), 30, 3600);
    await limit(c, 'verify-email', emailKey(c, input.email), 10, 3600);
    const { db, vault, now } = c.get('deps');
    const user = await findUserByEmail(db, vault, input.email);
    if (!user) throw new ApiError(400, 'invalid-code');
    const result = await consumeCode(db, vault, user.id, 'verify-email', input.code, now());
    if (!result.ok) throw new ApiError(400, 'invalid-code');
    if (!user.emailVerifiedAt) {
      await db.update(users).set({ emailVerifiedAt: now(), updatedAt: now() }).where(eq(users.id, user.id));
      await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.verified' });
    }
    // The account exists and its address is confirmed: an invitation for it is used up.
    await consumeInvitation(db, vault, input.email);
    const stage = await startSession(c, { ...user, emailVerifiedAt: now() });
    return c.json({ status: stage === 'mfa' ? 'mfa-required' : 'signed-in' });
  })
  .post('/resend', async (c) => {
    const input = await body(c, z.object({ email }));
    await limit(c, 'resend-email', emailKey(c, input.email), 3, 3600);
    const { db, vault, config } = c.get('deps');
    const user = await findUserByEmail(db, vault, input.email);
    if (user && !user.emailVerifiedAt) {
      const codeValue = await issueCode(db, vault, user.id, 'verify-email');
      await sendAccountMail(db, vault, config, {
        userId: user.id,
        to: await userEmail(vault, user),
        locale: user.locale,
        kind: 'verify',
        code: codeValue,
      });
    }
    return c.json({ status: 'verification-sent' }, 202);
  })
  .post('/login', async (c) => {
    const input = await body(c, z.object({ email, password }));
    await limit(c, 'login-ip', c.get('clientKey'), 30, 900);
    await limit(c, 'login-email', emailKey(c, input.email), 10, 900);
    const { db, vault, config } = c.get('deps');
    const user = await findUserByEmail(db, vault, input.email);
    const valid = await verifyPassword(input.password, user?.passwordHash ?? (await decoyPasswordHash()));
    if (!user || !valid) {
      if (user) await audit(db, { userId: user.id, actor: 'user', action: 'account.login-failed' });
      throw new ApiError(401, 'invalid-credentials');
    }
    if (needsRehash(user.passwordHash)) {
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(input.password) })
        .where(eq(users.id, user.id));
    }
    if (!user.emailVerifiedAt) {
      const codeValue = await issueCode(db, vault, user.id, 'verify-email');
      await sendAccountMail(db, vault, config, {
        userId: user.id,
        to: await userEmail(vault, user),
        locale: user.locale,
        kind: 'verify',
        code: codeValue,
      });
      return c.json({ status: 'verification-required' });
    }
    const stage = await startSession(c, user);
    return c.json({ status: stage === 'mfa' ? 'mfa-required' : 'signed-in' });
  })
  .post('/mfa', requireSession({ stage: 'mfa' }), async (c) => {
    const input = await body(c, z.object({ code }));
    const user = c.get('user');
    await limit(c, 'mfa-user', user.id, 10, 900);
    const { db, vault, now } = c.get('deps');
    let ok = false;
    if (/^\d{6}$/.test(input.code.replace(/\s/g, '')) && user.totpSecretEnc) {
      const secret = decryptField(await vault.get(user.id), `users.totp:${user.id}`, user.totpSecretEnc);
      const result = verifyTotp(secret, input.code, { now: now().getTime(), lastCounter: user.totpLastCounter });
      if (result.ok) {
        ok = true;
        await db.update(users).set({ totpLastCounter: result.counter }).where(eq(users.id, user.id));
      }
    } else {
      ok = await useRecoveryCode(db, vault, user.id, input.code, now());
    }
    if (!ok) throw new ApiError(400, 'invalid-code');
    await deleteSession(db, c.get('token'));
    const userAgent = c.req.header('user-agent') ?? null;
    await replaceSameBrowserSessions(db, user.id, userAgent);
    const { token } = await createSession(db, user.id, 'full', userAgent, now());
    setSessionCookie(c, token, Math.floor(SESSION_IDLE_MS / 1000));
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.login' });
    return c.json({ status: 'signed-in' });
  })
  .post('/logout', requireSession({ verified: false }), async (c) => {
    await deleteSession(c.get('deps').db, c.get('token'));
    clearSessionCookie(c);
    return c.json({ status: 'signed-out' });
  })
  .post('/reset/request', async (c) => {
    const input = await body(c, z.object({ email }));
    await limit(c, 'reset-ip', c.get('clientKey'), 10, 3600);
    await limit(c, 'reset-email', emailKey(c, input.email), 3, 3600);
    const { db, vault, config } = c.get('deps');
    const user = await findUserByEmail(db, vault, input.email);
    if (user) {
      const codeValue = await issueCode(db, vault, user.id, 'reset-password');
      await sendAccountMail(db, vault, config, {
        userId: user.id,
        to: await userEmail(vault, user),
        locale: user.locale,
        kind: 'reset',
        code: codeValue,
      });
    }
    return c.json({ status: 'reset-sent' }, 202);
  })
  .post('/reset/confirm', async (c) => {
    const input = await body(c, z.object({ email, code, password }));
    await limit(c, 'reset-confirm', emailKey(c, input.email), 10, 3600);
    const { db, vault, config, now } = c.get('deps');
    const user = await findUserByEmail(db, vault, input.email);
    if (!user) throw new ApiError(400, 'invalid-code');
    const problem = passwordProblem(input.password, [input.email.split('@')[0] ?? '']);
    if (problem) throw new ApiError(422, `password-${problem}`);
    const result = await consumeCode(db, vault, user.id, 'reset-password', input.code, now());
    if (!result.ok) throw new ApiError(400, 'invalid-code');
    await db
      .update(users)
      .set({
        passwordHash: await hashPassword(input.password),
        emailVerifiedAt: user.emailVerifiedAt ?? now(),
        updatedAt: now(),
      })
      .where(eq(users.id, user.id));
    await deleteOtherSessions(db, user.id, null);
    await audit(db, { userId: user.id, actor: 'user', actorId: user.id, action: 'account.password-reset' });
    await sendAccountMail(db, vault, config, {
      userId: user.id,
      to: await userEmail(vault, user),
      locale: user.locale,
      kind: 'password-changed',
    });
    const stage = await startSession(c, user);
    return c.json({ status: stage === 'mfa' ? 'mfa-required' : 'signed-in' });
  })
  .get('/session', requireSession({ verified: false }), async (c) => {
    const user = c.get('user');
    const { db, vault } = c.get('deps');
    const profile = await loadProfile(db, vault, user.id);
    return c.json({
      user: {
        id: user.id,
        email: await userEmail(vault, user),
        locale: user.locale,
        role: user.role,
        verified: !!user.emailVerifiedAt,
        mfa: !!user.totpEnabledAt,
      },
      profile: profile ? { status: profile.status, country: profile.country } : null,
      // Changed terms apply only with the person's express consent (terms section 9(2)); the app asks for it.
      terms: { accepted: user.termsVersion, current: TERMS_VERSION },
    });
  });

/** Adds the login address as the first verified identifier when the profile is created. */
export async function seedLoginIdentifier(c: Context<ApiEnv>, country: Parameters<typeof addIdentifier>[3]) {
  const { db, vault } = c.get('deps');
  const user = c.get('user');
  await addIdentifier(db, vault, user.id, country, { kind: 'email', value: await userEmail(vault, user) }, true);
}
