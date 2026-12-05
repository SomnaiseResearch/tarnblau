# Datensicherung und Wiederherstellung

Das Backup schützt die SQLite-Datenbank und den dazugehörigen Laufzeitschlüssel gemeinsam in einer Archivdatei. Die SQLite-Online-Sicherung übernimmt auch bestätigte Transaktionen im WAL, während die Anwendung weiterläuft. Jede Sicherung verwendet einen neu abgeleiteten Archivschlüssel und authentifizierte Verschlüsselung. Die Archivdatei ist nur für ihren Besitzer lesbar und wird erst nach Abschluss veröffentlicht. [SQLite Online Backup API](https://www.sqlite.org/backup.html) · [Node.js SQLite API](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html#sqlitebackupsource-db-path-options)

## Einrichten

Die Befehle werden aus dem Anwendungsverzeichnis auf Linux oder macOS ausgeführt. Die Pfade in den Beispielen sind Platzhalter für Verzeichnisse, die bereits existieren. Der Sicherungsschlüssel enthält 32 zufällige Bytes in Base64. Er gehört in einen geschützten Speicher außerhalb des Laufzeitordners und getrennt von den Archiven. Der Dienstnutzer für Sicherung und Wiederherstellung benötigt Leserechte auf die Schlüsseldatei. Den Schlüssel einmalig beim Einrichten erzeugen und bei einer Rotation ältere Schlüssel behalten, solange noch damit erstellte Archive aufzubewahren sind.

```sh
(
  umask 077
  set -C
  openssl rand -base64 32 > /srv/backup-keys/vergissmich-v1.key
)
export PRIVACY_BACKUP_KEY_FILE=/srv/backup-keys/vergissmich-v1.key
export PRIVACY_DATA=/srv/vergissmich/runtime
```

## Sichern

Den Schlüssel über die geschützte Datei bereitstellen und pro Sicherung einen neuen Dateinamen wählen. Der Archivpfad liegt außerhalb des Laufzeitordners. Das Ziellaufwerk muss Hardlinks unterstützen.

```sh
node services/backup.js create /srv/backup-archives/vergissmich-2026-12-05.vmb
```

## Wiederherstellen

Den zum Archiv passenden Sicherungsschlüssel verwenden. Das Ziel muss ein neuer Ordner außerhalb des Laufzeitordners sein. Vor der Veröffentlichung prüft die Routine alle verschlüsselten Blöcke, die SQLite-Integrität und die Zuordnung des Laufzeitschlüssels anhand vorhandener verschlüsselter Datensätze. Sie markiert die Datenbank im temporären Verzeichnis als wiederhergestellt und gesperrt.

```sh
node services/backup.js restore /srv/backup-archives/vergissmich-2026-12-05.vmb /srv/restore/vergissmich-2026-12-05
node services/backup.js inspect /srv/restore/vergissmich-2026-12-05
```

Ein erfolgreicher Restore enthält `workspace.sqlite` und `workspace.key`. Die Sperre steht in der SQLite-Tabelle `restored_workspace_quarantine` und bleibt beim Kopieren der Datenbank bestehen. Das Dashboard, die Dienste mit Datenbankzugriff und der Sicherungsbefehl weisen den gesperrten Stand zurück. `inspect` liest den Wiederherstellungszeitpunkt und aggregierte Bestandszahlen. Der ausgegebene Zeitpunkt bezeichnet die Wiederherstellung. Das Archivformat enthält keinen verifizierten Zeitpunkt des gesicherten Datenstands.

Die Wiederherstellung macht frühere Sitzungen und Einmalcodes für Kontozugänge, Familien- und Pilot-Einladungen unbrauchbar. Offene Verifikationen und OAuth-Anmeldungen sowie gespeicherte Gmail-Versand- und DRP-Zugriffstoken werden entfernt. Fallakten, Versandbelege und externe Vorgangsreferenzen bleiben für den Abgleich erhalten. Die wiederhergestellte Datenbank enthält weiterhin personenbezogene Daten. Den Ordner auf einem verschlüsselten Datenträger betreiben und nur für den zuständigen Dienstnutzer zugänglich machen.

## Wiederanlauf nach einem Ausfall

Wenn ein Archiv älter ist als der letzte produktive Stand, können inzwischen gelöschte Konten, frühere Passwort-Hashes und Profilangaben, widerrufene Vollmachten oder beendete Familienfreigaben darin wieder auftauchen. Vor einer späteren Übernahme müssen die betreffenden Daten mit einer verlässlichen, unabhängigen Quelle abgeglichen werden. Für offene Vorgänge braucht es zusätzlich den aktuellen Versand- oder Partnerbeleg, damit bereits begonnene Anfragen nicht wiederholt werden. Dazu zählen auch bereits vorbereitete Nachfragen. Vor einem späteren Betriebswechsel die bisherigen Dienste und getrennten Versand-Worker stoppen und noch laufende Übermittlungen in den Abgleich einbeziehen.

Die wiederhergestellte Datenbank bleibt gesperrt, solange der spätere Abgleich und ein eigener Freigabeweg fehlen. Bleiben Löschungen, Widerrufe oder Änderungen unklar, bleibt der betroffene Stand unter Quarantäne. Die Wiederherstellung kann für eine isolierte Bestandsprüfung verwendet werden. Für einen Betrieb nach einem Verlust ohne vollständigen Abgleich kommt eine neue Instanz mit neu bestätigten Daten und Aufträgen infrage.

Ein hart beendeter Prozess kann einen temporären Ordner `.backup-*` oder `.restore-*` oder ein leeres reserviertes Ziel hinterlassen. Solche Ordner nach Prüfung bereinigen, sobald dort kein Sicherungs- oder Wiederherstellungsprozess mehr arbeitet.
