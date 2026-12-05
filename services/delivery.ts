import { randomUUID } from 'node:crypto';
import { directoryPhoneRoute, privateEmailRoute } from './office-mail-policy.ts';
import { approvedOfficeEmail, recordOfficeEmail } from './office.ts';
import { brokerRequestProfile, pilotAllows, pilotExpiry } from './pilot.ts';
import { brokerSender } from './dispatch-config.ts';
import { brokerDeliveryTag, isReceiptId } from './resend-delivery.ts';
import { authorizationAttachment } from './authorization.ts';
import { advanceAfterFollowup, awaitingReply, awaitingReplySql } from './followup-clock.ts';
import { terminalOutcomes } from './case-outcomes.ts';
import { pendingMailReply } from './broker-reply-queue.ts';
import { identifierKeys, identifiersForBroker, withinIdentifierScope } from './identifiers.ts';
import { mayRequestRecipientNotice, openRecipientFollowup, recipientFollowupOpen } from './recipient-notices.ts';
import { brokerById, db, log, seal, setStatus, unseal } from './store.ts';
import type { BrokerEnvelope, DeliveryFailure, DeliveryJob, DeliveryMode, DeliveryPermit, MailDraft, Profile } from './engine-types.ts';

const claimCandidates = (modeCondition: string) => `FROM jobs j JOIN cases c ON c.id=j.case_id
  JOIN spaces s ON s.id=c.space WHERE j.stage IN ('waiting','leased') AND j.next_at<=@at
  AND ${modeCondition} AND s.paused=0 AND s.mandate IS NOT NULL
  AND (j.mode<>'live' OR NOT EXISTS (SELECT 1 FROM broker_send_cooldown WHERE retry_at>@at))
  AND (j.mode<>'live' OR EXISTS (SELECT 1 FROM authorizations a WHERE a.space=s.id))
  AND (j.mode<>'gmail' OR EXISTS (SELECT 1 FROM gmail_connections g WHERE g.space=c.space AND g.grant_data IS NOT NULL))
  AND ((j.kind='initial' AND c.status='queued') OR
    (j.kind='followup' AND c.status IN ${awaitingReplySql} AND (c.due IS NULL OR c.due<=@due)
      AND NOT ${pendingMailReply}) OR
    (j.kind='recipient-followup' AND ${openRecipientFollowup}))`;
const claimSql = (modeCondition: string) => `SELECT j.*,c.space,c.broker,c.status ${claimCandidates(modeCondition)}
  ORDER BY j.next_at,j.rowid LIMIT 1`;
const singleModeClaim = db.prepare(claimSql('j.mode=@first'));
const mixedModeClaim = db.prepare(claimSql('j.mode IN (@first,@second,@third)'));
const dueLiveClaim = db.prepare(`SELECT 1 ${claimCandidates("j.mode='live'")} LIMIT 1`);

export function hasDueLiveDelivery(at = Date.now()) {
  return !!dueLiveClaim.get({ at, due: new Date(at).toISOString() });
}

// Reserve under the same write lock that verifies the job and its scope.
export function reserveDelivery(modes: readonly DeliveryMode[], at = Date.now()) {
  const [first, second = first, third = second] = modes;
  const due = new Date(at).toISOString();
  const row = modes.length === 1
    ? singleModeClaim.get({ at, first, due })
    : mixedModeClaim.get({ at, first, second, third, due });
  if (!row) return null;
  const job = row as unknown as DeliveryJob;
  const lease = randomUUID();
  const leaseUntil = at + 60000;
  db.prepare(
    "UPDATE jobs SET stage='leased',lease=?,next_at=?,tries=tries+1,first_attempt=COALESCE(first_attempt,?) WHERE id=?",
  ).run(lease, leaseUntil, at, job.id);
  return { ...job, lease, leaseUntil };
}
export function leasedDelivery(id: string, lease: string) {
  return db
    .prepare(
      "SELECT j.*,c.space,c.broker,c.status FROM jobs j JOIN cases c ON c.id=j.case_id WHERE j.id=? AND j.lease=? AND j.stage='leased'",
    )
    .get(id, lease) as unknown as (DeliveryJob & { lease: string }) | undefined;
}

export function brokerCooldownUntil(at = Date.now()) {
  const row = db.prepare('SELECT retry_at FROM broker_send_cooldown WHERE retry_at>?').get(at) as
    { retry_at: number } | undefined;
  return row?.retry_at ?? 0;
}

