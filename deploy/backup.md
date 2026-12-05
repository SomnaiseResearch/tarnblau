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

Den zum Archiv passenden Sicherungsschlüssel verwenden. Das Ziel muss ein neuer Ordner außerhalb des Laufzeitordners sein. Vor der Veröffentlichung prüft die Routine alle verschlüsselten Blöcke, die SQLite-Integrität und die Zuordnung des Laufzeitschlüssels anhand vorhandener verschlüsselter Beispieldatensätze. Das Archiv stellt den Stand seiner Sicherung wieder her und enthält daher auch den damaligen Stand der Warteschlangen. Wiederhergestellte Daten zuerst in einer isolierten Umgebung prüfen. Vor einem späteren Betriebswechsel den Zustand des bereits erfolgten Versands und der offenen Warteschlangen abgleichen.

```sh
node services/backup.js restore /srv/backup-archives/vergissmich-2026-12-05.vmb /srv/restore/vergissmich-2026-12-05
```

Ein erfolgreicher Restore enthält `workspace.sqlite` und `workspace.key`. SQLite legt beim Start der Anwendung neue WAL-Dateien an. Laufzeit- und Wiederherstellungsverzeichnisse auf verschlüsselten Datenträgern betreiben. Ein hart beendeter Prozess kann einen temporären Ordner `.backup-*` oder `.restore-*` oder ein leeres reserviertes Ziel hinterlassen. Solche Ordner nach Prüfung bereinigen, sobald dort kein Sicherungs- oder Wiederherstellungsprozess mehr arbeitet.
