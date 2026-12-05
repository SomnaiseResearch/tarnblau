import { html, nothing } from 'lit';
import { familyCard } from './family-ui.ts';
import { beforeFirstProvider, countryName, deliveryNotice, formatDay, pilotExpired, pixelIcon } from './presentation.ts';
import { profileDataCard } from './profile-data-ui.ts';
import type { DashboardState } from './types.ts';

function button(action: string, label: string, glyph?: string, primary = false) {
  return html`<button type="button" class=${primary ? 'btn primary' : 'btn'} data-act=${action}>
    ${glyph ? pixelIcon(glyph, 16) : nothing}${label}
  </button>`;
}

function accountSettings(state: DashboardState) {
  const account = state.account;
  if (!account) return nothing;
  return html`
    <section class="card connected-mail">
      <h2>Konto</h2>
      <p class="secondary"><bdi>${account.email}</bdi></p>
      ${account.emailVerified ? html`<span class="pill mint">${pixelIcon('shield', 13)}E-Mail bestätigt</span>` : nothing}
      <div class="actions">
        ${state.setupRequired ? button('recovery-code', 'Wiederherstellungscode erstellen', 'lock') : nothing}
        ${button('logout', 'Abmelden', 'undo')}
        ${button('delete-account', 'Konto löschen', 'close')}
      </div>
    </section>
  `;
}

function profileExtras(state: DashboardState) {
  return html`
    ${state.profileDataAvailable ? profileDataCard() : nothing}
    ${familyCard(state.family)}
  `;
}

function mandateStatus(state: DashboardState, expired: boolean) {
  if (!state.mandate) return 'Widerrufen';
  if (state.mandateAgentChanged) return 'Versand nach Betreiberwechsel gestoppt';
  if (state.signatureRequired) return 'Unterschrift fehlt';
  if (state.paused) return 'Pausiert';
  if (beforeFirstProvider(state)) {
    if (state.futureCoverage === false) return 'Automatische Aufnahme ausgeschaltet';
    if (state.awaitingCoverage) return 'Wartet auf freigegebene Anbieter';
  }
  if (state.automaticDeliveryUnavailable) return 'Versand wartet auf Freigabe';
  if (expired) return 'Mandat abgelaufen';
  if (state.mode === 'gmail' && !state.gmailConnected) return 'Verbindung ausstehend';
  return 'Aktiv';
}

function gmailSettings(state: DashboardState) {
  return html`
    <section class="card connected-mail">
      <div class="card-head">
        <div>
          <h2>Eigenes Postfach</h2>
          <p>${state.gmailConnected
            ? 'Gmail ist verbunden. Antworten findest du im Postfach.'
            : 'Verbinde das Google-Konto für die im Profil hinterlegte E-Mail-Adresse.'}</p>
        </div>
        ${state.mandate ? state.gmailConnected
          ? button('gmail-disconnect', 'Verbindung trennen', 'lock')
          : button('gmail-connect', 'Gmail verbinden', 'send', true)
          : nothing}
      </div>
    </section>
  `;
}

