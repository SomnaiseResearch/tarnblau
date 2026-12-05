import type { CaseRecord } from '../engine-types.ts';
import type { BrokerReplyInput, ReplySource, SpaceRow } from '../flow-types.ts';
import { brokerById, db, log, now, setStatus, transaction } from '../store.ts';
import { clean, problem } from '../validation.ts';
import { applySuppressionOutcome, permitsNewOutcome, supportsOutcome, terminalOutcomes } from '../case-outcomes.ts';
import { finishOfficeTarget, officeReplyNeedsReference, stopOfficeCycle } from '../office-targets.ts';
import { finishIdentifierRound, recordIdentifierOutcome } from '../identifier-rounds.ts';
import { currentDirectorySubmission, matchesCurrentDelivery } from '../broker-reply-queue.ts';
import { initialReviewDeadline } from '../followup-clock.ts';
import { recordRecipientErasure, recordRecipientReport } from '../recipient-notices.ts';

const replySource = (s: Pick<SpaceRow, 'mode'>, source: ReplySource) =>
  s.mode === 'test'
    ? 'Testantwort · '
    : s.mode === 'gmail' && source === 'dashboard'
      ? 'Von dir erfasste Brokerantwort · '
      : 'Geprüfte Brokerantwort · ';
export function recordReply(space: string, id: unknown, input: BrokerReplyInput, source: ReplySource) {
  transaction(() => recordReplyInTransaction(space, id, input, source));
}

export function recordReplyInTransaction(
  space: string,
  id: unknown,
  input: BrokerReplyInput,
  source: ReplySource,
  receivedAt = now(),
) {
  const allowed = ['received', 'action', ...terminalOutcomes, 'extended', 'recipients'];
  const status = clean(input.status, 24),
    note = clean(input.note, 400);
  if (!allowed.includes(status) || (status !== 'recipients' && !note)) problem('Status und Nachweis werden benötigt.');
  if (typeof id !== 'string') problem('Vorgang nicht gefunden.', 404);
  const c = db.prepare('SELECT * FROM cases WHERE space=? AND id=?').get(space, id) as CaseRecord | undefined;
  if (!c) problem('Vorgang nicht gefunden.', 404);
  const s = db.prepare('SELECT mode,demo FROM spaces WHERE id=?').get(space) as
    Pick<SpaceRow, 'mode' | 'demo'> | undefined;
  if (!s || s.demo || (s.mode === 'live' && !['operator', 'partner', 'verified_mail'].includes(source)))
    problem('Für diesen Vorgang ist nur eine belegte Betreiberprüfung möglich.', 403);
  if (!supportsOutcome(brokerById.get(c.broker), status)) problem('Dieser Anbieter bearbeitet keine Verzeichniseinträge.');
  const manual = s.mode === 'live' && c.broker === 'dastelefonbuch' ? currentDirectorySubmission(c.id) : null;
  if (s.mode === 'live' && status !== 'recipients' && input.deliveryId === undefined &&
      (manual || status === 'unlisted' || officeReplyNeedsReference(id)))
    problem('Für diese einzelne Anfrage wird die Versandreferenz benötigt.', 409);
  if (s.mode === 'live' && status !== 'recipients' && input.deliveryId !== undefined &&
      !(manual ? source === 'operator' && input.deliveryId === manual.id : matchesCurrentDelivery(id, input.deliveryId)))
    problem('Beleg passt nicht zum aktuellen Versand.', 409);
  if (input.recipientReport !== undefined || status === 'recipients') {
    if (s.mode !== 'live' || !['operator', 'verified_mail'].includes(source))
      problem('Empfängerangaben werden aus belegten Broker-Antworten übernommen.', 403);
    const initial = db.prepare(
      "SELECT id FROM jobs WHERE case_id=? AND kind='initial' ORDER BY rowid DESC LIMIT 1",
    );
    const ref = input.deliveryId ?? (initial.get(id) as { id: string } | undefined)?.id;
    recordRecipientReport(c, ref, input.recipientReport);
    if (status === 'recipients') return;
  }
  if (!permitsNewOutcome(c.status, status) || c.status === 'queued')
    problem('Zu diesem Status kann keine Antwort erfasst werden.', 409);
  if (status === 'extended') {
    const date = clean(input.dueDate, 10);
    const due = new Date(date + 'T12:00:00Z');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(due.getTime()) ||
      due.toISOString().slice(0, 10) !== date ||
      due.getTime() <= Date.now()
    )
      problem('Gib den künftigen, vom Broker gemeldeten Termin an.');
    db.prepare('UPDATE cases SET due=?,status=?,updated=? WHERE id=?').run(
      due.toISOString(),
      'received',
      now(),
      id,
    );
    log(space, id, 'extended', replySource(s, source) + date + ' · ' + note);
    return;
  }
  const detail = replySource(s, source) + note;
  const at = now();
  const events = applySuppressionOutcome(c, status, input, detail, at) ??
    [setStatus(c, status === 'action' && s.mode === 'live' ? 'review' : status, detail, at)];
  if (status === 'received' && !c.due)
    db.prepare('UPDATE cases SET due=? WHERE id=?').run(initialReviewDeadline(c.space, receivedAt), id);
  if (terminalOutcomes.includes(status)) {
    finishCaseReply(c, status, input, at, events);
    if (source === 'operator')
      db.prepare(
        "UPDATE drp_requests SET stage='terminal',verification=NULL WHERE case_id=? AND stage='review'",
      ).run(id);
  }
}

export function finishCaseReply(c: CaseRecord, status: string, input: { erasureConfirmed?: unknown }, at: string, events: readonly number[]) {
  recordIdentifierOutcome(c, status, true, events);
  if (status === 'declined') stopOfficeCycle(c.id);
  else finishOfficeTarget(c.id);
  recordRecipientErasure(c, status, input, at);
  finishIdentifierRound(c.id);
  db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(c.id);
  db.prepare(
    "UPDATE office_tasks SET stage='closed' WHERE case_id=? AND stage IN ('ready','waiting_person')",
  ).run(c.id);
}
