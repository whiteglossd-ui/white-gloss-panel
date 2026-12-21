# Bildbeleg Etappe 2E-5 Mitarbeiter im Bereich „Webseite & Preise“ (21.12.2026)

Die 7 Bilder stammen aus dem Artefakt `panel-browser-evidence` des GitHub-Laufs 50876554199.
Der Lauf gehört zu Commit `e35ccd6`. Die Jobs `check` und `browser` sind grün.

Die Bilder zeigen nur synthetische Daten:
- das Prüfkonto `staff@example.invalid`,
- die Startwerte des Datenkerns,
- eine aktive Beispiel-FAQ und einen Mitarbeiter-Entwurf (beide „Testdaten“).

Nichts davon ist veröffentlicht, das V10-Gate ist zu. Es wurde kein lokaler Server gestartet. Es sind keine Kundendaten sichtbar.

Erzeugt hat sie `browser-tests/datenkern-ui.test.mjs` über die echte Anwendung:
- die Mitarbeiterseite `/mitarbeiter` mit Sitzung `__Host-wg-team`,
- der Weg `/api/team-work/datenkern/*`,
- Dateien aus `dist/client`,
- Schalter nur in der Prüfung an.

Namensschema: `datenkern-2e5-mitarbeiter-<Ansicht>-<Breite>[-dunkel].png`. Handy-Bilder haben dreifache Pixeldichte.

| Ansicht | Handy 390 px | Desktop 1366 px |
| --- | --- | --- |
| Übersicht als Mitarbeiter: Einstieg geöffnet, V10-Gate, kein Veröffentlichen, Reiter in einer Zeile | `uebersicht-390-dunkel` | `uebersicht-1366-dunkel` |
| FAQ-Entwurf im Formular (ohne Statuswahl) | `faq-neu-390-dunkel` | `faq-neu-1366-dunkel` |
| Entwurf gespeichert: Status „Entwurf“; der freigegebene Eintrag ist nur für Lars änderbar | `gespeichert-390-dunkel` | `gespeichert-1366-dunkel` |
| Schalter aus, Mitarbeiter mit Recht: kein Einstieg | `schalter-aus-390` | – |

Der erste Lauf 50842387651 (Commit `7dbb23d`) war ebenfalls grün. Seine Bilder zeigten bei 390 px die Reiter in drei Zeilen.
Behoben ist das in `e35ccd6` (D126). Die Bilder hier stammen aus dem Lauf danach.
