export const invitationPattern = /^[A-Za-z0-9_-]{43}$/;
const invitationStorageKey = 'vergissmich-family-invitation';
const invitationStorageDuration = 30 * 60 * 1000;

export function familyInvitationFromFragment(hash: unknown): string | null {
  if (typeof hash !== 'string' || !hash.startsWith('#profile?')) return null;
  const token = new URLSearchParams(hash.slice('#profile?'.length)).get('einladung');
  return token && invitationPattern.test(token) ? token : null;
}

export function rememberFamilyInvitation(hash: unknown, storage: Pick<Storage, 'setItem'> | null, at = Date.now()): boolean {
  const token = familyInvitationFromFragment(hash);
  if (!token || !storage) return false;
  try {
    storage.setItem(invitationStorageKey, JSON.stringify({ token, expiresAt: at + invitationStorageDuration }));
    return true;
  } catch {
    return false;
  }
}

export function takeFamilyInvitation(hash: unknown, storage: Pick<Storage, 'getItem' | 'removeItem'> | null, at = Date.now()): string | null {
  const fragmentToken = familyInvitationFromFragment(hash);
  if (!storage) return fragmentToken;
  try {
    const stored = storage.getItem(invitationStorageKey);
    storage.removeItem(invitationStorageKey);
    if (fragmentToken || !stored) return fragmentToken;
    const { token, expiresAt } = JSON.parse(stored) as { token?: unknown; expiresAt?: unknown };
    return typeof token === 'string' && invitationPattern.test(token) && typeof expiresAt === 'number' &&
      Number.isFinite(expiresAt) && expiresAt > at && expiresAt <= at + invitationStorageDuration
      ? token : null;
  } catch {
    return fragmentToken;
  }
}
