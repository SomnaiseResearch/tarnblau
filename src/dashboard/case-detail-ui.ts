import { html, nothing } from 'lit';
import { brokerOperation, caseStatusLabel, countryName, formatDay, labelRoute, pixelIcon, routeIcon, statusStyle } from './presentation.ts';
import type {
  Broker, CaseDetail, DashboardCase, DashboardEvent, DashboardState, IdentifierCoverage, RecipientReport, RecipientRound,
} from './types.ts';

type DetailContext = Pick<DashboardState, 'demo' | 'mode' | 'automatic' | 'states' | 'personalRoutes'>;

const brokerFields: Readonly<Record<string, string>> = {
  email: 'E-Mail-Adresse',
  workEmail: 'Berufliche E-Mail-Adresse',
  address: 'Postanschrift',
  advertisingId: 'Mobile Werbe-ID',
  name: 'Name',
  birthDate: 'Geburtsdatum',
  phone: 'Telefonnummer',
  profileUrl: 'Profiladresse',
};

const displayedFields: Readonly<Record<string, string>> = {
  email: brokerFields.email,
  workEmail: brokerFields.workEmail,
  address: 'Anschrift',
  advertisingId: brokerFields.advertisingId,
  phone: brokerFields.phone,
  profileUrl: 'Online-Profil',
};

const evidencedOutcomes = new Set(['confirmed', 'unlisted', 'no_match', 'restricted', 'suppressed', 'declined']);

const requestStage: Readonly<Record<RecipientRound['requestStatus'], string>> = {
  voluntary: 'Der Anbieter hat von sich aus Angaben gemacht.',
  sent: 'Empfängerauskunft angefragt.',
  prepared: 'Empfängerauskunft in der Anfrage vorgesehen.',
  held: 'Die Anfrage nach Empfängern ist noch offen.',
};

export function brokerDetails(broker: Broker, hasPersonalRoute: boolean) {
  return html`
    <div class="pills">
      <span class="pill slate">${pixelIcon('db', 13)}${broker.category}</span>
      <span class="pill neutral">${pixelIcon(routeIcon[broker.route], 13)}${labelRoute[broker.route]}</span>
    </div>
    <p>${broker.notes}</p>
    <dl class="facts">
      <dt>Region</dt><dd>${broker.regions.map(countryName).join(', ')}</dd>
      <dt>Zuordnung</dt><dd>${broker.identifiers.map((id) => brokerFields[id] || id).join(', ') || 'Wird beim Anbieter abgefragt'}</dd>
      <dt>Verfahren</dt><dd>${brokerOperation(broker, hasPersonalRoute)}${hasPersonalRoute && broker.dispatch !== 'assisted' ? ' · Eigenes Gmail-Postfach' : nothing}</dd>
      <dt>Vertretung</dt><dd>${broker.agentPolicy}</dd>
    </dl>`;
}

function badge(status: string, states: DetailContext['states']) {
  const [tone, glyph] = Object.hasOwn(statusStyle, status) ? statusStyle[status] : ['neutral', 'file'];
  return html`<span class=${'pill ' + tone}>${pixelIcon(glyph, 13)}${caseStatusLabel(status, states)}</span>`;
}

function identifierStatus(coverage: readonly IdentifierCoverage[], states: DetailContext['states']) {
  if (!coverage.length) return nothing;
  return html`<section aria-labelledby="case-identifiers-title">
    <h3 id="case-identifiers-title">Status deiner Angaben</h3>
    <p class="hint">Der Stand bezieht sich auf die Angaben in der jeweiligen Anfrage.</p>
    <ul class="case-identifier-list" role="list">
      ${coverage.map(({ field, value, result, requestOpen }) => {
        const hasEvidence = result !== null && evidencedOutcomes.has(result);
        const evidence = hasEvidence ? badge(result, states) : nothing;
        const pending = requestOpen
          ? html`<span class="pill blue">${pixelIcon('clock', 13)}${hasEvidence ? 'Neue Anfrage läuft' : 'Anfrage läuft'}</span>`
          : nothing;
        const placeholder = !hasEvidence && !requestOpen
          ? html`<span class="pill neutral">${pixelIcon('file', 13)}Noch kein Beleg</span>`
          : nothing;
        return html`<li>
          <div class="case-identifier-value"><span class="item-sub">${displayedFields[field] ?? 'Angabe'}</span><bdi>${value}</bdi></div>
          <div class="pills">${evidence}${pending}${placeholder}</div>
        </li>`;
      })}
    </ul>
  </section>`;
}

function recipientReport(report: RecipientReport) {
  if (report.kind === 'none')
    return html`<p>Der Anbieter meldet, dass er die Daten an keine Empfänger weitergegeben hat.</p>`;
  if (report.kind === 'exception')
    return html`<p>Der Anbieter nennt eine Ausnahme · ${report.reason}</p>`;
  return html`<ul>${report.recipients.map(({ name, status }) => html`
    <li>${name} · ${status === 'notified' ? 'Laut Anbieter benachrichtigt' : 'Vom Anbieter benannt'}</li>
  `)}</ul>`;
}