function revisableInitialDraft(job: DeliveryJob, remote: boolean) {
  if (job.kind !== 'initial' || job.tries !== 0) return false;
  const { frozen, accepted, tracked, released } = db.prepare(`
    SELECT EXISTS(SELECT 1 FROM broker_delivery_envelopes WHERE job=?) AS frozen,
      EXISTS(SELECT 1 FROM provider_receipts WHERE job=?) AS accepted,
      EXISTS(SELECT 1 FROM broker_delivery_leases WHERE job=?) AS tracked,
      EXISTS(SELECT 1 FROM broker_delivery_leases WHERE job=? AND released_at IS NOT NULL) AS released
  `).get(job.id, job.id, job.id, job.id) as { frozen: number; accepted: number; tracked: number; released: number };
  return !accepted && !released && (!frozen || (remote && tracked));
}

function canHoldUnsentDelivery(job: DeliveryJob) {
  return job.tries === 0 && !db.prepare(`
    SELECT 1 FROM broker_delivery_leases WHERE job=? AND released_at IS NOT NULL LIMIT 1
  `).get(job.id);
}

export function authorizeBrokerEnvelope(
  job: DeliveryJob & { leaseUntil: number },
  providerKey: string | null,
  at = Date.now(),
  remote = false,
): DeliveryPermit | null {
  if (brokerCooldownUntil(at)) return null;
  const space = db
    .prepare(
      `
    SELECT s.profile,s.mandate,s.paused,c.status,c.due,${pendingMailReply} AS replyPending FROM spaces s
    JOIN cases c ON c.space=s.id WHERE s.id=? AND c.id=?
  `,
    )
    .get(job.space, job.case_id) as {
      profile: string; mandate: number | null; paused: number; status: string; due: string | null; replyPending: number;
    } | undefined;
  if (!space?.mandate || space.paused) return null;
  if (job.kind === 'recipient-followup' && !recipientFollowupOpen(job.id)) return null;
  if (job.kind === 'initial' && space.status !== 'queued') return null;
  if (job.kind === 'followup' &&
    (space.replyPending || !awaitingReply.includes(space.status) || (space.due && Date.parse(space.due) > at)))
    return null;
  const broker = brokerById.get(job.broker);
  const directory = !!broker && directoryPhoneRoute(broker);
  const privateEmail = !!broker && privateEmailRoute(broker);
  const sender = brokerSender();
  const { identifierKeys: previous, targetedIdentifierKeys, recipientNoticeRequested, ...body } = unseal<MailDraft>(job.payload);
  if (typeof body.text !== 'string')
    throw Object.assign(new Error('Für diesen Versandauftrag ist kein Nachrichtentext verfügbar.'), { permanent: true });
  const { profile, primaryOnly } = brokerRequestProfile(job.space, job.broker, unseal<Profile>(space.profile));
  const signed = authorizationAttachment(job.space, job.broker);
  if (recipientNoticeRequested && !mayRequestRecipientNotice(job.space, profile.country, job.broker))
    throw Object.assign(new Error('Die Empfängerauskunft ist ausgeschaltet.'), {
      permanent: true, dataChanged: revisableInitialDraft(job, remote),
    });
  if (broker && (previous || primaryOnly)) {
    const { values, missing } = identifiersForBroker(broker, profile);
    const current = new Set(identifierKeys(values));
    const exact = job.kind === 'initial' && (primaryOnly || (!targetedIdentifierKeys && job.tries === 0));
    if (!withinIdentifierScope(previous, current, exact) || (primaryOnly && (
      missing.length || !current.size || (targetedIdentifierKeys && !withinIdentifierScope(targetedIdentifierKeys, current))
    )))
      throw Object.assign(new Error('Profilangaben haben sich vor dem Versand geändert.'), {
        permanent: true, dataChanged: revisableInitialDraft(job, remote),
      });
  }
  if (
    !broker ||
    !sender ||
    !providerKey ||
    !signed ||
    body.to !== broker.email ||
    !(
      (!directory && !privateEmail && pilotAllows(job.space, profile, broker, body.attachments?.[0]?.content ?? signed?.content, at)) ||
      approvedOfficeEmail(job, profile, broker, { identifierKeys: previous, targetedIdentifierKeys }, at)
    )
  )
    throw Object.assign(new Error('Versandfreigabe prüfen.'), {
      permanent: true,
      scopeBlocked: canHoldUnsentDelivery(job),
    });
  if (job.first_attempt && at - job.first_attempt > 23 * 3600000)
    throw Object.assign(new Error('Wiederholungsfenster prüfen.'), { permanent: true });
  const sendBefore = Math.min(at + 12000, pilotExpiry(job.space, true) ?? 0, job.leaseUntil - 20000);
  if (sendBefore <= at)
    throw Object.assign(new Error('Versandfreigabe abgelaufen.'), {
      permanent: true,
      scopeBlocked: canHoldUnsentDelivery(job),
    });
  const replyTo = sender.inboundDomain ? job.id + '@' + sender.inboundDomain : sender.replyTo;
  const stored = db
    .prepare('SELECT payload,provider_key FROM broker_delivery_envelopes WHERE job=?')
    .get(job.id) as { payload: string; provider_key: string } | undefined;
  const referenceOnly = job.kind === 'recipient-followup' || (job.kind === 'followup' && (directory || privateEmail));
  const attachments = referenceOnly ? [] : directory || privateEmail ? [signed] : body.attachments ?? [signed];
  if (stored) {
    const payload = unseal<BrokerEnvelope>(stored.payload);
    if (
      stored.provider_key !== providerKey ||
      payload.from !== sender.from ||
      payload.reply_to !== replyTo ||
      JSON.stringify(payload.attachments) !== JSON.stringify(attachments)
    )
      throw Object.assign(new Error('Versandkonfiguration hat sich geändert.'), { permanent: true });
    return { payload, sendBefore };
  }
  if (remote && job.tries > 0)
    throw Object.assign(new Error('Früherer Versandversuch vor der Trennung der Dienste.'), {
      permanent: true,
    });
  const payload: BrokerEnvelope = {
    ...body, attachments, from: sender.from, reply_to: replyTo,
    tags: [{ name: brokerDeliveryTag, value: job.id }],
  };
  db.prepare('INSERT INTO broker_delivery_envelopes VALUES(?,?,?)').run(job.id, seal(payload), providerKey);
  return { payload, sendBefore };
}

