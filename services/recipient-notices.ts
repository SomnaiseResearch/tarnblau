import { isRecord } from './validation.ts';
import type { CaseRecord, MailDraft, Profile } from './engine-types.ts';
import { randomUUID } from 'node:crypto';
import { authorizationAttachment, storedAuthorization } from './authorization.ts';
import { threadingHeaders } from './broker-mail-evidence.ts';
import { identifierKeys, identifiersForBroker } from './identifiers.ts';
import { brokerRequestProfile } from './pilot.ts';
import { brokerById, db, eu, log, nextMonth, now, privateIndex, seal, transaction, unseal } from './store.ts';

type Recipient = { name: string; status: 'named' | 'notified' };
type RecipientReport = { kind: 'none' } | { kind: 'exception'; reason: string } |
  { kind: 'recipients'; recipients: Recipient[] };
type RecipientCursor = { erased_at: string; initial: string };
type FollowupCase = RecipientCursor & { id: string; broker: string; space: string; profile: string; payload: string };

export const recipientNoticeRequest =
  'If you erase the data under Article 17(1) GDPR, please take the steps required under Article 19 GDPR. Please identify the recipients to whom these data were disclosed and tell us which of them you notified of the erasure. If notification was impossible or would involve disproportionate effort, please let us know.';

const pendingReplyToRecipientRound = `EXISTS (
  SELECT 1 FROM jobs original JOIN jobs message ON message.case_id=original.case_id
  JOIN broker_replies r ON r.job=message.id
  WHERE original.id=q.initial_job AND r.stage<>'closed' AND (
    message.id=q.followup_job OR (message.kind<>'recipient-followup' AND message.rowid>=original.rowid
      AND NOT EXISTS (SELECT 1 FROM jobs next WHERE next.case_id=original.case_id AND next.kind='initial'
        AND next.rowid>original.rowid AND next.rowid<=message.rowid))
  )
)`;

export const openRecipientFollowup = `EXISTS (
  SELECT 1 FROM recipient_requests q
  JOIN recipient_tracking consent ON consent.space=c.space AND consent.enabled=1
  WHERE q.followup_job=j.id AND q.erased_at IS NOT NULL
  AND NOT ${pendingReplyToRecipientRound}
  AND NOT EXISTS (SELECT 1 FROM case_recipient_reports r WHERE r.job=q.initial_job)
)`;

export function trackRecipientRequest(job: string) {
  db.prepare('INSERT INTO recipient_requests(initial_job) VALUES(?)').run(job);
}

export function recordRecipientErasure(c: Pick<CaseRecord, 'id' | 'status'>, status: string, input: { erasureConfirmed?: unknown }, at = now()) {
  if (status !== 'confirmed' && !(status === 'suppressed' &&
    (c.status === 'confirmed' || input.erasureConfirmed === true))) return;
  db.prepare(`
    UPDATE recipient_requests SET erased_at=COALESCE(erased_at,?) WHERE initial_job=(
      SELECT j.id FROM jobs j JOIN provider_receipts p ON p.job=j.id
      WHERE j.case_id=? AND j.kind='initial' AND j.stage='done'
        AND j.rowid=(SELECT MAX(n.rowid) FROM jobs n WHERE n.case_id=? AND n.kind='initial'))
  `).run(at, c.id, c.id);
}

export function recipientFollowupOpen(job: string) {
  return !!db.prepare(`
    SELECT 1 FROM jobs j JOIN cases c ON c.id=j.case_id
    WHERE j.id=? AND ${openRecipientFollowup}
  `).get(job);
}

let lastScannedRecipientRequest: RecipientCursor | undefined;

