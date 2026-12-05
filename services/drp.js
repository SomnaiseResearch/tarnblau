import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { authorizationAttachment } from './authorization.js';
import { db, brokerById, log, nextMonth, now, seal, setStatus, transaction, unseal } from './store.js';
import { automaticScopeRoute } from './pilot.js';
import { applySuppressionOutcome } from './case-outcomes.js';
import {
  drpTarget,
  pollRemote,
  registerPair,
  revokeRemote,
  startRemote,
  readRemoteStatus,
} from './drp-wire.js';

export function approvedDrpConfiguration(space, broker, profile, at = Date.now()) {
  const entry = db.prepare('SELECT scope,valid_until FROM effective_pilot_scopes WHERE space=?').get(space);
  if (!entry || entry.valid_until <= at) return null;
  const scope = unseal(entry.scope);
  if (scope.automatic && !automaticScopeRoute(scope, broker, at, space)) return null;
  if (scope.name !== profile.name || scope.email !== profile.email || scope.country !== profile.country)
    return null;
  const route = scope.routes.find((r) => r.id === broker.id && r.channel === 'drp');
  return route?.fingerprint ?? null;
}

export function queueDrp(c, configuration, at = Date.now()) {
  const added = db
    .prepare(
      "INSERT OR IGNORE INTO drp_requests(id,case_id,configuration,stage,next_at) VALUES(?,?,?,'ready',?)",
    )
    .run(randomUUID(), c.id, configuration, at);
  if (added.changes) log(c.space, c.id, 'drp', 'Partneranfrage zur Übermittlung eingeplant.');
  return added.changes === 1;
}

function reserve(at) {
  return transaction(() => {
    const row = db
      .prepare(
        `SELECT d.*,c.space,c.broker,c.status AS case_status,s.profile,s.paused,s.mandate
      FROM drp_requests d JOIN cases c ON c.id=d.case_id JOIN spaces s ON s.id=c.space
      WHERE d.lease_until<=? AND (
        (d.stage='ready' AND d.next_at<=? AND s.mandate IS NOT NULL AND s.paused=0 AND c.status='queued'
          AND EXISTS (SELECT 1 FROM authorizations a WHERE a.space=s.id)) OR
        (d.stage IN ('sending','open') AND d.next_at<=?))
      ORDER BY d.next_at LIMIT 1`,
      )
      .get(at, at, at);
    if (!row) return null;
    const lease = randomUUID();
    db.prepare('UPDATE drp_requests SET lease=?,lease_until=? WHERE id=?').run(lease, at + 60000, row.id);
    return { ...row, lease };
  });
}
async function credential(target, at) {
  const pairing = target.pairing;
  const owner = randomUUID();
  const claim = transaction(() => {
    const row = db.prepare('SELECT credential FROM drp_tokens WHERE configuration=?').get(pairing);
    if (row) return row;
    const lease = db
      .prepare(
        `INSERT INTO drp_pair_leases VALUES(?,?,?)
        ON CONFLICT(configuration) DO UPDATE SET owner=excluded.owner,expires=excluded.expires
        WHERE drp_pair_leases.expires<=?`,
      )
      .run(pairing, owner, at + 30000, at);
    return lease.changes ? { owner } : null;
  });
  if (!claim || claim.credential) return claim?.credential ?? null;
  const release = db.prepare('DELETE FROM drp_pair_leases WHERE configuration=? AND owner=?');
  try {
    const token = seal(await registerPair(target));
    return transaction(() => {
      if (!release.run(pairing, owner).changes) return null;
      db.prepare('INSERT INTO drp_tokens VALUES(?,?)').run(pairing, token);
      return token;
    });
  } catch (error) {
    release.run(pairing, owner);
    throw error;
  }
}

function caseFor(row) {
  return { id: row.case_id, space: row.space };
}

function review(row, detail, at) {
  transaction(() => {
    const changed = db
      .prepare(
        "UPDATE drp_requests SET stage='review',lease=NULL,lease_until=0,verification=NULL WHERE id=? AND lease=?",
      )
      .run(row.id, row.lease);
    if (changed.changes) setStatus(caseFor(row), 'review', detail, new Date(at).toISOString());
  });
}

