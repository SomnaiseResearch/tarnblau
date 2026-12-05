import { isRecord } from './validation.ts';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { threadingHeaders } from './broker-mail-evidence.ts';
import { latestMailRound } from './broker-reply-queue.ts';
import { permitsNewOutcome } from './case-outcomes.ts';
import { findReplyRule, replyFingerprints, replyRules } from './reply-templates.ts';
import type { ReplyRules } from './reply-templates.ts';
import { retrieveReply, verifiedReplyParts } from './verified-reply.ts';
import type { BrokerEnvelope, Profile } from './engine-types.ts';
export { replyFingerprint, replyRules } from './reply-templates.ts';
import { problem, recordReplyInTransaction } from './flow.ts';
import { db, eu, seal, transaction, unseal } from './store.ts';

const replyContext = `
  SELECT r.*,c.id AS caseId,c.space,c.broker,c.status,s.mandate,s.profile,
    j.kind<>'recipient-followup' AND j.rowid>=${latestMailRound} AS currentRound
  FROM broker_replies r JOIN jobs j ON j.id=r.job
  JOIN cases c ON c.id=j.case_id JOIN spaces s ON s.id=c.space
`;
type StoredReply = {
  id: string; caseId: string; job: string; broker: string; space: string; status: string;
  stage: string; tries: number; received_at: string; currentRound: number;
  mandate: number | null; profile: string | null; receipt: string;
};
type ReceiptMetadata = { receipt: string; address: string };

function verifiedParts(row: StoredReply, metadata: ReceiptMetadata, mail: unknown) {
  const envelope = db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(row.job);
  const original = threadingHeaders(row.job)?.['In-Reply-To'];
  if (!row.mandate || !original || typeof envelope?.payload !== 'string') return null;
  const route = unseal<BrokerEnvelope>(envelope.payload);
  if (!route.reply_to || route.reply_to.toLowerCase() !== metadata.address) return null;
  return verifiedReplyParts(mail, { ...metadata, original, sender: route.to });
}

const referenceFor = (row: StoredReply, metadata: ReceiptMetadata) => ({
  caseId: row.caseId, job: row.job, address: metadata.address,
});

export async function inspectBrokerReply(id: unknown, key: string | undefined) {
  if (typeof id !== 'string' || !key) problem('Antwort-ID und Abrufschlüssel werden benötigt.');
  const lookup = db.prepare(replyContext + " WHERE r.id=? AND r.stage<>'closed' AND s.mandate IS NOT NULL");
  const row = lookup.get(id) as StoredReply | undefined;
  if (!row) problem('Offene Antwort nicht gefunden.', 404);
  const metadata = unseal<ReceiptMetadata>(row.receipt);
  const mail = await retrieveReply(metadata.receipt, key);
  return transaction(() => {
    const current = lookup.get(id) as StoredReply | undefined;
    if (!current || current.job !== row.job || current.receipt !== row.receipt)
      problem('Die Antwort ist inzwischen abgeschlossen oder geändert.', 409);
    const parts = verifiedParts(current, metadata, mail);
    if (!parts) problem('Für diese Antwort lässt sich keine geprüfte Vorlage ableiten.', 409);
    const { exact, referenced } = replyFingerprints(parts, referenceFor(current, metadata));
    return { broker: current.broker, exact, ...(referenced ? { referenced } : {}) };
  });
}

function matchedRule(row: StoredReply, metadata: ReceiptMetadata, mail: unknown, rules: ReplyRules, at: number) {
  const brokerRules = rules.get(row.broker);
  if (!brokerRules || brokerRules.expires <= at) return null;
  const parts = verifiedParts(row, metadata, mail);
  if (!parts) return null;
  const rule = findReplyRule(brokerRules, parts, referenceFor(row, metadata));
  if (
    !rule ||
    (rule.status !== 'recipients' && (!row.currentRound || row.status === 'queued')) ||
    (rule.recipientReport && (!row.profile || !eu.includes(unseal<Profile>(row.profile).country))) ||
    (rule.status !== 'recipients' && !permitsNewOutcome(row.status, rule.status)) ||
    (row.status === 'review' && rule.status === 'received')
  )
    return null;
  return rule;
}

function closeReply(id: string) {
  db.prepare("UPDATE broker_replies SET stage='closed',lease=NULL,receipt=? WHERE id=?").run(seal(null), id);
}

