import { deviceEmailRoute, privateEmailRoute } from './office-mail-policy.ts';
import { approvedDrpConfiguration, queueDrp, requestDrpCancellation } from './drp.ts';
import { queueOffice, officeFollowup, officeIdentifiers } from './office.ts';
import {
  finishOfficeTarget, officeCycleEntries, officeCycleTargets, officeReplyNeedsReference, rememberOfficeCycle, stopOfficeCycle,
} from './office-targets.ts';
import { activeWorkspaceAccount } from './accounts.ts';
import type { ActiveAccount } from './accounts.ts';
import type { Broker, CaseRecord, DeliveryJob, DeliveryMode, MailDocument, MailDraft, Profile } from './engine-types.ts';
import type {
  BrokerReplyInput, CaseMailRow, CaseSqlRow, CaseSummaryRow, DocumentRow, EventRow, ExportMailRow, ReplySource, SpaceRow,
} from './flow-types.ts';
import { gmailAvailable, gmailConnected, forgetGmailInTransaction } from './gmail.ts';
import {
  savePersonalSelection,
  authorizedPersonalRoute,
  personalRoutes,
  personalMessage,
} from './personal.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  identifierKeys, identifierLines, identifierTargets, identifiersForBroker, setupIdentifiers, withinIdentifierScope,
} from './identifiers.ts';
import {
  beginIdentifierRound, cancelUndeliveredIdentifierRound, coverageStatuses, finishIdentifierRound,
  identifierCoverage, identifiersForRound, lastSubmittedIdentifiers, recordIdentifierOutcome, requestProfileRetry,
} from './identifier-rounds.ts';
import { threadingHeaders } from './broker-mail-evidence.ts';
import { linkedPhoneExists, profileValues, withProfileData } from './profile-data.ts';
import {
  mayRequestRecipientNotice, recipientHistory, recipientNoticeRequest,
  recordRecipientErasure, recordRecipientReport, trackRecipientRequest,
} from './recipient-notices.ts';
import { matchesCurrentDelivery, pendingMailReply } from './broker-reply-queue.ts';
import { awaitingReply, awaitingReplySql, initialReviewDeadline } from './followup-clock.ts';
import {
  applySuppressionOutcome,
  permitsNewOutcome,
  pastSuppressions,
  suppressionDetails,
  suppressionRequest,
  terminalOutcomes,
} from './case-outcomes.ts';
import {
  authorizationAttachment,
  authorizationTerms,
  isAuthorizationPdf,
  makeAuthorization,
  saveAuthorization,
  storedAuthorization,
} from './authorization.ts';
import {
  automaticProtectionStatus,
  brokerRequestProfile,
  consumePilotInvite,
  consumeAutomaticEnrollment,
  expandAutomaticCoverage,
  consumePilotRenewal,
  legacyPilotBrokers,
  pilotExpiry,
  pilotAllows,
  pilotEnrollmentReady,
  pilotRenewalSpace,
  officeAutomationAllows,
  officeScopeAllows,
} from './pilot.ts';
import {
  db,
  digest,
  transaction,
  brokers,
  brokerById,
  eu,
  countries,
  matches,
  now,
  nextMonth,
  log,
  seal,
  unseal,
  setStatus,
} from './store.ts';

export const states = {
  queued: 'Vorbereitet',
  testing: 'Testpost zugestellt',
  sent: 'Versandt',
  delivered: 'Mailserver erreicht',
  received: 'Eingang bestätigt',
  'recipient-report': 'Empfänger gemeldet',
  'recipient-followup-planned': 'Empfängerauskunft zur Nachfrage vorgemerkt',
  'recipient-followup': 'Empfängerauskunft nachgefasst',
  'recipient-followup-review': 'Nachfrage zur Empfängerauskunft wird geprüft',
  reply: 'Antwort eingegangen',
  action: 'Wird geklärt',
  confirmed: 'Löschung bestätigt',
  no_match: 'Kein Treffer',
  declined: 'Abgelehnt',
  restricted: 'Werbesperre bestätigt',
  suppressed: 'Dauerhafte Sperre bestätigt',
  extended: 'Fristverlängerung gemeldet',
  review: 'Dienst prüft',
  remote_revoked: 'Beim Partner zurückgezogen',
};
export const own = (id: string) =>
  db.prepare('SELECT * FROM spaces WHERE id=?').get(id) as SpaceRow | undefined;
const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const dayMs = 86400000;
const demoPattern = [
  'confirmed', 'received', 'confirmed', 'action', 'confirmed', 'sent',
  'confirmed', 'no_match', 'suppressed', 'received', 'confirmed', 'action',
] as const;
const demoNotes = {
  confirmed: 'Der Broker hat die Löschung bestätigt.',
  received: 'Der Eingang der Nachricht wurde bestätigt.',
  action: 'Der Dienst klärt die Anforderungen des Anbieters.',
  no_match: 'Der Broker meldet, dass kein passender Datensatz vorliegt.',
  suppressed: 'Der Broker hat den dauerhaften Ausschluss aus seinem Verzeichnis bestätigt.',
};
const demoSuppressionScope = 'Auskunftsdatenbank des Anbieters';

function demoCase(broker: string, position: number, id: string, at: number) {
  const ago = (days: number) => new Date(at - days * dayMs).toISOString();
  const status = demoPattern[position % demoPattern.length];
  const created = ago(28 - (position % 10));
  const sent = ago(16 - (position % 9));
  const updated = status === 'sent' ? sent : ago(((position * 3 + 1) % 9) + position / 30);
  const due = ['action', 'received'].includes(status) ? nextMonth(updated) : null;
  const events = [
    { caseId: id, kind: 'queued', detail: 'Anfrage vorbereitet.', at: created },
    { caseId: id, kind: 'sent', detail: 'Anfrage an den Datenschutzkontakt versandt.', at: sent },
  ];
  if (status !== 'sent') events.push({ caseId: id, kind: status, detail: demoNotes[status], at: updated });
  return { c: { id, broker, status, created, updated, due, erasureConfirmed: 0, replyPending: 0 }, events };
}

let demoSnapshot: ReturnType<typeof demoStateForDay> | undefined;

function demoStateForDay(day: number) {
  const records = brokers.map((b, position) => demoCase(b.id, position, 'demo-' + b.id, day));
  return {
    day,
    cases: new Map(records.map(({ c }) => [c.id, c])),
    state: {
      demo: true, readOnlyDemo: true, mode: 'test' as const, profile: null, intervalMonths: 3,
      cases: records.map(({ c }) => c).sort((a, b) => b.updated.localeCompare(a.updated)),
      events: records.flatMap(({ events }) => events).map((event, index) => ({ id: index + 1, ...event }))
        .sort((a, b) => b.at.localeCompare(a.at)),
      brokers, states, countries, personalRoutes,
    },
  };
}

function cachedDemo(at: number) {
  const day = Math.floor(at / dayMs) * dayMs;
  if (demoSnapshot?.day !== day) demoSnapshot = demoStateForDay(day);
  return demoSnapshot;
}

export function publicDemoState(at = Date.now()) {
  return cachedDemo(at).state;
}

export function publicDemoCase(id: string) {
  const c = cachedDemo(Date.now()).cases.get(id);
  if (!c) problem('Vorgang nicht gefunden.', 404);
  const suppression = c.status === 'suppressed'
    ? { scope: demoSuppressionScope, confirmedAt: c.updated, erasureConfirmed: false }
    : null;
  return { broker: brokerById.get(c.broker), suppression, identifierCoverage: demoIdentifierCoverage(c) };
}

