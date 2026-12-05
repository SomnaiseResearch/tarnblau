import { drpConfigured, drpTarget } from './drp-wire.ts';
import { brokerSender, dispatchGatewayConfig, remoteBrokerDelivery } from './dispatch-config.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { authorizationAttachment, authorizationTerms, isAuthorizationPdf, storedAuthorization } from './authorization.ts';
import { canAutomateOfficeMail } from './office-mail-policy.ts';
import { identifiersForBroker, professionalAddress } from './identifiers.ts';
import { withProfileData } from './profile-data.ts';
import {
  brokerById,
  countries,
  db,
  digest,
  eu,
  matches,
  privateIndex,
  seal,
  setStatus,
  transaction,
  unseal,
} from './store.ts';

export function pilotError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const proofPattern = /^[a-f0-9]{64}$/;
const identityOf = (email) => privateIndex('pilot email v1', email);
function routeDigest(broker) {
  const descriptor = [broker.email, broker.route, broker.dispatch, [...broker.identifiers].sort()];
  if (broker.dispatch === 'assisted') descriptor.push(broker.url, broker.agentPolicy, broker.regions);
  if (broker.suppression) descriptor.push(broker.suppression);
  if (broker.requestScope) descriptor.push(broker.requestScope);
  if (broker.requestSubject) descriptor.push(broker.requestSubject);
  return digest(JSON.stringify(descriptor));
}

export const pilotTransportReady = () =>
  !!(brokerSender() && (
    (process.env.PRIVACY_DEPLOYMENT === 'production' && process.env.PRIVACY_DISPATCH_ENABLED === '1') ||
    (remoteBrokerDelivery() ? dispatchGatewayConfig() : process.env.RESEND_API_KEY)
  ));

export const officeEnabled = () => process.env.PRIVACY_OFFICE_ENABLED === '1';
export const pilotEnrollmentReady = () =>
  !!authorizationTerms('live') && (pilotTransportReady() || officeEnabled() || drpConfigured());

function automaticPolicy(at) {
  const row = db
    .prepare('SELECT valid_until,document FROM automatic_policy WHERE id=1 AND valid_until>?')
    .get(at);
  if (!row) return null;
  const policy = unseal(row.document);
  return policy.agent === authorizationTerms('live')?.agent
    ? { ...policy, revision: policy.revision ?? digest(row.document), validUntil: row.valid_until }
    : null;
}

function approvedRoute(broker, country, channel) {
  if (!broker || !matches(broker, country)) return null;
  if (channel === 'drp') {
    const target = drpTarget(broker, country);
    return target
      ? { id: broker.id, channel, fingerprint: target.fingerprint, identifiers: target.fields }
      : null;
  }
  if (channel === 'office' && broker.dispatch === 'assisted' && broker.url)
    return { id: broker.id, channel, fingerprint: routeDigest(broker), identifiers: broker.identifiers };
  if (
    channel === 'email' &&
    eu.includes(country) &&
    broker.route === 'email' &&
    broker.email &&
    ['mandate', 'signed_mandate'].includes(broker.dispatch) &&
    broker.identifiers.every((field) => ['name', 'email', 'workEmail'].includes(field))
  )
    return {
      id: broker.id,
      channel,
      fingerprint: routeDigest(broker),
      identifiers: broker.identifiers,
      ...(broker.dispatch === 'signed_mandate' ? { inlineMandate: true } : {}),
    };
  return null;
}

function routeAvailable(route, country) {
  const broker = brokerById.get(route.id);
  const valid = approvedRoute(broker, country, route.channel);
  if (!valid || valid.fingerprint !== route.fingerprint) return false;
  if (route.postalAddressEvidence !== undefined &&
    !canAutomateOfficeMail(broker, country, route.postalAddressEvidence)) return false;
  if (route.channel === 'email') return pilotTransportReady();
  return route.channel === 'office' ? officeEnabled() : drpConfigured();
}

function fitsContinuingAuthorization(broker, country, route) {
  return eu.includes(country) && ['Geschäftskontakte', 'Adresshandel'].includes(broker?.category) &&
    (route.channel === 'email' || (route.channel === 'office' && route.autoSubmit === 'email')) &&
    canAutomateOfficeMail(broker, country);
}

function primaryIdentity({ name, email, workEmail, country }) {
  return { name, email, workEmail, country };
}

