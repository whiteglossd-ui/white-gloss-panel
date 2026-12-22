# Bildbeleg Etappe 2E-4 „Webseite & Preise“ als eigene Seite (21.12.2026)

Die 13 Bilder stammen aus dem Artefakt `panel-browser-evidence` des GitHub-Laufs 50835345882
(Commit `74202c7`, Jobs `check` und `browser` grün). Sie zeigen ausschließlich synthetische Daten:
Startwerte des Datenkerns, zwei Beispiel-FAQ („Testdaten“) und für den Wertediff den Testwert Classic 169 → 219 €
(nur im Prüf-Browser, nicht veröffentlicht, V10-Gate zu). Es wurde kein lokaler Server gestartet, es sind keine Kundendaten sichtbar.

Erzeugt von `browser-tests/datenkern-ui.test.mjs` über die echte Anwendung: Route `/webseite-preise`, Dateien aus `dist/client`,
Schalter nur in der Prüfung an. Namensschema: `datenkern-2e4-<Ansicht>-<Breite>-<dunkel|hell>.png`.
Handy-Bilder mit dreifacher Pixeldichte.

| Ansicht | Handy 390 px | Desktop 1366 px |
| --- | --- | --- |
| Übersicht (Betreiber) | `uebersicht-390-dunkel`, `uebersicht-390-hell` | `uebersicht-1366-dunkel`, `uebersicht-1366-hell` |
| Veröffentlichen-Dialog (erste Freigabe) | `veroeffentlichen-390-dunkel` | `veroeffentlichen-1366-dunkel` |
| Wertediff mit Pflicht-Häkchen (offen) | `wertediff-390-dunkel` | `wertediff-1366-dunkel` |
| Häkchen gesetzt, Veröffentlichen möglich | `haekchen-390-dunkel` | `haekchen-1366-dunkel` |
| Mitarbeiter-Ansicht (bis 2E-5 über die Prüf-Schnittstelle) | `mitarbeiter-uebersicht-390-dunkel` | – |
| Panel-Startseite mit Schalter an (unverändert) | `startseite-390` (mit Handy-Leiste) | `startseite-1366` |

Weitere Bilder (FAQ, Fotos, Preise, Paket bearbeiten, Protokoll, helle Dialoge) liegen im Artefakt des Laufs.