export function session(cookie: string | null | undefined, canCreate = true) {
  if (cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie)) {
    const found = db.prepare('SELECT * FROM spaces WHERE session_hash=?').get(digest(cookie)) as SpaceRow | undefined;
    if (found) {
      if (
        !found.demo ||
        !canCreate ||
        (db.prepare('SELECT COUNT(*) AS n FROM cases WHERE space=?').get(found.id) as { n: number }).n === brokers.length
      )
        return { space: found };
      db.prepare('DELETE FROM spaces WHERE id=? AND demo=1').run(found.id);
    }
  }
  if (!canCreate) problem('Arbeitsbereich abgelaufen.', 401);
  const token = randomBytes(32).toString('base64url'),
    id = randomUUID();
  transaction(() => {
    db.prepare('INSERT INTO spaces(id,session_hash,demo,created) VALUES(?,?,1,?)').run(
      id,
      digest(token),
      now(),
    );
    const at = Date.now();
    brokers.forEach((b, i) => {
      const { c, events } = demoCase(b.id, i, randomUUID(), at);
      db.prepare('INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,?,?,?,?)').run(
        c.id,
        id,
        b.id,
        'queued',
        c.created,
        c.created,
      );
      const local = { id: c.id, space: id };
      for (const { kind, detail, at } of events) {
        if (kind === 'queued') log(id, c.id, kind, detail, at);
        else if (kind === 'suppressed')
          applySuppressionOutcome(local, kind, { suppressionScope: demoSuppressionScope }, detail, at);
        else setStatus(local, kind, detail, at);
      }
      if (c.due) db.prepare('UPDATE cases SET due=? WHERE id=?').run(c.due, c.id);
    });
  });
  return { space: own(id), token };
}
export function snapshot(id: string) {
  const s = own(id);
  if (!s) problem('Arbeitsbereich fehlt.', 401);
  const cases = db
    .prepare(
      `
      SELECT c.id,c.broker,c.status,c.created,c.updated,c.due,COALESCE(x.erased,0) AS erasureConfirmed,
        ${pendingMailReply} AS replyPending
      FROM cases c LEFT JOIN case_suppressions x ON x.case_id=c.id WHERE c.space=? ORDER BY c.updated DESC
    `,
    )
    .all(id) as CaseSummaryRow[];
  const eventRows = db
    .prepare('SELECT id,case_id AS caseId,kind,detail,at FROM events WHERE space=? ORDER BY at DESC,id DESC')
    .all(id) as EventRow[];
  const events = eventRows.map((v) => ({ ...v, detail: unseal<string>(v.detail) }));
  const profile = s.profile ? unseal<Profile>(s.profile) : null;
  const signed = db.prepare('SELECT signed_at,revision FROM authorizations WHERE space=?').get(s.id) as
    { signed_at: string; revision: number } | undefined;
  const automatic = !!db.prepare('SELECT 1 FROM automatic_scopes WHERE space=?').get(s.id);
  const coverage = db.prepare('SELECT enabled FROM automatic_coverage WHERE space=?').get(s.id);
  const awaitingCoverage = !!s.mandate && !!coverage && cases.length === 0;
  const protection = automaticProtectionStatus(s.id, cases.length > 0);
  const validUntil = awaitingCoverage ? null : pilotExpiry(s.id, s.mode === 'live');
  const recipientTracking = db.prepare('SELECT enabled FROM recipient_tracking WHERE space=?').get(s.id);
  return {
    demo: !!s.demo,
    profile,
    paused: !!s.paused,
    mandate: s.mandate,
    signedAt: signed?.signed_at ?? null,
    signatureRequired: s.mode === 'live' && !!s.mandate && !signed,
    authorizationTerms: {
      test: authorizationTerms('test'),
      live: authorizationTerms('live'),
      continuing: authorizationTerms('live', true),
      recipients: authorizationTerms('live', false, true),
      continuingRecipients: authorizationTerms('live', true, true),
    },
    mode: s.mode,
    automatic,
    ...protection,
    awaitingCoverage,
    futureCoverage: coverage && s.mandate ? !!coverage.enabled : null,
    recipientTracking: recipientTracking && s.mandate ? !!recipientTracking.enabled : null,
    intervalMonths: s.interval_months,
    nextRun: s.next_run,
    pilotAvailable: pilotEnrollmentReady(),
    gmailAvailable: gmailAvailable(),
    gmailConnected: gmailConnected(s.id),
    personalRoutes,
    pilotBrokers: legacyPilotBrokers(),
    pilotValidUntil: validUntil,
    pilotCanRenew:
      s.mode === 'live' &&
      !!s.mandate &&
      !!db.prepare('SELECT 1 FROM pilot_scopes WHERE space=?').get(s.id) &&
      (signed?.revision ?? 0) < 2,
    recoveryConfigured: !!db.prepare('SELECT 1 FROM recovery_credentials WHERE space=?').get(s.id),
    cases,
    events,
    brokers,
    states: s.mode === 'gmail' ? { ...states, confirmed: 'Löschbestätigung erfasst' } : states,
    countries,
  };
}
export function problem(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
function clean(s: unknown, limit: number) {
  return typeof s === 'string' && s.length <= limit && !/[\x00-\x1f\x7f]/.test(s) ? s.trim() : '';
}
export async function createProfile(space: string, input: Record<string, unknown>, sample = false, account: ActiveAccount | null = null) {
  const profile: Profile = {
    name: clean(input.name, 120),
    email: clean(input.email, 200).toLowerCase(),
    country: clean(input.country, 8),
    sample: sample === true,
  };
  if (
    !profile.name ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(profile.email) ||
    !countries.includes(profile.country)
  )
    problem('Bitte prüfe Name, E-Mail und Wohnsitz.');
  if (input.consent !== true) problem('Bitte bestätige den Auftrag für die ausgewählten Broker.');
  const selected = new Set<unknown>(Array.isArray(input.brokers) ? input.brokers : []);
  const eligible = brokers.filter((b) => matches(b, profile.country) && selected.has(b.id));
  const months = input.intervalMonths === 2 ? 2 : 3;
  const mode: DeliveryMode = input.mode === 'live' || input.mode === 'gmail' ? input.mode : 'test';
  if (production && (mode !== 'live' || sample)) problem('Nur Schutzaufträge mit Versand durch den Dienst sind verfügbar.', 403);
  const automatic = mode === 'live' && input.enrollment === 'automatic';
  const continuing = input.futureBrokers === true;
  const awaitingCoverage = input.awaitingCoverage === true;
  const trackRecipients = input.trackRecipients === true;
  if (awaitingCoverage && (
    !automatic || !continuing || sample || !Array.isArray(input.brokers) || input.brokers.length
  )) problem('Für den späteren Start wird ein fortlaufender Schutzauftrag ohne Anbieterauswahl benötigt.');
  if ((!awaitingCoverage && !eligible.length) || selected.size !== eligible.length)
    problem('Bitte wähle mindestens einen passenden Broker.');
  if (continuing && (!automatic || !eu.includes(profile.country)))
    problem('Die Aufnahme weiterer Anbieter ist für verifizierte Konten mit EU-Wohnsitz verfügbar.');
  if (trackRecipients && (!automatic || !eu.includes(profile.country)))
    problem('Die Empfängerauskunft ist für verifizierte Konten mit EU-Wohnsitz verfügbar.');
  const excludedBrokers = continuing && input.excludedBrokers !== undefined
    ? coverageExclusions(input.excludedBrokers, selected, profile.country) : undefined;
  Object.assign(profile, setupIdentifiers(input, eligible, mode));
  if (!own(space)?.demo) problem('Dieser Arbeitsbereich besitzt bereits ein Profil.', 409);
  const proof = input.proof || undefined;
  if (automatic && (proof || input.pilotCode))
    problem('Für diesen Start sind die Angaben im Schutzprofil ausreichend.');
  validateProof(proof, eligible);
  const authorization = sample
    ? null
    : await makeAuthorization(profile, mode, input.signature, eligible, continuing, trackRecipients);
  transaction(() => {
    if ((production || account) && !activeWorkspaceAccount(account, space))
      problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    const s = own(space);
    if (!s?.demo) problem('Dieser Arbeitsbereich besitzt bereits ein Profil.', 409);
    if (profile.phone && linkedPhoneExists(space, profile.phone)) delete profile.phone;
    if (mode === 'gmail' && (!gmailAvailable() || proof || !savePersonalSelection(space, profile, eligible)))
      problem('Für diesen Auftrag stehen die ausgewählten Gmail-Verfahren nicht zur Verfügung.');
    if (authorization) saveAuthorization(space, authorization);
    if (automatic) consumeAutomaticEnrollment(
      space, withProfileData(space, profile), eligible, account, authorization,
      { awaitingCoverage, excludedBrokers, presentedRoutes: input.presentedRoutes },
    );
    else if (mode === 'live') consumePilotInvite(space, profile, input.pilotCode, eligible, proof);
    if (proof)
      db.prepare('INSERT INTO documents(space,broker,pdf) VALUES(?,?,?)').run(
        space,
        proof.broker,
        seal(proof.content),
      );
    db.prepare('DELETE FROM cases WHERE space=?').run(space);
    db.prepare('DELETE FROM account_verification_intents WHERE owner_space=?').run(space);
    db.prepare(
      'UPDATE spaces SET demo=0,profile=?,mandate=?,mode=?,interval_months=?,next_run=?,auto_expand=? WHERE id=?',
    ).run(
      seal(profile),
      Date.now(),
      mode,
      months,
      awaitingCoverage ? null : nextMonth(now(), months),
      +(mode === 'test' && input.autoExpand === true),
      space,
    );
    log(
      space,
      null,
      'profile',
      {
        live: automatic
          ? awaitingCoverage
            ? 'Schutzauftrag erteilt. Der Dienst wartet auf den ersten freigegebenen Anbieter für deinen Wohnsitz.'
            : 'Schutzauftrag für die freigegebenen Versandwege eingerichtet.'
          : 'Versandauftrag für den Pilotbetrieb erteilt.',
        gmail: 'Versand aus dem eigenen Postfach für die gewählten Empfänger beauftragt.',
        test: 'Testprofil mit lokalem Auftrag angelegt.',
      }[mode],
    );
    for (const b of eligible) planCase(space, profile, b, mode);
  });
}

function coverageExclusions(value: unknown, selected: ReadonlySet<unknown>, country: string) {
  const message = 'Bitte prüfe die abgewählten Anbieter für deinen Wohnsitz.';
  if (!Array.isArray(value) || value.length > brokers.length) problem(message);
  const ids: unknown[] = value;
  const seen = new Set<string>();
  for (const id of ids) {
    const broker = typeof id === 'string' ? brokerById.get(id) : undefined;
    if (!broker || !matches(broker, country) || seen.has(broker.id) || selected.has(broker.id))
      problem(message);
    seen.add(broker.id);
  }
  return [...seen];
}

function waitingForFirstCoverage(space: string) {
  return !!db.prepare(`
    SELECT 1 FROM automatic_coverage a WHERE a.space=? AND NOT EXISTS (SELECT 1 FROM cases c WHERE c.space=a.space)
  `).get(space);
}

export async function signExistingMandate(space: string, signature: unknown, account: ActiveAccount | null = null) {
  const s = own(space);
  if (!s?.mandate || !s.profile || s.mode !== 'live' || storedAuthorization(space))
    problem('Für dieses Profil liegt kein offener Auftrag zur Unterschrift vor.', 409);
  const eligible = db.prepare('SELECT broker AS id FROM cases WHERE space=?').all(space) as { id: string }[];
  const authorization = await makeAuthorization(unseal<Profile>(s.profile), s.mode, signature, eligible);
  transaction(() => {
    if ((production || account) && !activeWorkspaceAccount(account, space))
      problem('Deine Sitzung hat sich geändert. Melde dich erneut an.', 401);
    const current = own(space);
    if (!current?.mandate || current.mandate !== s.mandate || storedAuthorization(space))
      problem('Der Auftrag wurde zwischenzeitlich geändert.', 409);
    saveAuthorization(space, authorization);
    log(space, null, 'profile', 'Vollmacht unterschrieben. Der Dienst übernimmt die beauftragten Anfragen.');
  });
}
export function pause(space: string, paused: boolean) {
  transaction(() => {
    const s = own(space);
    if (!s || s.demo) problem('Lege zuerst dein eigenes Profil an.');
    if (!paused && !s.mandate) problem('Der Versandauftrag wurde widerrufen.');
    if (!paused && s.mode === 'live' && !waitingForFirstCoverage(space) && (pilotExpiry(space, true) ?? 0) <= Date.now())
      problem('Das Mandat für den Pilotversand ist abgelaufen.');
    if (!!s.paused === paused) return;
    db.prepare('UPDATE spaces SET paused=? WHERE id=?').run(+paused, space);
    if (!paused) db.prepare('UPDATE automatic_coverage SET checked_policy=NULL WHERE space=? AND enabled=1').run(space);
    log(space, null, 'profile', paused ? 'Neue Versandaufträge pausiert.' : 'Verarbeitung fortgesetzt.');
  });
}
export function withdraw(space: string) {
  transaction(() => {
    const workspace = own(space);
    if (!workspace) problem('Arbeitsbereich fehlt.', 401);
    if (workspace.demo) problem('In der Demo liegt kein eigener Auftrag vor.');
    db.prepare('UPDATE spaces SET paused=1,mandate=NULL WHERE id=?').run(space);
    forgetGmailInTransaction(space);
    requestDrpCancellation(space);
    // Keep references for uncertain submissions so their receipts can arrive after withdrawal.
    db.prepare(`
      DELETE FROM jobs WHERE stage='waiting' AND case_id IN (SELECT id FROM cases WHERE space=?)
      AND NOT (mode='live' AND tries>0 AND EXISTS (SELECT 1 FROM broker_delivery_envelopes e WHERE e.job=jobs.id))
    `).run(space);
    const queued = db.prepare("SELECT id,space FROM cases WHERE space=? AND status='queued'").all(space) as
      Pick<CaseRecord, 'id' | 'space'>[];
    for (const c of queued)
      setStatus(c, 'review', 'Auftrag widerrufen. Bereits begonnene Zustellungen können noch eintreffen.');
    log(space, null, 'profile', 'Auftrag widerrufen. Neue Sendungen sind gesperrt.');
  });
}
export function caseDetail(space: string, id: string) {
  const c = db.prepare('SELECT * FROM cases WHERE id=? AND space=?').get(id, space) as CaseRecord | undefined;
  if (!c) problem('Vorgang nicht gefunden.', 404);
  const b = brokerById.get(c.broker),
    s = own(space);
  if (!s) problem('Arbeitsbereich fehlt.', 401);
  const job = db.prepare(`
    SELECT j.payload,j.kind,p.job IS NOT NULL AS accepted,p.copies_removed_at AS copiesRemovedAt FROM jobs j
    LEFT JOIN provider_receipts p ON p.job=j.id
    WHERE j.case_id=? AND j.kind<>'recipient-followup' ORDER BY j.rowid DESC LIMIT 1
  `).get(id) as CaseMailRow | undefined;
  const profile = s.profile ? unseal<Profile>(s.profile) : null;
  const scope = profile && s.mode === 'live' && b ? brokerRequestProfile(space, b.id, profile) : null;
  let message = job && !job.copiesRemovedAt ? visibleMail(job.payload) : null;
  if (b && job && scope?.primaryOnly && job.kind === 'initial' && !job.accepted) {
    const { values, missing } = identifiersForBroker(b, scope.profile);
    const current = new Set(identifierKeys(values));
    if (missing.length || !withinIdentifierScope(unseal<MailDraft>(job.payload).identifierKeys, current, true))
      message = null;
  }
  const partnerRequest = !!db.prepare('SELECT 1 FROM drp_requests WHERE case_id=? LIMIT 1').get(id);
  let preparation = null;
  if (!s.demo && !message && !job?.copiesRemovedAt && !partnerRequest && b && profile) {
    const p = scope?.profile ?? withProfileData(space, profile);
    const { values, missing, deviceFollowup } = officeIdentifiers(c.id, b, p);
    const labels = {
      name: 'Name',
      email: 'E-Mail-Adresse',
      workEmail: 'Berufliche E-Mail-Adresse',
      address: 'Postanschrift',
      birthDate: 'Geburtsdatum',
      profileUrl: 'Profiladresse',
      phone: 'Telefonnummer',
      advertisingId: 'Mobile Werbe-ID',
    };
    const available = identifierLines(values, labels);
    const text = [
      'An ' + b.name,
      '',
      ...(deviceFollowup ? ['Bitte teilen Sie den Stand des bereits eingereichten Vorgangs mit.'] : [
        'Bitte prüfen Sie den Antrag auf Löschung der zu meiner Person verarbeiteten Daten, soweit die gesetzlichen Voraussetzungen vorliegen.',
        ...(eu.includes(p.country) ? ['Der Verarbeitung meiner Daten für Direktwerbung widerspreche ich.'] : []),
        'Bitte teilen Sie mir das Ergebnis mit und benennen Sie gegebenenfalls Gründe für eine weitere Speicherung.',
        '',
        ...available,
      ]),
      '',
      'Vorgang: ' + c.id,
    ].join('\n');
    preparation = { missing: missing.map((k) => labels[k] || k), text, channel: b.route };
  }
  return { message, broker: b, preparation, partnerRequest, copiesRemovedAt: job?.copiesRemovedAt ?? null,
    suppression: suppressionDetails(c.id),
    previousSuppressions: pastSuppressions(c.id), recipientHistory: recipientHistory(c.id),
    identifierCoverage: scope && b ? identifierCoverage(c, b, scope.profile, !!s.mandate && !s.paused && !!message)
      : s.demo ? demoIdentifierCoverage(c) : [] };
}

function demoIdentifierCoverage(c: Pick<CaseRecord, 'broker' | 'status'>) {
  if (c.broker !== 'apollo') return [];
  return [
    { field: 'workEmail', value: 'lea.muster@beispiel.invalid', result: c.status === 'confirmed' ? 'confirmed' : null, requestOpen: false },
    { field: 'workEmail', value: 'lea.alt@beispiel.invalid', result: null, requestOpen: false },
  ];
}
const replySource = (s: SpaceRow, source: ReplySource) =>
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
  const s = own(space);
  if (!s || s.demo || (s.mode === 'live' && !['operator', 'partner', 'verified_mail'].includes(source)))
    problem('Für diesen Vorgang ist nur eine belegte Betreiberprüfung möglich.', 403);
  if (s.mode === 'live' && status !== 'recipients' && input.deliveryId === undefined && officeReplyNeedsReference(id))
    problem('Für diese einzelne Anfrage wird die Versandreferenz benötigt.', 409);
  if (s.mode === 'live' && status !== 'recipients' && input.deliveryId !== undefined &&
      !matchesCurrentDelivery(id, input.deliveryId))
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
  if (!applySuppressionOutcome(c, status, input, detail)) {
    setStatus(c, status === 'action' && s.mode === 'live' ? 'review' : status, detail);
  }
  if (status === 'received' && !c.due)
    db.prepare('UPDATE cases SET due=? WHERE id=?').run(initialReviewDeadline(c.space, receivedAt), id);
  if (terminalOutcomes.includes(status)) {
    recordIdentifierOutcome(c, status);
    if (status === 'declined') stopOfficeCycle(c.id);
    else finishOfficeTarget(c.id);
    recordRecipientErasure(c, status, input);
    finishIdentifierRound(c.id);
    db.prepare('UPDATE cases SET due=NULL WHERE id=?').run(id);
    if (source === 'operator')
      db.prepare(
        "UPDATE drp_requests SET stage='terminal',verification=NULL WHERE case_id=? AND stage='review'",
      ).run(id);
    db.prepare(
      "UPDATE office_tasks SET stage='closed' WHERE case_id=? AND stage IN ('ready','waiting_person')",
    ).run(id);
  }
}

