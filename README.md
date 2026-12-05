# Forget Me

Forget Me ist das Repository von Vergissmich bei Somnaise Research. Die Anwendung verbindet ein deutschsprachiges Dashboard mit wiederkehrenden Löschaufträgen, einem EU-orientierten Anbieterkatalog und einer verschlüsselten Fallakte. Im Standardbetrieb landen vorbereitete E-Mails ausschließlich im lokalen Testpostfach.

## Start

Benötigt Node.js 24 oder neuer. Die Vollmachts-PDFs werden lokal mit PDFKit erstellt. Die Abhängigkeiten installiert `npm ci` aus der Lockdatei.

```sh
npm ci
npm start
```

[Registrierung auf diesem Rechner öffnen](http://127.0.0.1:4387/). Dort steht auch die [Demo mit Beispieldaten](http://127.0.0.1:4387/demo) zur Verfügung. In der lokalen Demo startet „Probelauf starten“ vier synthetische Fälle. Das Testpostfach erzeugt gekennzeichnete Beispiele für Löschung, dauerhafte Sperre, fehlenden Treffer und Identitätsprüfung. Unter „Anfragen“ lassen sich der simulierte Verlauf und der vorbereitete Anfragetext lesen. Im Profil lassen sich Intervall, Auftrag und Export verwalten.

```sh
npm test
```

Die Regressionstests verwenden ein eigenes temporäres Verzeichnis und einen isolierten Versandadapter. Im geschlossenen Browser arbeiten API und Worker weiter, solange der Prozess läuft. Nach einem Neustart holt der Worker fällige Durchläufe einmal nach. Der Rechner muss für eine pünktliche Ausführung eingeschaltet sein.

## Konto und Schutzauftrag

`/registrieren` und `/anmelden` öffnen die Kontoansichten. Ein neues Konto führt direkt zur Eingabe des Schutzprofils. Die Anmeldung und ein vom Dienst aktivierter Versandauftrag sind getrennte Schritte. Die Konto-E-Mail allein gilt gegenüber Brokern noch nicht als überprüfter Identitätsnachweis. Ein bereits lokal angelegtes Profil kann beim Registrieren im selben Browser ins Konto übernommen werden, wenn beide E-Mail-Adressen übereinstimmen.

Beim Einrichten zeigt die App nur zusätzliche Felder, die mindestens ein ausgewählter Anbieter zur Zuordnung braucht. Dazu können die postalische Adresse, eine beruflich genutzte Konto-E-Mail, ein Geburtsdatum, eine Telefonnummer oder ein konkreter Profileintrag gehören. Anschließend unterschreibt der Nutzer mit seinem vollständigen Namen und startet damit den Schutzauftrag. Der Dienst übernimmt Einreichung und Nachfragen. Jeder Empfänger erhält ausschließlich die für seinen Weg hinterlegten Angaben. Der Dienst speichert Textversion, Zeitstempel, ausgewählte Empfänger und PDF verschlüsselt. Die PDF zeigt die Vertretung auf Deutsch und Englisch und ist im eigenen Profil abrufbar. Nach Widerruf gibt der Dienst keine neuen Sendungen frei. Für noch nicht unterschriebene Altaufträge im Pilot zeigt die App den einmaligen Schritt zum Nachholen an. Die synthetische Demo läuft unabhängig von der Vollmacht.

### Weitere Angaben zur Löschung

Im Profil unter „Daten zur Löschung“ lassen sich zusätzliche E-Mail-Adressen, Anschriften und Telefonnummern ergänzen und entfernen. Die Anzahl ist im Produkt unbegrenzt. Jede zusätzliche E-Mail wird mit einem achtstelligen Einmalcode bestätigt. Der Code ist an die Kontositzung und an den Browser gebunden und 15 Minuten gültig. Eine zusätzliche Adresse kann als beruflich gekennzeichnet werden, damit der Dienst sie für Broker nutzt, die eine Arbeitsadresse zur Zuordnung verlangen. Das ist auch vor der Unterschrift möglich. Der Kontozugang bleibt an die ursprüngliche Anmeldeadresse gebunden.

Der E-Mail-Versand und die Dienstbearbeitung übernehmen bei neuen Anfragen die bestätigten Adressen und die übrigen Angaben, die der konkrete Broker verlangt. Ändern sich die Angaben vor der Versandfreigabe, prüft der Worker den Entwurf erneut. Ein sicher noch nicht abgesandter Entwurf wird bei Bedarf mit den aktualisierten Daten neu vorbereitet. E-Mail-Bestätigung und Broker-Versand verwenden getrennte Versandkonfigurationen.

Für E-Mail-Fälle mit dokumentierten Kennungen merkt sich der Dienst die bestätigten Ergebnisse je bereits ersuchter Angabe. Neu verknüpfte Angaben können auch bei einer früher bestätigten Löschung oder dauerhaften Sperre eine eigene Anfragerunde starten. Die neue Anfrage zielt auf die noch ungeprüften Angaben. Sie enthält zusätzlich die Angaben, die der Anbieter zur Zuordnung zwingend braucht. Der frühere Sperrbeleg bleibt im Fallverlauf und im Export sichtbar. Bei späteren turnusmäßigen Anfragen bleiben bereits dauerhaft gesperrte Kennungen als Ziele ausgenommen. Ohne belegte Zuordnung der früher übermittelten Kennungen gibt es keine automatische Neubewertung dieses früheren Belegs.

### Familie

Erwachsene bleiben in ihren eigenen verifizierten Konten und unterschreiben ihre eigene Vollmacht. Im Profil kann ein Familienmanager einen adressgebundenen Einmallink erzeugen und privat weitergeben. Der Link läuft nach sieben Tagen ab. Im selben Tab bleibt er während der Anmeldung höchstens 30 Minuten zwischengespeichert. Mitglieder können beim Beitritt oder später freiwillig den zusammengefassten Schutzstatus freigeben. Geteilt werden nur der aktive Schutz und die Anzahl offener und abgeschlossener Fälle. Austritt, Ende der Mitgliedschaft und Auflösung der Gruppe lassen die persönlichen Schutzaufträge bestehen.

Für den Versand durch den Dienst muss `PRIVACY_MANDATE_AGENT` die juristische Person des Betreibers genau benennen. Die implementierte Namensunterschrift ist eine einfache elektronische Signatur. Die Anforderungen je Rechtsraum und die Annahme durch den jeweiligen Anbieter sind für den Produktivbetrieb zu prüfen. Partner-APIs verwenden den mit dem Anbieter vereinbarten Vertretungsnachweis. [eIDAS, Artikel 25](https://eur-lex.europa.eu/legal-content/DE/TXT/HTML/?uri=CELEX%3A02014R0910-20241018#tocId83)

Das Konto speichert die E-Mail-Adresse verschlüsselt und das Passwort als scrypt-Hash mit zufälligem Salt. Sitzungen laufen nach sieben Tagen ab und lassen sich je Gerät abmelden. Im Profil kann ein einmaliger Wiederherstellungscode erstellt werden. Über `/konto-wiederherstellen` lässt sich mit dem Code ein neues Passwort setzen. Der Code wird verbraucht und alle alten Anmeldungen werden beendet. Der Nutzer speichert den Code außerhalb des Dienstes. [OWASP zu Passwortspeicherung](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP zu Sitzungen](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Wer nur das Schutzprofil mit Verlauf löscht, behält das Konto. „Konto löschen“ verlangt das Passwort und entfernt auch Sitzungen und Wiederherstellungscode. Bereits bei einem Empfänger eingegangene Anträge unterliegen dessen Bearbeitungsprozess.

Für einen späteren TLS-Reverse-Proxy legt `PRIVACY_PUBLIC_ORIGIN` die exakte HTTPS-Herkunft fest. Der HTTP-Dienst bleibt an Loopback gebunden und verwendet für die konfigurierte Herkunft Secure-Cookies mit `__Host-`-Präfix. Die öffentlich geöffnete Demo ist schreibgeschützt.

Mit konfigurierter öffentlicher Herkunft ist die E-Mail-Bestätigung für Konten verpflichtend. Der Betreiber setzt `PRIVACY_ACCOUNT_FROM` auf eine verifizierte Absenderadresse und `PRIVACY_ACCOUNT_RESEND_KEY` auf den eigenen Resend-Schlüssel für Kontomails. Der achtstellige Code gilt einmalig im Browser, der ihn angefordert hat. Das Bestätigungsfenster läuft nach 15 Minuten ab. Neue Codes ersetzen den vorherigen. Nach fünf falschen Eingaben ist eine neue Bestätigung erforderlich. Bestehende Konten aus der lokalen Vorschau bestätigen ihre E-Mail beim nächsten Login. Alte Sitzungen laufen dabei ab. Ohne öffentliche Herkunft ist die lokale Vorschau direkt nutzbar. Mit `PRIVACY_ACCOUNT_VERIFY=1` lässt sich dieselbe Bestätigung lokal aktivieren. Produktionsfreigaben für Broker-Versand, Partner und landesspezifische Vertretung werden separat eingerichtet.

Im Standardstart verarbeitet der Dienst für Kontobestätigung seine eigene Versandwarteschlange. Wiederholungen nach einem Versandfehler verwenden denselben Idempotenzschlüssel. Nach Provider-Annahme wird der verschlüsselte Nachrichtentext aus der Warteschlange entfernt. Der Kalenderdienst entfernt abgelaufene Bestätigungsversuche. [Resend zum Versand](https://resend.com/docs/api-reference/emails/send-email) · [Resend zu Idempotenzschlüsseln](https://resend.com/docs/dashboard/emails/idempotency-keys)

## Dienste

- `npm run api` startet HTTP-API und Website auf Loopback. `PORT` ist standardmäßig 4387.
- `npm run worker` verarbeitet Versandaufträge und Nachfragen. Mehrere lokale Prozesse können denselben Datenbestand verwenden.
- `npm run scheduler` überwacht getrennt vom Versand die Kalenderläufe und Wiedervorlagen. Ein Neustart holt fällige Läufe nach.
- `npm run mailbox` startet das ausschließlich lokale, authentifizierte Testpostfach. `MAILBOX_PORT` ist standardmäßig 4388.
- `npm run account-mail` verarbeitet ausstehende Bestätigungsmails für Konten.
- `npm run broker-replies` prüft eingehende Standardantworten mit dem separaten Abrufschlüssel und den vom Dienst freigegebenen Antwortregeln.
- `npm run --silent broker-inbox` listet offene Broker-Antworten für den Dienst.
- `npm run dispatch-api` vermittelt Broker-Aufträge und Zustellbelege für entfernte Versandworker. `npm run broker-worker` kann mit eigener Kennung ohne Datenbankzugriff laufen.
- `npm run drp` übermittelt freigegebene Partneranfragen und ruft Status und Widerrufsbelege ab. Der Prozess braucht nur für ausdrücklich freigeschaltete Empfänger eine Partnerkonfiguration.
- `node services/worklist.js` gibt offene betreute Vorgänge mit Fall-ID und offiziellem Verfahren aus. Personenprofile werden dabei nicht ausgegeben.
- `node services/record-reply.js` verarbeitet Betreiberbelege als JSON auf Standardeingabe. Erwartet werden Fall-ID unter `id`, `status` und ein kurzer belegbarer Vermerk unter `note`. Erlaubte Antworten sind `received`, `action`, `confirmed`, `no_match`, `declined`, `restricted` (Werbesperre), `suppressed` (dauerhafte Sperre) und `extended`. Für eine gemeldete Verlängerung wird zusätzlich `dueDate` im Format JJJJ-MM-TT benötigt. Bedienung setzt lokalen Betreiberzugriff voraus.
- `python3 services/import_catalog.py` reproduziert den festgeschriebenen Quellenstand. `--latest` aktualisiert das Rechercheverzeichnis. Der laufende Betriebskatalog bleibt eine redaktionell gepflegte Datei in `data/brokers.json`. Nach dessen Änderung die Dienste neu starten.

Ohne Konfiguration liegen Laufzeitdaten im geschützten Verzeichnis `.runtime`. `PRIVACY_DATA` setzt für alle Dienste denselben alternativen Pfad. Schlüsseldatei und Datenbank gehören zu derselben lokalen Vertrauenszone. Ohne den passenden Schlüssel können gespeicherte Inhalte nicht wiederhergestellt werden. Beim Backup sind beide zu schützen. Ein gelöschter Arbeitsbereich entfernt Profil, örtliche Testpost, Anhänge, Aufträge und Verlauf aus der aktiven Datenbank. Exportdateien, Backups und bereits versandte Nachrichten unterliegen eigenen Löschprozessen.

Für den getrennten lokalen Betrieb steht eine Compose-Konfiguration mit skalierbaren Versand-Workern und geschlossenem Testnetz bereit. Der ausgelagerte Broker-Worker kann auf weiteren Hosts über den privaten Dispatch-Endpunkt arbeiten. SQLite und die Schlüssel bleiben beim zentralen Dienst. [Containerbetrieb](deploy/CONTAINERS.md)

`npm run --silent production-check -- --role central --json` prüft die zentrale Produktionskonfiguration. Mit `--role broker-worker` gilt die Prüfung für einen ausgelagerten Versandworker. Die Prüfung umfasst Zugriffsrechte, HTTPS-Konfiguration und getrennte Zugangsdaten. Sie startet keine Dienste und stellt keine Netzwerkverbindung her. [Produktionsprüfung](deploy/readiness.md)

`npm run --silent queue-status` liefert aggregierte Zahlen über fällige Aufträge, Rückstaualter, abgelaufene Reservierungen und Zustellfehler. Die Betriebsabfrage liest die Datenbank lokal und benötigt keinen Laufzeitschlüssel. [Betriebsübersicht](deploy/queue-status.md)

`npm run backup -- create <archiv>` sichert die laufende Datenbank und den Laufzeitschlüssel gemeinsam mit einem separaten Sicherungsschlüssel. `npm run backup -- restore <archiv> <neuer-ordner>` prüft das Archiv und schreibt die Daten in einen neuen Ordner. [Datensicherung und Wiederherstellung](deploy/backup.md)

## Wiederkehrendes Verhalten

Standardmäßig alle drei Kalendermonate, wahlweise alle zwei. Der Kalenderdienst prüft die fälligen Arbeitsbereiche ungefähr alle 30 Sekunden. Bei Rückstau verarbeitet er direkt weitere kleine Stapel mit einer kurzen Pause, sodass API und Versand zwischen den Stapeln auf die Datenbank zugreifen können. Nach einem abgeschlossenen oder trefferlosen Fall entsteht eine neue Runde unter derselben Fall-ID. Wiedervorlagen laufen unabhängig vom zwei- oder dreimonatigen Schutzrhythmus. Nach belegter Zustellung plant der Dienst genau eine Nachfrage für den offenen Vorgang. Bleibt auch diese ohne Ergebnis, übernimmt der Dienst die Prüfung bei der nächsten Wiedervorlage. Besondere Identitätsanforderungen bleiben in der Dienstprüfung. Statusabfragen laufen weiter. Ein späteres Fälligkeitsdatum wird berücksichtigt. Im Testbetrieb kann die vollständige Länderauswahl auch später geprüfte neue Anbieter aufnehmen. Im persönlichen Pilot gilt die bei der Einrichtung bestätigte Empfängerliste.

Der Versanddienst hat einen stabilen Idempotenzschlüssel je Nachricht. Zeitlich begrenzte Reservierungen ermöglichen Wiederaufnahme nach einem Worker-Absturz. Neue Aufträge erhalten beim Einreihen einen Zeitstempel. Dadurch behalten bereits fällige Wiederholungen und abgelaufene Reservierungen ihre Position. Der externe Adapter wiederholt nur innerhalb des Idempotenzfensters. Eine vom Versanddienst angenommene Nachricht erhält den Status „Versandt“. Der signierte Zustellbeleg führt zu „Mailserver erreicht“, eine belegte Bestätigung des Anbieters zu „Eingang bestätigt“. Eine solche Bestätigung oder der Zustellbeleg setzt die interne Wiedervorlage für E-Mail-Verfahren in der EU auf den entsprechenden Kalendertag des Folgemonats. Für kalifornische Löschanfragen per E-Mail sind es 45 Kalendertage. Die gesetzliche Frist richtet sich nach dem Zugang beim Verantwortlichen und einer gegebenenfalls wirksam gemeldeten Verlängerung. Eine erfasste Verlängerung gilt auch für bereits reservierte Nachfragen. [DSGVO, Artikel 12](https://eur-lex.europa.eu/eli/reg/2016/679/oj/deu) · [California Attorney General zum Recht auf Löschung](https://oag.ca.gov/privacy/ccpa)

## Einrichtung ohne persönlichen Pilotcode

In einem verifizierten Konto stehen freigegebene Wege passend zum Wohnsitz zur Auswahl. Die unterschriebene Vollmacht startet den Auftrag direkt. E-Mail und Partner-API verarbeiten passende Fälle im Hintergrund. Manuelle Kontaktwege landen im Dienst, damit der Nutzer kein eigenes Schreiben verfassen oder Formular bedienen muss.

Der Betreiber hinterlegt die geprüften Wege auf dem Server mit `node services/automatic-policy.js` über Standardeingabe. Das JSON enthält `validUntil` als ISO-Datum und `routes`. Jede Route enthält `broker`, `countries`, `channel` (`email`, `drp` oder `office`) und `evidence` als kurzen internen Beleg für den Vertretungsweg. Bei einem signaturpflichtigen E-Mail-Weg ist zusätzlich `acceptsOnlineMandate: true` nötig. Die Freigaben gelten nur für denselben Betreiber und die hinterlegte Adresse, Datenanforderungen und Region. Eine neue Veröffentlichung kann eine unveränderte Route für bestehende Aufträge verlängern. Bei einem erstmals zurückgehaltenen E-Mail-Auftrag wird dieselbe Nachricht nach erneuter Freigabe wieder eingeplant. Ein leeres `routes`-Feld stoppt die allgemeinen Versandfreigaben.

Die lokale Vorschau startet ohne allgemeine Produktivfreigaben. Der E-Mail-Weg für GetProspect ist vorbereitet. Der Dienst wählt dafür Name, bestätigte berufliche E-Mail und Vollmacht. Er bittet auch ohne vorhandenes Profil um einen vorsorglichen Eintrag auf der Do-not-collect-Liste. [Offizieller Löschweg für GetProspect](https://getprospect.com/help-center/data-and-privacy/remove-your-data) · [GetProspect zum zuständigen Postfach](https://getprospect.com/trust)

### Künftig freigegebene Anbieter aufnehmen

Ein verifiziertes Konto mit EU-Wohnsitz kann die Aufnahme beim Unterzeichnen ausdrücklich einschalten. Die fortlaufende Vollmacht nennt den Wohnsitz und die Empfängerkategorien. Sie umfasst Anbieter beruflicher Kontaktdaten und Adresshändler mit geprüftem E-Mail-Weg. Der Dienst verwendet die ursprüngliche PDF und ausschließlich den Namen und die bestätigte Konto-E-Mail, soweit der Anbieter sie zur Zuordnung braucht. Braucht der Anbieter eine berufliche Adresse, muss die Konto-E-Mail als beruflich gekennzeichnet sein. Verknüpfte Adressen gelten weiterhin bei ausdrücklich ausgewählten Anbietern, soweit deren Verfahren sie benötigt. Wer die Option im Profil ausschaltet, behält die bereits aufgenommenen Anbieter. Ein Widerruf stoppt den gesamten Auftrag. Abgewählte Anbieter kommen auch bei einer späteren Freigabe nicht hinzu. Bestehende Vollmachten ohne diese Option gelten für die bereits ausgewählten Anbieter.

Die Versandprüfung wendet den Umfang beim Einreihen und bei der Freigabe an. Ältere Erstentwürfe mit zusätzlichen Angaben werden nur dann automatisch neu erstellt, wenn noch keine Zustellung begonnen hat. Offene Versandversuche gehen zur Prüfung beim Dienst.

Für diesen Zweck braucht ein Weg in der freigegebenen Richtlinie zusätzlich `futureCoverage: true` und `acceptsOnlineMandate: true`. Der Dienst bestätigt damit die Annahme auch der fortlaufenden Vollmacht für diesen Anbieter. Zulässig sind der direkte E-Mail-Kanal und betreute Wege mit `autoSubmit: "email"` für den konkreten EU-Wohnsitz. Der Kalender legt pro neuem Anbieter genau einen Fall an, sobald die benötigten Angaben vorhanden sind. Er protokolliert die Aufnahme im Verlauf. Fehlende Angaben führen zu keiner Anfrage. Der Versand prüft die Freigabe bei jeder Nachricht erneut. Die Annahme der Vollmacht muss je Empfänger für den Betrieb geprüft sein. [EU-Kommission zum Grundsatz der Datenminimierung](https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/principles-gdpr_en)

### Weitergabe und Benachrichtigungen

Bei der Unterschrift kann ein verifiziertes EU-Konto die Empfängerauskunft ergänzen. In einer freigegebenen E-Mail-Löschanfrage bittet der Dienst dann gemäß Artikel 19 DSGVO um Angaben zur Weitergabe und zu den Empfängerbenachrichtigungen. Das Profil kann die Option jederzeit für künftige Sendungen ausschalten. Der Versand prüft diese Einstellung erneut. Belegte freiwillige Meldungen können auch bei vorhandenen Vollmachten ohne diese Option erfasst werden. [DSGVO, Artikel 19](https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX%3A32016R0679)

Die Fallakte und der Export halten Anbieterangaben pro tatsächlich versandter Anfragerunde fest. Benannte Empfänger, laut Anbieter benachrichtigte Empfänger, keine Weitergabe und gemeldete Ausnahmen sind getrennt erkennbar. Einem Empfänger wird nur aufgrund einer eigenen belegten Rückmeldung eine Löschung zugerechnet. Die hier gespeicherten Meldungen eröffnen keine neuen Fälle und lösen keine weiteren Übermittlungen aus.

Fehlt einen Kalendermonat nach einer belegten Löschung weiterhin die Empfängerauskunft, kann der Dienst einmal im ursprünglichen E-Mail-Verlauf nachfragen. Dafür müssen die Anfrage nach Empfängern, die Zustellung und die technische Nachrichtenreferenz belegt sein. Die Vollmacht und die Option müssen weiterhin gelten. Für die Nachfrage genügen die Referenzen des ursprünglichen Versands. Antworten, die für diese Runde bereits im Posteingang liegen, wartet der Dienst zuerst ab.

Für eine eigenständige Meldung verwendet `record-reply.js` `status: "recipients"`, `recipientReport` und die bekannte `deliveryId`. Das gleiche Format ist an der authentifizierten Partnerschnittstelle mit `caseId` und `eventId` möglich. Ohne `deliveryId` verwendet der lokale Betreiberbefehl die neueste Anfragerunde. `recipientReport` enthält `{ "kind": "recipients", "recipients": [{ "name": "...", "status": "named" }] }`. Bei ausdrücklich gemeldeter Benachrichtigung kann `"notified"` verwendet werden. Weitere Formen sind `{ "kind": "none" }` und `{ "kind": "exception", "reason": "..." }`. Bestätigte Standardantworten können entsprechendes `recipientReport` in den Antwortregeln hinterlegen. Freitextantworten bleiben zur Prüfung beim Dienst.

## Dauerhafte Sperren

Eine für einen bestimmten Datenbestand belegte Sperre erhält den Status „Dauerhafte Sperre bestätigt“. Eine bestätigte Löschung wird separat erfasst. Der Fall erhält danach keine weiteren turnusmäßigen Anfragen. Ein Eintrag für Direktwerbung bleibt als „Werbesperre“ erkennbar. Der Ausschluss gilt für den in der Anbieterantwort bezeichneten Datenbestand. [Apollo zur Sperrliste seines Verzeichnisses](https://www.apollo.io/privacy-policy) · [ICO zu Werbesperrlisten](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/direct-marketing-guidance/respect-peoples-preferences/)

Für Betreiberbelege und die signierte Partnerschnittstelle gehören zu `status: "suppressed"` ein genauer `suppressionScope` und der Nachweis unter `note`. `erasureConfirmed: true` steht für eine zusätzlich ausdrücklich bestätigte Löschung. Eine später belegte Löschung kann ergänzt werden und lässt die Sperre bestehen. Der Sperrbereich wird verschlüsselt gespeichert.

## Isolierter Pilotadapter

Diese Vorschau läuft ohne Zugangsdaten. Die nachfolgenden Schnittstellen sind lokal mit synthetischen Belegen geprüft. Es wurde kein echter Zustell- oder Löschvorgang bei einem Broker durchgeführt.

Der E-Mail-Adapter verwendet die Resend-HTTP-API. Ein Betreiber stellt eine verifizierte Absenderdomain und einen betreuten Rückkanal bereit. Dafür dienen `RESEND_API_KEY`, `PRIVACY_FROM` sowie `PRIVACY_REPLY_TO` oder `PRIVACY_INBOUND_DOMAIN`. Die Konfiguration gilt für mehrere getrennte Pilotarbeitsbereiche. Zugangsdaten gehören in einen Secret-Manager oder in die Prozessumgebung. [API und Idempotenz](https://resend.com/changelog/idempotency-keys)

Nach überprüfter Identität und Vertretungsberechtigung kann der Betreiber im selben Laufzeitverzeichnis mit `node services/pilot-code.js` über Standardeingabe eine persönliche Freigabe ausstellen. Die JSON-Eingabe erwartet `name`, `email`, `country` als EU-Ländercode, `validUntil` als ISO-Datum mit Zeitzone und `brokers` als Array der freigegebenen Broker-IDs. Bei signaturpflichtigen Routen kann der Betreiber die bereits geprüfte PDF als Base64 in `reviewedMandates` unter der Broker-ID hinterlegen. Der Dienst ermittelt den Prüfabdruck selbst und legt das Dokument beim Versand automatisch bei. Für vormals ausgestellte Freigaben kann weiter nur der SHA-256-Abdruck in `documentHashes` angegeben werden. Der Code ist einmalig und gilt bis zu 48 Stunden, höchstens bis zum Mandatsende. Für den älteren Ein-Personen-Pilot mit `PRIVACY_PILOT_*` und einer globalen Freigabe bleibt `--legacy` verfügbar.

Teilnehmende können Empfänger und Gültigkeit vor der Beauftragung abgleichen. Der Versandworker prüft Adresse, Wohnsitz, Frist, gültige Vollmacht und freigegebenen Kontaktweg. Die PDF aus dem Onboarding wird bei neuen Anfragen und Nachfragen per E-Mail automatisch beigelegt. Akzeptiert ein signaturpflichtiger Empfänger diese Form nachweislich, kann der Betreiber dessen ID in der Einladung unter `inlineMandateBrokers` eintragen. Für andere signaturpflichtige Routen kann der Dienst das bei der Einrichtung bereits geprüfte Dokument hinterlegen.

Für ein bestehendes Pilotprofil mit fortlaufender Vollmacht kann der Betreiber die Versandfreigabe für dieselben Empfänger mit `renew: true` und `node services/pilot-code.js --apply-renewal` direkt verlängern. Bei älteren Vollmachten ohne diese Erlaubnis gilt der bisherige Verlängerungscode weiter. Fallakten und eine aktive Pause bleiben erhalten. Bei abgelaufener Versandfreigabe wartet der Dienst auf die Verlängerung. Ein Widerruf erfordert einen neuen Auftrag. Bereits begonnene Zustellungen können nach einer Pause oder einem Widerruf eintreffen.

### Broker-E-Mail-Worker auf getrennten Rechnern

Im zentralen Dienst werden `PRIVACY_FROM`, `PRIVACY_REPLY_TO` oder `PRIVACY_INBOUND_DOMAIN`, `PRIVACY_DISPATCH_KEYS` und `PRIVACY_DISPATCH_RESEND_SHA256` konfiguriert. `PRIVACY_DISPATCH_KEYS` ist ein JSON-Objekt mit einer Worker-Kennung pro zufälligem 32-Byte-Schlüssel in Base64URL-Kodierung. `PRIVACY_DISPATCH_RESEND_SHA256` enthält den hexadezimalen SHA-256-Abdruck des dedizierten Resend-API-Schlüssels. `npm start` startet dann auch die interne Versand-API auf Loopback. `PRIVACY_DISPATCH_PORT` ist standardmäßig 4389. Für externe Rechner vermittelt ein privater TLS-Reverse-Proxy.

Jeder Versandworker nutzt `PRIVACY_DISPATCH_ORIGIN` mit der exakten HTTPS-Herkunft des Gateways, `PRIVACY_DISPATCH_WORKER_ID`, `PRIVACY_DISPATCH_WORKER_TOKEN` und `RESEND_API_KEY`. Für einen lokalen Test akzeptiert der Client auch eine HTTP-Loopback-Adresse. Erst bei der kurz vor Versand erteilten Freigabe bekommt der Worker Empfänger, Nachricht und Anhang. Der anschließende Beleg wird derselben Reservierung zugeordnet. Wiederholungen verwenden denselben Nachrichtenschlüssel und dieselben Sendedaten. SQLite und die Schlüsseldatei bleiben beim Gateway und in der zentralen Vertrauenszone. [Resend zu Idempotenz](https://resend.com/docs/dashboard/emails/idempotency-keys)

Für die automatische Erfassung von Zustellbelegen und eingehenden Antworten ist `POST /api/mail-events` implementiert. Mit einem dedizierten Resend-Webhook und `RESEND_WEBHOOK_SECRET` prüft die API die Svix-Signatur über den unveränderten Inhalt, Ereignis-ID und Zeitstempel. Sie ordnet Zustellung und Fehler der gespeicherten Provider-ID zu. Liegt eine passende Message-ID aus einem signierten Zustellereignis vor, bleiben Nachfragen automatisch im ursprünglichen Thread. Mit `PRIVACY_INBOUND_DOMAIN` erhält jede versandte Nachricht eine eigene Antwortadresse. Der Dienst ordnet Antworten der beim Versand gespeicherten Adresse und Anfragerunde zu und erfasst jede Provider-Nachricht einmal. Solange eine passende Antwort offen ist, warten Nachfragen zu dieser Runde. Im Dashboard bleibt der belegte Fallstatus sichtbar. Für den Rückkanal richtet der Dienst MX und den TLS-Endpunkt für Webhooks ein. [Resend zu signierten Rückmeldungen](https://resend.com/docs/webhooks/verify-webhooks-requests) · [Resend zu Message-ID und Antwort-Threads](https://resend.com/changelog/message-id-for-sent-emails)

Der separate Antwortworker liest mit `PRIVACY_RESEND_INBOUND_KEY` ausschließlich fallbezogene E-Mails vorhandener Regelanbieter. `PRIVACY_INBOUND_RULES` ist ein JSON-Objekt mit `validUntil` als ISO-Datum und `rules` als Liste. Eine Regel enthält die Broker-ID in `broker`, das belegte Ergebnis in `status`, den SHA-256-Wert des geprüften Klartexts in `textSha256` und bei zusätzlichem HTML den entsprechenden Wert in `htmlSha256`. Beide Werte werden über UTF-8 nach Ersatz von CRLF durch LF und `.trim()` gebildet. Für HTML wird die Rückgabe mit `html_format=cid` verwendet. Erlaubte Ergebnisse sind `received`, `confirmed`, `no_match`, `restricted` und `suppressed`. Letzteres verlangt `suppressionScope` und erlaubt `erasureConfirmed: true`, wenn die Vorlage auch eine Löschung bestätigt. Pro geprüftem Nachrichtenpaar gilt genau eine Regel. Das Projekt liefert keine produktiven Antwortvorlagen mit.

Der Worker verlangt ein positives DKIM- und DMARC-Ergebnis aus der Resend-Antwort, den exakten versandten Broker-Kontakt, die zugehörige Antwortadresse, einen passenden `In-Reply-To`-Header und eine Übereinstimmung der vollständigen Antwort mit der freigegebenen Vorlage. E-Mails mit Anhängen gehen in die Dienstprüfung. Inhalte und Anhänge werden lokal nicht gespeichert und nicht an das Dashboard übermittelt. Vollständig geprüfte Rückmeldungen schließen den Posteingangseintrag und entfernen die abrufbare Providerreferenz aus der lokalen Akte. [Resend zum Abruf eingehender E-Mails und zur Absenderprüfung](https://resend.com/docs/api-reference/emails/retrieve-received-email)

Die Arbeitsliste zeigt offene Antworten. Mit `npm run --silent broker-inbox -- --resolve` verarbeitet der Dienst über Standardeingabe JSON mit der **Antwort-ID** unter `id`, einem belegten `status` und `note`. `status: "discard"` schließt eine irrelevante Antwort. Für Antworten aus früheren Anfragerunden steht im Posteingang nur dieses Schließen zur Verfügung. Ältere Fälle mit einem bereits erfassten Beleg im Verlauf kann der Dienst über `record-reply.js` abschließen.

Die generische Partnerschnittstelle akzeptiert nur explizit konfigurierten, authentifizierten Eingang. Zur Einrichtung mit einem vereinbarten Partner dient `PRIVACY_PARTNER_KEYS` als JSON-Objekt mit getrenntem geheimem Schlüssel pro Broker-ID (mindestens 32 Bytes). POST-Pfad `/api/partner/<broker-id>`. `x-event-time` enthält Unix-Sekunden, `x-event-signature` den hexadezimalen HMAC-SHA256 über Zeitstempel, Punkt und unveränderten UTF-8-Body. Zeitfenster fünf Minuten. JSON-Felder: `eventId`, `caseId`, `deliveryId`, `status`, `note`. Der Server prüft Broker, laufende Versandrunde, Zustellbeleg und Ereignis-ID. Es gibt im Projekt keine produktiv angeschlossenen Partner. Für reguläre E-Mail-Antworten ist die Betreiberprüfung vorgesehen.

## Direkter Partnerkanal mit Data Rights Protocol

Ein registrierter Vertreter kann Löschanfragen über einen vereinbarten DRP-1.0-Endpunkt übermitteln. Für Kalifornien unterstützt der Adapter `ccpa`. In der EU braucht es eine ausdrückliche Vereinbarung zur freiwilligen Bearbeitung. Die Spezifikation kodiert für diesen Fall keinen eigenen DSGVO-Rechtsraum. Produktive Freigaben und Nachweise tatsächlicher Löschungen stehen aus. [DRP-Spezifikation v1.0](https://github.com/datarightsprotocol/data-rights-protocol)

Der Betreiber setzt `PRIVACY_DRP_AGENT_ID` auf seine registrierte Agenten-ID, `PRIVACY_DRP_PRIVATE_KEY` auf den dazugehörigen Ed25519-Schlüssel im PEM-Format und `PRIVACY_DRP_PARTNERS` auf ein JSON-Objekt je internem Katalogschlüssel. Das folgende Beispiel enthält fiktive Zugangsdaten und Adressen.

```json
{
  "apollo": {
    "business": "EXAMPLE_BUSINESS",
    "base": "https://partner.example.invalid/drp",
    "countries": ["DE"],
    "action": "deletion",
    "regime": "voluntary",
    "fields": ["email"]
  }
}
```

In der Einladungsdatei wählt `drp` die dafür freigegebenen IDs aus `brokers` aus. Die normale Datenprüfung des Vertreters erfolgt vor der Freigabe und muss der mit dem Partner vereinbarten Identitätsprüfung entsprechen. Der Antrag bescheinigt die verifizierte E-Mail-Adresse. Der Name geht nur bei entsprechend vereinbartem `fields`-Eintrag mit. Die Freigabe bindet Empfänger, Kanal, Wohnsitz und Schlüssel an den Auftrag. Eine Änderung am Zugang legt den Fall zur Prüfung vor.

Die Annahme durch den Partnerdienst, der Eingang beim Verantwortlichen und der belegte Abschluss sind unterschiedliche Fallstände. Der Worker fragt den Status ab. Bei besonderen Anforderungen an eine persönliche Prüfung bleibt der Fall beim Dienst. Der Partnerworker fragt den Status weiter ab und gibt den persönlichen Bestätigungslink weder aus noch speichert er ihn. Akzeptiert ein Anbieter ausschließlich einen direkten Identitätsnachweis, bleibt seine Löschung bis zur Klärung eines zulässigen Weges offen. Eine ausbleibende Antwort auf das Einreichen löst Betreiberprüfung aus. `node services/worklist.js` zeigt hierfür die Referenzen. Der Widerruf stößt für bekannte offene Partneranfragen eine Rücknahme an und übernimmt einen authentifizierten Abschlussbeleg in den Verlauf. Auch bei Partnerfällen entfernt die lokale Löschung des Arbeitsbereichs dessen Fallakte. Für eine dokumentierte Rücknahme erst im Profil widerrufen und den Partnerbeleg abwarten.

## Betreute Einreichungen durch den Dienst

Der Dienst übernimmt auch beauftragte Vorgänge, deren Anbieter einen besonderen Kontaktweg verlangen. Ein bestehender Schutzauftrag, die Empfängerfreigabe und das gültige Mandat bleiben Voraussetzung. Nutzer schreiben und versenden in diesem Modus keine Anträge. Wenn ein Broker eine persönliche Identitätsprüfung verlangt, bearbeitet der Dienst die Anfrage als Prüfungsfall weiter.

Für einen betreuten Pilotbetrieb `PRIVACY_OFFICE_ENABLED=1` setzen und bei der Ausstellung des Pilotcodes `assisted: true` angeben. Der Code benennt weiterhin konkrete Broker-IDs. Betreute Portalvorgänge können ohne Mailprovider vorbereitet werden. Für automatischen Versand vom Dienst gelten zusätzlich die Voraussetzungen des E-Mail-Adapters.

`node services/worklist.js` zeigt vorbereitete, übernommene und ungeklärte Vorgänge. Das interne Kommando `node services/office-task.js` liest JSON über Standardeingabe. `operation: "claim"` und `caseId` reservieren den Vorgang und zeigen dem lokalen Bearbeiter die vom Katalog verlangten Angaben. `operation: "finish"`, `taskId`, `claimCode`, `result` und `evidence` dokumentieren den nächsten Schritt. Die Bearbeitungscodes gehören ausschließlich in den internen Ablauf. Belege sollen keine überflüssigen personenbezogenen Daten enthalten.

- `queue-email` stellt eine Nachricht aus der eigenen Absenderdomain des Dienstes in die Versandwarteschlange, nachdem ein Bearbeiter den Vertretungsweg für diesen Empfänger belegt hat. Der Worker akzeptiert ausschließlich den gespeicherten Katalogempfänger und die dokumentierten Identifikatoren. Formulare und explizit persönliche Verfahren umgehen diese Prüfung nicht.
- `submitted` erfasst einen erfolgten Eingang der Einreichung beim offiziell genutzten Kanal. Das Ergebnis einer Anfrage wird weiterhin separat mit einem Brokerbeleg festgehalten.
- `needs-person` gibt den Vorgang in die Dienstprüfung zurück. Der Betreiber kann den Fall erneut übernehmen, um einen zulässigen Vertretungsweg zu klären.
- `unclear` hält einen unklaren Einreichungsversuch zur Prüfung fest. `return` gibt einen noch nicht eingereichten Vorgang zurück.

Betreute Vorgänge durchlaufen denselben Kalender. Für eine bereits über einen geprüften E-Mail-Weg versandte Anfrage kann der Dienst dieselbe freigegebene Route automatisch zum Nachfassen nutzen. Ungetestete Portalstrecken benötigen weiterhin die Bearbeitung über den offiziellen Kanal. Der lokale Stand enthält keine Produktionsanbindung oder reale Brokerbelege.

Für einen betreuten `office`-Weg kann der Dienst nach Prüfung der Annahme der Vollmacht `autoSubmit: "email"` und `acceptsOnlineMandate: true` in der Freigabeliste hinterlegen. Der Kalender übernimmt dann unbearbeitete Vorgänge im selben Konto und mit derselben Vollmacht. Bereits übernommene oder eingereichte Vorgänge bleiben beim ursprünglichen Bearbeitungsschritt. Die automatische Einreichung verwendet die belegte Adresse und nur Name und zugehörige E-Mail-Adresse, soweit der Anbieter sie zur Zuordnung braucht. Fälle mit zusätzlichen Identitätsdaten oder ausdrücklich persönlicher Einreichung bleiben beim Dienst. Eine zurückgezogene automatische Freigabe hält den Versand an. Wird dieselbe Route wieder freigegeben, läuft eine zurückgehaltene, noch nicht abgesandte Nachricht mit derselben Versandreferenz weiter.

Für Kalifornien ist dieser Weg für veröffentlichte E-Mail-Verfahren mit Vertretung vorgesehen. Deeplead, Findymail und lemlist sind dafür im Katalog vorbereitet. Die Anträge beziehen sich auf das kalifornische Löschrecht. Broker können weiterhin eine zusätzliche Identitätsprüfung verlangen. Die produktive Prüfung der Vollmacht und die Freigabe je Anbieter stehen aus. [Deeplead zur Vertretung und Löschung](https://www.deeplead.io/info/privacy-policy) · [Findymail zu Anträgen in Vertretung](https://www.findymail.com/ccpa/) · [lemlist zur People Database](https://www.lemlist.com/legal/privacy-policy)

## Kompatibilität für bestehende Gmail-Profile

Für bestehende Verbindungen bestätigt Google die im Profil angegebene Gmail- oder Google-Workspace-Adresse. Neue Schutzprofile nutzen den Versand durch den Dienst oder den lokalen Testbetrieb. Danach versendet der Worker die beauftragten E-Mails über dieses Postfach. Der Dienst fordert `openid`, `email` und `https://www.googleapis.com/auth/gmail.send` an. Absender ist die verbundene Adresse. Posteingang, Kontakte und bestehende Nachrichten werden dabei nicht gelesen. [Gmail-Berechtigungen](https://developers.google.com/workspace/gmail/api/auth/scopes)

Der Versand ist auf acht recherchierte Wege begrenzt. Auswahl und Voraussetzungen stehen in `data/personal-routes.json`. Ausschlaggebend ist ein veröffentlichter direkter E-Mail-Kanal für die eigene Person und die Zuordnung zur bestätigten Adresse. Die App übermittelt den Namen nur dort, wo er für die gewählte Route vorgesehen ist. Adressen, Ausweise, Geburtsdaten, Telefon und Anhänge sind in diesem Adapter ausgeschlossen. Weitere beauftragte Anbieter erhalten vorbereitete Fälle zur betreuten Bearbeitung.

Für einen lokalen Test mit einem eigenen Google-Cloud-Projekt Gmail API aktivieren und einen OAuth-Web-Client anlegen. Den genauen Loopback-Redirect eintragen, standardmäßig `http://127.0.0.1:4387/api/gmail/callback`. In der lokalen Laufzeit `PRIVACY_GOOGLE_CLIENT_ID`, `PRIVACY_GOOGLE_CLIENT_SECRET` und `PRIVACY_GOOGLE_REDIRECT` setzen. Das Dashboard unter demselben lokalen Host und Port öffnen. Der Autorisierungscode wird mit PKCE an die Sitzung gebunden. Die Zugangstoken bleiben verschlüsselt auf dem Gerät. Externe Google-Test-Apps können ihre Erneuerungstoken nach sieben Tagen verlieren. Für einen zuverlässigen Betrieb über zwei oder drei Monate ist ein dafür freigegebener Google-OAuth-Client erforderlich. [Google OAuth für Server](https://developers.google.com/identity/protocols/oauth2/web-server) · [Gültigkeit von Google-Tokens](https://developers.google.com/identity/protocols/oauth2)

Der Worker prüft die gespeicherte Route vor jeder Sendung. Ein Wechsel der Anbieteradresse oder der benötigten Kennungen sperrt den automatischen Versand für diesen Auftrag. Bei einem unklaren Gmail-Sendeversuch bleibt der Fall zur Prüfung markiert, damit derselbe Auftrag nach einem Timeout oder Neustart nicht erneut versendet wird. „Versandt“ bedeutet, dass Gmail den Versuch angenommen hat. Die Verbindung kann im Profil mit Widerruf des Tokens bei Google getrennt werden. Widerruf des Schutzauftrags oder Löschen des Arbeitsbereichs sperrt neue Sendungen und entfernt die lokal gespeicherten Zugangstoken. Kontofreigaben lassen sich zusätzlich im Google-Konto verwalten. [Google-Kontofreigaben](https://myaccount.google.com/connections)

## Umfang und Betriebsgrenzen

Der Katalog enthält 138 recherchierte Anbieter und für jeden der 27 EU-Mitgliedstaaten mindestens einen Anbieter mit ausdrücklicher Länderzuordnung. Weitere belegte Verfahren sind unter anderem für Großbritannien, die Schweiz, Kanada und die USA hinterlegt. Bei persönlich vorgesehenen Formularen bleibt der Fall beim Dienst, bis ein zulässiger Vertretungsweg vorliegt. Für die tatsächliche Marktabdeckung und die Annahmequoten je Broker fehlen noch Messdaten. Unter „Weitere Löschwege“ stehen die offiziellen Verfahren für Suchtreffer bei Google und Bing. Diese Formulare erfordern Angaben zum konkreten Suchtreffer. [Google-Suche](https://support.google.com/websearch/answer/11080680?hl=de) · [Microsoft-Datenschutz](https://www.microsoft.com/de-de/privacy/privacy-support-requests)

Die jüngste Erweiterung umfasst zehn zusätzliche Anbieter in den Niederlanden, Belgien, Luxemburg, Schweden, Italien, Spanien und Portugal. Bei Bancomail ist der dauerhafte Ausschluss nach Widerspruch oder Löschung öffentlich beschrieben. GraydonCreditsafe unterscheidet den Marketingausschluss von anderen Verarbeitungen wie Wirtschaftsauskünften. Die zehn Wege sind zur betreuten Prüfung hinterlegt. Eine spätere automatische Einreichung setzt einen belegten Vertretungsweg und eine Versandfreigabe voraus. [Bancomail](https://www.bancomail.it/database/faq/) · [GraydonCreditsafe](https://www.creditsafe.com/nl/nl/meer/support/uw-onderneming-uw-privacy.html) · [Schwedische Datenschutzaufsicht](https://www.imy.se/nyheter/soktjanster-behandlar-personuppgifter-pa-otillatet-satt)

Für die neu aufgenommenen nationalen Wirtschaftsauskunfts- und Registerdienste ist der belegte Kontaktweg im Katalog hinterlegt. Eine Freigabe zur betreuten Einreichung wird je Empfänger erteilt. Der Dienst klärt die Vertretung und gegebenenfalls den Umgang mit Register- und Zahlungsdaten. Das Katalogverzeichnis von Delistd dient als zusätzliche Recherchequelle. Die Einträge basieren auf den angegebenen Originalquellen. [Delistd-Katalog](https://delistd.dev/brokers/) · [Datenanfragen.de](https://github.com/datenanfragen/data)

Die Auslieferung ist für einen privaten lokalen Arbeitsbereich entworfen. Prozess- und Datenbankzugriff setzen einen vertrauenswürdigen Betriebssystembenutzer voraus. Öffentliches Hosting, Hochverfügbarkeit, verwaltete Schlüsselrotation, produktive Mailbox-Integration und ein geprüfter länderübergreifender Betriebsprozess gehören zur nächsten Ausbaustufe. Die Produktanalyse beschreibt die dafür erforderlichen Entscheidungen.

## Gestaltung

Tintenblau, Schiefer und Kornblumenblau bilden die Palette. Die eckige Form des Vergissmeinnichts taucht im Logo, in der Schutzgrafik, im segmentierten Fortschrittsbalken und im Stufendiagramm auf. Kennzahlen, Navigation, Filter, Status und Dialoge verwenden dieselbe Icon-Familie auf einem 16-Pixel-Raster. Die Schrift DM Sans wird lokal ausgeliefert. Die Lizenz liegt neben der Schriftdatei.

Kleine Pixelmotive wie Briefschwalbe, Briefkasten und Blütenschlüssel begleiten die Übersicht, die aktuellen Anfragen und die Kontoansichten. Im Hintergrund und an ausgewählten Karten ergänzen locker verteilte Pixelblüten die Gestaltung. Das Blütenzeichen liegt unter `public/assets/mark.svg`. Das Motiv `public/assets/vergissmeinnicht.webp` entstand mit dem eingebauten ImageGen.

<details>
<summary>Bildprompt</summary>

> Create the final decorative illustration for a premium privacy dashboard, original 16-bit pixel art of a blue forget-me-not sprig (Myosotis). Wide image, strict visibly chunky pixels all aligned to a single low-resolution 128 x 80 grid and nearest-neighbor enlarged, clean hard square edges. The right 65% contains an elegant sprig leaning in from the bottom right, with three clearly legible five-petaled flowers and two tiny buds, elegantly curved through stepped segments. One flower larger at about x=72%, y=41%, pair of smaller ones around it. Five cornflower blue petals each with a small warm pale gold center. Restrained palette of ice blue, cornflower #77A6FF, deep cobalt shading, and muted slate-teal stems. Overall background a completely FLAT, solid midnight navy #10223E, including all the left side and edges, zero gradient or lighting on background. A few tasteful occasional isolated blue pixels near the sprig, clean open negative space. Large motif and medium-coarse, individually resolved pixels. Quiet precision, evocative botanical silhouette, editorial design, would work as an exclusive Swiss design privacy app. Top and bottom margins. No frames, no card, no border, no UI, no lettering, no typography, no logo. No photographic effects, no anti-aliasing, no characters, no glow, no 3D blocks, no marble, no maze, no circles.

</details>
