import { brokerById, digest } from './store.ts';
import { normalizedRecipientReport } from './recipient-notices.ts';

export interface ReplyParts { text: string | null; html: string | null; subject: string | null }
export interface ReplyReference { caseId: string; job: string; address: string }
export interface ReplyFingerprints {
  textSha256: string | null;
  htmlSha256: string | null;
  subjectSha256?: string;
}
interface Rule {
  status: string;
  suppressionScope?: string;
  erasureConfirmed?: boolean;
  recipientReport?: ReturnType<typeof normalizedRecipientReport>;
}
interface RuleSet {
  expires: number;
  templates: Map<string, Rule>;
}
export type ReplyRules = Map<string, RuleSet>;

const supported = new Set(['received', 'confirmed', 'no_match', 'restricted', 'suppressed', 'recipients']);
const isHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const normalized = (text: string) => text.replaceAll('\r\n', '\n').trim();
export const replyFingerprint = (text: unknown) =>
  typeof text === 'string' && text.trim() ? digest(normalized(text)) : null;

function templateKey(mode: 'exact' | 'case-v1', text: string | null, html: string | null, subject?: string) {
  return [mode, text, html, subject].join(':');
}

export function replyRules(raw: string | undefined): ReplyRules {
  const result: ReplyRules = new Map();
  if (!raw) return result;
  const config: unknown = JSON.parse(raw);
  if (!isObject(config) || typeof config.validUntil !== 'string' || !Array.isArray(config.rules))
    throw new Error('Ungültige Regeln für eingehende Broker-Antworten.');
  const expires = Date.parse(config.validUntil);
  if (!Number.isFinite(expires)) throw new Error('Ungültiges Ablaufdatum für Broker-Antworten.');
  for (const candidate of config.rules as unknown[]) {
    if (!isObject(candidate)) throw new Error('Ungültige Regel für Broker-Antworten.');
    const { broker, status, textSha256, htmlSha256 = null, subjectSha256, referenceMode,
      suppressionScope, erasureConfirmed, recipientReport } = candidate;
    if (typeof broker !== 'string' || !brokerById.get(broker)?.email ||
        typeof status !== 'string' || !supported.has(status) ||
        (textSha256 !== null && !isHash(textSha256)) || (htmlSha256 !== null && !isHash(htmlSha256)) ||
        (!textSha256 && !htmlSha256) || (subjectSha256 !== undefined && !isHash(subjectSha256)) ||
        (referenceMode !== undefined && referenceMode !== 'case-v1') ||
        (status === 'suppressed' && (typeof suppressionScope !== 'string' || !suppressionScope.trim() ||
          suppressionScope.length > 200 || /[\x00-\x1f\x7f]/.test(suppressionScope))) ||
        (erasureConfirmed !== undefined && (status !== 'suppressed' || typeof erasureConfirmed !== 'boolean')))
      throw new Error('Ungültige Regel für eine bestätigte Broker-Antwort.');
    const group = result.get(broker) ?? { expires, templates: new Map<string, Rule>() };
    const key = templateKey(referenceMode ?? 'exact', textSha256, htmlSha256, subjectSha256);
    if (group.templates.has(key)) throw new Error('Mehrdeutige Regel für eine Broker-Antwort.');
    group.templates.set(key, {
      status,
      ...(typeof suppressionScope === 'string' ? { suppressionScope } : {}),
      erasureConfirmed,
      recipientReport: recipientReport !== undefined || status === 'recipients'
        ? normalizedRecipientReport(recipientReport) : undefined,
    });
    result.set(broker, group);
  }
  return result;
}

function exactHashes(parts: ReplyParts): ReplyFingerprints {
  const subject = replyFingerprint(parts.subject);
  return { textSha256: replyFingerprint(parts.text), htmlSha256: replyFingerprint(parts.html),
    ...(subject ? { subjectSha256: subject } : {}) };
}

export function replyFingerprints(parts: ReplyParts, reference: ReplyReference) {
  const exact = exactHashes(parts);
  const fields = new Map([[reference.address, 'replyAddress'], [reference.job, 'outboundId'], [reference.caseId, 'caseId']]);
  const values = [...fields.keys()].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!values.length) return { exact, referenced: undefined, bodyReferenced: false };
  const pattern = new RegExp(values.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const hashPart = (value: string | null, fallback: string | null) => {
    if (!value) return fallback;
    const source = normalized(value);
    const segments: (string | [string])[] = [];
    let end = 0;
    for (const match of source.matchAll(pattern)) {
      segments.push(source.slice(end, match.index), [fields.get(match[0])!]);
      end = match.index + match[0].length;
    }
    if (!segments.length) return fallback;
    segments.push(source.slice(end));
    return digest('case-v1\n' + JSON.stringify(segments));
  };
  const textSha256 = hashPart(parts.text, exact.textSha256);
  const htmlSha256 = hashPart(parts.html, exact.htmlSha256);
  const subjectSha256 = hashPart(parts.subject, exact.subjectSha256 ?? null) ?? undefined;
  const bodyReferenced = textSha256 !== exact.textSha256 || htmlSha256 !== exact.htmlSha256;
  const referenced = bodyReferenced || subjectSha256 !== exact.subjectSha256 ? {
    referenceMode: 'case-v1' as const, textSha256, htmlSha256, ...(subjectSha256 ? { subjectSha256 } : {}),
  } : undefined;
  return { exact, referenced, bodyReferenced };
}

export function findReplyRule(group: RuleSet, parts: ReplyParts, reference: ReplyReference) {
  const { exact, referenced, bodyReferenced } = replyFingerprints(parts, reference);
  const matches: Rule[] = [];
  function match(mode: 'exact' | 'case-v1', hash: ReplyFingerprints, matchWithoutSubject: boolean) {
    const keys = matchWithoutSubject ? [templateKey(mode, hash.textSha256, hash.htmlSha256)] : [];
    if (hash.subjectSha256) keys.push(templateKey(mode, hash.textSha256, hash.htmlSha256, hash.subjectSha256));
    for (const key of keys) {
      const rule = group.templates.get(key);
      if (rule) matches.push(rule);
    }
  }
  match('exact', exact, true);
  if (referenced) match('case-v1', referenced, bodyReferenced);
  return matches.length === 1 ? matches[0] : null;
}
