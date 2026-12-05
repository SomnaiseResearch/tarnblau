import { icon } from '../public/icons.js';
import { extraPages } from './marketing-extra.js';
import { legalPages } from './marketing-legal.js';

const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const gdpr = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679';
const directoriesLaw = 'https://www.gesetze-im-internet.de/ttdsg/__17.html';
const googleResults = 'https://support.google.com/websearch/answer/11080680?hl=de';
const googleOutdated = 'https://support.google.com/websearch/answer/6349986?hl=de';
const sources = {
  gdpr: `<a href="${gdpr}">Datenschutz-Grundverordnung auf EUR-Lex</a>`,
  directories: `<a href="${directoriesLaw}">§ 17 TDDDG</a>`,
  search: `<a href="${googleResults}">Google-Hilfe für personenbezogene Suchtreffer</a>`,
  outdated: `<a href="${googleOutdated}">Google-Hilfe zu veralteten Inhalten</a>`,
};

const art = {
  key: ['pixel-bluetenschluessel.svg', 112, 67],
  ranke: ['pixel-bluetenranke.svg', 34, 113],
  swallow: ['pixel-kurier.svg', 126, 81],
  mailbox: ['pixel-postkasten.svg', 112, 96],
};

const pages = {
  '/': {
    title: 'Daten bei Brokern löschen lassen',
    description: (production ? '' : 'Produktvorschau von Vergissmich. ') +
      'Erfahre, wie freigegebene Löschanfragen bei Datenbrokern ablaufen und welche Rückmeldungen du siehst.',
  },
  '/so-funktionierts': {
    title: 'So funktioniert dein Schutzauftrag',
    description: 'Ein Profil, eine Vollmacht und ein Überblick. So bereitet Vergissmich Löschanfragen vor, prüft Antworten und plant die nächsten Schutzläufe.',
    intro: 'Du gibst an, welche Daten geprüft werden sollen, und unterschreibst deinen Auftrag. Der Dienst übernimmt die freigegebenen Schritte und hält die Rückmeldungen in deiner Fallakte fest.',
    art: 'swallow',
    sections: [
      { heading: 'Angaben hinterlegen und Auftrag unterschreiben', html: `<p>Du legst ein eigenes Konto an und bestätigst die E-Mail-Adresse. Anschriften, Telefonnummern und weitere bestätigte E-Mails lassen sich bei Bedarf ergänzen. Für den Schutzauftrag siehst du die verfügbaren Anbieter und unterschreibst die Vollmacht für den freigegebenen Umfang.</p><p>${production ? '' : 'Die Vorschau zeigt den Ablauf mit Beispieldaten. '}Jede Übermittlung setzt einen geprüften Kontakt- und Vertretungsweg für den jeweiligen Anbieter voraus.</p>` },
      { heading: 'Anfragen vorbereiten und absenden', html: `<p>Für jeden ausgewählten Anbieter prüft Vergissmich, welche Angaben er zur Zuordnung braucht. Ein Adressverzeichnis kann andere Angaben brauchen als ein Verzeichnis beruflicher Kontaktdaten. Der Dienst verwendet die dazu passenden Daten und fügt die unterschriebene Vollmacht bei, wenn der freigegebene Weg sie verlangt.</p><p>Bei einem noch zu klärenden Formular oder einer besonderen Identitätsanforderung bleibt der Vorgang beim Dienst. Den Stand siehst du in der Fallakte.</p>` },
      { heading: 'Rückmeldungen zuordnen und Schutz fortsetzen', html: `<p>Die Fallakte unterscheidet Versand, Antwort und bestätigtes Ergebnis. Wenn eine belegte Antwort bestimmten Angaben zugeordnet werden kann, erscheint das Ergebnis für diese Angaben. Eine neu verknüpfte Angabe kann eine eigene Anfragerunde auslösen.</p><p>Du wählst einen Rhythmus von zwei oder drei Monaten. Fällige Fälle werden im Rahmen des Auftrags erneut geprüft. Eine nachweislich dauerhaft gesperrte Angabe wird bei späteren turnusmäßigen Anfragen als Ziel ausgenommen.</p>` },
    ],
    related: ['/datenbroker', '/wissen/dauerhafte-sperre', '/sicherheit'],
  },
  '/datenbroker': {
    title: 'Datenbroker und andere Verzeichnisse',
    description: 'Welche Anbieter personenbezogene Daten führen, welchen Weg Vergissmich prüft und wie du eine bestätigte Löschung von einem versandten Antrag unterscheidest.',
    intro: 'Berufliche Verzeichnisse, Adresshändler und Telefonverzeichnisse führen unterschiedliche Daten. Der passende Kontaktweg und die Angaben zur Zuordnung richten sich nach dem jeweiligen Anbieter.',
    art: 'mailbox',
    sections: [
      { heading: 'Berufliche Kontaktdaten', html: `<p>In beruflichen Datenbanken finden sich zum Beispiel Namen, Positionen, Arbeitgeber oder Kontaktangaben. Ob eine bestimmte E-Mail-Adresse in einem Verzeichnis liegt, stellt sich durch die Antwort auf eine geeignete Anfrage heraus. Eine privat genutzte E-Mail-Adresse eignet sich nicht zwangsläufig zur Suche nach einem beruflichen Datensatz.</p><p>Im <a href="/wissen/berufliche-kontaktdaten">Ratgeber für berufliche Kontaktdaten</a> findest du Beispiele zur Zuordnung nach einem Arbeitgeberwechsel.</p>` },
      { heading: 'Adresshändler und Telefonverzeichnisse', html: `<p>Adresshändler und Telefonverzeichnisse können jeweils andere Angaben zur Zuordnung verlangen. Ein öffentlich sichtbarer Telefonbucheintrag kann außerdem vom Anbieter deines Anschlusses an mehrere Verzeichnisse übermittelt worden sein. Deshalb lohnt sich bei einem Treffer ein Blick auf das veröffentlichende Verzeichnis und auf die Eintragsoptionen des Anschlusses.</p><p>Für Auskunfts- und Verzeichnismedien in Deutschland gelten besondere Regeln. ${sources.directories}</p>` },
      { heading: 'Welche Anbieter ein Schutzauftrag umfasst', html: `<p>Vergissmich richtet die Auswahl nach Wohnsitz, dokumentiertem Kontaktweg und der Freigabe zur Vertretung. Der Schwerpunkt liegt auf der EU. Recherchierte Einträge und geprüfte, für Versand freigegebene Verfahren haben unterschiedliche Stände.${production ? '' : ' Du siehst in der <a href="/demo#brokers">Demo der Anbieterübersicht</a>, wie der Dienst die Wege unterscheidet.'}</p><p>Ein Katalogeintrag zeigt, dass ein Verfahren betrachtet wird. Ob der Anbieter Daten zu dir führt und welches Ergebnis er bestätigt, ergibt sich aus dem einzelnen Vorgang.</p>` },
    ],
    related: ['/wissen/datenbroker-loeschen', '/wissen/telefonbuch-eintrag-loeschen', '/so-funktionierts'],
  },
  '/sicherheit': {
    title: 'Wie Vergissmich deine Daten schützt',
    description: 'Wie Vergissmich Angaben beim Versand begrenzt, sensible Inhalte verschlüsselt, den Schutzauftrag abgrenzt und die Familienansicht schützt.',
    intro: 'Für eine Löschanfrage braucht der Dienst genug Angaben zur Zuordnung. Die Daten sollen dabei nur an den vorgesehenen Empfänger und im Umfang deines Auftrags gelangen.',
    art: 'key',
    sections: [
      { heading: 'Geprüfter Empfänger und passende Angaben', html: `<p>Der Dienst prüft den hinterlegten Kontaktweg und die Freigabe erneut, bevor er eine Broker-Nachricht absendet. Eine Anfrage enthält die Angaben, die das konkrete Verfahren zur Zuordnung benötigt. Hast du Angaben vor einem sicher noch nicht begonnenen Versand geändert, kann der Dienst den Entwurf mit den aktuellen Daten neu vorbereiten.</p><p>Die E-Mail-Adresse für deinen Kontozugang und die Adressen, die du zusätzlich zur Löschung hinterlegst, werden getrennt verwaltet. Eine zusätzliche E-Mail wird mit einem Einmalcode bestätigt.</p>` },
      { heading: 'Verschlüsselte Ablage und begrenzte Zugriffe', html: `<p>Vergissmich legt sensible Inhalte wie Profile, Nachrichten und Vollmachten verschlüsselt ab. Passwörter werden als Hash gespeichert. Der ausgelagerte Broker-Worker bekommt nach der zentralen Freigabe den Versandinhalt für den einzelnen Auftrag. Er braucht keinen Zugriff auf die zentrale Datenbank.</p><p>Du kannst den Stand deines eigenen Auftrags im Konto sehen. In der Familiengruppe bleiben Profile, Nachrichten und Vollmachten bei der jeweiligen Person.</p>` },
      { heading: 'Auftrag pausieren oder widerrufen', html: `<p>Im Profil kannst du den Schutzauftrag pausieren oder widerrufen. Neue Übermittlungen werden an den aktuellen Auftrag gebunden. Bereits versandte Nachrichten bleiben Teil des dokumentierten Verlaufs.</p>${production ? '' : '<p>Die Demo verwendet Beispieldaten und ein lokales Testpostfach. Für einen Einblick in den Ablauf brauchst du dort keine persönlichen Daten.</p>'}` },
    ],
    related: ['/so-funktionierts', '/familie', '/wissen/datenschutz-sicherheitscheck'],
  },
  '/familie': {
    title: 'Datenschutz für deine Familie',
    description: 'Eine gemeinsame Übersicht für Erwachsene mit eigenen Konten, eigener Vollmacht und freiwillig geteiltem Schutzstatus.',
    intro: 'Richte eine Familiengruppe ein und lade andere Erwachsene ein. Jede Person behält ihr eigenes Konto und erteilt ihren Schutzauftrag selbst.',
    art: 'ranke',
    sections: [
      { heading: 'Mitglieder gezielt einladen', html: `<p>Der Familienmanager legt die Gruppe an und erstellt eine Einladung für die E-Mail-Adresse der Person. Der Einmallink ist sieben Tage gültig und an das verifizierte Zielkonto gebunden. Die eingeladene Person tritt mit ihrem eigenen Konto bei.</p><p>Der persönliche Schutzauftrag bleibt bei der jeweiligen Person. Sie trägt ihre Angaben ein und unterschreibt die Vollmacht für ihre eigenen Anfragen.</p>` },
      { heading: 'Selbst entscheiden, was sichtbar ist', html: `<p>Ein Mitglied kann seinen zusammengefassten Schutzstatus freigeben. Geteilt werden dann der aktive Schutz und die Anzahlen offener und abgeschlossener Fälle. Profile, Falltexte und Vollmachten bleiben privat. Die Freigabe lässt sich später ändern.</p><p>Die Familienansicht hilft dabei, gemeinsam den Überblick zu behalten. Für eine Frage zu einem konkreten Anbieter öffnet die betroffene Person ihre eigene Fallakte.</p>` },
      { heading: 'Die eigene Entscheidung bleibt bestehen', html: `<p>Wer die Gruppe verlässt, behält den persönlichen Schutzauftrag. Auch wenn die Gruppe aufgelöst wird, läuft der Schutz beauftragter Mitglieder im jeweiligen Konto weiter.</p><p>${production ? '' : 'In der lokalen Produktvorschau kannst du den Schutzablauf mit Beispielen ansehen. '}Die Familienfunktionen gehören zum Bereich für verifizierte Konten.</p>` },
    ],
    related: ['/sicherheit', '/wissen/familie-datenschutz', '/so-funktionierts'],
  },
  '/wissen': {
    title: 'Wissen über Datenbroker und Löschanfragen',
    description: 'Verständliche Ratgeber zum Verkauf persönlicher Daten, zu Löschanfragen, Sperren, Telefonbucheinträgen und zur Sicherheit deiner Konten.',
    intro: 'Erfahre, wie Datenbroker mit deinen Angaben arbeiten, was eine Löschbestätigung aussagt und wie du den Datenschutz für deine eigenen Konten überprüfst.',
    art: 'ranke',
  },
  '/wissen/datenbroker-loeschen': {
    title: 'Eine Löschanfrage an Datenbroker stellen',
    description: 'So findest du den zuständigen Datenbroker, stellst einen nachvollziehbaren Löschantrag und prüfst, was in seiner Antwort tatsächlich bestätigt wurde.',
    intro: 'Eine wirksame Anfrage geht an die Stelle, die den Datensatz führt. Entscheidend ist am Ende ihre Rückmeldung zum konkreten Datensatz.',
    art: 'swallow',
    sections: [
      { heading: 'Den Datensatz und seinen Betreiber zuordnen', html: `<p>Beginne bei der Seite, auf der deine Angaben sichtbar sind, oder bei dem Unternehmen, das sie laut Datenschutzhinweisen verarbeitet. Notiere den Namen des Verzeichnisses und den genauen Eintrag. Ein Eintrag bei einem Datenbroker, ein Ergebnis in einem Telefonverzeichnis und ein Suchtreffer können auf drei verschiedene Stellen verweisen.</p><p>Wenn die Verarbeitung für dich unklar ist, kannst du nach Art. 15 DSGVO Auskunft darüber verlangen, ob und welche personenbezogenen Daten die Stelle verarbeitet. ${sources.gdpr}</p>` },
      { heading: 'Anfrage auf den richtigen Bestand beziehen', html: `<p>Verwende den in den Datenschutzhinweisen genannten Kontakt. Gib die Angaben an, die der Empfänger zur sicheren Zuordnung braucht, etwa die betroffene E-Mail-Adresse oder die URL des Eintrags. Wenn die Voraussetzungen erfüllt sind, kannst du dich auf Art. 17 DSGVO berufen. Gegen die Verarbeitung für Direktwerbung ist ein gesonderter Widerspruch nach Art. 21 Abs. 2 DSGVO möglich. ${sources.gdpr}</p>` },
      { heading: 'Antwort als Beleg lesen', html: `<p>Eine Eingangsbestätigung zeigt, dass der Anbieter deine Anfrage erhalten hat. Achte danach darauf, ob der Anbieter eine Löschung, eine bestimmte Sperre oder einen fehlenden Treffer bestätigt. Bewahre die Antwort und den Bezug zum angefragten Datensatz auf.</p><p>Vergissmich hält solche Ergebnisse in der Fallakte fest. Wenn die Zuordnung zu einzelnen Angaben belegt ist, kannst du dort etwa eine frühere Löschung und eine offene Anfrage für eine andere Adresse auseinanderhalten.</p>` },
    ],
    related: ['/wissen/loeschrecht-dsgvo', '/wissen/dauerhafte-sperre', '/datenbroker'],
  },
  '/wissen/loeschrecht-dsgvo': {
    title: 'Löschrecht nach der DSGVO',
    description: 'Wann Artikel 17 DSGVO ein Recht auf Löschung vorsieht, welche Frist gilt und wie du mit einem begründeten Aufbewahrungshinweis umgehst.',
    intro: 'Artikel 17 DSGVO regelt, wann du vom Verantwortlichen verlangen kannst, personenbezogene Daten zu löschen. Die Voraussetzungen und Ausnahmen hängen vom Verarbeitungszweck ab.',
    art: 'key',
    sections: [
      { heading: 'Wann Art. 17 DSGVO greift', html: `<p>Eine Löschung kommt unter anderem in Betracht, wenn der ursprüngliche Verarbeitungszweck entfällt oder Daten unrechtmäßig verarbeitet wurden. Auch der Widerruf einer Einwilligung kann zur Löschung führen, wenn keine andere Rechtsgrundlage für die Verarbeitung besteht.</p><p>Die DSGVO nennt Ausnahmen, beispielsweise wenn eine gesetzliche Pflicht zur Aufbewahrung besteht oder Daten zur Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen gebraucht werden. ${sources.gdpr}</p>` },
      { heading: 'Was für Antwortfrist und Identifikation gilt', html: `<p>Nach Art. 12 DSGVO muss der Verantwortliche unverzüglich und spätestens einen Monat nach Eingang der Anfrage mitteilen, was er unternimmt. Bei komplexen oder zahlreichen Anträgen kann sich die Frist um bis zu zwei Monate verlängern. Gründe und Verlängerung sind innerhalb des ersten Monats mitzuteilen.</p><p>Bei begründeten Zweifeln an der Identität kann der Verantwortliche zusätzliche Angaben zur Bestätigung verlangen. Eine Anfrage sollte den betroffenen Eintrag oder die betreffende Adresse eindeutig bezeichnen. ${sources.gdpr}</p>` },
      { heading: 'Wenn Daten weitergegeben wurden oder die Antwort ausbleibt', html: `<p>Art. 19 DSGVO regelt, wann der Verantwortliche Empfänger über eine Löschung, Berichtigung oder Einschränkung informieren muss. Du kannst Auskunft über diese Empfänger verlangen. Der Artikel sieht Ausnahmen vor, wenn die Mitteilung unmöglich oder unverhältnismäßig aufwendig ist.</p><p>Wird die Stelle auf deinen Antrag nicht tätig, muss sie dich unverzüglich und spätestens nach einem Monat über die Gründe informieren. Dazu gehört der Hinweis, dass du bei einer Aufsichtsbehörde Beschwerde einlegen und einen gerichtlichen Rechtsbehelf nutzen kannst. ${sources.gdpr}</p>` },
    ],
    related: ['/wissen/datenbroker-loeschen', '/wissen/werbesperre-datenbroker', '/wissen/dauerhafte-sperre'],
  },
  '/wissen/dauerhafte-sperre': {
    title: 'Was eine dauerhafte Sperre bedeutet',
    description: 'Löschung, Werbesperre und dauerhafter Ausschluss aus einem Broker-Verzeichnis verständlich erklärt, mit Blick auf den Geltungsbereich der Bestätigung.',
    intro: 'Manche Anbieter bestätigen neben einer Löschung einen dauerhaften Ausschluss aus einem bestimmten Verzeichnis. Entscheidend ist, welche Angaben und welchen Datenbestand die Bestätigung umfasst.',
    art: 'key',
    sections: [
      { heading: 'Welche Aussage in der Bestätigung steckt', html: `<p>Eine Löschbestätigung bezieht sich auf die Entfernung der bezeichneten Daten. Eine Sperrbestätigung beschreibt, wo oder für welchen Zweck eine Angabe in Zukunft ausgeschlossen wird. In der Antwort können eine Löschung und eine Sperre zusammen bestätigt werden.</p><p>Bei einem Widerspruch gegen Direktwerbung gilt Art. 21 Abs. 2 und 3 DSGVO. Eine darauf bezogene Werbesperre gilt für diesen Verarbeitungszweck. ${sources.gdpr}</p>` },
      { heading: 'Geltungsbereich und Kennungen prüfen', html: `<p>Schau auf die Bezeichnung des Verzeichnisses und die Angabe, mit der der Anbieter deinen Datensatz zuordnet. Eine bestätigte Sperre für deine frühere Arbeitsadresse sagt für sich genommen noch nichts über eine inzwischen verwendete Adresse aus.</p><p>Ein Anbieter kann einen begrenzten Abgleichwert behalten, um einen Ausschluss umzusetzen. Welche Daten er dafür verarbeitet und wie weit der Ausschluss reicht, ergibt sich aus seiner Bestätigung und den Datenschutzhinweisen.</p>` },
      { heading: 'Wie der Status im Schutzauftrag weiterwirkt', html: `<p>Vergissmich dokumentiert den genannten Geltungsbereich und eine zusätzlich bestätigte Löschung separat. Wenn ein Beleg bestimmten Angaben zugeordnet werden kann, bleiben die dauerhaft gesperrten Angaben bei späteren turnusmäßigen Anfragen als Ziele ausgenommen.</p><p>Für neue bestätigte Angaben kann eine eigene Anfrage laufen. In der Fallakte bleibt die frühere Sperre neben dem neuen Vorgang erkennbar.</p>` },
    ],
    related: ['/wissen/werbesperre-datenbroker', '/wissen/loeschbestaetigung-pruefen', '/so-funktionierts'],
  },
  '/wissen/telefonbuch-eintrag-loeschen': {
    title: 'Einen Telefonbucheintrag löschen lassen',
    description: 'So ordnest du einen öffentlichen Telefonbucheintrag zu und lässt Rufnummer, Name oder Anschrift aus deutschen Endnutzerverzeichnissen entfernen.',
    intro: 'Bei einem deutschen Telefonbucheintrag kann sowohl das sichtbare Verzeichnis als auch der Anbieter deines Anschlusses eine Rolle spielen.',
    art: 'mailbox',
    sections: [
      { heading: 'Die sichtbare Fundstelle dokumentieren', html: `<p>Notiere den Namen des Verzeichnisses und die genaue Webseite oder Ausgabe. Prüfe, welche Rufnummer und Anschrift gezeigt werden. Einige Portale führen ihre Einträge selbst, andere erhalten Einträge über einen Anschlussanbieter.</p><p>Wenn derselbe Eintrag an mehreren Stellen erscheint, hilft die getrennte Liste der Fundstellen, um die spätere Entfernung je Verzeichnis nachzuvollziehen.</p>` },
      { heading: 'Beim Anschlussanbieter nach dem Eintrag fragen', html: `<p>In Deutschland können Anschlussinhaber nach § 17 Abs. 3 TDDDG jederzeit vom Anbieter ihres nummerngebundenen Telekommunikationsdienstes verlangen, dass die betreffenden Daten in Auskunfts- und Verzeichnismedien unentgeltlich gelöscht oder berichtigt werden. § 17 Abs. 4 regelt die Pflichten der Verzeichnisanbieter für die ihnen übermittelten Daten. ${sources.directories}</p><p>Für die Zuordnung ist hilfreich, welche Nummer betroffen ist und welche veröffentlichten Angaben entfernt werden sollen. Frage gegebenenfalls, an welche Verzeichnisse der Eintrag übermittelt wurde.</p>` },
      { heading: 'Verzeichnis und Suchtreffer getrennt prüfen', html: `<p>Wenn ein Eintrag beim Verzeichnis entfernt wurde, kann ein Suchtreffer noch eine ältere Vorschau zeigen. Prüfe zuerst die Quellseite. Ist der Eintrag dort verschwunden, kannst du bei Google eine Aktualisierung des veralteten Treffers beantragen. ${sources.outdated}</p><p>Für personenbezogene Inhalte, die noch auf der Quellseite stehen, beschreibt Google gesonderte Entfernungswege. Vergissmich berücksichtigt geprüfte Verzeichniswege im Schutzauftrag. Ein Antrag für einen konkreten Suchtreffer kann zusätzlich dessen genaue URL erfordern. ${sources.search}</p>` },
    ],
    related: ['/datenbroker', '/wissen/datenbroker-loeschen', '/wissen/loeschrecht-dsgvo'],
  },
  '/wissen/berufliche-kontaktdaten': {
    title: 'Berufliche Kontaktdaten löschen lassen',
    description: 'Was bei früheren und aktuellen Arbeitsadressen, Firmeneinträgen und beruflichen Kontaktdatenbanken für eine eindeutige Löschanfrage wichtig ist.',
    intro: 'Ein beruflicher Eintrag kann auch nach einem Arbeitgeberwechsel noch die frühere Position oder Arbeitsadresse zeigen. Für die Zuordnung zählt, welche Angabe im konkreten Datensatz verwendet wird.',
    art: 'swallow',
    sections: [
      { heading: 'Berufliche Verzeichnisse von Unternehmensseiten unterscheiden', html: `<p>Ein Kontakt in einer Vertriebsdatenbank, ein Teamprofil beim Arbeitgeber und ein öffentliches Berufsprofil können unabhängig voneinander geführt werden. Notiere die URL oder das Verzeichnis und den Namen, unter dem der Eintrag erscheint.</p><p>Wenn du wissen möchtest, welche Daten eine Stelle führt und woher sie stammen, kann eine Auskunft nach Art. 15 DSGVO helfen. ${sources.gdpr}</p>` },
      { heading: 'Alte und neue Angaben auseinanderhalten', html: `<p>Die frühere Arbeitsadresse kann genau die Angabe sein, über die der Betreiber seinen Datensatz findet. Die neue Adresse ist dafür nur hilfreich, wenn sie zu demselben Anliegen gehört. Bei Vergissmich kannst du erreichbare zusätzliche E-Mail-Adressen mit einem Einmalcode bestätigen und sie als beruflich kennzeichnen.</p><p>Wird nur ein Treffer für die frühere Angabe bestätigt, bleibt das Ergebnis auf diese Angabe bezogen. Eine neue bestätigte Adresse kann einen eigenen Vorgang auslösen.</p>` },
      { heading: 'Löschung und Direktwerbung ansprechen', html: `<p>Eine Löschung setzt die Voraussetzungen nach Art. 17 DSGVO voraus. Wenn es um die Verarbeitung für Direktwerbung geht, kannst du zusätzlich nach Art. 21 Abs. 2 DSGVO widersprechen. Eine Antwort mit einer Werbesperre beschreibt eine Maßnahme für den angegebenen Zweck. ${sources.gdpr}</p><p>Im Schutzauftrag entscheidet der geprüfte Anbieterweg, welche deiner beruflichen Angaben zur Zuordnung in der Anfrage verwendet werden.</p>` },
    ],
    related: ['/wissen/mehrere-email-adressen', '/wissen/werbesperre-datenbroker', '/datenbroker'],
  },
  ...extraPages,
  ...legalPages,
};