function terminalStatus(outcome) {
  return (
    ['fulfilled', 'revoked', 'expired'].includes(outcome.status) ||
    (outcome.status === 'denied' && outcome.reason !== 'too_many_requests')
  );
}

function updateStatus(row, outcome, at) {
  transaction(() => {
    const s = db.prepare('SELECT mandate FROM spaces WHERE id=?').get(row.space);
    if (!s) return;
    const terminal = terminalStatus(outcome);
    const verifying = outcome.status === 'in_progress' && outcome.reason === 'need_user_verification';
    const currentStatus = {
      open: 'sent',
      in_progress: verifying ? 'review' : 'received',
      fulfilled: 'confirmed',
      revoked: 'remote_revoked',
      expired: 'review',
      denied:
        outcome.reason === 'no_match'
          ? 'no_match'
          : outcome.reason === 'too_many_requests'
            ? 'review'
            : 'declined',
    }[outcome.status];
    const pendingCancel = !s.mandate && !terminal;
    const eventCode = outcome.status + ':' + (outcome.reason ?? '');
    const updated = db
      .prepare(
        `UPDATE drp_requests SET stage=?,remote_id=?,verification=NULL,next_at=?,lease=NULL,
      lease_until=0,failures=0,last_status=? WHERE id=? AND lease=?`,
      )
      .run(
        terminal ? 'terminal' : 'open',
        outcome.id,
        pendingCancel ? at : at + (verifying ? 15 : 180) * 60000,
        eventCode,
        row.id,
        row.lease,
      );
    if (!updated.changes) return;
    if (pendingCancel) return;
    const c = caseFor(row);
    if (db.prepare('SELECT status FROM cases WHERE id=?').get(c.id)?.status === 'suppressed') {
      if (currentStatus === 'confirmed')
        applySuppressionOutcome(
          { ...c, status: 'suppressed' },
          'confirmed',
          {},
          'Der Partner meldet den Löschantrag als erfüllt.',
          new Date(at).toISOString(),
        );
      return;
    }
    if (row.last_status !== eventCode)
      setStatus(
        c,
        currentStatus,
        {
          sent: 'Der Partnerdienst hat den Löschantrag entgegengenommen.',
          received: 'Der Partner hat den Eingang beim Verantwortlichen bestätigt.',
          confirmed: 'Der Partner meldet den Löschantrag als erfüllt.',
          remote_revoked: 'Der Partner hat die Rücknahme des Löschantrags bestätigt.',
          review: verifying
            ? 'Der Partner stellt besondere Anforderungen an die Identitätsprüfung. Der Dienst klärt den Vertretungsweg.'
            : 'Der Partnerstatus benötigt eine Prüfung.',
          no_match: 'Der Partner meldet, dass sich kein passender Datensatz zuordnen lässt.',
          declined: 'Der Partner hat den Löschantrag abgelehnt.',
        }[currentStatus],
        new Date(at).toISOString(),
      );
    if (terminal) db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(c.id);
    else if (Number.isFinite(outcome.expected))
      db.prepare('UPDATE cases SET due=? WHERE id=?').run(new Date(outcome.expected).toISOString(), c.id);
    else if (Number.isFinite(outcome.received))
      db.prepare('UPDATE cases SET due=COALESCE(due,?) WHERE id=?').run(nextMonth(outcome.received), c.id);
  });
}

function defer(row, at) {
  const failures = row.failures + 1;
  if (failures >= 6) {
    review(row, 'Der Status der Partneranfrage ist ungeklärt. Der Dienst übernimmt die Prüfung.', at);
    return;
  }
  const delay = Math.min(6 * 3600000, 60000 * 2 ** row.failures);
  db.prepare(
    'UPDATE drp_requests SET lease=NULL,lease_until=0,failures=?,next_at=? WHERE id=? AND lease=?',
  ).run(failures, at + delay, row.id, row.lease);
}

