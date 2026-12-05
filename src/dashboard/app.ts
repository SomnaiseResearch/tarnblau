import { keyed } from 'lit/directives/keyed.js';
import { html, nothing, render as renderTemplate } from 'lit';
import type { TemplateResult } from 'lit';
import { eventSyncHeader, eventSyncVersion } from '../shared/event-sync.ts';
import { familyInvitationFromFragment, takeFamilyInvitation } from '../shared/family-invitation.ts';
import {
  deleteAccountForm, disconnectGmailDialog, existingSignatureForm, gmailDisconnectedLocally, intervalForm,
  issueRecoveryForm, recoveryCodeDialog, recoveryForm, renewalForm, renewalProof, renewRecoveryDialog,
  renderSearchResults, searchDialog, workspaceAction,
} from './action-dialogs.ts';
import { activityView, eventList } from './activity-view.ts';
import { brokerDetails, caseDetails } from './case-detail-ui.ts';
import { casesView, isCaseFilter } from './cases-view.ts';
import type { CaseFilter } from './cases-view.ts';
import { candidateDetails, catalogPage, isCatalogMode } from './catalog-view.ts';
import type { CatalogMode } from './catalog-view.ts';
import { createFamilyUi } from './family-ui.ts';
import { completeWorkspaceDelta, sameEventHistory, sameWorkspaceCatalog, stateEventCursor } from './event-history.ts';
import { readAuthorizationProof, requiredElement as $, textFields } from './forms.ts';
import { createProfileDataUi } from './profile-data-ui.ts';
import { profilePage as profilePageTemplate, unavailableWorkspace as unavailableWorkspaceTemplate } from './profile-page.ts';
import { errorMessage } from './types.ts';
import { createOnboarding } from './onboarding/form.ts';
import { authorizationTerms } from './onboarding/offer.ts';
import { signaturePanel } from './onboarding/view.ts';
import { createHistoryChart } from './history-chart.ts';
import { dashboardViews, renderNavigation, viewFromHash } from './navigation.ts';
import type { DashboardView } from './navigation.ts';
import { overviewView } from './overview-view.ts';
import { pixelIcon, formatDay as day } from './presentation.ts';
import type {
  BrokerCatalog, CaseDetail,
  DashboardState, DashboardStateResponse, PilotPreview,
} from './types.ts';

const dialog = () => $<HTMLDialogElement>('#dialog');
$('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  $('#content').focus();
});
let S: DashboardState,
  view: DashboardView = 'overview',
  filter: CaseFilter = 'all',
  query = '',
  catalogMode: CatalogMode = 'verified',
  region = 'all',
  period = 30,
  catalog: BrokerCatalog | null = null,
  lastFocus: Element | null = null;