const menu = [
  ['/so-funktionierts', 'Ablauf'],
  ['/datenbroker', 'Anbieter'],
  ['/sicherheit', 'Sicherheit'],
  ['/familie', 'Familie'],
  ['/wissen', 'Ratgeber'],
];

const escape = (text) => String(text).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function sprite(name, className = '') {
  if (name === 'distribution' || name === 'receipt' || name === 'scan') {
    return `<span class="guide-pixel guide-pixel-${name}" aria-hidden="true"><span></span></span>`;
  }
  const [file, width, height] = art[name];
  return `<img class="sprite ${className}" src="/assets/${file}" width="${width}" height="${height}" alt="">`;
}

function logo() {
  return '<a class="brand-home" href="/" aria-label="Vergissmich · Startseite"><img src="/assets/mark.svg" width="38" height="38" alt=""><span>Vergissmich</span></a>';
}

function menuLinks(path) {
  return menu.map(([url, label]) => {
    const active = path === url || (url === '/wissen' && path.startsWith('/wissen/'));
    return `<a href="${url}"${active ? ' aria-current="' + (path === url ? 'page' : 'location') + '"' : ''}>${label}</a>`;
  }).join('');
}

function buttons() {
  const demo = production ? '' : '<a class="action primary" href="/demo">Demo ansehen</a>';
  const account = `<a class="action ${production ? 'primary' : 'secondary'}" href="/registrieren">Konto erstellen</a>`;
  return `<div class="actions">${demo}${account}</div>`;
}

