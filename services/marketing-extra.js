export const extraPages = {
  '/wissen/datenbroker-datenverkauf': {
    title: 'Was passiert, wenn Datenbroker deine Daten verkaufen?',
    description: 'Erfahre, woher verkaufte Kontaktdaten kommen, warum sie bei mehreren Firmen auftauchen und wie du Quelle und Empfänger erfragst.',
    intro: 'Datenbroker tragen Angaben aus verschiedenen Quellen zusammen und geben sie an andere Unternehmen weiter. Wenn du wissen willst, wer deine Daten nutzt, hilft dir eine gezielte Auskunftsanfrage.',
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
        html: `<p>Wenn dich eine Firma mit einer unerwarteten Angabe kontaktiert, kannst du sie um Auskunft bitten. Art. 15 DSGVO umfasst verfügbare Informationen zur Herkunft, falls sie die Daten bei einer anderen Stelle erhoben hat. Wenn Daten weitergegeben wurden oder werden, umfasst der Anspruch grundsätzlich die Namen der Empfänger. Der Europäische Gerichtshof nennt Ausnahmen, etwa wenn die Empfänger noch nicht bestimmbar sind. <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679">Art. 15 DSGVO</a> · <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A62021CJ0154">Urteil des Europäischen Gerichtshofs C‑154/21</a></p>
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
        html: `<ul>
  <li><strong>Gelöscht.</strong> Der Anbieter gibt an, die bezeichneten Daten aus dem genannten Bestand entfernt zu haben.</li>
  <li><strong>Für Werbung gesperrt.</strong> Der Anbieter nutzt die bezeichnete Angabe künftig für diesen Werbezweck nicht mehr. Eine Sperrdatei kann die für den Abgleich nötige Kennung enthalten.</li>
  <li><strong>Öffentlich ausgeblendet.</strong> Die öffentliche Anzeige wurde entfernt. Frage nach, ob die Angabe intern oder in anderen Angeboten der Stelle verwendet wird.</li>
</ul>
<p>Bei einer vorläufigen Einschränkung kann die weitere Verwendung zum Beispiel ruhen, bis die Stelle einen streitigen Eintrag geprüft hat. Frag dann nach dem Ergebnis der Prüfung. <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679">Art. 17, 18 und 21 DSGVO</a> · <a href="https://www.bfdi.bund.de/SharedDocs/Downloads/DE/DSK/Orientierungshilfen/DSK_20181107_Orientierungshilfe_Direktwerbung.pdf?__blob=publicationFile&amp;v=5#page=17">Datenschutzkonferenz zur Werbesperrdatei</a></p>`,
      },
      {
        heading: 'Wenn ein Suchtreffer noch auftaucht',
        html: `<p>Ein Verzeichnis hat deine Telefonnummer entfernt. Sie steht weiterhin in der Vorschau eines Suchergebnisses. Öffne zuerst die Quellseite. Wenn die Nummer dort fehlt, kann die Suchvorschau veraltet sein. Dann kannst du bei Google eine Aktualisierung beantragen.</p>
<p>Steht die Angabe weiter auf der Quellseite, kläre die Entfernung mit dem Betreiber. Für bestimmte persönliche Angaben kannst du zusätzlich eine Entfernung aus der Google-Suche beantragen. Die Quellseite ist dann weiterhin direkt erreichbar. <a href="https://support.google.com/websearch/answer/6349986?hl=de">Google-Hilfe zu veralteten Inhalten</a> · <a href="https://support.google.com/websearch/answer/9673730?hl=de">Google-Hilfe zum Entfernen privater Informationen</a></p>`,
      },
      {
        heading: 'Was du bei einem neuen Eintrag prüfen kannst',
        html: `<p>Vergleiche die Angabe im neuen Eintrag mit der alten Bestätigung. War nur eine frühere E-Mail-Adresse gesperrt, braucht die aktuelle Adresse eine eigene Prüfung. Wenn die gesperrte Angabe wieder erscheint, kannst du den Anbieter mit dem Datum der Bestätigung und dem Link zum neuen Eintrag darauf hinweisen.</p>
<p>Frage, ob der Ausschluss auch für Daten aus künftigen Aktualisierungen gilt. Bewahre die Antwort zusammen mit der Angabe und dem Namen des Verzeichnisses auf. Mehr zum Umfang einer solchen Rückmeldung findest du im <a href="/wissen/dauerhafte-sperre">Ratgeber zur dauerhaften Sperre</a>.</p>`,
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
        html: `<p>Öffne dein berufliches Profil im ausgeloggten Zustand oder in einem privaten Browserfenster. Vergleiche die sichtbaren Angaben mit deinen Privatsphäre-Einstellungen. Prüfe zum Beispiel, ob eine alte Telefonnummer noch in einem Profiltext steht, obwohl du die Kontaktanzeige beschränkt hast.</p>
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
        html: `<p>Nutze den Datenschutzkontakt des Anbieters und nenne das gewünschte Ergebnis. Du kannst etwa schreiben „Ich widerspreche der Verarbeitung meiner personenbezogenen Daten für Zwecke der Direktwerbung nach Artikel 21 Absatz 2 DSGVO. Bitte bestätigen Sie, für welche Angaben und Werbezwecke Sie den Widerspruch umgesetzt haben.“</p>
<p>Der Widerspruch erfasst auch Profiling, soweit es mit der Direktwerbung zusammenhängt. Eine persönliche Begründung brauchst du für diesen Widerspruch nicht. <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679">DSGVO, Artikel 21 Absätze 2 und 3</a></p>`,
      },
      {
        heading: 'Welche Angaben helfen dem Adresshändler bei der Suche?',
        html: `<p>Richte dich nach dem Werbekanal und den Anforderungen des Anbieters. Bei einem Katalog per Post kann die Anschrift auf dem Umschlag zur Zuordnung helfen. Bei Werbe-E-Mails ist die tatsächlich angeschriebene Adresse der bessere Anhaltspunkt. Falls du einen Beleg einreichst, decke Bestellnummern oder Angaben zu anderen Personen ab, soweit sie für den Vorgang entbehrlich sind.</p>`,
      },
      {
        heading: 'Was bedeutet eine bestätigte Werbesperre?',
        html: `<p>In der Bestätigung sollte stehen, welche Nutzung der Anbieter beendet hat. „Keine Postwerbung an diese Anschrift“ beschreibt einen anderen Umfang als „diese E-Mail-Adresse bleibt dauerhaft von unserem Kontaktverzeichnis ausgeschlossen“. Prüfe, ob die Antwort außerdem eine Löschung oder den Ausschluss bei künftigen Datenimporten zusagt.</p>
<p>Wenn ein Anbieter eine <a href="/wissen/dauerhafte-sperre">dauerhafte Sperre für einen Datenbestand</a> anbietet, kann er einen begrenzten Abgleichseintrag für genau diesen Zweck behalten. Eine Löschbestätigung bezieht sich auf die Daten und den Bestand, die der Anbieter in seiner Antwort bezeichnet.</p>`,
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
<p>Wenn ein Anbieter begründete Zweifel an deiner Identität hat, kann er die dafür erforderlichen Angaben verlangen. Prüfe, welche Angabe im konkreten Fall zur Identifizierung beiträgt. <a href="https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679">DSGVO, Art. 12 Abs. 6</a></p>`,
      },
      {
        heading: 'Wie könnt ihr einer erwachsenen Person helfen?',
        html: `<p>Frag die Person zuerst, wobei sie Hilfe möchte. Ihr könnt zum Beispiel gemeinsam den Eintrag finden und die Anfrage vorbereiten. Die Person prüft die Angaben und entscheidet, welche ihrer Daten sie übermitteln und löschen lassen möchte.</p>
<p>Wenn du in ihrem Namen handeln sollst, klärt, für welchen Anbieter und welche Aufgabe die Bevollmächtigung gelten soll. Für Deutschland regelt das BGB, wie eine Vollmacht erteilt wird. <a href="https://www.gesetze-im-internet.de/bgb/__164.html">BGB, § 164</a> · <a href="https://www.gesetze-im-internet.de/bgb/__167.html">BGB, § 167</a></p>`,
      },
      {
        heading: 'Welche Anschrift ist nach einem Umzug relevant?',
        html: `<p>Wenn der Datenbroker dich noch unter einer alten Anschrift führt, kann diese bei der Zuordnung helfen. Nenne in deiner Anfrage den früheren Eintrag. Prüfe vorab, ob der Anbieter die neue Anschrift für die Bearbeitung braucht und ob eine Antwort per E-Mail möglich ist. So kann etwa eine Person nach einem Auszug ihren alten Eintrag bearbeiten lassen, während die übrigen Bewohner über ihre eigenen Einträge entscheiden.</p>`,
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
<p>Bei einem alten Postfach ohne Zugriff kann der Dienst eine zusätzliche Adresse erst nach erfolgreicher Bestätigung verwenden. Eine Profil-URL kann für Anbieter hilfreich sein, deren Verfahren diese Angabe vorsieht.</p>`,
      },
      {
        heading: 'Wie bestätige ich eine weitere E-Mail-Adresse?',
        html: `<p>Öffne im Profil „Daten zur Löschung“ und füge die Adresse hinzu. Der Dienst schickt einen achtstelligen Einmalcode an das neue Postfach. Gib ihn im selben Browser ein. Der Code ist 15 Minuten gültig. Markiere eine Adresse als beruflich, wenn du sie entsprechend nutzt.</p>
<p>Deine ursprüngliche Konto-E-Mail bleibt die Adresse für die Anmeldung. Die Bestätigung einer weiteren Adresse verknüpft sie mit deinem Schutzprofil. So kann der Dienst sie bei passenden, von dir ausgewählten Anbietern verwenden.</p>`,
      },
      {
        heading: 'Welche Adresse bekommt ein später aufgenommener Anbieter?',
        html: `<p>Hast du die automatische Aufnahme künftig freigegebener Anbieter gewählt, verwendet der Dienst als E-Mail-Kennung ausschließlich deine bestätigte Konto-E-Mail. Verlangt ein neuer Anbieter eine geschäftliche Adresse, muss diese Konto-E-Mail auch als beruflich gekennzeichnet sein. Bei ausdrücklich ausgewählten Anbietern kann der Dienst weitere bestätigte Adressen nutzen, wenn deren Verfahren sie braucht.</p>`,
      },
      {
        heading: 'Was passiert, wenn ich nach einer Löschung eine Adresse ergänze?',
        html: `<p>Eine frühere Bestätigung kann sich auf eine einzelne Adresse beziehen. Bei E-Mail-Fällen, für die diese Zuordnung dokumentiert ist, kann eine weitere bestätigte Adresse eine eigene Anfragerunde auslösen. Im Verlauf bleibt der frühere Beleg erhalten. So kannst du nachvollziehen, welche Adresse der Anbieter bereits bearbeitet hat.</p>`,
      },
    ],
    related: ['/wissen/berufliche-kontaktdaten', '/wissen/datenbroker-loeschen', '/sicherheit'],
  },
};
