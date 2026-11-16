# Spec-Review: Kommunikation direkt an der Anfrage

Geprüft: Arbeitsdiff einschließlich neuer Dateien gegen die fest aufgelöste Basis `14262776e669132a465dd90ec8d74ecd046fc713`. Quelle: `docs/anfrage-kommunikation/spec.md`; ausschließlich Spec-Achse. Keine lokalen Server, Browser oder Kundenaktionen ausgeführt.

## Ergebnis

Keine verbleibende wesentliche Spec-Abweichung im geprüften Code. Beide zuletzt gemeldeten P2-Statusfehler wurden nachgeprüft und behoben: Historische inaktive Chats versprechen keinen geplanten Hinweis (`server/chat.mjs:291`, Regression `tests/chat.test.mjs:344–353`); nach Ablauf des 14-Tage-Fensters wird kein Hintergrundretry mehr versprochen (`server/chat.mjs:300`, Regression ab `tests/chat.test.mjs:367`). Neue tatsächliche Nachrichten können neue Hinweise mit aktuellem Zugang auslösen, ohne alte unsichere Inhalte erneut zu versenden.

## Geprüfte Umsetzung

- Anforderungen 1–3: Betreiberkarte vor den Detailbereichen, lesende Summary, explizites Öffnen des vorhandenen Threads, bearbeitbare Vorlagen ohne automatischen Versand; Kundenkarte direkt nach dem Anfragestatus, Text und private Fotos vor einem Angebot.
- Anforderungen 4–5, 7: Erste ausdrückliche Betreiberantwort aktiviert den vorhandenen sicheren Zugang; weder Widerruf noch historische nicht eingeladene Chats werden durch Hintergrundläufe reaktiviert. Benachrichtigung unterscheidet Speicherung, Annahme und unbestätigte Zustellung. Passwörter und bestehende Kommunikationskanäle bleiben erhalten.
- Anforderung 6: Original-ID und Payload bei Retry, fremde oder geänderte Wiederholung zurückgewiesen; Entwürfe bleiben beim Formularspeichern erhalten. Navigation und laufender Versand geschützt.

Im Review korrigiert: Kunden-Summary verrät nach Widerruf keinen Nachrichtentext (`server/chat.mjs:273–279`, Test ab `tests/chat.test.mjs:237`); alte unsichere Hinweise blockieren neue Nachrichten nicht dauerhaft (`server/chat.mjs:376–443`, Tests ab Zeile 311); BFCache-Rückkehr erhält Unterhaltung und Entwurf (`public/kunde.js:235–237`, `tests/portal-ui.test.mjs:260`). Die Zugangsabsicht einer neuen Betreiberantwort wird mit der Nachricht dauerhaft gespeichert (`server/chat.mjs:210–212`), sodass ein Prozessabbruch die Benachrichtigung nicht verliert.

## Noch erforderliche Nachweise

Anforderungen 8–9: Der vollständige lokale Prüflauf läuft beim Hauptagenten. Die neuen nativen Chromium-/Firefox-/WebKit-Prüfungen und Desktop-/Mobilbilder sind vorbereitet, aber noch nicht als erfolgreich ausgeführt oder visuell abgenommen bestätigt. Danach finalen Commit prüfen und tatsächlichen Hostinger-Release mit vorgeschriebener HTTPS-Logzeile nachweisen. Dieser Bericht bestätigt noch keine Veröffentlichung und keine reale Kunden-E-Mail-Zustellung.

## Nachprüfung FLOW003

Delta gegen `fe08b07abae8a0c37d736557a47ad09fabc40776`: ausschließlich `browser-tests/customer-journey.test.mjs`. Die Anpassung ist sachgerecht: Bei Zielen nach der Navigation bleiben die bisherigen 8 px Mindestabstand erhalten; die davor platzierte Chatkarte muss vollständig mindestens 8 px oberhalb liegen. Zusätzlich werden Headerabstand, vollständig sichtbare Überschrift und tatsächliche Trefferfläche geprüft (Zeilen 9–16, 38–41). Alle sechs Sprungziele, Breiten, Farbschemata und die Schreibfreiheit der Navigation bleiben geprüft. Keine bloße Fehlerausblendung gefunden; keine Produktänderung. Der erneute native CI-Lauf muss dies noch bestätigen.