let suppressRefresh = false;
let sessionEnded = false;
const br = (id: string) => S.brokers.find((b) => b.id === id);
const row = (id: string | null) => S.cases.find((c) => c.id === id);
let toastTimer: ReturnType<typeof setTimeout>;
function showToast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
async function api<Result>(url: string, body?: Readonly<Record<string, unknown>>, headers?: Record<string, string>): Promise<Result> {
  const path = new URL(url, location.origin);
  const requiresAccount = location.pathname === '/app' && !path.pathname.startsWith('/api/auth/');
  if (requiresAccount) path.searchParams.set('account', 'required');
  if (location.pathname === '/demo' && (path.pathname === '/api/state' || path.pathname.startsWith('/api/cases/')))
    path.searchParams.set('demo', 'public');
  const options: RequestInit = body === undefined
    ? { headers }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  if (document.documentElement.dataset.publicDemo === 'true') options.credentials = 'omit';
  const res = await fetch(path, options);
  const json: unknown = await res.json();
  if (res.status === 401 && requiresAccount) {
    sessionEnded = true;
    if (S) delete S.eventSync;
    location.replace('/anmelden');
  }
  if (!res.ok) {
    const detail = json && typeof json === 'object' && 'error' in json && json.error;
    throw Object.assign(Error(typeof detail === 'string' ? detail : 'Anfrage fehlgeschlagen.'), { status: res.status });
  }
  return json as Result;
}
let modalRevision = 0;
function modal(title: string, content: TemplateResult) {
  const dlg = dialog();
  if (!dlg.open) lastFocus = document.activeElement;
  renderTemplate(html`<div class="modal-head"><h2 id="modal-title">${title}</h2>
    <button class="iconbtn" data-act="close" aria-label="Schließen">${pixelIcon('close')}</button></div>
    <div class="modal-body">${keyed(++modalRevision, content)}</div>`, $('#modal'));
  dlg.setAttribute('aria-labelledby', 'modal-title');
  if (!dlg.open) dlg.showModal();
}
function close(restoreFocus = true) {
  if (!restoreFocus) lastFocus = null;
  const dlg = dialog();
  if (dlg.open) dlg.close();
}
dialog().addEventListener('close', () => { if (lastFocus instanceof HTMLElement && lastFocus.isConnected) lastFocus.focus(); });
dialog().addEventListener('click', (ev) => {
  const dlg = dialog();
  if (ev.target === dlg) {
    const r = dlg.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) close();
  }
});
function go(v: string) {
  const hash = '#' + v;
  if (location.hash !== hash) location.hash = hash;
  else route(true);
}
function route(focusContent = false) {
  view = viewFromHash(location.hash);
  if (!S) return;
  if (focusContent) close(false);
  render();
  if (focusContent) $('#content').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => route(true));