export function brokerRequestProfile(space, brokerId, profile) {
  const saved = db.prepare(`
    SELECT p.scope FROM pilot_scopes p JOIN automatic_coverage a ON a.space=p.space WHERE p.space=?
  `).get(space);
  const primaryOnly = !!(saved && unseal(saved.scope).routes.some(
    ({ id, coveredBy }) => id === brokerId && coveredBy,
  ));
  return { profile: primaryOnly ? primaryIdentity(profile) : withProfileData(space, profile), primaryOnly };
}

export function publishAutomaticPolicy(input, at = Date.now()) {
  const agent = authorizationTerms('live')?.agent;
  const validUntil = typeof input.validUntil === 'string' ? Date.parse(input.validUntil) : NaN;
  if (!agent || !Number.isFinite(validUntil) || validUntil <= at || !Array.isArray(input.routes))
    throw pilotError(
      'Eine Vertretungsorganisation, ein künftiges Freigabeende und die geprüften Wege werden benötigt.',
    );
  const routes = input.routes.flatMap((entry) => {
    const {
      broker, channel, countries, evidence, acceptsOnlineMandate, autoSubmit, futureCoverage,
      postalAddressEvidence, acceptsServiceReply,
    } = entry || {};
    if (
      !Array.isArray(countries) ||
      !countries.length ||
      typeof evidence !== 'string' ||
      !evidence.trim() ||
      evidence.length > 600 ||
      /[\x00-\x1f\x7f]/.test(evidence)
    )
      throw pilotError('Für jeden Weg werden Länder und ein Beleg zur Vertretung benötigt.');
    return countries.map((country) => {
      const provider = brokerById.get(broker);
      const approval = approvedRoute(provider, country, channel);
      if (!approval) throw pilotError('Ein Empfänger oder Vertretungsweg passt nicht zum ausgewählten Land.');
      if (autoSubmit !== undefined && (
        autoSubmit !== 'email' || channel !== 'office' ||
        !canAutomateOfficeMail(provider, country, postalAddressEvidence)
      )) throw pilotError('Dieser Weg ist für die automatische E-Mail-Einreichung nicht geeignet.');
      if (postalAddressEvidence !== undefined && (autoSubmit !== 'email' || acceptsServiceReply !== true))
        throw pilotError('Für Anschriften muss der Anbieter Antworten an den Dienst ausdrücklich akzeptieren.');
      if (futureCoverage === true && !fitsContinuingAuthorization(provider, country, { channel, autoSubmit }))
        throw pilotError('Dieser Weg passt nicht zur fortlaufenden Vollmacht.');
      if ((approval.inlineMandate || autoSubmit === 'email' || futureCoverage === true) && acceptsOnlineMandate !== true)
        throw pilotError('Die Annahme der Online-Vollmacht muss für diesen Weg ausdrücklich bestätigt sein.');
      return {
        ...approval,
        country,
        evidence: evidence.trim(),
        ...(autoSubmit ? { autoSubmit } : {}),
        ...(postalAddressEvidence !== undefined ? { postalAddressEvidence } : {}),
        ...(futureCoverage === true ? { futureCoverage: true } : {}),
      };
    });
  });
  if (new Set(routes.map(({ id, country }) => id + ':' + country)).size !== routes.length)
    throw pilotError('Pro Anbieter und Wohnsitz ist genau ein Weg zulässig.');
  transaction(() => {
    db.prepare(
      `
      INSERT INTO automatic_policy(id,valid_until,document) VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET valid_until=excluded.valid_until,document=excluded.document
    `,
    ).run(validUntil, seal({ agent, routes, revision: randomUUID() }));
    db.prepare(
      `
      UPDATE spaces SET next_run=? WHERE mandate IS NOT NULL AND next_run IS NULL AND EXISTS (
        SELECT 1 FROM automatic_scopes a WHERE a.space=spaces.id)
    `,
    ).run(new Date(at).toISOString());
  });
  return { routes: routes.length, validUntil };
}

export function availableAutomaticRoutes(at = Date.now()) {
  return (automaticPolicy(at)?.routes ?? [])
    .filter((route) => routeAvailable(route, route.country))
    .map(({ id, country, channel, identifiers }) => ({ id, country, channel, identifiers }));
}

export function automaticScopeRoute(scope, broker, at, space, policy = automaticPolicy(at)) {
  const pinned = scope.routes.find(({ id }) => id === broker.id);
  if (!policy || scope.agent !== policy.agent || !pinned) return null;
  if (!verifiedAutomaticEmail(space, scope.email)) return null;
  const route = policy.routes.find(
    (r) =>
      r.id === broker.id &&
      r.country === scope.country &&
      r.channel === pinned.channel &&
      r.fingerprint === pinned.fingerprint,
  );
  if (!route || !routeAvailable(route, scope.country)) return null;
  if (pinned.coveredBy && (!route.futureCoverage || !fitsContinuingAuthorization(broker, scope.country, route)))
    return null;
  return route;
}

