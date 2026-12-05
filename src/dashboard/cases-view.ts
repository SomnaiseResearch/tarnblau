import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { actionButton, brokerInitials, deliveryNotice, formatDay, labelRoute, pixelIcon, statusStyle } from './presentation.ts';
import type { DashboardCase, DashboardState } from './types.ts';

const filters = [
  { key: 'all', label: 'Alle', glyph: 'db' },
  { key: 'open', label: 'In Bearbeitung', glyph: 'send' },
  { key: 'confirmed', label: 'Bestätigt', glyph: statusStyle.confirmed[1] },
  { key: 'no_match', label: 'Kein Treffer', glyph: statusStyle.no_match[1] },
  { key: 'declined', label: 'Abgelehnt', glyph: statusStyle.declined[1] },
  { key: 'restricted', label: 'Werbesperre', glyph: statusStyle.restricted[1] },
  { key: 'suppressed', label: 'Dauerhafte Sperre', glyph: statusStyle.suppressed[1] },
] as const;

export type CaseFilter = typeof filters[number]['key'];
export const isCaseFilter = (filter: string | undefined): filter is CaseFilter => filters.some(({ key }) => key === filter);

const openStates = new Set(['queued', 'sent', 'delivered', 'received', 'testing', 'review', 'action']);
export const isOpenCase = (request: DashboardCase) => openStates.has(request.status);

type CaseContext = Pick<DashboardState, 'brokers' | 'states'>;

export function casesTable(cases: readonly DashboardCase[], { brokers, states }: CaseContext) {
  if (!cases.length) return html`<p class="empty">Keine Vorgänge für diese Auswahl.</p>`;
  return html`
    <div class="tablebox"><table class="table">
      <thead><tr><th>Datenbroker</th><th>Status</th><th>Aktualisiert</th><th><span class="secondary">Kontaktweg</span></th></tr></thead>
      <tbody>${repeat(cases, ({ id }) => id, (request) => {
        const broker = brokers.find(({ id }) => id === request.broker);
        const name = broker?.name ?? request.broker;
        const [tone, glyph] = Object.hasOwn(statusStyle, request.status) ? statusStyle[request.status] : ['neutral', 'file'];
        return html`
          <tr>
            <td><button class="broker-btn" type="button" data-case=${request.id}>
              <span class="broker-mark" aria-hidden="true">${brokerInitials(name)}</span>${name}
            </button></td>
            <td><span class=${`pill ${tone}`}>${pixelIcon(glyph, 13)}${states[request.status] || request.status}</span>
              ${request.replyPending ? html`<span class="item-sub">Antwort wird geprüft</span>` : nothing}</td>
            <td>${formatDay(request.updated)}</td>
            <td class="secondary">${broker ? labelRoute[broker.route] : '—'}</td>
          </tr>`;
      })}</tbody>
    </table></div>`;
}

export function casesView(state: CaseContext & Pick<DashboardState, 'awaitingCoverage' | 'cases' | 'futureCoverage' |
  'paused' | 'mandate' | 'mandateAgentChanged' | 'automaticDeliveryUnavailable'>, filter: CaseFilter) {
  const notice = deliveryNotice(state);
  if (!notice && state.awaitingCoverage && !state.cases.length && !state.paused && state.futureCoverage !== false)
    return html`<section class="card"><h2>Wartet auf freigegebene Anbieter</h2>
      <p>Hier siehst du die Löschanfragen, sobald wir deinen ersten Anbieter aufnehmen.</p></section>`;
  const cases = state.cases.filter((request) =>
    filter === 'all' || (filter === 'open' ? isOpenCase(request) : request.status === filter));
  return html`
    ${notice ? html`<p class="notice">${notice}</p>` : nothing}
    <div class="tools">
      <div class="tabs">${filters.map(({ key, label, glyph }) => html`
        <button class="tab" type="button" data-filter=${key} aria-pressed=${key === filter}>${pixelIcon(glyph, 14)}${label}</button>`)}</div>
      ${actionButton('export', 'Verlauf exportieren', 'download')}
    </div>
    ${casesTable(cases, state)}`;
}
