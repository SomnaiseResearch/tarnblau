---
title: Datenschutzhinweise
description: Diese Hinweise erklären, wie wir personenbezogene Daten auf dieser Website, in deinem Konto und bei Anträgen an Datenbroker in deinem Namen verarbeiten.
updated: 2026-12-09
---

## 1. Verantwortlicher

Verantwortlich für die in diesen Hinweisen beschriebene Verarbeitung ist:

{{operator.name}}\
{{operator.address}}\
E-Mail: {{operator.email}}

Weitere Angaben zu uns findest du im [Impressum](/de/impressum).

<!-- if operator.dpo -->
Datenschutzbeauftragte oder Datenschutzbeauftragter: {{operator.dpo}}. Mit allen Fragen zu deinen Daten kannst du dich direkt dorthin wenden.
<!-- endif -->

<!-- if operator.ukRepresentative -->
Vertreter im Vereinigten Königreich (Art. 27 UK GDPR): {{operator.ukRepresentative}}
<!-- endif -->

<!-- if operator.chRepresentative -->
Vertreter in der Schweiz (Art. 14 DSG): {{operator.chRepresentative}}
<!-- endif -->

Diese Hinweise gelten für den Dienst {{brand}} unter {{origin}}. {{brand}} ist freie Software unter der Apache License 2.0. Wer eine eigene Instanz betreibt, ist dafür selbst Verantwortlicher und muss diese Hinweise anpassen.

## 2. Das Wichtigste in Kürze

- Wir verarbeiten deine Daten, um deine eigenen Datenschutzanträge in deinem Namen an Datenbroker zu übermitteln und den Dienst sicher zu betreiben.
- Diese Website hat keine Analyse, kein Tracking und keine Werbung. Deine Daten verkaufen wir nicht.
- Dein Profil, deine Vollmacht und die Antworten der Datenbroker sind mit einem Datenschlüssel verschlüsselt, der nur für dein Konto verwendet wird. Einige Angaben bleiben lesbar, damit der Dienst arbeiten kann, etwa dein Land und welche Broker deine Fälle betreffen (siehe Abschnitt 11).
- Du kannst deine Daten jederzeit exportieren und dein Konto jederzeit löschen.

## 3. Besuch der Website

Diese Website verwendet keine Analyse, kein Tracking, keine Werbung und keine Skripte oder Schriften von Dritten. Die Schriften hosten wir selbst.

**Sitzungscookie.** Das einzige Cookie ist das Sitzungscookie, das wir setzen, sobald du dich anmeldest. Solange der zweite Faktor noch aussteht, gilt es höchstens 10 Minuten, danach 14 Tage nach der letzten Nutzung, höchstens 30 Tage. Es ist als HttpOnly markiert, Skripte auf der Seite können es also nicht lesen. Es enthält ein Sitzungstoken, von dem wir nur einen Prüfwert speichern. Das Speichern und Auslesen ist unbedingt erforderlich, damit wir dir die von dir ausdrücklich gewünschte Anmeldung in deinem Konto bereitstellen können, und braucht deshalb keine Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG). Die damit verbundene Verarbeitung beruht auf Art. 6 Abs. 1 lit. b DSGVO.

**Zugriffsprotokolle.** Beim Besuch der Website sendet dein Browser technische Daten, etwa deine IP-Adresse, die aufgerufene Seite, den Zeitpunkt des Abrufs und die Browserkennung (User-Agent). Unser Reverse Proxy oder unser Hosting-Anbieter kann diese Daten in Zugriffsprotokollen speichern. Diese Protokolle dienen nur dazu, den Dienst sicher zu betreiben und Angriffe zu erkennen und abzuwehren. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist ein sicherer und stabiler Dienst. Die Anwendung selbst speichert keine IP-Adressen.

## 4. Dein Konto

Für dein Konto verarbeiten wir:

- deine E-Mail-Adresse, verschlüsselt gespeichert, dazu einen mit einem geheimen Schlüssel gebildeten Prüfwert, über den wir dein Konto bei der Anmeldung finden. Wenn du bei der Einrichtung zustimmst, verwenden wir diese Adresse auch in Anträgen an Broker, die eine E-Mail-Adresse brauchen (siehe Abschnitte 5 und 7);
- dein Passwort, nur als scrypt-Hash und nie im Klartext;
- deine Spracheinstellung;
- wenn du die Zwei-Faktor-Anmeldung einschaltest: den Schlüssel für deine Authenticator-App (TOTP), verschlüsselt gespeichert, und deine Wiederherstellungscodes, nur als Prüfwerte;
- deine Sitzungen: einen Prüfwert des Sitzungstokens, eine gekürzte Browserkennung (User-Agent) und die Zeitpunkte, zu denen die Sitzung begonnen hat und zuletzt genutzt wurde. Eine Sitzung endet 14 Tage nach der letzten Nutzung, spätestens 30 Tage nach der Anmeldung;
- Einmalcodes, die wir dir per E-Mail schicken, etwa zur Bestätigung einer E-Mail-Adresse. Wir speichern sie nur als Prüfwerte; sie verfallen nach 15 Minuten;
- ein Sicherheitsprotokoll mit Ereignissen in deinem Konto, ohne Inhalte deiner Daten.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, weil wir diese Daten brauchen, um dir dein Konto bereitzustellen. Für das Sicherheitsprotokoll ist es Art. 6 Abs. 1 lit. f DSGVO (siehe Abschnitt 11).

Du bist nicht verpflichtet, diese Daten anzugeben. Ohne E-Mail-Adresse und Passwort können wir aber kein Konto anlegen.

