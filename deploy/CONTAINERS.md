# Lokaler Containerbetrieb

Der Stack startet Dashboard, Testpostfach, Scheduler und Versand-Worker als getrennte Container. Er verwendet ausschließlich simulierte Broker-Anfragen. Für den Testlauf reichen die Beispieldaten der App.

Für den späteren Live-Betrieb stehen getrennte Compose-Dateien bereit. [Containerbetrieb mit zentraler API und getrennten Versand-Workern](PRODUCTION.md)

## Start und Funktionsprüfung

Vorausgesetzt sind Docker Engine ab 28, Docker Compose ab 2.17 und Netzwerkzugriff beim Image-Build für das offizielle Node-Image und die per Lockfile festgelegten npm-Abhängigkeiten.

Im Projektverzeichnis ausführen:

```sh
docker compose config --quiet
docker compose build
docker compose up -d --wait --scale worker=2
docker compose ps
curl --fail --silent --show-error --output /dev/null http://127.0.0.1:4390/demo
```

In der [Demo](http://127.0.0.1:4390/demo) den Probelauf mit Beispieldaten starten. Innerhalb weniger Sekunden verarbeitet das Testpostfach die simulierten Anfragen und meldet anschließend mindestens eine Löschung und eine dauerhafte Sperre.

```sh
docker compose logs --tail=50 api mailbox worker scheduler
docker compose down
```

`docker compose down` behält das benannte Datenvolume samt Schlüssel und Testdaten. Für die zusätzliche Prüfung der Dienstprozesse für DRP und Konto-E-Mails den Stack mit `docker compose --profile auxiliary up -d --wait` starten. Beide Container laufen in diesem Profil ohne Netzwerk und Versandzugänge.

## Netzwerk und Datenspeicher

- Nur der Einstieg am Host ist erreichbar, gebunden an `127.0.0.1:4390`. Die App behält ihre Prüfung der HTTP-Host- und Origin-Header. Zwei schmale TCP-Weiterleitungen verbinden diesen Einstieg mit der vorhandenen Loopback-Schnittstelle der API. Der Einstieg hat keinen Zugriff auf das Datenvolume.
- Testpostfach und Test-Worker teilen den internen Netzwerk-Namensraum der API. Der Scheduler läuft vollständig ohne Netzwerk. Compose liest keine Live-Versandzugänge aus der Host-Umgebung ein.
- Alle Dienste laufen als Node-Benutzer mit schreibgeschütztem Container-Dateisystem und ohne zusätzliche Linux-Capabilities. Nur die Dienste mit SQLite-Zugriff können in das Datenvolume schreiben. Datenbank und lokal erzeugter Schlüssel liegen zusammen in diesem geschützten Volume. Wer Zugriff auf dessen Inhalt hat, kann daher auch auf den Schlüssel zugreifen.
- Der Build-Kontext enthält die für Laufzeit und Abhängigkeiten benötigten Projektdateien. Laufzeitordner, Datenbankdateien und gängige Schlüsseldateien sind ausgeschlossen. Echte Zugangsdaten gehören in den Laufzeit-Secretspeicher der Zielumgebung.

## Skalierung

Zusätzliche lokale Test-Worker lassen sich mit `docker compose up -d --wait --scale worker=3` starten. Die vorhandenen Versand-Leases teilen fällige Aufträge unter den Workern auf. API, Testpostfach und SQLite-Volume bleiben auf demselben Host. Parallele Schreibvorgänge bleiben durch SQLite begrenzt. Für das Volume ist ein lokales Dateisystem erforderlich.

Der ausgelagerte Broker-Worker hat ein eigenes Image-Ziel ohne SQLite, Schlüssel, Datenvolume oder Dashboard-Dateien.

```sh
docker build --target broker-worker -t vergissmich-broker-worker:local .
```

Dieses Image nutzt den vorhandenen Dispatch-Dienst über eine private HTTPS-Adresse. Pro Instanz verbindet der Betrieb eine eigene Worker-ID und einen eigenen Dispatch-Token mit den benötigten Versandzugängen. Der Worker erhält beim Abholen ausschließlich den für den jeweiligen Auftrag benötigten Versandinhalt. Die Konfiguration lässt sich im Worker mit `node services/production-check.ts --role broker-worker` prüfen. Dispatch-Dienst, dieser Worker und der Live-Antwortimport gehören zum separaten Live-Betrieb.
