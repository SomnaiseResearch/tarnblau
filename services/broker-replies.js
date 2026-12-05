import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { threadingHeaders } from './broker-mail-evidence.js';
import { isBrokerReplyId, latestMailRound } from './broker-reply-queue.js';
import { permitsNewOutcome } from './case-outcomes.js';
import { normalizedRecipientReport } from './recipient-notices.js';
import { problem, recordReplyInTransaction } from './flow.js';
import { brokerById, db, digest, eu, seal, transaction, unseal } from './store.js';

const replyContext = `
  SELECT r.*,c.id AS caseId,c.space,c.broker,c.status,s.mandate,s.profile,
    j.kind<>'recipient-followup' AND j.rowid>=${latestMailRound} AS currentRound
  FROM broker_replies r JOIN jobs j ON j.id=r.job
  JOIN cases c ON c.id=j.case_id JOIN spaces s ON s.id=c.space
`;
const fingerprintPattern = /^[a-f0-9]{64}$/;
const ruleOutcomes = ['received', 'confirmed', 'no_match', 'restricted', 'suppressed', 'recipients'];
export const replyFingerprint = (text) =>
  typeof text === 'string' && text.trim() ? digest(text.replaceAll('\r\n', '\n').trim()) : null;

export function replyRules(raw) {
  if (!raw) return new Map();
  const { validUntil, rules } = JSON.parse(raw);
  const expires = Date.parse(validUntil);
  if (typeof validUntil !== 'string' || !Number.isFinite(expires) || !Array.isArray(rules))
    throw new Error('Ungültige Regeln für eingehende Broker-Antworten.');
  const approved = new Map();
  for (const rule of rules) {
    const { broker, status, textSha256, htmlSha256 = null, suppressionScope, erasureConfirmed, recipientReport } = rule;
    if (
      !brokerById.get(broker)?.email ||
      typeof textSha256 !== 'string' || !fingerprintPattern.test(textSha256) ||
      (htmlSha256 !== null && (typeof htmlSha256 !== 'string' || !fingerprintPattern.test(htmlSha256))) ||
      !ruleOutcomes.includes(status) ||
      (status === 'suppressed' && (typeof suppressionScope !== 'string' || !suppressionScope.trim() ||
        suppressionScope.length > 200 || /[\x00-\x1f\x7f]/.test(suppressionScope))) ||
      (erasureConfirmed !== undefined && (status !== 'suppressed' || typeof erasureConfirmed !== 'boolean'))
    )
      throw new Error('Ungültige Regel für eine bestätigte Broker-Antwort.');
    const key = [textSha256, htmlSha256].join(':');
    if (!approved.has(broker)) approved.set(broker, { expires, templates: new Map() });
    const { templates } = approved.get(broker);
    if (templates.has(key)) throw new Error('Mehrdeutige Regel für eine Broker-Antwort.');
    const report = recipientReport !== undefined || status === 'recipients'
      ? normalizedRecipientReport(recipientReport) : undefined;
    templates.set(key, { status, suppressionScope, erasureConfirmed, recipientReport: report });
  }
  return approved;
}

