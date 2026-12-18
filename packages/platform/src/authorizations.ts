import { createHash } from 'node:crypto';
import { brokersFor, type Country } from '@tarnblau/catalog';
import { uuidv7 } from '@tarnblau/core';
import { authorizations, type Db, profiles } from '@tarnblau/db';
import {
  AUTHORIZATION_VERSION,
  allowsUnattendedForms,
  type DrawnSignature,
  renderAuthorizationPdf,
  selfOperated,
} from '@tarnblau/documents';
import { decryptField, decryptFieldBytes, encryptField } from '@tarnblau/security';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { AccountError } from './accounts.ts';
import { agentFrom, type Config } from './config.ts';
import { loadProfile } from './subjects.ts';
import type { Vault } from './vault.ts';

export type AuthorizationRow = typeof authorizations.$inferSelect;

const sameName = (a: string, b: string) =>
  a.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase() ===
  b.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();

/**
 * Signs the confirmation and authorisation: the person types their full name, which must match the profile, and
 * draws their signature (or, as the accessible alternative, signs by the typed name alone). The PDF and the drawn
 * strokes are stored encrypted, the PDF's SHA-256 recorded, then the profile becomes active.
 */
export async function signAuthorization(
  db: Db,
  vault: Vault,
  config: Config,
  userId: string,
  input: { signedName: string; locale: 'de' | 'en'; signature?: DrawnSignature | null },
  now = new Date(),
): Promise<AuthorizationRow> {
  const profile = await loadProfile(db, vault, userId);
  if (!profile) throw new AccountError('profile-missing');
  const expected = `${profile.name.given} ${profile.name.family}`;
  if (!sameName(input.signedName, expected)) throw new AccountError('signature-mismatch');
  const id = uuidv7();
  const pdf = await renderAuthorizationPdf({
    id,
    signedName: expected,
    signedAt: now,
    country: profile.country as Country,
    california: profile.california,
    includeNewBrokers: profile.includeNewBrokers,
    agent: agentFrom(config),
    locale: input.locale,
    signature: input.signature ?? null,
  });
  const key = await vault.get(userId);
  return db.transaction(async (tx) => {
    await tx
      .update(authorizations)
      .set({ revokedAt: now })
      .where(and(eq(authorizations.userId, userId), isNull(authorizations.revokedAt)));
    const [row] = await tx
      .insert(authorizations)
      .values({
        id,
        userId,
        version: AUTHORIZATION_VERSION,
        locale: input.locale,
        signedNameEnc: encryptField(key, `authorizations.name:${id}`, expected),
        documentEnc: encryptField(key, `authorizations.document:${id}`, pdf),
        documentSha256: createHash('sha256').update(pdf).digest('hex'),
        signatureEnc: input.signature
          ? encryptField(key, `authorizations.signature:${id}`, JSON.stringify(input.signature))
          : null,
        signatureMethod: input.signature ? 'drawn' : 'typed',
        scope: {
          countries: [profile.country],
          includeNewBrokers: profile.includeNewBrokers,
          brokerIds: brokersFor(profile.country as Country, { california: profile.california }).map(
            (broker) => broker.id,
          ),
        },
        signedAt: now,
      })
      .returning();
    await tx
      .update(profiles)
      .set({ status: 'active', activatedAt: now, nextCycleAt: now, updatedAt: now })
      .where(eq(profiles.userId, userId));
    return row!;
  });
}

export async function currentAuthorization(db: Db, userId: string): Promise<AuthorizationRow | null> {
  const [row] = await db
    .select()
    .from(authorizations)
    .where(and(eq(authorizations.userId, userId), isNull(authorizations.revokedAt)))
    .orderBy(desc(authorizations.signedAt))
    .limit(1);
  return row ?? null;
}

/**
 * Whether the authorisation lets our robot file through a broker's web form without the person approving the filing:
 * always for someone who runs the service for themselves, otherwise from the version that says so.
 */
export function unattendedFormsAuthorized(
  authorization: Pick<AuthorizationRow, 'version'> | null,
  personName: string,
  config: Config,
): boolean {
  if (!authorization) return false;
  return (
    selfOperated({ signedName: personName, agent: agentFrom(config) }) || allowsUnattendedForms(authorization.version)
  );
}

/** Whether this person runs the service for themselves: their signed name is the operator's. */
export function operatesForThemselves(subject: { name: { given: string; family: string } }, config: Config): boolean {
  return selfOperated({ signedName: `${subject.name.given} ${subject.name.family}`, agent: agentFrom(config) });
}

export async function authorizationDocument(vault: Vault, row: AuthorizationRow): Promise<Buffer> {
  return decryptFieldBytes(await vault.get(row.userId), `authorizations.document:${row.id}`, row.documentEnc);
}

export async function authorizationSignedName(vault: Vault, row: AuthorizationRow): Promise<string> {
  return decryptField(await vault.get(row.userId), `authorizations.name:${row.id}`, row.signedNameEnc);
}

/** Revokes the authorisation and stops the profile. Requests already sent cannot be recalled. */
export async function revokeAuthorization(db: Db, userId: string, now = new Date()): Promise<void> {
  await db
    .update(authorizations)
    .set({ revokedAt: now })
    .where(and(eq(authorizations.userId, userId), isNull(authorizations.revokedAt)));
  await db
    .update(profiles)
    .set({ status: 'revoked', nextCycleAt: null, updatedAt: now })
    .where(eq(profiles.userId, userId));
}
