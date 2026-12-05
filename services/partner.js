// Optional adapter for a contracted receiver sending authenticated, structured case outcomes.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, now, nextMonth, setStatus, transaction } from './store.js';
import { problem } from './flow.js';
import { applySuppressionOutcome, permitsNewOutcome, terminalOutcomes } from './case-outcomes.js';
import { finishIdentifierRound, recordIdentifierOutcome } from './identifier-rounds.js';
import { recordRecipientErasure, recordRecipientReport } from './recipient-notices.js';
const outcomes = new Set(['received', 'action', 'recipients', ...terminalOutcomes]);
export function acceptPartner(broker, raw, timestamp, signature, keys) {
  const secret = keys[broker],
    ms = Number(timestamp) * 1000;
  if (
    typeof secret !== 'string' ||
    Buffer.byteLength(secret) < 32 ||
    !Number.isSafeInteger(ms) ||
    Math.abs(Date.now() - ms) > 300000 ||
    !/^[0-9a-f]{64}$/.test(signature || '')
  )
    problem('Unbekannte oder veraltete Bestätigung.', 403);
  const mac = createHmac('sha256', secret)
    .update(timestamp + '.' + raw)
    .digest();
  if (!timingSafeEqual(mac, Buffer.from(signature, 'hex')))
    problem('Bestätigung konnte nicht authentifiziert werden.', 403);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    problem('Ungültiger Beleg.');
  }
  if (
    !body ||
    typeof body.eventId !== 'string' ||
    typeof body.caseId !== 'string' ||
    typeof body.deliveryId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,120}$/.test(body.eventId) ||
    !outcomes.has(body.status) ||
    (body.status !== 'recipients' && (typeof body.note !== 'string' ||
      body.note.trim().length < 1 || body.note.length > 400))
  )
    problem('Unvollständiger Beleg.');
  return transaction(() => {
    const c = db
      .prepare(
        "SELECT c.* FROM cases c JOIN spaces s ON s.id=c.space WHERE c.id=? AND c.broker=? AND s.mode='live'",
      )
      .get(body.caseId, broker);
    if (!c) problem('Vorgang fehlt.', 404);
    const prev = db
      .prepare('SELECT case_id FROM callbacks WHERE provider=? AND token=?')
      .get(broker, body.eventId);
    if (prev) {
      if (prev.case_id !== c.id) problem('Widersprüchliche Belegnummer.', 409);
      return { accepted: true, duplicate: true };
    }
    if (body.status === 'recipients') {
      const report = recordRecipientReport(c, body.deliveryId, body.recipientReport);
      db.prepare('INSERT INTO callbacks(provider,token,case_id) VALUES(?,?,?)').run(broker, body.eventId, c.id);
      return report;
    }
    // Correlate with the current transmission so a late reply cannot confirm a later cycle.
    const job = db
      .prepare(
        "SELECT stage FROM jobs WHERE id=? AND case_id=? AND kind IN ('initial','followup') AND rowid >= (SELECT MAX(rowid) FROM jobs WHERE case_id=? AND kind='initial')",
      )
      .get(body.deliveryId, c.id, c.id);
    if (
      !job ||
      job.stage !== 'done' ||
      !['sent', 'delivered', 'received', 'action', 'review', ...terminalOutcomes].includes(c.status) ||
      !permitsNewOutcome(c.status, body.status)
    )
      problem('Beleg passt nicht zum aktuellen Versand.', 409);
    db.prepare('INSERT INTO callbacks(provider,token,case_id) VALUES(?,?,?)').run(broker, body.eventId, c.id);
    const at = now();
    const note = 'Signierte Rückmeldung · ' + body.note.trim();
    if (body.recipientReport !== undefined) recordRecipientReport(c, body.deliveryId, body.recipientReport, at);
    if (!applySuppressionOutcome(c, body.status, body, note, at))
      setStatus(c, body.status === 'action' ? 'review' : body.status, note, at);
    if (body.status === 'received' && !c.due)
      db.prepare('UPDATE cases SET due=? WHERE id=?').run(nextMonth(at), c.id);
    if (terminalOutcomes.includes(body.status)) {
      recordIdentifierOutcome(c, body.status);
      recordRecipientErasure(c, body.status, body, at);
      finishIdentifierRound(c.id);
      db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(c.id);
    }
    return { accepted: true };
  });
}
