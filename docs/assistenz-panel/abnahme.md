# Assistenz-Panel: Umsetzungsstand und Abnahme

Stand vor finaler GitHub-Prüfung und Veröffentlichung. Basis und Abnahmekriterien: [Spec](spec.md). Offizielle Anbieterwege und Einschränkungen: [Integrationen](integrationen.md).

Gesamte lokale Prüfung des finalen Implementierungsstands: **1114/1114 Tests bestanden**, 0 Fehler/übersprungen/abgebrochen, 90,386 Sekunden. Lint, Typprüfung, Build, Server-/Releasesyntax und Diffprüfung erfolgreich. Ein im ersten Gesamtlauf gefundener Fehler der Stylesheet-Reihenfolge wurde korrigiert; der betroffene Test und anschließend die vollständige Suite bestehen. Unabhängiger Standards-/Sicherheitsreview und Spec-Review: keine offenen konkret belegten Findings. Commit-Abgleich und echte GitHub-Browser-/Releasebelege folgen separat.

## Anforderung → Umsetzung → Nachweis

| Anforderung | Umgesetzt | Konkreter Prüfnachweis |
|---|---|---|
| S1 Belegschließen | Eigene Bild-/PDF-Ansicht mit Schließen, Escape, Navigation, Fokus-Rückgabe und Download-Ausweg; Analyseabbruch räumt Dialog und Anfragen auf | `receipt-stability`, `receipt-preview`, `receipt-preview-http` Tests; native CI-Fälle `assistenz-panel-receipts` |
| S2 Aufgabenintegrität | Datum/Berlin-Zeit/DST prüfen, Verknüpfungen erhalten, Timer beim Verlassen aufräumen | `mailbox-center`, `calendar-sources-ui` Tests |
| A1 Lokale Schnelleingabe | Gboard-fähiges Textfeld, lokale Befehlsregeln, bearbeitbare Vorschau, bestehende Notiz-/Aufgaben-API, Wiederholungsschutz und ehrlicher unklarer Speicherstatus | `quick-entry`, `quick-entry-ui`; native `assistenz-panel-quick-entry` |
| A1 Kundenantworten/Preise | Lokale Antwortvorlagen in E-Mail-Leser/Editor; eigener Katalog und bewusst geöffnete Websuche getrennt | Lokale UI-/Parsertests: keine externe KI, keine erfundenen Preise/Zusagen; tatsächliche Marktpreisrecherche wird nicht behauptet |
| A2 ChatGPT ohne Schlüssel | Offizieller Partnerweg recherchiert und dokumentiert; **nicht eingebunden**, da Registrierung/Freischaltung für gehostete App fehlt | Offizielle Quellen in `integrationen.md`; lokale Vorlagen sind ausdrücklich keine ChatGPT-Inferenz |
| M1 Separate E-Mail-Ansichten | Lokale Kategorien für Rechnungen, Belege/Zahlungen, Kundenanfragen, Termine, Lieferanten/Bestellungen und Sonstiges | `mail-categories`: INBOX-IDs/Zähler, Originaldaten, Lesestatus und Arbeitsordner unverändert; native `assistenz-panel-mail` |
| M2 Bewertungslinkknopf | Bei ausgestellter Rechnung; Einwilligung, Adresse, HTTPS-Link, Rechte und Sende-Freigaben prüfen; ein gemeinsamer `review`-Job | `review-mail`: paralleler Klick + Hintergrund, unklarer Versand, fehlende Freigaben; native `assistenz-panel-review-mail` |
| C1 Kamera-Schnellzugriff | Gut erreichbare Aktion, nativer Dateipicker, vorhandene Dateiprüfung/12 MiB, eindeutiger Rückweg | `receipt-capture`; native UI mit synthetischer Dateiauswahl; keine physische Kamera geprüft |
| C2 WhatsApp-Belege | Bewusste Einzelübernahme und ausdrücklich konfigurierte Automatik für künftige Eingänge ausgewählter Absender; private ungeprüfte Belege | `whatsapp-documents`: Nachrichten-Dedupe, Wiederaufnahme, MIME/Signatur/SHA/Limit, Quellen-/Verbindungswechsel, Kanzleischutz; Meta-Prüfmodusregression |
| K1 Erinnerungen | Datum, Uhrzeit, Typ, lokale Alarmprüfung, Pushzustände und explizite erneute Vormerkung | Öffentliche `mailbox-center` Fälle für fehlendes Gerät/Fehler/Rennen, `calendar-sources-ui` Lifecycle; native Reminderfälle |
| K2 Mehrkalender | Lesende Google-Quellen mit Namen/Farbe, lokalem Cache, Anzeige/Automatik und Fehler-/Zeitstempeln; bestehender Auftragskalender erhalten | `calendar-sources`: Rechte, Pagination, Delta, 410, Löschung, Grenzen und konkurrierende Änderung; native Quellen-UI |
| K3 FamilyWall | Offiziellen FamilyWall-iCal→Google-Aboweg im Kalender erklärt; anschließend dort sichtbare Google-Quelle auswählbar | Offizielle Quelle und vorhandene Google-Lesestrecke; tatsächliches FamilyWall-Abonnement nicht eingerichtet oder live geprüft |
| Q1 Live-Konfiguration | Bestehendes MCP-Dashboard um begrenzte gespeicherte Kalender-/WhatsApp-Bereitschaft erweitert | `mcp-delivery`: keine Tokens, Nummern, Kundennamen, Anbieteraufrufe oder Geschäftsdatenänderungen; Live-Aufruf nach Release |

