import { html, nothing } from 'lit';
import { countryName, pixelIcon } from '../presentation.ts';
import { advertisingIdForm, linkedEmailForm } from '../profile-data-ui.ts';
import type { AuthorizationTerms, Broker, DashboardState } from '../types.ts';
import type { SetupMode } from './offer.ts';

export function signaturePanel(terms: AuthorizationTerms | undefined | null) {
  return terms ? html`<fieldset class="signature-panel">
    <legend>${pixelIcon('stamp', 20)}Einmal unterschreiben</legend>
    <p>Wir legen deine Vollmacht bei Löschanfragen per E-Mail automatisch bei. Du kannst sie jederzeit widerrufen.</p>
    <details><summary>Vollmacht lesen</summary>${terms.paragraphs.map((paragraph) => html`<p>${paragraph}</p>`)}</details>
    <label class="field">Dein vollständiger Name als Unterschrift<input name="signatureName" maxlength="120" required></label>
  </fieldset>` : nothing;
}

export function onboardingForm(state: DashboardState, modes: readonly (readonly [SetupMode, string])[]) {
  const modeSelector = state.production && modes.length === 1
    ? html`<input type="hidden" name="sendMode" value=${modes[0][0]}>`
    : modes.length > 1
      ? html`<label class="field">Wie möchtest du starten?<select name="sendMode">
        ${modes.map(([value, label]) => html`<option value=${value}>${label}</option>`)}
      </select></label>` : nothing;
  return html`<form id="onboard-form">
    <p class="notice">${pixelIcon(state.production ? 'shield' : 'flask', 15)} <span data-setup-notice></span></p>
    <p class="hint">Die <a class="source" href="/datenschutz" target="_blank" rel="noopener noreferrer"
      aria-label="Datenschutzhinweise (neuer Tab)">Datenschutzhinweise</a> erklären, wie wir deine Angaben verwenden.</p>
    ${!state.account && !state.production ? html`<div class="sample-choice"><div><strong>Erst ausprobieren?</strong>
      <small>Vier Fälle mit automatischen Testantworten.</small></div>
      <button type="button" class="btn tiny" data-act="sample">Probelauf starten</button></div>` : nothing}
    <label class="field">Vor- und Nachname<input name="name" autocomplete="name" maxlength="120" required></label>
    <label class="field">E-Mail-Adresse<input type="email" name="email" autocomplete="email" maxlength="200"
      .value=${state.account?.email ?? ''} required ?readonly=${state.account?.emailVerified}></label>
    <div class="twocol"><label class="field">Wo wohnst du?<select name="country" id="on-country">
      ${state.countries.map((country) => html`<option value=${country} ?selected=${country === 'DE'}>${countryName(country)}</option>`)}
    </select></label><label class="field">Wie oft sollen wir prüfen?<select name="intervalMonths">
      <option value="3">Alle 3 Monate</option><option value="2">Alle 2 Monate</option></select></label></div>
    ${modeSelector}
    ${state.pilotAvailable ? html`<div id="pilot-field" hidden><label class="field">Einladungscode für den Versand
      <input name="pilotCode" autocomplete="off" maxlength="100" type="password" aria-describedby="pilot-hint"></label>
      <button type="button" class="btn tiny" data-act="check-invite">Anbieter anzeigen</button><p class="hint" id="pilot-hint"></p></div>` : nothing}
    <div id="on-targets"></div>
    <fieldset id="setup-identifiers" class="signature-panel" hidden><legend>${pixelIcon('file', 18)}Weitere persönliche Angaben</legend>
      <p>Die gewählten Anbieter können diese Angaben zur Zuordnung brauchen. Ergänze, was auf dich zutrifft.</p>
      <label class="field" data-identifier="address">Postanschrift<input name="address" maxlength="240" autocomplete="street-address"></label>
      <label class="field" data-identifier="birthDate">Geburtsdatum<input type="date" name="birthDate" max=${new Date().toISOString().slice(0, 10)} autocomplete="bday"></label>
      <label class="field" data-identifier="phone">Telefonnummer mit Ländervorwahl<input type="tel" name="phone" maxlength="36" placeholder="+49 …" autocomplete="tel"></label>
      <label class="field" data-identifier="profileUrl">Link zu deinem Eintrag beim Anbieter<input type="url" name="profileUrl" maxlength="512" placeholder="https://…"></label>
      ${state.account?.emailVerified && state.profileDataAvailable ? html`<div data-identifier="advertisingId" data-profile-data-editor hidden>${advertisingIdForm()}</div>` : nothing}
    </fieldset>
    <details id="on-work" hidden><summary>Berufliche Kontaktdaten · freiwillig</summary>
      <p class="hint">Diese Anbieter ordnen Anfragen einer beruflichen E-Mail-Adresse zu.</p>
      <label class="check"><input type="checkbox" name="workEmail">Die oben eingegebene E-Mail-Adresse nutze ich beruflich.</label>
      <div id="linked-profile-setup" data-profile-data-editor hidden><p class="hint">Du kannst auch eine berufliche Adresse per Code bestätigen. Markiere sie dafür als beruflich.</p>
        <p id="linked-work-count" class="hint" role="status"></p>${linkedEmailForm()}</div>
      <div id="on-work-targets"></div>
    </details>
    <div id="on-proof"></div>
    <div id="future-coverage" hidden>
      <label class="check"><input type="checkbox" name="futureBrokers" disabled aria-describedby="future-coverage-hint">
        <span data-future-coverage-label>Weitere freigegebene Anbieter automatisch aufnehmen</span></label>
      <p class="hint" id="future-coverage-hint">Zur Zuordnung verwenden wir deinen Namen und deine bestätigte Konto-E-Mail. Abgewählte Anbieter bleiben ausgenommen.</p>
    </div>
    <div id="recipient-consent" hidden><label class="check"><input type="checkbox" name="trackRecipients" disabled>Nach der Weitergabe meiner Daten fragen</label>
      <p class="hint">Bei E-Mail-Löschanfragen fragen wir mit, wen der Anbieter über die Löschung informiert hat.</p></div>
    <div id="on-signature"></div><p class="error" role="alert"></p>
    <div class="actions"><button class="btn primary" type="submit">${pixelIcon('shield', 16)}<span data-setup-submit-label>Unterschreiben und starten</span></button></div>
  </form><form id="onboarding-profile-entries"></form>`;
}

export function brokerChoices(choices: readonly { broker: Broker }[], checked: ReadonlySet<FormDataEntryValue>) {
  return choices.map(({ broker }) => html`<label class="check"><input type="checkbox" name="brokers"
    value=${broker.id} .checked=${checked.has(broker.id)}>${broker.name}</label>`);
}

export function additionalProof(brokers: readonly Broker[]) {
  return brokers.length ? html`<details><summary>Geprüften Zusatznachweis hinterlegen</summary>
    <p class="hint">Einzelne Anbieter verlangen ein eigenes Dokument. Hinterlege es hier, falls der Dienst es bereits geprüft hat.</p>
    <label class="field">Empfänger<select name="proofBroker">
      ${brokers.map((broker) => html`<option value=${broker.id}>${broker.name}</option>`)}
    </select></label><label class="field">Unterschriebene PDF, maximal 512 KB<input type="file" name="proofFile" accept="application/pdf"></label>
  </details>` : nothing;
}
