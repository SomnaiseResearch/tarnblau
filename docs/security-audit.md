# Sicherheitsprüfung von Vergissmich

Stand 5. Dezember 2026. Statische Prüfung des Anwendungscodes und der im Repository beschriebenen Betriebswege. Der Umfang umfasst Browser-API, Konto- und Familienrechte, Sitzungswechsel, Versandfreigabe, Rückmeldungen, Laufzeitdaten und Backup. Die ausgeführten Tests verwenden fiktive Daten und die vorhandenen Testadapter. Für die spätere Betriebsprüfung bleiben Reverse-Proxy, DNS, Serverrechte, tatsächlich eingerichtete Providerkonten und die Wiederherstellung auf der Zielumgebung relevant.

## Priorisierte Befunde

### Behoben · Passwortbestätigung für neue Wiederherstellungscodes

Die Ausgabe eines Wiederherstellungscodes für ein Konto verlangt jetzt das aktuelle Passwort. Vor der Passwortprüfung greift ein eigenes Limit pro Konto. Nach der Prüfung überprüft die Ausgabe-Transaktion die aktive Sitzung, den Arbeitsbereich und den unveränderten Passwort-Prüfwert. Der neue Code ersetzt den bisherigen. Der Dienst speichert den Hash und verbraucht den Code beim Zurücksetzen des Passworts. [API](../services/api.ts) · [Codeausstellung](../services/recovery.ts#L7) · [Kontowiederherstellung](../services/accounts.ts)

Eine Ausgabe scheitert bei fehlendem oder falschem Passwort sowie bei einer während der Prüfung abgelaufenen Sitzung. Der lokale Gastbereich verwendet sein eigenes Wiederherstellungsverfahren. Eine zusätzliche Kontobenachrichtigung über eine Neuausstellung bleibt als Betriebsmaßnahme möglich. [Regression](../test/accounts.test.ts)

### Startquarantäne umgesetzt · Abgleich vor Wiederanlauf offen

Eine Wiederherstellung verwirft unsichere Altzugänge und setzt in der neuen Datenbank eine Startquarantäne. API und Worker prüfen sie vor dem Laden des Bestands. Die Fallakten, Versandbelege und externen Vorgangsreferenzen bleiben für den Offline-Abgleich erhalten. Seit dem Sicherungszeitpunkt erfolgte Löschungen, Widerrufe und Zustellungen brauchen belegte aktuelle Informationen. [Wiederherstellung](../services/backup.ts) · [Laufzeitsperre](../services/restore-guard.ts) · [Betriebsanleitung](../deploy/backup.md)

Der Offline-Befehl `inspect` prüft die Integrität und gibt aggregierte Bestandszahlen aus. Ein späterer Wiederanlauf braucht eine unabhängige Quelle für die betroffenen Daten und einen gesonderten Freigabeweg. Sobald der Beleg zum aktuellen Stand fehlt, bleibt der alte Bestand gesperrt. [Prüfung mit synthetischem Backup](../test/backup.test.ts)

### Behoben · Sitzungsprüfung bei Profil-Reset und Vollmacht

Die API prüft die Sitzung vor der Verarbeitung und erneut nach dem Lesen des POST-Inhalts. Familienoperationen, das Bestätigen einer verknüpften E-Mail, der automatische Start und der Profil-Reset prüfen sie zusätzlich in ihrer Schreibtransaktion. Das gilt auch nach der asynchronen PDF-Erstellung bei der Einrichtung und bei nachgeholten Vollmachten. Nach einem Profil-Reset lädt die API die neue Zuordnung, bevor sie den Familienstatus liefert. [API](../services/api.ts) · [Konten](../services/accounts.ts) · [Vollmacht und Profileinrichtung](../services/flow.ts) · [Familienaktionen](../services/family.ts)

Für getrennte API-Prozesse bilden die SQLite-Schreibtransaktionen die maßgebliche Grenze. Ein gezielter Test prüft die aktive Sitzung und die Bindung an den neuen Arbeitsbereich nach dem Reset. [Konto-Tests](../test/accounts.test.ts)

### Behoben · Absenderabgleich bei nachträglichen Fallbelegen

Der Mail-Webhook prüft seine Signatur, Aktualität und Ereignis-ID. Ein neuer Provider-Beleg nach einem Worker-Ausfall muss zur Versandreferenz, zum exakten Empfänger und zum gespeicherten Absender passen. Der automatische Antwortimport prüft Absender, Zieladresse, Thread, DKIM und DMARC und bindet bestätigte Ergebnisse an die passende Runde. [Webhook](../services/inbound.ts) · [Antwortprüfung](../services/broker-replies.ts) · [Getrennte Zugänge](../deploy/PRODUCTION.md)

Der Worker prüft die Antwort-ID vor dem HTTP-Abruf mit derselben Regel wie beim Einreihen. Beim Anschluss des Providers wird der Webhook auf den vorgesehenen Versandkontext begrenzt. [Antwort-ID](../services/broker-reply-queue.ts) · [Abruf](../services/broker-replies.ts)

### Mittel · Betreute Vorgänge und Betriebsprotokolle bergen eigene Datenrisiken

Zugriffsprotokolle liegen in der Verantwortung des Proxys oder Hostings. Fallereignisse liegen verschlüsselt in SQLite. Die Betreiber-CLI für eine betreute Einreichung schreibt die ausgewählten Identifikatoren, die Vollmacht und einen Bearbeitungscode auf die Standardausgabe. Der Pilot-Codegenerator gibt ebenfalls nutzbare Einmalcodes aus. Beim Aufruf aus Automatisierung, Terminalmitschnitt oder einem externen Fehlerdienst kann diese Ausgabe zusätzlich gespeichert werden. Bei externen Portalen gilt der Zugriffsschutz des Portals auch für bereits übermittelte Daten. [Fallprotokoll](../services/store.ts#L268) · [Bearbeitungs-CLI](../services/office-task.ts) · [Bearbeitungsdaten](../services/office.ts#L96) · [Pilotfreigaben](../services/pilot-code.ts)

Die Ausgabe ausschließlich in einer geschützten Bedienoberfläche oder Sitzung anzeigen und getrennte, nachvollziehbare Bedienerrollen verwenden. Für externe Portale die laufende Freigabe und den aktuellen Datensatz unmittelbar vor Einreichung prüfen. Der Proxy soll Pfad, Status und Dauer protokollieren können, während Cookies, Autorisierungsheader, vollständige Query-Strings und Inhalte ausgeschlossen bleiben. Für Sicherheitsereignisse eine begrenzte Aufbewahrung gesondert definieren. [Vorgesehene Betriebsprüfung](launch-legal.md)

### Mittel · Aufbewahrung aktiver und widerrufener Bestände braucht Regeln

Die Bereinigung deckt temporäre Zustände wie Sitzungen, Zugangslimits, Verifizierungen, OAuth-Anfragen und Familieneinladungen ab. Nach Einrichtung einer Frist reduziert der Kalenderdienst lokale Kopien belegter Broker-Sendungen. Nachrichtentexte und doppelte Anlagen entfallen. Versandbelege, Zuordnungsschlüssel, der historische Kontaktweg und für Nachfragen benötigte individuelle Anlagen bleiben verfügbar. Fallakten, Vollmachten, ungeklärte Zustellungen und verschlüsselte Sicherungsarchive brauchen eigene Aufbewahrungsregeln. [Bereinigung](../services/retention.ts) · [Widerruf](../services/flow.ts) · [Sicherung](../deploy/backup.md)

Eine begründete Frist je Datenart und Aufgabe festlegen. Nach ihrem Ende alte Versandtexte, Vollmachten, Zuordnungsdaten und externe Antwortreferenzen gezielt minimieren. Lebensdauer und Zweck von Fallbeleg, aktueller Profilangabe und technischer Zustellreferenz getrennt bestimmen. Löschung, Backup-Rotation und Speicherfristen beim E-Mail-Anbieter gehören zusammen in die Betriebsprüfung.

### Behoben · Umfang und Freigabe von Familieneinladungen

Ein verifiziertes Verwaltungskonto kann bis zu zwölf gleichzeitig offene Links und Beitrittsanfragen halten. Zusätzlich begrenzt ein eigenes Zeitfenster die Erstellung. Die eingeladene Person teilt ihre verifizierte Konto-E-Mail erst beim bewusst ausgelösten Antrag mit der Verwaltung. Ein Link wird beim Antrag verbraucht. Freigabe und Ablauf werden vor der Mitgliedschaft serverseitig geprüft. Austritt und Entfernung ändern die getrennten Schutzaufträge nicht. [Familienablauf](../services/family.ts) · [Familientests](../test/family.test.ts)

## Bestehende Schutzgrenzen

| Bereich | Geprüfte Eigenschaften |
| --- | --- |
| Konto und Familie | Profile, Falldetails und Exporte werden aus dem Arbeitsbereich der Sitzung aufgelöst. Die Familienmitgliedschaft ist kontogebunden. Der Manager kann Einladungen und Mitgliedschaften verwalten. Die Freigabe des Schutzstands liegt beim jeweiligen Mitglied. Die Familienantwort enthält Rollen, zuständige E-Mail-Adressen und freiwillig freigegebene Fallzahlen. |
| Browser und API | Der Standalone-Dienst bindet an Loopback. Docker veröffentlicht die API nur auf dem Host-Loopback. Die API prüft Host und Browser-Origin und setzt Content-Security-Policy, `no-store`, `no-referrer` sowie HSTS für die öffentliche Herkunft. Öffentliche Konto-Cookies verwenden `Secure`, `HttpOnly`, `SameSite=Strict` und den `__Host-`-Präfix. Signierte Provider- und Partnerereignisse haben eigene Prüfungen. Im Produktionsmodus sind Test- und Gmail-Wege deaktiviert. |
| Versand | Eine eigene Worker-Kennung und ein Worker-Token begrenzen den Zugriff auf Dispatcher-Aufträge. Reservierung und erneute Freigabe sind getrennt. Profilumfang, konkrete Route, Vollmacht und Frist werden vor der Freigabe erneut bewertet. Der ausgelagerte Worker braucht kein SQLite-Volume. Bestätigte Zustellungen und fachliche Löschbestätigungen bleiben getrennte Status. Bereits an den Versandworker oder Provider übergebene Inhalte können nachträglich nur über den jeweiligen belegten Verfahrensweg behandelt werden. |
| Speicherung | AES-GCM schützt Profilinhalte, Versandtexte, Vollmachten und Fallnotizen. Technische Kennungen und Statusinformationen bleiben in SQLite abfragbar. Laufzeitschlüssel und Datenbank liegen auf demselben zentralen Volume. Zugriff auf beides ermöglicht die Entschlüsselung. Der Verschlüsselungsschutz setzt damit restriktiven Volume- und Backup-Zugriff voraus. |

Die Produktionsprüfung sichert die lokale Rollenkonfiguration. Die öffentliche Proxy-Konfiguration muss den konfigurierten HTTPS-Host eindeutig weiterreichen und Loopback sowie Dispatcher im vorgesehenen Netz halten. Der erwartete öffentliche Host löst in der API HTTPS-Cookies und HSTS aus. Vor der Freigabe sind Session-Cookies, Cache-Header, erlaubte Endpunkte und die Beschränkung der internen Health-Routen am tatsächlichen Proxy zu prüfen. [API](../services/api.ts) · [Produktionsbetrieb](../deploy/PRODUCTION.md)

## Betrieb und Skalierung

SQLite mit WAL ermöglicht mehrere lokale Prozesse. Schreibzugriffe laufen jeweils seriell über den zentralen Datenbestand. Deshalb bleiben API, Kalender, Partnerverarbeitung, Antwortimport und Dispatch auf einen lokalen Volume-Host ausgerichtet. Weitere Broker-Worker können getrennt laufen. Queue-Alter, abgelaufene Reservierungen, fehlgeschlagene Belegzuordnungen und SQLite-Wartezeiten sind sinnvolle Betriebskennzahlen. Für eine spätere Mehrhost-Datenhaltung müssen Transaktionsgrenzen, idempotente Referenzen, Mandatsprüfungen, Löschregeln und Belegzuordnung in der Zielarchitektur erneut abgesichert werden. [SQLite-Initialisierung](../services/store.ts) · [Dispatcher](../services/dispatch-api.ts) · [Warteschlangenstatus](../deploy/queue-status.md)

## Regression und Freigabe

- Die lokalen Tests für sensible Kontoaktionen prüfen Wiederherstellung mit aktuellem Passwort, Ablauf der Sitzung während der Passwortprüfung, den Gastweg und den Profil-Reset. Die Familien-, Ablauf-, Datensicherungs- und Produktionsprüfungen decken die angrenzenden Verfahren ab.
- Die Produktionsabhängigkeiten wurden am 5. Dezember 2026 mit `npm audit --omit=dev` geprüft. Zum Prüfzeitpunkt meldete npm keine bekannten Schwachstellen. Der Docker-Starttest prüft vier gesunde zentrale Dienste, ein leeres Volume, eine gesperrte Demo und einen leeren Versandauftrag. [Docker-Starttest](../deploy/smoke-production.sh)
- Die vorhandenen Konto-, HTTP- und Dispatch-Suiten vor einer Betriebsfreigabe in einer Umgebung mit lokalem Loopback ausführen. Die Prüfungen sollen eigene und fremde Profile, verifizierte Konten und Einladungsrollen, die erneute Versandfreigabe bei geänderten Profilangaben sowie die Zuordnung verspäteter Zustellbelege abdecken. [Konten](../test/accounts.test.ts) · [Familie](../test/family.test.ts) · [HTTP](../test/http.test.ts) · [Dispatch](../test/dispatch.test.ts)
- Die Restore-Regression prüft, dass alte Sitzungen und Einmalnachweise aus einer synthetischen Sicherung entfernt werden, der laufende Bestand unverändert bleibt und gesperrte Kopien bei allen datenbankgestützten Rollen abgewiesen werden. Für eine spätere Freigabe muss der Abgleich eines nachträglichen Widerrufs auf der Zielumgebung erprobt werden. [Backup-Tests](../test/backup.test.ts) · [Betriebsanleitung](../deploy/backup.md)
