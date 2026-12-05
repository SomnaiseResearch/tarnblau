const gdpr = 'https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu';
const advertisingGuidance = 'https://www.datenschutzkonferenz-online.de/media/oh/OH-Werbung_Februar%202022_final.pdf#page=17';

export const extraPages = {
  '/wissen/datenbroker-datenverkauf': {
    title: 'Was passiert, wenn Datenbroker deine Daten verkaufen?',
    description: 'Erfahre, woher verkaufte Kontaktdaten kommen, warum sie bei mehreren Firmen auftauchen und wie du Quelle und Empfänger erfragst.',
    intro: 'Eine Firma schreibt dir an eine alte Adresse. Woher kennt sie diese? Eine Auskunftsanfrage kann dir zeigen, ob die Angabe von einem Datenbroker kommt und wer sie noch bekommen hat.',
    art: 'distribution',
    sections: [
      {
        heading: 'Woher ein Eintrag kommen kann',
        html: `<p>Eine berufliche Telefonnummer kann zum Beispiel auf einer Teamseite stehen. Ein Datenbroker kann sie zusammen mit deinem Namen und deiner Position in einer Liste für Vertrieb oder Personalvermittlung führen.</p>
<p>Die französische Datenschutzbehörde stellte 2024 fest, dass Kaspr auch Kontaktdaten von LinkedIn-Mitgliedern erfasste, die deren Sichtbarkeit auf bestimmte Kontakte begrenzt hatten. Die Behörde beanstandete unter anderem diese Erhebung. <a href="https://www.cnil.fr/en/data-scraping-kaspr-fined-eu240000">Fallbericht der französischen Datenschutzbehörde CNIL</a></p>`,
      },
      {
        heading: 'Warum dieselbe Angabe an mehreren Stellen auftaucht',
        html: `<p>Ein Unternehmen kann eine Liste kaufen und die Angaben in seine eigene Kontaktverwaltung übernehmen. Andere Kunden können dieselben Daten erhalten. Wechselst du den Arbeitgeber, kann dein früherer Eintrag in einer solchen Kopie erhalten bleiben. Das kann erklären, warum du noch Anfragen zu deiner alten Tätigkeit bekommst.</p>
<p>Auch eine öffentlich auffindbare Telefonnummer kann personenbezogen sein. Je nach Zweck und Herkunft kommen unterschiedliche Regeln für die weitere Nutzung infrage. <a href="https://www.cnil.fr/fr/reutilisation-de-vos-donnees-publiees-sur-internet-des-fins-commerciales-quels-sont-vos-droits">CNIL zur kommerziellen Nutzung öffentlich zugänglicher Daten</a></p>`,
      },
      {
        heading: 'Wie du nach Quelle und Empfängern fragst',
        html: `<p>Frag die Firma, die dich kontaktiert hat, woher sie die Angabe kennt. Nach Artikel 15 DSGVO kannst du verfügbare Informationen zur Herkunft verlangen, wenn die Firma die Daten bei einer anderen Stelle erhoben hat. Der Anspruch umfasst grundsätzlich die konkreten Empfänger, wenn Daten weitergegeben wurden oder noch weitergegeben werden. Eine Ausnahme gilt etwa, wenn die Empfänger noch nicht feststehen. <a href="${gdpr}">Art. 15 DSGVO</a> · <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A62021CJ0154">Urteil des Europäischen Gerichtshofs C‑154/21</a></p>
<blockquote><p>Bitte teilen Sie mir mit, woher Sie die in Ihrer Nachricht verwendete berufliche E-Mail-Adresse haben, wofür Sie sie verwenden und an welche Empfänger Sie sie weitergegeben haben.</p></blockquote>
<p>Mit der Antwort kannst du die richtige Stelle für eine <a href="/wissen/datenbroker-loeschen">Löschanfrage</a> oder einen <a href="/wissen/werbesperre-datenbroker">Widerspruch gegen Direktwerbung</a> finden.</p>`,
      },
    ],
    related: ['/wissen/loeschrecht-dsgvo', '/wissen/berufliche-kontaktdaten', '/wissen/datenschutz-sicherheitscheck'],
  },
  '/wissen/loeschbestaetigung-pruefen': {
    title: 'Gelöscht, gesperrt oder ausgeblendet?',
    description: 'Lies die Antwort auf deinen Löschantrag richtig. Prüfe, welche Daten entfernt wurden, wo eine Sperre gilt und warum ein Suchtreffer noch auftaucht.',
    intro: 'Eine Antwort kann mehrere Ergebnisse enthalten. Deine Daten können aus einer Liste gelöscht und zugleich für künftige Werbeaussendungen gesperrt sein. Prüfe, welche Angaben und welchen Zweck die Antwort nennt.',
    art: 'receipt',
    sections: [
      {
        heading: 'Welche Wörter in der Antwort zählen',
        html: `<p>Schau zuerst auf die konkrete Adresse, Telefonnummer oder E-Mail, die der Anbieter nennt. Lies dann nach, was er damit gemacht hat.</p>
<dl class="guide-statuses">
  <div><dt>Gelöscht</dt><dd>Der Anbieter gibt an, die bezeichneten Daten aus dem genannten Verzeichnis entfernt zu haben.</dd></div>
  <div><dt>Für Werbung gesperrt</dt><dd>Der Anbieter hat die weitere Nutzung für den genannten Werbezweck unterbunden. Er kann für den Abgleich einen begrenzten Eintrag führen.</dd></div>
  <div><dt>Öffentlich ausgeblendet</dt><dd>Der Eintrag ist öffentlich nicht mehr sichtbar. Frag bei Bedarf nach, ob die Stelle die Angaben intern weiter verwendet.</dd></div>
</dl>
<p>Bei einer vorläufigen Einschränkung kann die weitere Verwendung zum Beispiel ruhen, bis die Stelle einen streitigen Eintrag geprüft hat. Frag dann nach dem Ergebnis der Prüfung. <a href="${gdpr}">Art. 17, 18 und 21 DSGVO</a> · <a href="${advertisingGuidance}">Datenschutzkonferenz zur Werbesperre</a></p>`,
      },
      {
        heading: 'Wenn ein Suchtreffer noch auftaucht',
        html: `<p>Ein Verzeichnis hat deine Telefonnummer entfernt. Sie steht weiterhin in der Vorschau eines Suchergebnisses. Öffne zuerst die Quellseite. Wenn die Nummer dort fehlt, kann die Suchvorschau veraltet sein. Dann kannst du bei Google eine Aktualisierung beantragen.</p>
<p>Steht die Angabe weiter auf der verlinkten Seite, kläre die Veröffentlichung mit deren Betreiber. Für bestimmte persönliche Angaben kannst du zusätzlich eine Entfernung aus der Google-Suche beantragen. <a href="https://support.google.com/websearch/answer/6349986?hl=de">Google-Hilfe zu veralteten Inhalten</a> · <a href="https://support.google.com/websearch/answer/9673730?hl=de">Google-Hilfe zum Entfernen privater Informationen</a></p>`,
      },
      {
        heading: 'Was du bei einem neuen Eintrag prüfen kannst',
        html: `<p>Vergleiche die Angabe im neuen Eintrag mit der alten Bestätigung. War nur eine frühere E-Mail-Adresse gesperrt, braucht die aktuelle Adresse eine eigene Prüfung. Wenn die gesperrte Angabe wieder erscheint, kannst du den Anbieter mit dem Datum der Bestätigung und dem Link zum neuen Eintrag darauf hinweisen.</p>
<p>Frage, ob der Ausschluss auch für Daten aus künftigen Aktualisierungen gilt. Bewahre die Antwort zusammen mit der Angabe und dem Namen des Verzeichnisses auf. Mehr zum Umfang einer solchen Rückmeldung findest du im <a href="/wissen/dauerhafte-sperre">Ratgeber zur dauerhaften Sperre</a>.</p>
<p>Angenommen, ein Telefonverzeichnis bestätigt im Januar die Entfernung deiner alten Rufnummer. Im März meldet es bei der erneuten Prüfung „Kein Treffer“. Beide Antworten passen zusammen. Wenn für deine zweite Nummer eine dauerhafte Sperre bestätigt wurde, gilt diese für die zweite Nummer und den genannten Datenbestand.</p>
<p>Öffne in der Fallakte den Verlauf der jeweiligen Rufnummer. Bei neu erfassten Bestätigungen führt „Im Fallverlauf anzeigen“ direkt zur zugehörigen Rückmeldung.</p>`,
      },
    ],
    related: ['/wissen/dauerhafte-sperre', '/wissen/werbesperre-datenbroker', '/wissen/datenbroker-datenverkauf'],
  },
  '/wissen/datenschutz-sicherheitscheck': {
    title: 'Datenschutz-Check für deine eigenen Daten',
    description: 'Mit drei konkreten Schritten prüfst du dein E-Mail-Konto, öffentlich sichtbare Angaben und verdächtige Nachrichten.',
    intro: 'Starte bei dem E-Mail-Konto, über das du andere Konten wiederherstellst. Danach kannst du prüfen, welche Angaben öffentlich sichtbar sind und wie du mit unerwarteten Nachrichten umgehst.',
    art: 'scan',
    sections: [
      {
        heading: 'Dein wichtigstes Postfach absichern',
        html: `<ol>
  <li>Verwende ein Passwort, das du für kein anderes Konto nutzt. Ein Passwortmanager kann dir beim Erstellen und Speichern helfen.</li>
  <li>Aktiviere die Anmeldung mit einem zweiten Faktor, falls dein Anbieter sie anbietet. Je nach Dienst bestätigst du dabei eine Anmeldung zum Beispiel zusätzlich in einer App.</li>
  <li>Prüfe, ob deine Angaben zur Wiederherstellung aktuell sind. Bewahre Wiederherstellungscodes an einem geschützten Ort auf, auf den du auch ohne Zugriff aufs Postfach zugreifen kannst.</li>
</ol>
<p><a href="https://www.bsi.bund.de/SharedDocs/Downloads/DE/BSI/digitaler_Verbraucherschutz/Beirat_DVS/Handlungsempfehlung_Sicherheit_Passwoerter.pdf?__blob=publicationFile&amp;v=4#page=6">Empfehlungen des BSI-Beirats zu Passwörtern und zusätzlicher Anmeldung</a></p>`,
      },
      {
        heading: 'Schauen, was andere von dir sehen',
        html: `<p>Öffne dein berufliches Profil, während du abgemeldet bist, oder nutze ein privates Browserfenster. Vergleiche die sichtbaren Angaben mit deinen Privatsphäre-Einstellungen. Prüfe zum Beispiel, ob eine alte Telefonnummer noch im Profiltext steht.</p>
<p>Bei einem unerwünschten Treffer notierst du am besten die Seite und die betroffene Angabe. Wenn du die Angabe selbst veröffentlicht hast, kannst du sie an der Quelle ändern. Für Einträge in fremden Verzeichnissen hilft dir die Anleitung zur <a href="/wissen/datenbroker-loeschen">gezielten Löschanfrage</a>. <a href="https://support.google.com/accounts/answer/1228138?hl=de">Google-Hilfe zum Auffinden und Zuordnen eigener Suchtreffer</a></p>`,
      },
      {
        heading: 'Unerwartete Nachrichten unabhängig prüfen',
        html: `<p>Eine Nachricht kann deinen Namen oder Arbeitgeber enthalten und trotzdem gefälscht sein. Öffne die App oder die dir bekannte Webseite des Anbieters direkt und schau nach, ob dort dieselbe Aufforderung steht. Gib Passwörter oder Einmalcodes nur bei einer Anmeldung ein, die du selbst begonnen hast.</p>
<p>Hast du ein Passwort auf einer verdächtigen Seite eingegeben, ändere es über die offizielle Webseite. Wenn du das Passwort für weitere Konten verwendet hast, ersetze es auch dort durch jeweils eigene Passwörter. <a href="https://www.lka.polizei-nds.de/download/74462">Phishing-Checkliste des BSI beim Landeskriminalamt Niedersachsen</a></p>`,
      },
    ],
    related: ['/wissen/datenbroker-datenverkauf', '/wissen/familie-datenschutz', '/wissen/loeschbestaetigung-pruefen'],
  },
  '/wissen/werbesperre-datenbroker': {
    title: 'Werbesperre beim Datenbroker beantragen',
    description: 'So widersprichst du der Nutzung deiner Daten für Direktwerbung, prüfst die Reichweite einer Werbesperre und gehst mit weiterer Werbung um.',
    intro: 'Wenn ein Adresshändler deine Daten für Werbung nutzt, kannst du dieser Nutzung widersprechen. Lass dir bestätigen, für welche Anschriften, E-Mail-Adressen oder Rufnummern der Anbieter die Werbesperre eingerichtet hat.',
    art: 'mailbox',
    sections: [
      {
        heading: 'Wie formuliere ich den Widerspruch gegen Direktwerbung?',
        html: `<p>Schreibe an den Datenschutzkontakt des Anbieters. Dieses Beispiel kannst du für deine Angaben anpassen.</p>
<blockquote><p>Ich widerspreche der Verarbeitung meiner personenbezogenen Daten für Direktwerbung nach Artikel 21 Absatz 2 DSGVO. Bitte bestätigen Sie, für welche Angaben und Werbezwecke Sie den Widerspruch umgesetzt haben.</p></blockquote>
<p>Der Widerspruch gilt auch, wenn der Anbieter aus deinen Daten ein Profil für Direktwerbung erstellt. Eine persönliche Begründung ist dafür entbehrlich. <a href="${gdpr}">Artikel 21 Absätze 2 und 3 DSGVO</a></p>`,
      },
      {
        heading: 'Welche Angaben helfen dem Adresshändler bei der Suche?',
        html: `<p>Richte dich nach dem Werbekanal und den Anforderungen des Anbieters. Bei einem Katalog per Post kann die Anschrift auf dem Umschlag zur Zuordnung helfen. Bei Werbe-E-Mails ist die tatsächlich angeschriebene Adresse der bessere Anhaltspunkt. Falls du einen Beleg einreichst, decke Bestellnummern oder Angaben zu anderen Personen ab, soweit sie für den Vorgang entbehrlich sind.</p>`,
      },
      {
        heading: 'Was bedeutet eine bestätigte Werbesperre?',
        html: `<p>In der Bestätigung sollte stehen, welche Nutzung der Anbieter beendet hat. „Keine Postwerbung an diese Anschrift“ beschreibt einen anderen Umfang als „diese E-Mail-Adresse bleibt dauerhaft von unserem Kontaktverzeichnis ausgeschlossen“. Prüfe, ob die Antwort außerdem eine Löschung oder den Ausschluss bei künftigen Datenimporten zusagt.</p>
<p>Wenn ein Anbieter eine <a href="/wissen/dauerhafte-sperre">dauerhafte Sperre für einen Datenbestand</a> anbietet, kann er für diesen Zweck einen begrenzten Eintrag behalten. Eine Löschbestätigung bezieht sich auf die Daten und den Bestand, die der Anbieter in seiner Antwort bezeichnet. <a href="${advertisingGuidance}">Datenschutzkonferenz zu Werbesperren</a></p>`,
      },
      {
        heading: 'Was mache ich, wenn weiter Werbung ankommt?',
        html: `<p>Vergleiche bei der nächsten Sendung Absender, Datum und Empfängerangabe mit der Bestätigung. Erhältst du zum Beispiel wieder Werbepost an dieselbe gesperrte Anschrift, kannst du dem Anbieter den früheren Beleg und das Datum der neuen Sendung nennen. Kommt die Werbung von einem anderen Unternehmen, prüfe in dessen Datenschutzhinweisen, woher es deine Daten bezieht.</p>`,
      },
    ],
    related: ['/wissen/dauerhafte-sperre', '/wissen/loeschrecht-dsgvo', '/wissen/datenbroker-loeschen'],
  },
  '/wissen/familie-datenschutz': {
    title: 'Löschanfragen bei Datenbrokern im Familienhaushalt',
    description: 'So ordnet ihr Datenbroker-Einträge bei gemeinsamer Anschrift oder gemeinsamem E-Mail-Postfach zu und helft Angehörigen bei einer eigenen Löschanfrage.',
    intro: 'An derselben Anschrift können mehrere Personen bei einem Datenbroker geführt werden. Schaut vor einer Löschanfrage gemeinsam, wer im konkreten Eintrag steht und welche Angaben der Anbieter für die Zuordnung braucht.',
    art: 'ranke',
    sections: [
      {
        heading: 'Wessen Eintrag gehört zur gemeinsamen Anschrift?',
        html: `<p>Prüft den Namen, die Anschrift und bei öffentlichen Einträgen die genaue Fundstelle. Stehen zwei Erwachsene einzeln im selben Verzeichnis, bezeichnet jede Person ihren eigenen Eintrag. Geht es um einen gemeinsamen Eintrag, beschreibt genau, welche Angaben zu welcher Person gehören und welche gelöscht werden sollen.</p>
<p>Bewahrt die Bestätigung beim jeweiligen Vorgang auf. Wenn sie nur einen Namen oder eine Fundstelle nennt, lässt sich daraus nur dieses Ergebnis ablesen.</p>`,
      },
      {
        heading: 'Wie nutzt ihr ein gemeinsames E-Mail-Postfach?',
        html: `<p>Wenn ein Eintrag eine gemeinsam genutzte Adresse nennt, beschreibt daneben den Namen oder die Fundstelle, die zu dir gehört. Einen Bestätigungscode kann jede Person mit Zugriff auf das Postfach empfangen. Für persönliche Antworten oder Zugangsdaten eignet sich ein eigenes Postfach.</p>
<p>Wenn ein Anbieter begründete Zweifel hat, ob du die betroffene Person bist, kann er dazu notwendige Angaben erfragen. Prüfe, welche Information bei der Zuordnung hilft. <a href="${gdpr}">Artikel 12 Absatz 6 DSGVO</a></p>`,
      },
      {
        heading: 'Wie könnt ihr einer erwachsenen Person helfen?',
        html: `<p>Frag die Person zuerst, wobei sie Hilfe möchte. Ihr könnt zum Beispiel gemeinsam den Eintrag finden und die Anfrage vorbereiten. Die Person prüft die Angaben und entscheidet, welche ihrer Daten sie übermitteln und löschen lassen möchte.</p>
<p>Wenn du in ihrem Namen anfragen sollst, klärt gemeinsam, für welchen Anbieter und welchen Zweck die Vollmacht gilt. In der <a href="/familie">Vergissmich-Familiengruppe</a> unterschreibt jede Person ihren eigenen Auftrag. <a href="https://www.gesetze-im-internet.de/bgb/__167.html">§ 167 BGB zur Erteilung einer Vollmacht</a></p>`,
      },
      {
        heading: 'Welche Anschrift ist nach einem Umzug relevant?',
        html: `<p>Nach einem Auszug kannst du die frühere Anschrift für die Suche nach deinem Eintrag angeben. Andere Bewohner entscheiden über ihre eigenen Einträge. Prüfe, ob der Anbieter für deine Anfrage auch die aktuelle Anschrift braucht oder per E-Mail antworten kann. <a href="/wissen/mehrere-anschriften">Mehr zu Löschanfragen nach einem Umzug</a>.</p>`,
      },
    ],
    related: ['/familie', '/sicherheit', '/wissen/mehrere-email-adressen'],
  },
  '/wissen/mehrere-email-adressen': {
    title: 'Löschanfragen mit mehreren E-Mail-Adressen',
    description: 'Welche private, alte oder berufliche E-Mail-Adresse bei einer Löschanfrage hilft und wie du weitere Adressen für passende Anbieter bestätigst.',
    intro: 'Ein Datenbroker kann dich unter einer früheren Arbeitsadresse führen, obwohl du heute eine andere E-Mail nutzt. Verknüpfe die Adressen, unter denen Anbieter dich finden könnten und deren Postfach du bestätigen kannst.',
    art: 'key',
    sections: [
      {
        heading: 'Welche E-Mail-Adressen sollte ich für die Suche angeben?',
        html: `<p>Beginne mit Adressen, die du tatsächlich für berufliche Profile, öffentliche Verzeichnisse oder Anmeldungen verwendet hast. Wenn ein Broker dein berufliches Profil unter <em>name@firma.example</em> führt, hilft genau diese Adresse bei der Suche. Eine private Anmeldeadresse kann einen anderen Eintrag betreffen.</p>
<p>Für eine weitere Adresse in Vergissmich brauchst du Zugang zum Postfach, um den Code zu bestätigen. Bei einem öffentlichen Eintrag kann der genaue Link helfen, wenn der Anbieter eine Anfrage damit bearbeiten kann.</p>`,
      },
      {
        heading: 'Wie bestätige ich eine weitere E-Mail-Adresse?',
        html: `<p>Öffne im Profil „Daten zur Löschung“ und füge die Adresse hinzu. Der Dienst schickt einen achtstelligen Einmalcode an das neue Postfach. Gib ihn im selben Browser ein. Der Code ist 15 Minuten gültig. Markiere eine Adresse als beruflich, wenn du sie entsprechend nutzt.</p>
<p>Deine ursprüngliche Konto-E-Mail bleibt die Adresse für die Anmeldung. Die Bestätigung einer weiteren Adresse verknüpft sie mit deinem Schutzprofil. So kann der Dienst sie bei passenden, von dir ausgewählten Anbietern verwenden.</p>`,
      },
      {
        heading: 'Welche Adresse bekommt ein später aufgenommener Anbieter?',
        html: `<p>Wenn du neue freigegebene Anbieter automatisch aufnehmen lässt, darf Vergissmich für diese Anbieter deine bestätigte Konto-E-Mail verwenden. Braucht ein neuer Anbieter eine Arbeitsadresse, muss deine Konto-E-Mail als beruflich markiert sein. Bei Anbietern, die du selbst ausgewählt hast, kann Vergissmich zusätzlich bestätigte Adressen verwenden, wenn diese für die Anfrage gebraucht werden.</p>`,
      },
      {
        heading: 'Was passiert, wenn ich nach einer Löschung eine Adresse ergänze?',
        html: `<p>Eine frühere Bestätigung kann sich auf eine einzelne Adresse beziehen. Bei E-Mail-Fällen, für die diese Zuordnung dokumentiert ist, kann eine weitere bestätigte Adresse eine eigene Anfragerunde auslösen. Im Verlauf bleibt der frühere Beleg erhalten. So kannst du nachvollziehen, welche Adresse der Anbieter bereits bearbeitet hat.</p>`,
      },
    ],
    related: ['/wissen/berufliche-kontaktdaten', '/wissen/datenbroker-loeschen', '/sicherheit'],
  },
  '/wissen/mehrere-anschriften': {
    title: 'Löschanfragen nach einem Umzug',
    description: 'Erfahre, welche frühere Anschrift bei einer Löschanfrage hilft, wann mehrere Anfragen sinnvoll sind und wie du die Ergebnisse auseinanderhältst.',
    intro: 'Wenn ein Adresshändler deine frühere Adresse gespeichert hat, kann genau diese Anschrift helfen, den Eintrag zu finden. Weitere Anschriften können zu eigenen Einträgen gehören.',
    art: 'mailbox',
    sections: [
      {
        heading: 'Welche Anschrift gehört zum Eintrag?',
        html: `<p>Wenn du Werbepost noch über einen Nachsendeauftrag erhältst, schau auf den ursprünglichen Empfängeraufdruck. Stehen dort dein Name und die frühere Anschrift, kann der Anbieter anhand dieser Angaben nach dem Eintrag suchen. Bei einem öffentlichen Verzeichnis hilft auch der Link zur Seite.</p>
<p>Prüfe, welche Angaben der Anbieter für die Suche benötigt. So kannst du zum Beispiel eine frühere Anschrift nennen und eine Antwort über einen geeigneten Kontaktweg erhalten. Bei begründeten Zweifeln kann der Anbieter notwendige zusätzliche Angaben zur Prüfung deiner Identität erfragen. <a href="${gdpr}">Artikel 12 Absatz 6 DSGVO</a></p>`,
      },
      {
        heading: 'Wie behandelt Vergissmich mehrere Anschriften?',
        html: `<p>Unter „Daten zur Löschung“ kannst du Anschriften hinzufügen, unter denen Anbieter dich führen könnten. Wenn für einen von dir ausgewählten Adresshändler ein geprüfter E-Mail-Weg mit Vollmacht freigegeben ist, kann Vergissmich die Anschriften einzeln bearbeiten. Der Anbieter erhält pro solcher Anfrage den Namen und die Anschrift, um die es geht.</p>
<p>Beim gewählten Schutzrhythmus berücksichtigen wir bereits bearbeitete Anfragen und vorhandene Sperrbestätigungen. Geänderte oder entfernte Angaben werden bei neuen Anfragen berücksichtigt. Bereits zugestellte Nachrichten liegen beim Empfänger.</p>`,
      },
      {
        heading: 'Woran erkennst du, welche Anschrift bearbeitet wurde?',
        html: `<p>Schau in der Rückmeldung nach, auf welchen Eintrag sie sich bezieht. Bei einem Umzug können unterschiedliche Ergebnisse nebeneinanderstehen.</p>
<dl class="guide-statuses">
  <div><dt>Frühere Anschrift gesperrt</dt><dd>Der Anbieter hat sie im genannten Werbeverzeichnis dauerhaft ausgeschlossen.</dd></div>
  <div><dt>Weitere Anschrift in Bearbeitung</dt><dd>Für diese Anschrift steht ein eigenes Ergebnis noch aus.</dd></div>
</dl>
<p>Eine Rückmeldung erscheint bei der betreffenden Anschrift, wenn sie sich eindeutig zuordnen lässt. <a href="/wissen/loeschbestaetigung-pruefen">So liest du eine Lösch- oder Sperrbestätigung.</a></p>`,
      },
    ],
    related: ['/wissen/familie-datenschutz', '/wissen/dauerhafte-sperre', '/wissen/telefonbuch-eintrag-loeschen'],
  },
};
