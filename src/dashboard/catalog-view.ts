import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { brokerInitials, brokerOperation, countryName, euList, fits, labelRoute, pixelIcon, routeIcon } from './presentation.ts';
import type { BrokerCatalog, CatalogCandidate, DashboardState } from './types.ts';

const modes = [
  { key: 'verified', glyph: 'db', label: 'Geprüfte Anbieter' },
  { key: 'more', glyph: 'link', label: 'Weitere Löschwege' },
  { key: 'candidates', glyph: 'search', label: 'In Prüfung' },
] as const;

export type CatalogMode = typeof modes[number]['key'];
export const isCatalogMode = (mode: string | undefined): mode is CatalogMode => modes.some(({ key }) => key === mode);

type CatalogViewState = Pick<DashboardState, 'brokers' | 'countries' | 'personalRoutes'> & {
  catalog: BrokerCatalog | null;
  mode: CatalogMode;
  query: string;
  region: string;
};

const extraRoutes = [
  {
    glyph: 'search',
    title: 'Google-Suchergebnisse',
    copy: 'Wenn Google deine Adresse, Telefonnummer oder andere persönliche Daten zeigt, kannst du die Entfernung des Treffers beantragen.',
    url: 'https://support.google.com/websearch/answer/11080680?hl=de',
    label: 'Entfernung bei Google',
  },
  {
    glyph: 'link',
    title: 'Bing-Suchergebnisse',
    copy: 'In Europa kannst du einzelne Treffer zur Suche nach deinem Namen von Microsoft prüfen lassen.',
    url: 'https://www.microsoft.com/de-de/privacy/privacy-support-requests',
    label: 'Bing-Formular finden',
  },
  {
    glyph: 'clock',
    title: 'Veraltete Suchtreffer',
    copy: 'Ist die Information auf der ursprünglichen Website schon verschwunden, kannst du Google um eine Aktualisierung bitten.',
    url: 'https://support.google.com/webmasters/answer/7041154?hl=de',
    label: 'Treffer aktualisieren',
  },
] as const;

function catalogRows({ mode, query, region, brokers, catalog, personalRoutes }: CatalogViewState) {
  const isCandidate = mode === 'candidates';
  const possible = isCandidate
    ? (catalog?.candidates ?? []).filter(({ curatedId, reviewStatus }) => !curatedId && reviewStatus !== 'excluded')
    : brokers;
  const search = query.toLowerCase();
  const items = possible.filter((item) =>
    `${item.name} ${item.category}`.toLowerCase().includes(search) &&
    (region === 'all' || fits(item, region) ||
      (region === 'US' && item.regions.includes('US-CA')) ||
      (region === 'EU' && item.regions.some((country) => euList.includes(country)))));
  const localCount = !isCandidate && euList.includes(region)
    ? items.filter((item) => item.regions.includes(region)).length : null;

  return html`
    <p class="hint">${items.length} ${isCandidate ? 'Prüfkandidaten' : 'geprüfte Einträge'}${localCount === null
      ? nothing : ` · ${localCount} landesspezifisch · ${items.length - localCount} EU-weit`}</p>
    ${items.length ? html`
      <div class="tablebox"><table class="table">
        <thead><tr><th>Organisation</th><th>${isCandidate ? 'Kategorie' : 'Verfahren'}</th><th>Region</th><th>Details</th></tr></thead>
        <tbody>${repeat(items, (item) => item.id, (item) => {
          const broker = !isCandidate && 'agentPolicy' in item ? item : null;
          return html`<tr>
            <td><div class="broker-cell">
              <span class="broker-mark" aria-hidden="true">${brokerInitials(item.name)}</span>
              <div><strong>${item.name}</strong>${isCandidate ? nothing : html`<span class="item-sub">${item.category}</span>`}</div>
            </div></td>
            <td>${broker ? html`
              <span class="route-label">${pixelIcon(routeIcon[broker.route], 14)}${labelRoute[broker.route]}</span>
              <span class="item-sub">${brokerOperation(broker, !!personalRoutes?.[broker.id])}</span>` : item.category}</td>
            <td>${item.regions.join(' · ') || 'International, ungeprüft'}</td>
            <td><button class="inline-link" type="button"
              data-candidate=${isCandidate ? item.id : nothing} data-broker=${isCandidate ? nothing : item.id}
            >${pixelIcon('file', 14)}Ansehen</button></td>
          </tr>`;
        })}</tbody>
      </table></div>` : html`<p class="empty">Keine passenden Einträge.</p>`}`;
}

export function catalogPage(state: CatalogViewState) {
  return html`
    <div class="tabs">${modes.map(({ key, glyph, label }) => html`
      <button class="tab" type="button" data-cat=${key} aria-pressed=${state.mode === key}>
        ${pixelIcon(glyph, 15)}${key === 'verified' ? `${label} · ${state.brokers.length}` : label}
      </button>`)}</div>
    ${state.mode === 'more' ? html`
      <p class="hint">Diese Formulare gehören zu den Suchmaschinen. Wenn deine Angaben noch auf einer Website stehen, kann die Website selbst sie an der Quelle entfernen.</p>
      <section class="extra-routes" aria-label="Löschwege bei Suchmaschinen">
        ${extraRoutes.map(({ glyph, title, copy, url, label }) => html`
          <article class="card">
            <span class="item-icon blue">${pixelIcon(glyph, 20)}</span>
            <h2>${title}</h2><p>${copy}</p>
            <a class="source" href=${url} target="_blank" rel="noopener noreferrer">${label}</a>
          </article>`)}
      </section>` : html`
      <div class="tools">
        <label class="searchbox">${pixelIcon('search', 16)}
          <input type="search" id="catalog-search" aria-label="Anbieter suchen" placeholder="Anbieter suchen" .value=${live(state.query)}>
        </label>
        <select id="region" aria-label="Region filtern">
          <option value="all" ?selected=${state.region === 'all'}>Alle Regionen</option>
          ${['EU', ...state.countries].map((country) => html`
            <option value=${country} ?selected=${state.region === country}>${countryName(country)}</option>`)}
        </select>
      </div>
      <div id="catalog-rows">${catalogRows(state)}</div>`}`;
}

export function candidateDetails(candidate: CatalogCandidate) {
  return html`<span class="pill amber">In Prüfung</span>
    <p>${candidate.category} · ${candidate.regions.join(', ') || 'International, Region offen'}</p>
    <p>Wir prüfen, ob der Anbieter für Löschanfragen infrage kommt.</p>`;
}