export function scheduleRecipientFollowups(at = now()) {
  const earliest = new Date(Date.parse(at) - 28 * 86400000).toISOString();
  lastScannedRecipientRequest = transaction(() => {
    const cases = db.prepare(`
      SELECT c.id,c.broker,c.space,s.profile,origin.id AS initial,origin.payload,q.erased_at
      FROM recipient_requests q JOIN jobs origin ON origin.id=q.initial_job
      JOIN cases c ON c.id=origin.case_id JOIN spaces s ON s.id=c.space
      JOIN recipient_tracking consent ON consent.space=c.space AND consent.enabled=1
      JOIN broker_mail_evidence e ON e.job=origin.id
      WHERE q.followup_job IS NULL AND origin.stage='done'
        AND e.delivered_at IS NOT NULL AND e.failed_at IS NULL AND e.message_id IS NOT NULL
        AND s.mode='live' AND s.mandate IS NOT NULL AND s.paused=0
        AND NOT ${pendingReplyToRecipientRound}
        AND NOT EXISTS (SELECT 1 FROM case_recipient_reports r WHERE r.job=origin.id)
        AND q.erased_at<=? AND (q.erased_at,q.initial_job)>(?,?)
      ORDER BY q.erased_at,q.initial_job LIMIT 40
    `).all(earliest, lastScannedRecipientRequest?.erased_at ?? '', lastScannedRecipientRequest?.initial ?? '') as FollowupCase[];
    for (const c of cases) {
      if (nextMonth(c.erased_at) > at) continue;
      const broker = brokerById.get(c.broker);
      const base = unseal<Profile>(c.profile);
      const { country } = base;
      const original = unseal<MailDraft>(c.payload);
      const headers = threadingHeaders(c.initial);
      if (!broker || broker.email !== original.to || !headers ||
        !mayRequestRecipientNotice(c.space, country, c.broker)) continue;
      const scope = brokerRequestProfile(c.space, broker.id, base);
      const fields = scope.primaryOnly ? identifiersForBroker(broker, scope.profile) : null;
      if (fields?.missing.length) continue;
      const id = randomUUID();
      db.prepare("INSERT INTO jobs(id,case_id,mode,payload,kind) VALUES(?,?,'live',?,'recipient-followup')")
        .run(id, c.id, seal({
          to: original.to,
          subject: /^re: /i.test(original.subject) ? original.subject : 'Re: ' + original.subject,
          text: [
            'Dear Privacy Team,', '',
            'Thank you for confirming the erasure. We are following up on the outstanding recipient information in the original request under Article 19 GDPR.',
            'Please tell us which recipients you notified, or let us know if there were no recipients or an exception applies.',
            '', 'Case reference: ' + c.id, 'Original transmission: ' + c.initial,
          ].join('\n'),
          headers,
          identifierKeys: fields ? identifierKeys(fields.values) : original.identifierKeys,
          recipientNoticeRequested: true,
        }));
      db.prepare('UPDATE recipient_requests SET followup_job=? WHERE initial_job=?').run(id, c.initial);
      log(c.space, c.id, 'recipient-followup-planned', 'Der Dienst hat eine Nachfrage zur ausstehenden Empfängerauskunft eingeplant.', at);
    }
    if (cases.length === 40) {
      const { erased_at, initial } = cases[cases.length - 1];
      return { erased_at, initial };
    }
    return undefined;
  });
  return !!lastScannedRecipientRequest;
}

export function mayRequestRecipientNotice(space: string, country: string, brokerId: string) {
  if (!eu.includes(country)) return false;
  const preference = db.prepare('SELECT authorization_id FROM recipient_tracking WHERE space=? AND enabled=1').get(space);
  if (!preference) return false;
  const record = storedAuthorization(space);
  return record?.id === preference.authorization_id && record.recipientTrackingCountry === country &&
    !!authorizationAttachment(space, brokerId);
}

function problem(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}

function normalizeText(text: unknown, limit: number) {
  return typeof text === 'string' && !/[\x00-\x1f\x7f]/.test(text) && text.length <= limit
    ? text.trim().normalize('NFC')
    : '';
}

export function normalizedRecipientReport(input: unknown): RecipientReport {
  if (!isRecord(input)) problem('Gib eine Empfängermeldung an.');
  if (input.kind !== 'recipients' && input.recipients !== undefined)
    problem('Gib die Empfängerliste als eigene Meldung an.');
  if (input.kind === 'none') return { kind: 'none' };
  if (input.kind === 'exception') {
    const reason = normalizeText(input.reason, 280);
    if (!reason) problem('Für die gemeldete Ausnahme ist eine kurze Begründung nötig.');
    return { kind: 'exception', reason };
  }
  if (input.kind !== 'recipients' || !Array.isArray(input.recipients) ||
      input.recipients.length === 0 || input.recipients.length > 40)
    problem('Gib die benannten Empfänger und ihren Meldestand an.');
  const recipients = new Map<string, Recipient>();
  for (const entry of input.recipients as unknown[]) {
    if (!isRecord(entry)) problem('Gib den Namen des Empfängers und seinen Meldestand an.');
    const name = normalizeText(entry.name, 160);
    if (!name || name.includes('@') || (entry.status !== 'named' && entry.status !== 'notified'))
      problem('Gib den Namen des Empfängers und an, ob er laut Anbieter benachrichtigt wurde.');
    const key = name.toLowerCase();
    if (recipients.get(key)?.status === 'notified') continue;
    recipients.set(key, { name, status: entry.status });
  }
  return { kind: 'recipients', recipients: [...recipients.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([, item]) => item) };
}