// Called inside the same transaction that records the outcome of an attempt.
export function acceptDelivery(
  job: Pick<DeliveryJob, 'id' | 'case_id' | 'space' | 'mode' | 'kind' | 'lease'>,
  receiptId: unknown,
  stage = 'leased',
) {
  const c = { id: job.case_id, space: job.space };
  const external = job.mode !== 'test';
  if (!isReceiptId(receiptId)) throw new Error('Zustellbeleg fehlt.');
  if (job.mode === 'live') {
    const prior = db.prepare('SELECT job FROM provider_receipts WHERE receipt=?').get(receiptId);
    if (prior && prior.job !== job.id)
      throw Object.assign(new Error('Versandbeleg passt nicht zum Auftrag.'), { permanent: true });
  }
  const change = db
    .prepare("UPDATE jobs SET stage='done',lease=NULL WHERE id=? AND stage=? AND lease IS ?")
    .run(job.id, stage, job.lease);
  if (!change.changes) return false;
  if (job.mode === 'live') {
    recordOfficeEmail(job.id, 'submitted');
    const acceptedAt = Date.now();
    db.prepare('INSERT OR IGNORE INTO provider_receipts(receipt,job,accepted_at) VALUES(?,?,?)')
      .run(receiptId, job.id, acceptedAt);
    db.prepare('DELETE FROM broker_send_cooldown WHERE retry_at<=?').run(acceptedAt);
  }
  const { current_round: currentRound } = db.prepare(`
    SELECT j.rowid>=COALESCE((SELECT MAX(x.rowid) FROM jobs x WHERE x.case_id=j.case_id AND x.kind='initial'),0)
      AS current_round FROM jobs j WHERE j.id=?
  `).get(job.id) as { current_round: number };
  if (job.kind === 'recipient-followup') {
    log(c.space, c.id, 'recipient-followup', 'Der Versanddienst hat die Nachfrage zur Empfängerauskunft angenommen.');
  } else if (job.kind === 'followup') {
    if (currentRound) advanceAfterFollowup(c.id);
    log(
      c.space,
      c.id,
      'followup',
      external
        ? 'Versanddienst hat die Nachfrage angenommen.'
        : 'Nachfrage im lokalen Testpostfach angenommen.',
    );
  } else {
    const note = external
      ? 'Versanddienst hat die Nachricht angenommen. Beleg ' + receiptId
      : 'Im lokalen Testpostfach angenommen. Es wurde keine externe E-Mail verschickt.';
    if (currentRound && db.prepare('SELECT status FROM cases WHERE id=?').get(c.id)?.status === 'queued')
      setStatus(c, external ? 'sent' : 'testing', note);
    else log(c.space, c.id, 'dispatch_accepted', note);
  }
  return true;
}

