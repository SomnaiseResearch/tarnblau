# Sicherheitsprüfung von Vergissmich

Stand 5. Dezember 2026. Statische Prüfung des Anwendungscodes und der im Repository beschriebenen Betriebswege. Der Umfang umfasst Browser-API, Konto- und Familienrechte, Sitzungswechsel, Versandfreigabe, Rückmeldungen, Laufzeitdaten und Backup. Die ausgeführten Tests verwenden fiktive Daten und die vorhandenen Testadapter. Für die spätere Betriebsprüfung bleiben Reverse-Proxy, DNS, Serverrechte, tatsächlich eingerichtete Providerkonten und die Wiederherstellung auf der Zielumgebung relevant.

## Priorisierte Befunde

### Behoben · Passwortbestätigung für neue Wiederherstellungscodes

Die Ausgabe eines Wiederherstellungscodes für ein Konto verlangt jetzt das aktuelle Passwort. Vor der Passwortprüfung greift ein eigenes Limit pro Konto. Nach der Prüfung überprüft die Ausgabe-Transaktion die aktive Sitzung, den Arbeitsbereich und den unveränderten Passwort-Prüfwert. Der neue Code ersetzt den bisherigen. Der Dienst speichert den Hash und verbraucht den Code beim Zurücksetzen des Passworts. [API](../services/api.js) · [Codeausstellung](../services/recovery.js#L7) · [Kontowiederherstellung](../services/accounts.js)

Eine Ausgabe scheitert bei fehlendem oder falschem Passwort sowie bei einer während der Prüfung abgelaufenen Sitzung. Der lokale Gastbereich verwendet sein eigenes Wiederherstellungsverfahren. Eine zusätzliche Kontobenachrichtigung über eine Neuausstellung bleibt als Betriebsmaßnahme möglich. [Regression](../test/accounts.test.js)

### Hoch · Ein Restore setzt auch Sitzungen, Widerrufe und Versandstände zurück

Das Backup stellt einen vollständigen SQLite-Stand samt passendem Laufzeitschlüssel wieder her. Damit kommen aus dem Sicherungszeitpunkt auch die damals gültigen Sitzungen, Wiederherstellungscodes, Einladungen und Versandaufträge zurück. Löschungen, Widerrufe oder Zustellungen, die erst nach der Sicherung erfolgt sind, brauchen einen zusätzlichen Abgleich. Der Restore-Befehl legt dazu ein neues Laufzeitverzeichnis an. Die weitere Isolation und der Abgleich liegen beim Betrieb. [Backup und Restore](../services/backup.js#L264) · [Betriebsanleitung](../deploy/backup.md) · [Lösch- und Aufbewahrungskriterien](launch-legal.md)

Wiederhergestellte Bestände zuerst ohne öffentliche API, Mailzugang und Worker prüfen. Vor Wiederinbetriebnahme alte Sitzungen und Einmalnachweise ungültig machen, gelöschte oder widerrufene Bestände abgleichen und offene Sendungen bis zur Belegklärung zurückhalten. Den Ablauf mit einer synthetischen Sicherung und getrennten Testzugängen üben. Das Verfahren braucht eine verantwortliche Person und einen nachvollziehbaren Freigabestand.

### Behoben · Sitzungsprüfung bei Profil-Reset und Vollmacht

Die API prüft die Sitzung vor der Verarbeitung und erneut nach dem Lesen des POST-Inhalts. Familienoperationen, das Bestätigen einer verknüpften E-Mail, der automatische Start und der Profil-Reset prüfen sie zusätzlich in ihrer Schreibtransaktion. Das gilt auch nach der asynchronen PDF-Erstellung bei der Einrichtung und bei nachgeholten Vollmachten. Nach einem Profil-Reset lädt die API die neue Zuordnung, bevor sie den Familienstatus liefert. [API](../services/api.js) · [Konten](../services/accounts.js) · [Vollmacht und Profileinrichtung](../services/flow.js) · [Familienaktionen](../services/family.js)

Für getrennte API-Prozesse bilden die SQLite-Schreibtransaktionen die maßgebliche Grenze. Ein gezielter Test prüft die aktive Sitzung und die Bindung an den neuen Arbeitsbereich nach dem Reset. [Konto-Tests](../test/accounts.test.js)

### Behoben · Absenderabgleich bei nachträglichen Fallbelegen

Der Mail-Webhook prüft seine Signatur, Aktualität und Ereignis-ID. Ein neuer Provider-Beleg nach einem Worker-Ausfall muss zur Versandreferenz, zum exakten Empfänger und zum gespeicherten Absender passen. Der automatische Antwortimport prüft Absender, Zieladresse, Thread, DKIM und DMARC und bindet bestätigte Ergebnisse an die passende Runde. [Webhook](../services/inbound.js) · [Antwortprüfung](../services/broker-replies.js) · [Getrennte Zugänge](../deploy/PRODUCTION.md)

Der Worker prüft die Antwort-ID vor dem HTTP-Abruf mit derselben Regel wie beim Einreihen. Beim Anschluss des Providers wird der Webhook auf den vorgesehenen Versandkontext begrenzt. [Antwort-ID](../services/broker-reply-queue.js) · [Abruf](../services/broker-replies.js)

### Mittel · Betreute Vorgänge und Betriebsprotokolle bergen eigene Datenrisiken

Zugriffsprotokolle liegen in der Verantwortung des Proxys oder Hostings. Fallereignisse liegen verschlüsselt in SQLite. Die Betreiber-CLI für eine betreute Einreichung schreibt die ausgewählten Identifikatoren, die Vollmacht und einen Bearbeitungscode auf die Standardausgabe. Der Pilot-Codegenerator gibt ebenfalls nutzbare Einmalcodes aus. Beim Aufruf aus Automatisierung, Terminalmitschnitt oder einem externen Fehlerdienst kann diese Ausgabe zusätzlich gespeichert werden. Bei externen Portalen gilt der Zugriffsschutz des Portals auch für bereits übermittelte Daten. [Fallprotokoll](../services/store.js#L268) · [Bearbeitungs-CLI](../services/office-task.js) · [Bearbeitungsdaten](../services/office.js#L96) · [Pilotfreigaben](../services/pilot-code.js)

Die Ausgabe ausschließlich in einer geschützten Bedienoberfläche oder Sitzung anzeigen und getrennte, nachvollziehbare Bedienerrollen verwenden. Für externe Portale die laufende Freigabe und den aktuellen Datensatz unmittelbar vor Einreichung prüfen. Der Proxy soll Pfad, Status und Dauer protokollieren können, während Cookies, Autorisierungsheader, vollständige Query-Strings und Inhalte ausgeschlossen bleiben. Für Sicherheitsereignisse eine begrenzte Aufbewahrung gesondert definieren. [Vorgesehene Betriebsprüfung](launch-legal.md)

### Mittel · Aufbewahrung aktiver und widerrufener Bestände braucht Regeln

Die Bereinigung deckt temporäre Zustände wie Sitzungen, Zugangslimits, Verifizierungen, OAuth-Anfragen und Familieneinladungen ab. Nach einem Widerruf bleiben im aktiven System je nach Vorgang gespeicherte Fälle, bestätigte Belege, Vollmacht und ältere Versanddaten verfügbar. Für diese fallbezogenen Bestände ist im Scheduler keine zeitgesteuerte Bereinigung hinterlegt. Bei der Dateisicherung ist die Verschlüsselung des Archivs implementiert. Die Aufbewahrungsfrist und die Rotation von Archiven hängen vom Betrieb ab. [Bereinigung](../services/retention.js) · [Widerruf](../services/flow.js) · [Sicherung](../deploy/backup.md)

Eine begründete Frist je Datenart und Aufgabe festlegen. Nach ihrem Ende alte Versandtexte, Vollmachten, Zuordnungsdaten und externe Antwortreferenzen gezielt minimieren. Lebensdauer und Zweck von Fallbeleg, aktueller Profilangabe und technischer Zustellreferenz getrennt bestimmen. Löschung, Backup-Rotation und Speicherfristen beim E-Mail-Anbieter gehören zusammen in die Betriebsprüfung.

### Mittel · Größe von Familieneinladungen und Antwortdaten begrenzen

Der Manager kann vor Ablauf neue Einladungen anlegen, ohne dass hierfür ein Kontingent pro Gruppe vorgesehen ist. Die Familienansicht liest alle aktiven Einladungen und wird auch über den allgemeinen Status des Kontos aufgebaut. So können einzelne große Gruppen zusätzliche Schreibzeit, Datenbankplatz und Antwortdaten beanspruchen. Der Einladungslink ist an die bestätigte E-Mail-Adresse gebunden, einmalig und befristet. E-Mails werden für diese Einladungen vom Dienst nicht automatisch verschickt. [Einladungen](../services/family.js#L133) · [Familienansicht](../services/family.js#L73) · [Status-API](../services/api.js)

Die Zahl gleichzeitig ausstehender Einladungen sowie deren Erstellung pro Konto begrenzen und die Liste bei größerem Umfang in Abschnitte aufteilen. Ablauf und Widerruf sollen die Kapazität automatisch freigeben. Geteilte Inhalte bleiben auf die freiwillige Statuszusammenfassung für die zuständige Person beschränkt.

## Bestehende Schutzgrenzen

| Bereich | Geprüfte Eigenschaften |
| --- | --- |
| Konto und Familie | Profile, Falldetails und Exporte werden aus dem Arbeitsbereich der Sitzung aufgelöst. Die Familienmitgliedschaft ist kontogebunden. Der Manager kann Einladungen und Mitgliedschaften verwalten. Die Freigabe des Schutzstands liegt beim jeweiligen Mitglied. Die Familienantwort enthält Rollen, zuständige E-Mail-Adressen und freiwillig freigegebene Fallzahlen. |
| Browser und API | Der Standalone-Dienst bindet an Loopback. Docker veröffentlicht die API nur auf dem Host-Loopback. Die API prüft Host und Browser-Origin und setzt Content-Security-Policy, `no-store`, `no-referrer` sowie HSTS für die öffentliche Herkunft. Öffentliche Konto-Cookies verwenden `Secure`, `HttpOnly`, `SameSite=Strict` und den `__Host-`-Präfix. Signierte Provider- und Partnerereignisse haben eigene Prüfungen. Im Produktionsmodus sind Test- und Gmail-Wege deaktiviert. |
| Versand | Eine eigene Worker-Kennung und ein Worker-Token begrenzen den Zugriff auf Dispatcher-Aufträge. Reservierung und erneute Freigabe sind getrennt. Profilumfang, konkrete Route, Vollmacht und Frist werden vor der Freigabe erneut bewertet. Der ausgelagerte Worker braucht kein SQLite-Volume. Bestätigte Zustellungen und fachliche Löschbestätigungen bleiben getrennte Status. Bereits an den Versandworker oder Provider übergebene Inhalte können nachträglich nur über den jeweiligen belegten Verfahrensweg behandelt werden. |
| Speicherung | AES-GCM schützt Profilinhalte, Versandtexte, Vollmachten und Fallnotizen. Technische Kennungen und Statusinformationen bleiben in SQLite abfragbar. Laufzeitschlüssel und Datenbank liegen auf demselben zentralen Volume. Zugriff auf beides ermöglicht die Entschlüsselung. Der Verschlüsselungsschutz setzt damit restriktiven Volume- und Backup-Zugriff voraus. |

Die Produktionsprüfung sichert die lokale Rollenkonfiguration. Die öffentliche Proxy-Konfiguration muss den konfigurierten HTTPS-Host eindeutig weiterreichen und Loopback sowie Dispatcher im vorgesehenen Netz halten. Der erwartete öffentliche Host löst in der API HTTPS-Cookies und HSTS aus. Vor der Freigabe sind Session-Cookies, Cache-Header, erlaubte Endpunkte und die Beschränkung der internen Health-Routen am tatsächlichen Proxy zu prüfen. [API](../services/api.js) · [Produktionsbetrieb](../deploy/PRODUCTION.md)

## Betrieb und Skalierung

SQLite mit WAL ermöglicht mehrere lokale Prozesse. Schreibzugriffe laufen jeweils seriell über den zentralen Datenbestand. Deshalb bleiben API, Kalender, Partnerverarbeitung, Antwortimport und Dispatch auf einen lokalen Volume-Host ausgerichtet. Weitere Broker-Worker können getrennt laufen. Queue-Alter, abgelaufene Reservierungen, fehlgeschlagene Belegzuordnungen und SQLite-Wartezeiten sind sinnvolle Betriebskennzahlen. Für eine spätere Mehrhost-Datenhaltung müssen Transaktionsgrenzen, idempotente Referenzen, Mandatsprüfungen, Löschregeln und Belegzuordnung in der Zielarchitektur erneut abgesichert werden. [SQLite-Initialisierung](../services/store.js) · [Dispatcher](../services/dispatch-api.js) · [Warteschlangenstatus](../deploy/queue-status.md)

## Regression und Freigabe

- Die lokalen Tests für sensible Kontoaktionen prüfen Wiederherstellung mit aktuellem Passwort, Ablauf der Sitzung während der Passwortprüfung, den Gastweg und den Profil-Reset. Die Familien-, Ablauf-, Datensicherungs- und Produktionsprüfungen decken die angrenzenden Verfahren ab.
- Die Produktionsabhängigkeiten wurden am 5. Dezember 2026 mit `npm audit --omit=dev` geprüft. Zum Prüfzeitpunkt meldete npm keine bekannten Schwachstellen. Der Docker-Starttest prüft vier gesunde zentrale Dienste, ein leeres Volume, eine gesperrte Demo und einen leeren Versandauftrag. [Docker-Starttest](../deploy/smoke-production.sh)
- Die vorhandenen Konto-, HTTP- und Dispatch-Suiten vor einer Betriebsfreigabe in einer Umgebung mit lokalem Loopback ausführen. Die Prüfungen sollen eigene und fremde Profile, verifizierte Konten und Einladungsrollen, die erneute Versandfreigabe bei geänderten Profilangaben sowie die Zuordnung verspäteter Zustellbelege abdecken. [Konten](../test/accounts.test.js) · [Familie](../test/family.test.js) · [HTTP](../test/http.test.js) · [Dispatch](../test/dispatch.test.js)
- Wiederherstellung mit einer synthetischen Sicherung prüfen. Ein nach der Sicherung widerrufener Auftrag bleibt nach dem Abgleich gestoppt. Alte Sitzungen und Einmalnachweise werden bei Wiederinbetriebnahme abgelehnt. Die Operator- und Proxy-Protokolle sollen frei von Fallinhalten und Geheimnissen bleiben. [Backup-Tests](../test/backup.test.js) · [Betriebsanleitung](../deploy/backup.md)