function verifiedAutomaticEmail(space, expected) {
  const account = db.prepare(`
    SELECT a.email FROM accounts a JOIN account_email_verifications v ON v.account=a.id WHERE a.space=?
  `).get(space);
  return !!account && unseal(account.email) === expected;
}
const heldInitialMail = "stage='scope_blocked' AND mode='live' AND kind='initial'";
const sweepState = db.prepare('SELECT * FROM automatic_mail_sweep WHERE id=1 AND revision=?');
const sweepUpperBound = db.prepare(`SELECT MAX(rowid) AS last FROM jobs WHERE ${heldInitialMail}`);
const sweepPage = db.prepare(`
  SELECT rowid AS sequence,id FROM jobs WHERE ${heldInitialMail} AND rowid>? AND rowid<=?
  ORDER BY rowid LIMIT ?
`);
const heldDraft = db.prepare(`
  SELECT c.id,c.space,c.broker,s.profile,p.scope,j.id AS job,j.payload FROM jobs j
  JOIN cases c ON c.id=j.case_id JOIN spaces s ON s.id=c.space
  JOIN automatic_scopes a ON a.space=s.id JOIN pilot_scopes p ON p.space=a.space
  WHERE j.id=? AND c.status='review' AND s.mandate IS NOT NULL AND s.paused=0 AND s.mode='live' AND j.lease IS NULL
    AND j.rowid=(SELECT x.rowid FROM jobs x WHERE x.case_id=c.id
      AND x.kind<>'recipient-followup' ORDER BY x.rowid DESC LIMIT 1)
    AND NOT EXISTS (SELECT 1 FROM office_outbox o WHERE o.job=j.id)
    AND NOT EXISTS (SELECT 1 FROM provider_receipts r WHERE r.job=j.id)
    AND NOT EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL)
    AND (NOT EXISTS (SELECT 1 FROM broker_delivery_envelopes e WHERE e.job=j.id)
      OR EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id))
`);
const storeSweep = db.prepare(`
  INSERT INTO automatic_mail_sweep(id,revision,after_job,through_job,next_scan) VALUES(1,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,after_job=excluded.after_job,
    through_job=excluded.through_job,next_scan=excluded.next_scan
`);

export function scheduleAutomaticMail(at = Date.now()) {
  if (!pilotTransportReady()) return false;
  const active = automaticPolicy(at);
  if (!active?.routes.some(({ channel }) => channel === 'email') ||
    sweepState.get(active.revision)?.next_scan > at) return false;
  return transaction(() => {
    const policy = automaticPolicy(at);
    if (!policy?.routes.some(({ channel }) => channel === 'email')) return false;
    const progress = sweepState.get(policy.revision);
    if (progress?.next_scan > at) return false;
    const through = progress?.through_job ?? sweepUpperBound.get().last ?? 0;
    const limit = 50;
    const page = sweepPage.all(progress?.after_job ?? 0, through, limit);
    const permitted = new Set(policy.routes.filter(({ channel }) => channel === 'email').map(({ id }) => id));
    const stamp = new Date(at).toISOString();
    for (const { id } of page) {
      const current = heldDraft.get(id);
      if (!current || !permitted.has(current.broker)) continue;
      const broker = brokerById.get(current.broker);
      const signed = authorizationAttachment(current.space, current.broker);
      if (!broker || !signed) continue;
      const scope = unseal(current.scope);
      if (!scope.automatic) continue;
      const payload = unseal(current.payload);
      const { profile } = brokerRequestProfile(current.space, broker.id, unseal(current.profile));
      if (payload.to !== broker.email || !matchesScope(
        scope, profile, broker, payload.attachments?.[0]?.content ?? signed.content, at, false, current.space, policy,
      )) continue;
      db.prepare("UPDATE jobs SET stage='waiting',tries=0,first_attempt=NULL,next_at=0 WHERE id=?").run(id);
      setStatus(current, 'queued', 'Der Dienst hat den Versandweg erneut freigegeben.', stamp);
    }
    const more = page.length === limit && page.at(-1).sequence < through;
    // Repeat completed sweeps later for newly held drafts and profiles that were paused.
    if (more) storeSweep.run(policy.revision, page.at(-1).sequence, through, 0);
    else storeSweep.run(policy.revision, 0, null, at + 120000);
    return more;
  });
}

