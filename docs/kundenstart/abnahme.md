# Abnahme: Kundenstart bei der konkreten Anfrage

Stand vor dem nativen CI-Lauf und der Veröffentlichung. Grundlage ist die [Spezifikation](spec.md), Panel-Basis `7852d996905dbeee0ccee8efcdb7f2e6b2f6fc5a`. Die Umsetzung ist lokal geprüft; **native Browserabnahme, finale Bilder und neuer HTTPS-Releasebeleg stehen noch aus**. Ein lokaler Build beweist weder einen Browserablauf noch eine Veröffentlichung.

| Anforderung | Umsetzung | Konkreter Nachweis / Status |
|---|---|---|
| 1. Erst speichern, eine kombinierte Mail unmittelbar versuchen | Bestehender Website-Intake speichert Anfrage und Zuordnung vor dem Receipt-Aufruf. Dauerhafter Mailjob und Wiederholungsschlüssel bleiben erhalten; kein zusätzlicher Mailweg. | Bestehende Intake-/Ausfalltests; [Kundenstart-Integration](../../tests/customer-start.test.mjs). Lokale Gesamtregression bestanden. Keine reale Mail ausgelöst. |
| 2. Richtiger Zugang und konkrete Anfrage | Neue Receipt-Mails enthalten Einrichtung oder normalen Login mit dem Ziel `/kunde#<UUID>` und erklären Wünsche, Nachrichten und Fotos. Die Portalliste übernimmt ID, WG-Nummer, Version und Status wie `getOrder` aus den maßgeblichen Datenbankspalten. Eingang und Wunschtermin bleiben unverbindlich. | [Kundenstart-Integration](../../tests/customer-start.test.mjs), neue und bestehende Konten, mehrere eigene Anfragen sowie fehlende und widersprüchliche Metadaten im JSON. |
| 3. Passwort speichern und direkt angemeldet sein | Passwort und frische revisionsgebundene Sitzung entstehen atomar. Setup-Grant wird verbraucht; Sitzungs- und Setup-Cookie bleiben als getrennte Header erhalten. Verifizierter Reset widerruft alte Sitzungen und erzeugt eine frische Sitzung. Einrichtung überschreibt kein bestehendes Passwort. | Kundenstart-/Setup-/Auth-Tests einschließlich Rollback, paralleler Einrichtung und Reset; [Header-Test](../../tests/http-headers.test.mjs). Nativer HTTPS-Cookienachweis für diesen Änderungsstand noch ausstehend. |
| 4. Ausschließlich eigene Daten, sichere Navigation | Strikte interne Kundenziele; Zielauswahl gewährt keine Berechtigung. Tokenpfadprüfung bleibt getrennt. Eine fremde aktive Sitzung überspringt den richtigen Einrichtungsschritt nicht. | [Weiterleitungs-Test](../../tests/customer-return.test.mjs), Kundenstart-/Setup-Tests: manipulierte Ziele, fremde Sitzung, abgelaufene und verwendete Grants. |
| 5. Kompakte Anfrageübersicht und Ergänzungen | Übersicht der konkreten Anfrage; vorhandenes Angabenformular, Chat und private Fotos mit klaren nächsten Schritten. Wünsche ersetzen weder ursprüngliche Angaben noch freigegebene Preise, Angebote oder Termine. | [Portal-UI-Tests](../../tests/portal-ui.test.mjs), vorhandene Portal-/Zugriffstests. Native Mobil-/Desktopansichten und Sichtprüfung noch ausstehend. |
| 6. WhatsApp als separater Kanal | Nachweislich hinterlegte Website-Nummer `4915233540284`; vorbefüllter allgemeiner Text enthält nur die Vorgangsnummer. Keine automatische Panelübertragung, keine Zugangstokens. | Portal-UI-Test zu Nummer, Text, sicherem neuen Fenster und Kanalhinweis. Kein WhatsApp-Versand ausgeführt. |
| 7. Bestand und Folgeprozesse erhalten | Additive Auth-Spalten, vorhandene Konten, Passwörter, Anfragen, Dateien und Kommunikationskanäle bleiben erhalten. Kein Umstellungsversand oder ungefragter Passwortreset. | Migrations-/Bestands-/Berechtigungsfälle und vollständige lokale Regression; [Standards-Review](standards-review.md). |
| 8. Getrennte Code-, Funktions- und Oberflächenabnahme | Lokale serverlose Prüfungen und unabhängige Reviews abgeschlossen. Neue Browserfälle sind vorbereitet und bleiben dem echten Linux-GitHub-CI vorbehalten. | [Spec-Review](spec-review.md), Standards-Review. CI, native Browserprüfung, Bilder und Veröffentlichung ausdrücklich noch offen. |

## Tatsächliche lokale Prüfungen

- Vollständige Regression nach der Portal-Korrektur: **1007/1007 bestanden**, keine Fehler, übersprungenen oder abgebrochenen Fälle; Laufzeit 90,307 Sekunden.
- Gezielte Backendprüfung **43/43**, Frontendprüfung **36/36**, unabhängige Sicherheitsnachprüfung **33/33**. Diese Auswahlen überschneiden sich und werden nicht addiert.
- Abschließende Typprüfung, Lint, Build, Diff- und Shellsyntaxprüfung bestanden. Kein lokaler Website-Server oder Browser wurde gestartet.
- Testkonten und Anbieterantworten sind synthetisch. Keine echten Kundenmails, Uploads, Rechnungen oder Kundenänderungen.

## Nachprüfung der nativen Testbefunde