export function profilePage(state: DashboardState) {
  if (state.setupRequired)
    return html`
      <section class="card">
        <h2>Schutzauftrag einrichten</h2>
        <p>Dein Konto ist bereit. Ergänze deine Angaben für den ersten Schutzlauf.</p>
        <div class="actions">${button('onboard', 'Schutzprofil anlegen', 'shield', true)}</div>
      </section>
      ${profileExtras(state)}
      ${accountSettings(state)}
    `;
  if (state.demo)
    return html`
      <section class="card">
        <h2>Eigenen Schutzlauf einrichten</h2>
        <p>Mit deinem Wohnsitz und deinen Kontaktdaten stellt der Dienst die passenden Anbieter zusammen.
          ${state.readOnlyDemo ? 'Die Demo zeigt den Ablauf mit Beispieldaten.' : 'Du kannst den Ablauf im lokalen Testpostfach verfolgen.'}
        </p>
        <div class="actions">
          ${button('onboard', state.readOnlyDemo ? 'Konto erstellen' : 'Profil anlegen', 'plus', true)}
          ${state.readOnlyDemo ? nothing : button('recover', 'Arbeitsbereich wiederherstellen', 'lock')}
        </div>
      </section>
    `;
  const profile = state.profile;
  if (!profile) return html`${accountSettings(state)}`;
  const beforeFirst = beforeFirstProvider(state);
  const expired = pilotExpired(state);
  const canSchedule = state.mandate && !expired && !state.mandateAgentChanged;
  const waitingForRelease = state.automaticDeliveryUnavailable && !state.mandateAgentChanged;
  const nextRunVisible = canSchedule && !waitingForRelease && state.cases.length > 0 && !state.paused && !state.signatureRequired &&
    (state.mode !== 'gmail' || state.gmailConnected);
  const notice = deliveryNotice(state);
  const mode = {
    test: 'Lokales Testpostfach',
    live: state.automatic ? 'Versand durch den Dienst' : 'Freigegebener Pilot',
    gmail: 'Eigenes Gmail-Postfach',
  }[state.mode];
  return html`
    <div class="profile-grid">
      <section class="card">
        <h2>Dein Profil</h2>
        <dl class="facts">
          <dt>Name</dt><dd><bdi>${profile.name}</bdi></dd>
          <dt>E-Mail</dt><dd><bdi>${profile.email}</bdi></dd>
          <dt>Wohnsitz</dt><dd>${countryName(profile.country)}</dd>
        </dl>
        <div class="actions">${button('export', 'Daten exportieren', 'download')}</div>
      </section>
      <section class="card">
        <h2>Schutzauftrag</h2>
        <dl class="facts">
          <dt>Betrieb</dt><dd>${mode}</dd>
          <dt>Status</dt><dd>${mandateStatus(state, expired)}</dd>
          <dt>Rhythmus</dt><dd>Alle ${state.intervalMonths || 3} Monate</dd>
          ${beforeFirst || waitingForRelease || state.mandateAgentChanged ? nothing : html`<dt>Nächster Lauf</dt><dd>${state.nextRun && nextRunVisible ? formatDay(state.nextRun, true) : '–'}</dd>`}
          ${state.pilotValidUntil && !beforeFirst && !state.mandateAgentChanged ? html`<dt>Mandat gültig bis</dt><dd>${formatDay(state.pilotValidUntil, true)}</dd>` : nothing}
          ${typeof state.futureCoverage === 'boolean' && !state.mandateAgentChanged ? html`<dt>Neue Anbieter</dt>
            <dd>${state.futureCoverage ? 'Automatische Aufnahme' : 'Aufnahme ausgeschaltet'}</dd>` : nothing}
          ${typeof state.recipientTracking === 'boolean' ? html`<dt>Empfängerauskunft</dt>
            <dd>${state.recipientTracking ? 'Eingeschaltet' : 'Ausgeschaltet'}</dd>` : nothing}
        </dl>
        ${notice ? html`<p class="notice">${notice}</p>` : nothing}
        <div class="actions">
          ${state.signedAt ? html`<a class="btn" href="/api/authorization" download>${pixelIcon('download', 16)}Vollmacht als PDF</a>` : nothing}
          ${state.signatureRequired ? button('sign-existing', 'Vollmacht unterschreiben', 'stamp', true) : nothing}
          ${canSchedule ? html`
            ${button('interval', 'Rhythmus ändern', 'calendar')}
            ${button('pause', state.paused ? 'Fortsetzen' : 'Pausieren', 'clock')}
          ` : nothing}
          ${state.mandate && (canSchedule || beforeFirst || notice) ? button('withdraw', 'Auftrag widerrufen', 'stamp') : nothing}
          ${typeof state.futureCoverage === 'boolean' && !state.mandateAgentChanged
            ? button('coverage', state.futureCoverage ? 'Aufnahme ausschalten' : 'Aufnahme einschalten')
            : nothing}
          ${typeof state.recipientTracking === 'boolean' && !state.mandateAgentChanged
            ? button('recipient-tracking', 'Empfängerauskunft ' + (state.recipientTracking ? 'ausschalten' : 'einschalten'))
            : nothing}
          ${state.pilotCanRenew ? button('renew-pilot', 'Pilotmandat verlängern', 'calendar') : nothing}
        </div>
      </section>
    </div>
    ${profileExtras(state)}
    ${state.mode === 'gmail' ? gmailSettings(state) : nothing}
    <div class="section-head"><h2>Arbeitsbereich</h2></div>
    <div class="actions">
      ${button('recovery-code', state.recoveryConfigured ? 'Wiederherstellungscode erneuern' : 'Wiederherstellungscode erstellen', 'lock')}
      ${button('reset', 'Profildaten und Verlauf löschen', 'user')}
    </div>
    ${accountSettings(state)}
  `;
}

export function unavailableWorkspace(state: DashboardState) {
  return html`
    <section class="card">
      <h1>Schutzprofil nicht verfügbar</h1>
      <p>Für dieses bestehende Profil kannst du hier keinen Schutzauftrag verwalten.</p>
    </section>
    ${accountSettings(state)}
  `;
}