function featureLink(path, label) {
  return `<a class="text-link" href="${path}">${label}</a>`;
}

function stepArt(glyph, accent) {
  return `<div class="step-art" aria-hidden="true"><span class="step-symbol">${icon(glyph, 44)}<span>${icon(accent, 17)}</span></span></div>`;
}

function protectionPreview() {
  return `<div class="case-preview">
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
  return `<div class="case-preview">
    <div class="case-preview-head"><h3>In deiner Fallakte</h3>${icon('file', 27)}</div>
    ${signals.map(([glyph, title, copy]) =>
      `<div class="case-preview-row"><div><strong>${title}</strong><span>${copy}</span></div>${icon(glyph, 16)}</div>`,
    ).join('')}
    <span class="preview-pixels" aria-hidden="true"></span>
  </div>`;
}

function closing() {
  const title = production ? 'Starte mit deinem Schutzprofil.' : 'Sieh dir einen Schutzlauf an.';
  const description = production
    ? 'Lege dein Konto an und sieh, welche freigegebenen Anfragen für dich möglich sind.'
    : 'Die Demo zeigt den Ablauf mit Beispieldaten.';
  return `<section class="next-step" aria-labelledby="next-step-title">
    <div class="width next-step-inner"><div><h2 id="next-step-title">${title}</h2><p>${description}</p>${buttons()}</div>
    ${sprite('key', 'next-key')}</div>
  </section>`;
}

function articles(paths, headingTag = 'h3') {
  return `<div class="article-grid">${paths.map((path) => {
    const page = pages[path];
    return `<a class="article-link" href="${path}">${sprite(page.art)}
      <div><${headingTag}>${escape(page.title)}</${headingTag}><p>${escape(page.description)}</p></div></a>`;
  }).join('')}</div>`;
}

const guidePaths = () => Object.keys(pages).filter((path) => path.startsWith('/wissen/'));

function home() {
  return `<section class="home-hero">
    <div class="width hero-grid">
      <div class="hero-copy">
        ${production ? '' : `<p class="preview-label">${icon('flask', 16)} Produktvorschau</p>`}
        <h1>Daten bei Brokern <em>löschen lassen.</em></h1>
        <p>Du hinterlegst deine Angaben und unterschreibst einmal. Vergissmich übernimmt freigegebene Löschanfragen und zeigt dir, was Anbieter bestätigen.</p>
        ${buttons()}
      </div>
      <div class="hero-scene" data-pixel-scene aria-hidden="true">
        <img class="postlight" src="/assets/pixel-postlicht.svg" width="640" height="560" alt="" fetchpriority="high">
        ${sprite('swallow', 'hero-swallow')}${sprite('mailbox', 'hero-mailbox')}
        ${sprite('ranke', 'hero-stem')}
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
      ${production ? '' : '<details><summary>Übermittelt die Demo persönliche Daten an Anbieter?</summary><p>Die Demo arbeitet mit Beispieldaten und einem lokalen Testpostfach. Für den Probelauf brauchst du keine persönlichen Angaben.</p></details>'}
    </div>
  </section>
  ${closing()}`;
}

function documentPage(path, page) {
  const guide = path.startsWith('/wissen/');
  const legal = Object.hasOwn(legalPages, path);
  const related = (page.related ?? []).filter((url) => pages[url]);
  return `<div class="article-hero">
    <div class="width article-hero-inner">
      <div>${guide ? '<nav class="crumbs" aria-label="Seitenpfad"><a href="/wissen">Ratgeber</a></nav>' : ''}
        <h1>${escape(page.title)}</h1><p>${escape(page.intro)}</p></div>
      <div class="article-art" aria-hidden="true">${sprite(page.art)}${sprite('ranke', 'article-stem')}</div>
    </div>
  </div>
  ${path === '/wissen'
    ? `<section class="width section article-directory" aria-label="Ratgeber">${articles(guidePaths(), 'h2')}</section>`
    : `<div class="width article-layout">
        <nav class="article-index" aria-label="Auf dieser Seite"><p>Auf dieser Seite</p>
          ${page.sections.map(({ heading }, index) => `<a href="#teil-${index + 1}">${escape(heading)}</a>`).join('')}
        </nav>
        <article class="article-body">
          ${page.sections.map(({ heading, html }, index) => `<section aria-labelledby="teil-${index + 1}"><h2 id="teil-${index + 1}">${escape(heading)}</h2>${html}</section>`).join('')}
        </article>
      </div>`}
  ${related.length ? `<section class="width related" aria-labelledby="related-title"><h2 id="related-title">Weiterlesen</h2>${articles(related)}</section>` : ''}
  ${legal ? '' : closing()}`;
}

function renderPage(path, origin) {
  const page = pages[path];
  const title = page.title + ' · Vergissmich';
  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#111f34">
  <title>${escape(title)}</title>
  <meta name="description" content="${escape(page.description)}">
  <meta property="og:title" content="${escape(title)}">
  <meta property="og:description" content="${escape(page.description)}">
  <meta property="og:type" content="${path.startsWith('/wissen/') ? 'article' : 'website'}">
  ${origin ? `<link rel="canonical" href="${escape(origin + path)}"><meta property="og:url" content="${escape(origin + path)}">` : '<meta name="robots" content="noindex,nofollow">'}
  <link rel="icon" type="image/svg+xml" href="/assets/mark.svg">
  <link rel="stylesheet" href="/landing.css">
  <link rel="stylesheet" href="/flower-pointer.css">
  <script type="module" src="/landing-motion.js"></script>
</head>
<body>
  <a class="skip" href="#inhalt">Zum Inhalt</a>
  <header class="masthead">
    <div class="width masthead-inner">
      ${logo()}
      <nav class="primary-nav" aria-label="Hauptnavigation">${menuLinks(path)}</nav>
      <a class="login-link" href="/anmelden">Anmelden</a>
    </div>
  </header>
  <main id="inhalt" tabindex="-1">${path === '/' ? home() : documentPage(path, page)}</main>
  <footer class="footer"><div class="width footer-inner">
    <div>${logo()}${production ? '' : '<p>Produktvorschau</p>'}
      <nav class="footer-legal" aria-label="Rechtliche Hinweise">
        <a href="/impressum"${path === '/impressum' ? ' aria-current="page"' : ''}>Impressum</a>
        <a href="/datenschutz"${path === '/datenschutz' ? ' aria-current="page"' : ''}>Datenschutz</a>
      </nav>
    </div>
    <nav aria-label="Informationen">${menuLinks(path)}</nav>
    <nav aria-label="Arbeitsbereich">${production ? '' : '<a href="/demo">Demo</a>'}<a href="/registrieren">Konto erstellen</a><a href="/anmelden">Anmelden</a></nav>
  </div></footer>
</body>
</html>`;
}

export function marketingResponse(path, verifiedOrigin) {
  const parsed = typeof verifiedOrigin === 'string' ? URL.parse(verifiedOrigin) : null;
  const origin = parsed?.protocol === 'https:' && parsed.origin === verifiedOrigin ? verifiedOrigin : null;
  if (path === '/robots.txt') return {
    type: 'text/plain; charset=utf-8',
    body: origin
      ? `User-agent: *\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
      : 'User-agent: *\nDisallow: /\n',
  };
  if (path === '/sitemap.xml') return origin ? {
    type: 'application/xml; charset=utf-8',
    body: '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      Object.keys(pages).filter((url) => !Object.hasOwn(legalPages, url))
        .map((url) => `  <url><loc>${escape(origin + url)}</loc></url>`).join('\n') +
      '\n</urlset>\n',
  } : null;
  if (!Object.hasOwn(pages, path)) return null;
  const canonicalOrigin = Object.hasOwn(legalPages, path) ? null : origin;
  return { type: 'text/html; charset=utf-8', body: renderPage(path, canonicalOrigin), indexable: !!canonicalOrigin };
}