// Called with the verified session from the API, inside the profile transaction.
export function consumeAutomaticEnrollment(space, profile, brokers, account, authorization, at = Date.now()) {
  const stored =
    account &&
    db
      .prepare(
        `
    SELECT a.email FROM accounts a JOIN account_email_verifications v ON v.account=a.id
    JOIN account_sessions x ON x.account=a.id
    WHERE a.id=? AND a.space=? AND x.token_hash=? AND x.expires>?
  `,
      )
      .get(account.id, space, account.sessionHash, at);
  if (!stored || unseal(stored.email) !== profile.email)
    throw pilotError('Für den automatischen Start wird die bestätigte Konto-E-Mail benötigt.', 403);
  const policy = automaticPolicy(at);
  if (!policy) throw pilotError('Der Versand durch den Dienst ist derzeit nicht freigegeben.', 409);
  const routes = brokers.map((broker) => {
    const approved = policy.routes.find(({ id, country }) => id === broker.id && country === profile.country);
    if (!approved || !routeAvailable(approved, profile.country))
      throw pilotError(
        'Mindestens ein ausgewählter Anbieter ist für diesen Wohnsitz nicht freigegeben.',
        409,
      );
    const { id, channel, fingerprint, inlineMandate } = approved;
    if (channel === 'email' && broker.identifiers.includes('workEmail') && !professionalAddress(profile))
      throw pilotError('Für diese Anbieter wird eine bestätigte berufliche E-Mail-Adresse benötigt.');
    return { id, channel, fingerprint, ...(inlineMandate ? { inlineMandate: true } : {}) };
  });
  const identity = identityOf(profile.email);
  if (db.prepare('SELECT 1 FROM pilot_scopes WHERE identity=?').get(identity))
    throw pilotError('Für diese Adresse ist bereits ein Schutzauftrag vorhanden.', 409);
  const { name, email, country } = profile;
  const scope = { name, email, country, routes, automatic: true, agent: policy.agent };
  if (authorization?.coverageCountry === country) {
    const chosen = new Set(brokers.map(({ id }) => id));
    scope.coverage = {
      authorization: authorization.id,
      excluded: policy.routes.filter((route) => route.country === country && !chosen.has(route.id))
        .map(({ id }) => id),
    };
  }
  db.prepare('INSERT INTO pilot_scopes(space,identity,valid_until,scope) VALUES(?,?,?,?)').run(
    space,
    identity,
    policy.validUntil,
    seal(scope),
  );
  db.prepare('INSERT INTO automatic_scopes(space) VALUES(?)').run(space);
  if (scope.coverage)
    db.prepare('INSERT INTO automatic_coverage(space,enabled) VALUES(?,1)').run(space);
}

// Called in the same transaction that plans the cases for the returned providers.
export function expandAutomaticCoverage(at) {
  if (!pilotTransportReady()) return { expanded: [], more: false };
  const policy = automaticPolicy(at);
  if (!policy?.routes.some((route) => route.futureCoverage)) return { expanded: [], more: false };
  const revision = policy.revision + (officeEnabled() ? ':office' : ':mail');
  const limit = 20;
  const due = db.prepare(`
    SELECT s.id,s.profile,p.scope FROM automatic_coverage a JOIN spaces s ON s.id=a.space
    JOIN pilot_scopes p ON p.space=s.id
    WHERE a.enabled=1 AND a.checked_policy IS NOT ? AND s.paused=0 AND s.mandate IS NOT NULL AND s.mode='live'
    ORDER BY a.space LIMIT ?
  `).all(revision, limit);
  const expanded = [];
  for (const row of due) {
    const { id: space } = row;
    db.prepare('UPDATE automatic_coverage SET checked_policy=? WHERE space=?').run(revision, space);
    const scope = unseal(row.scope);
    const profile = primaryIdentity(unseal(row.profile));
    const authorization = storedAuthorization(space);
    if (
      !scope.automatic || !scope.coverage || !authorization ||
      scope.coverage.authorization !== authorization.id || authorization.coverageCountry !== scope.country ||
      scope.agent !== authorization.agent || scope.agent !== policy.agent ||
      profile.country !== scope.country || profile.name !== scope.name || profile.email !== scope.email ||
      !verifiedAutomaticEmail(space, profile.email)
    ) continue;
    const existing = new Set([
      ...scope.coverage.excluded,
      ...scope.routes.map(({ id }) => id),
      ...db.prepare('SELECT broker FROM cases WHERE space=?').all(space).map(({ broker }) => broker),
    ]);
    const additions = [];
    for (const route of policy.routes) {
      if (route.country !== scope.country || !route.futureCoverage || existing.has(route.id)) continue;
      const broker = brokerById.get(route.id);
      if (
        !fitsContinuingAuthorization(broker, scope.country, route) || !routeAvailable(route, scope.country) ||
        identifiersForBroker(broker, profile).missing.length
      ) continue;
      const { id, channel, fingerprint, inlineMandate } = route;
      scope.routes.push({ id, channel, fingerprint, inlineMandate, coveredBy: authorization.id });
      additions.push(broker);
    }
    if (additions.length) {
      db.prepare('UPDATE pilot_scopes SET scope=? WHERE space=?').run(seal(scope), space);
      expanded.push({ space, profile, additions });
    }
  }
  return { expanded, more: due.length === limit };
}

