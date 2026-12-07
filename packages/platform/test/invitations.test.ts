import { invitations } from '@tarnblau/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanupExpired,
  consumeInvitation,
  createInvitation,
  createUser,
  hasOpenInvitations,
  INVITATION_DAYS,
  isInvited,
  listInvitations,
  revokeInvitation,
} from '../src/index.ts';
import { createTestPlatform } from '../src/testing.ts';

let t: Awaited<ReturnType<typeof createTestPlatform>>;
let admin: string;
beforeAll(async () => {
  t = await createTestPlatform();
  admin = (await createUser(t.db, t.vault, { email: 'admin@example.org', password: 'x'.repeat(16), locale: 'de' })).id;
});
afterAll(async () => {
  await t.close();
});

const now = new Date('2026-12-07T12:00:00Z');
const later = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe('invitations', () => {
  it('stores the address encrypted, finds it by its blind index and lists it for the admin', async () => {
    const invitation = await createInvitation(t.db, t.vault, {
      email: ' Erika@Example.org ',
      locale: 'de',
      invitedBy: admin,
      now,
    });
    expect(invitation.email).toBe('erika@example.org');
    expect(invitation.expiresAt).toEqual(later(INVITATION_DAYS));
    const [row] = await t.db.select().from(invitations);
    expect(row!.emailEnc.toString('utf8')).not.toContain('erika');
    expect(await isInvited(t.db, t.vault, 'ERIKA@example.org', now)).toBe(true);
    expect(await isInvited(t.db, t.vault, 'someone@example.org', now)).toBe(false);
    expect(await hasOpenInvitations(t.db, now)).toBe(true);
    expect((await listInvitations(t.db, t.vault, now)).map((item) => item.email)).toEqual(['erika@example.org']);
  });

  it('renews an invitation instead of keeping two', async () => {
    await createInvitation(t.db, t.vault, {
      email: 'erika@example.org',
      locale: 'en',
      invitedBy: admin,
      now: later(5),
    });
    const list = await listInvitations(t.db, t.vault, later(5));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ locale: 'en', expiresAt: later(5 + INVITATION_DAYS) });
  });

  it('refuses addresses that have an account and addresses that are not addresses', async () => {
    await expect(
      createInvitation(t.db, t.vault, { email: 'admin@example.org', locale: 'de', invitedBy: admin, now }),
    ).rejects.toThrow('email-taken');
    await expect(
      createInvitation(t.db, t.vault, { email: 'not an address', locale: 'de', invitedBy: admin, now }),
    ).rejects.toThrow('invalid-email');
  });

  it('ends with the verified account, by revoking, or by expiry', async () => {
    await consumeInvitation(t.db, t.vault, 'Erika@example.org');
    expect(await isInvited(t.db, t.vault, 'erika@example.org', now)).toBe(false);

    const revoked = await createInvitation(t.db, t.vault, {
      email: 'mika@example.org',
      locale: 'de',
      invitedBy: admin,
      now,
    });
    expect(await revokeInvitation(t.db, revoked.id)).toBe(true);
    expect(await revokeInvitation(t.db, revoked.id)).toBe(false);

    await createInvitation(t.db, t.vault, { email: 'jona@example.org', locale: 'de', invitedBy: admin, now });
    const after = later(INVITATION_DAYS + 1);
    expect(await isInvited(t.db, t.vault, 'jona@example.org', after)).toBe(false);
    expect(await listInvitations(t.db, t.vault, after)).toEqual([]);
    expect(await hasOpenInvitations(t.db, after)).toBe(false);
    await cleanupExpired(t.db, after);
    expect(await t.db.select().from(invitations)).toEqual([]);
  });
});