Die neuen Browserfälle verwenden tatsächliche Anwendungs-/UI-Seams mit synthetischen Daten, kontrollierten Anbieterantworten und Desktop-/Mobilgrößen. PNG-Originale und ausgewählte kompakte JPEGs werden als GitHub-Artefakt aufbewahrt. Keine Testnachrichten an echte Kunden. Testmengen einzelner Läufe überschneiden sich und werden nicht addiert.

## Konfiguration und Betrieb

- Lokale Schnelleingabe, Mailkategorien, Belegvorschau und Kamera-Dateiaufnahme benötigen keinen neuen API-Schlüssel. Eine Kameraaufnahme ist ein einzelnes Bild, keine automatisch erkannte mehrseitige OCR-Datei.
- Vorhandene externe KI bleibt separat mit ihrer bisherigen Inhaltsfreigabe erhalten. Die neue lokale Assistenz aktiviert sie nicht automatisch.
- Bewertungsbutton nutzt den vorhandenen HTTPS-Bewertungslink und vorhandene Versandfreigaben. Ohne Kundeneinwilligung ist er gesperrt. Kein zusätzlicher automatischer Versand durch das Release.
- Zusätzliche Google-Kalender benötigen eine erneute Google-Zustimmung mit Kalenderlisten-/Ereignis-Leserechten. Danach Quellen auswählen. Bestehende Tokens werden durch ein bloßes Release nicht neu ausgestellt oder gelöscht; der bisherige schreibende Geschäftskalender bleibt bestehen.
- Familien-/FamilyWall-Kalender müssen dem verbundenen Google-Konto tatsächlich zugänglich sein. Kein Zugriff auf private fremde Konten ohne Freigabe. Keine direkte FamilyWall-Schreib-API implementiert.
- WhatsApp-Automatik benötigt eine gültige bestehende Business-Verbindung sowie eine ausdrücklich aktivierte Regel je vorhandener Unterhaltung. Das Release aktiviert keine Absender. Private WhatsApp-Chats sind kein zugänglicher Hintergrunddatenbestand.
- Erinnerungen brauchen ein freigegebenes Push-Gerät. Hintergrundprüfung etwa alle 15 Minuten; Ton nur in der geöffneten geeigneten App. Keine garantierte minutengenaue OS-Weckerfunktion bei offline/gesperrtem Gerät.

## Additive Schemata

Die bestehende Anwendungsinitialisierung ergänzt Aufgaben-/Reminderfelder und legt `calendar_sources`, `calendar_cached_events`, `whatsapp_document_sources` und `whatsapp_document_imports` an. Keine vorhandenen Kunden-/Beleg-/Maildaten werden gelöscht. Kalendercache ist vom Auftragskalender getrennt. WhatsApp-Originale bekommen einen atomaren internen Importnachweis und bleiben von der automatischen Kanzleifreigabe ausgeschlossen.

## Veröffentlichungsfolge und Rückfall

1. Vollständige Code-, Typ-, Lint-, Build- und Syntaxprüfung; getrennte unabhängige Reviews.
2. Draft-PR gegen frischen Main, echte Linux-GitHub-Browserprüfung und Screenshotabnahme; gefundene Fehler korrigieren und betroffene Prüfungen wiederholen.
3. Geprüften Stand über den vorhandenen Main-/Hostinger-Weg veröffentlichen. Tatsächlichen Publish-/HTTPS-Logbeleg und exakten Workflow-Commit kontrollieren.
4. Live die vorhandene Panelverbindung und neue gespeicherte Kalender-/WhatsApp-Konfiguration lesen. Provider-/Gerätefreigaben und verbleibende Blocker getrennt berichten. Keine echten Kunden zum Test anschreiben.

Rückfall durch geprüften Revert über denselben CI-/Releaseweg auf die bekannte Basis. Zusätzliche Tabellen/Spalten bleiben erhalten; kein destruktiver Schema-Rückbau und keine Wiederherstellung alter Datenbankdateien über neue Kundendaten. Kalendercache und Importnachweise behalten. Bei deaktiviertem Feature bleiben bereits gespeicherte Belege private Originale. Laufende Providerjobs nicht blind erneut auslösen.

Finale Gesamtzahlen, CI-/PR-/Release-Links, Screenshots und tatsächliche Live-Befunde werden in der PR und im Abschlussbericht ergänzt. Dieser Zwischenstand behauptet keine vollständige Umsetzung der blockierten ChatGPT-/Anbieter-/Gerätefunktionen.