async function retrieveReply(receipt, key) {
  if (!isBrokerReplyId(receipt)) return null;
  const response = await fetch('https://api.resend.com/emails/receiving/' + receipt + '?html_format=cid', {
    headers: { Authorization: 'Bearer ' + key },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Postfach momentan nicht verfügbar.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > 1048576) return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function matchedRule(row, metadata, mail, rules, at) {
  const envelope = db.prepare('SELECT payload FROM broker_delivery_envelopes WHERE job=?').get(row.job);
  const route = envelope && unseal(envelope.payload);
  const original = threadingHeaders(row.job)?.['In-Reply-To'];
  const replyTo = Object.entries(mail?.headers || {}).filter(([name]) => name.toLowerCase() === 'in-reply-to');
  if (
    !row.mandate || !original || !route ||
    mail?.object !== 'email' || mail.id !== metadata.receipt ||
    !Array.isArray(mail.to) || !mail.to.some((address) => typeof address === 'string' &&
      address.trim().toLowerCase() === metadata.address) ||
    typeof mail.from !== 'string' || mail.from.toLowerCase() !== route.to.toLowerCase() ||
    mail.authentication?.dkim !== 'pass' || mail.authentication?.dmarc !== 'pass' ||
    replyTo.length !== 1 || replyTo[0][1] !== original ||
    !Array.isArray(mail.attachments) || mail.attachments.length
  )
    return null;
  const text = replyFingerprint(mail.text);
  if (!text) return null;
  const brokerRules = rules.get(row.broker);
  const rule = brokerRules?.templates.get([text, replyFingerprint(mail.html)].join(':'));
  if (
    !rule || brokerRules.expires <= at ||
    (rule.status !== 'recipients' && (!row.currentRound || row.status === 'queued')) ||
    (rule.recipientReport && (!row.profile || !eu.includes(unseal(row.profile).country))) ||
    (rule.status !== 'recipients' && !permitsNewOutcome(row.status, rule.status)) ||
    (row.status === 'review' && rule.status === 'received')
  )
    return null;
  return rule;
}

function closeReply(id) {
  db.prepare("UPDATE broker_replies SET stage='closed',lease=NULL,receipt=? WHERE id=?").run(seal(null), id);
}

export async function brokerReplyTick(key, rules, at = Date.now()) {
  if (!key || !rules.size) return false;
  const lease = randomUUID();
  const row = transaction(() => {
    const candidate = db.prepare(`${replyContext}
      WHERE r.stage IN ('ready','leased') AND r.next_at<=? AND s.mandate IS NOT NULL
      ORDER BY r.next_at,r.received_at LIMIT 1
    `).get(at);
    if (!candidate) return null;
    const brokerRules = rules.get(candidate.broker);
    const applicable = candidate.currentRound ||
      Array.from(brokerRules?.templates.values() ?? []).some(rule => rule.status === 'recipients');
    if (!applicable || candidate.tries >= 4 || !brokerRules || brokerRules.expires <= at) {
      db.prepare("UPDATE broker_replies SET stage='manual',lease=NULL WHERE id=?").run(candidate.id);
      return { manual: true };
    }
    db.prepare(`
      UPDATE broker_replies SET stage='leased',next_at=?,lease=?,tries=tries+1 WHERE id=?
    `).run(at + 60000, lease, candidate.id);
    return candidate;
  });
  if (!row) return false;
  if (row.manual) return true;
  const metadata = unseal(row.receipt);
  let mail;
  try {
    mail = await retrieveReply(metadata.receipt, key);
  } catch {
    const tries = row.tries + 1;
    db.prepare("UPDATE broker_replies SET stage=?,lease=NULL,next_at=? WHERE id=? AND lease=?").run(
      tries >= 4 ? 'manual' : 'ready', at + 15000 * 2 ** tries, row.id, lease,
    );
    return true;
  }
  transaction(() => {
    const current = db.prepare(`${replyContext} WHERE r.id=? AND r.lease=?`).get(row.id, lease);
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
  return true;
}

export function pendingBrokerReplies() {
  return db.prepare(`${replyContext}
    WHERE r.stage<>'closed' AND s.mandate IS NOT NULL ORDER BY r.received_at
  `).all().map(({ id, caseId, broker, status, stage, receipt, received_at, currentRound }) => ({
    id, caseId, broker, status, stage, providerReceipt: unseal(receipt).receipt,
    receivedAt: received_at, currentRound: !!currentRound,
  }));
}

export function resolveBrokerReply(input) {
  return transaction(() => {
    const row = db.prepare(`${replyContext} WHERE r.id=? AND s.mandate IS NOT NULL`).get(input.id);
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
