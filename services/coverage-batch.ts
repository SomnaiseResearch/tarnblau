import { db } from './store.ts';

// Separate index ranges let an idle scheduler skip accounts already checked for this policy.
// The outer transaction also covers case creation, so a failed batch can be picked up again.
const markChecked = db.prepare(`
  UPDATE automatic_coverage SET checked_policy=$revision WHERE space IN (
    SELECT space FROM automatic_coverage WHERE enabled=1 AND checked_policy IS NULL
    UNION ALL SELECT space FROM automatic_coverage WHERE enabled=1 AND checked_policy < $revision
    UNION ALL SELECT space FROM automatic_coverage WHERE enabled=1 AND checked_policy > $revision
    LIMIT $limit
  ) RETURNING space
`);
const activeProfile = db.prepare(`
  SELECT s.id,s.profile,p.scope FROM spaces s JOIN pilot_scopes p ON p.space=s.id
  WHERE s.id=? AND s.mandate IS NOT NULL AND s.paused=0 AND s.mode='live'
`);

export function nextCoverageBatch(revision: string) {
  const limit = 20;
  const checked = markChecked.all({ revision, limit });
  const profiles: { id: string; profile: string; scope: string }[] = [];
  for (const { space } of checked) {
    const row = activeProfile.get(space);
    if (row && typeof row.id === 'string' && typeof row.profile === 'string' && typeof row.scope === 'string')
      profiles.push({ id: row.id, profile: row.profile, scope: row.scope });
  }
  return { profiles, more: checked.length === limit };
}
