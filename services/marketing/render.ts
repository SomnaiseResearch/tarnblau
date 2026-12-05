import { html, raw } from 'hono/html';
import { iconGlyph } from '../../src/shared/icons.ts';
import { demoAvailable } from '../demo-config.ts';
import { guidePaths, isLegalPage, pages, type MarketingPage } from './content.ts';

const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const art = {
  key: ['pixel-bluetenschluessel.svg', 112, 67],
  ranke: ['pixel-bluetenranke.svg', 34, 113],
  swallow: ['pixel-kurier.svg', 126, 81],
  mailbox: ['pixel-postkasten.svg', 112, 96],
};

type ArtName = keyof typeof art | 'distribution' | 'receipt' | 'scan';

type NavigationLink = [url: string, label: string];

const menu: NavigationLink[] = [
  ['/so-funktionierts', 'Ablauf'],
  ['/datenbroker', 'Anbieter'],
  ['/sicherheit', 'Sicherheit'],
  ['/familie', 'Familie'],
  ['/wissen', 'Ratgeber'],
];

function isArtName(name: string): name is ArtName {
  return Object.hasOwn(art, name) || name === 'distribution' || name === 'receipt' || name === 'scan';
}

function sprite(name: string | undefined, className = '') {
  if (!name || !isArtName(name)) return null;
  if (name === 'distribution' || name === 'receipt' || name === 'scan') {
    return html`<span class="guide-pixel guide-pixel-${name}" aria-hidden="true"><span></span></span>`;
  }
  const [file, width, height] = art[name];
  return html`<img class="sprite ${className}" src="/assets/${file}" width="${width}" height="${height}" alt="">`;
}

function logo() {
  return html`<a class="brand-home" href="/" aria-label="Vergissmich · Startseite"><img src="/assets/mark.svg" width="38" height="38" alt=""><span>Vergissmich</span></a>`;
}

function heroUtility() {
  return html`<div class="width hero-utility">${logo()}<a class="login-link" href="/anmelden">Anmelden</a></div>`;
}

function buttons() {
  const demo = demoAvailable ? html`<a class="action secondary" href="/demo">Demo ansehen</a>` : null;
  return html`<div class="actions"><a class="action primary" href="/registrieren">Konto erstellen</a>${demo}</div>`;
}

function featureLink(path: string, label: string) {
  return html`<a class="text-link" href="${path}">${label}</a>`;
}

function icon(name: string, size: number) {
  const { shape, detail } = iconGlyph(name);
  return html`<svg class="pixel-icon" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="${shape}"/>${detail ? html`<path d="${detail}" opacity=".55"/>` : null}</svg>`;
}

function stepArt(glyph: string, accent: string) {
  return html`<div class="step-art" aria-hidden="true"><span class="step-symbol">${icon(glyph, 44)}<span>${icon(accent, 17)}</span></span></div>`;
}

function protectionPreview() {
  return html`<div class="case-preview">
    <div class="case-preview-head">
      <div><p>Fallakte · Beispiel</p><h3>Berufsverzeichnis</h3></div>
      ${icon('db', 27)}
    </div>
    <div class="case-preview-row"><div><span>Frühere Arbeitsadresse</span><strong>mika@alt.example.invalid</strong></div><span class="preview-pill good">${icon('lock', 15)} Sperre bestätigt</span></div>
    <div class="case-preview-row"><div><span>Neue Arbeitsadresse</span><strong>mika@neu.example.invalid</strong></div><span class="preview-pill active">${icon('clock', 15)} Anfrage läuft</span></div>
    <p class="case-preview-note">${icon('calendar', 16)} Prüfung im gewählten Rhythmus</p>
    <span class="preview-pixels" aria-hidden="true"></span>
  </div>`;
}

