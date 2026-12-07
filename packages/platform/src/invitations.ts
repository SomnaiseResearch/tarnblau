import { normalizeEmail, uuidv7 } from '@tarnblau/core';
import { type Db, invitations } from '@tarnblau/db';
import { decryptField, encryptField } from '@tarnblau/security';
import { desc, eq, gt } from 'drizzle-orm';
import { AccountError, findUserByEmail } from './accounts.ts';
import { SYSTEM_SUBJECT, type Vault } from './vault.ts';

/** Blind-index label of invited addresses; separate from the users' index, so the two tables cannot be joined. */
const INVITATION_INDEX = 'invitation-email';
/** How long an invitation stays open. The privacy notice names this period. */
export const INVITATION_DAYS = 30;

export interface Invitation {
  id: string;
  email: string;
  locale: 'de' | 'en';
  createdAt: Date;
  expiresAt: Date;
}

function indexOf(vault: Pick<Vault, 'index'>, email: string): Buffer | null {
  const normalized = normalizeEmail(email);
  return normalized ? vault.index(INVITATION_INDEX, normalized) : null;
}

/**
 * Invites an address, or renews the invitation of an address invited before. An address that already has an
 * account is refused; an admin may see that, nobody else is told.
 */
export async function createInvitation(
  db: Db,
  vault: Vault,
  input: { email: string; locale: string; invitedBy: string; now: Date },
): Promise<Invitation> {
  const email = normalizeEmail(input.email);
  if (!email) throw new AccountError('invalid-email');
  const emailIndex = vault.index(INVITATION_INDEX, email);
  if (await findUserByEmail(db, vault, email)) throw new AccountError('email-taken');
  const id = uuidv7();
  const locale = input.locale === 'de' ? 'de' : 'en';
  const expiresAt = new Date(input.now.getTime() + INVITATION_DAYS * 86_400_000);
  const key = await vault.ensure(SYSTEM_SUBJECT);
  await db.transaction(async (tx) => {
    await tx.delete(invitations).where(eq(invitations.emailIndex, emailIndex));
    await tx.insert(invitations).values({
      id,
      emailIndex,
      emailEnc: encryptField(key, `invitations.email:${id}`, email),
      locale,
      invitedBy: input.invitedBy,
      createdAt: input.now,
      expiresAt,
    });
  });
  return { id, email, locale, createdAt: input.now, expiresAt };
}

/** The open invitations, newest first, with their addresses for the admin. */
export async function listInvitations(db: Db, vault: Vault, now: Date): Promise<Invitation[]> {
  const rows = await db
    .select()
    .from(invitations)
    .where(gt(invitations.expiresAt, now))
    .orderBy(desc(invitations.createdAt));
  if (!rows.length) return [];
  const key = await vault.get(SYSTEM_SUBJECT);
  return rows.map((row) => ({
    id: row.id,
    email: decryptField(key, `invitations.email:${row.id}`, row.emailEnc),
    locale: row.locale === 'de' ? 'de' : 'en',
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  }));
}

export async function revokeInvitation(db: Db, id: string): Promise<boolean> {
  const removed = await db.delete(invitations).where(eq(invitations.id, id)).returning({ id: invitations.id });
  return removed.length > 0;
}

/** Whether the address has an open invitation. */
export async function isInvited(db: Db, vault: Pick<Vault, 'index'>, email: string, now: Date): Promise<boolean> {
  const emailIndex = indexOf(vault, email);
  if (!emailIndex) return false;
  const [row] = await db
    .select({ expiresAt: invitations.expiresAt })
    .from(invitations)
    .where(eq(invitations.emailIndex, emailIndex));
  return !!row && row.expiresAt > now;
}

/** Whether any invitation is open, so sign-up through an invitation link is possible at all. */
export async function hasOpenInvitations(db: Db, now: Date): Promise<boolean> {
  const [row] = await db
    .select({ id: invitations.id })
    .from(invitations)
    .where(gt(invitations.expiresAt, now))
    .limit(1);
  return !!row;
}

/** Removes the invitation of an address once its account is verified; nothing is kept. */
export async function consumeInvitation(db: Db, vault: Pick<Vault, 'index'>, email: string): Promise<void> {
  const emailIndex = indexOf(vault, email);
  if (emailIndex) await db.delete(invitations).where(eq(invitations.emailIndex, emailIndex));
}
