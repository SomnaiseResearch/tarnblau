import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { eventList } from './activity-view.ts';
import { casesTable, isOpenCase } from './cases-view.ts';
import { actionButton, beforeFirstProvider, deliveryNotice, formatDay, pilotExpired, pixelIcon, unlistedLabel } from './presentation.ts';
import type { DashboardState } from './types.ts';

type OverviewState = Pick<DashboardState, 'setupRequired' | 'demo' | 'mandate' | 'signatureRequired' | 'pilotValidUntil' |
  'paused' | 'mode' | 'gmailConnected' | 'nextRun' | 'profile' | 'automatic' | 'cases' | 'events' | 'brokers' | 'states' |
  'awaitingCoverage' | 'futureCoverage' | 'mandateAgentChanged' | 'automaticDeliveryUnavailable'>;

const setupSteps = [
  { glyph: 'user', title: 'Daten eingeben', copy: 'Aus deinem Wohnsitz ergibt sich, welche Anbieter für dich relevant sind.' },
  { glyph: 'stamp', title: 'Einmal unterschreiben', copy: 'Mit deiner Vollmacht können wir Anfragen in deinem Namen stellen.' },
  { glyph: 'shield', title: 'Wir kümmern uns', copy: 'Wir senden Anfragen, fragen nach und zeigen dir, was erledigt ist.' },
] as const;

const heroImage = html`<img class="hero-img" src="/assets/vergissmeinnicht.webp" alt="" width="960" height="600">`;

function cycleInfo(state: OverviewState) {
  if (state.demo) return 'Beispielrhythmus · Alle 3 Monate';
  if (!state.mandate) return 'Auftrag widerrufen';
  if (state.mandateAgentChanged) return 'Versand nach Betreiberwechsel gestoppt';
  if (state.signatureRequired) return 'Wartet auf deine Unterschrift';
  if (state.paused) return 'Schutzlauf pausiert';
  if (state.automaticDeliveryUnavailable) return 'Versand wartet auf Freigabe';
  if (pilotExpired(state)) return 'Mandat abgelaufen';
  if (state.mode === 'gmail' && !state.gmailConnected) return 'Wartet auf Gmail-Verbindung';
  return state.nextRun && state.cases.length ? 'Nächster Lauf am ' + formatDay(state.nextRun, true) : 'Schutz aktiv';
}

function protectionStatus(state: OverviewState) {
  if (state.demo) return 'Demoansicht';
  if (state.profile?.sample) return 'Automatischer Probelauf';
  if (state.mode === 'test') return 'Testbetrieb';
  if (state.mode === 'gmail') return 'Eigenes Postfach';
  if (state.mandate && (state.mandateAgentChanged || state.automaticDeliveryUnavailable)) return 'Schutzauftrag';
  return state.automatic ? 'Automatischer Schutz' : 'Pilotbetrieb';
}

function firstProviderView(state: OverviewState) {
  const notice = deliveryNotice(state);
  const waiting = !!state.mandate && !notice && !state.paused && state.awaitingCoverage && state.futureCoverage !== false;
  const status = !state.mandate ? 'Auftrag widerrufen'
    : state.mandateAgentChanged ? 'Versand nach Betreiberwechsel gestoppt'
    : state.paused ? 'Schutzauftrag pausiert'
    : waiting ? 'Wartet auf freigegebene Anbieter'
    : state.futureCoverage === false ? 'Aufnahme ausgeschaltet' : 'Auftrag eingerichtet';
  return html`
    <section class="hero setup-hero" data-first-provider>${heroImage}
      <div class="hero-copy">
        <div class="eyebrow">Schutzstatus · ${status}</div>
        <h1 class="hero-title">${waiting ? 'Dein Schutzauftrag ist eingerichtet' : status}</h1>
        ${notice ? html`<p>${notice}</p>` : waiting
          ? html`<p>Sobald ein passender Anbieter für deinen Wohnsitz freigegeben ist, nehmen wir ihn automatisch auf.</p>`
          : nothing}
        ${actionButton('profile', 'Auftrag verwalten', 'shield', true)}
      </div>
    </section>
    ${waiting ? html`<section class="setup-steps" aria-label="Stand deines Schutzauftrags">
      <article class="card"><span class="item-icon blue">${pixelIcon('user', 18)}</span><div><h2>Profil eingerichtet</h2>
        <p>Deine Angaben sind hinterlegt.</p></div></article>
      <article class="card"><span class="item-icon blue">${pixelIcon('stamp', 18)}</span><div><h2>Vollmacht unterschrieben</h2>
        <p>Wir dürfen Löschanfragen in deinem Namen stellen.</p></div></article>
      <article class="card"><span class="item-icon blue">${pixelIcon('clock', 18)}</span><div><h2>Anbieterfreigabe ausstehend</h2>
        <p>Mit der ersten passenden Freigabe beginnt die Bearbeitung.</p></div></article>
    </section>` : nothing}`;
}

