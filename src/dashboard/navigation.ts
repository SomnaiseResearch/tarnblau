import { html, nothing, render } from 'lit';
import { pixelIcon } from './presentation.ts';

export const dashboardViews = {
  overview: { title: 'Übersicht', label: 'Übersicht', icon: 'grid', primary: true },
  cases: { title: 'Löschanfragen', label: 'Anfragen', icon: 'inbox', primary: true },
  brokers: { title: 'Anbieter', label: 'Anbieter', icon: 'db', primary: true },
  activity: { title: 'Aktivität', label: 'Aktivität', icon: 'activity', primary: false },
  profile: { title: 'Profil & Auftrag', label: 'Profil', icon: 'user', primary: true },
} as const;

export type DashboardView = keyof typeof dashboardViews;

export function viewFromHash(hash: string): DashboardView {
  const view = hash.slice(1);
  return Object.hasOwn(dashboardViews, view) ? view as DashboardView : 'overview';
}

export function renderNavigation(container: HTMLElement, view: DashboardView, hasAccount: boolean) {
  const links = Object.entries(dashboardViews).filter(([, page]) => page.primary);
  render(html`
    <a href="#overview" class="brand" aria-label="Vergissmich – Übersicht">
      <img class="brand-mark" src="/assets/mark.svg" width="38" height="38" alt="">
      <span>Vergissmich</span>
    </a>
    <nav class="main-nav" aria-label="Hauptnavigation">
      ${links.map(([id, page]) => html`<a class="nav" href=${'#' + id} aria-current=${view === id ? 'page' : nothing}>
        ${pixelIcon(page.icon, 17)}<span>${page.label}</span>
      </a>`)}
    </nav>
    <div class="top-tools">
      <button type="button" class="iconbtn" data-act="find" aria-label="Anbieter oder Seite suchen">${pixelIcon('search')}</button>
      ${hasAccount ? nothing : html`<a class="btn tiny entry-link" href="/anmelden">Anmelden</a>`}
    </div>
  `, container);
}
