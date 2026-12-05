# Containerbetrieb für Vergissmich

Der zentrale Stack startet API, Kalenderdienst und den Dienst für Konto-E-Mails. Die Profile `broker-mail`, `drp` und `broker-replies` ergänzen bei Bedarf Dispatch, geprüfte Partneranfragen und den automatisierten Eingang von Broker-Antworten. Der getrennte Broker-Worker läuft in einem eigenen Compose-Projekt. Die Docker-Dateien bauen die Images lokal und veröffentlichen keine Images.

## Voraussetzungen

- Docker Engine ab 28 und Docker Compose ab 2.24. Engine 28 hat die Einschränkung localhost-gebundener veröffentlichter Ports gegenüber anderen Rechnern im selben Layer-2-Netz korrigiert. [Docker zu Portfreigaben](https://docs.docker.com/engine/network/port-publishing) · [Docker zur Compose-Konfiguration von Umgebungsdateien](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/)
- Ein lokales Docker-Volume auf dem API-Host für SQLite mit WAL. Die zentralen Rollen teilen dieses Volume auf demselben Host. Der Datenordner `/var/lib/vergissmich/workspace` gehört im Image dem Node-Dienstnutzer und hat Modus `0700`. Bei einem neuen Volume übernimmt Docker den vorbereiteten Ordner. Eine übernommene Datenbank braucht ihren zugehörigen `workspace.key`. Für vorhandene Dateien Eigentümer und private Zugriffsrechte bei der Übernahme prüfen. Der Rollenstart prüft den Datenordner vor dem Öffnen. [Docker zu Dateiübernahme in Volumes](https://docs.docker.com/engine/storage/volumes/) · [Lokale Produktionsprüfung](readiness.md)
- Ein vorhandener TLS-Reverse-Proxy auf dem API-Host. Er reicht den öffentlichen Host an den API-Port auf `127.0.0.1:4387` weiter. Bei getrenntem Versand vermittelt eine zweite, nur für Worker erreichbare TLS-Adresse zum Dispatch-Port auf `127.0.0.1:4389`. Der Proxy erhält für Dispatch die Header `Authorization` und `X-Dispatch-Worker`. Die veröffentlichten Host-Ports können über `PRIVACY_API_HOST_PORT` und `PRIVACY_DISPATCH_HOST_PORT` geändert werden. Beide Bindings bleiben auf der Host-Loopback-Adresse.

## Konfiguration und Zugangsdaten

Die folgenden Pfade sind die Standardwerte. Umgebungsdateien liegen außerhalb des Projektbaums und gehören dem Betreiberkonto mit Modus `0600`. Der Node-Benutzer im Container muss die einzelnen Compose-Secrets lesen können. Bei wurzelbehaftetem Docker ohne Benutzer-Namensraum entspricht das normalerweise der Host-UID 1000. Bei Rootless Docker und eigenen Zuordnungen die tatsächlich gemappte UID verwenden. Secret-Dateien können Modus `0400` haben, wenn der Datei-Eigentümer die passende UID hat. Compose bindet lokale Datei-Secrets ein und ändert deren Host-Eigentümer und Dateimodus dabei nicht. [Docker zu Secrets in Compose](https://docs.docker.com/reference/compose-file/services/#secrets)

| Datei unter `/etc/vergissmich` | Rollen und Inhalt |
|---|---|
| `central.env` | Zentrale Rollen. `PRIVACY_PUBLIC_ORIGIN` mit der vorgesehenen HTTPS-Herkunft ohne Pfad und `PRIVACY_MANDATE_AGENT` mit dem Betreibernamen aus der Vollmacht. Falls für den Betrieb ausdrücklich eingerichtet, `PRIVACY_OFFICE_ENABLED=1`. |
| `scheduler.env` | Optional nur Kalenderdienst. `PRIVACY_MAIL_COPY_RETENTION_DAYS` legt die Aufbewahrung erfolgreicher Versandkopien als ganze Zahl von 1 bis 3650 Tagen fest. |
| `account.env` | API und Konto-Mail. `PRIVACY_ACCOUNT_FROM` mit der verifizierten Absenderadresse. |
| `secrets/account-resend.key` | Nur Konto-Mail. Dedizierter Resend-Schlüssel zur E-Mail-Bestätigung. Compose stellt ihn über `PRIVACY_ACCOUNT_RESEND_KEY_FILE` bereit. |
| `broker.env` | Optional für API, Kalender, Dispatch und Antwortworker. Bei aktiviertem Broker-Versand `PRIVACY_DISPATCH_ENABLED=1`, `PRIVACY_FROM` und `PRIVACY_REPLY_TO` oder `PRIVACY_INBOUND_DOMAIN`. |
| `dispatch.env` | Nur Dispatch. `PRIVACY_DISPATCH_RESEND_SHA256` mit dem kleingeschriebenen SHA-256-Fingerabdruck des Broker-Versandschlüssels. |
| `secrets/dispatch-workers.json` | Nur Dispatch. JSON-Objekt mit eindeutiger Worker-ID als Schlüssel und dem jeweiligen zufälligen Worker-Token als Wert. Compose stellt die Datei über `PRIVACY_DISPATCH_KEYS_FILE` bereit. |
| `api.env` | Optional nur API. Bei eingerichtetem Rückkanal `RESEND_WEBHOOK_SECRET` für signierte Mailereignisse. Falls vereinbarte Partner-Rückrufe verwendet werden, `PRIVACY_PARTNER_KEYS`. |
| `drp.env` | Optional für API, Kalender und DRP. `PRIVACY_DRP_AGENT_ID`, `PRIVACY_DRP_PARTNERS` und `PRIVACY_DRP_PRIVATE_KEY`. Die zentrale Routenauswahl leitet den öffentlichen Schlüssel derzeit aus diesem privaten Schlüssel ab. PEM in einer doppelt gequoteten Compose-Umgebungsvariablen mit `\n` pro Zeilenumbruch ablegen. |
| `reply.env` und `secrets/resend-inbound.key` | Optional nur Antwortworker. Die Umgebungsdatei enthält `PRIVACY_INBOUND_RULES` mit gültigem Ablaufdatum und geprüften Regeln. Der getrennte Abrufschlüssel für eingehende E-Mails kommt über `PRIVACY_RESEND_INBOUND_KEY_FILE`. |

Pfade für Umgebungsdateien lassen sich mit den in der Compose-Datei genannten Variablen `PRIVACY_*_ENV_FILE` setzen. Die `PRIVACY_*_SOURCE`-Variablen legen die Host-Pfade der Secret-Dateien fest. Verwende zur Konfigurationsprüfung `config --quiet`, weil eine Ausgabe der aufgelösten Konfiguration auch vertrauliche Umgebungswerte enthalten kann. Die Launcher prüfen die jeweilige Rollenkonfiguration vor dem Start. [Docker zu getrennten Umgebungsdateien](https://docs.docker.com/reference/compose-file/services/#env_file)

Lege die Aufbewahrungsfrist für lokale Kopien erfolgreich versandter Broker-E-Mails nach deinem dokumentierten Aufbewahrungskonzept fest. Mit ungesetzter Variable bleibt die Bereinigung deaktiviert. Trage den Wert ausschließlich in `scheduler.env` ein. Deren Pfad kann über `PRIVACY_SCHEDULER_ENV_FILE` gesetzt werden. Der Kalenderdienst zählt die Tage ab der lokalen Erfassung des Versandbelegs. Bei älteren Versandbelegen ohne Zeitangabe läuft die Frist ab der ersten Erfassung durch die Bereinigung. Ein ungültiger Wert stoppt den Rollenstart schon vor Zugriff auf die Datenbank.

Nach Ablauf entfernt der Kalenderdienst den gespeicherten Nachrichtentext und die doppelte Kopie der Anlagen im Versandumschlag. Der Fallverlauf, bestätigte Belege, der historische Kontaktweg und die Zuordnung zu den betroffenen Angaben bleiben für Rückmeldungen erhalten. Eine für Nachfragen benötigte geprüfte Anlage kann weiter im ursprünglichen Auftrag liegen. Die Funktion verarbeitet abgeschlossene Jobs mit Provider-Beleg. Kopien beim E-Mail-Dienst, beim Empfänger und in bereits erstellten Sicherungen haben eigene Aufbewahrungsfristen.

## Zentraler Start

Die optionalen Konfigurationsdateien erst für das jeweils aktivierte Profil hinzufügen. Der Standardstart ist API, Kalenderdienst und Konto-Mail. Für den Live-Versand legt der Betreiber die geprüften Anbieterwege separat in der Versandrichtlinie fest.

Optional öffnet `PRIVACY_PUBLIC_DEMO_ENABLED=1` in `api.env` die kostenlose Vorschau unter `/demo`. Sie liefert ausschließlich fiktive Fälle und nimmt Änderungen, Profilangaben und Versandaufträge nicht an. Aufrufe der Vorschau legen keine Arbeitsbereiche an. Ohne diese Einstellung bleibt die Demo im Produktionsmodus geschlossen.

```sh
docker compose -f compose.production.yaml config --quiet
docker compose -f compose.production.yaml build api
docker compose -f compose.production.yaml up -d --wait
docker compose -f compose.production.yaml ps
docker compose -f compose.production.yaml exec -T api node services/production-health.js api
```

Für eingerichtete optionale Wege zusätzlich die betreffenden Profile angeben. Dieses Beispiel startet Dispatch und den Antwortworker.

```sh
docker compose -f compose.production.yaml --profile broker-mail --profile broker-replies up -d --wait
```

API und Dispatch sind intern über `/healthz` prüfbar. Die Hintergrunddienste bestätigen den Prozesszustand mit einem Zeitstempel im flüchtigen `/tmp`. Mailzustellung, TLS am Reverse-Proxy und Erreichbarkeit externer Partner werden bei der Inbetriebnahme unabhängig geprüft. Die Health-Routen bleiben im internen Betrieb.

`bash deploy/smoke-production.sh` prüft die zentralen Rollen und Dispatch mit einem eigenen temporären Compose-Projekt und Testkonfiguration. Der Test kontrolliert interne Erreichbarkeit, ein leeres Datenvolume und die Sitzungspflicht. Er ruft keine E-Mail-Zustellung auf.

Alle Container starten als Node-Dienstnutzer mit schreibgeschütztem Root-Dateisystem, abgeworfenen Capabilities und begrenzter Prozesszahl. Der Kalenderdienst hat keinen Netzwerkzugang. Das SQLite-Volume bleibt beim Stoppen des Compose-Projekts erhalten. Sicherungen aus dem aktiven Datenbestand benötigen einen getrennten Sicherungsschlüssel und einen geprüften Wiederherstellungsweg. [Datensicherung und Wiederherstellung](backup.md)

## Getrennte Broker-Worker

Jede Worker-Instanz bekommt eine eigene `PRIVACY_DISPATCH_WORKER_ID` und ihr eigenes zufälliges 32-Byte-Token in Base64url. Die zugehörige ID mit Token steht im Dispatch-Secret. `PRIVACY_DISPATCH_ORIGIN` zeigt auf die private HTTPS-Herkunft des Dispatch-Proxys. Der Broker-Resend-Schlüssel muss dem Fingerabdruck am zentralen Dispatch entsprechen. Bei mehreren Instanzen wird damit derselbe freigegebene Broker-Versandzugang genutzt, während sich ihre Dispatch-Zugänge unterscheiden.

Die Worker-Compose-Datei erhält pro Instanz den Pfad zur eigenen Umgebungsdatei sowie zum Token und Broker-Versandschlüssel. Der folgende Aufruf gilt für eine vorbereitete Instanz. Weitere Instanzen verwenden jeweils eigenen Projektnamen, Worker-ID und Token.

```sh
export PRIVACY_BROKER_WORKER_ENV_FILE=/etc/vergissmich/workers/broker-01.env
export PRIVACY_DISPATCH_WORKER_TOKEN_SOURCE=/etc/vergissmich/workers/broker-01.token
export PRIVACY_BROKER_RESEND_KEY_SOURCE=/etc/vergissmich/secrets/broker-resend.key
docker compose -f compose.broker-worker.yaml -p vergissmich-broker-01 config --quiet
docker compose -f compose.broker-worker.yaml -p vergissmich-broker-01 build
docker compose -f compose.broker-worker.yaml -p vergissmich-broker-01 up -d --wait
```

Skaliere mit getrennten Compose-Projekten oder Workern auf weiteren Hosts. Ein per `--scale` vervielfachtes Compose-Serviceprofil würde dieselbe Worker-ID und denselben Token wiederverwenden. Der Worker hat zwei schreibgeschützt eingebundene Secret-Dateien und einen flüchtigen Speicher für seinen Prozesszustand. SQLite und der Workspace-Schlüssel bleiben im zentralen Datenvolume.