export function makePilotInvite(input, at = Date.now()) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const country = input.country;
  const validUntil = Date.parse(input.validUntil);
  if (
    !name ||
    name.length > 120 ||
    /[\x00-\x1f\x7f]/.test(name) ||
    email.length > 200 ||
    !emailPattern.test(email) ||
    !countries.includes(country) ||
    typeof input.validUntil !== 'string' ||
    !Number.isFinite(validUntil) ||
    validUntil <= at
  )
    throw pilotError(
      'Geprüfter Name, E-Mail, unterstützter Wohnsitz und künftiges Mandatsende werden benötigt.',
    );
  if (
    !Array.isArray(input.brokers) ||
    !input.brokers.length ||
    new Set(input.brokers).size !== input.brokers.length
  )
    throw pilotError('Gib die eindeutigen Broker-IDs der geprüften Versandwege an.');
  const drpIds = input.drp ?? [];
  if (
    !Array.isArray(drpIds) ||
    new Set(drpIds).size !== drpIds.length ||
    drpIds.some((id) => !input.brokers.includes(id))
  )
    throw pilotError('Wähle für den Partnerweg zugelassene Empfänger aus dem Auftrag.');
  const inlineIds = input.inlineMandateBrokers ?? [];
  if (
    !Array.isArray(inlineIds) ||
    new Set(inlineIds).size !== inlineIds.length ||
    inlineIds.some(
      (id) =>
        !input.brokers.includes(id) ||
        drpIds.includes(id) ||
        brokerById.get(id)?.dispatch !== 'signed_mandate',
    )
  )
    throw pilotError('Gib nur geprüfte signaturpflichtige E-Mail-Wege für die Online-Vollmacht an.');
  const reviewedMandates = input.reviewedMandates ?? {};
  if (typeof reviewedMandates !== 'object' || Array.isArray(reviewedMandates))
    throw pilotError('Geprüfte Dokumente müssen der jeweiligen Broker-ID zugeordnet sein.');
  for (const [id, content] of Object.entries(reviewedMandates)) {
    if (
      !input.brokers.includes(id) ||
      brokerById.get(id)?.dispatch !== 'signed_mandate' ||
      inlineIds.includes(id) ||
      drpIds.includes(id) ||
      !isAuthorizationPdf(content)
    )
      throw pilotError('Für geprüfte Zusatzdokumente wird eine passende PDF und Broker-ID benötigt.');
  }
  const routes = input.brokers.map((id) => {
    const broker = brokerById.get(id);
    if (drpIds.includes(id)) {
      const target = drpTarget(broker, country);
      if (!target)
        throw pilotError('Der Partnerweg ist für diesen Empfänger und Wohnsitz nicht eingerichtet.');
      return { id, channel: 'drp', fingerprint: target.fingerprint };
    }
    if (
      !broker ||
      !matches(broker, country) ||
      (!(
        broker.route === 'email' &&
        eu.includes(country) &&
        broker.email &&
        ['mandate', 'signed_mandate'].includes(broker.dispatch)
      ) &&
        !(input.assisted === true && broker.dispatch === 'assisted' && broker.url))
    )
      throw pilotError('Mindestens ein Empfänger hat für diesen Wohnsitz keinen freigegebenen E-Mail-Weg.');
    const prepared = reviewedMandates[id];
    const documentHash = prepared
      ? digest(Buffer.from(prepared, 'base64'))
      : (input.documentHashes?.[id] ?? null);
    if (prepared && input.documentHashes?.[id] && documentHash !== input.documentHashes[id])
      throw pilotError('Geprüftes Dokument und Prüfabdruck stimmen nicht überein.');
    const inlineMandate = inlineIds.includes(id);
    if (broker.dispatch === 'signed_mandate' && !inlineMandate && !proofPattern.test(documentHash || ''))
      throw pilotError(
        'Für einen signaturpflichtigen Empfänger wird der Prüfabdruck der unterschriebenen PDF benötigt.',
      );
    return {
      id,
      fingerprint: routeDigest(broker),
      documentHash,
      ...(inlineMandate ? { inlineMandate } : {}),
    };
  });
  const token = randomBytes(32).toString('base64url');
  const identity = identityOf(email);
  const scope = { name, email, country, validUntil, routes, reviewedMandates };
  const expires = Math.min(at + 48 * 3600000, validUntil);
  transaction(() => {
    db.prepare('DELETE FROM pilot_invites WHERE expires<=?').run(at);
    const existing = db
      .prepare('SELECT space,scope,valid_until FROM effective_pilot_scopes WHERE identity=?')
      .get(identity);
    if (input.renew === true) {
      if (!existing || validUntil <= existing.valid_until)
        throw pilotError(
          'Die Verlängerung benötigt einen bestehenden Pilotauftrag und ein späteres Ende.',
          409,
        );
      const original = unseal(existing.scope);
      if (original.automatic)
        throw pilotError(
          'Für dieses Schutzprofil erneuert der Dienst den Versandweg über die allgemeinen Freigaben.',
          409,
        );
      if (
        original.name !== name ||
        original.country !== country ||
        original.routes.length !== routes.length ||
        routes.some(
          (route) =>
            !original.routes.some(
              (old) =>
                old.id === route.id &&
                old.channel === route.channel &&
                (old.channel !== 'drp' || old.fingerprint === route.fingerprint),
            ),
        )
      )
        throw pilotError('Die Verlängerung muss dieselbe Person und dieselben Empfänger betreffen.', 409);
      scope.renewSpace = existing.space;
    } else if (existing) {
      throw pilotError('Für diese Adresse ist bereits ein Pilotarbeitsbereich vorhanden.', 409);
    }
    db.prepare('DELETE FROM pilot_invites WHERE identity=?').run(identity);
    db.prepare('INSERT INTO pilot_invites(token_hash,expires,identity,scope) VALUES(?,?,?,?)').run(
      digest(token),
      expires,
      identity,
      seal(scope),
    );
  });
  return { token, expires };
}