**Einladungen.** Solange die Registrierung geschlossen ist, können wir Personen einladen. Dafür speichern wir die E-Mail-Adresse der eingeladenen Person verschlüsselt, dazu einen mit einem geheimen Schlüssel gebildeten Prüfwert, damit sich nur diese Adresse registrieren kann. Die Adresse erhalten wir von dir selbst oder von jemandem, der dich einladen möchte. Den Link zur Registrierung geben wir dir persönlich; dieser Dienst verschickt keine Einladungen per E-Mail. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist, den Dienst zunächst nur eingeladenen Personen zu öffnen.

## 5. Dein Profil

Die Angaben, mit denen Datenbroker dich finden können, trägst du einmal ein. Wir verwenden sie für alle deine Anträge:

- deinen vollständigen Namen und, optional, weitere Namen wie einen früheren Namen, die wir in deinen Anträgen nennen;
- dein Wohnsitzland;
- optional dein Geburtsdatum;
- E-Mail-Adressen, die du jeweils per Code bestätigst, bevor wir sie verwenden;
- Anschriften;
- Telefonnummern;
- optional Links zu Einträgen, die deine Daten zeigen;
- optional die Werbe-IDs deiner Mobilgeräte.

Dein Name, dein Geburtsdatum und deine Kontaktdaten sind mit einem Datenschlüssel verschlüsselt, der nur für dein Konto verwendet wird (Envelope Encryption mit AES-256-GCM). Unser Schlüsseldienst verwahrt diesen Datenschlüssel und schützt ihn mit einem Hauptschlüssel, der nicht in der Datenbank liegt. Dein Wohnsitzland und ob du in Kalifornien wohnst, speichern wir unverschlüsselt, weil wir damit die Broker auswählen.

Wir verwenden dein Profil, um deine Anträge zu erstellen und zu verschicken. Jeder Datenbroker erhält die Angaben, die er nach eigener Angabe zur Zuordnung braucht. Weitere Angaben, die ihm nach eigener Angabe bei der Zuordnung helfen, erhält er nur, wenn du das bei der Einrichtung erlaubst (siehe Abschnitt 7). Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

Besondere Kategorien personenbezogener Daten (Art. 9 DSGVO), etwa Gesundheitsdaten, fragen wir nicht ab.

Du bist nicht verpflichtet, diese Angaben zu machen. Ohne sie können wir aber keine Anträge stellen. Optionale Angaben kannst du leer lassen.

## 6. Bestätigung und Vollmacht

Deine Anträge sind deine eigenen Erklärungen; wir übermitteln sie unverändert in deinem Namen und nehmen die Antworten für dich entgegen. Dafür unterschreibst du einmal eine Bestätigung und Vollmacht: mit deiner eigenen, auf dem Bildschirm gezeichneten Unterschrift und deinem vollständigen Namen. Wer nicht auf dem Bildschirm zeichnen kann, unterschreibt durch Eingabe des Namens; das Dokument hält fest, wie unterschrieben wurde. Wir speichern:

- das unterschriebene Dokument als verschlüsseltes PDF. Es enthält deinen Namen, dein Wohnsitzland, deine gezeichnete Unterschrift, den Zeitpunkt der Unterschrift, eine Referenz und unsere Angaben als Übermittler, aber keine deiner Kontaktdaten;
- die gezeichnete Unterschrift als Linienzüge, verschlüsselt mit dem Datenschlüssel deines Kontos, den eingetippten Namen, die Art der Unterschrift, den Zeitpunkt und die Fassung des Textes;
- eine SHA-256-Prüfsumme des Dokuments, an der sich erkennen lässt, ob es verändert wurde.

Jeder Datenbroker erhält das PDF zusammen mit dem Antrag als Nachweis, dass der Antrag von dir stammt. Deine Unterschrift werten wir nicht biometrisch aus; wir speichern sie nur als Bild deiner Unterschrift. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Die Unterschrift ist freiwillig, ohne sie können wir aber keine Anträge übermitteln.

Du kannst die Vollmacht jederzeit widerrufen, in den Einstellungen deines Kontos oder per E-Mail an {{operator.email}}. Danach verschicken wir keine neuen Anträge, Erinnerungen oder Antworten auf Rückfragen mehr und stoppen Schreiben, die noch nicht verschickt sind. Bereits versandte Anträge lassen sich nicht zurückholen. Antworten darauf erreichen uns weiterhin; wir speichern und ordnen sie wie in Abschnitt 8 beschrieben ein, damit du das Ergebnis siehst. Dein Profil bleibt in deinem Konto, bis du es löschst. Willst du nur eine Pause, kannst du deine Anträge stattdessen in den Einstellungen pausieren: Dann verschicken wir nichts, bis du sie fortsetzt.

## 7. Anträge an Datenbroker

Auf Grundlage deiner Bestätigung und Vollmacht übermitteln wir deine Anträge an die Datenbroker in unserem Katalog, die für dein Wohnsitzland relevant sind. Die Anträge sind in Ich-Form geschrieben und für alle Nutzer gleich; wir prüfen deinen Fall nicht rechtlich. Was wir schicken, hängt davon ab, wo du wohnst:

