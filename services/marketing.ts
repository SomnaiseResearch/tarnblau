import { icon } from '../src/shared/icons.ts';
import { extraPages } from './marketing-extra.ts';
import { legalPages } from './marketing-legal.ts';
import { demoAvailable } from './demo-config.ts';

const production = process.env.PRIVACY_DEPLOYMENT === 'production';
const gdpr = 'https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu';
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

type ArtName = keyof typeof art | 'distribution' | 'receipt' | 'scan';
type Page = {
  title: string;
  description: string;
  intro?: string;
  art?: string;
  sections?: { heading: string; html: string }[];
  related?: string[];
};
type NavigationLink = [url: string, label: string];

const pages: Record<string, Page> = {
  '/': {
    title: 'Daten bei Brokern löschen lassen',
    description: (production ? '' : 'Produktvorschau von Vergissmich. ') +
      'Vergissmich übernimmt Löschanfragen an geprüfte Datenbroker. Sieh, wer geantwortet hat und welche Daten gelöscht oder gesperrt wurden.',
  },
  '/so-funktionierts': {
    title: 'So funktioniert dein Schutzauftrag',
    description: 'Du gibst deine Daten an und unterschreibst eine Vollmacht. Vergissmich übernimmt geprüfte Löschanfragen und zeigt dir die Antworten.',
    intro: 'Sag uns, welche Daten wir für dich prüfen sollen. Mit deiner Vollmacht können wir Anfragen für dich verschicken und Antworten entgegennehmen.',
    art: 'swallow',
    sections: [
      { heading: 'Was du am Anfang eingibst', html: `<ol class="guide-flow" role="list">
  <li><span class="guide-step guide-step-profile" aria-hidden="true"></span><strong>Adresse bestätigen</strong><span>Du legst dein Konto an und bestätigst deine E-Mail.</span></li>
  <li><span class="guide-step guide-step-letter" aria-hidden="true"></span><strong>Daten angeben</strong><span>Du ergänzt bei Bedarf Anschriften, Telefonnummern oder weitere E-Mail-Adressen.</span></li>
  <li><span class="guide-step guide-step-check" aria-hidden="true"></span><strong>Vollmacht unterschreiben</strong><span>Du siehst die verfügbaren Anbieter und erlaubst uns, für dich anzufragen.</span></li>
</ol>${demoAvailable ? '<p>In der <a href="/demo">Demo</a> kannst du dir fertige Fälle mit Beispieldaten ansehen.</p>' : ''}` },
      { heading: 'Was Vergissmich danach übernimmt', html: `<p>Wir prüfen, wie ein Anbieter Anfragen annimmt und welche Angaben er zum Finden deines Eintrags braucht. Ein Adresshändler kann dafür deinen Namen und die betroffene Anschrift benötigen. Bei einer beruflichen Datenbank kann die frühere Arbeits-E-Mail genügen. Wenn der Weg für deinen Auftrag freigegeben ist, übernimmt Vergissmich den Versand und legt deine Vollmacht bei, wenn der Anbieter sie dafür braucht.</p><p>Bei besonderen Formularen oder Rückfragen prüft der Dienst den Kontaktweg weiter. In der Übersicht siehst du, ob eine Anfrage noch vorbereitet wird, bereits abgeschickt wurde oder eine Antwort vorliegt.</p>` },
      { heading: 'Warum wir regelmäßig erneut prüfen', html: `<p>Du wählst zwei oder drei Monate als Abstand für die nächste Prüfung. Vergissmich berücksichtigt laufende Anfragen und vorhandene Antworten, bevor es erneut Kontakt aufnimmt. Eine bestätigte dauerhafte Sperre wird für die betroffene Angabe berücksichtigt.</p><p>Wenn du später eine weitere <a href="/wissen/mehrere-email-adressen">E-Mail-Adresse</a> oder <a href="/wissen/mehrere-anschriften">Anschrift</a> ergänzt, kann ein passender Anbieter dafür eine eigene Anfrage erhalten. Falls du künftig freigegebene Anbieter automatisch aufnehmen lässt, gilt dafür der Umfang deiner unterschriebenen Vollmacht.</p>` },
    ],
    related: ['/datenbroker', '/wissen/dauerhafte-sperre', '/sicherheit'],
  },
  '/datenbroker': {
    title: 'Datenbroker und andere Verzeichnisse',
    description: 'Lerne die Unterschiede zwischen Datenbrokern, Adresshändlern und Telefonverzeichnissen kennen und sieh, welche Anbieter für deinen Auftrag infrage kommen.',
    intro: 'Datenbroker sammeln und vermitteln Informationen über Menschen. Manche führen Arbeits-E-Mails, andere Anschriften oder Telefonnummern. Ob ein Anbieter Angaben über dich hat, klärt sich im jeweiligen Vorgang.',
    art: 'mailbox',
    sections: [
      { heading: 'Datenbanken für berufliche Kontakte', html: `<p>Ein solches Verzeichnis kann deinen Namen, Arbeitgeber, deine Position oder eine berufliche E-Mail-Adresse führen. Du kannst zum Beispiel noch unter der Adresse deines früheren Arbeitgebers auffindbar sein. Für die Suche ist die Adresse hilfreich, die mit dem Eintrag verknüpft ist.</p><p>Der <a href="/wissen/berufliche-kontaktdaten">Ratgeber für berufliche Kontaktdaten</a> zeigt, wie du nach einem Jobwechsel vorgehst.</p>` },
      { heading: 'Adresshändler und Telefonverzeichnisse', html: `<p>Ein Adresshändler kann Anschriften für Werbung vermitteln. Wenn Werbung nach einem Umzug an die alte Adresse geht, hilft diese Anschrift bei der Suche nach dem Eintrag. Ein Telefonbuch kann seine Angaben vom Anbieter deines Telefonanschlusses bekommen. Bei einem öffentlichen Treffer kannst du deshalb beim Verzeichnis und beim Anschlussanbieter nachsehen.</p><p>Für deutsche Telefonbucheinträge gelten besondere Regeln. ${sources.directories}</p><p>Weiterlesen über <a href="/wissen/mehrere-anschriften">mehrere Anschriften</a> oder <a href="/wissen/telefonbuch-eintrag-loeschen">Telefonbucheinträge</a>.</p>` },
      { heading: 'Welche Anbieter für dich infrage kommen', html: `<p>Der Schwerpunkt von Vergissmich liegt auf der EU. Die Auswahl für deinen Auftrag hängt von deinem Wohnsitz und davon ab, ob wir deine Anfrage über einen geprüften Weg einreichen können.${demoAvailable ? ' In der <a href="/demo#brokers">Demo der Anbieterübersicht</a> siehst du die unterschiedlichen Wege.' : ''}</p><p>Ein Eintrag in der Anbieterübersicht beschreibt das Verfahren. Ob der Anbieter Daten über dich führt und was er damit gemacht hat, ergibt sich aus seiner Antwort. <a href="/wissen/loeschbestaetigung-pruefen">So liest du eine Löschbestätigung.</a></p>` },
    ],
    related: ['/wissen/datenbroker-loeschen', '/wissen/telefonbuch-eintrag-loeschen', '/so-funktionierts'],
  },
  '/sicherheit': {
    title: 'Wie Vergissmich deine Daten schützt',
    description: 'Sieh, welche Angaben Vergissmich für Anfragen verwendet, wie sie gespeichert werden und wie du deinen Auftrag pausierst oder widerrufst.',
    intro: 'Deine Angaben helfen dem Anbieter, deinen Eintrag zu finden. Vergissmich prüft vor dem Versand, welche Daten der Empfänger dafür braucht und was deine Vollmacht erlaubt.',
    art: 'key',
    sections: [
      { heading: 'Welche Angaben ein Anbieter bekommt', html: `<p>Vor dem Versand prüfen wir den Empfänger und deinen Auftrag erneut. Wenn ein Anbieter nur deine berufliche E-Mail braucht, bleibt deine Anschrift in deinem Profil. Eine weitere E-Mail-Adresse bestätigst du mit einem Einmalcode. Die Adresse für deine Anmeldung verwaltest du getrennt von deinen zusätzlich hinterlegten E-Mail-Adressen.</p>` },
      { heading: 'Wie Vergissmich deine Angaben speichert', html: `<p>Profile, Nachrichten und Vollmachten werden verschlüsselt gespeichert. Für dein Passwort speichern wir einen Prüfwert für die Anmeldung. Der Dienst, der eine freigegebene Broker-Anfrage verschickt, erhält den Inhalt dieser einzelnen Anfrage. Die Profildaten bleiben in der zentralen Ablage.</p><p>In einer <a href="/familie">Familiengruppe</a> kannst du freiwillig eine Übersicht deines Schutzstands teilen. Anschriften, Antworten und Vollmachten bleiben im jeweiligen Konto.</p>` },
      { heading: 'Wie du den Versand anhältst', html: `<p>Du kannst den Schutzauftrag im Profil pausieren oder widerrufen. Eine Nachricht, die schon für den Versand freigegeben wurde, kann noch ankommen. Früher zugestellte Anfragen bleiben beim jeweiligen Empfänger, der die Bearbeitung seiner Kopie verantwortet.</p><p>Die <a href="/datenschutz">Datenschutzhinweise</a> erklären, welche Daten du in Vergissmich einsehen und entfernen kannst.</p>` },
    ],
    related: ['/so-funktionierts', '/familie', '/wissen/datenschutz-sicherheitscheck'],
  },
  '/familie': {
    title: 'Datenschutz für deine Familie',
    description: 'Lade Erwachsene ein und behaltet gemeinsam den Überblick. Jedes Mitglied hat sein eigenes Konto und entscheidet, ob es seinen Schutzstatus teilt.',
    intro: 'In einer Familiengruppe könnt ihr sehen, wer seinen Schutz eingerichtet hat. Jede erwachsene Person entscheidet selbst über ihre Daten und ihre Löschanfragen.',
    art: 'ranke',
    sections: [
      { heading: 'Wie du jemanden einlädst', html: `<p>Lege eine Gruppe an und teile den Einmallink privat. Die eingeladene Person meldet sich mit einem verifizierten Konto an und stellt über den Link eine Beitrittsanfrage. Du erhältst die Anfrage im Dashboard und entscheidest anhand der bestätigten E-Mail-Adresse, ob du sie annimmst. Link und Anfrage gelten bis zu sieben Tage.</p><p>Jede Person gibt ihre Angaben im eigenen Konto ein und unterschreibt die eigene Vollmacht.</p>` },
      { heading: 'Was die Gruppe sehen kann', html: `<p>Die Person, die die Gruppe verwaltet, sieht die Konto-E-Mail-Adressen der Mitglieder. Die Mitglieder sehen die Konto-E-Mail-Adresse der Gruppenverwaltung. Jedes eingeladene Mitglied kann freiwillig zeigen, ob sein Schutz aktiv ist und wie viele Fälle offen oder abgeschlossen sind.</p><p>Anschriften, einzelne Anbieter, Nachrichten und Vollmachten bleiben im persönlichen Konto. Die Freigabe der Übersicht lässt sich jederzeit ändern. Weitere Informationen findest du in den <a href="/datenschutz">Datenschutzhinweisen</a>.</p>` },
      { heading: 'Was beim Verlassen der Gruppe passiert', html: `<p>Wer die Gruppe verlässt, behält den eigenen Schutzauftrag. Das gilt auch, wenn die Gruppe aufgelöst wird. Bereits eingerichtete Anfragen bleiben im jeweiligen Konto sichtbar.</p><p>Für einen gemeinsamen Haushalt zeigt der <a href="/wissen/familie-datenschutz">Familienratgeber</a> Beispiele zu gemeinsamer Anschrift und geteiltem Postfach.</p>` },
    ],
    related: ['/sicherheit', '/wissen/familie-datenschutz', '/so-funktionierts'],
  },
  '/wissen': {
    title: 'Wissen über Datenbroker und Löschanfragen',
    description: 'Finde die passende Anleitung für einen Datenbroker-Eintrag, unerwünschte Werbung, eine frühere Anschrift oder eine Antwort auf deine Löschanfrage.',
    intro: 'Deine alte Anschrift taucht noch auf oder du möchtest eine Löschbestätigung verstehen? Hier findest du Anleitungen für diese und andere Datenschutzfragen.',
    art: 'ranke',
  },
  '/wissen/datenbroker-loeschen': {
    title: 'Eine Löschanfrage an Datenbroker stellen',
    description: 'So findest du den zuständigen Datenbroker, stellst einen nachvollziehbaren Löschantrag und prüfst, was in seiner Antwort tatsächlich bestätigt wurde.',
    intro: 'Du hast einen Eintrag gefunden oder möchtest wissen, ob ein Unternehmen deine Daten führt? So findest du die richtige Stelle und formulierst eine Anfrage.',
    art: 'swallow',
    sections: [
      { heading: 'Wer ist für den Eintrag zuständig?', html: `<p>Öffne die Seite, auf der deine Daten stehen. Notiere den Namen des Verzeichnisses, den Link zum Eintrag und die betroffene Angabe. In den Datenschutzhinweisen steht üblicherweise, wer für die Daten zuständig ist und wie du die Stelle erreichst.</p><p>Hast du nur einen Google-Treffer, prüfe zuerst die verlinkte Seite. Sobald du den Betreiber kennst, kannst du bei unklarer Lage nach Art. 15 DSGVO fragen, ob und welche Daten er über dich verarbeitet. ${sources.gdpr}</p>` },
      { heading: 'Was gehört in die Anfrage?', html: `<p>Nenne den Eintrag möglichst genau. Bei einer Personensuche kann dazu ein Link genügen, bei einer Kontaktdatenbank hilft oft die E-Mail-Adresse, die dort geführt wird. Gib den gewünschten Zweck an. Löschung richtet sich nach Art. 17 DSGVO. Für Direktwerbung gibt es zusätzlich das Widerspruchsrecht nach Art. 21 Abs. 2 DSGVO. ${sources.gdpr}</p><p>Wenn du selbst schreiben möchtest, kannst du dieses Beispiel anpassen.</p><blockquote><p>Bitte prüfen Sie, ob Sie meine frühere berufliche E-Mail-Adresse in Ihrem Kontaktverzeichnis führen. Ich bitte um Löschung der zugehörigen Daten, soweit Artikel 17 DSGVO greift. Bitte nennen Sie in Ihrer Antwort den betroffenen Datenbestand und die ergriffenen Maßnahmen.</p></blockquote>` },
      { heading: 'Wie erkennst du, was passiert ist?', html: `<p>Eine Eingangsbestätigung zeigt, dass deine Anfrage angekommen ist. In der späteren Antwort steht, ob der Anbieter einen Eintrag gefunden, bestimmte Daten gelöscht oder eine Sperre eingerichtet hat. Achte auf den Namen des Verzeichnisses und darauf, welche Angabe die Antwort nennt.</p><p>Vergissmich hält die Ergebnisse für beauftragte Anfragen in der Fallakte fest. Wenn der Beleg eindeutig ist, siehst du dort zum Beispiel eine gesperrte frühere Anschrift neben einer offenen Anfrage für eine andere Anschrift. <a href="/wissen/loeschbestaetigung-pruefen">Mehr zur Prüfung der Antwort</a>.</p>` },
    ],
    related: ['/wissen/loeschrecht-dsgvo', '/wissen/dauerhafte-sperre', '/datenbroker'],
  },
  '/wissen/loeschrecht-dsgvo': {
    title: 'Löschrecht nach der DSGVO',
    description: 'Wann Artikel 17 DSGVO ein Recht auf Löschung vorsieht, welche Frist gilt und wie du mit einem begründeten Aufbewahrungshinweis umgehst.',
    intro: 'Wenn ein Unternehmen deine Daten speichert, kannst du unter bestimmten Voraussetzungen ihre Löschung verlangen. Hier erfährst du, wann das möglich ist und wie lange die Antwort dauern darf.',
    art: 'key',
    sections: [
      { heading: 'Wann kannst du Daten löschen lassen?', html: `<p>Artikel 17 DSGVO nennt mehrere Gründe für eine Löschung. Ein Unternehmen braucht die Daten vielleicht für den ursprünglichen Zweck nicht mehr oder hat sie unrechtmäßig verarbeitet. Auch wenn du eine Einwilligung widerrufst, kann das ein Löschgrund sein, sofern das Unternehmen die Daten ohne diese Einwilligung nicht weiter verarbeiten darf.</p><p>Ausnahmen können etwa für Unterlagen gelten, die gesetzlich aufbewahrt oder für rechtliche Ansprüche benötigt werden. So kann ein Anbieter eine Adresse aus einer Werbeliste entfernen und eine Rechnung mit derselben Adresse weiter aufbewahren. ${sources.gdpr}</p>` },
      { heading: 'Wie lange hat der Anbieter Zeit?', html: `<p>Nach Artikel 12 DSGVO soll die zuständige Stelle dir ohne unnötige Verzögerung antworten, spätestens einen Monat nach Eingang der Anfrage. Bei komplizierten oder zahlreichen Anträgen kann sie bis zu zwei Monate länger brauchen. Innerhalb des ersten Monats muss sie die Verlängerung begründen.</p><p>Bei begründeten Zweifeln, ob du die betroffene Person bist, darf die Stelle Angaben anfordern, die sie zur Prüfung braucht. Die genaue Adresse oder der Link zum Eintrag können die Zuordnung erleichtern. ${sources.gdpr}</p>` },
      { heading: 'Was passiert mit weitergegebenen Daten?', html: `<p>Artikel 19 DSGVO sieht vor, dass der zuständige Anbieter seine Empfänger über eine Löschung, Berichtigung oder Einschränkung informiert. Wenn du danach fragst, kannst du erfahren, wer diese Empfänger waren. Die Mitteilungspflicht hat Ausnahmen, wenn der Anbieter die Empfänger nicht informieren kann oder dies unverhältnismäßig aufwendig wäre. ${sources.gdpr}</p>` },
      { heading: 'Was kannst du bei einer Absage tun?', html: `<p>Prüfe, welche Daten laut Antwort weiter gespeichert werden und welchen Grund der Anbieter nennt. Wenn er auf deinen Antrag hin nichts unternimmt, muss er die Gründe spätestens einen Monat nach Eingang mitteilen und auf die Beschwerde und den gerichtlichen Rechtsbehelf hinweisen. Hebe die Anfrage und die Antwort auf. ${sources.gdpr}</p><p>Eine <a href="/wissen/werbesperre-datenbroker">Werbesperre</a> kann zusätzlich relevant sein, wenn der Anbieter deine Daten für Direktwerbung nutzt.</p>` },
    ],
    related: ['/wissen/datenbroker-loeschen', '/wissen/werbesperre-datenbroker', '/wissen/dauerhafte-sperre'],
  },
  '/wissen/dauerhafte-sperre': {
    title: 'Was eine dauerhafte Sperre bedeutet',
    description: 'Löschung, Werbesperre und dauerhafter Ausschluss aus einem Broker-Verzeichnis verständlich erklärt, mit Blick auf den Geltungsbereich der Bestätigung.',
    intro: 'Manche Anbieter bestätigen neben einer Löschung einen dauerhaften Ausschluss aus einem bestimmten Verzeichnis. Entscheidend ist, welche Angaben und welchen Datenbestand die Bestätigung umfasst.',
    art: 'key',
    sections: [
      { heading: 'Was bestätigt der Anbieter genau?', html: `<p>Eine Löschbestätigung nennt die Daten, die aus einem Bestand entfernt wurden. Eine Sperrbestätigung beschreibt, wo oder für welchen Zweck der Anbieter eine Angabe künftig ausschließt. Beide Aussagen können in derselben Antwort stehen.</p><p>Wenn du Direktwerbung nach Artikel 21 Abs. 2 DSGVO widersprichst, muss der Anbieter die Verarbeitung für diesen Werbezweck beenden. ${sources.gdpr}</p>` },
      { heading: 'Welche Angaben sind von der Sperre erfasst?', html: `<p>Schau nach, welches Verzeichnis und welche Adresse die Antwort nennt. Wenn der Anbieter deine frühere Arbeits-E-Mail für sein Vertriebsverzeichnis sperrt, kannst du deine neue Arbeits-E-Mail gesondert prüfen lassen.</p><p>Damit eine Werbesperre bei späteren Abgleichen greift, kann ein Anbieter dafür einen begrenzten Eintrag führen. In den Datenschutzhinweisen und der Antwort steht, welche Daten er dafür verwendet. <a href="https://www.datenschutzkonferenz-online.de/media/oh/OH-Werbung_Februar%202022_final.pdf#page=17">Datenschutzkonferenz zu Werbesperren</a></p>` },
      { heading: 'Was siehst du bei Vergissmich?', html: `<p>Die Fallakte zeigt, was der Anbieter zur Sperre und gegebenenfalls zusätzlich zur Löschung bestätigt hat. Wenn eine Sperre einer Anschrift oder E-Mail eindeutig zugeordnet ist, berücksichtigt Vergissmich sie bei späteren Anfragen.</p><p>Neue Angaben können eine eigene Anfrage auslösen. In der Fallakte bleibt der frühere Beleg neben dem neuen Vorgang sichtbar.</p>` },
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
      { heading: 'Beim Anschlussanbieter nach dem Eintrag fragen', html: `<p>Wenn der Anschluss auf dich läuft, kannst du in Deutschland vom Telefonanbieter jederzeit verlangen, dass deine Daten in den betreffenden Verzeichnissen oder Auskunftsdiensten kostenlos gelöscht oder korrigiert werden. § 17 TDDDG regelt auch die Pflichten von Verzeichnissen, die diese Daten vom Anbieter erhalten haben. ${sources.directories}</p><p>Nenne die Rufnummer und die Angaben, die entfernt werden sollen. Wenn derselbe Eintrag auf mehreren Seiten steht, kannst du fragen, an welche Verzeichnisse der Anbieter ihn weitergegeben hat.</p>` },
      { heading: 'Was tun, wenn Google den Eintrag noch zeigt?', html: `<p>Öffne das Telefonverzeichnis direkt. Fehlt der Eintrag dort bereits, kann die Vorschau bei Google veraltet sein. Dann kannst du eine Aktualisierung des Treffers beantragen. ${sources.outdated}</p><p>Ist die Angabe im Verzeichnis noch sichtbar, wende dich für die Entfernung an den Betreiber der Seite. Google bietet für bestimmte personenbezogene Angaben eigene Anträge zur Entfernung aus den Suchergebnissen. Dafür brauchst du den genauen Link. ${sources.search}</p>` },
    ],
    related: ['/datenbroker', '/wissen/datenbroker-loeschen', '/wissen/loeschrecht-dsgvo'],
  },
  '/wissen/berufliche-kontaktdaten': {
    title: 'Berufliche Kontaktdaten löschen lassen',
    description: 'Was bei früheren und aktuellen Arbeitsadressen, Firmeneinträgen und beruflichen Kontaktdatenbanken für eine eindeutige Löschanfrage wichtig ist.',
    intro: 'Ein beruflicher Eintrag kann auch nach einem Arbeitgeberwechsel noch die frühere Position oder Arbeitsadresse zeigen. Für die Zuordnung zählt, welche Angabe im konkreten Datensatz verwendet wird.',
    art: 'swallow',
    sections: [
      { heading: 'Wer führt den Eintrag?', html: `<p>Eine Vertriebsdatenbank, die Teamseite beim früheren Arbeitgeber und ein öffentliches Berufsprofil können jeweils einen eigenen Eintrag führen. Notiere die Seite, auf der du den Eintrag gefunden hast, und den dort angezeigten Namen.</p><p>Wenn dir die Datenquelle unklar ist, kannst du die Stelle nach Artikel 15 DSGVO um Auskunft über ihre Angaben und deren Herkunft bitten. ${sources.gdpr}</p>` },
      { heading: 'Welche Adresse ist nach einem Jobwechsel relevant?', html: `<p>Ein Anbieter kann dich noch über deine E-Mail-Adresse vom früheren Arbeitgeber finden. Bei einem öffentlich sichtbaren Profil kann auch der genaue Link helfen.</p><p>In Vergissmich kannst du weitere Arbeitsadressen per Einmalcode bestätigen, solange du auf das Postfach zugreifen kannst. <a href="/wissen/mehrere-email-adressen">So verwaltest du mehrere E-Mail-Adressen</a>.</p>` },
      { heading: 'Was möchtest du erreichen?', html: `<p>Du kannst eine Löschung verlangen, wenn die Voraussetzungen nach Artikel 17 DSGVO erfüllt sind. Für Werbekontakte kannst du zusätzlich der Verarbeitung zur Direktwerbung widersprechen. Eine bestätigte Werbesperre bezieht sich auf die in der Antwort bezeichneten Daten und Werbezwecke. ${sources.gdpr}</p><p>Wenn der Anbieter nur die frühere E-Mail nennt, gilt die Aussage für diese Adresse. Für eine andere Adresse kann eine eigene Anfrage sinnvoll sein.</p>` },
    ],
    related: ['/wissen/mehrere-email-adressen', '/wissen/werbesperre-datenbroker', '/datenbroker'],
  },
  ...extraPages,
  ...legalPages,
};