export function overviewView(state: OverviewState, period: number) {
  if (state.setupRequired) return html`
    <section class="hero setup-hero">${heroImage}
      <div class="hero-copy">
        <h1 class="hero-title">Dein Datenschutz beginnt hier.</h1>
        <p>Gib deine Daten ein und unterschreibe einmal. Danach übernehmen wir die Löschanfragen auf freigegebenen Wegen.</p>
        ${actionButton('onboard', 'Schutzprofil anlegen', 'shield', true)}
      </div>
    </section>
    <section class="setup-steps" aria-label="Ablauf nach der Beauftragung">
      ${setupSteps.map(({ glyph, title, copy }) => html`
        <article class="card"><span class="item-icon blue">${pixelIcon(glyph, 18)}</span><div><h2>${title}</h2><p>${copy}</p></div></article>`)}
    </section>`;
  if (state.awaitingCoverage || beforeFirstProvider(state)) return firstProviderView(state);

  const total = state.cases.length;
  const notice = deliveryNotice(state);
  const confirmed = state.cases.filter(({ status, erasureConfirmed }) =>
    status === 'confirmed' || (status === 'suppressed' && erasureConfirmed)).length;
  const unlisted = state.cases.filter(({ status }) => status === 'unlisted').length;
  const open = state.cases.filter(isOpenCase).length;
  const percent = total ? Math.round((confirmed / total) * 100) : 0;
  const stats = [
    { key: 'all', glyph: 'db', tone: 'slate', label: 'Anbieter', count: total, note: 'in deinem Schutzprofil' },
    { key: 'open', glyph: 'send', tone: 'blue', label: 'In Bearbeitung', count: open, note: 'offene Fälle' },
    { key: 'confirmed', glyph: 'shield', tone: 'mint', label: 'Löschungen', count: confirmed,
      note: state.mode === 'gmail' ? 'Belege erfasst' : 'vom Broker bestätigt' },
  ];
  if (unlisted) stats.push({
    key: 'unlisted', glyph: 'file', tone: 'blue', label: unlistedLabel(), count: unlisted,
    note: 'in öffentlichen Verzeichnissen',
  });
  return html`
    <section class="hero">${heroImage}
      <div class="hero-copy">
        <div class="eyebrow">Schutzstatus · ${protectionStatus(state)}</div>
        <h1 class="hero-title">Dein Fortschritt</h1>
        <div class="hero-metric"><strong>${percent}<span>%</span></strong><small>der Anfragen mit bestätigter Löschung</small></div>
        <div class="bar" aria-hidden="true"><i style=${`width:${percent}%`}></i></div>
        <div class="cycle-chip">${pixelIcon('calendar', 13)}${cycleInfo(state)}</div>
      </div>
    </section>
    ${notice ? html`<p class="notice">${notice}</p>` : nothing}
    <section class="stats" ?data-directory-stat=${unlisted > 0} aria-label="Kennzahlen">
      ${stats.map(({ key, glyph, tone, label, count, note }) => html`
        <button class="stat" type="button" data-filter=${key}>
          <span class="row"><span class="stat-label">${label}</span><span class=${`stat-icon ${tone}`}>${pixelIcon(glyph, 24)}</span></span>
          <strong>${count}</strong><small>${note}</small>
        </button>`)}
    </section>
    <div class="panels">
      <section class="card">
        <div class="card-head">
          <div><h2>Verlauf</h2><p>Anfragen und Löschbestätigungen</p></div>
          <select class="period" id="period" aria-label="Zeitraum">
            ${[7, 30, 90].map((days) => html`<option value=${days} ?selected=${period === days}>${days} Tage</option>`)}
          </select>
        </div>
        ${keyed(period, html`<div data-history-chart></div>`)}
        <div class="legend"><span><i></i>Anfragen</span><span><i></i>Löschbestätigungen</span></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Letzte Aktivität</h2><button class="inline-link" type="button" data-act="activity">Alle ansehen</button></div>
        <div class="events">${eventList(state.events.slice(0, 3), state)}</div>
      </section>
    </div>
    <div class="section-head"><h2>Aktuelle Löschanfragen</h2><button class="inline-link" type="button" data-act="cases">Alle Anfragen</button></div>
    ${casesTable(state.cases.slice(0, 4), state)}`;
}