- in EU und EWR: einen Antrag auf Löschung (Art. 17 DSGVO), einen Widerspruch gegen die Nutzung deiner Daten für Direktwerbung (Art. 21 DSGVO) und die Aufforderung, die Empfänger deiner Daten zu nennen (Art. 19 DSGVO);
- im Vereinigten Königreich: dieselben Anträge nach der UK GDPR;
- in der Schweiz: ein Löschbegehren und einen Widerspruch nach dem Datenschutzgesetz;
- in Kalifornien: einen Antrag, deine Daten zu löschen und nicht mehr zu verkaufen oder weiterzugeben, nach dem California Consumer Privacy Act (CCPA);
- anderswo: einen Antrag, deine Daten zu löschen und nicht mehr zu verkaufen oder für Werbung zu nutzen, den der Broker nach dem für ihn geltenden Recht bearbeitet.

Datenbroker mit Sitz in der EU oder im EWR erhalten unsere Anträge immer nach der DSGVO, gleich wo du wohnst, weil sie für diese Broker in jedem Fall gilt. Ebenso erhalten Broker mit Sitz im Vereinigten Königreich Anträge nach der UK GDPR und Broker mit Sitz in der Schweiz Anträge nach dem Datenschutzgesetz. Wohnst du in EU oder EWR, weisen wir diese Broker zusätzlich darauf hin, dass auch die DSGVO für sie gilt, soweit sie Personen in der EU Waren oder Dienstleistungen anbieten oder ihr Verhalten dort beobachten.

Auskunfteien schreiben wir nur an, wenn du das in deinem Konto einschaltest. Dasselbe gilt für Vertriebsdatenbanken, Firmenauskünfte und Berufsverzeichnisse, die Daten über Menschen nur in ihrer beruflichen Rolle führen. Jeder Datenbroker erhält die in Abschnitt 5 beschriebenen Angaben aus deinem Profil und dazu das PDF der Vollmacht. Wir schreiben in der Sprache des Brokers, wenn wir ein Schreiben in dieser Sprache haben, sonst auf Englisch. Wir verschicken die Anträge per E-Mail. Jedes Schreiben hat eine eigene Antwortadresse, damit Antworten dem richtigen Fall zugeordnet werden.

Antwortet ein Datenbroker nicht rechtzeitig, schicken wir eine Erinnerung: bei Anträgen nach der DSGVO und der UK GDPR nach einem Monat oder nach Ablauf einer Fristverlängerung, die uns der Broker mit Gründen mitgeteilt hat; nach dem Schweizer Datenschutzgesetz nach 30 Tagen; nach dem CCPA nach 45 Tagen oder, bei einer mitgeteilten Verlängerung, nach 90 Tagen; sonst nach 30 Tagen. Endet eine Frist an einem Wochenende oder Feiertag, warten wir, bis auch der nächste Werktag vorbei ist. Fragt ein Broker nach deiner Identität, beginnt die Frist mit unserer Antwort neu. Alle zwei, drei oder sechs Monate, wie du es wählst, wiederholen wir die Anträge.

<!-- if robot.none -->
Einige Datenbroker nehmen Anträge nur über ein Formular auf ihrer Website oder per Post an. Bei diesen Brokern reichen wir keine Anträge ein und legen für dich keinen Fall an; die Seite des Brokers in unserem Katalog zeigt, wohin du selbst einen Antrag schicken kannst. Verlangt ein Broker auf unseren Antrag hin sein Formular oder die Vollmacht im Original auf Papier, antworten wir ihm einmal mit einem Standardschreiben; danach laufen Frist und Erinnerung weiter, und der Antrag geht in der nächsten Runde erneut raus.
<!-- endif -->
<!-- if robot.filing -->
Einige Datenbroker nehmen Anträge nur über ein Formular auf ihrer Website an, andere verlangen auf unseren Antrag hin ihr Formular. Für manche dieser Formulare haben wir einen Formular-Roboter. Erlaubt es deine Vollmacht (ab der Fassung vom 9. Dezember 2026), füllt er das Formular ohne weiteres Zutun mit den Angaben aus deinem Profil aus, die der Broker nach eigener Angabe braucht oder die du für Broker freigegeben hast (Abschnitt 5), schreibt deinen Antrag in Ich-Form dazu und reicht ihn in deinem Namen ein. Verlangt ein Formular eine Bestätigung, bestätigt er nur, was deine Vollmacht abdeckt: dass wir mit deiner Vollmacht handeln, dass deine Angaben zutreffen, und dass die Datenschutzhinweise zur Kenntnis genommen wurden, auf die das Formular verweist. Formulare, die eine andere Erklärung verlangen oder eine Frage, die nur du beantworten kannst, füllt er nicht aus. Er legt keine Konten an, nimmt keine Bedingungen an und lädt keine Dokumente hoch; verlangt das Formular ein Captcha oder schließt die Website automatische Zugriffe in ihrer robots.txt aus, bricht er ab, und der Antrag geht in der nächsten Runde erneut raus. Er lädt nur die Seiten des Brokers, ohne Werbe- und Analysedienste Dritter, und läuft auf unserem Server ohne Zugriff auf unsere Datenbank. Was er eingetragen hat und die Antwort der Website speichern wir als Nachweis, verschlüsselt wie deine Schreiben. Fragt das Formular nach deiner eigenen E-Mail-Adresse, antwortet der Broker dir direkt; solche Formulare nutzen wir nur, wenn die Website selbst die Löschung bestätigt. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Bei Brokern, deren Formular der Roboter nicht ausfüllen kann oder die nur Briefe annehmen, legen wir für dich keinen Fall an; die Seite des Brokers in unserem Katalog zeigt, wohin du selbst einen Antrag schicken kannst.
<!-- endif -->

