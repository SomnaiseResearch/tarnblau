# Technische Freigabe für den Produktionsbetrieb

## Lokal geprüft

- Die Konfiguration des [zentralen Compose-Stacks](../compose.production.yaml) ist für den Standardstart und alle Zusatzprofile syntaktisch gültig. Die [Compose-Datei für getrennte Versandworker](../compose.broker-worker.yaml) wurde ebenfalls geprüft.
- Der [isolierte Produktions-Smoke-Test](smoke-production.sh) startete API, Kalenderdienst, Konto-Mail und Dispatch mit Docker Engine 29.1.3 und Node.js 24.23.0. Beide HTTP-Dienste waren am lokalen Host erreichbar. Die Demo war gesperrt, der Profilzugriff ohne Sitzung wurde abgewiesen, und der authentifizierte Dispatch-Worker fand keine Aufträge. Auf dem frischen Volume blieben Profile, Fälle und Jobs leer.
- Das getrennte Worker-Image lief unprivilegiert. Die Rollenprüfung mit Test-Secrets funktionierte bei abgeschaltetem Netzwerk und ohne Datenbank. Alle 21 ausgewählten Tests für Sicherung und Restore, Ablaufbereinigung, Stapelverarbeitung, Warteschlangenstatus und Rollenprüfung bestanden im Anwendungsimage. Für die Prüfungen kamen ausschließlich Testdaten zum Einsatz. Der Smoke-Test löst keine Mailzustellung aus.

## Rollenkonfiguration prüfen

Die Container prüfen beim Start ihre eigene Konfiguration für `api`, `scheduler`, `account-mail`, `dispatch-api`, `broker-replies`, `drp` oder `broker-worker`. Führe für eine Vorabprüfung denselben Launcher mit `--check` und den vorgesehenen Mounts, Dateirechten und Zugangsdaten aus. Er prüft die Rolle und beendet sich vor dem Dienststart. Das erste Beispiel setzt ein bereits gebautes Anwendungsimage voraus.

```sh
docker compose -f compose.production.yaml config --quiet
docker compose -f compose.production.yaml run --rm --no-deps api node services/container-start.ts api --check
node services/production-check.ts --role broker-worker --json
```

Exitcode `0` steht für eine gültige lokale Konfiguration, `1` für einen Konfigurationsfehler und `2` für einen ungültigen Aufruf. Das eigenständige CLI nimmt die aufgelöste Prozessumgebung entgegen. Seine Option `central` prüft eine gemeinsame Prozessumgebung. Für den Containerbetrieb ist der Rollen-Launcher maßgeblich. Eine gültige Konfiguration bestätigt ausschließlich die lokal prüfbaren Voraussetzungen. [Betriebsanleitung](PRODUCTION.md)

## Zielserver und Versandwege

- Vor der Freigabe Docker-Version, gemappte UID, Volume-Rechte und Zugriff auf jede rollenbezogene Secret-Datei mit den tatsächlichen Diensten prüfen. Der Dienstnutzer braucht den Datenordner im Modus `0700` und bei einem vorhandenen Bestand das Paar aus Datenbank und zugehörigem Laufzeitschlüssel. Datenvolume und Sicherungsziele verschlüsseln und den administrativen Zugriff begrenzen. Der Laufzeitschlüssel liegt beim SQLite-Bestand auf demselben Volume. [Produktionsbetrieb](PRODUCTION.md) · [Daten- und Vertrauensgrenzen](../docs/security-audit.md)
- Von außerhalb des Servers den öffentlichen TLS-Endpunkt, Host-Weitergabe, sichere Sitzungscookies und die Zugriffssperren prüfen. Die Health-Routen und Host-Ports bleiben intern. Falls Dispatch aktiv ist, den privaten TLS-Endpunkt von einem vorgesehenen Worker aus prüfen. Der private Proxy reicht die Header `X-Dispatch-Worker` und `Authorization` an Dispatch weiter. Proxy-Protokolle auf den erforderlichen Umfang beschränken und insbesondere Cookies, personenbezogene Anfragekörper und vollständige Rückrufparameter auslassen. [Produktionsbetrieb](PRODUCTION.md) · [Freigabe der Betriebsdaten](../docs/launch-legal.md)
- Mit eigenen Testadressen die Konto-E-Mail, die Absenderauthentifizierung, Zustellung und Fehlerbehandlung beim eingerichteten Provider prüfen. Pro aktivem Broker-Kanal eine kontrollierte Testzustellung und den Rückweg bis zum belegten Fallstatus nachweisen. Beim Antwortimport und DRP gültige sowie zurückgewiesene Signaturen und den Umgang mit mehrfach gelieferten Ereignissen nachweisen. Die Systemuhr synchronisieren. Anbieter-Kanäle erst nach Prüfung des konkreten Versandwegs freigeben. [Produktionsbetrieb](PRODUCTION.md)

