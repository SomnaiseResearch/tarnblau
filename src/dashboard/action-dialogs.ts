import { html, nothing, render } from 'lit';
import type { TemplateResult } from 'lit';
import { dashboardViews } from './navigation.ts';
import { actionButton, brokerInitials, pixelIcon } from './presentation.ts';
import type { Broker, DashboardState } from './types.ts';

function cancel() {
  return actionButton('close', 'Abbrechen');
}

export function searchDialog() {
  return html`
    <label class="searchbox">
      ${pixelIcon('search')}
      <input id="global-query" type="search" aria-label="Suche" aria-controls="global-results"
        placeholder="Broker oder Bereich eingeben" .value=${''}>
    </label>
    <div id="global-results"></div>
  `;
}

export function renderSearchResults(container: HTMLElement, brokers: readonly Broker[], query: string) {
  const search = query.toLocaleLowerCase();
  const sections = Object.entries(dashboardViews).filter(([, page]) => page.label.toLocaleLowerCase().includes(search));
  const providers = brokers.filter((broker) => broker.name.toLocaleLowerCase().includes(search)).slice(0, 8);
  render(sections.length || providers.length ? html`
    ${sections.map(([id, page]) => html`<button type="button" class="event" data-nav=${id}>
      <span class="item-icon slate">${pixelIcon(page.icon, 15)}</span>
      <span class="event-title">${page.label}</span>
    </button>`)}
    ${providers.map((broker) => html`<button type="button" class="event" data-broker=${broker.id}>
      <span class="broker-mark" aria-hidden="true">${brokerInitials(broker.name)}</span>
      <span class="event-title">${broker.name}</span>
    </button>`)}
  ` : html`<p class="empty">Keine Treffer.</p>`, container);
}

export function recoveryForm() {
  return html`<form id="recover-form">
    <p>Gib den gespeicherten Wiederherstellungscode ein. Danach erhältst du einen neuen Code.</p>
    <label class="field">Wiederherstellungscode
      <input name="code" autocomplete="off" type="password" maxlength="51" required .value=${''}>
    </label>
    <p class="error" role="alert"></p>
    <button class="btn primary" type="submit">Arbeitsbereich öffnen</button>
  </form>`;
}

export function recoveryCodeDialog(code: string, hasAccount: boolean) {
  return html`
    <p>Speichere den Code an einem privaten Ort. ${hasAccount
      ? 'Mit ihm kannst du einmal ein neues Passwort für dein Konto setzen.'
      : 'Er öffnet deinen Arbeitsbereich und wird bei der nächsten Nutzung ersetzt.'}</p>
    <label class="field">Wiederherstellungscode<input readonly .value=${code}></label>
    <div class="actions">
      ${actionButton('download-recovery', 'Code als Text speichern', 'download')}
      ${actionButton('close', 'Schließen')}
    </div>
  `;
}

export function issueRecoveryForm(hasCode: boolean) {
  return html`<form id="issue-recovery-form">
    ${hasCode ? html`<p>Der neue Code ersetzt den bisherigen.</p>` : nothing}
    <label class="field">Aktuelles Passwort
      <input name="password" type="password" autocomplete="current-password" maxlength="1024" required .value=${''}>
    </label>
    <p class="error" role="alert"></p>
    <div class="actions">
      <button type="submit" class="btn primary">Code erstellen</button>${cancel()}
    </div>
  </form>`;
}

export function renewRecoveryDialog() {
  return html`
    <p>Ersetze den gespeicherten Code durch den neu erzeugten Code.</p>
    <div class="actions">${actionButton('issue-recovery', 'Neuen Code erstellen', 'lock', true)}${cancel()}</div>
  `;
}

export function deleteAccountForm() {
  return html`<form id="delete-account-form">
    <p>Dein Konto, Schutzprofil und Fallverlauf werden aus diesem Arbeitsbereich entfernt.</p>
    <label class="field">Passwort
      <input type="password" name="password" autocomplete="current-password" maxlength="256" required .value=${''}>
    </label>
    <p class="error" role="alert"></p>
    <div class="actions"><button type="submit" class="btn danger">Konto löschen</button>${cancel()}</div>
  </form>`;
}

export function existingSignatureForm(signature: TemplateResult | typeof nothing) {
  return html`<form id="sign-existing-form">
    ${signature}
    <p class="error" role="alert"></p>
    <button class="btn primary" type="submit">Vollmacht unterschreiben</button>
  </form>`;
}