<!-- if assisted.filing -->
Nimmt ein Broker, der Anträge nur über ein Formular oder per Post annimmt, auch Bevollmächtigte an, trägt jemand aus unserem Team die Angaben aus deinem Profil, die der Broker braucht, in sein Formular oder einen Brief ein und reicht den Antrag als dein Bevollmächtigter in deinem Namen ein, soweit möglich mit der Vollmacht. Wir geben uns dabei nie als du aus. Der Broker und gegebenenfalls ein Dienstleister, der das Formular für ihn betreibt, erhalten diese Angaben; es gelten die Datenschutzhinweise des Brokers. Jedes Öffnen deiner Angaben zu diesem Zweck wird protokolliert. Verlangt ein Broker etwas, das nur du liefern kannst, etwa eine Ausweiskopie oder ein Foto, sagen wir dir Bescheid, und du entscheidest selbst, ob du es dem Broker gibst. Ausweisdokumente speichern wir nicht.
<!-- endif -->

Lebst du in Kalifornien und behandelt ein Datenbroker uns als deinen authorized agent nach dem CCPA, gilt Folgendes. Wir verwenden deine personenbezogenen Informationen nur, um deine Anträge zu stellen und zu verfolgen, sie zu verifizieren und Betrug zu verhindern, und schützen sie mit den in Abschnitt 11 beschriebenen Maßnahmen.

<!-- if drop -->
Lebst du in Kalifornien, kannst du außerdem alle in Kalifornien registrierten Datenbroker mit einem einzigen Antrag über die staatliche Delete Request and Opt-out Platform (DROP) zur Löschung auffordern. Deinen Wohnsitz bestätigst du dort selbst. Trägst du uns in deinem DROP-Konto als authorized agent ein, helfen wir dir bei dem Antrag und prüfen seinen Status.
<!-- endif -->

Datenbroker sind eigenständige Verantwortliche. Sie entscheiden selbst, wie sie deine Daten verarbeiten und wie sie mit deinem Antrag umgehen; es gelten ihre eigenen Datenschutzhinweise.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO.

## 8. Antworten der Datenbroker

Wir empfangen die Antworten, speichern sie verschlüsselt und ordnen sie automatisch ein (siehe Abschnitt 17). Auf jede Antwort folgt automatisch der nächste Schritt; niemand aus unserem Team muss Antworten dafür lesen. Öffnet doch jemand aus unserem Team eine Antwort, etwa zur Fehlersuche, wird das protokolliert.

Antworten können weitere personenbezogene Daten enthalten, die ein Datenbroker über dich gespeichert hat, etwa welche Daten er hatte oder an wen er sie weitergegeben hat. Quelle dieser Daten ist der jeweilige Datenbroker. Enthält eine Antwort besondere Kategorien personenbezogener Daten, etwa Gesundheitsdaten, verarbeiten wir sie nur als Teil dieser Antwort, um deinen Antrag zu bearbeiten und das Ergebnis zu dokumentieren, und löschen sie mit dem Antworttext nach 180 Tagen. Rechtsgrundlage ist Art. 9 Abs. 2 lit. f DSGVO, weil die Verarbeitung zur außergerichtlichen Geltendmachung deiner Rechtsansprüche gegenüber dem Broker erforderlich ist. Antworten können auch andere Personen nennen, etwa Mitarbeitende des Brokers; siehe Abschnitt 19.

Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO für die Bearbeitung der Antworten und Art. 6 Abs. 1 lit. f DSGVO für die Protokollierung der Zugriffe unseres Teams (siehe Abschnitt 11).

## 9. E-Mails von uns

Wir schicken dir die E-Mails, die der Dienst braucht: Bestätigungscodes und Benachrichtigungen zu deinen Anträgen (Art. 6 Abs. 1 lit. b DSGVO); Sicherheitshinweise, etwa nach einer Passwortänderung oder wenn jemand mit deiner Adresse ein Konto anlegen will (Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist der Schutz deines Kontos); und nach der Löschung deines Kontos eine Bestätigung der Löschung (Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit Art. 12 Abs. 3 DSGVO).

**Wöchentliche Zusammenfassung.** Ist sie in deinen Einstellungen eingeschaltet, schicken wir dir einmal pro Woche, und nur wenn etwas passiert ist, eine E-Mail mit der Zahl neuer Antworten, verschickter Anträge und Erinnerungen. Sie enthält keine Brokernamen und keine Antworttexte. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO. Du kannst sie jederzeit in den Einstellungen abschalten oder mit dem Link in jeder Zusammenfassung, ohne dich anzumelden. Sie ist bei der Kontoerstellung eingeschaltet.

Den Inhalt dieser E-Mails entfernen wir aus unserem System, sobald unser E-Mail-Anbieter sie angenommen hat, bei endgültig fehlgeschlagener Zustellung sofort.
<!-- if retention.mailProviderForDays -->
Unser E-Mail-Anbieter bewahrt Zustellprotokolle {{retention.mailProviderDays}} Tage auf.
<!-- endif -->
<!-- if retention.mailProviderWhileDomain -->
Unser E-Mail-Anbieter bewahrt Zustellprotokolle (Absender, Empfänger, Betreff, Zeitpunkte, Zustellstatus) auf, solange unsere Absenderdomain bei ihm eingerichtet ist.
<!-- endif -->

## 10. Wenn du uns schreibst

