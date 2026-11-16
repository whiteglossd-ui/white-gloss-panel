# Assistenz-Panel: Anforderungen und modulare Roadmap

Auftrag vom 16.11.2026: Analyse, Umsetzung, Prüfung und Veröffentlichung. Basis frisch geprüft: Main `0b3b536d6c35f464a0d5226b305747566905b18b`, erfolgreicher Hostinger-Release am 16.11.2026 02:27 UTC. Bestehende CI dieses exakten Baums: 1028 Code-/149 Browsertests. Panel-App verbunden mit Betreiber-Lesezugriff; Profil ist kein Funktionsnachweis. Neue Implementierung auf eigenem Branch.

Gboard wird als installierte mobile Tastatur samt Diktat verstanden. Die Panel-Web-App kontrolliert weder Tastatur noch deren Spracherkennung. Alle Änderungen bewahren Kundenkonto, Anfragen, Dateien, Original-E-Mails und bestehende Freigaben. Verarbeitung möglichst im Browser bzw. eigenen Panelserver; keine neue externe KI-Übertragung ohne ausdrücklichen Vorgang. Keine echten Kundenmails zu Testzwecken.

## Priorisierte Module und Abnahme

| ID | Priorität / Modul | Abnahmekriterium |
|---|---|---|
| S1 | P0 Beleg-Stabilität | Schließen, Escape/Zurück, Navigation und verspätete Analyseantworten hinterlassen keine blockierte Oberfläche. Belegvorschau hat einen eindeutigen Rückweg; keine pauschale Lockerung von Frame-/Kamera-/Mikrofonschutz. Geräteabsturz nur als bestätigt bezeichnen, falls tatsächlich reproduziert. |
| S2 | P0 Erinnerungsintegrität | Reale Datums-/Zeitvalidierung, Verknüpfungen bei Teiländerungen erhalten, verschobene/erledigte Aufgaben korrekt behandeln, keine verlassenen Timer. Kein Erfolgsstatus bei fehlendem Push-Gerät oder fehlgeschlagenem Anbieteraufruf. |
| A1 | P1 Lokale Assistenz | Schlüsselunabhängige bearbeitbare Eingabe für Notizen/Aufgaben, mit Gboard nutzbar. Eindeutige Spracheingaben als lokale Regeln erkennen; Unklarheiten nicht still speichern. Kundenantwortvorlagen ohne unbelegte Zusagen. Eigene Katalogpreise von tatsächlicher Marktpreisrecherche unterscheiden. Lokale Regeln nie als ChatGPT ausgeben. |
| A2 | Externer Freischaltblocker: ChatGPT | Offiziellen Sign-in-with-ChatGPT-Weg prüfen. Keine ChatGPT-Cookies/Passwörter wiederverwenden und keine Client-ID erfinden. Wenn gehostete App-Zulassung fehlt, konkret dokumentieren; bestehende externe KI nicht heimlich umkonfigurieren. |
| M1 | P1 Separate Mailansichten | Rechnungen, Belege/Zahlungen, Kundenanfragen, Termine, Lieferanten/Bestellungen und Sonstiges lokal einordnen. Bestehender Posteingang, Originalordner, Lesestatus und gemeinsame Eingangsübersicht unverändert. Als lokale Zuordnung kenntlich machen, keine fingierte Modellkonfidenz. Konten/Testbereiche und Papierkorb/Spam respektieren. |
| M2 | P1 Bewertungslink | Nach tatsächlich ausgestellter nicht stornierter Rechnung auf bewussten Knopfdruck versenden. Vorhandene Einwilligung, gültige konfigurierte HTTPS-Adresse und Sende-Freigaben beibehalten. Manueller und automatischer Versand verwenden denselben wiederholungsfesten Job. Anbieterannahme nicht Zustellung nennen. |
| C1 | P1 Beleg-Schnellzugriff | Kamera-Dateiaufnahme aus gut erreichbarer Panelaktion, bestehende Dateigrenzen und Validierung erhalten. Abbruch ohne Upload, Mehrfachklickschutz, verständliche Fehler, Rücksprung zur gespeicherten Datei. Keine automatische externe OCR. |
| C2 | P2 WhatsApp-Belegstrecke | Bestehende autorisierte Business-Schnittstelle nutzen; Dokumentimport begrenzt, wiederholungsfest, nachprüfbar und intern ungeprüft. Automatik nur für ausdrücklich ausgewählte Belegquellen; keine pauschale Umdeutung von Kundenfotos. Neue Importquelle nicht automatisch der Kanzlei freigeben. Private Chats und fehlende Meta-Zugänge als Grenze dokumentieren. |
| K1 | P1 Reminder | Datum, Uhrzeit und Typ, klarer fälliger/fehlgeschlagener/angenommener Status, sichere Wiederholung und lokaler Alarm-Lifecycle. Hintergrundtakt ehrlich angeben. Browser-Push ist kein garantierter nativer Systemwecker. |
| K2 | P2 Mehrkalender | Separate lesende Kalenderquellen mit Namen/Farbe und Synchronisierungsstatus. Vorhandene schreibende Auftragskalenderfunktion erhalten. Google-Kalenderauswahl, begrenzter lokaler Cache, Pagination, Löschungen, Berechtigungs-/Tokenfehler und Zeitzonen berücksichtigen. Externe Termine ändern keine Aufträge. |
| K3 | Einrichtungsabhängig: FamilyWall | Google-Familienkalender und FamilyWall getrennt benennen. Nur offiziell unterstützte Verbindung bzw. tatsächlich vorhandene Freigabe nutzen; keine erfundene FamilyWall-API. Quellenprüfung und verbleibende Einrichtung dokumentieren. |
| Q1 | P0–P2 Prüfung/Release | Öffentliche Anwendungstests mit synthetischen Daten, Code-/Typ-/Buildprüfung, echte bestehende GitHub-Browserprüfung inkl. Mobilansichten. Unabhängiger Review, begrenzte PRs soweit sinnvoll, exakter Hostinger-/HTTPS-Nachweis. Implementiert/getestet/veröffentlicht/live verifiziert getrennt berichten. |

