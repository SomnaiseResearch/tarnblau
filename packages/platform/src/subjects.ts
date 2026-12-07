import { type Country, type IdentifierKind as DetailKind, identifierKinds } from '@forget-me/catalog';
import {
  addressKey,
  normalizeAdvertisingId,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  normalizeProfileUrl,
  type PostalAddress,
  type Subject,
  type SubjectIdentifier,
  uuidv7,
} from '@forget-me/core';
import { type Db, type IdentifierKind, identifiers, profiles } from '@forget-me/db';
import { decryptJson, encryptJson } from '@forget-me/security';
import { and, eq } from 'drizzle-orm';
import { AccountError } from './accounts.ts';
import type { Vault } from './vault.ts';

/** Profile and identifier storage. Every value is encrypted with the owner's data key. */

export interface ProfileInput {
  country: Country;
  california: boolean;
  name: { given: string; family: string; alternates: string[] };
  birthDate: string | null;
  intervalMonths: 2 | 3 | 6;
  includeNewBrokers: boolean;
}

export type IdentifierInput =
  | { kind: 'email' | 'workEmail' | 'phone' | 'profileUrl'; value: string }
  | { kind: 'address'; value: PostalAddress }
  | { kind: 'advertisingId'; value: { id: string; platform: 'ios' | 'android' } };

export type StoredIdentifier = SubjectIdentifier & { createdAt: Date };

function normalizeProfile(input: ProfileInput): ProfileInput {
  const given = normalizeName(input.name.given);
  const family = normalizeName(input.name.family);
  if (!given || !family) throw new AccountError('invalid-name');
  const alternates = input.name.alternates
    .map((name) => normalizeName(name))
    .filter((name): name is string => !!name)
    .slice(0, 5);
  if (input.birthDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.birthDate))
    throw new AccountError('invalid-birth-date');
  return { ...input, name: { given, family, alternates }, california: input.country === 'US' && input.california };
}

/** Creates or updates the protection profile (names, country, schedule). */
export async function saveProfile(db: Db, vault: Vault, userId: string, input: ProfileInput): Promise<void> {
  const profile = normalizeProfile(input);
  const key = await vault.get(userId);
  const values = {
    country: profile.country,
    california: profile.california,
    namesEnc: encryptJson(key, `profiles.names:${userId}`, profile.name),
    birthDateEnc: profile.birthDate ? encryptJson(key, `profiles.birth-date:${userId}`, profile.birthDate) : null,
    intervalMonths: profile.intervalMonths,
    includeNewBrokers: profile.includeNewBrokers,
    updatedAt: new Date(),
  };
  await db
    .insert(profiles)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: profiles.userId, set: values });
}

/**
 * Kinds of details that may go to brokers which list them as helpful but not needed. A new profile has none
 * (Art. 25(2) GDPR); the person opts in per kind.
 */
export async function setOptionalKinds(db: Db, userId: string, kinds: readonly DetailKind[]): Promise<DetailKind[]> {
  const allowed = [...new Set(kinds)].filter((kind) => identifierKinds.includes(kind) && kind !== 'name');
  await db.update(profiles).set({ optionalKinds: allowed, updatedAt: new Date() }).where(eq(profiles.userId, userId));
  return allowed;
}

export async function loadProfile(db: Db, vault: Vault, userId: string) {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId));
  if (!row) return null;
  const key = await vault.get(userId);
  return {
    ...row,
    name: decryptJson<ProfileInput['name']>(key, `profiles.names:${userId}`, row.namesEnc),
    birthDate: row.birthDateEnc ? decryptJson<string>(key, `profiles.birth-date:${userId}`, row.birthDateEnc) : null,
  };
}

function normalizeIdentifier(
  input: IdentifierInput,
  country: Country,
): { value: SubjectIdentifier['value']; indexValue: string } {
  switch (input.kind) {
    case 'email':
    case 'workEmail': {
      const email = normalizeEmail(input.value);
      if (!email) throw new AccountError('invalid-email');
      return { value: email, indexValue: email };
    }
    case 'phone': {
      const phone = normalizePhone(input.value, country);
      if (!phone) throw new AccountError('invalid-phone');
      return { value: phone, indexValue: phone };
    }
    case 'profileUrl': {
      const url = normalizeProfileUrl(input.value);
      if (!url) throw new AccountError('invalid-url');
      return { value: url, indexValue: url };
    }
    case 'address': {
      const address = {
        street: input.value.street.trim().slice(0, 160),
        postalCode: input.value.postalCode.trim().slice(0, 16),
        city: input.value.city.trim().slice(0, 80),
        country: input.value.country,
      };
      if (!address.street || !address.postalCode || !address.city) throw new AccountError('invalid-address');
      return { value: address, indexValue: addressKey(address) };
    }
    case 'advertisingId': {
      const id = normalizeAdvertisingId(input.value.id);
      if (!id || !['ios', 'android'].includes(input.value.platform)) throw new AccountError('invalid-advertising-id');
      return { value: { id, platform: input.value.platform }, indexValue: id };
    }
  }
}