Schreibst du uns, etwa an {{operator.email}}, verarbeiten wir deine E-Mail-Adresse, den Inhalt deiner Nachricht und alle weiteren Daten, die du mitschickst, um dir zu antworten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, wenn deine Nachricht dein Konto oder den Dienst betrifft, sonst Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist, deine Nachricht zu beantworten. Meldungen nach Art. 16 DSA (siehe Impressum) bearbeiten wir, weil uns das Gesetz dazu verpflichtet (Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit Art. 16 und 17 DSA). Wer gemeldet hat, erfährt das betroffene Konto nur, wenn das unbedingt notwendig ist (Art. 17 Abs. 3 lit. b DSA).

## 11. Sicherheit und Schutz vor Missbrauch

- **Ratenbegrenzung.** Um den Dienst vor Missbrauch zu schützen, zählt die Anwendung wiederholte Anfragen innerhalb eines Zeitfensters: je IP-Adresse, je E-Mail-Adresse, die in die Formulare für Registrierung, Anmeldung und Passwort eingegeben wird, und je Konto für Aktionen in deinem Konto. Sie speichert dabei weder IP-Adressen noch diese E-Mail-Adressen, sondern nur mit einem geheimen Schlüssel gebildete Prüfwerte, für Aktionen im Konto die interne Konto-ID. Diese Einträge löscht sie nach einem Tag.
- **Sicherheitsprotokoll.** Das Sicherheitsprotokoll deines Kontos (siehe Abschnitt 4) hilft uns, dein Konto zu schützen und Missbrauch zu erkennen und aufzuklären.
- **Zugriffe unseres Teams.** Jedes Mal, wenn jemand aus unserem Team eine Antwort öffnet, wird das protokolliert.
<!-- if assisted.filing -->
  Jedes Mal, wenn jemand aus unserem Team die Angaben zu einem Antrag öffnet, um ihn über ein Formular oder per Post einzureichen, wird das ebenfalls protokolliert.
<!-- endif -->
- **Verschlüsselung.** Dein Name, dein Geburtsdatum, deine Kontaktdaten, deine Vollmacht und die Texte von Schreiben und Antworten sind mit dem Datenschlüssel deines Kontos verschlüsselt. Unsere Systeme nutzen ihn, um deine Anträge zu schreiben, und unser Team kann eine Antwort lesen, wenn sie einen Menschen braucht. Ohne diesen Schlüssel lesbar sind dein Wohnsitzland, ob du in Kalifornien wohnst, welche Broker deine Fälle betreffen, deren Status, Ergebnisse und Daten sowie die Domains von Absendern und Empfängern. Antworten, die wir keinem Konto zuordnen können, sind mit einem Schlüssel unseres Systems verschlüsselt. Passwörter, Wiederherstellungscodes, Einmalcodes und Sitzungstoken speichern wir nur als Hash oder Prüfwert.

Rechtsgrundlage für Ratenbegrenzung, Sicherheitsprotokoll und die Protokollierung der Teamzugriffe ist Art. 6 Abs. 1 lit. f DSGVO. Unsere berechtigten Interessen sind ein sicherer, verfügbarer Dienst und das Verhindern und Aufklären von Missbrauch.

## 12. Empfänger

- **Hosting-Anbieter:** {{hosting.provider}} ({{hosting.location}}) hostet in unserem Auftrag die Anwendung und ihre Datenbank.
<!-- if backup.provider -->
- **Datensicherungen:** {{backup.provider}} ({{backup.location}}) speichert in unserem Auftrag unsere verschlüsselten Sicherungen.
<!-- endif -->
- **E-Mail-Versanddienst:** {{mail.provider}} ({{mail.location}}) stellt in unserem Auftrag unsere E-Mails zu.
- **Empfang von Antworten:** {{inbound.provider}} ({{inbound.location}}) empfängt in unserem Auftrag die Antworten der Datenbroker.
<!-- if ai.unclearOnly -->
- **Einordnung unklarer Antworten:** {{ai.provider}} ({{ai.location}}) unterstützt in unserem Auftrag bei der Vor-Einordnung unklarer Broker-Antworten nach vorheriger Entfernung deiner Profildaten, Referenzen und Links, ohne Inhalte zu speichern oder zum Training zu nutzen.
<!-- endif -->
<!-- if ai.allReplies -->
- **Einordnung von Antworten:** {{ai.provider}} ({{ai.location}}) unterstützt in unserem Auftrag bei der Einordnung der Broker-Antworten nach vorheriger Entfernung deiner Profildaten, Referenzen und Links, ohne Inhalte zu speichern oder zum Training zu nutzen.
<!-- endif -->
- **Datenbroker:** Vor und nach der Unterschrift zeigt dir dein Konto namentlich und mit ihrem Land die Broker, die deine Anträge erhalten; unser öffentliches Datenbroker-Verzeichnis führt alle auf. Jeder erhält nur die in Abschnitt 7 beschriebenen Angaben.

Diese Dienstleister sind unsere Auftragsverarbeiter (Art. 28 DSGVO) und verarbeiten Daten nur nach unseren Weisungen.

<!-- if billing -->
**Zahlungsdienstleister:** Wählst du einen kostenpflichtigen Tarif, wickelt {{payment.provider}} die Zahlung ab; welche Daten er in welcher Rolle erhält, steht in Abschnitt 20.
<!-- endif -->

Wir verkaufen deine Daten nicht und nutzen sie nicht für Werbung.

## 13. Übermittlung in Länder außerhalb von EU und EWR

**Unsere Dienstleister** verarbeiten deine Daten in den in Abschnitt 12 genannten Ländern.
<!-- if providers.transferBasis -->
Für Dienstleister außerhalb von EU und EWR beruht die Übermittlung auf {{providers.transferBasis}}. Eine Kopie der Garantien bekommst du auf Anfrage an {{operator.email}}.
<!-- endif -->

