---
title: Datenschutzhinweise
description: Diese Hinweise erklären, wie wir personenbezogene Daten auf dieser Website, in deinem Konto und bei Anträgen an Datenbroker in deinem Namen verarbeiten.
updated: 2026-12-06
---

## 1. Verantwortlicher

Verantwortlich für die in diesen Hinweisen beschriebene Verarbeitung ist:

{{operator.name}}\
{{operator.address}}\
E-Mail: {{operator.email}}

Weitere Angaben zu uns findest du im [Impressum](/de/impressum).

<!-- if operator.dpo -->
Datenschutzbeauftragter: {{operator.dpo}}

[Operator: Die Zeile zum Datenschutzbeauftragten streichen, wenn keiner benannt ist, und prüfen, ob eine Pflicht zur Benennung besteht (Art. 37 DSGVO, § 38 BDSG).]
<!-- endif -->

Diese Hinweise gelten für den Dienst {{brand}} unter {{origin}}. {{brand}} ist freie Software unter der Apache License 2.0. Wer eine eigene Instanz betreibt, ist dafür selbst Verantwortlicher und muss diese Hinweise anpassen.

## 2. Das Wichtigste in Kürze

- Wir verarbeiten deine Daten, um in deinem Namen Datenschutzanträge an Datenbroker zu schicken und den Dienst sicher zu betreiben.
- Diese Website hat keine Analyse, kein Tracking und keine Werbung. Deine Daten verkaufen wir nicht.
- Dein Profil, deine Vollmacht und die Antworten der Datenbroker speichern wir verschlüsselt, mit einem Schlüssel, der nur dir gehört.
- Du kannst alle deine Daten jederzeit exportieren oder löschen.

## 3. Besuch der Website

Diese Website verwendet keine Analyse, kein Tracking, keine Werbung und keine Skripte oder Schriften von Dritten. Die Schriften hosten wir selbst.

**Sitzungscookie.** Das einzige Cookie ist das Sitzungscookie, das wir nach deiner Anmeldung setzen. Es hält dich angemeldet und ist als HttpOnly markiert, Skripte auf der Seite können es also nicht lesen. Es enthält ein Sitzungstoken, von dem wir nur einen Prüfwert speichern. Das Speichern und Auslesen dieses Cookies ist unbedingt erforderlich, um den von dir gewünschten Dienst bereitzustellen, und braucht deshalb keine Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG). Die damit verbundene Verarbeitung beruht auf Art. 6 Abs. 1 lit. b DSGVO.

**Zugriffsprotokolle.** Beim Besuch der Website sendet dein Browser technische Daten, etwa deine IP-Adresse, die aufgerufene Seite, den Zeitpunkt des Abrufs und die Browserkennung (User-Agent). Unser Reverse Proxy oder unser Hosting-Anbieter kann diese Daten in Zugriffsprotokollen speichern. [Operator: Prüfen, welche Daten Reverse Proxy und Hosting-Anbieter protokollieren, und diese Aufzählung anpassen.] Diese Protokolle dienen nur dazu, den Dienst sicher zu betreiben und Angriffe zu erkennen und abzuwehren. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist ein sicherer und stabiler Dienst. Die Anwendung selbst speichert keine IP-Adressen.

## 4. Dein Konto

Für dein Konto verarbeiten wir:

- deine E-Mail-Adresse, verschlüsselt gespeichert, dazu einen mit einem geheimen Schlüssel gebildeten Prüfwert, über den wir dein Konto bei der Anmeldung finden;
- dein Passwort, nur als scrypt-Hash und nie im Klartext;
- deine Spracheinstellung;
- wenn du die Zwei-Faktor-Anmeldung einschaltest: den Schlüssel für deine Authenticator-App (TOTP), verschlüsselt gespeichert, und deine Wiederherstellungscodes, nur als Prüfwerte;
- deine Sitzungen: einen Prüfwert des Sitzungstokens, eine gekürzte Browserkennung (User-Agent) und die Zeitpunkte, zu denen die Sitzung begonnen hat und zuletzt genutzt wurde. Eine Sitzung endet nach 14 Tagen ohne Nutzung, spätestens nach 30 Tagen;
- Einmalcodes, die wir dir per E-Mail schicken, etwa zur Bestätigung einer E-Mail-Adresse. Wir speichern sie nur als Prüfwerte; sie verfallen nach 15 Minuten;
- ein Sicherheitsprotokoll mit Ereignissen in deinem Konto, ohne Inhalte deiner Daten.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, weil wir diese Daten brauchen, um dir dein Konto bereitzustellen. Für das Sicherheitsprotokoll ist es Art. 6 Abs. 1 lit. f DSGVO (siehe Abschnitt 11).