/** Blind index of an identifier value; the inbound service uses the e-mail index to recognise forwarded mail. */
export function identifierIndex(vault: Vault, kind: IdentifierKind, normalizedValue: string): Buffer {
  return vault.index(`identifier:${kind}`, normalizedValue);
}

/** Adds an identifier. E-mail addresses start unverified unless `verified` is set (the login address). */
export async function addIdentifier(
  db: Db,
  vault: Vault,
  userId: string,
  country: Country,
  input: IdentifierInput,
  verified = false,
): Promise<{ id: string; created: boolean }> {
  const { value, indexValue } = normalizeIdentifier(input, country);
  const valueIndex = identifierIndex(vault, input.kind, indexValue);
  const [existing] = await db
    .select({ id: identifiers.id })
    .from(identifiers)
    .where(
      and(eq(identifiers.userId, userId), eq(identifiers.kind, input.kind), eq(identifiers.valueIndex, valueIndex)),
    );
  if (existing) return { id: existing.id, created: false };
  const count = await db.select({ id: identifiers.id }).from(identifiers).where(eq(identifiers.userId, userId));
  if (count.length >= 50) throw new AccountError('too-many-identifiers');
  const id = uuidv7();
  const key = await vault.get(userId);
  const needsVerification = input.kind === 'email' || input.kind === 'workEmail';
  await db.insert(identifiers).values({
    id,
    userId,
    kind: input.kind,
    valueEnc: encryptJson(key, `identifiers.value:${id}`, value),
    valueIndex,
    verifiedAt: !needsVerification || verified ? new Date() : null,
  });
  return { id, created: true };
}

export async function markIdentifierVerified(db: Db, userId: string, identifierId: string): Promise<void> {
  await db
    .update(identifiers)
    .set({ verifiedAt: new Date() })
    .where(and(eq(identifiers.id, identifierId), eq(identifiers.userId, userId)));
}

/**
 * Accounts that entered a detail, found through its keyed index without decrypting anything. For abuse reports from
 * the person a detail belongs to: the operator learns which accounts hold it, not what else they hold.
 */
export async function findIdentifierHolders(
  db: Db,
  vault: Vault,
  country: Country,
  input: IdentifierInput,
): Promise<Array<{ identifierId: string; userId: string; verified: boolean }>> {
  const { indexValue } = normalizeIdentifier(input, country);
  const rows = await db
    .select({ id: identifiers.id, userId: identifiers.userId, verifiedAt: identifiers.verifiedAt })
    .from(identifiers)
    .where(
      and(eq(identifiers.kind, input.kind), eq(identifiers.valueIndex, identifierIndex(vault, input.kind, indexValue))),
    );
  return rows.map((row) => ({ identifierId: row.id, userId: row.userId, verified: row.verifiedAt !== null }));
}

export async function removeIdentifier(db: Db, userId: string, identifierId: string): Promise<boolean> {
  const removed = await db
    .delete(identifiers)
    .where(and(eq(identifiers.id, identifierId), eq(identifiers.userId, userId)))
    .returning({ id: identifiers.id });
  return removed.length > 0;
}

export async function listIdentifiers(db: Db, vault: Vault, userId: string): Promise<StoredIdentifier[]> {
  const rows = await db.select().from(identifiers).where(eq(identifiers.userId, userId)).orderBy(identifiers.createdAt);
  if (!rows.length) return [];
  const key = await vault.get(userId);
  return rows.map(
    (row) =>
      ({
        id: row.id,
        kind: row.kind,
        value: decryptJson(key, `identifiers.value:${row.id}`, row.valueEnc),
        verified: row.verifiedAt !== null,
        createdAt: row.createdAt,
      }) as StoredIdentifier,
  );
}

/** The decrypted subject used for planning and letters. */
export async function loadSubject(db: Db, vault: Vault, userId: string): Promise<Subject | null> {
  const profile = await loadProfile(db, vault, userId);
  if (!profile) return null;
  const list = await listIdentifiers(db, vault, userId);
  return {
    name: profile.name,
    birthDate: profile.birthDate,
    country: profile.country as Country,
    california: profile.california,
    identifiers: list.map(({ createdAt: _createdAt, ...identifier }) => identifier as SubjectIdentifier),
    optionalKinds: profile.optionalKinds as DetailKind[],
  };
}

export function fullName(subject: Pick<Subject, 'name'>): string {
  return `${subject.name.given} ${subject.name.family}`;
}