const menu: NavigationLink[] = [
  ['/so-funktionierts', 'Ablauf'],
  ['/datenbroker', 'Anbieter'],
  ['/sicherheit', 'Sicherheit'],
  ['/familie', 'Familie'],
  ['/wissen', 'Ratgeber'],
];

const escapes: Readonly<Record<string, string>> = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
const escape = (text: unknown) => String(text).replace(/[&<>"']/g, (character) => escapes[character]);

function isArtName(name: string): name is ArtName {
  return Object.hasOwn(art, name) || name === 'distribution' || name === 'receipt' || name === 'scan';
}

function sprite(name: string | undefined, className = '') {
  if (!name || !isArtName(name)) return '';
  if (name === 'distribution' || name === 'receipt' || name === 'scan') {
    return `<span class="guide-pixel guide-pixel-${name}" aria-hidden="true"><span></span></span>`;
  }
  const [file, width, height] = art[name];
  return `<img class="sprite ${className}" src="/assets/${file}" width="${width}" height="${height}" alt="">`;
}

function logo() {
  return '<a class="brand-home" href="/" aria-label="Vergissmich · Startseite"><img src="/assets/mark.svg" width="38" height="38" alt=""><span>Vergissmich</span></a>';
}

function heroUtility() {
  return `<div class="width hero-utility">${logo()}<a class="login-link" href="/anmelden">Anmelden</a></div>`;
}

function buttons() {
  const demo = demoAvailable ? '<a class="action secondary" href="/demo">Demo ansehen</a>' : '';
  return `<div class="actions"><a class="action primary" href="/registrieren">Konto erstellen</a>${demo}</div>`;
}

function featureLink(path: string, label: string) {
  return `<a class="text-link" href="${path}">${label}</a>`;
}

function stepArt(glyph: string, accent: string) {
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
  return `<section class="next-step" aria-labelledby="next-step-title">
    <div class="width next-step-inner"><div><h2 id="next-step-title">Starte mit deinem Schutzprofil.</h2>
    <p>Lege dein Konto an und sieh, welche freigegebenen Anfragen für dich möglich sind.</p>${buttons()}</div>
    ${sprite('key', 'next-key')}</div>
  </section>`;
}

function articles(paths: string[], headingTag: 'h2' | 'h3' = 'h3') {
  return `<div class="article-grid">${paths.map((path) => {
    const page = pages[path];
    return `<a class="article-link" href="${path}">${sprite(page.art)}
      <div><${headingTag}>${escape(page.title)}</${headingTag}><p>${escape(page.description)}</p></div></a>`;
  }).join('')}</div>`;
}

const guidePaths = () => Object.keys(pages).filter((path) => path.startsWith('/wissen/'));

function home() {
  return `<section class="home-hero">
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
      ${demoAvailable ? '<details><summary>Übermittelt die Demo persönliche Daten an Anbieter?</summary><p>Die kostenlose Demo zeigt fiktive Fälle. Du brauchst keine persönlichen Angaben.</p></details>' : ''}
    </div>
  </section>
  ${closing()}`;
}

function documentPage(path: string, page: Page) {
  const guide = path.startsWith('/wissen/');
  const legal = Object.hasOwn(legalPages, path);
  const related = (page.related ?? []).filter((url) => pages[url]);
  return `<div class="article-hero">
    ${heroUtility()}
    <div class="width article-hero-inner">
      <div>${guide ? '<nav class="crumbs" aria-label="Seitenpfad"><a href="/wissen">Ratgeber</a></nav>' : ''}
        <h1>${escape(page.title)}</h1><p>${escape(page.intro ?? '')}</p></div>
      <div class="article-art" aria-hidden="true">${sprite(page.art)}${sprite('ranke', 'article-stem')}</div>
    </div>
  </div>
  ${path === '/wissen'
    ? `<section class="width section article-directory" aria-label="Ratgeber">${articles(guidePaths(), 'h2')}</section>`
    : `<div class="width article-layout">
        <nav class="article-index" aria-label="Auf dieser Seite"><p>Auf dieser Seite</p>
          ${(page.sections ?? []).map(({ heading }, index) => `<a href="#teil-${index + 1}">${escape(heading)}</a>`).join('')}
        </nav>
        <article class="article-body">
          ${(page.sections ?? []).map(({ heading, html }, index) => `<section aria-labelledby="teil-${index + 1}"><h2 id="teil-${index + 1}">${escape(heading)}</h2>${html}</section>`).join('')}
        </article>
      </div>`}
  ${related.length ? `<section class="width related" aria-labelledby="related-title"><h2 id="related-title">Weiterlesen</h2>${articles(related)}</section>` : ''}
  ${legal ? '' : closing()}`;
}

function footerGroup(path: string, kind: string, title: string, links: NavigationLink[]) {
  return `<nav class="footer-group footer-${kind}" aria-labelledby="footer-${kind}">
    <p id="footer-${kind}">${title}</p>
    <ul role="list">${links.map(([url, label]) =>
      `<li><a href="${escape(url)}"${url === path ? ' aria-current="page"' : ''}>${escape(label)}</a></li>`,
    ).join('')}</ul>
  </nav>`;
}

function siteFooter(path: string) {
  const guides = guidePaths().map((url): NavigationLink => [url, pages[url].title]);
  const account: NavigationLink[] = [['/anmelden', 'Anmelden'], ['/registrieren', 'Konto erstellen']];
  if (demoAvailable) account.push(['/demo', 'Demo ansehen']);
  return `<footer class="footer"><div class="width footer-inner">
    <div class="footer-links">
      ${footerGroup(path, 'information', 'Informationen', [['/', 'Startseite'], ...menu])}
      ${footerGroup(path, 'guides', 'Ratgeberartikel', guides)}
      ${footerGroup(path, 'account', 'Konto', account)}
      ${footerGroup(path, 'legal', 'Rechtliches', [['/impressum', 'Impressum'], ['/datenschutz', 'Datenschutz']])}
    </div>
  </div></footer>`;
}

function renderPage(path: string, origin: string | null) {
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
  <link rel="stylesheet" href="/guide-art.css">
  <link rel="stylesheet" href="/flower-pointer.css">
  <script type="module" src="/build/landing-motion.js"></script>
</head>
<body>
  <a class="skip" href="#inhalt">Zum Inhalt</a>
  <main id="inhalt" tabindex="-1">${path === '/' ? home() : documentPage(path, page)}</main>
  ${siteFooter(path)}
</body>
</html>`;
}

export function marketingResponse(path: string, verifiedOrigin: string | null) {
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