function profilePage() {
  return profilePageTemplate(S);
}
function unavailableWorkspace() {
  return unavailableWorkspaceTemplate(S);
}
const chart = createHistoryChart(document);
type WorkspacePage = TemplateResult | typeof nothing;
const dashboardPages: Record<DashboardView, () => WorkspacePage> = {
  overview: () => overviewView(S, period),
  cases: () => casesView(S, filter),
  brokers: () => catalogPage({
    brokers: S.brokers, countries: S.countries, personalRoutes: S.personalRoutes,
    mode: catalogMode, query, region, catalog,
  }),
  activity: () => activityView(S),
  profile: profilePage,
};
function renderWorkspace(content: HTMLElement, page: WorkspacePage) {
  if (!content.hasAttribute('data-dashboard-mounted')) {
    content.replaceChildren();
    content.dataset.dashboardMounted = '';
  }
  renderTemplate(page, content);
}
function render() {
  renderNavigation($('#top'), view, !!S.account);
  const content = $('#content');
  content.setAttribute('aria-label', dashboardViews[view].title);
  renderWorkspace(content, S.workspaceUnavailable ? unavailableWorkspace() : dashboardPages[view]());
  const historyView = content.querySelector<HTMLElement>('[data-history-chart]');
  if (historyView) chart(historyView, S.cases, S.events, period);
}
async function inspectCase(id: string) {
  const request = row(id);
  if (!request) return;
  const detail = await api<CaseDetail>('/api/cases/' + encodeURIComponent(id));
  const history = S.events.filter((event) => event.caseId === id);
  modal(detail.broker.name, caseDetails(detail, request, history, S));
}
function searchModal() {
  modal('Arbeitsbereich durchsuchen', searchDialog());
  renderSearchResults($('#global-results'), S.brokers, '');
  $('#global-query').focus();
}
function showRecoveryCode(code: string) {
  modal('Dein Wiederherstellungscode', recoveryCodeDialog(code, !!S.account));
}
function existingAuthorizationTerms() {
  const directory = S.cases.some(({ broker }) => br(broker)?.removalScope === 'directory_listing');
  return authorizationTerms(S, 'live', { directory });
}
let verifiedRenewalCode: string | null = null;
let renewalRevision = 0;
function clearRenewalPreview(form: HTMLFormElement) {
  verifiedRenewalCode = null;
  $('#renewal-details', form).textContent = '';
  renderTemplate(renewalProof([]), $('#renewal-proof', form));
  $<HTMLInputElement>('input[name="consent"]', form).checked = false;
  $<HTMLButtonElement>('#renew-submit', form).disabled = true;
  return ++renewalRevision;
}
function exportData() {
  const a = document.createElement('a');
  a.href = '/api/export';
  a.download = 'datenschutz-arbeitsbereich.json';
  a.click();
}
document.addEventListener('submit', async (ev) => {
  const f = ev.target;
  if (!(f instanceof HTMLFormElement)) return;
  if (f.dataset.familyForm) {
    await familyUi.submit(ev);
    return;
  }
  if (
    ![
      'interval-form',
      'recover-form',
      'issue-recovery-form',
      'sign-existing-form',
      'delete-account-form',
      'renew-form',
    ].includes(f.id)
  )
    return;
  ev.preventDefault();
  if (f.dataset.submitting === 'true') return;
  const form = new FormData(f);
  const submittedRenewalRevision = renewalRevision;
  const data = textFields(form);
  const button = $<HTMLButtonElement>('button[type=submit]', f);
  button.disabled = true;
  f.dataset.submitting = 'true';
  suppressRefresh = true;
  try {
    if (f.id === 'sign-existing-form') {
      const terms = existingAuthorizationTerms();
      if (!terms) throw Error('Der Versand durch den Dienst ist gerade nicht verfügbar.');
      const { version, agent } = terms;
      S = await api<DashboardState>('/api/authorization', { signature: { name: data.signatureName, version, agent } });
      close();
      render();
      showToast('Vollmacht unterschrieben. Wir übernehmen ab hier.');
      return;
    }
    if (f.id === 'delete-account-form') {
      await api('/api/auth/delete', { password: data.password });
      location.replace('/registrieren');
      return;
    }
    if (f.id === 'recover-form') {
      const recovered = await api<{ code: string; state: DashboardState }>('/api/recover', { code: data.code?.trim() ?? '' });
      S = recovered.state;
      render();
      showRecoveryCode(recovered.code);
      return;
    }
    if (f.id === 'issue-recovery-form') {
      f.reset();
      const { code } = await api<{ code: string }>('/api/recovery-code', { password: data.password });
      S.recoveryConfigured = true;
      if (f.isConnected && dialog().open) showRecoveryCode(code);
      return;
    }
    if (f.id === 'renew-form') {
      const proof = await readAuthorizationProof(f, data.proofBroker);
      const code = data.pilotCode?.trim() ?? '';
      if (!f.isConnected || !dialog().open || submittedRenewalRevision !== renewalRevision || verifiedRenewalCode !== code ||
          $<HTMLInputElement>('input[name="pilotCode"]', f).value.trim() !== code)
        throw Error('Prüfe zuerst den Verlängerungscode.');
      S = await api<DashboardState>('/api/pilot-renew', {
        pilotCode: code,
        consent: data.consent === 'on',
        proof,
      });
      close();
      render();
      showToast('Pilotmandat verlängert.');
    } else {
      S = await api<DashboardState>('/api/interval', { months: Number(data.months) });
      close();
      render();
      showToast('Rhythmus gespeichert.');
    }
  } catch (err) {
    const el = f.querySelector('.error');
    if (el) el.textContent = errorMessage(err);
    else showToast(errorMessage(err));
  } finally {
    delete f.dataset.submitting;
    button.disabled = false;
    suppressRefresh = false;
  }
});
document.addEventListener('input', (ev) => {
  if (!(ev.target instanceof HTMLInputElement)) return;
  if (ev.target.name === 'pilotCode' && ev.target.form?.id === 'renew-form') clearRenewalPreview(ev.target.form);
  if (ev.target.id === 'catalog-search') {
    query = ev.target.value;
    render();
  }
  if (ev.target.id === 'global-query') renderSearchResults($('#global-results'), S.brokers, ev.target.value);
});
document.addEventListener('change', (ev) => {
  if (!(ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement)) return;
  if (ev.target.id === 'period') {
    period = Number(ev.target.value);
    render();
    $('#period').focus();
  }
  if (ev.target.id === 'region') {
    region = ev.target.value;
    render();
  }
});
document.addEventListener('click', async (ev) => {
  if (!(ev.target instanceof Element)) return;
  const el = ev.target.closest<HTMLElement>('button,a');
  if (!el) return;
  const d = el.dataset,
    act = d.act;
  try {
    if (d.nav) return go(d.nav);
    if (isCaseFilter(d.filter)) {
      filter = d.filter;
      return view === 'cases' ? render() : go('cases');
    }
    if (isCatalogMode(d.cat)) {
      catalogMode = d.cat;
      return render();
    }
    if (d.case) return await inspectCase(d.case);
    if (d.broker) {
      const b = br(d.broker);
      if (b) modal(b.name, brokerDetails(b, !!S.personalRoutes?.[b.id]));
      return;
    }
    if (d.candidate) {
      const b = catalog?.candidates.find((b) => b.id === d.candidate);
      if (!b) return;
      return modal(b.name, candidateDetails(b));
    }
    if (!act || !(el instanceof HTMLButtonElement)) return;
    if (act.startsWith('family-')) return await familyUi.click(act, el);
    if (act.startsWith('profile-data-')) return await profileDataUi.click(act, el);
    if (['activity', 'cases', 'profile'].includes(act)) {
      if (act === 'cases') filter = 'all';
      return go(act);
    }
    if (act === 'close') return close();
    if (act === 'logout') {
      await api('/api/auth/logout', {});
      location.replace('/anmelden');
      return;
    }
    if (act === 'delete-account')
      return modal('Konto dauerhaft löschen?', deleteAccountForm());
    if (act === 'onboard') {
      if (S.readOnlyDemo) return location.assign('/registrieren');
      return onboarding.open();
    }
    if (act === 'sign-existing') {
      const terms = existingAuthorizationTerms();
      if (!terms) return showToast('Der Versand durch den Dienst ist gerade nicht verfügbar.');
      return modal('Deine Vollmacht', existingSignatureForm(signaturePanel(terms)));
    }
    if (act === 'gmail-connect') return await connectGmail();
    if (act === 'gmail-disconnect')
      return modal('Gmail-Verbindung trennen?', disconnectGmailDialog());
    if (act === 'gmail-disconnect-confirm') {
      const result = await api<{ state: DashboardState; revoked: boolean }>('/api/gmail/disconnect', {});
      S = result.state;
      close();
      render();
      if (!result.revoked) return modal('Gmail lokal getrennt', gmailDisconnectedLocally());
      return showToast('Gmail-Verbindung getrennt.');
    }
    if (act === 'recover') return modal('Arbeitsbereich wiederherstellen', recoveryForm());
    if (act === 'recovery-code') {
      if (S.account) {
        return modal(
          S.recoveryConfigured ? 'Wiederherstellungscode erneuern' : 'Wiederherstellungscode erstellen',
          issueRecoveryForm(S.recoveryConfigured),
        );
      }
      if (S.recoveryConfigured)
        return modal('Wiederherstellungscode erneuern?', renewRecoveryDialog());
      const { code } = await api<{ code: string }>('/api/recovery-code', {});
      S.recoveryConfigured = true;
      return showRecoveryCode(code);
    }
    if (act === 'issue-recovery') {
      const { code } = await api<{ code: string }>('/api/recovery-code', {});
      S.recoveryConfigured = true;
      return showRecoveryCode(code);
    }
    if (act === 'download-recovery') {
      const code = $<HTMLInputElement>('#modal input').value;
      const href = URL.createObjectURL(new Blob([code + '\n'], { type: 'text/plain' }));
      const link = document.createElement('a');
      link.href = href;
      link.download = 'datenschutz-wiederherstellung.txt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      return;
    }
    if (act === 'renew-pilot') {
      modal('Pilotmandat verlängern', renewalForm());
      clearRenewalPreview($<HTMLFormElement>('#renew-form'));
      return;
    }
    if (act === 'check-renewal') {
      const form = $<HTMLFormElement>('#renew-form');
      const entry = $<HTMLInputElement>('input[name="pilotCode"]', form);
      const code = entry.value.trim();
      const revision = clearRenewalPreview(form);
      const isCurrent = () => form.isConnected && dialog().open && revision === renewalRevision && entry.value.trim() === code;
      el.disabled = true;
      try {
        const approved = await api<PilotPreview>('/api/pilot-renew-preview', { pilotCode: code });
        if (!isCurrent()) return;
        verifiedRenewalCode = code;
        const recipients = approved.brokers.map(br).filter((broker) => broker !== undefined);
        $('#renewal-details', form).textContent =
          recipients.map((b) => b.name).join(', ') + ' · Gültig bis ' + day(approved.validUntil, true);
        const signed = recipients.filter((b) => b.dispatch === 'signed_mandate');
        renderTemplate(renewalProof(signed), $('#renewal-proof', form));
        $<HTMLButtonElement>('#renew-submit', form).disabled = false;
      } catch (err) {
        if (isCurrent()) $('#renewal-details', form).textContent = errorMessage(err);
      } finally {
        el.disabled = false;
      }
      return;
    }
    if (act === 'sample') {
      el.disabled = true;
      S = await api<DashboardState>('/api/sample', {});
      go('overview');
      return showToast('Probelauf gestartet. Das Testpostfach antwortet automatisch.');
    }
    if (act === 'find') return searchModal();
    if (act === 'notifications')
      return modal('Neueste Aktivitäten', html`${eventList(S.events.slice(0, 6), S)}`);
    if (act === 'export') return exportData();
    if (act === 'pause') {
      S = await api<DashboardState>('/api/pause', { paused: !S.paused });
      render();
      return showToast(S.paused ? 'Auftrag pausiert.' : 'Auftrag fortgesetzt.');
    }
    if (act === 'interval')
      return modal('Schutzlauf planen', intervalForm(S.intervalMonths, S.awaitingCoverage));
    if (act === 'coverage') {
      S = await api<DashboardState>('/api/coverage', { enabled: !S.futureCoverage });
      render();
      showToast(S.futureCoverage ? 'Aufnahme weiterer Anbieter eingeschaltet.' : 'Aufnahme weiterer Anbieter ausgeschaltet.');
    }
    if (act === 'recipient-tracking') {
      S = await api<DashboardState>('/api/recipient-tracking', { enabled: !S.recipientTracking });
      render();
      showToast(S.recipientTracking ? 'Empfängerauskunft eingeschaltet.' : 'Empfängerauskunft ausgeschaltet.');
    }
    if (act === 'withdraw' || act === 'reset')
      return modal(
        act === 'reset' ? 'Arbeitsbereich löschen?' : 'Auftrag widerrufen?',
        workspaceAction(act, S),
      );
    if (act === 'do-withdraw') {
      S = await api<DashboardState>('/api/withdraw', {});
      close();
      render();
      return showToast('Auftrag widerrufen.');
    }
    if (act === 'do-reset') {
      await api('/api/reset', {});
      S = await api<DashboardState>('/api/state');
      go('overview');
      return showToast('Lokale Profildaten gelöscht.');
    }
  } catch (err) {
    showToast(errorMessage(err));
  }
});
async function connectGmail() {
  const { url } = await api<{ url: string }>('/api/gmail/start', {});
  location.assign(url);
}
const familyUi = createFamilyUi({
  api, modal, close, render, notify: showToast, updateState: (family) => { S.family = family; },
});
const profileDataUi = createProfileDataUi({
  api, modal,
  onChange: (items) => {
    const linked = items.filter(({ kind, professional }) => kind === 'email' && professional).length;
    const previous = S.linkedProfessional ?? 0;
    S.linkedProfessional = linked;
    if (linked !== previous) onboarding.linkedAddressesChanged();
  },
});
const onboarding = createOnboarding({
  api,
  modal,
  profileDataUi,
  workspace: {
    read: () => S,
    update(state, redraw) {
      S = state;
      if (redraw) render();
    },
  },
  onComplete(state, awaitingCoverage) {
    S = state;
    go('overview');
    showToast(awaitingCoverage
      ? 'Schutzauftrag eingerichtet. Wir warten auf freigegebene Anbieter.'
      : 'Schutzprofil eingerichtet. Wir übernehmen ab hier.');
  },
});