function protectionDetails() {
  const signals = [
    ['shield', 'Bestätigte Löschung', 'Eine Rückmeldung ist der Anfrage nachvollziehbar zugeordnet.'],
    ['lock', 'Dauerhafte Sperre', 'Der Anbieter benennt, wo eine Angabe dauerhaft ausgeschlossen ist.'],
    ['clock', 'Offene Anfrage', 'Du siehst, welche Rückmeldung noch aussteht.'],
  ];
  return html`<div class="case-preview">
    <div class="case-preview-head"><h3>In deiner Fallakte</h3>${icon('file', 27)}</div>
    ${signals.map(([glyph, title, copy]) =>
      html`<div class="case-preview-row"><div><strong>${title}</strong><span>${copy}</span></div>${icon(glyph, 16)}</div>`,
    )}
    <span class="preview-pixels" aria-hidden="true"></span>
  </div>`;
}

function closing() {
  return html`<section class="next-step" aria-labelledby="next-step-title">
    <div class="width next-step-inner"><div><h2 id="next-step-title">Starte mit deinem Schutzprofil.</h2>
    <p>Lege dein Konto an und sieh, welche freigegebenen Anfragen für dich möglich sind.</p>${buttons()}</div>
    ${sprite('key', 'next-key')}</div>
  </section>`;
}

function articles(paths: string[], headingTag: 'h2' | 'h3' = 'h3') {
  return html`<div class="article-grid">${paths.map((path) => {
    const page = pages[path];
    const heading = headingTag === 'h2' ? html`<h2>${page.title}</h2>` : html`<h3>${page.title}</h3>`;
    return html`<a class="article-link" href="${path}">${sprite(page.art)}
      <div>${heading}<p>${page.description}</p></div></a>`;
  })}</div>`;
}