export async function brokerReplyTick(key: string | undefined, rules: ReplyRules, at = Date.now()) {
  if (!key || !rules.size) return false;
  const lease = randomUUID();
  const row = transaction(() => {
    const candidate = db.prepare(`${replyContext}
      WHERE r.stage IN ('ready','leased') AND r.next_at<=? AND s.mandate IS NOT NULL
      ORDER BY r.next_at,r.received_at LIMIT 1
    `).get(at) as StoredReply | undefined;
    if (!candidate) return null;
    const brokerRules = rules.get(candidate.broker);
    const applicable = candidate.currentRound ||
      Array.from(brokerRules?.templates.values() ?? []).some(rule => rule.status === 'recipients');
    if (!applicable || candidate.tries >= 4 || !brokerRules || brokerRules.expires <= at) {
      db.prepare("UPDATE broker_replies SET stage='manual',lease=NULL WHERE id=?").run(candidate.id);
      return 'manual';
    }
    db.prepare(`
      UPDATE broker_replies SET stage='leased',next_at=?,lease=?,tries=tries+1 WHERE id=?
    `).run(at + 60000, lease, candidate.id);
    return candidate;
  });
  if (!row) return false;
  if (row === 'manual') return true;
  const metadata = unseal<ReceiptMetadata>(row.receipt);
  let mail: unknown;
  try {
    mail = await retrieveReply(metadata.receipt, key);
  } catch {
    const tries = row.tries + 1;
    db.prepare("UPDATE broker_replies SET stage=?,lease=NULL,next_at=? WHERE id=? AND lease=?").run(
      tries >= 4 ? 'manual' : 'ready', at + 15000 * 2 ** tries, row.id, lease,
    );
    return true;
  }
  try {
    transaction(() => {
      const current = db.prepare(`${replyContext} WHERE r.id=? AND r.lease=?`).get(row.id, lease) as StoredReply | undefined;
      if (!current) return;
      const rule = matchedRule(current, metadata, mail, rules, Date.now());
      if (!rule) {
        db.prepare("UPDATE broker_replies SET stage='manual',lease=NULL WHERE id=?").run(row.id);
        return;
      }
      recordReplyInTransaction(current.space, current.caseId, {
        ...rule,
        deliveryId: current.job,
        note: 'Authentifizierte Standardantwort zur versandten Anfrage.',
      }, 'verified_mail', current.received_at);
      closeReply(row.id);
    });
  } catch (error) {
    // Roll back the entire attempted result before routing conflicting evidence to the service inbox.
    if (!(error instanceof Error && 'status' in error && [400, 403, 404, 409].some(status => status === error.status)))
      throw error;
    db.prepare("UPDATE broker_replies SET stage='manual',lease=NULL WHERE id=? AND lease=?").run(row.id, lease);
  }
  return true;
}

export function pendingBrokerReplies() {
  return (db.prepare(`${replyContext}
    WHERE r.stage<>'closed' AND s.mandate IS NOT NULL ORDER BY r.received_at
  `).all() as StoredReply[]).map(({ id, caseId, broker, status, stage, receipt, received_at, currentRound }) => ({
    id, caseId, broker, status, stage, providerReceipt: unseal<ReceiptMetadata>(receipt).receipt,
    receivedAt: received_at, currentRound: !!currentRound,
  }));
}

export function resolveBrokerReply(input: unknown) {
  if (!isRecord(input) || typeof input.id !== 'string') problem('Antwort-ID fehlt.');
  const id = input.id;
  return transaction(() => {
    const row = db.prepare(`${replyContext} WHERE r.id=? AND s.mandate IS NOT NULL`).get(id) as StoredReply | undefined;
    if (!row) problem('Antwort nicht gefunden.', 404);
    if (row.stage === 'closed') return { duplicate: true };
    if (input.status !== 'discard') {
      if (!row.currentRound && input.status !== 'recipients')
        problem('Die Antwort gehört zu einer früheren Anfragerunde.', 409);
      recordReplyInTransaction(row.space, row.caseId, { ...input, deliveryId: row.job }, 'operator', row.received_at);
    }
    closeReply(row.id);
    return { resolved: true };
  });
}

async function runWorker() {
  const key = process.env.PRIVACY_RESEND_INBOUND_KEY;
  const rules = replyRules(process.env.PRIVACY_INBOUND_RULES);
  if (!key || !rules.size) throw new Error('Abrufschlüssel und Regeln für Broker-Antworten fehlen.');
  for (;;) {
    const worked = await brokerReplyTick(key, rules);
    if (!worked) await new Promise((resume) => setTimeout(resume, 5000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runWorker();
