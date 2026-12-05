import { icon } from '../shared/icons.ts';
import { familyInvitationFromFragment, takeFamilyInvitation } from '../shared/family-invitation.ts';
import { createFamilyUi, renderFamily } from './family-ui.ts';
import { createProfileDataUi, linkedEmailForm, profileDataCard } from './profile-data-ui.ts';
import { errorMessage } from './types.ts';
import { createHistoryChart } from './history-chart.ts';
import { dashboardViews, renderNavigation, viewFromHash } from './navigation.ts';
import type { DashboardView } from './navigation.ts';
import { escapeMarkup as e, formatDay as day } from './presentation.ts';
import type {
  AuthorizationTerms, Broker, BrokerCatalog, CaseDetail, DashboardCase, DashboardEvent,
  DashboardState, IdentifierCoverage, PilotPreview, RecipientRound,
} from './types.ts';

function $<ElementType extends Element = HTMLElement>(selector: string, parent: ParentNode = document): ElementType {
  const element = parent.querySelector<ElementType>(selector);
  if (!element) throw new Error('Anzeige konnte nicht geladen werden.');
  return element;
}

const dialog = () => $<HTMLDialogElement>('#dialog');
const familySlot = '<div data-family-view></div>';
$('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  $('#content').focus();
});
const statusStyle: Record<string, [string, string]> = {
  confirmed: ['mint', 'shield'],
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
const countryName = (c: string) =>
  c === 'EU'
    ? 'EU-weit'
    : c === 'US-CA'
      ? 'USA · Kalifornien'
      : new Intl.DisplayNames('de', { type: 'region' }).of(c);
const operation = (b: Broker) =>
  b.dispatch === 'mandate'
    ? 'Per E-Mail automatisierbar'
    : b.dispatch === 'signed_mandate'
      ? 'Mit unterschriebener Vollmacht'
      : S?.personalRoutes?.[b.id]
        ? 'Aus eigenem Gmail-Postfach'
        : 'Betreutes Verfahren';
const labelRoute = { email: 'E-Mail', form: 'Formular', portal: 'Portal' };
const routeIcon = { email: 'send', form: 'file', portal: 'link' };
let S: DashboardState,
  view: DashboardView = 'overview',
  filter = 'all',
  query = '',
  catalogMode = 'verified',
  region = 'all',
  period = 30,
  catalog: BrokerCatalog | null = null,
  lastFocus: Element | null = null;
let suppressRefresh = false;
const br = (id: string) => S.brokers.find((b) => b.id === id);
const row = (id: string | null) => S.cases.find((c) => c.id === id);
const badge = (status: string) => {
  const [col, ic] = statusStyle[status] || ['neutral', 'file'];
  return '<span class="pill ' + col + '">' + icon(ic, 13) + e(S.states[status] || status) + '</span>';
};
const brokerMark = (b: Pick<Broker, 'name'>) =>
  '<span class="broker-mark" aria-hidden="true">' +
  e(
    b.name
      .replace('Deutsche Post Direkt', 'DP')
      .split(/\s/)
      .map((x) => x[0])
      .slice(0, 2)
      .join('')
      .toUpperCase(),
  ) +
  '</span>';
const toolBtn = (id: string, label: string, ic?: string | null, primary = false) =>
  '<button type="button" class="btn ' +
  (primary ? 'primary' : '') +
  '" data-act="' +
  id +
  '">' +
  (ic ? icon(ic, 16) : '') +
  e(label) +
  '</button>';
const act = (id: string, txt: string) =>
  '<button type="button" class="inline-link" data-act="' + id + '">' + e(txt) + '</button>';
const empty = (txt: string) => '<p class="empty">' + e(txt) + '</p>';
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
    throw Error(typeof detail === 'string' ? detail : 'Anfrage fehlgeschlagen.');
  }
  return json as Result;
}
function modal(title: string, html: string) {
  const dlg = dialog();
  if (!dlg.open) lastFocus = document.activeElement;
  $('#modal').innerHTML =
    '<div class="modal-head"><h2 id="modal-title">' +
    e(title) +
    '</h2><button class="iconbtn" data-act="close" aria-label="Schließen">' +
    icon('close') +
    '</button></div><div class="modal-body">' +
    html +
    '</div>';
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
function heading(button = '') {
  return (
    '<div class="heading"><div><h1>' +
    dashboardViews[view].title +
    '</h1>' +
    '</div>' +
    button +
    '</div>'
  );
}
function eventHtml(ev: DashboardEvent) {
  const c = row(ev.caseId),
    b = c ? br(c.broker) : null,
    [col, ic] = statusStyle[ev.kind] || ['slate', 'activity'];
  return (
    '<button class="event" ' +
    (c ? 'data-case="' + e(c.id) + '"' : 'data-nav="profile"') +
    '><span class="item-icon ' +
    col +
    '">' +
    icon(ic, 16) +
    '</span><span><span class="event-title">' +
    e(
      S.states[ev.kind] ||
        {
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
        }[ev.kind] ||
        'Aktivität',
    ) +
    '</span><span class="event-meta">' +
    e(b?.name || 'Arbeitsbereich') +
    '</span></span><span class="event-time">' +
    day(ev.at) +
    '</span></button>'
  );
}
const chart = createHistoryChart(document);
function casesTable(cases: DashboardCase[]) {
  if (!cases.length) return empty('Keine Vorgänge für diese Auswahl.');
  return (
    '<div class="tablebox"><table class="table"><thead><tr><th>Datenbroker</th><th>Status</th><th>Aktualisiert</th><th><span class="secondary">Kontaktweg</span></th></tr></thead><tbody>' +
    cases
      .map((c) => {
        const b = br(c.broker);
        const name = b?.name ?? c.broker;
        return (
          '<tr><td><button class="broker-btn" data-case="' +
          e(c.id) +
          '">' +
          brokerMark({ name }) +
          e(name) +
          '</button></td><td>' +
          badge(c.status) +
          (c.replyPending ? '<span class="item-sub">Antwort wird geprüft</span>' : '') +
          '</td><td>' +
          day(c.updated) +
          '</td><td class="secondary">' +
          (b ? labelRoute[b.route] : '—') +
          '</td></tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}
function pilotExpired() {
  return S.mode === 'live' && (!S.pilotValidUntil || S.pilotValidUntil <= Date.now());
}
function overview() {
  if (S.setupRequired)
    return (
      '<section class="hero setup-hero"><img class="hero-img" src="/assets/vergissmeinnicht.webp" alt="" width="960" height="600"><div class="hero-copy"><h1 class="hero-title">Dein Datenschutz beginnt hier.</h1><p>Gib deine Daten ein und unterschreibe einmal. Danach übernehmen wir die Löschanfragen auf freigegebenen Wegen.</p>' +
      toolBtn('onboard', 'Schutzprofil anlegen', 'shield', true) +
      '</div></section>' +
      '<section class="setup-steps" aria-label="Ablauf nach der Beauftragung">' +
      [
        [
          'user',
          'Daten eingeben',
          'Aus deinem Wohnsitz ergibt sich, welche Anbieter für dich relevant sind.',
        ],
        [
          'stamp',
          'Einmal unterschreiben',
          'Mit deiner Vollmacht können wir Anfragen in deinem Namen stellen.',
        ],
        ['shield', 'Wir kümmern uns', 'Wir senden Anfragen, fragen nach und zeigen dir, was erledigt ist.'],
      ]
        .map(
          ([glyph, title, copy]) =>
            '<article class="card"><span class="item-icon blue">' +
            icon(glyph, 18) +
            '</span><div><h2>' +
            title +
            '</h2><p>' +
            copy +
            '</p></div></article>',
        )
        .join('') +
      '</section>'
    );
  const cycleInfo = S.demo
    ? 'Beispielrhythmus · Alle 3 Monate'
    : !S.mandate
      ? 'Auftrag widerrufen'
      : S.signatureRequired
        ? 'Wartet auf deine Unterschrift'
        : pilotExpired()
          ? 'Mandat abgelaufen'
          : S.paused
            ? 'Schutzlauf pausiert'
            : S.mode === 'gmail' && !S.gmailConnected
              ? 'Wartet auf Gmail-Verbindung'
              : S.nextRun
                ? 'Nächster Lauf am ' + day(S.nextRun, true)
                : 'Schutz aktiv';
  const n = S.cases.length,
    confirmed = S.cases.filter(
      (c) => c.status === 'confirmed' || (c.status === 'suppressed' && c.erasureConfirmed),
    ).length,
    open = S.cases.filter((c) =>
      ['sent', 'queued', 'delivered', 'received', 'testing', 'review', 'action'].includes(c.status),
    ).length,
    pct = n ? Math.round((confirmed / n) * 100) : 0;
  const stats = [
    ['all', 'db', 'slate', 'Anbieter', n, 'in deinem Schutzprofil'],
    ['open', 'send', 'blue', 'In Bearbeitung', open, 'offene Fälle'],
    [
      'confirmed',
      'shield',
      'mint',
      'Löschungen',
      confirmed,
      S.mode === 'gmail' ? 'Belege erfasst' : 'vom Broker bestätigt',
    ],
  ];
  return (
    '<section class="hero"><img class="hero-img" src="/assets/vergissmeinnicht.webp" alt="" width="960" height="600"><div class="hero-copy"><div class="eyebrow">' +
    ' Schutzstatus · ' +
    (S.demo
      ? 'Demoansicht'
      : S.profile?.sample
        ? 'Automatischer Probelauf'
        : S.mode === 'test'
          ? 'Testbetrieb'
          : S.mode === 'gmail'
            ? 'Eigenes Postfach'
            : S.automatic
              ? 'Automatischer Schutz'
              : 'Pilotbetrieb') +
    '</div><h1 class="hero-title">Dein Fortschritt</h1><div class="hero-metric"><strong>' +
    pct +
    '<span>%</span></strong><small>der Anfragen mit bestätigter Löschung</small></div><div class="bar" aria-hidden="true"><i style="width:' +
    pct +
    '%"></i></div><div class="cycle-chip">' +
    icon('calendar', 13) +
    e(cycleInfo) +
    '</div></div></section>' +
    '<section class="stats" aria-label="Kennzahlen">' +
    stats
      .map(
        ([f, ic, col, l, v, note]) =>
          '<button class="stat" data-filter="' +
          f +
          '"><span class="row"><span class="stat-label">' +
          l +
          '</span><span class="stat-icon ' +
          col +
          '">' +
          icon(String(ic), 24) +
          '</span></span><strong>' +
          v +
          '</strong><small>' +
          note +
          '</small></button>',
      )
      .join('') +
    '</section>' +
    '<div class="panels"><section class="card"><div class="card-head"><div><h2>Verlauf</h2><p>Anfragen und Löschbestätigungen</p></div><select class="period" id="period" aria-label="Zeitraum">' +
    [7, 30, 90]
      .map(
        (t) => '<option value="' + t + '" ' + (period === t ? 'selected' : '') + '>' + t + ' Tage</option>',
      )
      .join('') +
    '</select></div><div data-history-chart></div>' +
    '<div class="legend"><span><i></i>Anfragen</span><span><i></i>Löschbestätigungen</span></div></section><section class="card"><div class="card-head"><h2>Letzte Aktivität</h2>' +
    act('activity', 'Alle ansehen') +
    '</div><div class="events">' +
    (S.events.slice(0, 3).map(eventHtml).join('') || empty('Noch keine Aktivitäten.')) +
    '</div></section></div>' +
    '<div class="section-head"><h2>Aktuelle Löschanfragen</h2>' +
    act('cases', 'Alle Anfragen') +
    '</div>' +
    casesTable(S.cases.slice(0, 4))
  );
}
const caseFilter = (c: DashboardCase) =>
  filter === 'all' ||
  (filter === 'open'
    ? ['queued', 'sent', 'delivered', 'received', 'testing', 'review', 'action'].includes(c.status)
    : c.status === filter);
function casesPage() {
  const groups = [
    ['all', 'Alle', 'db'],
    ['open', 'In Bearbeitung', 'send'],
    ['confirmed', 'Bestätigt', statusStyle.confirmed[1]],
    ['no_match', 'Kein Treffer', statusStyle.no_match[1]],
    ['declined', 'Abgelehnt', statusStyle.declined[1]],
    ['restricted', 'Werbesperre', statusStyle.restricted[1]],
    ['suppressed', 'Dauerhafte Sperre', statusStyle.suppressed[1]],
  ];
  return (
    '<div class="tools"><div class="tabs">' +
    groups
      .map(
        ([k, v, ic]) =>
          '<button class="tab" data-filter="' +
          k +
          '" aria-pressed="' +
          (k === filter) +
          '">' +
          icon(ic, 14) +
          v +
          '</button>',
      )
      .join('') +
    '</div>' +
    toolBtn('export', 'Verlauf exportieren', 'download') +
    '</div>' +
    casesTable(S.cases.filter(caseFilter))
  );
}
function catalogRows() {
  const isCandidate = catalogMode === 'candidates';
  const items = (
    isCandidate
      ? (catalog?.candidates || []).filter((b) => !b.curatedId && b.reviewStatus !== 'excluded')
      : S.brokers
  ).filter(
    (b) =>
      (b.name + ' ' + b.category).toLowerCase().includes(query.toLowerCase()) &&
      (region === 'all' ||
        fits(b, region) ||
        (region === 'US' && b.regions.includes('US-CA')) ||
        (region === 'EU' && b.regions.some((c) => euList.includes(c)))),
  );
  const localCount =
    !isCandidate && euList.includes(region) ? items.filter((b) => b.regions.includes(region)).length : null;
  return (
    '<p class="hint">' +
    items.length +
    ' ' +
    (isCandidate ? 'Prüfkandidaten' : 'geprüfte Einträge') +
    (localCount === null
      ? ''
      : ' · ' + localCount + ' landesspezifisch · ' + (items.length - localCount) + ' EU-weit') +
    '</p>' +
    (items.length
      ? '<div class="tablebox"><table class="table"><thead><tr><th>Organisation</th><th>' +
        (isCandidate ? 'Kategorie' : 'Verfahren') +
        '</th><th>Region</th><th>Details</th></tr></thead><tbody>' +
        items
          .map((b) => {
              const broker = !isCandidate && 'agentPolicy' in b ? b : null;
              return (
              '<tr><td><div class="broker-cell">' +
              brokerMark(b) +
              '<div><strong>' +
              e(b.name) +
              '</strong>' +
              (isCandidate ? '' : '<span class="item-sub">' + e(b.category) + '</span>') +
              '</div></div></td><td>' +
              (broker
                ? '<span class="route-label">' + icon(routeIcon[broker.route], 14) + e(labelRoute[broker.route]) + '</span>'
                : e(b.category)) +
              (broker ? '<span class="item-sub">' + e(operation(broker)) + '</span>' : '') +
              '</td><td>' +
              e(b.regions.join(' · ') || 'International, ungeprüft') +
              '</td><td><button class="inline-link" ' +
              (isCandidate ? 'data-candidate' : 'data-broker') +
              '="' +
              e(b.id) +
              '">' +
              icon('file', 14) +
              'Ansehen</button></td></tr>');
          })
          .join('') +
        '</tbody></table></div>'
      : empty('Keine passenden Einträge.'))
  );
}
function catalogPage() {
  const modes = [
    ['verified', 'db', 'Geprüfte Anbieter · ' + S.brokers.length],
    ['more', 'link', 'Weitere Löschwege'],
    ['candidates', 'search', 'In Prüfung'],
  ];
  const tabs =
    '<div class="tabs">' +
    modes
      .map(
        ([key, glyph, label]) =>
          '<button class="tab" data-cat="' +
          key +
          '" aria-pressed="' +
          (catalogMode === key) +
          '">' +
          icon(glyph, 15) +
          label +
          '</button>',
      )
      .join('') +
    '</div>';
  if (catalogMode === 'more') {
    const routes = [
      [
        'search',
        'Google-Suchergebnisse',
        'Wenn Google deine Adresse, Telefonnummer oder andere persönliche Daten zeigt, kannst du die Entfernung des Treffers beantragen.',
        'https://support.google.com/websearch/answer/11080680?hl=de',
        'Entfernung bei Google',
      ],
      [
        'link',
        'Bing-Suchergebnisse',
        'In Europa kannst du einzelne Treffer zur Suche nach deinem Namen von Microsoft prüfen lassen.',
        'https://www.microsoft.com/de-de/privacy/privacy-support-requests',
        'Bing-Formular finden',
      ],
      [
        'clock',
        'Veraltete Suchtreffer',
        'Ist die Information auf der ursprünglichen Website schon verschwunden, kannst du Google um eine Aktualisierung bitten.',
        'https://support.google.com/webmasters/answer/7041154?hl=de',
        'Treffer aktualisieren',
      ],
    ];
    return (
      tabs +
      '<p class="hint">Diese Formulare gehören zu den Suchmaschinen. Wenn deine Angaben noch auf einer Website stehen, kann die Website selbst sie an der Quelle entfernen.</p>' +
      '<section class="extra-routes" aria-label="Löschwege bei Suchmaschinen">' +
      routes
        .map(
          ([glyph, title, copy, url, link]) =>
            '<article class="card"><span class="item-icon blue">' +
            icon(glyph, 20) +
            '</span><h2>' +
            e(title) +
            '</h2><p>' +
            e(copy) +
            '</p>' +
            safeLink(url, link) +
            '</article>',
        )
        .join('') +
      '</section>'
    );
  }
  return (
    tabs +
    '<div class="tools"><label class="searchbox">' +
    icon('search', 16) +
    '<input type="search" id="catalog-search" aria-label="Anbieter suchen" placeholder="Anbieter suchen" value="' +
    e(query) +
    '"></label><select id="region" aria-label="Region filtern">' +
    [['all', 'Alle Regionen'], ...['EU', ...S.countries].map((c) => [c, countryName(c)])]
      .map(
        ([k, v]) =>
          '<option value="' + k + '" ' + (region === k ? 'selected' : '') + '>' + e(v) + '</option>',
      )
      .join('') +
    '</select></div><div id="catalog-rows">' +
    catalogRows() +
    '</div>'
  );
}
function profilePage() {
  if (S.setupRequired)
    return (
      '<section class="card"><h2>Schutzauftrag einrichten</h2><p>Dein Konto ist bereit. Ergänze deine Angaben für den ersten Schutzlauf.</p><div class="actions">' +
      toolBtn('onboard', 'Schutzprofil anlegen', 'shield', true) +
      '</div></section>' +
      (S.profileDataAvailable ? profileDataCard() : '') +
      (S.family ? familySlot : '') +
      accountSettings()
    );
  if (S.demo)
    return (
      '<section class="card"><h2>Eigenen Schutzlauf einrichten</h2><p>Mit deinem Wohnsitz und deinen Kontaktdaten stellt der Dienst die passenden Anbieter zusammen. ' +
      (S.readOnlyDemo ? 'Die Demo zeigt den Ablauf mit Beispieldaten.' : 'Du kannst den Ablauf im lokalen Testpostfach verfolgen.') +
      '</p>' +
      '<div class="actions">' +
      toolBtn('onboard', S.readOnlyDemo ? 'Konto erstellen' : 'Profil anlegen', 'plus', true) +
      (S.readOnlyDemo ? '' : toolBtn('recover', 'Arbeitsbereich wiederherstellen', 'lock')) +
      '</div>' +
      '</section>'
    );
  const p = S.profile;
  if (!p) return accountSettings();
  return (
    '<div class="profile-grid"><section class="card"><h2>Dein Profil</h2><dl class="facts"><dt>Name</dt><dd>' +
    e(p.name) +
    '</dd><dt>E-Mail</dt><dd>' +
    e(p.email) +
    '</dd><dt>Wohnsitz</dt><dd>' +
    e(countryName(p.country)) +
    '</dd></dl><div class="actions">' +
    toolBtn('export', 'Daten exportieren', 'download') +
    '</div>' +
    '</section><section class="card"><h2>Schutzauftrag</h2><dl class="facts"><dt>Betrieb</dt><dd>' +
    {
      test: 'Lokales Testpostfach',
      live: S.automatic ? 'Versand durch den Dienst' : 'Freigegebener Pilot',
      gmail: 'Eigenes Gmail-Postfach',
    }[S.mode] +
    '</dd><dt>Status</dt><dd>' +
    (S.mandate
      ? S.signatureRequired
        ? 'Unterschrift fehlt'
        : pilotExpired()
          ? 'Mandat abgelaufen'
          : S.paused
            ? 'Pausiert'
            : S.mode === 'gmail' && !S.gmailConnected
              ? 'Verbindung ausstehend'
              : 'Aktiv'
      : 'Widerrufen') +
    '</dd><dt>Rhythmus</dt><dd>Alle ' +
    (S.intervalMonths || 3) +
    ' Monate</dd><dt>Nächster Lauf</dt><dd>' +
    (S.nextRun &&
    S.mandate &&
    !S.paused &&
    !S.signatureRequired &&
    !pilotExpired() &&
    (S.mode !== 'gmail' || S.gmailConnected)
      ? day(S.nextRun, true)
      : '–') +
    '</dd>' +
    (S.pilotValidUntil ? '<dt>Mandat gültig bis</dt><dd>' + day(S.pilotValidUntil, true) + '</dd>' : '') +
    (typeof S.futureCoverage === 'boolean'
      ? '<dt>Neue Anbieter</dt><dd>' + (S.futureCoverage ? 'Automatische Aufnahme' : 'Aufnahme ausgeschaltet') + '</dd>'
      : '') +
    (typeof S.recipientTracking === 'boolean'
      ? '<dt>Empfängerauskunft</dt><dd>' + (S.recipientTracking ? 'Eingeschaltet' : 'Ausgeschaltet') + '</dd>'
      : '') +
    '</dl><div class="actions">' +
    (S.signedAt
      ? '<a class="btn" href="/api/authorization" download>' + icon('download', 16) + 'Vollmacht als PDF</a>'
      : '') +
    (S.signatureRequired ? toolBtn('sign-existing', 'Vollmacht unterschreiben', 'stamp', true) : '') +
    (S.mandate && !pilotExpired()
      ? toolBtn('interval', 'Rhythmus ändern', 'calendar') +
        toolBtn('pause', S.paused ? 'Fortsetzen' : 'Pausieren', 'clock') +
        toolBtn('withdraw', 'Auftrag widerrufen', 'stamp')
      : '') +
    (typeof S.futureCoverage === 'boolean'
      ? toolBtn('coverage', S.futureCoverage ? 'Aufnahme ausschalten' : 'Aufnahme einschalten')
      : '') +
    (typeof S.recipientTracking === 'boolean'
      ? toolBtn('recipient-tracking', 'Empfängerauskunft ' + (S.recipientTracking ? 'ausschalten' : 'einschalten'))
      : '') +
    (S.pilotCanRenew ? toolBtn('renew-pilot', 'Pilotmandat verlängern', 'calendar') : '') +
    '</div></section></div>' +
    (S.profileDataAvailable ? profileDataCard() : '') +
    (S.family ? familySlot : '') +
    (S.mode === 'gmail'
      ? '<section class="card connected-mail"><div class="card-head"><div><h2>Eigenes Postfach</h2><p>' +
        (S.gmailConnected
          ? 'Gmail ist verbunden. Antworten findest du im Postfach.'
          : 'Verbinde das Google-Konto für die im Profil hinterlegte E-Mail-Adresse.') +
        '</p></div>' +
        (S.mandate
          ? S.gmailConnected
            ? toolBtn('gmail-disconnect', 'Verbindung trennen', 'lock')
            : toolBtn('gmail-connect', 'Gmail verbinden', 'send', true)
          : '') +
        '</div></section>'
      : '') +
    '<div class="section-head"><h2>Arbeitsbereich</h2></div>' +
    '<div class="actions">' +
    toolBtn(
      'recovery-code',
      S.recoveryConfigured ? 'Wiederherstellungscode erneuern' : 'Wiederherstellungscode erstellen',
      'lock',
    ) +
    toolBtn('reset', 'Profildaten und Verlauf löschen', 'user') +
    '</div>' +
    accountSettings()
  );
}
function accountSettings() {
  if (!S.account) return '';
  return (
    '<section class="card connected-mail"><h2>Konto</h2><p class="secondary">' +
    e(S.account.email) +
    '</p>' +
    (S.account.emailVerified
      ? '<span class="pill mint">' + icon('shield', 13) + 'E-Mail bestätigt</span>'
      : '') +
    '<div class="actions">' +
    (S.setupRequired ? toolBtn('recovery-code', 'Wiederherstellungscode erstellen', 'lock') : '') +
    toolBtn('logout', 'Abmelden', 'undo') +
    toolBtn('delete-account', 'Konto löschen', 'close') +
    '</div></section>'
  );
}
function render() {
  renderNavigation($('#top'), view, !!S.account);
  $('#content').setAttribute('aria-label', dashboardViews[view].title);
  if (S.workspaceUnavailable) {
    $('#content').innerHTML =
      '<section class="card"><h1>Schutzprofil nicht verfügbar</h1><p>Für dieses bestehende Profil kannst du hier keinen Schutzauftrag verwalten.</p></section>' +
      accountSettings();
    return;
  }
  $('#content').innerHTML =
    view === 'overview'
      ? overview()
      : view === 'cases'
        ? casesPage()
        : view === 'brokers'
          ? catalogPage()
          : view === 'activity'
            ? heading(toolBtn('export', 'Verlauf exportieren', 'download')) +
              '<section class="card">' +
              (S.events.map(eventHtml).join('') || empty('Noch keine Aktivitäten.')) +
              '</section>'
            : profilePage();
  const familyView = document.querySelector<HTMLElement>('[data-family-view]');
  if (familyView) renderFamily(familyView, S.family);
  const historyView = document.querySelector<HTMLElement>('[data-history-chart]');
  if (historyView) chart(historyView, S.cases, S.events, period);
}
const euList = 'AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ');
const fits = (b: Pick<Broker, 'regions'>, c: string) =>
  b.regions.includes(c) ||
  (euList.includes(c) && b.regions.includes('EU')) ||
  (c === 'US-CA' && b.regions.includes('US'));
const fields: Record<string, string> = {
  email: 'E-Mail-Adresse',
  workEmail: 'Berufliche E-Mail-Adresse',
  address: 'Postanschrift',
  name: 'Name',
  birthDate: 'Geburtsdatum',
  phone: 'Telefonnummer',
  profileUrl: 'Profiladresse',
};
const safeLink = (url: string, label: string) => {
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return '';
    return (
      '<a class="source" href="' +
      e(u.href) +
      '" target="_blank" rel="noopener noreferrer">' +
      e(label) +
      '</a>'
    );
  } catch {
    return '';
  }
};
function presentation(b: Broker) {
  return (
    '<div class="pills"><span class="pill slate">' +
    icon('db', 13) +
    e(b.category) +
    '</span><span class="pill neutral">' +
    icon(routeIcon[b.route], 13) +
    e(labelRoute[b.route]) +
    '</span></div><p>' +
    e(b.notes) +
    '</p><dl class="facts"><dt>Region</dt><dd>' +
    b.regions.map((c) => e(countryName(c))).join(', ') +
    '</dd><dt>Zuordnung</dt><dd>' +
    e(b.identifiers.map((i) => fields[i] || i).join(', ') || 'Wird beim Anbieter abgefragt') +
    '</dd><dt>Verfahren</dt><dd>' +
    e(operation(b)) +
    (S.personalRoutes?.[b.id] && b.dispatch !== 'assisted' ? ' · Eigenes Gmail-Postfach' : '') +
    '</dd><dt>Vertretung</dt><dd>' +
    e(b.agentPolicy) +
    '</dd></dl>'
  );
}
let invitePreview: PilotPreview | null = null;
let renewalPreview: PilotPreview | null = null;
function currentTerms(mode: string, continuing = false, notifyRecipients = false) {
  if (mode === 'live') {
    if (notifyRecipients) return S.authorizationTerms[continuing ? 'continuingRecipients' : 'recipients'];
    return S.authorizationTerms[continuing ? 'continuing' : 'live'];
  }
  return S.authorizationTerms.test;
}
function signaturePanel(terms: AuthorizationTerms | null | undefined) {
  if (!terms) return '';
  return (
    '<fieldset class="signature-panel"><legend>' +
    icon('stamp', 20) +
    'Einmal unterschreiben</legend><p>Wir legen deine Vollmacht bei Löschanfragen per E-Mail automatisch bei. Du kannst sie jederzeit widerrufen.</p>' +
    '<details><summary>Vollmacht lesen</summary>' +
    terms.paragraphs.map((p) => '<p>' + e(p) + '</p>').join('') +
    '</details><label class="field">Dein vollständiger Name als Unterschrift<input name="signatureName" maxlength="120" required></label></fieldset>'
  );
}
function onboarding() {
  invitePreview = null;
  const automaticAvailable = !!S.automaticRoutes?.length;
  const modes = [
    ...(automaticAvailable ? [['automatic', 'Vergissmich übernimmt den Versand']] : []),
    ...(S.pilotAvailable ? [['live', 'Mit Einladungscode starten']] : []),
    ...(S.production ? [] : [['test', 'Mit Testanfragen ausprobieren']]),
  ];
  if (!modes.length)
    return modal('Dein Schutzprofil', '<p>Der Versand ist derzeit noch nicht verfügbar. Sobald er freigegeben ist, kannst du dein Schutzprofil einrichten.</p>');
  const options = S.production && modes.length === 1
    ? '<input type="hidden" name="sendMode" value="' + modes[0][0] + '">'
    : automaticAvailable || S.pilotAvailable
      ? '<label class="field">Wie möchtest du starten?<select name="sendMode">' +
        modes.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') +
        '</select></label>'
      : '';
  modal(
    'Dein Schutzprofil',
    '<form id="onboard-form"><p class="notice">' +
      icon(S.production ? 'shield' : 'flask', 15) +
      (S.production
        ? ' Mit deiner Vollmacht bearbeitet Vergissmich die Löschanfragen für dich.</p>'
        : ' Testanfragen gehen nur an das Testpostfach von Vergissmich.</p>') +
      '<p class="hint">Die <a class="source" href="/datenschutz" target="_blank" rel="noopener noreferrer" aria-label="Datenschutzhinweise (neuer Tab)">Datenschutzhinweise</a> erklären, wie wir deine Angaben verwenden.</p>' +
      (S.account || S.production
        ? ''
        : '<div class="sample-choice"><div><strong>Erst ausprobieren?</strong><small>Vier Fälle mit automatischen Testantworten.</small></div><button type="button" class="btn tiny" data-act="sample">Probelauf starten</button></div>') +
      '<label class="field">Vor- und Nachname<input name="name" autocomplete="name" maxlength="120" required></label><label class="field">E-Mail-Adresse<input type="email" name="email" autocomplete="email" maxlength="200" value="' +
      e(S.account?.email) +
      '" required' +
      (S.account?.emailVerified ? ' readonly' : '') +
      '></label><div class="twocol"><label class="field">Wo wohnst du?<select name="country" id="on-country">' +
      S.countries
        .map(
          (c) =>
            '<option value="' +
            c +
            '" ' +
            (c === 'DE' ? 'selected' : '') +
            '>' +
            e(countryName(c)) +
            '</option>',
        )
        .join('') +
      '</select></label><label class="field">Wie oft sollen wir prüfen?<select name="intervalMonths"><option value="3">Alle 3 Monate</option><option value="2">Alle 2 Monate</option></select></label></div>' +
      options +
      (S.pilotAvailable
        ? '<div id="pilot-field" hidden><label class="field">Einladungscode für den Versand<input name="pilotCode" autocomplete="off" maxlength="100" type="password" aria-describedby="pilot-hint"></label><button type="button" class="btn tiny" data-act="check-invite">Anbieter anzeigen</button><p class="hint" id="pilot-hint"></p></div>'
        : '') +
      '<div id="on-targets"></div>' +
      '<fieldset id="setup-identifiers" class="signature-panel" hidden><legend>' +
      icon('file', 18) +
      'Weitere persönliche Angaben</legend><p>Die gewählten Anbieter können diese Angaben zur Zuordnung brauchen. Ergänze, was auf dich zutrifft.</p>' +
      '<label class="field" data-identifier="address">Postanschrift<input name="address" maxlength="240" autocomplete="street-address"></label>' +
      '<label class="field" data-identifier="birthDate">Geburtsdatum<input type="date" name="birthDate" max="' +
      new Date().toISOString().slice(0, 10) +
      '" autocomplete="bday"></label>' +
      '<label class="field" data-identifier="phone">Telefonnummer mit Ländervorwahl<input type="tel" name="phone" maxlength="36" placeholder="+49 …" autocomplete="tel"></label>' +
      '<label class="field" data-identifier="profileUrl">Link zu deinem Eintrag beim Anbieter<input type="url" name="profileUrl" maxlength="512" placeholder="https://…"></label>' +
      '</fieldset>' +
      '<details id="on-work" hidden><summary>Berufliche Kontaktdaten · freiwillig</summary>' +
      '<p class="hint">Diese Anbieter ordnen Anfragen einer beruflichen E-Mail-Adresse zu.</p>' +
      '<label class="check"><input type="checkbox" name="workEmail">Die oben eingegebene E-Mail-Adresse nutze ich beruflich.</label>' +
      '<div id="linked-profile-setup" data-profile-data-editor hidden><p class="hint">Du kannst auch eine berufliche Adresse per Code bestätigen. Markiere sie dafür als beruflich.</p>' +
      '<p id="linked-work-count" class="hint" role="status"></p>' + linkedEmailForm() + '</div>' +
      '<div id="on-work-targets"></div></details>' +
      '<div id="on-proof"></div>' +
      '<div id="future-coverage" hidden><label class="check"><input type="checkbox" name="futureBrokers" disabled>Weitere freigegebene Anbieter automatisch aufnehmen</label><p class="hint">Wir verwenden dafür deine bestätigte Konto-E-Mail. Deine abgewählten Anbieter bleiben ausgenommen.</p></div>' +
      '<div id="recipient-consent" hidden><label class="check"><input type="checkbox" name="trackRecipients" disabled>Nach der Weitergabe meiner Daten fragen</label><p class="hint">Bei E-Mail-Löschanfragen fragen wir mit, wen der Anbieter über die Löschung informiert hat.</p></div>' +
      '<div id="on-signature"></div><p class="error" role="alert"></p><div class="actions"><button class="btn primary" type="submit">' +
      icon('shield', 16) +
      'Unterschreiben und starten</button>' +
      '</div></form><form id="onboarding-email-confirmation"></form>',
  );
  const form = $<HTMLFormElement>('#onboard-form');
  const emailForm = $<HTMLFormElement>('#onboarding-email-confirmation');
  const linkedSetup = $('#linked-profile-setup', form);
  // Verification fields belong to the separate confirmation action, outside profile validation.
  for (const input of linkedSetup.querySelectorAll('input')) input.setAttribute('form', emailForm.id);
  emailForm.addEventListener('submit', (event) => event.preventDefault());
  $('input[name="workEmail"]', form).addEventListener('change', () => updateSetupFields(form));
  updateTargets();
  if (S.profileDataAvailable && S.emailVerificationAvailable) profileDataUi.load(linkedSetup).catch(() => {});
}
function setupChoices(mode: string, country: string) {
  const automatic = mode === 'automatic';
  const approved = new Map((S.automaticRoutes || [])
    .filter((route) => route.country === country).map((route) => [route.id, route]));
  const pilot = new Set(invitePreview?.brokers || S.pilotBrokers);
  return S.brokers
    .filter(({ id, regions }) => fits({ regions }, country) &&
      (automatic ? approved.has(id) : mode !== 'live' || pilot.has(id)))
    .map((broker) => {
      const partner = mode === 'live' && invitePreview?.drpBrokers?.includes(broker.id);
      const identifiers = automatic ? (approved.get(broker.id)?.identifiers ?? []) : partner ? ['email'] : broker.identifiers;
      const needsWork = identifiers.includes('workEmail') || (mode === 'live' && !invitePreview);
      return { broker, identifiers, needsWork };
    });
}
function setupCheckbox(broker: Broker, checked: Set<FormDataEntryValue>) {
  return '<label class="check"><input type="checkbox" name="brokers" value="' + e(broker.id) + '"' +
    (checked.has(broker.id) ? ' checked' : '') + '>' + e(broker.name) + '</label>';
}
function updateSetupFields(form: HTMLFormElement) {
  const mode = form.querySelector<HTMLInputElement | HTMLSelectElement>('[name="sendMode"]')?.value || 'test';
  const work = $<HTMLDetailsElement>('#on-work', form);
  const linked = mode === 'automatic' ? S.linkedProfessional || 0 : 0;
  const canSelectWork = $<HTMLInputElement>('input[name="workEmail"]', form).checked || linked > 0;
  for (const input of work.querySelectorAll<HTMLInputElement>('input[name=brokers]')) {
    input.disabled = !canSelectWork;
    if (input.disabled) input.checked = false;
  }
  const selected = new Set(new FormData(form).getAll('brokers'));
  const choices = setupChoices(mode, $<HTMLSelectElement>('#on-country', form).value).filter(({ broker }) => selected.has(broker.id));
  const needed = new Set(choices.flatMap(({ identifiers }) => identifiers));
  const fields = $('#setup-identifiers', form);
  for (const label of fields.querySelectorAll<HTMLElement>('[data-identifier]')) {
    label.hidden = !needed.has(label.dataset.identifier ?? '');
    $<HTMLInputElement>('input', label).disabled = label.hidden;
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
  $<HTMLButtonElement>('button[type=submit]', form).disabled = selected.size === 0;
}
function updateTargets() {
  const f = document.querySelector<HTMLFormElement>('#onboard-form');
  if (!f) return;
  const mode = f.querySelector<HTMLInputElement | HTMLSelectElement>('[name="sendMode"]')?.value || (S.production ? 'automatic' : 'test');
  const pilot = mode === 'live';
  const automatic = mode === 'automatic';
  const live = pilot || automatic;
  const country = $<HTMLSelectElement>('#on-country', f).value;
  const choices = setupChoices(mode, country);
  const personal = choices.filter(({ needsWork }) => !needsWork);
  const professional = choices.filter(({ needsWork }) => needsWork);
  const brokers = choices.map(({ broker }) => broker);
  const future = $<HTMLInputElement>('input[name="futureBrokers"]', f);
  const canExpand = automatic && euList.includes(country) && !!S.authorizationTerms.continuing && brokers.length > 0;
  $('#future-coverage').hidden = !canExpand;
  future.disabled = !canExpand;
  if (!canExpand) future.checked = false;
  const notice = $<HTMLInputElement>('input[name="trackRecipients"]', f);
  const canTrack = automatic && euList.includes(country) && !!S.authorizationTerms.recipients &&
    brokers.some(({ route }) => route === 'email');
  $('#recipient-consent').hidden = !canTrack;
  notice.disabled = !canTrack;
  if (!canTrack) notice.checked = false;
  const terms = currentTerms(live ? 'live' : 'test', future.checked, notice.checked);
  const targets = $('#on-targets');
  const scope = JSON.stringify([mode, country, choices.map(({ broker, needsWork }) => [broker.id, needsWork])]);
  const checked =
    targets.dataset.scope === scope
      ? new Set(new FormData(f).getAll('brokers'))
      : new Set(personal.map(({ broker }) => broker.id));
  const isOpen = targets.querySelector('details')?.open;
  const noticeCopy = $('.notice', f).lastChild;
  if (noticeCopy) noticeCopy.textContent = live
    ? automatic && !brokers.length
      ? ' Für deinen Wohnort ist der direkte Versand noch nicht verfügbar.'
      : ' Du gibst deine Angaben und Vollmacht einmal ab. Danach bearbeiten wir die Löschanfragen für dich.'
    : ' Testanfragen gehen nur an das Testpostfach von Vergissmich.';
  const signature = $('#on-signature');
  const termsKey = terms ? terms.version + ':' + terms.agent : '';
  if (signature.dataset.terms !== termsKey) {
    const entered = f.querySelector<HTMLInputElement>('[name="signatureName"]')?.value;
    signature.innerHTML = signaturePanel(terms);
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
  targets.innerHTML = personal.length
    ? '<details' + (isOpen ? ' open' : '') + '><summary>Persönliche Anbieter</summary>' +
      '<p class="hint">Die Auswahl richtet sich nach deinem Wohnsitz. Hier kannst du Anbieter einzeln abwählen.</p>' +
      personal.map(({ broker }) => setupCheckbox(broker, checked)).join('') + '</details>'
    : '<p class="hint">' + (pilot && !invitePreview && !brokers.length
      ? 'Prüfe deinen Einladungscode, um die freigegebenen Anbieter zu sehen.'
      : 'Für deinen Wohnsitz ist in dieser Auswahl derzeit kein Anbieter für persönliche Daten freigegeben.') + '</p>';
  const work = $<HTMLDetailsElement>('#on-work', f);
  const workEmail = $<HTMLInputElement>('input[name="workEmail"]', f);
  work.hidden = professional.length === 0;
  workEmail.disabled = work.hidden;
  if (work.hidden) {
    work.open = false;
    workEmail.checked = false;
  }
  $('#on-work-targets', work).innerHTML = professional
    .map(({ broker }) => setupCheckbox(broker, checked)).join('');
  $('#on-proof', f).innerHTML = eligibleProof.length
    ? '<details><summary>Geprüften Zusatznachweis hinterlegen</summary><p class="hint">Einzelne Anbieter verlangen ein eigenes Dokument. Hinterlege es hier, falls der Dienst es bereits geprüft hat.</p><label class="field">Empfänger<select name="proofBroker">' +
      eligibleProof.map((b) => '<option value="' + e(b.id) + '">' + e(b.name) + '</option>').join('') +
      '</select></label><label class="field">Unterschriebene PDF, maximal 512 KB<input type="file" name="proofFile" accept="application/pdf"></label></details>'
    : '';
  updateSetupFields(f);
}
function recipientNoticeHistory(rounds: RecipientRound[]) {
  if (!rounds.length) return '';
  const stage = {
    voluntary: 'Der Anbieter hat von sich aus Angaben gemacht.',
    sent: 'Empfängerauskunft angefragt.',
    prepared: 'Empfängerauskunft in der Anfrage vorgesehen.',
    held: 'Die Anfrage nach Empfängern ist noch offen.',
  };
  return '<details><summary>Weitergabe und Benachrichtigungen</summary>' +
    rounds.map(({ current, requestStatus, deliveredAt, followupStatus, reports }) => {
      const entries = reports.map((report) => {
        const content = report.kind === 'none'
          ? '<p>Der Anbieter meldet, dass er die Daten an keine Empfänger weitergegeben hat.</p>'
          : report.kind === 'exception'
            ? '<p>Der Anbieter nennt eine Ausnahme · ' + e(report.reason) + '</p>'
            : '<ul>' + report.recipients.map(({ name, status }) =>
              '<li>' + e(name) + ' · ' + (status === 'notified' ? 'Laut Anbieter benachrichtigt' : 'Vom Anbieter benannt') +
              '</li>').join('') + '</ul>';
        return '<span class="item-sub">Meldung vom ' + day(report.recordedAt, true) + '</span>' + content;
      }).join('');
      return '<div class="history-round"><strong>' + (current ? 'Aktuelle Anfrage' : 'Frühere Anfrage') +
        (deliveredAt ? ' · ' + day(deliveredAt, true) : '') + '</strong><p>' + e(stage[requestStatus]) + '</p>' +
        (followupStatus ? '<p class="hint">' +
          (followupStatus === 'sent' ? 'Zur Empfängerauskunft nachgefasst.' : 'Nachfrage eingeplant.') + '</p>' : '') +
        (entries || (requestStatus === 'sent' ? '<p class="hint">Eine Rückmeldung dazu steht aus.</p>' : '')) + '</div>';
    }).join('') +
    '<p class="hint">Für eine Löschung beim Empfänger braucht es dessen eigene Bestätigung.</p></details>';
}
function caseIdentifierStatus(coverage: IdentifierCoverage[]) {
  if (!coverage.length) return '';
  const fields: Record<string, string> = {
    email: 'E-Mail-Adresse',
    workEmail: 'Berufliche E-Mail-Adresse',
    address: 'Anschrift',
    phone: 'Telefonnummer',
    profileUrl: 'Online-Profil',
  };
  const outcomes = ['confirmed', 'no_match', 'restricted', 'suppressed', 'declined'];
  return `<section aria-labelledby="case-identifiers-title">
    <h3 id="case-identifiers-title">Status deiner Angaben</h3>
    <p class="hint">Der Stand bezieht sich auf die Angaben in der jeweiligen Anfrage.</p>
    <ul class="case-identifier-list" role="list">
      ${coverage.map(({ field, value, result, requestOpen }) => {
        const hasResult = result !== null && outcomes.includes(result);
        const pending = requestOpen
          ? `<span class="pill blue">${icon('clock', 13)}${hasResult ? 'Neue Anfrage läuft' : 'Anfrage läuft'}</span>`
          : '';
        const evidence = hasResult
          ? badge(result)
          : pending ? '' : `<span class="pill neutral">${icon('file', 13)}Noch kein Beleg</span>`;
        return `<li>
          <div class="case-identifier-value"><span class="item-sub">${e(fields[field] ?? 'Angabe')}</span><bdi>${e(value)}</bdi></div>
          <div class="pills">${evidence}${pending}</div>
        </li>`;
      }).join('')}
    </ul>
  </section>`;
}
async function inspectCase(id: string) {
  const c = row(id);
  if (!c) return;
  const {
    message, broker: b, suppression, copiesRemovedAt, previousSuppressions = [], recipientHistory = [], identifierCoverage = [],
  } = await api<CaseDetail>('/api/cases/' + encodeURIComponent(id));
  const history = S.events.filter((ev) => ev.caseId === id);
  const sample = S.demo
    ? 'Die Angaben in diesem Beispiel veranschaulichen den Ablauf.'
    : S.mode === 'test'
      ? 'Lokaler Testvorgang. Die Nachrichten bleiben im Testpostfach.'
      : S.mode === 'gmail'
        ? 'Versand aus deinem verbundenen Postfach.'
        : S.automatic
          ? 'Der Dienst bearbeitet deine Löschanfrage.'
          : 'Freigegebener Pilotvorgang.';
  modal(
    b.name,
    badge(c.status) +
      '<p class="hint">' +
      sample +
      '</p><dl class="facts"><dt>Angelegt</dt><dd>' +
      day(c.created, true) +
      '</dd><dt>Wiedervorlage</dt><dd>' +
      (c.due ? day(c.due, true) : 'Noch kein Termin') +
      (suppression
        ? '</dd><dt>Dauerhaft ausgeschlossen aus</dt><dd>' +
          e(suppression.scope) +
          '</dd><dt>Sperre bestätigt am</dt><dd>' +
          day(suppression.confirmedAt, true) +
          (suppression.erasureConfirmed ? '</dd><dt>Löschung</dt><dd>Ebenfalls bestätigt' : '')
        : '') +
      '</dd></dl>' +
      caseIdentifierStatus(identifierCoverage) +
      recipientNoticeHistory(recipientHistory) +
      (previousSuppressions.length
        ? '<details><summary>Frühere dauerhafte Sperren</summary><ul>' +
          previousSuppressions.map(({ scope, confirmedAt }) =>
            '<li>' + e(scope) + ' · bestätigt am ' + day(confirmedAt, true) + '</li>').join('') +
          '</ul></details>'
        : '') +
      (c.replyPending
        ? '<p class="notice">Der Dienst prüft die Antwort des Anbieters.</p>'
        : ['action', 'review'].includes(c.status)
        ? '<p class="notice">Der Dienst prüft, wie die Anfrage weiterbearbeitet werden kann.</p>'
        : '') +
      '<details><summary>Kontaktweg und Anbieterinformationen</summary>' +
      presentation(b) +
      '</details>' +
      (message
        ? '<details><summary>Anfragetext ansehen</summary><div class="msg">' +
          e('An: ' + message.to + '\nBetreff: ' + message.subject + '\n\n' + message.text) +
          '</div></details>'
        : copiesRemovedAt
          ? '<p class="hint">Der gespeicherte Anfragetext wurde am ' + e(day(copiesRemovedAt, true)) + ' entfernt.</p>'
          : '') +
      '<h3>Fallverlauf</h3>' +
      history
        .map(
          (ev) =>
            '<div class="event"><span class="item-icon ' +
            (statusStyle[ev.kind] || ['slate'])[0] +
            '">' +
            icon((statusStyle[ev.kind] || ['slate', 'file'])[1], 15) +
            '</span><div><span class="event-title">' +
            e(S.states[ev.kind] || 'Wiedervorlage') +
            '</span><span class="item-sub">' +
            e(ev.detail) +
            '</span><span class="item-sub">' +
            day(ev.at, true) +
            '</span></div></div>',
        )
        .join(''),
  );
}
function searchModal() {
  modal(
    'Arbeitsbereich durchsuchen',
    '<label class="searchbox">' +
      icon('search') +
      '<input id="global-query" type="search" aria-label="Suche" placeholder="Broker oder Bereich eingeben"></label><div id="global-results"></div>',
  );
  globalResults('');
  $('#global-query').focus();
}
function globalResults(q: string) {
  const str = q.toLocaleLowerCase();
  const found = Object.entries(dashboardViews)
    .filter(([, page]) => page.label.toLocaleLowerCase().includes(str))
    .map(
      ([id, page]) =>
        '<button class="event" data-nav="' +
        id +
        '"><span class="item-icon slate">' +
        icon(page.icon, 15) +
        '</span><span class="event-title">' +
        page.label +
        '</span></button>',
    )
    .concat(
      S.brokers
        .filter((b) => b.name.toLocaleLowerCase().includes(str))
        .slice(0, 8)
        .map(
          (b) =>
            '<button class="event" data-broker="' +
            e(b.id) +
            '">' +
            brokerMark(b) +
            '<span class="event-title">' +
            e(b.name) +
            '</span></button>',
        ),
    );
  $('#global-results').innerHTML = found.join('') || empty('Keine Treffer.');
}
function recoveryModal() {
  modal(
    'Arbeitsbereich wiederherstellen',
    '<form id="recover-form"><p>Gib den gespeicherten Wiederherstellungscode ein. Danach erhältst du einen neuen Code.</p><label class="field">Wiederherstellungscode<input name="code" autocomplete="off" type="password" maxlength="51" required></label><p class="error" role="alert"></p><button class="btn primary" type="submit">Arbeitsbereich öffnen</button></form>',
  );
}
function showRecoveryCode(code: string) {
  modal(
    'Dein Wiederherstellungscode',
    '<p>Speichere den Code an einem privaten Ort. ' +
      (S.account
        ? 'Mit ihm kannst du einmal ein neues Passwort für dein Konto setzen.'
        : 'Er öffnet deinen Arbeitsbereich und wird bei der nächsten Nutzung ersetzt.') +
      '</p><label class="field">Wiederherstellungscode<input readonly value="' +
      e(code) +
      '"></label><div class="actions">' +
      toolBtn('download-recovery', 'Code als Text speichern', 'download') +
      toolBtn('close', 'Schließen') +
      '</div>',
  );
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
  const form = new FormData(f);
  const data: Record<string, string> = {};
  for (const [field, value] of form) if (typeof value === 'string') data[field] = value;
  const button = $<HTMLButtonElement>('button[type=submit]', f);
  button.disabled = true;
  suppressRefresh = true;
  try {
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
        if (!renewalPreview) throw Error('Prüfe zuerst den Verlängerungscode.');
        S = await api<DashboardState>('/api/pilot-renew', {
          pilotCode: data.pilotCode?.trim() ?? '',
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
      const terms = currentTerms(mode, futureBrokers, trackRecipients);
      if (!terms) throw Error('Die Vollmacht ist gerade nicht verfügbar.');
      const { version, agent } = terms;
      const signature = { name: data.signatureName, version, agent };
      delete data.signatureName;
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
        brokers: bs,
        intervalMonths: Number(data.intervalMonths),
        autoExpand: bs.length === S.brokers.filter((b) => fits(b, country)).length,
      });
      go('overview');
      showToast('Schutzprofil eingerichtet. Wir übernehmen ab hier.');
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
    button.disabled = false;
    suppressRefresh = false;
  }
});
document.addEventListener('input', (ev) => {
  if (!(ev.target instanceof HTMLInputElement)) return;
  if (ev.target.name === 'pilotCode' && ev.target.form?.id === 'renew-form' && renewalPreview) {
    renewalPreview = null;
    $('#renewal-details').textContent = '';
    $<HTMLButtonElement>('#renew-submit').disabled = true;
  }
  if (ev.target.name === 'pilotCode' && invitePreview && ev.target.form?.id === 'onboard-form') {
    invitePreview = null;
    updateTargets();
  }
  if (ev.target.id === 'catalog-search') {
    query = ev.target.value;
    $('#catalog-rows').innerHTML = catalogRows();
  }
  if (ev.target.id === 'global-query') globalResults(ev.target.value);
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
    $('#catalog-rows').innerHTML = catalogRows();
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
    if (d.filter) {
      filter = d.filter;
      return go('cases');
    }
    if (d.cat) {
      catalogMode = d.cat;
      return render();
    }
    if (d.case) return await inspectCase(d.case);
    if (d.broker) {
      const b = br(d.broker);
      if (b) modal(b.name, presentation(b));
      return;
    }
    if (d.candidate) {
      const b = catalog?.candidates.find((b) => b.id === d.candidate);
      if (!b) return;
      return modal(
        b.name,
        '<span class="pill amber">In Prüfung</span><p>' +
          e(b.category) +
          ' · ' +
          e(b.regions.join(', ') || 'International, Region offen') +
          '</p><p>Wir prüfen, ob der Anbieter für Löschanfragen infrage kommt.</p>',
      );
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
      return modal(
        'Konto dauerhaft löschen?',
        '<form id="delete-account-form"><p>Dein Konto, Schutzprofil und Fallverlauf werden aus diesem Arbeitsbereich entfernt.</p><label class="field">Passwort<input type="password" name="password" autocomplete="current-password" maxlength="256" required></label><p class="error" role="alert"></p><div class="actions"><button type="submit" class="btn danger">Konto löschen</button>' +
          toolBtn('close', 'Abbrechen') +
          '</div></form>',
      );
    if (act === 'onboard') {
      if (S.readOnlyDemo) return location.assign('/registrieren');
      return onboarding();
    }
    if (act === 'sign-existing') {
      const terms = currentTerms('live');
      if (!terms) return showToast('Der Versand durch den Dienst ist gerade nicht verfügbar.');
      return modal(
        'Deine Vollmacht',
        '<form id="sign-existing-form">' +
          signaturePanel(terms) +
          '<p class="error" role="alert"></p><button class="btn primary" type="submit">Vollmacht unterschreiben</button></form>',
      );
    }
    if (act === 'gmail-connect') return await connectGmail();
    if (act === 'gmail-disconnect')
      return modal(
        'Gmail-Verbindung trennen?',
        '<p>Der Versand wartet, bis du das Postfach erneut verbindest.</p><div class="actions">' +
          toolBtn('gmail-disconnect-confirm', 'Verbindung trennen', 'lock', true) +
          toolBtn('close', 'Abbrechen') +
          '</div>',
      );
    if (act === 'gmail-disconnect-confirm') {
      const result = await api<{ state: DashboardState; revoked: boolean }>('/api/gmail/disconnect', {});
      S = result.state;
      close();
      render();
      if (!result.revoked)
        return modal(
          'Gmail lokal getrennt',
          '<p>Google hat die Aufhebung der Sendeberechtigung noch nicht bestätigt.</p><p>' +
            safeLink('https://myaccount.google.com/connections', 'Freigaben im Google-Konto öffnen') +
            '</p>',
        );
      return showToast('Gmail-Verbindung getrennt.');
    }
    if (act === 'recover') return recoveryModal();
    if (act === 'recovery-code') {
      if (S.account) {
        return modal(
          S.recoveryConfigured ? 'Wiederherstellungscode erneuern' : 'Wiederherstellungscode erstellen',
          '<form id="issue-recovery-form">' +
            (S.recoveryConfigured ? '<p>Der neue Code ersetzt den bisherigen.</p>' : '') +
            '<label class="field">Aktuelles Passwort<input name="password" type="password" autocomplete="current-password" maxlength="1024" required></label>' +
            '<p class="error" role="alert"></p><div class="actions"><button type="submit" class="btn primary">Code erstellen</button>' +
            toolBtn('close', 'Abbrechen') +
            '</div></form>',
        );
      }
      if (S.recoveryConfigured)
        return modal(
          'Wiederherstellungscode erneuern?',
          '<p>Ersetze den gespeicherten Code durch den neu erzeugten Code.</p><div class="actions">' +
            toolBtn('issue-recovery', 'Neuen Code erstellen', 'lock', true) +
            toolBtn('close', 'Abbrechen') +
            '</div>',
        );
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
      renewalPreview = null;
      return modal(
        'Pilotmandat verlängern',
        '<form id="renew-form"><label class="field">Verlängerungscode<input name="pilotCode" type="password" maxlength="43" autocomplete="off" required></label><div class="actions">' +
          toolBtn('check-renewal', 'Mandat anzeigen', null) +
          '</div><p class="hint" id="renewal-details"></p><div id="renewal-proof"></div><label class="check"><input name="consent" type="checkbox" required>Ich verlängere den Auftrag für die angezeigten Empfänger bis zum neuen Termin.</label><p class="error" role="alert"></p><button id="renew-submit" class="btn primary" type="submit" disabled>Mandat verlängern</button></form>',
      );
    }
    if (act === 'check-renewal') {
      const form = $<HTMLFormElement>('#renew-form');
      const entry = $<HTMLInputElement>('input[name="pilotCode"]', form);
      const code = entry.value.trim();
      el.disabled = true;
      try {
        const approved = await api<PilotPreview>('/api/pilot-renew-preview', { pilotCode: code });
        if (!form.isConnected || entry.value.trim() !== code) return;
        renewalPreview = approved;
        const recipients = approved.brokers.map(br).filter((broker) => broker !== undefined);
        $('#renewal-details').textContent =
          recipients.map((b) => b.name).join(', ') + ' · Gültig bis ' + day(approved.validUntil, true);
        const signed = recipients.filter((b) => b.dispatch === 'signed_mandate');
        $('#renewal-proof').innerHTML = signed.length
          ? '<label class="field">Empfänger einer neuen Vollmacht<select name="proofBroker">' +
            signed.map((b) => '<option value="' + e(b.id) + '">' + e(b.name) + '</option>').join('') +
            '</select></label><label class="field">Geprüfte neue Vollmacht als PDF, falls erforderlich<input type="file" name="proofFile" accept="application/pdf"></label>'
          : '';
        $<HTMLButtonElement>('#renew-submit').disabled = false;
      } catch (err) {
        if (form.isConnected) $('#renewal-details').textContent = errorMessage(err);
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
      return modal(
        'Neueste Aktivitäten',
        S.events.slice(0, 6).map(eventHtml).join('') || empty('Noch keine Aktivitäten.'),
      );
    if (act === 'export') return exportData();
    if (act === 'pause') {
      S = await api<DashboardState>('/api/pause', { paused: !S.paused });
      render();
      return showToast(S.paused ? 'Auftrag pausiert.' : 'Auftrag fortgesetzt.');
    }
    if (act === 'interval')
      return modal(
        'Schutzlauf planen',
        '<form id="interval-form"><label class="field">Rhythmus ab heute<select name="months">' +
          [2, 3]
            .map(
              (n) =>
                '<option value="' +
                n +
                '" ' +
                (S.intervalMonths === n ? 'selected' : '') +
                '>Alle ' +
                n +
                ' Monate</option>',
            )
            .join('') +
          '</select></label><p class="hint">Abgeschlossene Anfragen werden erneut vorbereitet. Bei offenen E-Mail-Anfragen erfolgt eine Nachfrage zum bestehenden Vorgang.</p><p class="error"></p><button class="btn primary" type="submit">Rhythmus speichern</button></form>',
      );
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
        '<p>' +
          (act === 'reset'
            ? (S.production ? 'Profil, Vorgänge und Verlauf werden gelöscht. ' : 'Profil, lokale Testpost, Vorgänge und Verlauf werden gelöscht. ') +
              (S.account
                ? 'Dein Konto bleibt für einen neuen Schutzauftrag verfügbar.'
                : 'Danach öffnet sich die Demoansicht.')
            : 'Künftige Versandaufträge werden gestoppt. Bereits begonnene Zustellungen können noch eintreffen.') +
          '</p>' +
          (S.cases.some((c) => c.partnerPending)
            ? '<p class="notice">' +
              (act === 'reset'
                ? 'Offene Partneranfragen laufen beim Empfänger weiter, bis ihre Rücknahme bestätigt ist. Die Bestätigung erscheint nach dem Widerruf in deinem Fallverlauf.'
                : 'Der Dienst stößt die Rücknahme offener Partneranfragen an. Sobald der Partner sie bestätigt, erscheint der Beleg im Fallverlauf.') +
              '</p>'
            : '') +
          '<div class="actions">' +
          toolBtn(
            'do-' + act,
            act === 'reset' ? 'Arbeitsbereich löschen' : 'Auftrag widerrufen',
            null,
            true,
          ) +
          toolBtn('close', 'Abbrechen') +
          '</div>',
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
    S.linkedProfessional = items.filter(({ kind, professional }) => kind === 'email' && professional).length;
    const form = document.querySelector<HTMLFormElement>('#onboard-form');
    if (form) updateSetupFields(form);
  },
});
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
    setInterval(async () => {
      if (!S || (S.demo && !S.account?.emailVerified) || S.workspaceUnavailable || suppressRefresh || document.hidden || dialog().open) return;
      try {
        const fresh = await api<DashboardState>('/api/state');
        if (
          JSON.stringify([fresh.events[0], fresh.nextRun, fresh.paused, fresh.family]) !==
          JSON.stringify([S.events[0], S.nextRun, S.paused, S.family])
        ) {
          S = fresh;
          render();
        }
      } catch {}
    }, 3500);
  } catch (err) {
    $('#content').innerHTML =
      '<h1>Arbeitsbereich nicht erreichbar</h1><p>' + e(errorMessage(err)) + '</p><a href="/">Erneut laden</a>';
  }
}
start();
