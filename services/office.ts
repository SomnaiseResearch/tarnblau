import { randomBytes, randomUUID } from 'node:crypto';
import { headerEmail } from './personal.ts';
import { brokerById, db, digest, log, now, seal, setStatus, transaction, unseal } from './store.ts';
import {
  brokerRequestProfile, officeScopeAllows, officeEnabled, pilotTransportReady, officeAutomationAllows, officeAutomationBrokers,
} from './pilot.ts';
import { deviceEmailRoute, directoryPhoneRoute, officeMailRequest, privateEmailRoute } from './office-mail-policy.ts';
import { authorizationAttachment, hasDirectoryMandate } from './authorization.ts';
import { identifierLines, identifierKeys, withinIdentifierScope } from './identifiers.ts';
import { cancelUndeliveredIdentifierRound, identifiersForRound } from './identifier-rounds.ts';
import { matchesOfficeTarget, officeCycleEntries, officeCycleTargets, rememberOfficeCycle, stopOfficeCycle } from './office-targets.ts';
import { threadingHeaders } from './broker-mail-evidence.ts';
import { currentDirectorySubmission } from './broker-reply-queue.ts';
import { advanceAfterFollowup, initialReviewDeadline } from './followup-clock.ts';
import { suppressionRequest } from './case-outcomes.ts';
import { mayRequestRecipientNotice, recipientNoticeRequest, trackRecipientRequest } from './recipient-notices.ts';
import type { SQLOutputValue } from 'node:sqlite';
import type { Broker, CaseRecord, DeliveryJob, IdentifierField, IdentifierValues, MailDocument, MailDraft, Profile } from './engine-types.ts';

type CaseIdentity = Pick<CaseRecord, 'id' | 'space'>;
type OfficeTaskKind = 'initial' | 'followup';
type OfficeTask = { id: string; case_id: string; kind: OfficeTaskKind };
type IdentifierDraft = Pick<MailDraft, 'identifierKeys' | 'targetedIdentifierKeys'>;
type PreviousOfficeMail = {
  id: string;
  payload: Pick<MailDraft, 'to' | 'subject'> & IdentifierDraft;
  automatic: boolean;
};
const singleIdentifierOfficeMail = (broker: Broker) =>
  directoryPhoneRoute(broker) || privateEmailRoute(broker) || deviceEmailRoute(broker);

function reject(message: string): never {
  throw Object.assign(new Error(message), { status: 409 });
}

function isOfficeConflict(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error && error.status === 409;
}

function loadCase(caseId: string) {
  const row = db.prepare(
    `SELECT c.id,c.space,c.broker,c.status,s.profile,s.paused,s.mandate FROM cases c JOIN spaces s ON s.id=c.space
   WHERE c.id=? AND s.demo=0 AND s.mode='live'`,
  ).get(caseId);
  if (!row) return null;
  const { id, space, broker, status, profile, paused, mandate } = row;
  if (typeof id !== 'string' || typeof space !== 'string' || typeof broker !== 'string' || typeof status !== 'string' ||
      (typeof profile !== 'string' && profile !== null) || (typeof paused !== 'number' && paused !== null) ||
      (typeof mandate !== 'number' && mandate !== null)) return null;
  return { id, space, broker, status, profile, paused, mandate };
}