function singleTargetRouteReady(space: string, broker: Broker, profile: Profile, timestamp: number) {
  if (deviceEmailRoute(broker) || privateEmailRoute(broker)) return officeScopeAllows(space, profile, broker, timestamp);
  return broker.identifiers.includes('address') && officeAutomationAllows(space, profile, broker, timestamp);
}

function planCase(
  space: string, profile: Profile, b: Broker, mode: DeliveryMode, existing: CaseRecord | null = null, at = now(),
) {
  const id = existing?.id || randomUUID();
  const submittedProfile = mode === 'live' ? brokerRequestProfile(space, b.id, profile).profile
    : mode === 'test' ? withProfileData(space, profile) : profile;
  const { values, missing, targeted, targets } = identifiersForRound(id, b, submittedProfile);
  if (existing && targeted && !targets.length) {
    cancelUndeliveredIdentifierRound(existing, at);
    return;
  }
  const canIdentify = !missing.length;
  const proof =
    mode !== 'gmail' && b.dispatch === 'signed_mandate'
      ? db.prepare('SELECT pdf FROM documents WHERE space=? AND broker=?').get(space, b.id) as DocumentRow | undefined
      : null;
  const standardAuthorization: MailDocument | null = mode === 'gmail' ? null : authorizationAttachment(space, b.id);
  const signedForTest = mode === 'test' && profile.sample;
  const requestRecipients = mode === 'live' && !proof && mayRequestRecipientNotice(space, profile.country, b.id);
  const personal = mode === 'gmail' ? authorizedPersonalRoute(space, profile, b.id) : null;
  const drp = mode === 'live' ? approvedDrpConfiguration(space, b, profile) : null;
  const auto = drp
    ? true
    : mode === 'gmail'
      ? !!personal
      : (b.dispatch === 'mandate' ||
          !!proof ||
          (b.dispatch === 'signed_mandate' && (!!standardAuthorization || signedForTest))) &&
        eu.includes(profile.country) &&
        b.route === 'email' &&
        !!b.email &&
        canIdentify;
  const office = mode === 'live' && officeScopeAllows(space, profile, b);
  const status = auto ? 'queued' : 'review';
  if (existing) db.prepare('UPDATE cases SET status=?,updated=?,due=NULL WHERE id=?').run(status, at, id);
  else
    db.prepare('INSERT INTO cases(id,space,broker,status,created,updated) VALUES(?,?,?,?,?,?)').run(
      id,
      space,
      b.id,
      status,
      at,
      at,
    );
  const info = auto
    ? mode === 'gmail'
      ? 'Anfrage an den Datenschutzkontakt für den Versand aus deinem Postfach vorbereitet.'
      : 'Löschanfrage zur Verarbeitung eingeplant.'
    : !canIdentify
      ? 'Benötigte Angaben für diesen Kontaktweg fehlen.'
      : b.agentPolicy;
  log(space, id, status, info, at);
  if (drp) {
    if (!queueDrp({ id, space }, drp))
      setStatus({ id, space }, 'review', 'Der vorhandene Partnerantrag benötigt eine Prüfung.');
    return;
  }
  if (office) {
    const task = queueOffice({ id, space }, 'initial', at);
    if (task && singleTargetRouteReady(space, b, submittedProfile, Date.parse(at)) && !officeCycleTargets(id))
      rememberOfficeCycle(id, officeCycleEntries(id, b, submittedProfile, targets));
  }
  if (!auto || !b.email) return;
  const { name: individual, ...contactValues } = values;
  const identifiers = identifierLines(contactValues);
  const deliveryId = randomUUID();
  const payload: MailDraft = personal
    ? { ...personalMessage(personal, profile, id), to: b.email }
    : {
        to: b.email,
        ...(mode === 'live' ? { identifierKeys: identifierKeys(values) } : {}),
        ...(targeted ? { targetedIdentifierKeys: targets } : {}),
        ...(requestRecipients ? { recipientNoticeRequested: true } : {}),
        subject: 'Request for erasure and objection to direct marketing [' + id + ']',
        text: [
          'Dear Privacy Team,',
          '',
          individual
            ? 'I am contacting you as the authorised representative of ' + individual + '.'
            : 'I am contacting you as the authorised representative of the data subject identified below.',
          ...identifiers,
          'The data subject objects to the processing of their personal data for direct marketing and requests erasure where applicable under Articles 21 and 17 GDPR, subject to statutory exceptions.',
          suppressionRequest(b),
          ...(requestRecipients ? [recipientNoticeRequest] : []),
          'Please confirm the outcome, or specify any necessary verification or grounds for retaining data.',
          '',
          'Case reference: ' + id,
          'Transmission reference: ' + deliveryId,
        ].join('\n'),
      };
  if (proof) payload.attachments = [{ filename: 'Authorization.pdf', content: unseal<string>(proof.pdf) }];
  else if (standardAuthorization) payload.attachments = [standardAuthorization];
  db.prepare('INSERT INTO jobs(id,case_id,mode,payload) VALUES(?,?,?,?)').run(
    deliveryId,
    id,
    mode,
    seal(payload),
  );
  if (requestRecipients) trackRecipientRequest(deliveryId);
}
export function changeInterval(space: string, months: unknown) {
  if (months !== 2 && months !== 3) problem('Wähle zwei oder drei Monate.');
  transaction(() => {
    const s = own(space);
    const waiting = s?.mode === 'live' && waitingForFirstCoverage(space);
    if (!s || s.demo || !s.mandate || (s.mode === 'live' && !waiting && (pilotExpiry(space, true) ?? 0) <= Date.now()))
      problem('Ein aktiver Auftrag wird benötigt.');
    if (s.interval_months === months) return;
    const next = waiting ? null : nextMonth(now(), months);
    db.prepare('UPDATE spaces SET interval_months=?,next_run=? WHERE id=?').run(months, next, space);
    log(space, null, 'cycle', 'Neuer Prüfrhythmus: alle ' + months + ' Monate ' +
      (waiting ? 'ab dem ersten aufgenommenen Anbieter.' : 'ab heute.'));
  });
}
export function changeAutomaticCoverage(space: string, enabled: unknown) {
  if (typeof enabled !== 'boolean') problem('Gib an, ob weitere Anbieter aufgenommen werden sollen.');
  transaction(() => {
    if (!own(space)?.mandate || !storedAuthorization(space)?.coverageCountry)
      problem('Dafür ist eine aktive Vollmacht mit Aufnahme weiterer Anbieter nötig.', 409);
    const updated = db.prepare(`
      UPDATE automatic_coverage SET enabled=?,checked_policy=NULL WHERE space=? AND enabled<>?
    `).run(+enabled, space, +enabled);
    if (updated.changes) log(space, null, 'profile', enabled
      ? 'Weitere freigegebene Anbieter können wieder aufgenommen werden.'
      : 'Die Aufnahme weiterer Anbieter wurde ausgeschaltet.');
  });
}
export function changeRecipientTracking(space: string, enabled: unknown) {
  if (typeof enabled !== 'boolean') problem('Gib an, ob nach Empfängern gefragt werden soll.');
  transaction(() => {
    const signed = storedAuthorization(space);
    if (!signed?.recipientTrackingCountry || !own(space)?.mandate)
      problem('Dafür ist eine aktive Vollmacht mit Empfängerauskunft nötig.', 409);
    const updated = db.prepare(`
      UPDATE recipient_tracking SET enabled=? WHERE space=? AND authorization_id=? AND enabled<>?
    `).run(+enabled, space, signed.id, +enabled);
    if (updated.changes) log(space, null, 'profile', enabled
      ? 'Der Dienst fragt wieder nach Empfängerbenachrichtigungen.'
      : 'Künftige Anfragen nach Empfängerbenachrichtigungen wurden ausgeschaltet.');
  });
}