function findInvite(code, at = Date.now()) {
  if (typeof code !== 'string' || !tokenPattern.test(code)) return null;
  const tokenHash = digest(code);
  const row = db
    .prepare('SELECT identity,scope FROM pilot_invites WHERE token_hash=? AND expires>?')
    .get(tokenHash, at);
  return row ? { tokenHash, identity: row.identity, scope: unseal(row.scope) } : null;
}
export function pilotRenewalSpace(code) {
  return findInvite(code)?.scope.renewSpace ?? null;
}

export function previewPilotInvite(code: unknown, renewSpace: string | null = null) {
  if (!pilotEnrollmentReady()) throw pilotError('Der Pilotversand ist derzeit nicht eingerichtet.', 409);
  const invitation = findInvite(code);
  if (!invitation || (invitation.scope.renewSpace ?? null) !== renewSpace)
    throw pilotError('Ein gültiger persönlicher Pilotcode wird benötigt.', 403);
  const { country, routes, validUntil, reviewedMandates } = invitation.scope;
  const currentRoutes = routes.filter((route) => {
    const broker = brokerById.get(route.id);
    return (
      broker &&
      (route.channel === 'drp' ? drpTarget(broker, country)?.fingerprint : routeDigest(broker)) ===
        route.fingerprint
    );
  });
  if (!currentRoutes.length || (renewSpace && currentRoutes.length !== routes.length))
    throw pilotError('Die freigegebenen Versandwege haben sich geändert.', 409);
  const drpBrokers = currentRoutes.filter((route) => route.channel === 'drp').map(({ id }) => id);
  const inlineMandateBrokers = currentRoutes.filter(({ inlineMandate }) => inlineMandate).map(({ id }) => id);
  const reviewedMandateBrokers = currentRoutes.filter(({ id }) => reviewedMandates?.[id]).map(({ id }) => id);
  return {
    country,
    brokers: currentRoutes.map(({ id }) => id),
    validUntil,
    ...(drpBrokers.length ? { drpBrokers } : {}),
    ...(inlineMandateBrokers.length ? { inlineMandateBrokers } : {}),
    ...(reviewedMandateBrokers.length ? { reviewedMandateBrokers } : {}),
  };
}