**Anträge an Datenbroker.** Einige Datenbroker, die für dein Land relevant sind, haben ihren Sitz außerhalb von EU und EWR. Schicken wir einem solchen Broker einen Antrag, werden die Angaben in diesem Antrag und das PDF der Vollmacht in dieses Land übermittelt, auch in jeder Wiederholungsrunde. Vor der Unterschrift zeigt dir dein Konto das Land jedes Brokers, und du kannst jeden Broker abwählen.

- Vereinigtes Königreich: Angemessenheitsbeschluss der Europäischen Kommission, Durchführungsbeschluss (EU) 2021/1772, verlängert durch Durchführungsbeschluss (EU) 2025/2574.
- Schweiz: Angemessenheitsbeschluss 2000/518/EG.
- Kanada: Angemessenheitsbeschluss 2002/2/EG für Broker, die dem kanadischen Personal Information Protection and Electronic Documents Act unterliegen.
- Israel: Angemessenheitsbeschluss 2011/61/EU.
- USA: Angemessenheitsbeschluss (EU) 2023/1795 (EU-US Data Privacy Framework), nur für Broker auf der Data Privacy Framework List. Welche Broker auf dieser Liste stehen, erfasst unser Katalog noch nicht; wir behandeln deshalb alle US-Broker wie die Broker im nächsten Punkt.
- Alle anderen Länder, US-Broker und Broker, deren Land unser Katalog nicht erfasst: Es gibt keinen Angemessenheitsbeschluss und keine geeigneten Garantien. An diese Broker schicken wir Anträge nur, wenn du bei der Einrichtung ausdrücklich einwilligst (Art. 49 Abs. 1 lit. a DSGVO). Mögliche Risiken: Das dortige Recht gibt dir womöglich keine vergleichbaren Rechte, es gibt womöglich keine unabhängige Datenschutzaufsicht, an die du dich wenden kannst, und Behörden können dort womöglich auf die Daten zugreifen. Du kannst diese Einwilligung jederzeit in den Einstellungen widerrufen; danach schicken wir diesen Brokern keine neuen Anträge.

Die Angemessenheitsbeschlüsse listet die Kommission unter https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en.

## 14. Speicherdauer

- Einträge der Ratenbegrenzung: ein Tag.
- Einladungen: Die Adresse einer eingeladenen Person löschen wir, sobald sie ihr Konto bestätigt hat, sonst nach 30 Tagen.
- Registrierungen, die nie bestätigt werden: werden nach 7 Tagen gelöscht. E-Mail-Adressen, die du hinzufügst, aber nie bestätigst: werden nach 30 Tagen gelöscht.
- Sitzungen: werden mit Ablauf gelöscht. Einmalcodes: einen Tag nach Ablauf.
- Konto-E-Mails: Den Inhalt entfernen wir aus unserem System, sobald unser E-Mail-Anbieter sie angenommen hat, bei endgültig fehlgeschlagener Zustellung sofort.
<!-- if retention.mailProviderForDays -->
  Unser E-Mail-Anbieter bewahrt Zustellprotokolle {{retention.mailProviderDays}} Tage auf.
<!-- endif -->
<!-- if retention.mailProviderWhileDomain -->
  Unser E-Mail-Anbieter bewahrt Zustellprotokolle (Absender, Empfänger, Betreff, Zeitpunkte, Zustellstatus) auf, solange unsere Absenderdomain bei ihm eingerichtet ist.
<!-- endif -->
- Texte unserer Schreiben: werden 400 Tage nach ihrer Erstellung entfernt.
- Texte von Antworten: werden 180 Tage nach Eingang entfernt.
- Kopien eingehender E-Mails bei dem Anbieter, der sie für uns empfängt: werden sofort nach dem Speichern gelöscht.
- Datumsangaben, Status und Prüfsummen von Schreiben und Antworten: bleiben als Verlauf deines Falls erhalten, solange dein Konto besteht.
- Antworten auf Anträge eines gelöschten Kontos: Trägt eine E-Mail die Antwortadresse oder die Referenz eines solchen Antrags, speichern wir sie gar nicht, ordnen sie keinem anderen Konto zu und beantworten sie nicht.
- Andere E-Mails an unsere Antwortadressen, die wir keinem Fall zuordnen können: werden nach 30 Tagen vollständig gelöscht.
- Sicherheitsprotokoll: Jeder Eintrag wird {{retention.securityLogMonths}} Monate nach dem Ereignis gelöscht.
- Technische Protokolle unserer Server: {{retention.serverLogDays}} Tage. Sie enthalten keine Profildaten, können aber deine Konto-ID enthalten.
- Zugriffsprotokolle von Reverse Proxy oder Hosting-Anbieter: {{retention.accessLogDays}} Tage.
- Nachrichten, die du uns schickst: {{retention.supportMonths}} Monate nach Abschluss des Anliegens.
- Datensicherungen: {{retention.backupDays}} Tage. Die Schlüssel für deine Daten sichern wir getrennt und nur {{retention.keyBackupDays}} Tage.
- Alle übrigen Konto- und Profildaten, einschließlich der Vollmacht: solange dein Konto besteht.

Löschst du dein Konto, löschen wir sofort alle Konto- und Profildaten und deinen Datenschlüssel. Verschlüsselte Kopien in unseren Sicherungen löschen wir spätestens nach {{retention.backupDays}} Tagen; lesbar sind sie nicht mehr, sobald die Sicherung der Schlüssel nach {{retention.keyBackupDays}} Tagen abgelaufen ist. Bereits versandte Anträge bleiben bei den Empfängern, die sie nach dem Gesetz bearbeiten müssen.