function home() {
  return html`<section class="home-hero">
    ${heroUtility()}
    <div class="width hero-grid">
      <div class="hero-copy">
        <h1>Daten bei Brokern <em>löschen lassen.</em></h1>
        <p>Du hinterlegst deine Angaben und unterschreibst einmal. Vergissmich übernimmt freigegebene Löschanfragen und zeigt dir, was Anbieter bestätigen.</p>
        ${buttons()}
      </div>
      <div class="hero-scene" data-pixel-scene aria-hidden="true">
        <img class="postlight" src="/assets/pixel-postlicht.svg" width="640" height="560" alt="" fetchpriority="high">
        ${sprite('swallow', 'hero-swallow')}${sprite('mailbox', 'hero-mailbox')}
      </div>
    </div>
  </section>
  <section class="width section workflow" aria-labelledby="workflow-title">
    <div class="section-head"><h2 id="workflow-title">Einmal einrichten. Schutz im Blick behalten.</h2>${featureLink('/so-funktionierts', 'Den Ablauf ansehen')}</div>
    <ol class="steps" role="list">
      <li>${stepArt('user', 'plus')}<h3>Angaben hinterlegen</h3><p>Ergänze die E-Mail-Adressen, Anschriften und Telefonnummern, die du prüfen lassen möchtest.</p></li>
      <li>${stepArt('file', 'stamp')}<h3>Auftrag unterschreiben</h3><p>Mit deiner Vollmacht reicht Vergissmich die Anfragen über freigegebene Wege für dich ein.</p></li>
      <li>${stepArt('calendar', 'activity')}<h3>Ergebnisse verfolgen</h3><p>Die Fallakte zeigt Rückmeldungen und die nächsten Prüfungen im Rhythmus von zwei oder drei Monaten.</p></li>
    </ol>
  </section>
  <section class="evidence-section">
    <div class="width section evidence-grid">
      <div><h2>Sieh, was für deine Angaben bestätigt ist.</h2>
        <p>Eine Rückmeldung gilt für die Angaben, die der Anbieter geprüft hat. Deshalb bleiben eine frühere bestätigte Sperre und eine neue offene Anfrage getrennt sichtbar.</p>
        ${featureLink('/wissen/dauerhafte-sperre', 'Dauerhafte Sperren verstehen')}</div>
      ${production ? protectionDetails() : protectionPreview()}
    </div>
  </section>
  <section class="width section scope-section" aria-labelledby="scope-title">
    <div class="section-head"><div><h2 id="scope-title">Für unterschiedliche Datenquellen.</h2><p>Der Wohnsitz und die Freigabe je Anbieter bestimmen, was dein Auftrag umfasst.</p></div>${featureLink('/datenbroker', 'Abdeckung ansehen')}</div>
    <div class="scope-grid">
      <div><span class="icon-tile">${icon('db', 24)}</span><h3>Berufliche Verzeichnisse</h3><p>Vertriebsdatenbanken und Verzeichnisse für berufliche Kontaktdaten.</p></div>
      <div><span class="icon-tile">${icon('file', 24)}</span><h3>Adresshändler</h3><p>Anbieter, die personenbezogene Adressdaten für andere Unternehmen bereitstellen.</p></div>
      <div><span class="icon-tile">${icon('search', 24)}</span><h3>Telefonverzeichnisse</h3><p>Öffentliche Einträge mit Angaben wie Rufnummer, Name oder Anschrift.</p></div>
    </div>
  </section>
  <section class="width family-feature" aria-labelledby="family-feature-title">
    <div class="family-art" aria-hidden="true"><span class="family-symbol"><span>${icon('user', 37)}</span>${icon('link', 25)}<span>${icon('user', 37)}</span></span></div>
    <div><h2 id="family-feature-title">Gemeinsamer Überblick. Eigene Konten.</h2>
    <p>Erwachsene in deiner Familie erteilen ihren eigenen Auftrag. Wer möchte, teilt in der Gruppe nur den zusammengefassten Schutzstatus.</p>
    ${featureLink('/familie', 'Familienfunktion kennenlernen')}</div>
  </section>
  <section class="width section knowledge-section" aria-labelledby="knowledge-title">
    <div class="section-head"><h2 id="knowledge-title">Datenschutz zum Nachlesen.</h2>${featureLink('/wissen', 'Alle Ratgeber')}</div>
    ${articles(['/wissen/datenbroker-datenverkauf', '/wissen/loeschbestaetigung-pruefen', '/wissen/datenschutz-sicherheitscheck'])}
  </section>
  <section class="width section questions" aria-labelledby="questions-title">
    <h2 id="questions-title">Häufige Fragen</h2>
    <div>
      <details><summary>Muss ich die Anfragen selbst verschicken?</summary><p>Für freigegebene Wege übernimmt der Dienst den Versand im Rahmen deiner Vollmacht. Wenn ein Anbieter besondere Anforderungen stellt, erscheint der Vorgang in deiner Fallakte zur weiteren Bearbeitung durch den Dienst.</p></details>
      <details><summary>Wann gilt eine Löschung als bestätigt?</summary><p>Eine Löschung erscheint als bestätigt, sobald eine belegte Rückmeldung ihr zugeordnet werden kann. Eine Versand- oder Eingangsbestätigung hat einen eigenen Status.</p></details>
      <details><summary>Kann ich später weitere Angaben ergänzen?</summary><p>Ja. Weitere erreichbare E-Mail-Adressen bestätigst du mit einem Einmalcode. Anschriften und Telefonnummern kannst du im Profil ergänzen. Für passende Anbieter können daraus neue Anfragen entstehen.</p></details>
      ${demoAvailable ? html`<details><summary>Übermittelt die Demo persönliche Daten an Anbieter?</summary><p>Die kostenlose Demo zeigt fiktive Fälle. Du brauchst keine persönlichen Angaben.</p></details>` : null}
    </div>
  </section>
  ${closing()}`;
}