Im ersten nativen CI-Lauf bestanden 143/149 Browserfälle. Die Testbeobachtung wurde für den sofortigen Chromium-Seitenwechsel korrigiert; echte Wire-Header, Cookies und Ziel-/Besitzprüfungen bleiben erhalten. Der zweite Lauf bestand 146/149 und deckte einen tatsächlichen Datenflussfehler auf: Bei frischen Website-Anfragen fehlte die separat gespeicherte WG-Nummer in der Portalliste. `ordersFor` übernimmt deshalb die kanonischen SQL-Metadaten nun wie `getOrder`. Das schreibt keine Bestandsdaten um und benötigt keine zusätzliche Migration.

Die neuen serverlosen Regressionen scheiterten vor dieser Korrektur und bestanden danach. 66/66 gezielte Backendprüfungen und 31/31 unabhängige Portal-/Kundenstartprüfungen bestanden. Der unabhängige Standardsreview bestätigte unveränderte Eigentums-, Testdaten- und Papierkorbfilter sowie den Schutz vor fremden Änderungswünschen bei widersprüchlichen JSON-IDs. Die vollständige Regression mit 1007/1007 Tests, Typprüfung, Lint und Build wurde anschließend erneut erfolgreich ausgeführt. Native CI muss den endgültigen Commit noch bestätigen. Die vorhandenen Bilder des fehlgeschlagenen Laufs sind nur vorläufige Layoutnachweise.

## Versand und Wiederherstellung

Der erste kombinierte Receipt-Versand wird bereits im vorhandenen Intake unmittelbar nach dem Speichern versucht. Der 15-Minuten-Hintergrundlauf ist dessen Wiederherstellungspfad, nicht die normale Wartezeit vor dem ersten Versuch. Erneut ausdrücklich angeforderte Setup-/Resetcodes und Ersatzlinks bleiben im vorhandenen Hintergrundversand; deren Versandrhythmus wird hier nicht geändert.

Gespeichert, vorgemerkt, vom Anbieter angenommen und tatsächlich zugestellt bleiben getrennte Zustände. Eine sofortige Posteingangszustellung wird nicht garantiert. Bei einem Fehler bleiben Anfrage und dauerhafter Mailjob erhalten. Sichere Wiederholungen verwenden innerhalb der bestehenden Frist denselben Inhalt und Anbieterschlüssel; unklare ältere Versände werden nicht blind wiederholt. Bereits vorbereitete verschlüsselte Mailinhalte werden nicht nachträglich ersetzt.

## Additive Migration und Veröffentlichung

`customerAuthSchema` ergänzt beim normalen Panelstart jeweils `return_to TEXT NOT NULL DEFAULT '/kunde'` in **`auth_customer_codes`** und **`auth_customer_setup_links`**, sofern die Spalte fehlt. Die Migration ist wiederholbar. Bestehende Tokens, Ablaufzeiten, Konten, Passwörter und Dateien werden nicht gelöscht oder zurückgesetzt. Alte Receipt-Links können ihren eigenen Vorgang aus der bestehenden serverseitigen Receipt-Zuordnung erhalten, ohne das Token oder den gespeicherten Mailinhalt auszutauschen.

1. Finalen Commit und dazugehörige vollständige Code-/native Browser-CI prüfen; Mobil-/Desktopbilder und Reviews zuordnen. Bestehenden Backup-/Rückfallweg verwenden.
2. Ausschließlich das Panel über den vorhandenen Hostinger-Weg veröffentlichen. Ein Push auf `main` führt erst nach den Code-/Browserprüfungen zum Job `Hostinger panel release`; ein Main-Merge ist daher eine Veröffentlichung.
3. Erst der tatsächlich erfolgreiche Releasejob mit „Hostinger-Panel veröffentlicht und über HTTPS geprüft: <Commit>“ belegt das neue Release. Aktive Commit-ID, HTTPS und vorhandene Kundenanmeldung getrennt nachweisen. Keine echten Kundenaktionen zu Testzwecken auslösen.

**Rückfall:** Den Paneldienst über den bestehenden Hostinger-Rückfallweg auf das vorherige geprüfte Release `7852d996905dbeee0ccee8efcdb7f2e6b2f6fc5a` zurückführen. Datenbank, Warteschlangen und Dateien weiterverwenden; keine alte Datenbankkopie über neue Kundendaten schreiben und keine destruktive Downmigration ausführen. Die zusätzlichen Spalten bleiben bestehen. Bereits gesetzte Passwörter und gespeicherte Anfragen bleiben erhalten; das bisherige Release verwendet wieder seinen bisherigen Anmeldeschritt. Unklare Mailjobs nicht durch neue Job-IDs oder Massen-Neuversand ersetzen.

## Websitepfad und Live-Zuordnung

Für diesen Anschlussauftrag wird die Website nicht verändert. Frisch geprüfter Website-main ist `b40e02445860d949527fbf7cd2a47b379efa6981`. Der letzte tatsächlich nachgewiesene Website-Release bleibt `ca4fbc77fb9aeda96bc4a6abe9d9d8208ff8c365`: [Deploylauf 43686103851](https://github.com/White-Gloss/glanz-buchung-meister/actions/runs/43686103851), Deployjob `132726873016`, erfolgreiche Aktivierung und Liveprüfung am 15.11.2026 um 06:36 UTC; späterer erfolgreicher [Production Smoke 43749723023](https://github.com/White-Gloss/glanz-buchung-meister/actions/runs/43749723023) um 18:58 UTC.

Die relevanten Website-Dateien `bookings.functions.ts`, `panel-intake.ts`, `rundum-workflow.ts`, `booking-delivery.ts` und `booking-crm.ts` sind zwischen diesem Release und dem neueren main unverändert. Ein neuerer Repository-main oder grüner CI-Lauf ist kein zusätzlicher Livebeleg. Der bestehende Website→Panel-Pfad und der bereits vorhandene erste Versandversuch bleiben erhalten.