<!-- if billing -->
Rechnungen und Buchungsunterlagen bewahren wir für die in Abschnitt 20 genannten gesetzlichen Fristen auf, auch nach einer Kontolöschung.
<!-- endif -->

## 15. Rechtsgrundlagen im Überblick

- **Art. 6 Abs. 1 lit. b DSGVO:** alles, was nötig ist, um den von dir gewünschten Dienst zu erbringen, darunter Konto, Profil, Vollmacht, Anträge, Antworten und die wöchentliche Zusammenfassung.
- **Art. 6 Abs. 1 lit. c DSGVO:** Verarbeitungen, zu denen uns eine rechtliche Pflicht zwingt, etwa die Beantwortung von Anfragen nach dem Datenschutzrecht, die Bestätigung nach einer Kontolöschung und die Aufbewahrung von Buchungsunterlagen.
- **Art. 6 Abs. 1 lit. f DSGVO:** Einladungen, Zugriffsprotokolle, Ratenbegrenzung, Sicherheitsprotokoll, Sicherheitshinweise, Protokollierung der Teamzugriffe, Nachrichten, die nicht dein Konto betreffen, und Daten anderer Personen in Antworten der Broker (Abschnitt 19). Unsere berechtigten Interessen sind die schrittweise Öffnung des Dienstes für eingeladene Personen, ein sicherer und verfügbarer Dienst, das Verhindern und Aufklären von Missbrauch, die Beantwortung von Nachrichten sowie die Bearbeitung und Dokumentation der Anträge unserer Nutzer.
- **Art. 9 Abs. 2 lit. f DSGVO:** besondere Kategorien personenbezogener Daten in Antworten der Broker (Abschnitt 8).
- **Art. 49 Abs. 1 lit. a DSGVO:** Anträge an Broker in Ländern ohne Angemessenheitsbeschluss, wenn du ausdrücklich eingewilligt hast (Abschnitt 13).

## 16. Deine Rechte

Du hast folgende Rechte:

- **Auskunft** (Art. 15 DSGVO): In deinem Konto kannst du alle Daten, die wir über dich speichern, als JSON-Datei exportieren: dein Konto und deine Einstellungen, dein Profil und deine Angaben, jede Vollmacht, die du unterschrieben hast (mit dem PDF), deine Anträge, Schreiben und Antworten mit ihren Daten, deine Sitzungen und dein Sicherheitsprotokoll. Die weiteren Informationen nach Art. 15 DSGVO bekommst du, oder wenn du den Export nicht nutzen kannst, auf Anfrage an {{operator.email}}.
- **Berichtigung** (Art. 16 DSGVO): Deine Angaben kannst du in deinem Konto ändern.
- **Löschung** (Art. 17 DSGVO): Du kannst dein Konto jederzeit löschen.
- **Einschränkung der Verarbeitung** (Art. 18 DSGVO).
- **Datenübertragbarkeit** (Art. 20 DSGVO): Auch dafür dient der JSON-Export.
- **Widerspruch** (Art. 21 DSGVO): siehe unten.
- **Widerruf der Vollmacht** jederzeit, in den Einstellungen oder per E-Mail; danach verschicken wir keine neuen Anträge (Abschnitt 6).
- **Widerruf einer Einwilligung** (Art. 7 Abs. 3 DSGVO): Du kannst eine Einwilligung jederzeit mit Wirkung für die Zukunft widerrufen; bereits verschickte Anträge bleiben davon unberührt.

Um deine Rechte auszuüben, schreib uns an {{operator.email}}.

### Widerspruchsrecht

Verarbeiten wir deine Daten auf Grundlage von Art. 6 Abs. 1 lit. f DSGVO, kannst du jederzeit aus Gründen, die sich aus deiner besonderen Situation ergeben, widersprechen. Wir verarbeiten die Daten dann nicht mehr, es sei denn, wir können zwingende schutzwürdige Gründe nachweisen, die deine Interessen, Rechte und Freiheiten überwiegen, oder die Verarbeitung dient der Geltendmachung, Ausübung oder Verteidigung von Rechtsansprüchen.

### Beschwerderecht

Du kannst dich bei einer Datenschutz-Aufsichtsbehörde beschweren, insbesondere in dem EU-Mitgliedstaat deines gewöhnlichen Aufenthalts, deines Arbeitsplatzes oder des Orts des mutmaßlichen Verstoßes (Art. 77 DSGVO). Für uns zuständig ist {{authority.name}}, {{authority.address}}, {{authority.website}}. Lebst du im Vereinigten Königreich, kannst du dich auch bei der Information Commission (ico.org.uk) beschweren; sie bittet in der Regel darum, dass du dich zuerst bei uns beschwerst. Lebst du in der Schweiz, kannst du dich an den Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten wenden (edoeb.admin.ch).

## 17. Automatische Einordnung von Antworten