export function scheduleCoverage(at = now()) {
  return transaction(() => {
    const { expanded, more } = expandAutomaticCoverage(Date.parse(at));
    for (const { space, profile, additions } of expanded) {
      if (waitingForFirstCoverage(space)) {
        const workspace = own(space);
        if (!workspace) problem('Arbeitsbereich fehlt.', 401);
        db.prepare('UPDATE spaces SET next_run=? WHERE id=?').run(nextMonth(at, workspace.interval_months), space);
      }
      for (const broker of additions) {
        planCase(space, profile, broker, 'live', null, at);
        log(space, null, 'profile', broker.name + ' wurde deinem Schutzauftrag hinzugefügt.', at);
      }
    }
    return more;
  });
}

export function scheduleChangedMail(after = 0): number {
  const limit = 50;
  return transaction(() => {
    // Replace unsent drafts only. A released payload can have reached the provider before a worker reports back.
    const cases = db.prepare(`
      SELECT c.*,s.profile,j.rowid AS sequence,j.id AS draft,t.id AS task FROM cases c
      JOIN spaces s ON s.id=c.space
      JOIN jobs j ON j.case_id=c.id
      LEFT JOIN office_outbox o ON o.job=j.id LEFT JOIN office_tasks t ON t.id=o.task
      WHERE j.stage='data_changed' AND j.rowid>? AND j.kind='initial' AND j.mode='live' AND j.lease IS NULL
        AND s.mandate IS NOT NULL AND s.paused=0 AND c.status='review'
        AND j.rowid=(SELECT x.rowid FROM jobs x WHERE x.case_id=c.id
          AND x.kind<>'recipient-followup' ORDER BY x.rowid DESC LIMIT 1)
        AND (o.job IS NULL OR t.stage IN ('unclear','claimed','ready'))
        AND NOT EXISTS (SELECT 1 FROM provider_receipts p WHERE p.job=j.id)
        AND NOT EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL)
        AND (NOT EXISTS (SELECT 1 FROM broker_delivery_envelopes e WHERE e.job=j.id)
          OR EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id))
      ORDER BY j.rowid LIMIT ?
    `).all(after, limit) as (CaseSqlRow & {
      profile: string; sequence: number; draft: string; task: string | null;
    })[];
    for (const c of cases) {
      const broker = brokerById.get(c.broker);
      if (!broker) continue;
      const profile = unseal<Profile>(c.profile);
      const current = identifiersForRound(c.id, broker, brokerRequestProfile(c.space, broker.id, profile).profile);
      if (current.targeted && !current.targets.length) {
        db.prepare('DELETE FROM jobs WHERE id=?').run(c.draft);
        if (c.task) db.prepare("UPDATE office_tasks SET stage='closed' WHERE id=?").run(c.task);
        cancelUndeliveredIdentifierRound(c);
        continue;
      }
      if (current.missing.length) continue;
      db.prepare('DELETE FROM jobs WHERE id=?').run(c.draft);
      if (c.task) db.prepare("UPDATE office_tasks SET stage='ready' WHERE id=? AND stage='unclear'").run(c.task);
      else planCase(c.space, profile, broker, 'live', c);
    }
    return cases.length === limit ? (cases.at(-1)?.sequence ?? 0) : 0;
  });
}