function recipientHistory(rounds: readonly RecipientRound[]) {
  if (!rounds.length) return nothing;
  return html`<details>
    <summary>Weitergabe und Benachrichtigungen</summary>
    ${rounds.map(({ current, requestStatus, deliveredAt, followupStatus, reports }) => html`
      <div class="history-round">
        <strong>${current ? 'Aktuelle Anfrage' : 'Frühere Anfrage'}${deliveredAt ? ' · ' + formatDay(deliveredAt, true) : nothing}</strong>
        <p>${requestStage[requestStatus]}</p>
        ${followupStatus ? html`<p class="hint">${followupStatus === 'sent' ? 'Zur Empfängerauskunft nachgefasst.' : 'Nachfrage eingeplant.'}</p>` : nothing}
        ${reports.length
          ? reports.map((report) => html`<span class="item-sub">Meldung vom ${formatDay(report.recordedAt, true)}</span>${recipientReport(report)}`)
          : requestStatus === 'sent' ? html`<p class="hint">Eine Rückmeldung dazu steht aus.</p>` : nothing}
      </div>
    `)}
    <p class="hint">Für eine Löschung beim Empfänger braucht es dessen eigene Bestätigung.</p>
  </details>`;
}

function caseHint({ demo, mode, automatic }: DetailContext, directory: boolean) {
  if (demo) return 'Die Angaben in diesem Beispiel veranschaulichen den Ablauf.';
  if (mode === 'test') return 'Lokaler Testvorgang. Die Nachrichten bleiben im Testpostfach.';
  if (mode === 'gmail') return 'Versand aus deinem verbundenen Postfach.';
  if (directory) return 'Diese Anfrage betrifft die Veröffentlichung im öffentlichen Telefonverzeichnis.';
  return automatic ? 'Der Dienst bearbeitet deine Löschanfrage.' : 'Freigegebener Pilotvorgang.';
}

function historyEvent(event: DashboardEvent, states: DetailContext['states']) {
  const [tone, glyph] = Object.hasOwn(statusStyle, event.kind) ? statusStyle[event.kind] : ['slate', 'file'];
  return html`<div class="event">
    <span class=${'item-icon ' + tone}>${pixelIcon(glyph, 15)}</span>
    <div>
      <span class="event-title">${caseStatusLabel(event.kind, states, 'Wiedervorlage')}</span>
      <span class="item-sub">${event.detail}</span>
      <span class="item-sub">${formatDay(event.at, true)}</span>
    </div>
  </div>`;
}

export function caseDetails(detail: CaseDetail, request: DashboardCase, history: readonly DashboardEvent[], context: DetailContext) {
  const {
    message, broker, suppression, copiesRemovedAt,
    previousSuppressions = [], recipientHistory: rounds = [], identifierCoverage = [],
  } = detail;
  const notice = request.replyPending
    ? 'Der Dienst prüft die Antwort des Anbieters.'
    : ['action', 'review'].includes(request.status)
      ? 'Der Dienst prüft, wie die Anfrage weiterbearbeitet werden kann.'
      : null;
  return html`
    ${badge(request.status, context.states)}
    <p class="hint">${caseHint(context, broker.removalScope === 'directory_listing')}</p>
    <dl class="facts">
      <dt>Angelegt</dt><dd>${formatDay(request.created, true)}</dd>
      <dt>Wiedervorlage</dt><dd>${request.due ? formatDay(request.due, true) : 'Noch kein Termin'}</dd>
      ${suppression ? html`
        <dt>Dauerhaft ausgeschlossen aus</dt><dd>${suppression.scope}</dd>
        <dt>Sperre bestätigt am</dt><dd>${formatDay(suppression.confirmedAt, true)}</dd>
        ${suppression.erasureConfirmed ? html`<dt>Löschung</dt><dd>Ebenfalls bestätigt</dd>` : nothing}
      ` : nothing}
    </dl>
    ${identifierStatus(identifierCoverage, context.states)}
    ${recipientHistory(rounds)}
    ${previousSuppressions.length ? html`<details>
      <summary>Frühere dauerhafte Sperren</summary>
      <ul>${previousSuppressions.map(({ scope, confirmedAt }) => html`<li>${scope} · bestätigt am ${formatDay(confirmedAt, true)}</li>`)}</ul>
    </details>` : nothing}
    ${notice ? html`<p class="notice">${notice}</p>` : nothing}
    <details>
      <summary>Kontaktweg und Anbieterinformationen</summary>
      ${brokerDetails(broker, !!context.personalRoutes?.[broker.id])}
    </details>
    ${message
      ? html`<details><summary>Anfragetext ansehen</summary><div class="msg">${'An: ' + message.to + '\nBetreff: ' + message.subject + '\n\n' + message.text}</div></details>`
      : copiesRemovedAt
        ? html`<p class="hint">Der gespeicherte Anfragetext wurde am ${formatDay(copiesRemovedAt, true)} entfernt.</p>`
        : nothing}
    <h3>Fallverlauf</h3>
    ${history.map((event) => historyEvent(event, context.states))}
  `;
}