function matchesScope(scope, profile, broker, attachment, at, includeAssisted = false, space = null, policy) {
  if (
    (!scope.automatic && scope.validUntil <= at) ||
    profile.email !== scope.email ||
    profile.name !== scope.name ||
    profile.country !== scope.country ||
    !matches(broker, profile.country)
  )
    return false;
  const route = scope.automatic
    ? automaticScopeRoute(scope, broker, at, space, policy)
    : scope.routes.find(({ id }) => id === broker.id);
  if (!route) return false;
  if (route.channel === 'drp')
    return includeAssisted === true && drpTarget(broker, profile.country)?.fingerprint === route.fingerprint;
  if (route.fingerprint !== routeDigest(broker)) return false;
  if (broker.dispatch === 'assisted') return includeAssisted;
  if (broker.identifiers.includes('workEmail') && !professionalAddress(profile)) return false;
  if (broker.dispatch === 'mandate') return true;
  return (
    broker.dispatch === 'signed_mandate' &&
    typeof attachment === 'string' &&
    (route.inlineMandate
      ? !!space && authorizationAttachment(space, broker.id)?.content === attachment
      : digest(Buffer.from(attachment, 'base64')) === route.documentHash)
  );
}

function legacyBrokerIds() {
  return String(process.env.PRIVACY_PILOT_BROKERS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}
function legacyAllows(profile, broker, attachment, at) {
  return (
    eu.includes(profile.country) &&
    profile.workEmail &&
    profile.email === process.env.PRIVACY_PILOT_EMAIL?.trim().toLowerCase() &&
    profile.name === process.env.PRIVACY_PILOT_NAME &&
    Date.parse(process.env.PRIVACY_PILOT_VALID_UNTIL) > at &&
    legacyBrokerIds().includes(broker.id) &&
    (broker.dispatch === 'mandate' ||
      (broker.dispatch === 'signed_mandate' &&
        typeof attachment === 'string' &&
        digest(Buffer.from(attachment, 'base64')) === process.env.PRIVACY_PILOT_DOCUMENT_SHA256))
  );
}
export function legacyPilotBrokers() {
  return pilotTransportReady() &&
    process.env.PRIVACY_PILOT_EMAIL &&
    process.env.PRIVACY_PILOT_NAME &&
    Date.parse(process.env.PRIVACY_PILOT_VALID_UNTIL) > Date.now()
    ? legacyBrokerIds()
    : [];
}

// Called within the same transaction that creates the participant's profile and jobs.
export function consumePilotInvite(space, profile, code, brokers, proof, at = Date.now()) {
  const invitation = findInvite(code, at);
  if (
    !pilotEnrollmentReady() ||
    brokers.some((b) => {
      const route = invitation?.scope.routes.find((r) => r.id === b.id);
      if (route?.channel === 'drp') return !drpConfigured();
      return b.dispatch === 'assisted' ? !officeEnabled() : !pilotTransportReady();
    })
  )
    throw pilotError('Für diesen Auftrag ist kein freigegebener Versand durch den Dienst eingerichtet.');
  const attachment = (broker) =>
    proof?.broker === broker.id
      ? proof.content
      : (invitation?.scope.reviewedMandates?.[broker.id] ??
        authorizationAttachment(space, broker.id)?.content);
  if (!invitation) {
    if (
      typeof code !== 'string' ||
      code.length > 100 ||
      !brokers.every((broker) => legacyAllows(profile, broker, attachment(broker), at)) ||
      !db
        .prepare('DELETE FROM pilot_grants WHERE token_hash=? AND email_hash=? AND expires>?')
        .run(digest(code), digest(profile.email), at).changes
    )
      throw pilotError('Ein gültiger persönlicher Pilotcode wird benötigt.', 403);
    return;
  }
  const { identity, tokenHash, scope } = invitation;
  if (
    scope.renewSpace ||
    !brokers.every((broker) => matchesScope(scope, profile, broker, attachment(broker), at, true, space))
  )
    throw pilotError('Profil oder Empfängerauswahl stimmt nicht mit der persönlichen Freigabe überein.', 403);
  if (db.prepare('SELECT 1 FROM pilot_scopes WHERE identity=?').get(identity))
    throw pilotError('Für diese Adresse ist bereits ein Pilotarbeitsbereich vorhanden.', 409);
  const selectedIds = new Set(brokers.map(({ id }) => id));
  const { reviewedMandates, ...scopeWithoutDocuments } = scope;
  const approvedScope = {
    ...scopeWithoutDocuments,
    routes: scope.routes.filter(({ id }) => selectedIds.has(id)),
  };
  storeReviewedDocuments(space, approvedScope.routes, reviewedMandates, proof);
  db.prepare('INSERT INTO pilot_scopes(space,identity,valid_until,scope) VALUES(?,?,?,?)').run(
    space,
    identity,
    scope.validUntil,
    seal(approvedScope),
  );
  db.prepare('DELETE FROM pilot_invites WHERE token_hash=?').run(tokenHash);
}
function storeReviewedDocuments(space, routes, documents, proof) {
  const save = db.prepare('INSERT OR REPLACE INTO documents(space,broker,pdf) VALUES(?,?,?)');
  for (const { id } of routes) {
    if (documents?.[id] && id !== proof?.broker) save.run(space, id, seal(documents[id]));
  }
}

export function pilotAllows(space, profile, broker, attachment, at = Date.now()) {
  if (!pilotTransportReady()) return false;
  const entry = db.prepare('SELECT scope FROM pilot_scopes WHERE space=?').get(space);
  return entry
    ? matchesScope(unseal(entry.scope), profile, broker, attachment, at, false, space)
    : legacyAllows(profile, broker, attachment, at);
}
export function pilotExpiry(space: string, isLive: boolean): number | null {
  if (!isLive) return null;
  const entry = db.prepare('SELECT valid_until FROM effective_pilot_scopes WHERE space=?').get(space) as
    { valid_until: number } | undefined;
  return entry ? entry.valid_until : (Date.parse(process.env.PRIVACY_PILOT_VALID_UNTIL) || null);
}

// Called inside the profile transaction. The new document or the already approved copy must match.
export function consumePilotRenewal(space, profile, input, getDocument, at = Date.now()) {
  const invitation = findInvite(input.pilotCode, at);
  if (!pilotEnrollmentReady() || !invitation || invitation.scope.renewSpace !== space)
    throw pilotError('Ein gültiger Verlängerungscode für diesen Arbeitsbereich wird benötigt.', 403);
  const { scope, tokenHash, identity } = invitation;
  const entry = db
    .prepare('SELECT valid_until FROM effective_pilot_scopes WHERE space=? AND identity=?')
    .get(space, identity);
  if (!entry || scope.validUntil <= entry.valid_until)
    throw pilotError('Die Gültigkeit wurde bereits aktualisiert.', 409);
  for (const route of scope.routes) {
    const broker = brokerById.get(route.id);
    const attachment =
      input.proof?.broker === route.id
        ? input.proof.content
        : route.inlineMandate
          ? authorizationAttachment(space, route.id)?.content
          : (scope.reviewedMandates?.[route.id] ?? getDocument(route.id));
    if (!broker || !matchesScope(scope, profile, broker, attachment, at, true, space))
      throw pilotError(
        'Geprüfter Versandweg oder geprüfte Vollmacht stimmt nicht mit der Verlängerung überein.',
        403,
      );
  }
  storeReviewedDocuments(space, scope.routes, scope.reviewedMandates, input.proof);
  delete scope.reviewedMandates;
  delete scope.renewSpace;
  db.prepare('UPDATE pilot_scopes SET valid_until=?,scope=? WHERE space=?').run(
    scope.validUntil,
    seal(scope),
    space,
  );
  db.prepare('DELETE FROM pilot_invites WHERE token_hash=?').run(tokenHash);
}

export function officeScopeAllows(space, profile, broker, at = Date.now()) {
  const entry = db.prepare('SELECT scope FROM pilot_scopes WHERE space=?').get(space);
  if (!entry || broker?.dispatch !== 'assisted') return false;
  const scope = unseal(entry.scope);
  return (
    scope.routes.find((r) => r.id === broker.id)?.channel !== 'drp' &&
    matchesScope(scope, profile, broker, null, at, true, space)
  );
}

export function officeAutomationBrokers(at) {
  return [...new Set((automaticPolicy(at)?.routes ?? [])
    .filter((route) => route.channel === 'office' && route.autoSubmit === 'email').map(({ id }) => id))];
}

export function officeAutomationAllows(space, profile, broker, at = Date.now()) {
  if (!pilotTransportReady()) return false;
  const entry = db.prepare('SELECT scope FROM pilot_scopes WHERE space=?').get(space);
  if (!entry) return false;
  const scope = unseal(entry.scope);
  if (!scope.automatic || !matchesScope(scope, profile, broker, null, at, true, space)) return false;
  const route = automaticScopeRoute(scope, broker, at, space);
  return route?.autoSubmit === 'email' && canAutomateOfficeMail(broker, profile.country, route.postalAddressEvidence);
}