export function disconnectGmailDialog() {
  return html`
    <p>Der Versand wartet, bis du das Postfach erneut verbindest.</p>
    <div class="actions">${actionButton('gmail-disconnect-confirm', 'Verbindung trennen', 'lock', true)}${cancel()}</div>
  `;
}

export function gmailDisconnectedLocally() {
  return html`
    <p>Google hat die Aufhebung der Sendeberechtigung noch nicht bestätigt.</p>
    <p><a class="source" href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">
      Freigaben im Google-Konto öffnen
    </a></p>
  `;
}

export function renewalForm() {
  return html`<form id="renew-form">
    <label class="field">Verlängerungscode
      <input name="pilotCode" type="password" maxlength="43" autocomplete="off" required .value=${''}>
    </label>
    <div class="actions">${actionButton('check-renewal', 'Mandat anzeigen')}</div>
    <p class="hint" id="renewal-details"></p>
    <div id="renewal-proof"></div>
    <label class="check">
      <input name="consent" type="checkbox" required .checked=${false}>
      Ich verlängere den Auftrag für die angezeigten Empfänger bis zum neuen Termin.
    </label>
    <p class="error" role="alert"></p>
    <button id="renew-submit" class="btn primary" type="submit" disabled>Mandat verlängern</button>
  </form>`;
}

export function renewalProof(recipients: readonly Pick<Broker, 'id' | 'name'>[]) {
  if (!recipients.length) return nothing;
  return html`
    <label class="field">Empfänger einer neuen Vollmacht
      <select name="proofBroker">
        ${recipients.map((broker) => html`<option value=${broker.id}>${broker.name}</option>`)}
      </select>
    </label>
    <label class="field">Geprüfte neue Vollmacht als PDF, falls erforderlich
      <input type="file" name="proofFile" accept="application/pdf">
    </label>
  `;
}

export function intervalForm(months: number, awaitingCoverage = false) {
  return html`<form id="interval-form">
    <label class="field">${awaitingCoverage ? 'Rhythmus ab dem ersten Anbieter' : 'Rhythmus ab heute'}
      <select name="months">
        <option value="2" ?selected=${months === 2}>Alle 2 Monate</option>
        <option value="3" ?selected=${months === 3}>Alle 3 Monate</option>
      </select>
    </label>
    <p class="hint">${awaitingCoverage
      ? 'Der Rhythmus beginnt, sobald wir deinen ersten Anbieter aufnehmen.'
      : 'Abgeschlossene Anfragen werden erneut vorbereitet. Bei offenen E-Mail-Anfragen erfolgt eine Nachfrage zum bestehenden Vorgang.'}</p>
    <p class="error"></p>
    <button class="btn primary" type="submit">Rhythmus speichern</button>
  </form>`;
}

export function workspaceAction(action: 'reset' | 'withdraw', state: Pick<DashboardState, 'production' | 'account' | 'cases'>) {
  const reset = action === 'reset';
  const message = reset
    ? (state.production ? 'Profil, Vorgänge und Verlauf werden gelöscht. ' : 'Profil, lokale Testpost, Vorgänge und Verlauf werden gelöscht. ') +
      (state.account ? 'Dein Konto bleibt für einen neuen Schutzauftrag verfügbar.' : 'Danach öffnet sich die Demoansicht.')
    : 'Künftige Versandaufträge werden gestoppt. Bereits begonnene Zustellungen können noch eintreffen.';
  const notice = reset
    ? 'Offene Partneranfragen laufen beim Empfänger weiter, bis ihre Rücknahme bestätigt ist. Die Bestätigung erscheint nach dem Widerruf in deinem Fallverlauf.'
    : 'Der Dienst stößt die Rücknahme offener Partneranfragen an. Sobald der Partner sie bestätigt, erscheint der Beleg im Fallverlauf.';
  return html`
    <p>${message}</p>
    ${state.cases.some((entry) => entry.partnerPending) ? html`<p class="notice">${notice}</p>` : nothing}
    <div class="actions">
      ${actionButton(reset ? 'do-reset' : 'do-withdraw', reset ? 'Arbeitsbereich löschen' : 'Auftrag widerrufen', undefined, true)}
      ${cancel()}
    </div>
  `;
}