function workspaceRefreshKey(state: DashboardState) {
  const { events: _events, eventSync: _eventSync, brokers: _brokers, ...fields } = state;
  return JSON.stringify(fields);
}

function canPollWorkspace() {
  return !sessionEnded && !!S && (!S.demo || !!S.account?.emailVerified) && !S.workspaceUnavailable &&
    !suppressRefresh && !onboarding.pending && !document.hidden && !dialog().open;
}

function fetchWorkspace(cursor?: string) {
  return api<DashboardStateResponse>('/api/state', undefined, location.pathname === '/app'
    ? { [eventSyncHeader]: cursor ?? String(eventSyncVersion) } : undefined);
}

function completeWorkspace(response: DashboardStateResponse): response is DashboardState {
  return response.eventSync?.kind !== 'delta' && Array.isArray(response.brokers);
}

async function start() {
  try {
    const [state, collection] = await Promise.all([fetchWorkspace(), api<BrokerCatalog>('/api/catalog')]);
    S = completeWorkspace(state) ? state : await api<DashboardState>('/api/state');
    catalog = collection;
    let familyInvitation: string | null = null;
    if (S.account?.emailVerified && !S.workspaceUnavailable) {
      try {
        familyInvitation = takeFamilyInvitation(location.hash, sessionStorage);
      } catch {
        familyInvitation = familyInvitationFromFragment(location.hash);
      }
      if (familyInvitation) history.replaceState(null, '', '/app#profile');
    }
    const newAccount = location.hash === '#einrichten' && S.setupRequired;
    if (newAccount) history.replaceState(null, '', '/app#overview');
    route();
    if (familyInvitation) familyUi.openInvitation(familyInvitation);
    if (newAccount) onboarding.open();
    const gmailResult = !S.production && new URLSearchParams(location.search).get('gmail');
    if (gmailResult) {
      history.replaceState(null, '', location.pathname + location.hash);
      showToast(
        gmailResult === 'connected'
          ? 'Gmail verbunden. Der Versand beginnt automatisch.'
          : gmailResult === 'not-connected'
            ? 'Google-Konto oder Freigabe prüfen und Gmail erneut verbinden.'
            : 'Gmail ließ sich nicht verbinden. Bitte erneut versuchen.',
      );
    }
    let polling = false;
    setInterval(async () => {
      if (polling || !canPollWorkspace()) return;
      const previous = S;
      const previousModal = modalRevision;
      const stillCurrent = () => S === previous && modalRevision === previousModal && canPollWorkspace();
      polling = true;
      try {
        const cursor = stateEventCursor(previous);
        const fresh = await fetchWorkspace(cursor);
        if (!stillCurrent()) return;
        const compatibleDelta = !!cursor && !!stateEventCursor(fresh) && fresh.eventSync?.kind === 'delta';
        let next: DashboardState;
        if (compatibleDelta) next = completeWorkspaceDelta(fresh, previous);
        else if (completeWorkspace(fresh)) next = fresh;
        else {
          next = await api<DashboardState>('/api/state');
          if (!stillCurrent()) return;
        }
        const eventsChanged = compatibleDelta ? fresh.events.length > 0 : !sameEventHistory(previous.events ?? [], next.events ?? []);
        const changed = eventsChanged || !sameWorkspaceCatalog(previous.brokers, next.brokers) ||
          workspaceRefreshKey(next) !== workspaceRefreshKey(previous);
        S = next;
        if (changed) render();
      } catch {} finally {
        polling = false;
      }
    }, 3500);
  } catch (err) {
    renderWorkspace($('#content'), html`<h1>Arbeitsbereich nicht erreichbar</h1><p>${errorMessage(err)}</p><a href="/">Erneut laden</a>`);
  }
}
start();
