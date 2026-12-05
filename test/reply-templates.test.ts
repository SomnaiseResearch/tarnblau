import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReplyParts, ReplyReference } from '../services/reply-templates.ts';

const directory = mkdtempSync(join(tmpdir(), 'reply-template-'));
process.env.PRIVACY_DATA = directory;
const { replyFingerprints, replyRules, findReplyRule } = await import('../services/reply-templates.ts');
const { verifiedReplyParts } = await import('../services/verified-reply.ts');
const { db } = await import('../services/store.ts');
after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });

const first = { caseId: '512b554c-f5a4-4a2e-bad2-f824bc372d7f', job: '53ec8104-cc48-47d8-8525-c20b67a5e118',
  address: 'reply+one@case.example.invalid' };
const second = { caseId: '72482807-80d2-4794-85ce-36aa6f816cb3', job: 'ba639979-6059-4763-8db5-7650238cc679',
  address: 'reply+two@case.example.invalid' };
const htmlParts = (ref: ReplyReference): ReplyParts => ({
  text: null, html: '<p>' + ref.address + ' | ' + ref.job + ' | ' + ref.address + '</p>',
  subject: 'Bestätigung ' + ref.caseId,
});
function group(...templates: object[]) {
  return replyRules(JSON.stringify({ validUntil: '2099-01-01', rules: templates.map(template => ({
    broker: 'apollo', status: 'confirmed', ...template,
  })) })).get('apollo')!;
}

test('Geprüfte Fallvariablen gelten nur für genau diese Anfrage und den vollständigen Inhalt', () => {
  const { exact, referenced } = replyFingerprints(htmlParts(first), first);
  assert.ok(referenced);
  const rules = group(referenced);
  const next = htmlParts(second);
  assert.equal(findReplyRule(rules, next, second)?.status, 'confirmed');
  assert.equal(findReplyRule(group(exact), next, second), null);
  for (const change of [
    { html: next.html!.replace(second.address, first.address) },
    { html: next.html!.replace(second.address, second.address.replace('case.', 'caseX')) },
    { html: next.html!.replace(second.job, "['outboundId']") },
    { html: next.html + '<p>Ausnahme</p>' }, { text: 'Ausnahme' },
    { subject: 'Keine Bestätigung ' + second.caseId }, { subject: null },
  ]) assert.equal(findReplyRule(rules, { ...next, ...change }, second), null);
  assert.throws(() => group({ textSha256: null, htmlSha256: null }));
  assert.throws(() => group({ htmlSha256: exact.htmlSha256 }));
});

test('Mehrere passende Regeln lassen das Ergebnis offen', () => {
  const message = htmlParts(first);
  const { exact, referenced } = replyFingerprints(message, first);
  assert.ok(referenced);
  assert.equal(findReplyRule(group(exact, referenced), message, first), null);
  const { subjectSha256, ...bodyOnly } = exact;
  assert.equal(findReplyRule(group(bodyOnly, { ...exact, status: 'received' }), message, first), null);
  assert.equal(findReplyRule(group(bodyOnly), { ...message, subject: null }, first)?.status, 'confirmed');
  assert.throws(() => group(exact, exact));
});

test('Eine aus einer Nachricht ohne Betreff gewonnene Regel verlangt weiterhin einen leeren Betreff', () => {
  const message = { ...htmlParts(first), subject: null };
  const captured = replyFingerprints(message, first);
  for (const template of [captured.exact, captured.referenced!]) {
    assert.equal(template.subjectSha256, null);
    assert.equal(findReplyRule(group(template), message, first)?.status, 'confirmed');
    assert.equal(findReplyRule(group(template), { ...message, subject: 'Antrag abgelehnt' }, first), null);
  }
});

test('Die Prüfung vergleicht Absender, Empfänger und authentifizierten Thread vor jeder Vorlagenauswertung', () => {
  const context = { receipt: 'receipt-1', address: first.address, sender: 'privacy@example.invalid',
    original: '<initial@relay.example.invalid>' };
  const expected = htmlParts(first);
  const mail = { object: 'email', id: context.receipt, from: context.sender, to: [context.address],
    authentication: { dkim: 'pass', dmarc: 'pass' }, headers: { 'In-Reply-To': context.original },
    attachments: [], ...expected };
  assert.deepEqual(verifiedReplyParts(mail, context), expected);
  for (const change of [
    { cc: ['additional@example.invalid'] }, { bcc: [context.address] }, { to: [context.address, context.address] },
    { authentication: null }, { authentication: { dkim: 'pass', dmarc: 'none' } }, { from: 'another@example.invalid' },
    { id: 'foreign' }, { headers: { 'In-Reply-To': 'foreign' } },
    { headers: { 'In-Reply-To': context.original, 'in-reply-to': context.original } },
    { attachments: [{}] }, { attachments: null }, { html: {} }, { html: ' ' }, { text: undefined }, { subject: [] },
  ]) assert.equal(verifiedReplyParts({ ...mail, ...change }, context), null);
});

test('Eine bestätigte Entfernung eines Verzeichniseintrags ist ein eigenes anbieterspezifisches Ergebnis', () => {
  const receipt = { text: 'Der Eintrag zu dieser Rufnummer wurde aus dem Verzeichnis entfernt.', html: null, subject: null };
  const exact = replyFingerprints(receipt, first).exact;
  const rules = (broker: string) => replyRules(JSON.stringify({ validUntil: '2099-01-01',
    rules: [{ broker, status: 'unlisted', ...exact }] }));
  assert.throws(() => rules('apollo'), /Ungültige Regel/);
  const rule = findReplyRule(rules('dastelefonbuch').get('dastelefonbuch')!, receipt, first);
  assert.equal(rule?.status, 'unlisted');
  assert.equal(rule?.erasureConfirmed, undefined);
  assert.equal(rule?.suppressionScope, undefined);
});
