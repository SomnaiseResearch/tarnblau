import { html, nothing, svg } from 'lit';
import { iconGlyph } from '../shared/icons.ts';
import type { Broker, DashboardState } from './types.ts';

export const formatDay = (d: Date | string | number, full = false) =>
  new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: full ? 'long' : 'short',
    ...(full ? { year: 'numeric' } : {}),
  }).format(new Date(d));

export const statusStyle: Readonly<Record<string, readonly [string, string]>> = {
  confirmed: ['mint', 'shield'],
  unlisted: ['blue', 'file'],
  sent: ['blue', 'send'],
  delivered: ['blue', 'inbox'],
  testing: ['slate', 'flask'],
  queued: ['slate', 'file'],
  received: ['blue', 'inbox'],
  reply: ['blue', 'inbox'],
  action: ['blue', 'search'],
  review: ['blue', 'search'],
  declined: ['rose', 'close'],
  restricted: ['slate', 'lock'],
  suppressed: ['mint', 'lock'],
  remote_revoked: ['neutral', 'undo'],
  drp: ['blue', 'link'],
  extended: ['blue', 'calendar'],
  no_match: ['neutral', 'search'],
  profile: ['slate', 'user'],
  cycle: ['slate', 'calendar'],
  deadline: ['amber', 'clock'],
};

export function unlistedLabel(language = document.documentElement.lang) {
  return /^en(?:-|$)/i.test(language) ? 'Listing removed' : 'Eintrag entfernt';
}

export function caseStatusLabel(status: string, states: DashboardState['states'], fallback = status) {
  return status === 'unlisted' ? unlistedLabel() : states[status] || fallback;
}

export const labelRoute = { email: 'E-Mail', form: 'Formular', portal: 'Portal' };
export const routeIcon = { email: 'send', form: 'file', portal: 'link' };
export const euList = 'AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');

export const fits = (broker: Pick<Broker, 'regions'>, country: string) =>
  broker.regions.includes(country) ||
  (euList.includes(country) && broker.regions.includes('EU')) ||
  (country === 'US-CA' && broker.regions.includes('US'));

export const brokerInitials = (name: string) => name
  .replace('Deutsche Post Direkt', 'DP')
  .split(/\s/)
  .slice(0, 2)
  .map(word => word[0])
  .join('')
  .toUpperCase();

export function countryName(country: string) {
  if (country === 'EU') return 'EU-weit';
  if (country === 'US-CA') return 'USA · Kalifornien';
  return new Intl.DisplayNames('de', { type: 'region' }).of(country);
}

export function brokerOperation(broker: Broker, hasPersonalRoute: boolean) {
  if (broker.dispatch === 'mandate') return 'Per E-Mail automatisierbar';
  if (broker.dispatch === 'signed_mandate') return 'Mit unterschriebener Vollmacht';
  return hasPersonalRoute ? 'Aus eigenem Gmail-Postfach' : 'Betreutes Verfahren';
}

export const pilotExpired = (state: Pick<DashboardState, 'awaitingCoverage' | 'mode' | 'pilotValidUntil'>) =>
  state.mode === 'live' && !state.awaitingCoverage && (!state.pilotValidUntil || state.pilotValidUntil <= Date.now());

export function deliveryNotice(state: Pick<DashboardState, 'mandate' | 'mandateAgentChanged' | 'automaticDeliveryUnavailable'>) {
  if (!state.mandate) return null;
  if (state.mandateAgentChanged)
    return 'Deine Vollmacht gilt für den früheren Betreiber. Der Dienst hat die Übermittlung gestoppt. Im Profil kannst du deine Daten exportieren oder den Auftrag widerrufen.';
  if (state.automaticDeliveryUnavailable)
    return 'Der Versand wartet auf eine neue Freigabe. Deine bisherigen Anfragen und Antworten bleiben sichtbar.';
  return null;
}

export const beforeFirstProvider = (state: Pick<DashboardState, 'automatic' | 'cases' | 'mode'>) =>
  state.mode === 'live' && state.automatic && state.cases.length === 0;

export function actionButton(id: string, label: string, glyph?: string, primary = false) {
  return html`<button type="button" class=${primary ? 'btn primary' : 'btn'} data-act=${id}>${glyph ? pixelIcon(glyph, 16) : nothing}${label}</button>`;
}

export function pixelIcon(name: string, size = 18) {
  const { shape, detail } = iconGlyph(name);
  return html`<svg class="pixel-icon" width=${size} height=${size} viewBox="0 0 16 16" shape-rendering="crispEdges"
    fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d=${shape}></path>
    ${detail ? svg`<path d=${detail} opacity=".55"></path>` : nothing}</svg>`;
}