function mayPlanMailRound(c: CaseRecord, broker: Broker, profile: Profile, timestamp: number) {
  const signed: MailDocument | null = authorizationAttachment(c.space, broker.id);
  if (broker.route !== 'email' || !broker.email || !signed) return false;
  if (officeScopeAllows(c.space, profile, broker, timestamp)) return true;
  if (!eu.includes(profile.country)) return false;
  const reviewed = db.prepare('SELECT pdf FROM documents WHERE space=? AND broker=?').get(c.space, broker.id) as
    DocumentRow | undefined;
  const proof = reviewed ? unseal<string>(reviewed.pdf) : signed.content;
  return pilotAllows(c.space, profile, broker, proof, timestamp);
}

export function scheduleProfileRetries(at = now()) {
  const timestamp = Date.parse(at);
  const limit = 10;
  return transaction(() => {
    const requests = db.prepare(`
      SELECT s.id,s.profile FROM profile_retry q JOIN spaces s ON s.id=q.space
      WHERE q.next_at<=? AND s.mode='live' AND s.mandate IS NOT NULL AND s.paused=0
      ORDER BY q.next_at,s.id LIMIT ?
    `).all(timestamp, limit) as { id: string; profile: string }[];
    for (const { id, profile: sealed } of requests) {
      const base = unseal<Profile>(sealed);
      const cases = db.prepare(`
        SELECT c.*, ${pendingMailReply} AS replyPending FROM cases c WHERE c.space=?
        AND c.status IN ('confirmed','no_match','restricted','suppressed')
      `).all(id) as (CaseSqlRow & { replyPending: number })[];
      let held = false;
      for (const c of cases) {
        const broker = brokerById.get(c.broker);
        if (!broker || !lastSubmittedIdentifiers(c.id)) continue;
        const { profile } = brokerRequestProfile(id, broker.id, base);
        if (!coverageStatuses(c.id).size) recordIdentifierOutcome(c, c.status, false);
        const covered = coverageStatuses(c.id);
        const { values, missing } = identifiersForBroker(broker, profile);
        const remaining = officeCycleTargets(c.id) && officeCycleEntries(c.id, broker, profile);
        if (remaining && !remaining.length) stopOfficeCycle(c.id);
        const continuingCycle = !!remaining?.length;
        const targets = continuingCycle ? remaining.map(({ key }) => key)
          : identifierTargets(values).filter((key) => !covered.has(key));
        if (!targets.length || missing.length) continue;
        if (c.replyPending || !mayPlanMailRound(c, broker, profile, timestamp) ||
          (continuingCycle && !singleTargetRouteReady(c.space, broker, profile, timestamp))) {
          held = true;
          continue;
        }
        beginIdentifierRound(c, targets);
        planCase(id, base, broker, 'live', c);
        log(id, c.id, 'profile', continuingCycle
          ? 'Der Dienst bearbeitet die nächste Angabe im laufenden Schutzzyklus.'
          : 'Der Dienst beantragt Löschung für die neu hinzugekommenen Angaben.', at);
      }
      if (held) db.prepare('UPDATE profile_retry SET next_at=? WHERE space=?').run(timestamp + 300000, id);
      else db.prepare('DELETE FROM profile_retry WHERE space=?').run(id);
    }
    return requests.length === limit;
  });
}