Du bist nicht verpflichtet, diese Daten anzugeben. Ohne E-Mail-Adresse und Passwort können wir aber kein Konto anlegen.

## 5. Dein Profil

Die Angaben, mit denen Datenbroker dich finden können, trägst du einmal ein. Wir verwenden sie für alle deine Anträge:

- deinen vollständigen Namen und, optional, weitere Namen wie frühere Namen;
- dein Wohnsitzland;
- optional dein Geburtsdatum;
- E-Mail-Adressen, die du jeweils per Code bestätigst, bevor wir sie verwenden;
- Anschriften;
- Telefonnummern;
- optional Links zu Einträgen, die deine Daten zeigen;
- optional die Werbe-IDs deiner Mobilgeräte.

Alle Profildaten sind mit einem Datenschlüssel verschlüsselt, der nur dir gehört (Envelope Encryption mit AES-256-GCM). Dieser Datenschlüssel ist seinerseits mit einem Hauptschlüssel verschlüsselt, der nicht in der Datenbank liegt.

Wir verwenden dein Profil, um deine Anträge zu erstellen und zu verschicken. Jeder Datenbroker erhält nur die Angaben, die er braucht, um dich zu finden (siehe Abschnitt 7). Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

Besondere Kategorien personenbezogener Daten (Art. 9 DSGVO), etwa Gesundheitsdaten, fragen wir nicht ab.

Du bist nicht verpflichtet, diese Angaben zu machen. Ohne sie können wir aber keine Anträge stellen. Optionale Angaben kannst du leer lassen.

## 6. Die Vollmacht

Damit wir in deinem Namen handeln können, unterschreibst du eine Vollmacht, indem du deinen vollständigen Namen eintippst. Wir speichern:

- die unterschriebene Vollmacht als verschlüsseltes PDF. Sie enthält deinen Namen, dein Land, den Zeitpunkt der Unterschrift und eine Referenz, aber keine Kontaktdaten;
- den eingetippten Namen, den Zeitpunkt der Unterschrift und die Version des Vollmachtstextes;
- eine SHA-256-Prüfsumme des Dokuments, an der sich erkennen lässt, ob es verändert wurde.

Jeder Datenbroker erhält das PDF zusammen mit dem Antrag als Nachweis, dass wir in deinem Auftrag handeln. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Die Unterschrift ist freiwillig, ohne Vollmacht können wir aber keine Anträge stellen.

Du kannst die Vollmacht jederzeit in den Einstellungen deines Kontos widerrufen. Danach verschicken wir keine neuen Anträge. Bereits versandte Anträge lassen sich nicht zurückholen.

## 7. Anträge an Datenbroker

Auf Grundlage deiner Vollmacht schicken wir den Datenbrokern in unserem Katalog, die für dein Wohnsitzland relevant sind:

- einen Antrag auf Löschung (Art. 17 DSGVO);
- einen Widerspruch gegen die Nutzung deiner Daten für Direktwerbung (Art. 21 DSGVO);
- die Aufforderung, die Empfänger zu nennen, denen deine Daten offengelegt wurden (Art. 19 DSGVO).

Jeder Datenbroker erhält nur die Angaben aus deinem Profil, die er braucht, um dich zu finden, und dazu das PDF der Vollmacht. Wir verschicken die Anträge per E-Mail. Jedes Schreiben hat eine eigene Antwortadresse, damit Antworten dem richtigen Fall zugeordnet werden.

Antwortet ein Datenbroker nicht innerhalb der gesetzlichen Frist (in der Regel ein Monat, Art. 12 Abs. 3 DSGVO), schicken wir eine Erinnerung. Alle zwei, drei oder sechs Monate, wie du es wählst, wiederholen wir die Anträge.

Datenbroker sind eigenständige Verantwortliche. Sie entscheiden selbst, wie sie deine Daten verarbeiten und wie sie mit deinem Antrag umgehen; es gelten ihre eigenen Datenschutzhinweise.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

## 8. Antworten der Datenbroker

Wir empfangen die Antworten, speichern sie verschlüsselt und ordnen sie automatisch nach festen Regeln ein, etwa als bestätigte Löschung, als Ablehnung oder als Bitte um eine Identitätsprüfung. Ist eine Antwort unklar, liest sie jemand aus unserem Team und entscheidet über den nächsten Schritt. Jeder solche Zugriff wird protokolliert.

Antworten können weitere personenbezogene Daten enthalten, die ein Datenbroker über dich gespeichert hat, etwa welche Daten er hatte oder an wen er sie weitergegeben hat. Quelle dieser Daten ist der jeweilige Datenbroker. Enthält eine Antwort besondere Kategorien personenbezogener Daten, verarbeiten wir sie nur, um deinen Fall zu bearbeiten. [Operator: Die Rechtsgrundlage dafür bestätigen, zum Beispiel Art. 9 Abs. 2 lit. f DSGVO.]

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO für die Bearbeitung der Antworten und Art. 6 Abs. 1 lit. f DSGVO für die Protokollierung der Zugriffe unseres Teams (siehe Abschnitt 11).

