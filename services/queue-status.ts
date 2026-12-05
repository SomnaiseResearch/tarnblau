import { lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const queueSql = `
WITH lanes(queue, state, deadline) AS (
  SELECT j.mode, CASE
    WHEN j.stage='waiting' AND (s.paused<>0 OR s.mandate IS NULL
      OR (j.mode='live' AND NOT EXISTS (SELECT 1 FROM authorizations a WHERE a.space=s.id))
      OR (j.mode='gmail' AND NOT EXISTS (
        SELECT 1 FROM gmail_connections g WHERE g.space=s.id AND g.grant_data IS NOT NULL)))
      THEN 'held'
    WHEN j.stage='waiting' THEN CASE WHEN j.next_at<=@at THEN 'due' ELSE 'later' END
    WHEN j.stage='leased' THEN CASE WHEN j.next_at<=@at THEN 'expiredLeases' ELSE 'activeLeases' END
    WHEN j.stage='done' THEN 'accepted'
    WHEN j.stage='scope_blocked' THEN 'scopeBlocked'
    WHEN j.stage='data_changed' THEN 'dataChanged'
    WHEN j.stage='failed' THEN 'failed'
  END, j.next_at
  FROM jobs j LEFT JOIN cases c ON j.stage='waiting' AND c.id=j.case_id
  LEFT JOIN spaces s ON s.id=c.space
  WHERE j.mode IN ('test','gmail','live')

  UNION ALL
  SELECT 'brokerReplies', CASE
    WHEN r.stage='ready' AND s.mandate IS NULL THEN 'held'
    WHEN r.stage='ready' THEN CASE WHEN r.next_at<=@at THEN 'due' ELSE 'later' END
    WHEN r.stage='leased' THEN CASE WHEN r.next_at<=@at THEN 'expiredLeases' ELSE 'activeLeases' END
    WHEN r.stage IN ('manual','closed') THEN r.stage
  END, COALESCE(NULLIF(r.next_at,0), unixepoch(r.received_at,'subsec')*1000)
  FROM broker_replies r JOIN jobs j ON j.id=r.job
  JOIN cases c ON c.id=j.case_id JOIN spaces s ON s.id=c.space

  UNION ALL
  SELECT 'drp', CASE
    WHEN d.stage IN ('ready','sending','open') AND d.lease_until>@at THEN 'activeLeases'
    WHEN d.stage IN ('ready','sending','open') AND d.lease IS NOT NULL THEN 'expiredLeases'
    WHEN d.stage='ready' AND (s.mandate IS NULL OR s.paused<>0 OR c.status<>'queued'
      OR NOT EXISTS (SELECT 1 FROM authorizations a WHERE a.space=s.id)) THEN 'held'
    WHEN d.stage IN ('ready','sending','open') THEN CASE WHEN d.next_at<=@at THEN 'due' ELSE 'later' END
    WHEN d.stage IN ('review','terminal') THEN d.stage
  END, CASE WHEN d.lease IS NOT NULL THEN d.lease_until ELSE d.next_at END
  FROM drp_requests d JOIN cases c ON c.id=d.case_id JOIN spaces s ON s.id=c.space

  UNION ALL
  SELECT 'accountMail', CASE
    WHEN expires<=@at THEN 'expired'
    WHEN stage='sending' AND lease_until>@at THEN 'activeLeases'
    WHEN stage='sending' THEN 'expiredLeases'
    WHEN stage='queued' THEN CASE WHEN next_at<=@at THEN 'due' ELSE 'later' END
    WHEN stage IN ('accepted','failed') THEN stage
  END, CASE WHEN stage='sending' THEN lease_until ELSE next_at END
  FROM account_verification_intents

  UNION ALL
  SELECT 'protectionCycles', 'due', unixepoch(s.next_run,'subsec')*1000
  FROM spaces s
  WHERE s.demo=0 AND s.paused=0 AND s.mandate IS NOT NULL AND s.next_run<=@atIso
  AND (s.mode<>'live' OR EXISTS (SELECT 1 FROM authorizations a WHERE a.space=s.id))
  AND (s.mode<>'gmail' OR EXISTS (
    SELECT 1 FROM gmail_connections g WHERE g.space=s.id AND g.grant_data IS NOT NULL))

  UNION ALL
  SELECT 'profileRetries', 'due', q.next_at FROM profile_retry q JOIN spaces s ON s.id=q.space
  WHERE q.next_at<=@at AND s.mode='live' AND s.mandate IS NOT NULL AND s.paused=0

  UNION ALL
  SELECT 'reviewDeadlines', 'due', unixepoch(c.due,'subsec')*1000
  FROM cases c JOIN spaces s ON s.id=c.space
  WHERE s.demo=0 AND s.paused=0 AND s.mandate IS NOT NULL
    AND c.due<=@atIso AND c.status IN ('delivered','received','action')
    AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.case_id=c.id AND e.kind='deadline' AND e.at>=c.due
    )
)
SELECT queue, state, COUNT(*) AS count, MIN(deadline) FILTER (WHERE deadline>0) AS oldest,
  COUNT(*) FILTER (WHERE deadline IS NULL OR deadline<=0) AS undated
FROM lanes WHERE state IS NOT NULL GROUP BY queue,state
`;

const ledger = ['held', 'accepted', 'failed', 'scopeBlocked', 'dataChanged'];

function regularFile(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error('Ungeeignete SQLite-Datei.');
  return info;
}

function databaseOrigin(runtime: string, snapshot = false) {
  const path = join(runtime, 'workspace.sqlite');
  if (!regularFile(path)?.size) throw new Error('Datenbank fehlt.');
  const wal = regularFile(path + '-wal');
  const sharedMemory = regularFile(path + '-shm');
  const journal = regularFile(path + '-journal');
  if (snapshot ? wal || sharedMemory || journal : !wal || !sharedMemory || journal) {
    throw new Error('SQLite-Nebendateien passen nicht zur Abfrage.');
  }
  const uri = pathToFileURL(path);
  uri.searchParams.set('mode', 'ro');
  if (snapshot) uri.searchParams.set('immutable', '1');
  return uri.href;
}

function readStatus(runtime: string, snapshot = false) {
  const db = new DatabaseSync(databaseOrigin(runtime, snapshot), { readOnly: true });
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; BEGIN');
    const at = Date.now();
    const sampledAt = new Date(at).toISOString();
    const groups = db.prepare(queueSql).all({ at, atIso: sampledAt }) as {
      queue: string; state: string; count: number; undated: number; oldest: number | null;
    }[];
    const rows = new Map(groups.map(row => [row.queue + '/' + row.state, row]));
    const evidence = db.prepare(`
      SELECT COUNT(*) FILTER (WHERE delivered_at IS NOT NULL AND failed_at IS NULL) AS delivered,
        COUNT(*) FILTER (WHERE failed_at IS NOT NULL) AS failed
      FROM broker_mail_evidence
    `).get();
    const cooldownTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='broker_send_cooldown'").get();
    const throttledUntil = cooldownTable && db.prepare('SELECT retry_at FROM broker_send_cooldown WHERE retry_at>?').get(at);
    db.exec('COMMIT');

    function age(queue: string, state: string) {
      const { count = 0, undated = 0, oldest = null } = rows.get(queue + '/' + state) ?? {};
      return {
        count,
        oldestKnownDelaySeconds: oldest === null ? null : Math.max(0, Math.floor((at - oldest) / 1000)),
        undated,
      };
    }

    function queueStatus(name: string, states: string[]) {
      return {
        due: age(name, 'due'),
        later: rows.get(name + '/later')?.count ?? 0,
        activeLeases: rows.get(name + '/activeLeases')?.count ?? 0,
        expiredLeases: age(name, 'expiredLeases'),
        ...Object.fromEntries(states.map((state) => [state, rows.get(name + '/' + state)?.count ?? 0])),
      };
    }

    return {
      sampledAt,
      dispatch: Object.fromEntries(['live', 'gmail', 'test'].map((mode) => [mode, queueStatus(mode, ledger)])),
      brokerDeliveryEvidence: evidence,
      brokerDeliveryPausedUntil: typeof throttledUntil?.retry_at === 'number' ? new Date(throttledUntil.retry_at).toISOString() : null,
      brokerReplies: queueStatus('brokerReplies', ['held', 'manual', 'closed']),
      drp: queueStatus('drp', ['held', 'review', 'terminal']),
      accountMail: queueStatus('accountMail', ['expired', 'accepted', 'failed']),
      scheduler: {
        protectionCycles: age('protectionCycles', 'due'),
        profileRetries: age('profileRetries', 'due'),
        reviewDeadlines: age('reviewDeadlines', 'due'),
      },
    };
  } finally {
    db.close();
  }
}

function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: { help: { type: 'boolean' }, snapshot: { type: 'boolean' } },
    }));
  } catch {
    console.error('Aufruf ungültig. Verwende --help.');
    return 2;
  }
  if (values.help) {
    console.log('Aufruf: node services/queue-status.ts [--snapshot]\nLiest den Status aus PRIVACY_DATA. --snapshot liest eine unveränderte Kopie ohne SQLite-Nebendateien.');
    return 0;
  }
  const runtime = resolve(process.env.PRIVACY_DATA || fileURLToPath(new URL('../.runtime', import.meta.url)));
  try {
    console.log(JSON.stringify(readStatus(runtime, values.snapshot), null, 2));
    return 0;
  } catch {
    console.error(values.snapshot
      ? 'Status nicht verfügbar. Verwende eine vollständige, unveränderte Datenbankkopie ohne SQLite-Nebendateien.'
      : 'Status nicht verfügbar. Die laufende Datenbank braucht vorhandene WAL- und SHM-Dateien.');
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main();