export function scheduleCycles(at = now()) {
  // Select and advance each due workspace under one write lock, even with multiple workers.
  const limit = 10;
  return transaction(() => {
    const due = db
      .prepare(
        `SELECT * FROM spaces WHERE demo=0 AND paused=0 AND mandate IS NOT NULL AND next_run<=?
         ${production ? "AND mode='live'" : ''}
         AND (mode<>'live' OR EXISTS (SELECT 1 FROM authorizations a WHERE a.space=spaces.id))
         AND (mode<>'gmail' OR EXISTS (SELECT 1 FROM gmail_connections g WHERE g.space=spaces.id AND g.grant_data IS NOT NULL))
         ORDER BY next_run,id LIMIT ?`,
      )
      .all(at, limit) as SpaceRow[];
    for (const s of due) {
      if (!s.profile) continue;
      const p = unseal<Profile>(s.profile),
        mode = s.mode;
      if (mode === 'live' && (pilotExpiry(s.id, true) ?? 0) <= Date.parse(at)) {
        db.prepare('UPDATE spaces SET next_run=NULL WHERE id=?').run(s.id);
        log(s.id, null, 'profile', 'Mandat abgelaufen. Der nächste Versandlauf wurde ausgesetzt.', at);
        continue;
      }
      const currentCases = db.prepare(`SELECT c.*, ${pendingMailReply} AS replyPending FROM cases c WHERE c.space=?`)
        .all(s.id) as (CaseSqlRow & { replyPending: number })[];
      const cases = new Map(currentCases.map((c) => [c.broker, c]));
      for (const b of brokers.filter((b) => matches(b, p.country))) {
        const c = cases.get(b.id);
        // New recipients require a new explicit scope decision for the controlled live pilot.
        if (!c && s.auto_expand && mode === 'test') planCase(s.id, p, b, mode);
        else if (c && (['confirmed', 'no_match'].includes(c.status) || (mode === 'live' && c.status === 'suppressed'))) {
          if (mode === 'live' && officeCycleTargets(c.id)) {
            requestProfileRetry(s.id, Date.parse(at));
            continue;
          }
          const suppressed = mode === 'live' ? coverageStatuses(c.id) : new Map<string, string>();
          const hasProtectedIdentifiers = [...suppressed.values()].includes('suppressed');
          if (c.status === 'suppressed' && !hasProtectedIdentifiers) continue;
          const single = mode === 'live' && singleTargetRouteReady(c.space, b, p, Date.parse(at));
          if (single || hasProtectedIdentifiers) {
            const { profile } = brokerRequestProfile(s.id, b.id, p);
            const { values, missing } = identifiersForBroker(b, profile);
            const targets = identifierTargets(values).filter((key) => suppressed.get(key) !== 'suppressed');
            if (!targets.length || missing.length || c.replyPending ||
              !mayPlanMailRound(c, b, profile, Date.parse(at))) continue;
            beginIdentifierRound(c, targets);
          }
          planCase(s.id, p, b, mode, c);
        }
        else if (c && !c.replyPending && awaitingReply.includes(c.status)) followUp(c, b, at, p);
      }
      db.prepare('UPDATE spaces SET next_run=? WHERE id=?').run(nextMonth(at, s.interval_months), s.id);
      log(s.id, null, 'cycle', 'Schutzlauf ausgeführt. Rückfragen und aktive Vorgänge wurden geprüft.', at);
    }
    return due.length === limit;
  });
}

