// Optional adapter for a contracted receiver sending authenticated, structured case outcomes.
import { z } from 'zod';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, now, nextMonth, setStatus, transaction } from './store.ts';
import type { CaseRecord } from './engine-types.ts';
import { problem } from './flow.ts';
import { applySuppressionOutcome, permitsNewOutcome, terminalOutcomes } from './case-outcomes.ts';
import { finishIdentifierRound, recordIdentifierOutcome } from './identifier-rounds.ts';
import { recordRecipientErasure, recordRecipientReport } from './recipient-notices.ts';
import { matchesCurrentDelivery } from './broker-reply-queue.ts';
const outcomes = new Set(['received', 'action', 'recipients', ...terminalOutcomes]);
const partnerReceipt = z.object({
  eventId: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  caseId: z.string(),
  deliveryId: z.string(),
  status: z.string().refine(value => outcomes.has(value)),
  note: z.unknown().optional(),
  recipientReport: z.unknown().optional(),
  suppressionScope: z.unknown().optional(),
  erasureConfirmed: z.unknown().optional(),
});

export function acceptPartner(
  broker: string, raw: string, timestamp: string | undefined, signature: string | undefined, keys: Record<string, unknown>,
) {
  const secret = keys[broker],
    ms = Number(timestamp) * 1000;
  if (
    typeof secret !== 'string' ||
    Buffer.byteLength(secret) < 32 ||
    !Number.isSafeInteger(ms) ||
    Math.abs(Date.now() - ms) > 300000 ||
    typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)
  )
    problem('Unbekannte oder veraltete Bestätigung.', 403);
  const mac = createHmac('sha256', secret)
    .update(timestamp + '.' + raw)
    .digest();
  if (!timingSafeEqual(mac, Buffer.from(signature, 'hex')))
    problem('Bestätigung konnte nicht authentifiziert werden.', 403);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    problem('Ungültiger Beleg.');
  }
  const receipt = partnerReceipt.safeParse(parsed);
  if (!receipt.success) problem('Unvollständiger Beleg.');
  const body = receipt.data;
  const noteText = typeof body.note === 'string' && body.note.length <= 400 ? body.note.trim() : '';
  if (body.status !== 'recipients' && !noteText) problem('Unvollständiger Beleg.');
  return transaction(() => {
    const c = db
      .prepare(
        "SELECT c.* FROM cases c JOIN spaces s ON s.id=c.space WHERE c.id=? AND c.broker=? AND s.mode='live'",
      )
      .get(body.caseId, broker) as CaseRecord | undefined;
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
    if (
      !matchesCurrentDelivery(c.id, body.deliveryId) ||
      !['sent', 'delivered', 'received', 'action', 'review', ...terminalOutcomes].includes(c.status) ||
      !permitsNewOutcome(c.status, body.status)
    )
      problem('Beleg passt nicht zum aktuellen Versand.', 409);
    db.prepare('INSERT INTO callbacks(provider,token,case_id) VALUES(?,?,?)').run(broker, body.eventId, c.id);
    const at = now();
    const note = 'Signierte Rückmeldung · ' + noteText;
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
