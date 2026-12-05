import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { dashboardViews } from './navigation.ts';
import { actionButton, caseStatusLabel, formatDay, pixelIcon, statusStyle } from './presentation.ts';
import type { DashboardEvent, DashboardState } from './types.ts';

type ActivityContext = Pick<DashboardState, 'cases' | 'brokers' | 'states'>;

const eventLabels: Readonly<Record<string, string>> = {
  profile: 'Profil aktualisiert',
  cycle: 'Schutzlauf geprüft',
  deadline: 'Wiedervorlage',
  office: 'Durch den Dienst betreut',
  drp: 'Automatischer Partnerantrag',
  followup: 'Nachfrage',
  delivered: 'Mailserver erreicht',
  dispatch_accepted: 'Versand bestätigt',
  reply: 'Antwort eingegangen',
  delivery_error: 'Zustellung fehlgeschlagen',
};

export function eventList(events: readonly DashboardEvent[], { cases, brokers, states }: ActivityContext) {
  if (!events.length) return html`<p class="empty">Noch keine Aktivitäten.</p>`;
  return repeat(events, ({ id }) => id, (event) => {
    const request = cases.find(({ id }) => id === event.caseId);
    const broker = request && brokers.find(({ id }) => id === request.broker);
    const [tone, glyph] = Object.hasOwn(statusStyle, event.kind) ? statusStyle[event.kind] : ['slate', 'activity'];
    const label = caseStatusLabel(event.kind, states, eventLabels[event.kind] || 'Aktivität');
    return html`
      <button class="event" type="button" data-case=${request?.id ?? nothing} data-nav=${request ? nothing : 'profile'}>
        <span class=${`item-icon ${tone}`}>${pixelIcon(glyph, 16)}</span>
        <span><span class="event-title">${label}</span><span class="event-meta">${broker?.name || 'Arbeitsbereich'}</span></span>
        <span class="event-time">${formatDay(event.at)}</span>
      </button>`;
  });
}

export function activityView(state: ActivityContext & Pick<DashboardState, 'events'>) {
  return html`
    <div class="heading"><div><h1>${dashboardViews.activity.title}</h1></div>${actionButton('export', 'Verlauf exportieren', 'download')}</div>
    <section class="card">${eventList(state.events, state)}</section>`;
}