export async function processDrp(at = Date.now()) {
  const row = reserve(at);
  if (!row) return false;
  let submitting = false,
    target,
    encodedToken;
  try {
    if (row.stage === 'sending') {
      review(
        row,
        'Die Einreichung beim Partner ist ungeklärt. Der Dienst prüft den Vorgang vor einer erneuten Anfrage.',
        at,
      );
      return true;
    }
    const profile = unseal(row.profile),
      broker = brokerById.get(row.broker);
    target = drpTarget(broker, profile.country);
    if (!target || target.fingerprint !== row.configuration) {
      review(row, 'Der vereinbarte Partnerzugang hat sich geändert. Der Dienst prüft den Vorgang.', at);
      return true;
    }
    encodedToken = await credential(target, at);
    if (!encodedToken) {
      db.prepare('UPDATE drp_requests SET lease=NULL,lease_until=0,next_at=? WHERE id=? AND lease=?').run(
        at + 3000,
        row.id,
        row.lease,
      );
      return true;
    }
    const token = unseal(encodedToken);
    let response;
    const current = db.prepare('SELECT mandate,paused FROM spaces WHERE id=?').get(row.space);
    if (!current) return true;
    if (row.stage === 'ready') {
      const changed = transaction(() => {
        const state = db.prepare('SELECT mandate,paused FROM spaces WHERE id=?').get(row.space);
        const permitted =
          state?.mandate &&
          !state.paused &&
          authorizationAttachment(row.space, row.broker) &&
          approvedDrpConfiguration(row.space, broker, profile, Math.max(at, Date.now())) ===
            target.fingerprint;
        if (!permitted) {
          db.prepare(
            'UPDATE drp_requests SET stage=?,lease=NULL,lease_until=0,next_at=? WHERE id=? AND lease=?',
          ).run(state?.mandate && state.paused ? 'ready' : 'terminal', at + 60000, row.id, row.lease);
          if (state?.mandate && !state.paused)
            setStatus(
              caseFor(row),
              'review',
              'Die Freigabe zur Partneranfrage ist abgelaufen oder hat sich geändert.',
            );
          return false;
        }
        return (
          db.prepare("UPDATE drp_requests SET stage='sending' WHERE id=? AND lease=?").run(row.id, row.lease)
            .changes === 1
        );
      });
      if (!changed) return true;
      submitting = true;
      response = await startRemote(target, token, row.id, profile);
    } else if (current.mandate) {
      response = await pollRemote(target, token, row.remote_id);
    } else {
      try {
        response = await revokeRemote(target, token, row.remote_id);
      } catch (error) {
        if (error.status === 401) throw error;
        // A lost cancellation response can leave the remote request already closed.
        response = await pollRemote(target, token, row.remote_id);
      }
    }
    const result = readRemoteStatus(response, row.id, target, row.remote_id, Math.max(at, Date.now()));
    if (row.stage === 'open' && !current.mandate && !terminalStatus(result))
      throw new Error('Der Partner hat die Rücknahme noch nicht bestätigt.');
    if (result.status === 'open' && row.last_status?.startsWith('in_progress:'))
      throw new Error('Der Partner meldet einen älteren Status.');
    updateStatus(row, result, at);
  } catch (error) {
    if (error.status === 401 && encodedToken)
      db.prepare('DELETE FROM drp_tokens WHERE configuration=? AND credential=?').run(
        target.pairing,
        encodedToken,
      );
    if (submitting)
      review(
        row,
        'Die Annahme der Partneranfrage ist ungeklärt. Der Dienst sendet vor der Prüfung keine zweite Anfrage.',
        at,
      );
    else defer(row, at);
  }
  return true;
}

export function requestDrpCancellation(space) {
  db.prepare(
    `UPDATE drp_requests SET stage='open',verification=NULL,next_at=0,failures=0
    WHERE (stage='open' OR (stage='review' AND remote_id IS NOT NULL))
    AND case_id IN (SELECT id FROM cases WHERE space=?)`,
  ).run(space);
  db.prepare(
    `UPDATE drp_requests SET stage='terminal',verification=NULL WHERE stage='ready'
    AND case_id IN (SELECT id FROM cases WHERE space=?)`,
  ).run(space);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Partnerdienst bereit.');
  for (;;) {
    await processDrp();
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