export function scheduleDueFollowups(
  at = now(),
  after: { id: string; due: string } | null = null,
): { id: string; due: string } | null {
  const timestamp = Date.parse(at);
  const legacyExpiry = Date.parse(process.env.PRIVACY_PILOT_VALID_UNTIL ?? '') || 0;
  const limit = 50;
  return transaction(() => {
    const cases = db
      .prepare(
        `
      SELECT c.*,s.profile FROM cases c JOIN spaces s ON s.id=c.space
      LEFT JOIN effective_pilot_scopes p ON p.space=s.id
      WHERE c.due<=? AND (c.due,c.id)>(?,?) AND c.status IN ${awaitingReplySql}
        AND s.demo=0 AND s.paused=0 AND s.mandate IS NOT NULL
        ${production ? "AND s.mode='live'" : ''}
        AND NOT ${pendingMailReply}
        AND (s.mode<>'live' OR ((CASE WHEN p.space IS NULL THEN ? ELSE p.valid_until END)>? AND EXISTS (
          SELECT 1 FROM authorizations a WHERE a.space=s.id)))
        AND (s.mode<>'gmail' OR EXISTS (
          SELECT 1 FROM gmail_connections g WHERE g.space=s.id AND g.grant_data IS NOT NULL))
        AND COALESCE(
          (SELECT o.stage='submitted' FROM office_tasks o WHERE o.case_id=c.id ORDER BY o.rowid DESC LIMIT 1),
          (SELECT j.stage='done' FROM jobs j WHERE j.case_id=c.id AND j.kind<>'recipient-followup' ORDER BY j.rowid DESC LIMIT 1),
          0
        )
      ORDER BY c.due,c.id LIMIT ?
    `,
      )
      .all(at, after?.due ?? '', after?.id ?? '', legacyExpiry, timestamp, limit) as
      (CaseSqlRow & { due: string; profile: string })[];
    for (const c of cases) {
      const broker = brokerById.get(c.broker);
      if (broker) followUp(c, broker, at, unseal<Profile>(c.profile));
    }
    const last = cases.length === limit ? cases.at(-1) : undefined;
    return last ? { id: last.id, due: last.due } : null;
  });
}

function followUp(c: CaseRecord, b: Broker, at: string, profile: Profile) {
  if (c.due && c.due > at) return;
  if (b.dispatch === 'assisted' && db.prepare('SELECT 1 FROM office_tasks WHERE case_id=?').get(c.id)) {
    officeFollowup(c, at);
    return;
  }
  const last = db.prepare(
    "SELECT id,kind,stage,mode,payload FROM jobs WHERE case_id=? AND kind<>'recipient-followup' ORDER BY rowid DESC LIMIT 1",
  ).get(c.id) as Pick<DeliveryJob, 'id' | 'kind' | 'stage' | 'mode' | 'payload'> | undefined;
  if (!last) {
    officeFollowup(c, at);
    return;
  }
  if (last.stage !== 'done') return;
  if (last.kind === 'followup') {
    const recent = db
      .prepare("SELECT at FROM events WHERE case_id=? AND kind='followup' ORDER BY id DESC LIMIT 1")
      .get(c.id) as Pick<EventRow, 'at'> | undefined;
    const reviewAt = recent ? nextMonth(recent.at) : null;
    if (reviewAt && reviewAt > at) {
      db.prepare('UPDATE cases SET due=? WHERE id=?').run(reviewAt, c.id);
      return;
    }
    setStatus(
      c,
      'review',
      'Nach der Nachfrage liegt kein abschließender Beleg vor. Der Dienst übernimmt die Prüfung.',
    );
    return;
  }
  const id = randomUUID(),
    payload = unseal<MailDraft>(last.payload);
  const personal = last.mode === 'gmail' ? authorizedPersonalRoute(c.space, profile, b.id) : null;
  if (!b.email || (last.mode === 'gmail' && !personal)) {
    setStatus(c, 'review', 'Der offizielle Kontaktweg hat sich seit deinem Auftrag geändert.');
    return;
  }
  const reminder: MailDraft = personal
    ? { ...personalMessage(personal, profile, c.id, last.id), to: b.email }
    : {
        to: b.email,
        subject: 'Follow-up regarding privacy request [' + c.id + ']',
        text: [
          'Dear Privacy Team,',
          '',
          'Please advise on the status of our existing request.',
          'Case reference: ' + c.id,
          'Original transmission: ' + last.id,
          'Transmission reference: ' + id,
          '',
          'Thank you.',
        ].join('\n'),
      };
  if (payload.attachments) reminder.attachments = payload.attachments;
  const scope = last.mode === 'live' ? brokerRequestProfile(c.space, b.id, profile) : null;
  if (scope?.primaryOnly) reminder.identifierKeys = identifierKeys(identifiersForBroker(b, scope.profile).values);
  else {
    if (payload.identifierKeys) reminder.identifierKeys = payload.identifierKeys;
    if (payload.targetedIdentifierKeys) reminder.targetedIdentifierKeys = payload.targetedIdentifierKeys;
  }
  if (last.mode === 'live') {
    const headers = threadingHeaders(last.id);
    if (headers) {
      reminder.headers = headers;
      reminder.subject = 'Re: ' + payload.subject;
    }
  }
  db.prepare("INSERT INTO jobs(id,case_id,mode,payload,kind) VALUES(?,?,?,?,'followup')").run(
    id,
    c.id,
    last.mode,
    seal(reminder),
  );
  log(c.space, c.id, 'followup', 'Nachfrage zum offenen Vorgang eingeplant.', at);
}