function documentPage(path: string, page: MarketingPage) {
  const guide = path.startsWith('/wissen/');
  const legal = isLegalPage(path);
  const related = (page.related ?? []).filter((url) => Object.hasOwn(pages, url));
  return html`<div class="article-hero">
    ${heroUtility()}
    <div class="width article-hero-inner">
      <div>${guide ? html`<nav class="crumbs" aria-label="Seitenpfad"><a href="/wissen">Ratgeber</a></nav>` : null}
        <h1>${page.title}</h1><p>${page.intro ?? ''}</p></div>
      <div class="article-art" aria-hidden="true">${sprite(page.art)}${sprite('ranke', 'article-stem')}</div>
    </div>
  </div>
  ${path === '/wissen'
    ? html`<section class="width section article-directory" aria-label="Ratgeber">${articles(guidePaths(), 'h2')}</section>`
    : html`<div class="width article-layout">
        <nav class="article-index" aria-label="Auf dieser Seite"><p>Auf dieser Seite</p>
          ${(page.sections ?? []).map(({ heading }, index) => html`<a href="#teil-${index + 1}">${heading}</a>`)}
        </nav>
        <article class="article-body">
          ${page.sections?.map(renderEditorialSection)}
        </article>
      </div>`}
  ${related.length ? html`<section class="width related" aria-labelledby="related-title"><h2 id="related-title">Weiterlesen</h2>${articles(related)}</section>` : null}
  ${legal ? null : closing()}`;
}

function renderEditorialSection(section: NonNullable<MarketingPage['sections']>[number], index: number) {
  const anchor = `teil-${index + 1}`;
  // Only article bodies written in the repository contain intentional inline HTML.
  return html`<section aria-labelledby="${anchor}"><h2 id="${anchor}">${section.heading}</h2>${raw(section.html)}</section>`;
}

function footerGroup(path: string, kind: string, title: string, links: NavigationLink[]) {
  return html`<nav class="footer-group footer-${kind}" aria-labelledby="footer-${kind}">
    <p id="footer-${kind}">${title}</p>
    <ul role="list">${links.map(([url, label]) =>
      html`<li><a href="${url}"${url === path ? html` aria-current="page"` : null}>${label}</a></li>`,
    )}</ul>
  </nav>`;
}

function siteFooter(path: string) {
  const guides = guidePaths().map((url): NavigationLink => [url, pages[url].title]);
  const account: NavigationLink[] = [['/anmelden', 'Anmelden'], ['/registrieren', 'Konto erstellen']];
  if (demoAvailable) account.push(['/demo', 'Demo ansehen']);
  return html`<footer class="footer"><div class="width footer-inner">
    <div class="footer-links">
      ${footerGroup(path, 'information', 'Informationen', [['/', 'Startseite'], ...menu])}
      ${footerGroup(path, 'guides', 'Ratgeberartikel', guides)}
      ${footerGroup(path, 'account', 'Konto', account)}
      ${footerGroup(path, 'legal', 'Rechtliches', [['/impressum', 'Impressum'], ['/datenschutz', 'Datenschutz']])}
    </div>
  </div></footer>`;
}

function renderMarkup(value: ReturnType<typeof html>) {
  if (value instanceof Promise) throw new TypeError('Marketing templates must be synchronous.');
  return value.toString();
}

export function renderPage(path: string, page: MarketingPage, origin: string | null) {
  const title = page.title + ' · Vergissmich';
  const pageUrl = origin ? origin + path : null;
  return renderMarkup(html`<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#111f34">
  <title>${title}</title>
  <meta name="description" content="${page.description}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${page.description}">
  <meta property="og:type" content="${path.startsWith('/wissen/') ? 'article' : 'website'}">
  ${pageUrl ? html`<link rel="canonical" href="${pageUrl}"><meta property="og:url" content="${pageUrl}">` : html`<meta name="robots" content="noindex,nofollow">`}
  <link rel="icon" type="image/svg+xml" href="/assets/mark.svg">
  <link rel="stylesheet" href="/landing.css">
  <link rel="stylesheet" href="/guide-art.css">
  <link rel="stylesheet" href="/flower-pointer.css">
  <script type="module" src="/build/landing-motion.js"></script>
</head>
<body>
  <a class="skip" href="#inhalt">Zum Inhalt</a>
  <main id="inhalt" tabindex="-1">${path === '/' ? home() : documentPage(path, page)}</main>
  ${siteFooter(path)}
</body>
</html>`);
}

export function renderSitemap(origin: string) {
  const locations = Object.keys(pages).filter((path) => !isLegalPage(path));
  return renderMarkup(html`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${locations.map((path) => html`  <url><loc>${origin + path}</loc></url>
`)}</urlset>
`);
}
