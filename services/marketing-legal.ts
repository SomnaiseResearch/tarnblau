import { demoAvailable } from './demo-config.ts';

// Business contact published by the operator at https://sixsentences.com/imprint.
const nameAndAddress = `<address><strong>Lukas Buck</strong><br>
  Dorfstraße 11<br>72660 Beuren<br>Deutschland</address>`;
const contact = '<a href="mailto:hello@sixsentences.com">hello@sixsentences.com</a>';
const phone = '<a href="tel:+4915141332569">+49 1514 1332569</a>';
const gdpr = 'https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu';
const authority = 'https://www.baden-wuerttemberg.datenschutz.de/beschwerde/';
const production = process.env.PRIVACY_DEPLOYMENT === 'production';

export const legalPages = {
  '/impressum': {
    title: 'Impressum',
    description: production ? 'Anbieter und Kontakt für Vergissmich.' : 'Anbieter und Kontakt für die Website und Produktvorschau von Vergissmich.',
    intro: 'Anbieterkennzeichnung für Vergissmich.',
    art: 'mailbox',
    sections: [
      {
        heading: 'Anbieter nach § 5 DDG',
        html: `${nameAndAddress}<p>E-Mail ${contact}<br>Telefon ${phone}</p>
          <p>Umsatzsteuer-Identifikationsnummer nach § 27a UStG: DE464056098.</p>`,
      },
      {
        heading: 'Verantwortlich für redaktionelle Inhalte',
        html: `<p>Verantwortlich nach § 18 Abs. 2 MStV</p>${nameAndAddress}
          <p>Informationen zur Verarbeitung personenbezogener Daten findest du unter <a href="/datenschutz">Datenschutz</a>.</p>`,
      },
    ],
  },
  '/datenschutz': {
    title: 'Datenschutz',
    description: 'Welche Angaben Vergissmich für dein Konto und deine Löschanfragen verwendet und wie du deine Datenschutzrechte ausübst.',
    intro: `Diese Hinweise gelten für ${production ? 'die Website und den Dienst' : 'die Website und die Produktvorschau'} von Vergissmich.`,
    art: 'key',
    sections: [
      {
        heading: 'Verantwortlicher und Kontakt',
        html: `${nameAndAddress}<p>Für Datenschutzanfragen erreichst du uns unter ${contact} oder telefonisch unter ${phone}.</p>
          <p>Wenn du uns kontaktierst, verarbeiten wir deine Kontaktdaten, den Inhalt deiner Nachricht und die für die Bearbeitung nötige Korrespondenz. Bei Anfragen zu einem von dir gewünschten Dienst erfolgt das zur Durchführung des Vertrags oder zur Vorbereitung auf deine Anfrage hin. Bei sonstigen Nachrichten haben wir ein berechtigtes Interesse daran, dein Anliegen zu beantworten. Wir speichern die Korrespondenz so lange, wie sie für das Anliegen oder eine anwendbare Aufbewahrungspflicht erforderlich ist. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b, c und f DSGVO</a></p>`,
      },
      {
        heading: production ? 'Website und technischer Zugriff' : 'Website, Vorschau und technischer Zugriff',
        html: `<p>Beim Abruf werden technisch notwendige Verbindungsdaten wie die IP-Adresse und die angeforderte Seite verarbeitet, um die Seite auszuliefern und den Betrieb gegen Fehler und Missbrauch zu sichern. Technische Betriebsmeldungen und etwaige Zugriffsprotokolle der vorgeschalteten Infrastruktur hängen von deren Konfiguration ab.</p>
          <p>Schriften und Bilder werden von Vergissmich ausgeliefert. ${production
            ? 'Die Infoseiten setzen keine Cookies. ' + (demoAvailable
              ? 'Die öffentliche Demo zeigt fiktive Fälle. Dafür wird kein Konto angelegt, und die Demo-API greift auf keine Kontodaten zu. ' : '') +
              'Bereitstellung und Schutz der Website beruhen'
            : 'Die Infoseiten und die öffentliche Demo verwenden für ihren Abruf keine Cookies. Die Demo zeigt gemeinsame Beispieldaten. Der bearbeitbare lokale Probelauf verarbeitet vorbereitete Nachrichten im Testpostfach. Bereitstellung und Schutz der Website und des Probelaufs beruhen'} auf unserem berechtigten Interesse an einem sicheren, funktionsfähigen Angebot. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. f DSGVO</a></p>`,
      },
      {
        heading: 'Cookies und Browserspeicher',
        html: `<p>Die Anwendung verwendet Speicherungen, die für die jeweils ausdrücklich aufgerufene Funktion notwendig sind. Sie dienen ${production ? '' : 'der Zuordnung des Probelaufs, '}deiner Anmeldung, der Bestätigung von E-Mail-Adressen oder dem Aufruf eines Familieneinladungslinks. Dafür ist keine Einwilligung in die Speicherung auf deinem Gerät erforderlich. <a href="https://www.gesetze-im-internet.de/ttdsg/__25.html">§ 25 Abs. 2 Nr. 2 TDDDG</a></p>
          <ul>
            ${production ? '' : '<li>Das Cookie <code>workspace</code> ordnet den bearbeitbaren lokalen Arbeitsbereich deinem Browser zu. Es ist bis zu 365 Tage gültig. Reine Gast-Demos bereinigt der Kalenderdienst nach 366 Tagen.</li>'}
            <li>Das Cookie <code>vergissmich</code> hält deine Anmeldung bis zu sieben Tage aufrecht. Die Abmeldung beendet die Sitzung. Der Kalenderdienst entfernt abgelaufene Sitzungen.</li>
            <li><code>vergissmich-verification</code> und <code>vergissmich-linked-email</code> verbinden eine E-Mail-Bestätigung mit deinem Browser. Das Bestätigungsfenster dauert 15 Minuten.</li>
            <li>Eine Familieneinladung kann zum Weiterführen des Beitritts im gleichen Tab im Sitzungsspeicher liegen. Die Anwendung verwendet den zwischengespeicherten Link höchstens 30 Minuten lang und entfernt ihn beim Abruf.</li>
            ${production ? '' : '<li><code>gmail_oauth</code> ist eine Zuordnung für bis zu zehn Minuten, wenn eine bestehende lokale Gmail-Verbindung eingerichtet wird.</li>'}
          </ul>
          <p>Die App setzt Kontocookies über die konfigurierte HTTPS-Adresse mit dem Präfix <code>__Host-</code>. Die Verarbeitung personenbezogener Sitzungsdaten dient der von dir angeforderten Kontofunktion und der Sicherheit des Zugangs. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b und f DSGVO</a></p>`,
      },
      {
        heading: 'Konto und E-Mail-Bestätigung',
        html: `<p>Für ein Konto werden deine Anmelde-E-Mail-Adresse, ein Passwort-Prüfwert und Sitzungsdaten verarbeitet. Die E-Mail-Adresse liegt verschlüsselt vor. Das Passwort wird als gesalzener Prüfwert gespeichert. Ein von dir erstellter Wiederherstellungscode wird im Dienst ebenfalls nur als Prüfwert gespeichert. Die App begrenzt Anmelde- und Bestätigungsversuche, um missbräuchliche Nutzung zu erschweren.</p>
          <p>Wenn die E-Mail-Bestätigung eingerichtet ist, schickt der Dienst einen Einmalcode an die angegebene Adresse. Das gilt auch für weitere E-Mail-Adressen, die du mit dem Schutzprofil verknüpfst. Der Code ist 15 Minuten gültig. Für die Zustellung sind E-Mail-Adresse, Code und Versanddaten erforderlich. Nach Annahme der Nachricht entfernt die Anwendung den Nachrichtentext aus ihrer Versandwarteschlange. Der Kalenderdienst bereinigt abgelaufene Bestätigungsvorgänge.</p>
          <p>Die Verarbeitung dient der Bereitstellung deines Kontos. Die Schutzmaßnahmen dienen zusätzlich dem berechtigten Interesse an sicheren Konten und der Abwehr von Missbrauch. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b und f DSGVO</a></p>`,
      },
      {
        heading: 'Angaben im Schutzprofil und Löschanfragen',
        html: `<p>Je nach gewähltem Verfahren verarbeitet das Schutzprofil deinen Namen, Wohnsitz, E-Mail-Adressen und ergänzend etwa Anschriften, Telefonnummern, Geburtsdatum oder den Link zu einem Eintrag. Dazu kommen die ausgewählten Anbieter, Einstellungen, die unterschriebene Vollmacht und die Vorgänge mit Nachrichten und belegten Rückmeldungen. Die Verarbeitung dient der Bereitstellung des von dir angeforderten Schutzauftrags. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b DSGVO</a></p>
          <p>Auch wenn für deine Angaben noch kein passender Anbieter erreichbar ist, kannst du in der EU einen fortlaufenden Auftrag unterschreiben. Wir speichern dein Schutzprofil und die Vollmacht verschlüsselt. Erst wenn ein für deinen Wohnsitz freigegebener Anbieter zum unterschriebenen Umfang passt, erhält er eine Anfrage. Die Aufnahme weiterer Anbieter kannst du im Profil ausschalten. Dort kannst du auch den Auftrag widerrufen oder dein Profil löschen.</p>
          <p>Du kannst die Werbe-ID eines Mobilgeräts und das zugehörige Betriebssystem selbst hinterlegen. Wir speichern beides verschlüsselt. Wir verwenden die Kennung für beauftragte Anbieter, die damit ein Werbeprofil finden können. Das Betriebssystem geben wir an, wenn der Anbieter es für die Zuordnung verlangt. Bei einer E-Mail-Anfrage erhält der Anbieter auch die unterschriebene Vollmacht.</p>
          <p>${production ? '' : 'Die Vorschau führt Löschanfragen im lokalen Testverfahren vor. '}Für deinen Schutzauftrag sind mögliche Empfänger die zur Bearbeitung freigegebenen Anbieter und die für den zugelassenen Übermittlungsweg eingesetzten Dienste. Belegte Angaben zu einem Fall können aus der Antwort des angefragten Anbieters stammen. Wenn du im Auftrag optional Empfängerauskunft wählst, können dazu auch die vom Anbieter genannten Empfänger und Angaben zu deren Benachrichtigung gehören.</p>
          ${production ? '' : '<p>Für bestehende Verbindungen im lokalen Gmail-Verfahren prüft Google beim Verbinden das Postfach und erteilt ein Zugriffsrecht zum Versand. Der Dienst verarbeitet dabei die bestätigte Adresse und verschlüsselt gespeicherte Zugangstoken. Die Berechtigungen umfassen die Identitätsfeststellung und den beauftragten Versand. Du kannst die Verbindung im Profil trennen.</p>'}`,
      },
      {
        heading: 'Familiengruppen und Einladungen',
        html: `<p>Für neue Einladungen legt die Gruppenverwaltung einen Einmallink an und teilt ihn privat. Wenn du mit einem verifizierten Konto eine Beitrittsanfrage absendest, erhält die Gruppenverwaltung deine bestätigte Konto-E-Mail-Adresse. Sie verwendet sie, um die Anfrage zuzuordnen. Link und offene Anfrage laufen spätestens sieben Tage nach Erstellung des Links ab. Du kannst deine offene Anfrage zurückziehen. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b und Art. 13 DSGVO</a></p>
          <p>Bei Einladungen aus der früheren Version kann bis zum Ablauf noch ein abgeleiteter Vergleichswert der ursprünglich angegebenen E-Mail-Adresse gespeichert sein. Er dient der Zuordnung des alten Links. Unser berechtigtes Interesse liegt darin, diese Links bis zum Ablauf nur für das vorgesehene Konto freizugeben. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. f und Art. 14 DSGVO</a></p>
          <p>Die Familie wird mit eigenen Konten geführt. Mitglieder sehen die Konto-E-Mail-Adresse der Person, die die Familie verwaltet. Diese Person sieht die Konto-E-Mail-Adressen der Mitglieder. Die Angaben dienen dem von dir gewünschten Betrieb der Familiengruppe. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. b DSGVO</a></p>
          <p>Ein eingeladenes Mitglied kann der Familienverwaltung freiwillig den zusammengefassten Schutzstatus und die Anzahl offener und abgeschlossener Fälle anzeigen. Die Freigabe lässt sich jederzeit für die Zukunft ausschalten. Profilangaben, Vollmachten und Fallinhalte bleiben im eigenen Konto. <a href="${gdpr}">Art. 6 Abs. 1 Buchst. a und Art. 7 Abs. 3 DSGVO</a></p>`,
      },
      {
        heading: 'Speicherung, Export und Löschen',
        html: `<p>Du kannst im Profil einzelne Angaben entfernen, den Schutzauftrag pausieren oder widerrufen und dein Schutzprofil mit Fallakte exportieren. Der bisherige Verlauf dient dir als Nachweis. Ist eine Frist für alte Versandkopien eingerichtet, entfernt der Dienst danach den lokalen Anfragetext und doppelte Anlagen aus bestätigten Sendungen. Der Versandbeleg und die Zuordnung zur Fallakte bleiben für Rückmeldungen erhalten.</p>
          <p>Wenn du das Schutzprofil zurücksetzt, entfernt die App Profil und Fallakte aus der aktiven Datenbank und erhält das Konto. Wenn du dein Konto löschst, entfernt sie auch die dazugehörigen Sitzungen und den Wiederherstellungscode.</p>
          <p>Eine erstellte Datensicherung enthält den Datenstand zum Zeitpunkt der Sicherung bis zu ihrer Aussonderung. Bereits übermittelte Anfragen können bei ihrer Empfängerstelle gespeichert sein. Diese bearbeitet ihre eigenen Kopien nach ihrem Verfahren. Einen bereits erstellten Export verwaltest du an seinem Speicherort.</p>`,
      },
      {
        heading: 'Deine Rechte',
        html: `<p>Nach der DSGVO kannst du unter den jeweiligen Voraussetzungen Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit verlangen. Du kannst einer Verarbeitung auf Grundlage berechtigter Interessen aus Gründen deiner besonderen Situation widersprechen. Eine Einwilligung kannst du mit Wirkung für die Zukunft widerrufen. Dafür kannst du uns unter ${contact} erreichen. <a href="${gdpr}">Art. 7 und 15 bis 21 DSGVO</a></p>
          <p>Du kannst dich bei einer Datenschutzaufsichtsbehörde beschweren, insbesondere an deinem Aufenthaltsort, Arbeitsplatz oder am Ort des vermuteten Verstoßes. Für den Sitz des Anbieters erreichst du den Landesbeauftragten für den Datenschutz und die Informationsfreiheit Baden-Württemberg über <a href="${authority}">seinen Beschwerdekontakt</a> oder postalisch unter Postfach 10 29 32, 70025 Stuttgart. <a href="${gdpr}">Art. 77 DSGVO</a></p>`,
      },
    ],
  },
};