function validateProof(proof: unknown, eligible: (Broker | undefined)[]): asserts proof is { broker: string; content: string } | undefined {
  if (proof === undefined) return;
  if (
    !proof || typeof proof !== 'object' || !('broker' in proof) || !('content' in proof) ||
    typeof proof.broker !== 'string' || typeof proof.content !== 'string' ||
    !eligible.some((b) => b && b.id === proof.broker && b.dispatch === 'signed_mandate') ||
    !isAuthorizationPdf(proof.content)
  )
    problem('Bitte eine unterschriebene PDF bis 512 KB für den ausgewählten Anbieter wählen.');
}
export function supplement(space: string, input: { address?: unknown; workEmail?: unknown; proof?: unknown }) {
  transaction(() => {
    const s = own(space);
    if (!s?.profile || s.demo || !s.mandate || s.mode !== 'test')
      problem('Ergänzungen sind für aktive lokale Testprofile möglich.');
    const p = unseal<Profile>(s.profile),
      address = clean(input.address || '', 240);
    const cases = db.prepare('SELECT * FROM cases WHERE space=?').all(space) as CaseSqlRow[];
    const proof = input.proof || undefined;
    validateProof(
      proof,
      cases.map((c) => brokerById.get(c.broker)),
    );
    if (!address && !proof && !(input.workEmail === true && !p.workEmail))
      problem('Bitte eine zusätzliche Angabe auswählen.');
    if (address) p.address = address;
    if (input.workEmail === true) p.workEmail = true;
    db.prepare('UPDATE spaces SET profile=? WHERE id=?').run(seal(p), space);
    if (proof)
      db.prepare('INSERT OR REPLACE INTO documents(space,broker,pdf) VALUES(?,?,?)').run(
        space,
        proof.broker,
        seal(proof.content),
      );
    for (const c of cases.filter((c) => ['action', 'review'].includes(c.status))) {
      const b = brokerById.get(c.broker);
      if (!b || !['mandate', 'signed_mandate'].includes(b.dispatch) || !p.workEmail || !eu.includes(p.country))
        continue;
      if (
        b.dispatch === 'signed_mandate' &&
        !db.prepare('SELECT 1 FROM documents WHERE space=? AND broker=?').get(space, b.id)
      )
        continue;
      if (!db.prepare('SELECT 1 FROM jobs WHERE case_id=?').get(c.id)) planCase(space, p, b, 'test', c);
    }
    log(space, null, 'profile', 'Profilangaben ergänzt und offene E-Mail-Verfahren erneut geprüft.');
  });
}

function visibleMail(payload: string) {
  const { identifierKeys, targetedIdentifierKeys, recipientNoticeRequested, attachments, ...message } =
    unseal<MailDraft>(payload);
  return { ...message, ...(attachments ? { attachments: attachments.map(({ filename }) => ({ filename })) } : {}) };
}

export function exportSpace(space: string) {
  const { demo, mode, profile, mandate, nextRun, intervalMonths, paused, cases, events } = snapshot(space);
  const jobs = db
    .prepare(
      `SELECT j.id,j.case_id,j.kind,j.stage,j.payload,p.copies_removed_at AS copiesRemovedAt
       FROM jobs j JOIN cases c ON c.id=j.case_id LEFT JOIN provider_receipts p ON p.job=j.id
    WHERE c.space=? ORDER BY j.rowid`,
    )
    .all(space) as ExportMailRow[];
  const messages = jobs.map(({ payload, copiesRemovedAt, ...job }) => {
    const message = visibleMail(payload);
    return { ...job, ...(copiesRemovedAt ? { copiesRemovedAt } : {}), message };
  });
  const documentRows = db
    .prepare('SELECT broker,pdf FROM documents WHERE space=?')
    .all(space) as (DocumentRow & { broker: string })[];
  const documents = documentRows.map(
    (d) => ({ broker: d.broker, mime: 'application/pdf', encoding: 'base64', content: unseal<string>(d.pdf) }),
  );
  const authorization = storedAuthorization(space);
  return {
    exportedAt: now(),
    demo,
    mode,
    profile,
    mandate,
    authorization,
    profileData: profileValues(space),
    nextRun,
    intervalMonths,
    paused,
    cases: cases.map((c) => {
      const broker = brokerById.get(c.broker);
      const scope = mode === 'live' && profile && broker ? brokerRequestProfile(space, broker.id, profile) : null;
      return {
        ...c,
        brokerName: broker?.name || c.broker,
        ...(c.status === 'suppressed' ? { suppression: suppressionDetails(c.id) } : {}),
        previousSuppressions: pastSuppressions(c.id),
        recipientHistory: recipientHistory(c.id),
        identifierCoverage: scope && broker ? identifierCoverage(c, broker, scope.profile, !!mandate && !paused)
          : demo ? demoIdentifierCoverage(c) : [],
      };
    }),
    events,
    messages,
    documents,
  };
}

export function renewPilot(
  space: string,
  input: { consent?: unknown; pilotCode?: unknown; proof?: unknown },
  actor: 'account' | 'service' = 'account',
) {
  const fromService = actor === 'service';
  if (!fromService && input.consent !== true) problem('Bitte bestätige die Verlängerung des Schutzauftrags.');
  transaction(() => {
    const s = own(space);
    if (s?.mode !== 'live' || !s.mandate || !s.profile)
      problem('Verlängerung ist für einen bestehenden Pilotauftrag möglich.', 409);
    const cases = db.prepare('SELECT * FROM cases WHERE space=?').all(space) as CaseSqlRow[];
    if (fromService) {
      const signed = storedAuthorization(space);
      if (
        !signed || signed.version < 2 ||
        signed.agent !== authorizationTerms('live')?.agent ||
        signed.brokers.length !== cases.length ||
        cases.some(({ broker }) => !signed.brokers.includes(broker))
      )
        problem(
          'Für die Verlängerung durch den Dienst wird eine passende fortlaufende Vollmacht benötigt.',
          409,
        );
    }
    const proof = input.proof || undefined;
    validateProof(proof, cases.map((c) => brokerById.get(c.broker)).filter(Boolean));
    const profile = unseal<Profile>(s.profile);
    consumePilotRenewal(space, profile, { pilotCode: input.pilotCode, proof }, (broker) => {
      if (proof?.broker === broker) return proof.content;
      const doc = db.prepare('SELECT pdf FROM documents WHERE space=? AND broker=?').get(space, broker) as
        { pdf: string } | undefined;
      return doc ? unseal<string>(doc.pdf) : null;
    });
    if (proof)
      db.prepare('INSERT OR REPLACE INTO documents(space,broker,pdf) VALUES(?,?,?)').run(
        space,
        proof.broker,
        seal(proof.content),
      );
    db.prepare('UPDATE spaces SET mandate=?,next_run=COALESCE(next_run,?) WHERE id=?').run(
      Date.now(),
      now(),
      space,
    );
    for (const c of cases) {
      const last = db
        .prepare(`
          SELECT kind,stage,
            EXISTS(SELECT 1 FROM provider_receipts r WHERE r.job=j.id) OR EXISTS(
              SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL
            ) AS attempted
          FROM jobs j WHERE case_id=? AND kind<>'recipient-followup' ORDER BY rowid DESC LIMIT 1
        `)
        .get(c.id) as (Pick<DeliveryJob, 'stage' | 'kind'> & { attempted: number }) | undefined;
      const broker = brokerById.get(c.broker);
      if (broker && last?.stage === 'scope_blocked' && c.status === 'review' && last.kind === 'initial' && !last.attempted)
        planCase(space, profile, broker, 'live', c);
    }
    log(
      space,
      null,
      'profile',
      'Pilotmandat verlängert. Empfänger und bisherige Vorgänge bleiben dem Arbeitsbereich zugeordnet.',
    );
  });
}

export function renewPilotByService(pilotCode: unknown) {
  const space = pilotRenewalSpace(pilotCode);
  if (!space) problem('Ein gültiger Verlängerungscode wird benötigt.', 403);
  renewPilot(space, { pilotCode }, 'service');
}