## User Stories

1. As the operator, I want closing a receipt view to return me to my work, so that I can continue without restarting the app.
2. As the operator, I want cancelled analysis to stop affecting the screen, so that old results cannot overwrite my current work.
3. As the operator, I want to dictate a note or task with my keyboard, so that I can capture information quickly on my phone.
4. As the operator, I want to review parsed text and dates before saving, so that ambiguous dictation cannot create the wrong reminder.
5. As the operator, I want useful customer reply drafts from known facts, so that I can respond without inventing promises or prices.
6. As the operator, I want own catalog prices and external research clearly distinguished, so that I know the source of a price.
7. As the operator, I want extra email categories while keeping my normal inbox, so that no message disappears from my usual workflow.
8. As the operator, I want a review request button after an invoice, so that I can send the configured link once with the required customer permission.
9. As a customer, I want repeated clicks or retries not to send duplicate review emails, so that communication remains predictable.
10. As the operator, I want a camera shortcut with clear upload feedback, so that I can save receipts without searching menus.
11. As the operator, I want selected WhatsApp receipts imported once as unreviewed documents, so that I can classify them safely later.
12. As the operator, I want incoming WhatsApp files kept internal until reviewed, so that unrelated files are not automatically shared with my accountant.
13. As the operator, I want reminders with a date, time and type, so that I can distinguish calls, appointments and tasks.
14. As the operator, I want failed or unavailable notifications shown honestly, so that I do not rely on an alarm that was never accepted.
15. As the operator, I want tasks to retain their customer links when edited, so that I keep the context of my work.
16. As the operator, I want external calendars shown by source and color, so that I can compare family and business availability.
17. As the operator, I want sync errors and authorization requirements visible, so that stale calendar data is not mistaken for current availability.
18. As the operator, I want the existing business calendar and customer records preserved, so that adding private calendar views cannot change customer commitments.
19. As the operator, I want supported account-based ChatGPT access clearly distinguished from local templates, so that I understand what is actually available.

## Architektur und Testentscheidungen

Bestehende kleine Browsermodule, lokale SQLite und geschützte Betreiber-API verwenden. Neue Funktionen nach Fachbereich isolieren; gemeinsame bestehende Dateien nur an nötigen Integrationspunkten ändern. Server-seitige Berechtigung/Origin/Dateiprüfung bleiben maßgeblich. Originaldaten weder verschieben noch löschen. Additive Schemata und reversible Codeänderungen bevorzugen; neue externe Zugänge bleiben erforderlich, wenn Anbieter sie verlangen.

Tests am vorhandenen `createApplication`- und tatsächlichen UI-Modulseam: Modal-Abbruch/Rennen, Notiz-/Aufgabenspeicherung, Mailansichten ohne Inboxmutation, Review-Versandrennen, Dateiimport-Deduplizierung, Rechte, Reminderfehler, Kalenderpagination/Delta/Tokenfehler. Keine lokalen Website- oder Browser-Server. Native Browser ausschließlich vorhandener Linux-GitHub-Lauf. Screenshots mit synthetischen Daten; Emulation und echte Geräte trennen.

## Grenzen und Freigabe

Der Nutzer hat Umsetzung, Tests, eigenständige technische Freigabe und Veröffentlichung ausdrücklich beauftragt. Kein zusätzlicher routinemäßiger Freigabeschritt. Neue reale Kunden-E-Mails werden erst durch den späteren bewussten Betreiberknopfdruck gesendet; für Tests nur kontrollierte Adapter. Keine ChatGPT-Partnerzulassung, Google-/Meta-Zugangsdaten, FamilyWall-Feeds, Preise oder Testergebnisse erfinden. Kein Scraping persönlicher WhatsApp-Chats, keine Systemweckergarantie für eine Web-App und keine fingierte lokale Spracherkennung. Blockierte externe Module bleiben sichtbar offen, unabhängige Arbeiten werden abgeschlossen.

Finale Umsetzung-/Nachweismatrix, Quellen, Konfigurationsschritte und Rückfallplan werden beim Abschluss ergänzt.
