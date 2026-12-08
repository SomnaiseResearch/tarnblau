import { randomInt } from 'node:crypto';
import { normalizeEmail, uuidv7 } from '@tarnblau/core';
import {
  auditEvents,
  type Db,
  invitations,
  oneTimeCodes,
  rateLimits,
  recoveryCodes,
  sessions,
  users,
} from '@tarnblau/db';
import {
  constantTimeEqual,
  decryptField,
  encryptField,
  hashPassword,
  hashToken,
  randomDigits,
  randomToken,
} from '@tarnblau/security';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { Vault } from './vault.ts';

export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;

export const SESSION_IDLE_MS = 14 * 86_400_000;
export const SESSION_ABSOLUTE_MS = 30 * 86_400_000;
export const MFA_STAGE_MS = 10 * 60_000;
export const CODE_TTL_MS = 15 * 60_000;
export const CODE_MAX_ATTEMPTS = 5;

const EMAIL_INDEX = 'user-email';

export class AccountError extends Error {
  override name = 'AccountError';
  readonly code: string;
  constructor(code: string, message = code) {
    super(message);
    this.code = code;
  }
}

/** Creates an account. The e-mail is stored encrypted with the user's own key plus a blind index for login. */
export async function createUser(
  db: Db,
  vault: Vault,
  input: {
    email: string;
    password: string;
    locale: string;
    /** Terms version and time the person accepted them, with the confirmation of being of age (sign-up form). */
    accepted?: { termsVersion: string; at: Date };
  },
): Promise<User> {
  const email = normalizeEmail(input.email);
  if (!email) throw new AccountError('invalid-email');
  const id = uuidv7();
  const emailIndex = vault.index(EMAIL_INDEX, email);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const existing = await tx.select({ id: users.id }).from(users).where(eq(users.emailIndex, emailIndex));
    if (existing.length) throw new AccountError('email-taken');
    const key = await vault.create(id, tx as unknown as Db);
    const [user] = await tx
      .insert(users)
      .values({
        id,
        emailIndex,
        emailEnc: encryptField(key, `users.email:${id}`, email),
        passwordHash,
        locale: input.locale === 'de' ? 'de' : 'en',
        ...(input.accepted
          ? {
              termsVersion: input.accepted.termsVersion,
              termsAcceptedAt: input.accepted.at,
              termsLocale: input.locale === 'de' ? 'de' : 'en',
              adultConfirmedAt: input.accepted.at,
            }
          : {}),
      })
      .returning();
    return user!;
  });
}

export async function findUserByEmail(db: Db, vault: Vault, email: string): Promise<User | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.emailIndex, vault.index(EMAIL_INDEX, normalized)));
  return user ?? null;
}

export async function findUser(db: Db, id: string): Promise<User | null> {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user ?? null;
}

export async function userEmail(vault: Vault, user: Pick<User, 'id' | 'emailEnc'>): Promise<string> {
  return decryptField(await vault.get(user.id), `users.email:${user.id}`, user.emailEnc);
}

/** Starts a session. Only the SHA-256 digest of the token is stored. */
export async function createSession(
  db: Db,
  userId: string,
  stage: 'mfa' | 'full',
  userAgent: string | null,
  now = new Date(),
): Promise<{ token: string; session: Session }> {
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + (stage === 'mfa' ? MFA_STAGE_MS : SESSION_IDLE_MS));
  const [session] = await db
    .insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      stage,
      userAgent: userAgent?.slice(0, 200) ?? null,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      reauthenticatedAt: stage === 'full' ? now : null,
    })
    .returning();
  return { token, session: session! };
}

/** Resolves a session token, sliding the idle expiry and enforcing the absolute lifetime. */
export async function resolveSession(
  db: Db,
  token: string,
  now = new Date(),
): Promise<{ session: Session; user: User; renewed?: boolean } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hashToken(token)), gt(sessions.expiresAt, now)));
  if (!row) return null;
  if (row.session.stage === 'full') {
    const absoluteEnd = row.session.createdAt.getTime() + SESSION_ABSOLUTE_MS;
    if (now.getTime() > absoluteEnd) {
      await db.delete(sessions).where(eq(sessions.id, row.session.id));
      return null;
    }
    if (now.getTime() - row.session.lastSeenAt.getTime() > 60_000) {
      const expiresAt = new Date(Math.min(now.getTime() + SESSION_IDLE_MS, absoluteEnd));
      await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.id, row.session.id));
      // The caller renews the cookie with it, so the browser keeps the session as long as the server does.
      return { ...row, session: { ...row.session, lastSeenAt: now, expiresAt }, renewed: true };
    }
  }
  return row;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