<!-- if ai.disabled -->
Antworten der Datenbroker ordnen wir automatisch nach festen Textregeln in sieben Sprachen ein; dabei kommen weder ein lernendes Modell noch ein externer Dienst zum Einsatz.
<!-- endif -->
<!-- if ai.enabled -->
Antworten der Datenbroker ordnen wir vorrangig automatisch nach festen Textregeln in sieben Sprachen sowie wiedererkannten, anonymisierten Textmustern ein. Reicht das nicht aus und hast du die KI-Unterstützung in deinen Kontoeinstellungen nicht abgeschaltet, entfernen wir zuvor deine Profildaten, Referenzen, Links und sonstigen persönlichen Kennungen aus dem Antworttext und lassen den redigierten Text von einem nicht-lernenden Sprachmodell bei {{ai.provider}} ({{ai.location}}) ohne Speicherung der Inhalte und ohne Modelltraining vor-einordnen. Du kannst diese KI-Unterstützung jederzeit in deinen Einstellungen abschalten; dann ordnen nur die Textregeln deine Antworten ein.
<!-- endif -->
<!-- if ai.allReplies -->
Auch Antworten, die die Textregeln sicher einordnen, liest das Sprachmodell nach derselben Entfernung deiner Angaben gegen. Liest es eine Antwort anders, gilt seine Einordnung nur, wenn ein zweites Sprachmodell bei {{ai.provider}} sie bestätigt; sonst gilt die Antwort als unklar.
<!-- endif -->

Jede Einordnung führt ohne menschliche Prüfung zum nächsten Schritt: Eine bestätigte Löschung, die Antwort, dass keine Daten vorliegen, oder ein Sperrvermerk schließt den Fall bis zur nächsten Runde; eine erste Rückfrage zu deiner Identität beantworten wir mit einem Standardschreiben, das auf deine Vollmacht verweist und den Broker um seinen konkreten Zweifel bittet. Fragt ein Broker nach bestimmten Angaben aus deinem Profil, schicken wir sie ihm nur, wenn er sie nach eigener Angabe zur Zuordnung braucht oder du diese Art bei der Einrichtung erlaubt hast (Abschnitt 5); sonst bitten wir ihn in einem Standardschreiben, mit den bereits mitgeteilten Angaben zu suchen, und machen dabei keine Aussagen über dich. Kündigt ein Broker eine Fristverlängerung an, erinnern wir erst nach ihrem Ende. Verlangt ein Broker sein Formular oder die Vollmacht im Original, antworten wir einmal mit einem Standardschreiben oder lassen, wo das möglich ist, den Formular-Roboter einreichen (Abschnitt 7). Ist eine Antwort unklar, bitten wir den Broker einmal in einem Standardschreiben um eine eindeutige Antwort. Antworten von fremden Absendern verändern deinen Fall nicht. Besteht ein Broker auf einem Identitätsnachweis, lehnt er ab oder antwortet er auch nach der Erinnerung nicht, endet die Runde, und der Antrag geht in der nächsten Runde erneut raus. Unzustellbare E-Mails schicken wir nach einiger Zeit erneut. Aus unserer Sicht ist das keine Entscheidung im Sinne von Art. 22 DSGVO, weil sie dich nicht bewertet und keine rechtliche Wirkung für dich hat. Hältst du eine Antwort für falsch eingeordnet, schreib uns; dann prüft sie ein Mensch und öffnet den Fall bei Bedarf neu.

## 18. Änderungen

Wir passen diese Hinweise an, wenn sich der Dienst oder die Rechtslage ändert. Über wesentliche Änderungen informieren wir dich vorab per E-Mail. Das Datum der aktuellen Fassung steht oben auf dieser Seite.

## 19. Hinweise für Mitarbeitende von Datenbrokern und andere Personen

Wenn wir mit einem Datenbroker korrespondieren, verarbeiten wir Namen, E-Mail-Adressen, Funktionen und Nachrichten der Mitarbeitenden, die uns schreiben, sowie Daten weiterer Personen, die eine Antwort nennt, etwa vom Broker genannte Empfänger oder Personen in Kopie. Wir verwenden diese Daten nur, um den Antrag unserer Nutzer zu bearbeiten, das Ergebnis zu dokumentieren und die Antwort der Person anzuzeigen, die der Antrag betrifft. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse und das unserer Nutzer ist es, ihre Datenschutzrechte auszuüben und zu dokumentieren. Quelle ist die Antwort des Brokers. Texte von Antworten löschen wir 180 Tage nach Eingang. E-Mails an unsere Antwortadressen, die wir keinem Fall zuordnen können, löschen wir nach 30 Tagen. Hast du einen Bestätigungscode von uns bekommen, ohne ihn angefordert zu haben, hat jemand deine Adresse eingegeben; unbestätigte Adressen löschen wir nach 30 Tagen. Dir stehen die Rechte aus Abschnitt 16 zu, einschließlich des Widerspruchsrechts.

<!-- if billing -->
## 20. Zahlungen

Wählst du einen kostenpflichtigen Tarif, verarbeiten wir deinen Namen, deine Rechnungsanschrift, deine E-Mail-Adresse, deinen Tarif, Rechnungen und den Zahlungsstatus. Die Zahlung wickelt {{payment.provider}} ab und erhält dafür die nötigen Daten [als unser Auftragsverarbeiter / als eigener Verantwortlicher nach seinen Datenschutzhinweisen]. Deine vollständigen Karten- oder Kontodaten sehen wir nicht. Rechtsgrundlage ist Art. 6 Abs. 1 lit. b DSGVO, für die Aufbewahrung von Rechnungen und Buchungsunterlagen Art. 6 Abs. 1 lit. c DSGVO in Verbindung mit § 147 AO und § 257 HGB: Buchungsbelege wie Rechnungen bewahren wir 8 Jahre, Geschäftsbriefe 6 Jahre auf, jeweils ab dem Ende des Kalenderjahres, in dem sie entstanden sind. So lange bleiben diese Unterlagen auch nach einer Kontolöschung erhalten; sie enthalten keine Profildaten.
<!-- endif -->
