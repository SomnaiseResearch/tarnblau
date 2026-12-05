# Warteschlangenstatus

Führe die Statusabfrage im zentralen Betrieb mit Lesezugriff auf `PRIVACY_DATA` aus. Die JSON-Ausgabe fasst den Versand nach Live, Gmail und Test zusammen. Sie enthält außerdem die Warteschlangen für Broker-Antworten, Partnerfälle und Konto-E-Mails sowie fällige Schutzläufe, Profil-Wiederholungen und Fristprüfungen.

```sh
node services/queue-status.ts
```

- `due` zählt fällige Aufträge. Die Versandabfrage berücksichtigt Pause, Mandat und die grundlegende Kanalberechtigung. Der Worker prüft die fallbezogenen Freigaben weiterhin beim Reservieren und Senden.
- `expiredLeases` zählt Reservierungen nach Ablauf der Lease. `oldestKnownDelaySeconds` gibt die Sekunden seit der ältesten bekannten Fälligkeit oder seit dem ältesten Lease-Ablauf an. `undated` zählt historische Einträge ohne bekannten Zeitstempel.
- `accepted` zählt die Annahme durch den jeweiligen Versandweg. Bestätigte Zustellungen und Fehler des Live-Versands stehen in `brokerDeliveryEvidence`. Diese Summen beziehen sich auf die im aktuellen Datenbestand vorhandene Historie.
- `brokerDeliveryPausedUntil` zeigt die gemeinsame Versandsperre in UTC, solange eine Drosselung des Maildienstes aktiv ist.

Alle Werte stammen aus derselben SQLite-Lesetransaktion. Die Ausgabe enthält Zeitpunkte, Dauern und Anzahlen. Die Live-Abfrage nutzt vorhandene WAL- und SHM-Dateien. SQLite nutzt die SHM-Datei zur Koordination mit schreibenden Prozessen. Die Abfrage öffnet den Datenbestand schreibgeschützt und verwendet keinen Datenschlüssel und keine Netzwerkverbindung.

Für eine abgeschlossene, während der Abfrage unveränderte Datenbankkopie ohne SQLite-Nebendateien nutze `--snapshot`. Eine solche Kopie lässt sich beispielsweise aus einer [wiederhergestellten Sicherung](backup.md) abfragen.

```sh
node services/queue-status.ts --snapshot
```

Exitcode `0` steht für eine erfolgreiche Abfrage. Exitcode `1` bedeutet, dass der Status nicht verfügbar ist. Exitcode `2` kennzeichnet einen ungültigen Aufruf.
