import { timingSafeEqual } from 'node:crypto';
import { activeWorkspaceAccount, type ActiveAccount } from '../accounts.ts';
import { own, snapshot } from '../flow.ts';
import { brokers, db, digest, privateIndex, readTransaction, seal, unseal } from '../store.ts';
import { problem } from '../validation.ts';
import { eventSyncVersion, type EventSync } from '../../src/shared/event-sync.ts';

const cursorPurpose = 'dashboard-event-sync-v' + eventSyncVersion;
const cursorPrefix = eventSyncVersion + '.';
const maxCursorLength = 512;
const revisionBytes = 16;
const initialRevision = '0'.repeat(revisionBytes * 2);
const initialAnchor = '0'.repeat(64);
const digestFormat = /^[a-f0-9]{64}$/;
const catalogRevision = digest(JSON.stringify(brokers));
const readPosition = db.prepare(`
  SELECT
    COALESCE((SELECT id FROM events WHERE space=@space ORDER BY id DESC LIMIT 1),0) AS position,
    (SELECT revision FROM event_history_revisions WHERE space=@space) AS revision
`);
const readAnchor = db.prepare('SELECT case_id,kind,at,detail FROM events WHERE space=? AND id=?');

type CursorPayload = {
  purpose: typeof cursorPurpose;
  binding: string;
  revision: string;
  catalog: string;
  position: number;
  anchor: string;
};

function cursorContext(account: ActiveAccount) {
  return privateIndex(cursorPurpose + ' binding', JSON.stringify([account.space, account.sessionHash]));
}

function anchorFor(space: string, position: number) {
  if (!position) return initialAnchor;
  const row = readAnchor.get(space, position);
  if (!row) return null;
  // The sealed value has a per-event nonce. A restored branch may reuse the ID, but not the same anchor.
  return privateIndex(cursorPurpose + ' event', JSON.stringify([row.case_id, row.kind, row.at, row.detail]));
}

function openCursor(token: string, context: string, revision: string) {
  if (token.length > maxCursorLength || !token.startsWith(cursorPrefix)) return null;
  const encoded = token.slice(cursorPrefix.length);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const body = unseal<Partial<CursorPayload> | null>(encoded);
    if (body?.purpose !== cursorPurpose || body.revision !== revision || body.catalog !== catalogRevision ||
      typeof body.binding !== 'string' || !digestFormat.test(body.binding) ||
      typeof body.anchor !== 'string' || !digestFormat.test(body.anchor) ||
      typeof body.position !== 'number' || !Number.isSafeInteger(body.position) || body.position < 0 ||
      !timingSafeEqual(Buffer.from(body.binding, 'hex'), Buffer.from(context, 'hex'))) return null;
    return { position: body.position, anchor: body.anchor };
  } catch {
    return null;
  }
}

function makeCursor(position: number, revision: string, binding: string, anchor: string) {
  const body: CursorPayload = { purpose: cursorPurpose, position, revision, catalog: catalogRevision, binding, anchor };
  return cursorPrefix + Buffer.from(seal(body), 'base64').toString('base64url');
}

export function snapshotWithEventSync(space: string, account: ActiveAccount | null, cursor?: string): {
  current: ReturnType<typeof snapshot>;
  eventSync?: EventSync;
} {
  if (cursor === undefined || !account?.emailVerified || account.space !== space) return { current: snapshot(space) };

  // Read the watermark, revision and rows together. A deferred WAL read never reserves the write lock.
  return readTransaction(() => {
    if (!activeWorkspaceAccount(account, space)) problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    const workspace = own(space);
    if (!workspace || workspace.demo) return { current: snapshot(space) };
    const { position, revision } = readPosition.get({ space }) ?? {};
    if (typeof position !== 'number' || !Number.isSafeInteger(position) || position < 0 ||
      (revision !== null && !(revision instanceof Uint8Array && revision.byteLength === revisionBytes)))
      return { current: snapshot(space) };

    const historyRevision = revision ? Buffer.from(revision).toString('hex') : initialRevision;
    const context = cursorContext(account);
    const after = openCursor(cursor, context, historyRevision);
    const window = after && after.position <= position && after.anchor === anchorFor(space, after.position)
      ? { after: after.position, through: position } : undefined;
    const unchanged = window?.after === position;
    const nextAnchor = unchanged ? after?.anchor : anchorFor(space, position);
    if (!nextAnchor) return { current: snapshot(space) };
    return {
      current: snapshot(space, window),
      eventSync: {
        version: eventSyncVersion,
        kind: window ? 'delta' : 'full',
        cursor: unchanged ? cursor : makeCursor(position, historyRevision, context, nextAnchor),
      },
    };
  });
}
