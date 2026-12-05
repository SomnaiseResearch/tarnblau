# Produktionskonfiguration prüfen

Führe die Prüfung mit dem Dienstkonto und der vorgesehenen Prozessumgebung aus, bevor du den zentralen Dienst oder einen getrennten Versandworker startest.

```sh
node services/production-check.js --role central
node services/production-check.js --role broker-worker --json
```

Exitcode `0` bedeutet, dass die lokale Konfiguration die Prüfungen bestanden hat. Exitcode `1` kennzeichnet Konfigurationsfehler, Exitcode `2` einen fehlerhaften Aufruf. JSON-Ausgaben enthalten stabile Fehler- und Hinweiscodes. Die Prüfung zeigt keine Werte aus der Umgebung, erzeugt keine Laufzeitdateien und baut keine Netzwerkverbindungen auf.

## Zentraler Betrieb

`central` prüft die gemeinsame Konfiguration von `npm start` innerhalb der zentralen Vertrauenszone. `PRIVACY_DATA` zeigt auf ein vorbereitetes Verzeichnis außerhalb des Quellbaums mit Modus `0700`. Bei der Übernahme eines bestehenden Datenstands gehören `workspace.sqlite` und die zugehörige `workspace.key` zusammen. Ein leeres Verzeichnis steht für eine Neuinstallation. Setze für frisch angelegte SQLite-Dateien die Umask des Dienstes auf `0077`.

Für die öffentliche Herkunft ist HTTPS erforderlich. Der Reverse-Proxy muss den erwarteten Host weitergeben und die TLS-Verbindung beenden. Die Bestätigung von Kontoadressen braucht einen eigenen Resend-Schlüssel. Der getrennte Broker-Versand gibt dem zentralen Gateway nur den SHA-256-Abdruck seines Versandkeys. `PRIVACY_INBOUND_DOMAIN` braucht einen signierten Webhook, damit fallbezogene Antworten dem passenden Fall zugeordnet werden können. Beim Einsatz eines Antwortworkers prüft der Startcheck das Vorhandensein der benötigten Eingangsvariablen und die Gültigkeitsfrist der Antwortregeln. Der Antwortworker prüft jede Regel beim Start zusätzlich im Detail.

## Getrennter Versandworker

`broker-worker` prüft die HTTPS-Herkunft des privaten Gateways, die Worker-Kennung, das Worker-Token und den Broker-Versandschlüssel. Der Prozess bekommt ausschließlich seine eigenen Zugangsdaten und keinen Datenbankdatenträger. Ein Gateway kann mehrere Worker bedienen. Jeder Worker erhält ein eigenes zufälliges Token.

Bei der Inbetriebnahme prüft der Betreiber TLS-Zertifikate, DNS, Mailauthentifizierung, Zustellung und Datenträgermounts. Für signierte Mail-Webhooks und Partneranfragen braucht der Server eine synchronisierte Systemuhr. SQLite mit WAL bleibt auf einem lokalen Datenträger in der zentralen Vertrauenszone.