function deferThrottledBrokerMail(job: DeliveryJob, retryAfterMs: number, at: number) {
  const previous = db.prepare('SELECT retry_at,level FROM broker_send_cooldown').get() as
    { retry_at: number; level: number } | undefined;
  // Responses from requests already in flight share the current cooldown level.
  const level = previous && previous.retry_at > at ? previous.level : Math.min(8, (previous?.level ?? -1) + 1);
  const retryAt = Math.max(previous?.retry_at ?? 0, at + Math.max(retryAfterMs, 1000 * 2 ** level));
  const deferred = db.prepare(`
    UPDATE jobs SET stage='waiting',lease=NULL,next_at=?,tries=MAX(0,tries-1) WHERE id=? AND lease=?
  `).run(retryAt, job.id, job.lease);
  if (!deferred.changes) return;
  db.prepare(`
    INSERT INTO broker_send_cooldown(id,retry_at,level) VALUES(1,?,?)
    ON CONFLICT(id) DO UPDATE SET retry_at=excluded.retry_at,level=excluded.level
  `).run(retryAt, level);
}

export function deliveryFailure(error: unknown): DeliveryFailure {
  if (error === null || typeof error !== 'object') return {};
  return {
    permanent: 'permanent' in error && error.permanent === true,
    dataChanged: 'dataChanged' in error && error.dataChanged === true,
    scopeBlocked: 'scopeBlocked' in error && error.scopeBlocked === true,
    waitForConnection: 'waitForConnection' in error && error.waitForConnection === true,
    retryAfterMs: 'retryAfterMs' in error && typeof error.retryAfterMs === 'number' ? error.retryAfterMs : undefined,
  };
}

export function rejectDelivery(job: DeliveryJob, error: DeliveryFailure, at = Date.now()) {
  if (job.mode === 'live' && error.retryAfterMs !== undefined && Number.isSafeInteger(error.retryAfterMs) && error.retryAfterMs > 0) {
    deferThrottledBrokerMail(job, error.retryAfterMs, at);
    return;
  }
  if (error.waitForConnection) {
    const retryAt = job.mode === 'live' ? Math.max(at + 5000, brokerCooldownUntil(at)) : at + 5000;
    db.prepare(
      `UPDATE jobs SET stage='waiting',lease=NULL,next_at=?,tries=MAX(0,tries-1),
        first_attempt=CASE WHEN tries<=1 AND NOT EXISTS (
          SELECT 1 FROM broker_delivery_leases l WHERE l.job=jobs.id AND l.released_at IS NOT NULL
        ) THEN NULL ELSE first_attempt END WHERE id=? AND lease=?`,
    ).run(retryAt, job.id, job.lease);
    return;
  }
  const done = error.permanent || job.tries >= 4;
  const change = db
    .prepare('UPDATE jobs SET stage=?,lease=NULL,next_at=? WHERE id=? AND lease=?')
    .run(
      error.dataChanged ? 'data_changed' : error.scopeBlocked ? 'scope_blocked' : done ? 'failed' : 'waiting',
      at + Math.min(600000, 1500 * 2 ** job.tries),
      job.id,
      job.lease,
    );
  if (!change.changes || !done) return;
  if (job.kind === 'recipient-followup') {
    log(job.space, job.case_id, 'recipient-followup-review', 'Die Zustellung der Nachfrage zur Empfängerauskunft ist ungeklärt.');
    return;
  }
  if (job.mode === 'live') recordOfficeEmail(job.id, 'unclear');
  const status = db.prepare('SELECT status FROM cases WHERE id=?').get(job.case_id)?.status;
  if (typeof status === 'string' && terminalOutcomes.includes(status))
    return;
  setStatus(
    { id: job.case_id, space: job.space },
    'review',
    error.dataChanged
      ? 'Die Anfrage wird mit den aktualisierten Angaben neu vorbereitet.'
      : error.scopeBlocked
      ? 'Freigabe vor Versand prüfen. Diese Nachricht wurde noch nicht zugestellt.'
      : 'Zustellung ungeklärt. Versandbeleg und Konfiguration prüfen.',
  );
}