## Datenbetrieb und Kapazität

- SQLite mit WAL liegt auf einem lokalen Volume eines zentralen Hosts. SQLite lässt jeweils einen Schreiber zu. Getrennte Broker-Worker können mit eigener Kennung und eigenem Token auf mehreren Hosts laufen und erhalten ausschließlich Versandaufträge über Dispatch. Mehrere Worker erhöhen die mögliche Versandparallelität. Das zentrale Datenvolume, der Dispatcher und die Providerkontingente bestimmen den Durchsatz. [Produktionsbetrieb](PRODUCTION.md)
- Den erwarteten Spitzenbetrieb auf dem Zielserver mit isolierten Daten abbilden. Dabei fällige Schutzläufe und parallele Konto-, Versand- und Antwortverarbeitung abdecken. Für die Freigabe Grenzwerte und Alarme für älteste fällige Aufträge, abgelaufene Arbeitsreservierungen, fehlende Heartbeats, DB-Schreibwartezeit, Providerdrosselung und freien Platz für Datenbank und WAL festlegen. Der Warteschlangenstatus liefert aggregierte Anzahlen und Alterswerte. [Warteschlangenstatus](queue-status.md)

## Aufbewahrung und Wiederanlauf

- Der Kalenderdienst bereinigt befristete technische Daten. Mit einer festgelegten Frist entfernt er zudem lokale Nachrichtentexte und doppelte Anlagen aus bestätigten Broker-Sendungen. Technische Belege, Zuordnungsschlüssel und für Nachfragen benötigte individuelle Anlagen bleiben verfügbar. Vollmachten, Fallbelege, ungeklärte Sendungen, Backups, Provider-Kopien und Betriebsprotokolle brauchen eigene Fristen und geprüfte Löschabläufe. [Betriebsanleitung](PRODUCTION.md) · [Aufbewahrungsbefund](../docs/security-audit.md#mittel--aufbewahrung-aktiver-und-widerrufener-bestände-braucht-regeln)
- Das SQLite-Online-Backup mit getrennt verwaltetem Archivschlüssel regelmäßig ausführen. Die verschlüsselten Archive außerhalb des Datenvolumes aufbewahren. Backup-Alter und Vollständigkeit überwachen. Den Datenstand zum Sicherungszeitpunkt separat dokumentieren, da das Archivformat ihn nicht verifiziert. Auf dem Zielsystem eine isolierte Wiederherstellung einschließlich Integrität, Schlüsselzuordnung und Ergebnissen von `inspect` erproben sowie tolerierbaren Datenverlust und Wiederanlaufzeit festhalten. [Sicherung und Wiederherstellung](backup.md)
- Wiederhergestellte Daten bleiben in Quarantäne. Vor einem produktiven Wiederanlauf aus einem Archiv fehlen ein Freigabeweg und der Abgleich seit der Sicherung gelöschter Konten, widerrufener Mandate, geänderter Zugriffe und bereits erfolgter Übermittlungen mit unabhängigen Nachweisen. Die isolierte Bestandsprüfung ist verfügbar. Für einen Ausfall ohne verlässlichen Abgleich ist der Betrieb mit einer neuen Instanz und neu bestätigten Daten und Mandaten zu planen. [Wiederanlauf nach einem Ausfall](backup.md#wiederanlauf-nach-einem-ausfall)