## 9. E-Mails von uns

Wir schicken dir die E-Mails, die der Dienst braucht, etwa Einmalcodes und Benachrichtigungen. Direkt nach der Zustellung löschen wir sie aus unserem System. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

## 10. Wenn du uns schreibst

Schreibst du uns, etwa an {{operator.email}}, verarbeiten wir deine E-Mail-Adresse, den Inhalt deiner Nachricht und alle weiteren Daten, die du mitschickst, um dir zu antworten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, wenn deine Nachricht dein Konto oder den Dienst betrifft, sonst Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist, deine Nachricht zu beantworten.

## 11. Sicherheit und Schutz vor Missbrauch

- **Ratenbegrenzung.** Um den Dienst vor Missbrauch zu schützen, etwa vor automatisierten Massenanfragen, begrenzt die Anwendung wiederholte Anfragen von derselben IP-Adresse innerhalb eines Zeitfensters. Sie speichert dabei nicht die IP-Adresse, sondern nur einen mit einem geheimen Schlüssel gebildeten Prüfwert, und löscht diese Einträge nach einem Tag.
- **Sicherheitsprotokoll.** Das Sicherheitsprotokoll deines Kontos (siehe Abschnitt 4) hilft uns, dein Konto zu schützen und Missbrauch zu erkennen und aufzuklären.
- **Zugriffe unseres Teams.** Jedes Mal, wenn jemand aus unserem Team eine Antwort öffnet, wird das protokolliert.
- **Verschlüsselung.** Dein Profil, deine Vollmacht und die Antworten sind mit deinem eigenen Datenschlüssel verschlüsselt. Passwörter, Wiederherstellungscodes, Einmalcodes und Sitzungstoken speichern wir nur als Hash oder Prüfwert.

Rechtsgrundlage für Ratenbegrenzung, Sicherheitsprotokoll und die Protokollierung der Teamzugriffe ist Art. 6 Abs. 1 lit. f DSGVO. Unsere berechtigten Interessen sind ein sicherer, verfügbarer Dienst und das Verhindern und Aufklären von Missbrauch.

## 12. Empfänger

- **Hosting-Anbieter:** {{hosting.provider}} hostet in unserem Auftrag die Anwendung und ihre Datenbank.
- **E-Mail-Versanddienst:** {{mail.provider}} stellt in unserem Auftrag unsere E-Mails zu.
- **Datenbroker** erhalten die in Abschnitt 7 beschriebenen Anträge.

Hosting-Anbieter und E-Mail-Versanddienst sind unsere Auftragsverarbeiter (Art. 28 DSGVO) und verarbeiten Daten nur nach unseren Weisungen. [Operator: Prüfen, dass mit beiden Anbietern ein Vertrag zur Auftragsverarbeitung nach Art. 28 DSGVO besteht. Prüfen, wie lange der E-Mail-Anbieter Nachrichten und Zustellprotokolle aufbewahrt, und ergänzen, ob er auch eingehende E-Mails wie Antworten von Datenbrokern empfängt.]

Wir verkaufen deine Daten nicht und nutzen sie nicht für Werbung.

## 13. Übermittlung in Drittländer

Abgesehen von Anträgen an Datenbroker übermittelt die Anwendung selbst keine personenbezogenen Daten in Länder außerhalb der Europäischen Union (EU) und des Europäischen Wirtschaftsraums (EWR). Ob Daten außerhalb von EU und EWR verarbeitet werden, hängt von den Hosting- und E-Mail-Anbietern ab, die wir einsetzen. [Operator: Angeben, wo Hosting-Anbieter und E-Mail-Anbieter Daten verarbeiten. Falls außerhalb von EU und EWR: den Angemessenheitsbeschluss oder die geeigneten Garantien nennen, zum Beispiel Standardvertragsklauseln nach Art. 46 Abs. 2 lit. c DSGVO, und angeben, wie man eine Kopie erhält.]

Hat ein Datenbroker, der für dein Land relevant ist, seinen Sitz außerhalb von EU und EWR, werden dein Antrag und die darin enthaltenen Angaben in dieses Land übermittelt. [Operator: Prüfen, ob der Katalog solche Datenbroker enthält, und die Rechtsgrundlage für diese Übermittlungen nennen, zum Beispiel einen Angemessenheitsbeschluss oder Art. 49 Abs. 1 lit. b DSGVO.]

## 14. Speicherdauer