/** Signs out every other device, for example after a password change. */
export async function deleteOtherSessions(db: Db, userId: string, keepSessionId: string | null): Promise<void> {
  const all = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  for (const { id } of all) if (id !== keepSessionId) await db.delete(sessions).where(eq(sessions.id, id));
}

/**
 * Keyed hash of a one-time or recovery code. The codes are short (8 digits, 10 letters), so a plain hash in the
 * database could be reversed by trying every value; the blind-index key never lives in the database.
 */
function codeHash(vault: Pick<Vault, 'index'>, purpose: string, value: string): string {
  return vault.index(`code:${purpose}`, value).toString('hex');
}

/** Issues a fresh numeric code for a purpose and invalidates earlier ones. Returns the code for the mail. */
export async function issueCode(
  db: Db,
  vault: Pick<Vault, 'index'>,
  userId: string,
  purpose: 'verify-email' | 'reset-password' | 'verify-identifier',
  targetId: string | null = null,
  now = new Date(),
): Promise<string> {
  const code = randomDigits(8);
  await db
    .update(oneTimeCodes)
    .set({ consumedAt: now })
    .where(and(eq(oneTimeCodes.userId, userId), eq(oneTimeCodes.purpose, purpose), isNull(oneTimeCodes.consumedAt)));
  await db.insert(oneTimeCodes).values({
    id: uuidv7(),
    userId,
    purpose,
    targetId,
    codeHash: codeHash(vault, purpose, `${targetId ?? ''}:${code}`),
    expiresAt: new Date(now.getTime() + CODE_TTL_MS),
  });
  return code;
}

/** Checks a code. Five wrong attempts burn it. Returns the target id on success. */
export async function consumeCode(
  db: Db,
  vault: Pick<Vault, 'index'>,
  userId: string,
  purpose: 'verify-email' | 'reset-password' | 'verify-identifier',
  code: string,
  now = new Date(),
): Promise<{ ok: true; targetId: string | null } | { ok: false }> {
  const [row] = await db
    .select()
    .from(oneTimeCodes)
    .where(
      and(
        eq(oneTimeCodes.userId, userId),
        eq(oneTimeCodes.purpose, purpose),
        isNull(oneTimeCodes.consumedAt),
        gt(oneTimeCodes.expiresAt, now),
      ),
    )
    .orderBy(sql`${oneTimeCodes.createdAt} desc`)
    .limit(1);
  if (!row) return { ok: false };
  const normalized = code.replace(/\s/g, '');
  const matches =
    /^\d{8}$/.test(normalized) &&
    constantTimeEqual(codeHash(vault, purpose, `${row.targetId ?? ''}:${normalized}`), row.codeHash);
  if (!matches) {
    const attempts = row.attempts + 1;
    await db
      .update(oneTimeCodes)
      .set({ attempts, consumedAt: attempts >= CODE_MAX_ATTEMPTS ? now : null })
      .where(eq(oneTimeCodes.id, row.id));
    return { ok: false };
  }
  await db.update(oneTimeCodes).set({ consumedAt: now }).where(eq(oneTimeCodes.id, row.id));
  return { ok: true, targetId: row.targetId };
}

/** Ten single-use recovery codes for two-factor sign-in, shown once. */
export async function replaceRecoveryCodes(db: Db, vault: Pick<Vault, 'index'>, userId: string): Promise<string[]> {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const codes = Array.from({ length: 10 }, () => {
    let out = '';
    for (let i = 0; i < 10; i++) out += alphabet[randomInt(alphabet.length)];
    return `${out.slice(0, 5)}-${out.slice(5)}`;
  });
  await db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
  await db
    .insert(recoveryCodes)
    .values(codes.map((code) => ({ id: uuidv7(), userId, codeHash: codeHash(vault, 'recovery', code) })));
  return codes;
}