function readOfficeTask(row: Readonly<Record<string, SQLOutputValue>> | undefined): OfficeTask | null {
  if (!row) return null;
  const { id, case_id, kind } = row;
  return typeof id === 'string' && typeof case_id === 'string' && (kind === 'initial' || kind === 'followup')
    ? { id, case_id, kind }
    : null;
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function readOfficeDraft(sealed: unknown): PreviousOfficeMail['payload'] | null {
  if (typeof sealed !== 'string') return null;
  const payload = unseal<unknown>(sealed);
  if (!payload || typeof payload !== 'object' ||
      !('to' in payload) || typeof payload.to !== 'string' ||
      !('subject' in payload) || typeof payload.subject !== 'string') return null;
  const keys = 'identifierKeys' in payload ? payload.identifierKeys : undefined;
  const targets = 'targetedIdentifierKeys' in payload ? payload.targetedIdentifierKeys : undefined;
  if ((keys !== undefined && !stringList(keys)) || (targets !== undefined && !stringList(targets))) return null;
  return { to: payload.to, subject: payload.subject, identifierKeys: keys, targetedIdentifierKeys: targets };
}

function privateEmailScopeAvailable(broker: Broker, space: string, profile: Profile) {
  if (!privateEmailRoute(broker)) return true;
  if (!officeMailRequest(broker, profile.country)) return false;
  const verified = db.prepare(`
    SELECT a.email FROM accounts a JOIN account_email_verifications v ON v.account=a.id WHERE a.space=?
  `).get(space)?.email;
  return typeof verified === 'string' && unseal<string>(verified) === profile.email;
}

function checkedCase(id: string) {
  if (!officeEnabled()) reject('Die betreute Einreichung ist in diesem Betrieb deaktiviert.');
  const c = loadCase(id);
  if (!c?.profile || !c.mandate || c.paused) reject('Für diesen Vorgang liegt kein aktiver Auftrag vor.');
  const broker = brokerById.get(c.broker);
  const { profile, primaryOnly } = brokerRequestProfile(c.space, c.broker, unseal<Profile>(c.profile));
  const document = authorizationAttachment(c.space, c.broker);
  const content: unknown = document?.content;
  if (!document || typeof content !== 'string' || !content)
    reject('Für diesen Vorgang fehlt die unterschriebene Vollmacht.');
  if (!broker || !officeScopeAllows(c.space, profile, broker) || !privateEmailScopeAvailable(broker, c.space, profile))
    reject('Kontaktweg, aktuelle Freigabe und Mandatsende prüfen.');
  if (directoryPhoneRoute(broker) && !hasDirectoryMandate(c.space, broker.id))
    reject('Für diese Einreichung fehlt die Vollmacht zum Widerspruch gegen die Veröffentlichung.');
  const authorization: MailDocument = { filename: document.filename, content };
  return { c, profile, broker, authorization, primaryOnly };
}

export function queueOffice(c: CaseIdentity, kind: OfficeTaskKind = 'initial', at = now()) {
  const id = randomUUID();
  const created = db
    .prepare("INSERT OR IGNORE INTO office_tasks(id,case_id,kind,stage,created) VALUES(?,?,?,'ready',?)")
    .run(id, c.id, kind, at);
  if (created.changes)
    log(
      c.space,
      c.id,
      'office',
      kind === 'initial'
        ? 'Dienst bereitet die Einreichung vor.'
        : 'Dienst bereitet die Nachfrage zum bestehenden Vorgang vor.',
      at,
    );
  return created.changes ? id : null;
}

function latestOfficeTask(caseId: string) {
  return db
    .prepare('SELECT id,kind,stage FROM office_tasks WHERE case_id=? ORDER BY rowid DESC LIMIT 1')
    .get(caseId);
}

type OfficeIdentifiers = {
  values: IdentifierValues;
  missing: IdentifierField[];
  targetsRemoved: boolean;
  deviceFollowup: boolean;
};

export function officeIdentifiers(caseId: string, broker: Broker, profile: Profile, kind?: OfficeTaskKind): OfficeIdentifiers {
  const single = singleIdentifierOfficeMail(broker) || (broker.identifiers.length === 1 && broker.identifiers[0] === 'advertisingId');
  const latest = single && kind === undefined ? latestOfficeTask(caseId) : undefined;
  if (single && (kind === 'followup' || latest?.kind === 'followup' || latest?.stage === 'submitted'))
    return { values: {}, missing: [], targetsRemoved: false, deviceFollowup: true };
  const { values, missing, targeted, targets } = identifiersForRound(caseId, broker, profile);
  return {
    values: single ? officeCycleEntries(caseId, broker, profile, targets)[0]?.values ?? {} : values,
    missing, targetsRemoved: targeted && !targets.length, deviceFollowup: false,
  };
}

export function officeFollowup(c: CaseIdentity, at: string) {
  const last = latestOfficeTask(c.id);
  if (last?.stage !== 'submitted' || typeof last.id !== 'string') return;
  if (last.kind !== 'initial') {
    setStatus(c, 'review', 'Nach der Nachfrage prüft der Dienst den offenen Vorgang.');
    return;
  }
  const id = queueOffice(c, 'followup', at);
  if (!id) return;
  const previous = originalOfficeMail(last.id);
  if (!previous) return;
  try {
    queueReviewedEmail(
      { id, case_id: c.id, kind: 'followup' },
      'Derselbe geprüfte E-Mail-Weg wird für die Nachfrage verwendet.',
      previous,
      previous.automatic,
    );
  } catch (error) {
    if (!isOfficeConflict(error)) throw error;
  }
}

function originalOfficeMail(taskId: string): PreviousOfficeMail | null {
  const row = db
    .prepare(
      `
    SELECT j.id,j.payload,o.automatic FROM office_outbox o JOIN jobs j ON j.id=o.job
    JOIN provider_receipts p ON p.job=j.id
    LEFT JOIN broker_mail_evidence e ON e.job=j.id
    WHERE o.task=? AND j.kind='initial' AND j.stage='done' AND e.failed_at IS NULL
  `,
    )
    .get(taskId);
  if (!row || typeof row.id !== 'string' || (row.automatic !== 0 && row.automatic !== 1)) return null;
  const payload = readOfficeDraft(row.payload);
  return payload ? { id: row.id, payload, automatic: row.automatic === 1 } : null;
}

function previousOfficeRequest(caseId: string): PreviousOfficeMail | null {
  const row = db.prepare(`
    SELECT id FROM office_tasks WHERE case_id=? AND kind='initial' AND stage='submitted' ORDER BY rowid DESC LIMIT 1
  `).get(caseId);
  return typeof row?.id === 'string' ? originalOfficeMail(row.id) : null;
}

function pendingDirectoryTarget(taskId: string) {
  const target = db.prepare(`
    SELECT target FROM office_directory_submissions WHERE task=? AND submitted_at IS NULL
  `).get(taskId)?.target;
  return typeof target === 'string' ? target : null;
}

export function claimOfficeTask(id: unknown) {
  if (typeof id !== 'string' || !id) reject('Für diesen Vorgang liegt kein aktiver Auftrag vor.');
  return transaction(() => {
    const { c, broker, profile, authorization } = checkedCase(id);
    const directory = directoryPhoneRoute(broker);
    const task = readOfficeTask(db
      .prepare(
        `
      SELECT id,case_id,kind FROM office_tasks WHERE case_id=? AND stage IN ('ready','unclear')
        AND NOT EXISTS(SELECT 1 FROM office_tasks WHERE case_id=? AND stage IN ('claimed','queued_delivery'))
        AND (?=0 OR NOT EXISTS(SELECT 1 FROM office_outbox o WHERE o.task=office_tasks.id))
      ORDER BY stage='ready' DESC,rowid DESC LIMIT 1
    `,
      )
      .get(id, id, +directory));
    if (!task) reject('Der Vorgang ist bereits übernommen oder noch nicht zur Einreichung eingeplant.');
    const prior = directory && task.kind === 'followup' ? currentDirectorySubmission(c.id) : null;
    const selection = officeIdentifiers(c.id, broker, profile, task.kind);
    if (directory && task.kind === 'initial') {
      const { targets } = identifiersForRound(c.id, broker, profile);
      const entries = officeCycleEntries(c.id, broker, profile, targets);
      const pinned = pendingDirectoryTarget(task.id);
      const entry = pinned ? entries.find(({ key }) => key === pinned) : entries[0];
      if (!pinned && !entry) reject('Für diesen Eintrag fehlt eine betroffene Rufnummer.');
      if (entry && !pinned) {
        db.prepare('INSERT INTO office_directory_submissions(task,target) VALUES(?,?)').run(task.id, entry.key);
        if (!officeCycleTargets(c.id)) rememberOfficeCycle(c.id, entries);
      }
      // An uncertain earlier submission keeps its original target even if the user later removes it.
      selection.values = entry?.values ?? {};
      if (!entry && !selection.missing.includes('phone')) selection.missing.push('phone');
    } else if (selection.targetsRemoved) reject('Die vorgesehenen Angaben wurden aus dem Profil entfernt.');
    const code = randomBytes(32).toString('base64url');
    db.prepare("UPDATE office_tasks SET stage='claimed',claim_hash=?,operator_started=1 WHERE id=?")
      .run(digest(code), task.id);
    return {
      taskId: task.id,
      caseId: id,
      claimCode: code,
      kind: task.kind,
      broker: broker.name,
      url: broker.url,
      contact: broker.route === 'email' ? broker.email : null,
      channel: broker.route,
      representation: broker.agentPolicy,
      identifiers: selection.values,
      missing: selection.missing,
      authorization,
      ...(prior ? { previousSubmission: { deliveryId: prior.id, evidence: unseal<string>(prior.evidence) } } : {}),
    };
  });
}

function queueReviewedEmail(
  task: OfficeTask,
  note: string,
  previous: PreviousOfficeMail | null = null,
  automatic = false,
) {
  const { c, profile, broker, primaryOnly } = checkedCase(task.case_id);
  const isInitial = task.kind === 'initial';
  const { values: allValues, missing, targeted, targets } = identifiersForRound(c.id, broker, profile);
  const privateEmail = privateEmailRoute(broker);
  const directory = directoryPhoneRoute(broker);
  const referenceOnly = !isInitial && (privateEmail || directory);
  const single = isInitial && (singleIdentifierOfficeMail(broker) || automatic && broker.identifiers.includes('address'));
  const targetEntries = single ? officeCycleEntries(c.id, broker, profile, targets) : [];
  const manualDirectory = directory && !automatic && isInitial;
  const pinned = manualDirectory ? pendingDirectoryTarget(task.id) : null;
  const singleTarget = manualDirectory ? targetEntries.find(({ key }) => key === pinned) : targetEntries[0];
  const values = singleTarget?.values ?? allValues;
  const earlier = previous ?? (referenceOnly ? previousOfficeRequest(c.id) : null);
  const priorPayload = earlier?.payload;
  const recipient = broker.email;
  const request = officeMailRequest(broker, profile.country);
  const requestRecipients = isInitial && !directory && mayRequestRecipientNotice(c.space, profile.country, broker.id);
  if (referenceOnly && !earlier)
    reject('Für diese Nachfrage fehlt die Versandreferenz der ursprünglichen Nachricht.');
  if (
    !request ||
    !pilotTransportReady() ||
    !recipient || !headerEmail.test(recipient) ||
    (automatic && !officeAutomationAllows(c.space, profile, broker)) ||
    (single && !singleTarget) ||
    (isInitial && (!broker.identifiers.length || missing.length || targeted && !targets.length))
  )
    reject(
      'Für diesen Vorgang sind kein freigegebener E-Mail-Weg oder nicht alle erforderlichen Angaben verfügbar.',
    );
  if (
    isInitial
      ? !['review', 'action'].includes(c.status)
      : !['sent', 'delivered', 'received', 'review'].includes(c.status)
  )
    reject('Der Vorgang kann in diesem Status nicht eingereiht werden.');
  if (priorPayload && priorPayload.to !== recipient)
    reject('Die Empfängeradresse hat sich seit der ursprünglichen Nachricht geändert.');
  if (singleTarget && !officeCycleTargets(c.id)) rememberOfficeCycle(c.id, targetEntries);
  if (isInitial && !single && !automatic) stopOfficeCycle(c.id);
  const id = randomUUID();
  const sentTargets = singleTarget ? [singleTarget.key] : targeted ? targets : undefined;
  const body: MailDraft = {
    to: recipient,
    identifierKeys: isInitial || (primaryOnly && !referenceOnly) ? identifierKeys(values) : priorPayload?.identifierKeys,
    targetedIdentifierKeys: isInitial ? sentTargets : primaryOnly && !referenceOnly ? undefined : priorPayload?.targetedIdentifierKeys,
    ...(requestRecipients ? { recipientNoticeRequested: true } : {}),
    ...(referenceOnly ? { attachments: [] } : {}),
    subject: isInitial && !directory && broker.requestSubject
      ? broker.requestSubject
      : (isInitial ? request.subject : directory ? 'Nachfrage zum privaten Verzeichniseintrag' : 'Follow-up regarding privacy request') + ' [' + c.id + ']',
    text: directory ? [
      'Guten Tag,',
      '',
      ...(isInitial ? [
        'Wir wenden uns mit der beigefügten Vollmacht im Namen der betroffenen Person an Sie.',
        ...identifierLines(values, { name: 'Name', phone: 'Rufnummer' }),
        request.text,
        'Bitte bestätigen Sie die umgesetzte Änderung oder teilen Sie uns mit, welche Nachweise Sie zur Prüfung benötigen.',
      ] : [
        'Bitte teilen Sie uns den Stand des bereits eingereichten Widerspruchs mit.',
        ...(earlier ? ['Ursprüngliche Versandreferenz: ' + earlier.id] : []),
      ]),
      '',
      'Vorgangsreferenz: ' + c.id,
      'Versandreferenz: ' + id,
    ].join('\n') : [
      'Dear Privacy Team,',
      '',
      ...(isInitial
        ? [
            'We are contacting you on behalf of the data subject identified below.',
            ...identifierLines(values),
            ...(broker.requestScope ? ['This request concerns ' + (privateEmail ? '' : 'your ') + broker.requestScope + '.'] : []),
            request.text,
            suppressionRequest(broker),
            ...(requestRecipients ? [recipientNoticeRequest] : []),
            'Please confirm the outcome or specify any verification needed.',
          ]
        : [
            'Please advise on the status of our existing request.',
            ...(earlier ? ['Original transmission: ' + earlier.id] : []),
          ]),
      '',
      'Case reference: ' + c.id,
      'Transmission reference: ' + id,
    ].join('\n'),
  };
  if (earlier) {
    const headers = threadingHeaders(earlier.id);
    if (headers) {
      body.headers = headers;
      body.subject = directory ? 'AW: ' + request.subject + ' [' + c.id + ']' : 'Re: ' + earlier.payload.subject;
    }
  }
  if (isInitial)
    setStatus(
      c,
      'queued',
      automatic
        ? 'Der Dienst hat die Löschanfrage über den freigegebenen E-Mail-Weg eingeplant.'
        : 'Der Dienst hat diese Nachricht nach Prüfung des Vertretungswegs zum Versand eingeplant.',
    );
  else if (c.status === 'review')
    setStatus(c, 'sent', 'Der Dienst hat die Nachfrage nach Prüfung des Kontaktwegs eingeplant.');
  db.prepare('INSERT INTO jobs(id,case_id,mode,payload,kind) VALUES(?,?,?,?,?)').run(
    id,
    c.id,
    'live',
    seal(body),
    task.kind,
  );
  db.prepare('INSERT INTO office_outbox(job,task,automatic,postal_target) VALUES(?,?,?,?)')
    .run(id, task.id, +automatic, singleTarget?.key ?? null);
  if (directory && isInitial) db.prepare('DELETE FROM office_directory_submissions WHERE task=?').run(task.id);
  if (requestRecipients) trackRecipientRequest(id);
  db.prepare("UPDATE office_tasks SET stage='queued_delivery',claim_hash=NULL WHERE id=?").run(task.id);
  log(c.space, c.id, 'office', 'Vertretung und Versandweg geprüft · ' + note);
  return { caseId: c.id, stage: 'queued_delivery' as const };
}

export function approvedOfficeEmail(
  job: Pick<DeliveryJob, 'id' | 'space' | 'case_id' | 'kind'>,
  profile: Profile,
  broker: Broker,
  identifiers: IdentifierDraft,
  at: number,
) {
  if (!officeEnabled() || !officeScopeAllows(job.space, profile, broker, at) ||
      !privateEmailScopeAvailable(broker, job.space, profile)) return false;
  const directory = directoryPhoneRoute(broker);
  const privateEmail = privateEmailRoute(broker);
  if (directory && (!officeMailRequest(broker, profile.country) || !hasDirectoryMandate(job.space, broker.id) ||
      job.kind === 'recipient-followup')) return false;
  if ((directory || privateEmail) && job.kind === 'followup') {
    const previous = previousOfficeRequest(job.case_id)?.payload;
    if (previous?.to !== broker.email || previous?.identifierKeys?.length !== broker.identifiers.length ||
        previous.targetedIdentifierKeys?.length !== 1 ||
        !withinIdentifierScope(identifiers.identifierKeys, new Set(previous.identifierKeys), true)) return false;
    // Older continuing private-mail drafts kept only the complete, verified primary identity keys.
    if ((directory || identifiers.targetedIdentifierKeys !== undefined) &&
        !withinIdentifierScope(identifiers.targetedIdentifierKeys, new Set(previous.targetedIdentifierKeys), true)) return false;
  }
  const approval = job.kind === 'recipient-followup'
    ? db.prepare(`
      SELECT o.automatic,NULL AS postal_target FROM recipient_requests q JOIN office_outbox o ON o.job=q.initial_job
      JOIN office_tasks t ON t.id=o.task
      WHERE q.followup_job=? AND t.case_id=? AND t.stage='submitted'
    `).get(job.id, job.case_id)
    : db.prepare(`
      SELECT o.automatic,o.postal_target FROM office_outbox o JOIN office_tasks t ON t.id=o.task
      WHERE o.job=? AND t.case_id=? AND t.stage='queued_delivery'
    `).get(job.id, job.case_id);
  if (!approval) return false;
  const singleMail = singleIdentifierOfficeMail(broker);
  if (approval.automatic === 0) {
    if (job.kind !== 'initial' || !singleMail) return true;
    return typeof approval.postal_target === 'string' &&
      matchesOfficeTarget(job.case_id, broker, profile, identifiers, approval.postal_target);
  }
  if (approval.automatic !== 1) return false;
  if (!officeAutomationAllows(job.space, profile, broker, at)) return false;
  const target = approval.postal_target;
  return job.kind !== 'initial' || (!broker.identifiers.includes('address') && !singleMail) ||
    ((target === null || typeof target === 'string') && matchesOfficeTarget(job.case_id, broker, profile, identifiers, target));
}

// Each scan advances past incomplete profiles and returns to the start after the last page.
export function processOfficeAutomation(after = 0) {
  const approved = officeAutomationBrokers(Date.now());
  if (!officeEnabled() || !pilotTransportReady() || !approved.length) return 0;
  return transaction(() => {
    const tasks = db.prepare(`
      SELECT t.id,t.case_id,t.kind,t.rowid AS sequence,j.id AS held,j.payload,o.postal_target,s.id AS space,
        s.profile,c.broker,c.status FROM office_tasks t
      JOIN cases c ON c.id=t.case_id JOIN spaces s ON s.id=c.space JOIN automatic_scopes a ON a.space=s.id
      LEFT JOIN office_outbox o ON o.task=t.id LEFT JOIN jobs j ON j.id=o.job
      WHERE s.mandate IS NOT NULL AND s.paused=0 AND s.demo=0 AND s.mode='live' AND t.rowid>?
        AND c.broker IN (SELECT value FROM json_each(?))
        AND t.id=(SELECT x.id FROM office_tasks x WHERE x.case_id=c.id ORDER BY x.rowid DESC LIMIT 1)
        AND t.operator_started=0
        AND ((t.stage='ready' AND o.job IS NULL) OR
          (t.stage='unclear' AND o.automatic=1 AND j.stage='scope_blocked'
            AND NOT EXISTS (SELECT 1 FROM provider_receipts p WHERE p.job=j.id)
            AND NOT EXISTS (SELECT 1 FROM broker_delivery_leases l WHERE l.job=j.id AND l.released_at IS NOT NULL)))
      ORDER BY t.rowid LIMIT 50
    `).all(after, JSON.stringify(approved));
    for (const row of tasks) {
      const task = readOfficeTask(row);
      const { broker: brokerId, space, profile: sealedProfile, held, status, postal_target: pinnedTarget } = row;
      const broker = typeof brokerId === 'string' ? brokerById.get(brokerId) : undefined;
      if (!task || !broker || typeof space !== 'string' || typeof sealedProfile !== 'string' ||
          (held !== null && typeof held !== 'string')) continue;
      const { profile } = brokerRequestProfile(space, broker.id, unseal<Profile>(sealedProfile));
      if (!officeAutomationAllows(space, profile, broker)) continue;
      if (directoryPhoneRoute(broker) && !hasDirectoryMandate(space, broker.id)) continue;
      const current = identifiersForRound(task.case_id, broker, profile);
      if (task.kind === 'initial' && current.targeted && !current.targets.length) {
        if (held) db.prepare('DELETE FROM jobs WHERE id=?').run(held);
        db.prepare("UPDATE office_tasks SET stage='closed' WHERE id=?").run(task.id);
        cancelUndeliveredIdentifierRound({ id: task.case_id, space });
        continue;
      }
      const single = task.kind === 'initial' &&
        (broker.identifiers.includes('address') || singleIdentifierOfficeMail(broker));
      if (single && officeCycleTargets(task.case_id) && !officeCycleEntries(task.case_id, broker, profile, current.targets).length)
        stopOfficeCycle(task.case_id);
      if (held) {
        const payload = readOfficeDraft(row.payload);
        if (status !== 'review' || !payload || payload.to !== broker.email ||
            !authorizationAttachment(space, broker.id)) continue;
        if (single && ((pinnedTarget !== null && typeof pinnedTarget !== 'string') ||
            !matchesOfficeTarget(task.case_id, broker, profile, payload, pinnedTarget))) {
          db.prepare("UPDATE jobs SET stage='data_changed' WHERE id=?").run(held);
          continue;
        }
        db.prepare("UPDATE office_tasks SET stage='queued_delivery' WHERE id=?").run(task.id);
        db.prepare("UPDATE jobs SET stage='waiting',tries=0,first_attempt=NULL,next_at=0 WHERE id=?").run(held);
        setStatus({ id: task.case_id, space }, task.kind === 'initial' ? 'queued' : 'sent',
          'Der Dienst hat den E-Mail-Weg erneut freigegeben.');
        continue;
      }
      const previous = task.kind === 'followup' ? previousOfficeRequest(task.case_id) : null;
      if (task.kind === 'followup' && !previous) continue;
      try {
        queueReviewedEmail(task, 'Der E-Mail-Weg ist für diesen Anbieter und Wohnsitz freigegeben.', previous, true);
      } catch (error) {
        if (!isOfficeConflict(error)) throw error;
      }
    }
    const sequence = tasks.at(-1)?.sequence;
    return tasks.length === 50 && typeof sequence === 'number' ? sequence : 0;
  });
}

export function recordOfficeEmail(job: string, status: 'submitted' | 'unclear') {
  db.prepare(
    "UPDATE office_tasks SET stage=? WHERE id=(SELECT task FROM office_outbox WHERE job=?) AND stage='queued_delivery'",
  ).run(status, job);
}

const officeResults = {
  submitted: 'submitted',
  'needs-person': 'unclear',
  unclear: 'unclear',
  return: 'ready',
  'queue-email': 'queued_delivery',
} as const;

export function finishOfficeTask(input: unknown) {
  if (!input || typeof input !== 'object') reject('Der Bearbeitungscode fehlt.');
  const taskId = 'taskId' in input ? input.taskId : undefined;
  const claimCode = 'claimCode' in input ? input.claimCode : undefined;
  if (typeof claimCode !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(claimCode))
    reject('Der Bearbeitungscode fehlt.');
  const result = 'result' in input ? input.result : undefined;
  const stage = Object.entries(officeResults).find(([operation]) => operation === result)?.[1];
  if (!stage) reject('Unbekannter Bearbeitungsstatus.');
  const evidence = 'evidence' in input ? input.evidence : undefined;
  const note = typeof evidence === 'string' ? evidence.trim() : '';
  if (!note || note.length > 400 || /[\x00-\x1f\x7f]/.test(note))
    reject('Eine kurze Begründung oder ein Einreichungsbeleg wird benötigt.');
  if (typeof taskId !== 'string' || !taskId) reject('Für diesen Schritt liegt kein passender Bearbeitungsauftrag vor.');
  return transaction(() => {
    const task = readOfficeTask(db
      .prepare("SELECT id,case_id,kind FROM office_tasks WHERE id=? AND stage='claimed' AND claim_hash=?")
      .get(taskId, digest(claimCode)));
    if (!task) reject('Für diesen Schritt liegt kein passender Bearbeitungsauftrag vor.');
    if (stage === 'queued_delivery') return queueReviewedEmail(task, note);
    // An already sent request can still be recorded after a pause or the mandate ending.
    const c = loadCase(task.case_id);
    if (!c) reject('Der Vorgang wurde entfernt.');
    const directoryInitial = c.broker === 'dastelefonbuch' && task.kind === 'initial';
    if (directoryInitial && result === 'submitted') {
      if (!['review', 'action'].includes(c.status)) reject('Der Vorgang wartet nicht auf eine Einreichung.');
      const at = now();
      const entry = db.prepare(`
        UPDATE office_directory_submissions SET evidence=?,submitted_at=? WHERE task=? AND submitted_at IS NULL
      `).run(seal(note), at, task.id);
      if (!entry.changes) reject('Für diese Einreichung fehlt die bei der Übernahme festgelegte Rufnummer.');
      db.prepare("UPDATE office_tasks SET stage='submitted',claim_hash=NULL WHERE id=?").run(task.id);
      setStatus(c, 'sent', 'Der Dienst hat den Widerspruch gegen die Veröffentlichung eingereicht.', at);
      db.prepare('UPDATE cases SET due=? WHERE id=?').run(initialReviewDeadline(c.space, at), c.id);
      return { caseId: c.id, stage: 'submitted' as const, deliveryId: task.id };
    }
    if (directoryInitial && result === 'return')
      db.prepare('DELETE FROM office_directory_submissions WHERE task=? AND submitted_at IS NULL').run(task.id);
    db.prepare('UPDATE office_tasks SET stage=?,claim_hash=NULL WHERE id=?').run(stage, task.id);
    if (result === 'submitted') {
      if (task.kind === 'initial') stopOfficeCycle(c.id);
      const detail = 'Einreichung durch den Dienst · ' + note;
      if (task.kind === 'initial' && ['review', 'action'].includes(c.status)) setStatus(c, 'sent', detail);
      else {
        log(c.space, c.id, 'office', detail);
        if (task.kind === 'followup') advanceAfterFollowup(c.id);
      }
    } else if (
      result === 'needs-person' &&
      ['review', 'sent', 'delivered', 'received', 'action'].includes(c.status)
    ) {
      setStatus(c, 'review', 'Der Dienst klärt einen Vertretungsweg. · ' + note);
    } else {
      log(
        c.space,
        c.id,
        'office',
        (result === 'return' ? 'Bearbeitung zurückgegeben · ' : 'Ergebnis der Einreichung wird geprüft · ') +
          note,
      );
    }
    return { caseId: c.id, stage };
  });
}
