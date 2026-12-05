import { demoAvailable } from '../demo-config.ts';
import { legalPages } from '../marketing-legal.ts';
import { extraPages } from './guides.ts';

export interface MarketingPage {
  title: string;
  description: string;
  intro?: string;
  art?: string;
  sections?: { heading: string; html: string }[];
  related?: string[];
}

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

// Section bodies are editorial HTML written in source files, including the imported articles and notices.
export const pages: Readonly<Record<string, MarketingPage>> = {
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
      { heading: 'Was bedeutet „Eintrag entfernt“?', html: `<p>Für private Einträge in Das Telefonbuch und Das Örtliche gibt es einen gemeinsamen Eintragsservice. Wenn du zwei Rufnummern hast und eine davon aus dem Verzeichnis entfernt wurde, sagt diese Bestätigung nur etwas über den genannten Eintrag aus. Dein Vertrag beim Telefonanbieter läuft weiter.</p><p>In Vergissmich findest du die Rückmeldung bei der jeweiligen Rufnummer. „Dauerhafte Sperre“ erscheint erst, wenn der Anbieter zusätzlich bestätigt, dass er eine erneute Aufnahme für den angegebenen Bereich verhindert.</p><p><a href="https://www.telefonbuch.de/Datenschutz">Datenschutzhinweise von Das Telefonbuch</a> · <a href="https://www.dtme.de/ihr-eintrag/privat-eintrag-loeschen/">Eintragsservice für Privatpersonen</a></p>` },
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

export function isLegalPage(path: string) {
  return Object.hasOwn(legalPages, path);
}

export const guidePaths = () => Object.keys(pages).filter((path) => path.startsWith('/wissen/'));