- Einträge der Ratenbegrenzung: ein Tag.
- Abgelaufene Sitzungen und Einmalcodes: werden umgehend gelöscht.
- Konto-E-Mails mit Codes und Benachrichtigungen: werden direkt nach der Zustellung gelöscht.
- Texte unserer Schreiben: werden 400 Tage nach ihrer Erstellung entfernt.
- Texte von Antworten: werden 180 Tage nach Eingang entfernt.
- Datumsangaben, Status und Prüfsummen von Schreiben und Antworten: bleiben als Verlauf deines Falls erhalten, solange dein Konto besteht.
- Eingehende E-Mails, die keinem Fall zugeordnet werden können: werden nach 30 Tagen gelöscht.
- Zugriffsprotokolle von Reverse Proxy oder Hosting-Anbieter: [Operator: Speicherdauer ergänzen.]
- Nachrichten, die du uns schickst: [Operator: Speicherdauer ergänzen.]
- Alle übrigen Konto- und Profildaten, einschließlich Vollmacht und Sicherheitsprotokoll: solange dein Konto besteht.

Löschst du dein Konto, löschen wir sofort alle Konto- und Profildaten und vernichten deinen Datenschlüssel. Verbleibende verschlüsselte Kopien sind dann nicht mehr lesbar. Bereits versandte Anträge bleiben bei den Empfängern, die sie nach dem Gesetz bearbeiten müssen.

[Operator: Prüfen, ob für einzelne dieser Daten gesetzliche Aufbewahrungspflichten gelten, etwa nach Handels- oder Steuerrecht, und sie hier ergänzen.]

## 15. Rechtsgrundlagen im Überblick

- **Art. 6 Abs. 1 lit. b DSGVO:** alles, was nötig ist, um den von dir gewünschten Dienst zu erbringen, darunter Konto, Profil, Vollmacht, Anträge und Antworten.
- **Art. 6 Abs. 1 lit. c DSGVO:** Verarbeitungen, zu denen uns eine rechtliche Pflicht zwingt, etwa die Beantwortung von Anfragen nach dem Datenschutzrecht.
- **Art. 6 Abs. 1 lit. f DSGVO:** Zugriffsprotokolle, Ratenbegrenzung, Sicherheitsprotokoll, Protokollierung der Teamzugriffe und Nachrichten, die nicht dein Konto betreffen. Unsere berechtigten Interessen sind ein sicherer und verfügbarer Dienst, das Verhindern und Aufklären von Missbrauch und die Beantwortung von Nachrichten.

## 16. Deine Rechte

Du hast folgende Rechte:

- **Auskunft** (Art. 15 DSGVO): In deinem Konto kannst du jederzeit alle deine Daten als JSON-Datei exportieren.
- **Berichtigung** (Art. 16 DSGVO): Deine Angaben kannst du in deinem Konto ändern.
- **Löschung** (Art. 17 DSGVO): Du kannst dein Konto jederzeit löschen.
- **Einschränkung der Verarbeitung** (Art. 18 DSGVO).
- **Datenübertragbarkeit** (Art. 20 DSGVO): Auch dafür dient der JSON-Export.
- **Widerspruch** (Art. 21 DSGVO): siehe unten.
- **Widerruf der Vollmacht** jederzeit; danach verschicken wir keine neuen Anträge.

Um deine Rechte auszuüben, schreib uns an {{operator.email}}.

### Widerspruchsrecht

Verarbeiten wir deine Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO, kannst du jederzeit aus Gründen, die sich aus deiner besonderen Situation ergeben, widersprechen. Wir verarbeiten die Daten dann nicht mehr, es sei denn, wir können zwingende schutzwürdige Gründe nachweisen, die deine Interessen, Rechte und Freiheiten überwiegen, oder die Verarbeitung dient der Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen.

### Beschwerderecht

Du kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren, insbesondere in dem EU-Mitgliedstaat deines gewöhnlichen Aufenthalts, deines Arbeitsplatzes oder des Orts des mutmaßlichen Verstoßes (Art. 77 DSGVO). [Operator: Die zuständige Aufsichtsbehörde nennen, zum Beispiel die Datenschutzbehörde des Bundeslandes, in dem der Betreiber seinen Sitz hat.]

## 17. Keine automatisierten Entscheidungen

Wir treffen keine automatisierten Entscheidungen einschließlich Profiling im Sinne von Art. 22 DSGVO. Die automatische Einordnung der Antworten von Datenbrokern weist jede Antwort nur einer Kategorie zu, damit dein Fall weitergehen kann. Sie trifft keine Entscheidung über dich, die dir gegenüber rechtliche Wirkung entfaltet oder dich in ähnlicher Weise erheblich beeinträchtigt. Unklare Antworten prüft ein Mensch.

## 18. Änderungen

Wir passen diese Hinweise an, wenn sich der Dienst oder die Rechtslage ändert. Die aktuelle Fassung findest du immer auf dieser Seite.
