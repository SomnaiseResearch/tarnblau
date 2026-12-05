import { keyed } from 'lit/directives/keyed.js';
import { html, nothing, render as renderTemplate } from 'lit';
import type { TemplateResult } from 'lit';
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
import { createProfileDataUi } from './profile-data-ui.ts';
import { profilePage as profilePageTemplate, unavailableWorkspace as unavailableWorkspaceTemplate } from './profile-page.ts';
import { errorMessage } from './types.ts';
import { additionalProof, brokerChoices, onboardingForm, signaturePanel } from './onboarding-view.ts';
import { createHistoryChart } from './history-chart.ts';
import { dashboardViews, renderNavigation, viewFromHash } from './navigation.ts';
import type { DashboardView } from './navigation.ts';
import { overviewView } from './overview-view.ts';
import { pixelIcon, euList, fits, formatDay as day } from './presentation.ts';
import type {
  BrokerCatalog, CaseDetail,
  DashboardState, PilotPreview,
} from './types.ts';

function $<ElementType extends Element = HTMLElement>(selector: string, parent: ParentNode = document): ElementType {
  const element = parent.querySelector<ElementType>(selector);
  if (!element) throw new Error('Anzeige konnte nicht geladen werden.');
  return element;
}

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
async function api<Result>(url: string, body?: Readonly<Record<string, unknown>>): Promise<Result> {
  const path = new URL(url, location.origin);
  const requiresAccount = location.pathname === '/app' && !path.pathname.startsWith('/api/auth/');
  if (requiresAccount) path.searchParams.set('account', 'required');
  if (location.pathname === '/demo' && (path.pathname === '/api/state' || path.pathname.startsWith('/api/cases/')))
    path.searchParams.set('demo', 'public');
  const options: RequestInit = body === undefined
    ? {}
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  if (document.documentElement.dataset.publicDemo === 'true') options.credentials = 'omit';
  const res = await fetch(path, options);
  const json: unknown = await res.json();
  if (res.status === 401 && requiresAccount) location.replace('/anmelden');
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
let invitePreview: PilotPreview | null = null;
const onboardingSelections = new Map<string, Set<FormDataEntryValue>>();
const onboardingExclusions = new Map<string, string[]>();

function canExtendCoverage(country: string) {
  return !!S.account?.emailVerified && !!S.authorizationTerms.continuing && euList.includes(country);
}

function canWaitForCoverage(mode: string, country: string, availableCount: number) {
  return mode === 'automatic' && availableCount === 0 && canExtendCoverage(country);
}
function currentTerms(mode: string, continuing = false, notifyRecipients = false, state = S) {
  if (mode === 'live') {
    if (notifyRecipients) return state.authorizationTerms[continuing ? 'continuingRecipients' : 'recipients'];
    return state.authorizationTerms[continuing ? 'continuing' : 'live'];
  }
  return state.authorizationTerms.test;
}
function onboarding() {
  invitePreview = null;
  onboardingSelections.clear();
  onboardingExclusions.clear();
  const automaticAvailable = !!S.automaticRoutes?.length;
  const canWait = S.countries.some(canExtendCoverage);
  const modes: [string, string][] = [];
  const testMode: [string, string] = ['test', 'Mit Testanfragen ausprobieren'];
  if (!S.production && !automaticAvailable) modes.push(testMode);
  if (automaticAvailable || canWait) modes.push(['automatic', automaticAvailable
    ? 'Vergissmich übernimmt den Versand'
    : 'Schutzauftrag für künftige Anbieter einrichten']);
  if (S.pilotAvailable) modes.push(['live', 'Mit Einladungscode starten']);
  if (!S.production && automaticAvailable) modes.push(testMode);
  if (!modes.length)
    return modal('Dein Schutzprofil', html`<p>Der Versand ist derzeit noch nicht verfügbar. Sobald er freigegeben ist, kannst du dein Schutzprofil einrichten.</p>`);
  modal('Dein Schutzprofil', onboardingForm(S, modes));
  const form = $<HTMLFormElement>('#onboard-form');
  const entriesForm = $<HTMLFormElement>('#onboarding-profile-entries');
  const linkedSetup = $('#linked-profile-setup', form);
  // Extra entries are saved independently and never get included in the signed profile payload.
  for (const entry of form.querySelectorAll('[data-profile-data-editor] :is(input, select)'))
    entry.setAttribute('form', entriesForm.id);
  entriesForm.addEventListener('submit', (event) => event.preventDefault());
  $('input[name="workEmail"]', form).addEventListener('change', () => updateTargets());
  updateTargets();
  if (S.profileDataAvailable && S.emailVerificationAvailable) profileDataUi.load(linkedSetup).catch(() => {});
}
function presentedRoutes(state: DashboardState, country: string) {
  return (state.automaticRoutes ?? []).filter((route) => route.country === country)
    .map(({ id, channel, identifiers }) => ({ id, channel, identifiers: [...identifiers].sort() }))
    .sort((left, right) => left.id.localeCompare(right.id));
}
function setupChoices(mode: string, country: string, state = S) {
  const automatic = mode === 'automatic';
  const approved = new Map(presentedRoutes(state, country).map((route) => [route.id, route]));
  const pilot = new Set(invitePreview?.brokers || state.pilotBrokers);
  return state.brokers
    .filter(({ id, regions }) => fits({ regions }, country) &&
      (automatic ? approved.has(id) : mode !== 'live' || pilot.has(id)))
    .map((broker) => {
      const partner = mode === 'live' && invitePreview?.drpBrokers?.includes(broker.id);
      const offeredRoute = automatic ? approved.get(broker.id) : undefined;
      const identifiers = automatic ? (offeredRoute?.identifiers ?? []) : partner ? ['email'] : broker.identifiers;
      const needsWork = identifiers.includes('workEmail') || (mode === 'live' && !invitePreview);
      return { broker, identifiers, needsWork, channel: offeredRoute?.channel ?? broker.route };
    });
}
function canSelectWorkRoutes(mode: string, primaryWorkEmail: boolean) {
  return primaryWorkEmail || (mode === 'automatic' && !!S.linkedProfessional);
}

function setupMode(form: HTMLFormElement) {
  return form.querySelector<HTMLInputElement | HTMLSelectElement>('[name="sendMode"]')?.value || (S.production ? 'automatic' : 'test');
}

function excludedSetupBrokers(form: HTMLFormElement, country: string) {
  const excluded = new Set(onboardingExclusions.get(country));
  for (const input of form.querySelectorAll<HTMLInputElement>('input[name="brokers"]:enabled')) {
    if (input.checked) excluded.delete(input.value);
    else excluded.add(input.value);
  }
  return S.brokers.filter((broker) => excluded.has(broker.id) && fits(broker, country)).map(({ id }) => id);
}

type SetupChoice = ReturnType<typeof setupChoices>[number];

function setupChoiceKey({ broker, channel, identifiers }: SetupChoice) {
  return JSON.stringify([broker.id, broker.name, channel, identifiers]);
}

function setupOfferKey(state: DashboardState, mode: string, country: string) {
  return JSON.stringify([
    state.account, state.workspaceUnavailable, !!state.profile,
    setupChoices(mode, country, state).map(setupChoiceKey).sort(),
    mode === 'automatic' ? [
      presentedRoutes(state, country),
      state.linkedProfessional ?? 0,
      currentTerms('live', true, false, state),
      currentTerms('live', false, true, state),
      currentTerms('live', true, true, state),
    ] : null,
    currentTerms(mode === 'automatic' ? 'live' : mode, false, false, state),
  ]);
}

async function refreshSetupOffer(form: HTMLFormElement) {
  const fresh = await api<DashboardState>('/api/state');
  if (!form.isConnected || !dialog().open) return 'closed';
  const mode = setupMode(form);
  const country = $<HTMLSelectElement>('#on-country', form).value;
  const changed = setupOfferKey(S, mode, country) !== setupOfferKey(fresh, mode, country);
  if (!changed) {
    S = fresh;
    return 'same';
  }
  const previous = new Map(setupChoices(mode, country).map((choice) => [choice.broker.id, setupChoiceKey(choice)]));
  const selected = new Set(new FormData(form).getAll('brokers'));
  const retained = new Set<FormDataEntryValue>();
  for (const choice of setupChoices(mode, country, fresh)) {
    const id = choice.broker.id;
    if (selected.has(id) && previous.get(id) === setupChoiceKey(choice)) retained.add(id);
  }
  if (mode === 'automatic') onboardingExclusions.set(country, excludedSetupBrokers(form, country));
  S = fresh;
  render();
  const signature = form.querySelector<HTMLInputElement>('[name="signatureName"]');
  if (signature) signature.value = '';
  $<HTMLInputElement>('[name="futureBrokers"]', form).checked = false;
  $<HTMLInputElement>('[name="trackRecipients"]', form).checked = false;
  updateTargets(retained);
  if (mode === 'automatic') {
    const list = form.querySelector<HTMLDetailsElement>('#on-targets details');
    if (list) list.open = true;
    const work = $<HTMLDetailsElement>('#on-work', form);
    if (!work.hidden) work.open = true;
  }
  const error = $('.error', form);
  error.tabIndex = -1;
  error.textContent = fresh.profile || fresh.workspaceUnavailable
    ? 'Dein Schutzprofil hat sich geändert. Schließe dieses Fenster, um den aktuellen Stand zu sehen.'
    : 'Versandwege oder Vollmacht wurden aktualisiert. Prüfe die Auswahl und unterschreibe erneut. Deine persönlichen Eingaben sind weiterhin eingetragen.';
  error.focus();
  return 'updated';
}

function submissionKey(data: FormData) {
  return JSON.stringify(Array.from(data, ([key, value]) => [
    key, typeof value === 'string' ? value : value.name ? [value.name, value.lastModified, value.size, value.type] : [],
  ]));
}

function updateSetupFields(form: HTMLFormElement) {
  const mode = setupMode(form);
  const work = $<HTMLDetailsElement>('#on-work', form);
  const linked = mode === 'automatic' ? S.linkedProfessional || 0 : 0;
  const canSelectWork = canSelectWorkRoutes(mode, $<HTMLInputElement>('input[name="workEmail"]', form).checked);
  for (const input of work.querySelectorAll<HTMLInputElement>('input[name=brokers]')) {
    input.disabled = !canSelectWork;
    if (input.disabled) input.checked = false;
  }
  const selected = new Set(new FormData(form).getAll('brokers'));
  const country = $<HTMLSelectElement>('#on-country', form).value;
  const available = setupChoices(mode, country);
  const choices = available.filter(({ broker }) => selected.has(broker.id));
  const selectableCount = available.filter(({ needsWork }) => !needsWork || canSelectWork).length;
  const waitingSelected = canWaitForCoverage(mode, country, selectableCount) &&
    $<HTMLInputElement>('input[name="futureBrokers"]', form).checked;
  const needed = new Set(choices.flatMap(({ identifiers }) => identifiers));
  const fields = $('#setup-identifiers', form);
  for (const field of fields.querySelectorAll<HTMLElement>('[data-identifier]')) {
    const kind = field.dataset.identifier ?? '';
    const advertising = kind === 'advertisingId';
    field.hidden = !needed.has(kind) || (advertising && mode !== 'automatic' && mode !== 'live');
    for (const control of field.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
      control.disabled = field.hidden;
    if (advertising && !field.hidden && !field.dataset.loading && !field.dataset.loaded) {
      field.dataset.loading = 'true';
      void profileDataUi.load(field)
        .then(() => { field.dataset.loaded = 'true'; }, () => {})
        .finally(() => { delete field.dataset.loading; });
    }
  }
  fields.hidden = !fields.querySelector('[data-identifier]:not([hidden])');
  const linkedSetup = $('#linked-profile-setup', form);
  linkedSetup.hidden = work.hidden || mode !== 'automatic' || !S.emailVerificationAvailable;
  $('#linked-work-count', linkedSetup).textContent = linked
    ? linked + (linked === 1 ? ' berufliche E-Mail bestätigt.' : ' berufliche E-Mails bestätigt.')
    : '';
  const personalCount = choices.filter(({ needsWork }) => !needsWork).length;
  const workCount = choices.length - personalCount;
  const personalSummary = form.querySelector('#on-targets summary');
  if (personalSummary) personalSummary.textContent = 'Persönliche Anbieter · ' + personalCount + ' ausgewählt';
  $('summary', work).textContent = workCount
    ? 'Berufliche Kontaktdaten · ' + workCount + ' ausgewählt'
    : 'Berufliche Kontaktdaten · freiwillig';
  $<HTMLButtonElement>('button[type=submit]', form).disabled =
    (!selected.size && !waitingSelected) || form.dataset.submitting === 'true' ||
    !form.querySelector('[name="signatureName"]') || !!S.profile || !!S.workspaceUnavailable;
}
function updateTargets(retained?: ReadonlySet<FormDataEntryValue>) {
  const f = document.querySelector<HTMLFormElement>('#onboard-form');
  if (!f) return;
  const mode = setupMode(f);
  const pilot = mode === 'live';
  const automatic = mode === 'automatic';
  const live = pilot || automatic;
  const country = $<HTMLSelectElement>('#on-country', f).value;
  const choices = setupChoices(mode, country);
  const personal = choices.filter(({ needsWork }) => !needsWork);
  const professional = choices.filter(({ needsWork }) => needsWork);
  const brokers = choices.map(({ broker }) => broker);
  const workEmail = $<HTMLInputElement>('input[name="workEmail"]', f);
  const future = $<HTMLInputElement>('input[name="futureBrokers"]', f);
  const canExpand = automatic && canExtendCoverage(country);
  const selectableCount = canSelectWorkRoutes(mode, workEmail.checked) ? choices.length : personal.length;
  const waitingAvailable = canWaitForCoverage(mode, country, selectableCount);
  $('#future-coverage').hidden = !canExpand;
  future.disabled = !canExpand;
  future.required = waitingAvailable;
  if (!canExpand) future.checked = false;
  $('[data-future-coverage-label]', f).textContent = waitingAvailable
    ? 'Künftige freigegebene Anbieter automatisch aufnehmen'
    : 'Weitere freigegebene Anbieter automatisch aufnehmen';
  $('[data-setup-submit-label]', f).textContent = waitingAvailable
    ? 'Unterschreiben und Auftrag einrichten'
    : 'Unterschreiben und starten';
  const notice = $<HTMLInputElement>('input[name="trackRecipients"]', f);
  const canTrack = automatic && euList.includes(country) && !!S.authorizationTerms.recipients &&
    brokers.some(({ route }) => route === 'email');
  $('#recipient-consent').hidden = !canTrack;
  notice.disabled = !canTrack;
  if (!canTrack) notice.checked = false;
  const terms = currentTerms(live ? 'live' : 'test', future.checked, notice.checked);
  const targets = $('#on-targets');
  const scope = JSON.stringify([mode, country, choices.map(({ broker, needsWork }) => [broker.id, needsWork])]);
  if (targets.dataset.scope) onboardingSelections.set(targets.dataset.scope, new Set(new FormData(f).getAll('brokers')));
  const checked = retained ?? onboardingSelections.get(scope) ?? new Set(personal.map(({ broker }) => broker.id));
  if (retained) onboardingSelections.set(scope, new Set(retained));
  const isOpen = targets.querySelector('details')?.open;
  $('[data-setup-notice]', f).textContent = waitingAvailable
    ? 'Du kannst den Schutzauftrag jetzt unterschreiben. Wir starten, sobald ein passender Anbieter freigegeben ist.'
    : live
      ? automatic && !brokers.length
        ? 'Für deinen Wohnort ist der automatische Versand noch nicht verfügbar.'
        : 'Du gibst deine Angaben und Vollmacht einmal ab. Danach bearbeiten wir die Löschanfragen für dich.'
      : 'Testanfragen gehen nur an das Testpostfach von Vergissmich.';
  const signature = $('#on-signature');
  const termsKey = JSON.stringify(terms ?? null);
  if (signature.dataset.terms !== termsKey) {
    const entered = f.querySelector<HTMLInputElement>('[name="signatureName"]')?.value;
    renderTemplate(signaturePanel(terms), signature);
    signature.dataset.terms = termsKey;
    const signatureInput = f.querySelector<HTMLInputElement>('[name="signatureName"]');
    if (entered && signatureInput) signatureInput.value = entered;
  }
  const pilotInput = f.querySelector<HTMLInputElement>('[name="pilotCode"]');
  if (pilotInput) {
    $('#pilot-field').hidden = !pilot;
    pilotInput.disabled = !pilot;
    pilotInput.required = pilot;
    $('#pilot-hint').textContent = invitePreview
      ? 'Versandfreigabe bis ' + day(invitePreview.validUntil, true)
      : 'Wenn du einen Einladungscode von Vergissmich hast, kannst du damit die verfügbaren Anbieter ansehen.';
  }
  const eligibleProof = pilot
    ? brokers.filter(
        (b) =>
          b.dispatch === 'signed_mandate' &&
          !invitePreview?.drpBrokers?.includes(b.id) &&
          !invitePreview?.inlineMandateBrokers?.includes(b.id) &&
          !invitePreview?.reviewedMandateBrokers?.includes(b.id),
      )
    : [];
  targets.dataset.scope = scope;
  renderTemplate(personal.length ? html`<details .open=${!!isOpen}><summary>Persönliche Anbieter</summary>
    <p class="hint">Die Auswahl richtet sich nach deinem Wohnsitz. Hier kannst du Anbieter einzeln abwählen.</p>
    ${brokerChoices(personal, checked)}</details>`
    : html`<p class="hint">${pilot && !invitePreview && !brokers.length
      ? 'Prüfe deinen Einladungscode, um die freigegebenen Anbieter zu sehen.'
      : waitingAvailable
        ? brokers.length
          ? 'Die derzeit freigegebenen Anbieter brauchen eine berufliche E-Mail-Adresse.'
          : 'Für deinen Wohnsitz sind aktuell keine Anbieter freigegeben.'
        : 'Für deinen Wohnsitz ist in dieser Auswahl derzeit kein Anbieter für persönliche Daten freigegeben.'}</p>`, targets);
  const work = $<HTMLDetailsElement>('#on-work', f);
  work.hidden = professional.length === 0;
  workEmail.disabled = work.hidden;
  if (work.hidden) work.open = false;
  renderTemplate(brokerChoices(professional, checked), $('#on-work-targets', work));
  renderTemplate(additionalProof(eligibleProof), $('#on-proof', f));
  updateSetupFields(f);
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
      'onboard-form',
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
  const data: Record<string, string> = {};
  for (const [field, value] of form) if (typeof value === 'string') data[field] = value;
  const button = $<HTMLButtonElement>('button[type=submit]', f);
  button.disabled = true;
  f.dataset.submitting = 'true';
  suppressRefresh = true;
  try {
    if (f.id === 'onboard-form') {
      if (await refreshSetupOffer(f) !== 'same') return;
      if (submissionKey(form) !== submissionKey(new FormData(f)))
        throw Error('Deine Angaben wurden während der Prüfung geändert. Prüfe sie und sende das Formular erneut ab.');
    }
    if (f.id === 'sign-existing-form') {
      const terms = currentTerms('live');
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
    if (['onboard-form', 'renew-form'].includes(f.id)) {
      let proof;
      const file = f.querySelector<HTMLInputElement>('[name="proofFile"]')?.files?.[0];
      if (file) {
        if (file.size > 524288) throw Error('Die Vollmacht darf höchstens 512 KB groß sein.');
        const content = await new Promise<string>((ok, fail) => {
          const reader = new FileReader();
          reader.onerror = () => fail(Error('Datei ist nicht lesbar.'));
          reader.onload = () => {
            const encoded = typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
            if (encoded) ok(encoded);
            else fail(Error('Datei ist nicht lesbar.'));
          };
          reader.readAsDataURL(file);
        });
        proof = { broker: data.proofBroker, content };
      }
      delete data.proofFile;
      delete data.proofBroker;
      if (f.id === 'renew-form') {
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
        return;
      }
      const selection = data.sendMode || (S.production ? 'automatic' : 'test');
      const mode = selection === 'automatic' ? 'live' : selection;
      if (selection === 'live' && !invitePreview && !S.pilotBrokers.length)
        throw Error('Zeige die Empfänger für deinen Pilotcode an.');
      const bs = form.getAll('brokers').filter((value) => typeof value === 'string'),
        country = data.country ?? '';
      const futureBrokers = data.futureBrokers === 'on';
      const trackRecipients = data.trackRecipients === 'on';
      const canSelectWork = canSelectWorkRoutes(selection, data.workEmail === 'on');
      const selectableCount = setupChoices(selection, country).filter(({ needsWork }) => !needsWork || canSelectWork).length;
      const awaitingCoverage = !bs.length && futureBrokers &&
        canWaitForCoverage(selection, country, selectableCount);
      if (!bs.length && !awaitingCoverage) throw Error('Wähle mindestens einen passenden Anbieter aus.');
      const terms = currentTerms(mode, futureBrokers, trackRecipients);
      if (!terms) throw Error('Die Vollmacht ist gerade nicht verfügbar.');
      const { version, agent } = terms;
      const signature = { name: data.signatureName, version, agent };
      const coverageChoice = selection === 'automatic' && futureBrokers ? {
        presentedRoutes: presentedRoutes(S, country),
        excludedBrokers: excludedSetupBrokers(f, country),
      } : {};
      delete data.signatureName;
      const advertising = f.querySelector('[data-identifier="advertisingId"]:not([hidden])');
      if (advertising) await profileDataUi.saveAdvertisingId(advertising);
      S = await api<DashboardState>('/api/profile', {
        ...data,
        proof,
        workEmail: data.workEmail === 'on',
        consent: true,
        signature,
        futureBrokers,
        trackRecipients,
        mode,
        ...(selection === 'automatic' ? { enrollment: 'automatic' } : {}),
        ...coverageChoice,
        ...(awaitingCoverage ? { awaitingCoverage: true } : {}),
        brokers: bs,
        intervalMonths: Number(data.intervalMonths),
        autoExpand: bs.length === S.brokers.filter((b) => fits(b, country)).length,
      });
      go('overview');
      showToast(awaitingCoverage
        ? 'Schutzauftrag eingerichtet. Wir warten auf freigegebene Anbieter.'
        : 'Schutzprofil eingerichtet. Wir übernehmen ab hier.');
    } else {
      S = await api<DashboardState>('/api/interval', { months: Number(data.months) });
      close();
      render();
      showToast('Rhythmus gespeichert.');
    }
  } catch (err) {
    if (f.id === 'onboard-form' && f.isConnected && dialog().open &&
      err instanceof Error && 'status' in err && (err.status === 409 || err.status === 400)) {
      try {
        if (await refreshSetupOffer(f) !== 'same') return;
      } catch {
        // Keep the original error if the updated offer cannot be read.
      }
    }
    const el = f.querySelector('.error');
    if (el) el.textContent = errorMessage(err);
    else showToast(errorMessage(err));
  } finally {
    delete f.dataset.submitting;
    if (f.id === 'onboard-form' && f.isConnected && dialog().open) updateSetupFields(f);
    else button.disabled = false;
    suppressRefresh = false;
  }
});
document.addEventListener('input', (ev) => {
  if (!(ev.target instanceof HTMLInputElement)) return;
  if (ev.target.name === 'pilotCode' && ev.target.form?.id === 'renew-form') clearRenewalPreview(ev.target.form);
  if (ev.target.name === 'pilotCode' && invitePreview && ev.target.form?.id === 'onboard-form') {
    invitePreview = null;
    updateTargets();
  }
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
  if (ev.target.id === 'on-country' || ['sendMode', 'futureBrokers', 'trackRecipients'].includes(ev.target.name))
    updateTargets();
  if (ev.target.name === 'brokers' && ev.target.form?.id === 'onboard-form')
    updateSetupFields(ev.target.form);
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
      return onboarding();
    }
    if (act === 'sign-existing') {
      const terms = currentTerms('live');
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
    if (act === 'check-invite') {
      const form = $<HTMLFormElement>('#onboard-form');
      const entry = $<HTMLInputElement>('input[name="pilotCode"]', form);
      const code = entry.value.trim();
      el.disabled = true;
      try {
        const approved = await api<PilotPreview>('/api/pilot-preview', { pilotCode: code });
        if (!form.isConnected || entry.value.trim() !== code) return;
        invitePreview = approved;
        $<HTMLSelectElement>('#on-country', form).value = approved.country;
        updateTargets();
      } catch (err) {
        if (form.isConnected) $('#pilot-hint').textContent = errorMessage(err);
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
    const form = document.querySelector<HTMLFormElement>('#onboard-form');
    if (form && linked !== previous) updateTargets();
  },
});

function workspaceRefreshKey(state: DashboardState) {
  return JSON.stringify([
    state.events[0], state.nextRun, state.paused, state.family, state.account, state.profile,
    state.automaticRoutes, state.authorizationTerms, state.pilotAvailable, state.pilotBrokers,
    state.awaitingCoverage, state.futureCoverage, state.mandateAgentChanged, state.automaticDeliveryUnavailable,
    state.pilotValidUntil, state.linkedProfessional, state.intervalMonths, state.workspaceUnavailable,
  ]);
}

function canPollWorkspace() {
  return !!S && (!S.demo || !!S.account?.emailVerified) && !S.workspaceUnavailable &&
    !suppressRefresh && !document.hidden && !dialog().open;
}

async function start() {
  try {
    const [state, collection] = await Promise.all([api<DashboardState>('/api/state'), api<BrokerCatalog>('/api/catalog')]);
    S = state;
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
    if (newAccount) onboarding();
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
      polling = true;
      try {
        const fresh = await api<DashboardState>('/api/state');
        if (S !== previous || !canPollWorkspace()) return;
        const changed = workspaceRefreshKey(fresh) !== workspaceRefreshKey(previous);
        S = fresh;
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