export async function useRecoveryCode(
  db: Db,
  vault: Pick<Vault, 'index'>,
  userId: string,
  code: string,
  now = new Date(),
): Promise<boolean> {
  const normalized = code.trim().toLowerCase();
  const used = await db
    .update(recoveryCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(recoveryCodes.userId, userId),
        eq(recoveryCodes.codeHash, codeHash(vault, 'recovery', normalized)),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .returning({ id: recoveryCodes.id });
  return used.length > 0;
}

/**
 * Fixed-window rate limiter in Postgres, shared by all API replicas. Keys should not contain raw personal data:
 * hash e-mail addresses and IPs before building a key.
 */
export async function rateLimit(
  db: Db,
  key: string,
  limit: number,
  windowSeconds: number,
  now = new Date(),
): Promise<boolean> {
  const windowStart = new Date(Math.floor(now.getTime() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} = ${windowStart} THEN ${rateLimits.count} + 1 ELSE 1 END`,
        windowStart,
      },
    })
    .returning({ count: rateLimits.count });
  return (row?.count ?? 0) <= limit;
}

/** Removes expired sessions, codes and rate-limit windows. */
export async function cleanupExpired(db: Db, now = new Date()): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(oneTimeCodes).where(lt(oneTimeCodes.expiresAt, new Date(now.getTime() - 86_400_000)));
  await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - 86_400_000)));
  await db.delete(invitations).where(lt(invitations.expiresAt, now));
}

export type AuditAction =
  | 'account.created'
  | 'account.verified'
  | 'account.login'
  | 'account.login-failed'
  | 'account.logout'
  | 'account.password-changed'
  | 'account.password-reset'
  | 'account.mfa-enabled'
  | 'account.mfa-disabled'
  | 'account.export'
  | 'account.digest-disabled'
  | 'account.terms-accepted'
  | 'account.deleted'
  | 'profile.activated'
  | 'profile.updated'
  | 'profile.paused'
  | 'profile.resumed'
  | 'authorization.signed'
  | 'request.robot-approved'
  | 'authorization.revoked'
  | 'operator.viewed-case'
  | 'operator.resolved-case'
  | 'operator.labeled-message'
  | 'operator.viewed-message'
  | 'operator.assigned-message'
  | 'operator.abuse-lookup'
  | 'operator.invited'
  | 'operator.revoked-invitation'
  | 'operator.removed-identifier'
  | 'operator.revoked-authorization'
  | 'operator.paused-broker'
  | 'operator.trusted-reply-domain'
  | 'operator.removed-reply-domain'
  | 'operator.reprocessed-review';

/** Security and accountability log. Never put personal data into `meta`. */
export async function audit(
  db: Db,
  entry: {
    userId?: string | null;
    actor: 'user' | 'operator' | 'system';
    actorId?: string | null;
    action: AuditAction;
    targetType?: string;
    targetId?: string;
    meta?: Record<string, string | number | boolean | null>;
  },
): Promise<void> {
  await db.insert(auditEvents).values({
    id: uuidv7(),
    userId: entry.userId ?? null,
    actor: entry.actor,
    actorId: entry.actorId ?? null,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    meta: entry.meta ?? null,
  });
}

/**
 * One-click unsubscribe from the weekly summary (RFC 8058): a link signed with a keyed hash of the account id, so
 * nobody can turn off the summary of someone else and no login is needed.
 */
export function digestUnsubscribeUrl(origin: string, vault: Pick<Vault, 'index'>, userId: string): string {
  const token = vault.index('unsubscribe.digest', userId).toString('base64url');
  return `${origin.replace(/\/$/, '')}/api/unsubscribe/digest?u=${userId}&t=${token}`;
}

export function digestUnsubscribeValid(vault: Pick<Vault, 'index'>, userId: string, token: string): boolean {
  if (!/^[0-9a-f-]{36}$/.test(userId) || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return false;
  return constantTimeEqual(vault.index('unsubscribe.digest', userId).toString('base64url'), token);
}