// Keep reports attached to the original request, including reports returned in reply to a follow-up.
export function recordRecipientReport(c: Pick<CaseRecord, 'id' | 'space'>, deliveryId: unknown, input: unknown, at = now()) {
  if (typeof deliveryId !== 'string' || !/^[a-f0-9-]{36}$/.test(deliveryId))
    problem('Die Versandreferenz der Empfängermeldung fehlt.');
  const profile = db.prepare("SELECT profile FROM spaces WHERE id=? AND mode='live'").get(c.space)?.profile;
  if (typeof profile !== 'string' || !eu.includes(unseal<Profile>(profile).country))
    problem('Empfängermeldungen nach Artikel 19 werden hier nur für EU-Anfragen erfasst.', 409);
  const original = db.prepare(`
    SELECT initial.id FROM jobs incoming
    JOIN provider_receipts delivery ON delivery.job=incoming.id
    LEFT JOIN recipient_requests followup ON followup.followup_job=incoming.id
    JOIN jobs initial ON initial.id=COALESCE(followup.initial_job,(
      SELECT j.id FROM jobs j WHERE j.case_id=incoming.case_id AND j.kind='initial'
      AND j.rowid<=incoming.rowid ORDER BY j.rowid DESC LIMIT 1))
    JOIN provider_receipts i ON i.job=initial.id
    WHERE incoming.id=? AND incoming.case_id=? AND incoming.mode='live' AND incoming.stage='done'
    AND initial.stage='done' AND initial.mode='live'
  `).get(deliveryId, c.id);
  if (!original) problem('Die Empfängermeldung gehört zu keinem belegten Versand dieses Falls.', 409);
  const report = normalizedRecipientReport(input);
  const signature = privateIndex('recipient notice ' + original.id, JSON.stringify(report));
  const added = db.prepare(`
    INSERT INTO case_recipient_reports(job,fingerprint,report,recorded_at) VALUES(?,?,?,?)
    ON CONFLICT(job,fingerprint) DO NOTHING
  `).run(original.id, signature, seal(report), at);
  if (added.changes) log(c.space, c.id, 'recipient-report', 'Der Anbieter hat Angaben zu Empfängern der Daten gemeldet.', at);
  return { accepted: true, duplicate: !added.changes };
}

export function recipientHistory(caseId: string) {
  const rows = db.prepare(`
    SELECT j.id,j.stage,j.payload,p.job AS accepted,e.delivered_at,f.stage AS followup_stage,
      (s.mandate IS NOT NULL AND s.paused=0 AND COALESCE(t.enabled,0)=1) AS active
    FROM jobs j JOIN cases c ON c.id=j.case_id JOIN spaces s ON s.id=c.space
    LEFT JOIN recipient_tracking t ON t.space=s.id
    LEFT JOIN provider_receipts p ON p.job=j.id LEFT JOIN broker_mail_evidence e ON e.job=j.id
    LEFT JOIN recipient_requests q ON q.initial_job=j.id LEFT JOIN jobs f ON f.id=q.followup_job
    WHERE j.case_id=? AND j.mode='live' AND j.kind='initial' ORDER BY j.rowid DESC
  `).all(caseId) as { id: string; stage: string; payload: string; accepted: string | null;
    delivered_at: string | null; active: number; followup_stage: string | null }[];
  const reports = db.prepare(`
    SELECT r.job,r.report,r.recorded_at FROM case_recipient_reports r JOIN jobs j ON j.id=r.job
    WHERE j.case_id=? ORDER BY r.id DESC
  `).all(caseId) as { job: string; report: string; recorded_at: string }[];
  return rows.flatMap((row, index) => {
    const items = reports.filter(({ job }) => job === row.id)
      .map(({ report, recorded_at }) => ({ ...unseal<RecipientReport>(report), recordedAt: recorded_at }));
    const requested = unseal<MailDraft>(row.payload).recipientNoticeRequested === true;
    if (!requested && !items.length) return [];
    return [{
      current: index === 0,
      requestStatus: !requested ? 'voluntary' : row.accepted ? 'sent'
        : ['waiting', 'leased'].includes(row.stage) ? 'prepared' : 'held',
      deliveredAt: row.delivered_at,
      followupStatus: row.followup_stage === 'done' ? 'sent'
        : !items.length && row.active && (row.followup_stage === 'waiting' || row.followup_stage === 'leased') ? 'prepared' : null,
      reports: items,
    }];
  });
}
