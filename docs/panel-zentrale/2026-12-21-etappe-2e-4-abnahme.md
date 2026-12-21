# Abnahmebericht Etappe 2E-4: Oberfläche ausliefern (eigene Seite)

Stand 21.12.2026. Branch `claude/etappe-2e-4-oberflaeche`, Draft-PR #114 gestapelt auf #113 (2E-3, Head `be646ab`, CI grün, von Muse abgenommen).
Grundlage: [Verdrahtungsplan 2E](2026-12-21-etappe-2e-plan.md) §2.2 (Schritt 2E-4) und die
[Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md) (T4.1–T4.5, Gegenproben G19–G21).
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt). V10-Gate zu, live bleiben 149/349/899 €.
`public/app.js`, Handy-Leiste (O13), O1, O2, O7–O13 und D41 nicht angefasst. 2E-6 (Menüpunkt) nicht gebaut.

## 1. Ergebnis in Kürze

| Teil | Ergebnis |
| --- | --- |
| Build | `src/datenkern-ui.mjs` und `.css` liegen nach dem Build in `dist/client`. Das Server-Bündel `dist/server/index.js` hat 0 × `dk_` und 0 × `datenkern`. |
| Seite | Neue Seite `/webseite-preise` (`public/webseite-preise.html`). Nur der Betreiber sieht sie, nur mit Schalter an. Ohne Schalter: 404. Kunde: 404. Ohne Anmeldung: die übliche Anmeldung. |
| Dateien | Seite, Startskript, Modul und Stile laufen durch **eine** Sperre. Kunden und Unangemeldete bekommen nicht einmal den Code der Oberfläche. |
| Startskript | `public/webseite-preise.js` holt die Rolle vom Server (`GET /api/datenkern/rolle`, nur Anzeige, D43) und bindet `mountDatenkernUi` ein. Kein Inline-Skript, kein Inline-Stil (CSP). |
| Browser-Test | Läuft jetzt über die echte Anwendung und `/webseite-preise` statt `/__2d/`. 390 und 1366 px, dunkel und hell: Übersicht, Veröffentlichen-Dialog mit Wertediff und Häkchen, keine CSP-Fehler, Bilder. Nur in der CI. |
| Startseite | Unverändert: kein Menüpunkt, Handy-Leiste wie vorher. `public/app.js` nicht angefasst (2E-6 = Lars-Gate). |

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `public/webseite-preise.html` | Neu. Lädt `theme.js`, die Panel-Stile, `datenkern-ui.css` und das Startskript als Modul. Kein `<style>`, kein `style=`, keine `on…=`-Attribute. `noindex,nofollow`. Link „Zurück zum Panel“. |
| `public/webseite-preise.js` | Neu. Fragt die Rolle beim Server ab und hängt den Bereich ein. Bei einem Fehler bleibt die Meldung des Servers sichtbar („… Nichts geändert.“). |
| `src/datenkern-ui.css` | Seitenrahmen `.dk-page*` (Abstände, 44-px-Link). Der Bereich selbst ist unverändert. |
| `scripts/build.mjs` | Zwei Kopierzeilen: Modul und Stile nach `dist/client`. |
| `server/datenkern-schalter.mjs` | `isDatenkernPagePath` und `datenkernPage`: die Sperre für Seite und Dateien. Lädt kein Datenkern-Modul. |
| `server/application.mjs` | Die öffentliche Auslieferung von Skripten und Stilen nimmt die vier Datenkern-Dateien aus. Nach der Anmeldung führt die Route zu `datenkernPage`. |
| `server/datenkern-api.mjs` | Neue Leseroute `GET /api/datenkern/rolle` → `{rolle}` aus der Anmeldung. |
| `browser-tests/harness.mjs` | Neue Option `datenkern:true` setzt den Schalter nur für diese Prüfung. Standard: aus. |
| `browser-tests/datenkern-ui.test.mjs` | Neu geschrieben: echte Seite, echte Route, echte Dateien (T4.4, T4.5). |
| Tests | Neu `tests/datenkern-seite.test.mjs` (8 Tests). Fünf ältere Prüfungen bewusst angepasst (D117). |

Nicht geändert: Datenkern-Schema (bleibt Version 2), Rechte, Engine, `public/app.js`, `public/index.html`, `public/sw.js`,
Handy-Leiste, Webseiten-Repo, Server.

## 3. Tests (vorher → nachher)

| Test | Was er belegt | Alter Code `be646ab` | Neu |
| --- | --- | --- | --- |
| T4.1 Build | Modul, Stile, Startskript und Seite in `dist/client`, unverändert kopiert. Server-Bündel 0 × `dk_`, 0 × `datenkern`. | rot | grün |
| T4.2 Betreiber | Seite 200 (auch `/webseite-preise.html`), CSP mit `script-src 'self'` und `style-src 'self'`, ohne `unsafe-inline`. Jedes Skript ist eine Datei. Kein `<style>`, kein `style=`, kein `on…=`. Dateien 200 mit richtigem Typ und `no-store`. POST → 405. | rot | grün |
| T4.2 Startskript | Rolle per `client.get('/rolle')`, nie aus Speicher oder Adresse. Kein Inline-Stil, kein `innerHTML`, kein `eval`. | rot | grün |
| T4.2 Rolle | Betreiber → `betreiber`, Mitarbeiter mit Recht → `mitarbeiter`, KI → `ki`. Ohne Recht, Werkstattzugang, deaktiviert → 403. `?rolle=…` → 400. Selbst gebaute Anmeldung → 401. | rot | grün |
| T4.3 Schalter aus | Für `undefined`, `false`, `TRUE`, `1`: Seite und alle Dateien 404, für Betreiber und Kunde, ohne Datenkern-Inhalt. `/rolle` 404. | rot | grün |
| T4.3 Kunde | Seite und Dateien 404 ohne Inhalt. Ohne Anmeldung: 303 zur Anmeldung (`/auth/login`), HEAD 401. | rot | grün |
| T4.3 Fehlerzustand | Schalter an, Start fehlgeschlagen: Seite 200, `/rolle` 503 mit Grund. | rot | grün |
| T4.5 Startseite | `public/app.js`, `index.html`, `sw.js`, beide Manifeste ohne Verweis. Die Seite lädt weder `app.js` noch eine Handy-Leiste. | rot* | grün |
| T4.4 Browser (CI) | Betreiber 390/1366 dunkel und hell: Gate-Text, Übersicht, erste Freigabe, dann Wertediff „Grundpreis (€): 169 → 219“ (hervorgehoben) und Häkchen: erst nach dem Häkchen ist Veröffentlichen möglich. Schließen sendet nichts. Keine CSP-Verstöße, keine CSP-Meldung in der Konsole. 44-px-Ziele, kein waagerechtes Scrollen. Mitarbeiter-Ansicht 390. | – | CI |
| T4.5 Browser (CI) | Startseite 1366 und 390 mit Schalter an und aus: Menü und Handy-Leiste gleich, kein Verweis, kein „Webseite & Preise“. | – | CI |

\* T4.5 war gegen den alten Code nur rot, weil die Seite fehlte. Die eigentliche Sperre (kein Menüpunkt) belegt G21.

Rot-zuerst-Lauf: die neue Testdatei gegen den alten Stand `be646ab` (Arbeitsordner, gebaut): 8 von 8 rot.

## 4. Gegenproben (Schutzstelle einzeln ausbauen → Test muss rot werden)

| Nr. | Ausgebaut | Rot |
| --- | --- | --- |
| G19 | Inline-Stil (`style=`) im Seiten-HTML | T4.2 Betreiber |
| G20 | Seite ohne Schalter-Prüfung | T4.3 Schalter aus |
| G21 | Menüpunkt in `public/app.js` vor 2E-6 (nur für die Probe, danach zurück) | T4.5 Startseite |
| Z1 | Datenkern-Dateien wieder öffentlich (Ausnahme entfernt) | T4.3 Kunde |
| Z2 | Seite ohne Betreiber-Prüfung | T4.3 Kunde |
| Z3 | Build ohne `datenkern-ui.css` | T4.1 |
| Z4 | Rolle aus der Adresse statt vom Server | T4.2 Startskript |
| Z5 | Inline-Skript im Seiten-HTML | T4.2 Betreiber |
| Z6 | `/rolle` antwortet immer `betreiber` | T4.2 Rolle |
| Z7 | Route zur Seite entfernt (nur Ablage) | T4.3 Kunde |

Ergebnis: **10 von 10 rot**. Jede Datei wurde danach zurückgeschrieben. `git status` zeigt nur die gewollten Änderungen,
`public/app.js` hat keinen Unterschied.

Zusätzlich ein Probelauf ohne Browser (jsdom, keine Website gestartet): Seite über die echte Anwendung geholt, Startskript ausgeführt.
Schalter an → Bereich mit Rolle `betreiber` eingehängt, Ladehinweis weg, Gate-Text da. Fehlerzustand → Meldung
„Datenkern ist gerade nicht verfügbar. … Nichts geändert.“ bleibt sichtbar.

## 5. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Seite soll weg | Schalter aus und Dienstneustart (Serveränderung, nur mit Lars). Heute ist er nicht gesetzt. | T4.3: Seite und Dateien 404 |
| Fehler im Code | Revert-PR (Merge = Release, nur Lars) | 2E-4 ändert kein Schema und keine Daten. Der alte Code `be646ab` liefert keine Seite (Rot-zuerst-Lauf T4.2/T4.3). Datenkern-Daten bleiben unberührt. |
| Daten | Nichts wird gelöscht. | keine Migration in 2E-4 |

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D111 | Die Rolle kommt aus einer neuen Leseroute `GET /api/datenkern/rolle`. Sie antwortet `{rolle}` mit der Art der Anmeldung (`betreiber`, `mitarbeiter`, `ki`). Recht „lesen“, keine Grenze je Stunde (Lesen ist frei). | Es gab keinen Weg, die Rolle zu erfahren. So kommt sie nur aus der Anmeldung (D43), nie aus dem Browser. In 2E-5 antwortet derselbe Weg dem Mitarbeiter. |
| D112 | Eine Sperre für Seite und alle Dateien: `/webseite-preise`, `/webseite-preise.html`, `/webseite-preise.js`, `/datenkern-ui.mjs`, `/datenkern-ui.css`. Sie sind von der öffentlichen Auslieferung für Skripte und Stile ausgenommen. Schalter aus → 404 für alle. Kunde → 404. Ohne Anmeldung → die übliche Anmeldung. | „Schalter aus = nichts sichtbar“ gilt auch für den Code. Kunden sehen weder Gate-Text noch Bedienelemente. `no-store` (vorhanden) sorgt dafür, dass nach dem Abschalten nichts im Browser bleibt. |
| D113 | Ist der Schalter an, aber der Datenkern im Fehlerzustand, lädt die Seite trotzdem. Die Schnittstelle meldet 503 mit Grund, das Startskript zeigt ihn. | Lars sieht den Grund statt eines leeren 404. Gelesen oder geändert wird dann nichts. |
| D114 | Andere Methoden als GET und HEAD auf die Seite → 405 (`Allow: GET, HEAD`). Ohne Anmeldung bleibt es bei der Anmeldelogik (HEAD → 401). | Klare Antwort, keine stille Weiterleitung. |
| D115 | Die Seite lädt die Panel-Stile, aber nicht `app.js`. Also kein Panel-Menü und keine Handy-Leiste, nur der Link „Zurück zum Panel“ (44 px). Der Seitenrahmen steht in `src/datenkern-ui.css` (`.dk-page*`), keine weitere Datei. Dunkel per `theme.js` (Panel-Standard). | `public/app.js` ist bis 2E-6 tabu (O13, Lars-Gate). Eine Datei weniger, die gesperrt werden muss. |
| D116 | Browser-Test: Der Schalter kommt nur über die neue Harness-Option `datenkern:true` (Standard aus). Die Mitarbeiter-Ansicht nutzt bis 2E-5 dieselbe Seite. Nur die Schnittstelle antwortet im Prozess mit Mitarbeiter-Recht, denn Mitarbeiter erreichen die Seite in 2E-4 nicht. `/__2d/` entfällt. CSP-Prüfung über das Browser-Ereignis `securitypolicyviolation` und über Konsolenmeldungen mit CSP-Bezug. Andere Konsolenmeldungen erscheinen nur als Hinweis. | Spezifikation T4.4: „keine CSP-Fehler“. Gewollte 4xx-Antworten (z. B. Gate) erzeugen im Browser Ladefehler-Meldungen. Sie sind kein CSP-Fehler und sollen die Prüfung nicht zufällig rot machen. |
| D117 | Bewusst angepasste Tests: T1.1 (ohne Schalter jetzt 404 statt Platzhalter-Datei). T1.4 (Kommentar: Seite kommt aus der Ablage). 2E-1-Quelltextprüfung, `datenkern.test` und `datenkern-inhalte.test`: Der Build nennt den Datenkern nur in den zwei Browser-Kopierzeilen. `datenkern-ui.test` „Nicht verdrahtet“ → „Nicht in der Navigation verdrahtet“. | Die Absicht bleibt: Server-Bündel ohne Datenkern, Navigation ohne Eintrag. Die Testspezifikation (§0, Zeilen 19–21) sieht diese Anpassung für 2E-4 vor. |
| D118 | Wertediff im Bild: Testwert Classic 169 → 219 € (+29,6 %) und eine geänderte FAQ-Antwort, nur im Prüf-Browser. Nicht veröffentlicht (Gate zu). Bewusst keine Samstagsöffnung im Bild. | Ein Häkchen verlangt der Dialog nur bei starker Änderung über 20 % (`PRICE_JUMP_PERCENT`, 2E-2K). Der erste CI-Lauf nutzte 179 € (+5,9 %): kein Häkchen, Test rot. Das war ein Fehler in den Testdaten, nicht im Produkt. Keine Wochenendtermine, auch nicht in Bildern. |

## 7. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1806 Tests, 1805 grün (2E-3: 1798, +8 neue). Rot ist nur `deploy-installer` „directory descriptors“ (lokal als root,
  bekannt und unabhängig, in der CI grün).
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`
- `npm run test:browser` nur auf dem GitHub-Runner (AGENTS.md). Lauf 50835345882 (Commit `74202c7`): `check` ✓, `browser` ✓.
  Der erste Lauf (`b240b8c`) war rot: falscher Testwert 179 € (unter 20 %, D118), behoben.
- Kein Server gestartet, keine Website lokal gestartet.

## 8. Offen und nächste Schritte

- **Bilder:** 13 Bilder aus dem grünen CI-Lauf 50835345882 (Commit `74202c7`) in [`bilder-2e4/`](bilder-2e4/README.md).
- **2E-5** (Mitarbeiter, Recht `datenkern.entwurf`, Route `/api/team-work/datenkern/*`) erst nach grüner CI dieses PRs, eigener Draft darauf.
  Dann braucht auch der Mitarbeiter Modul und Stile. Die Sperre aus D112 wird dafür gezielt um Mitarbeiter mit Recht erweitert.
- **O10, Sicherung und Schalter, D97-Lücke** wie in 2E-3 offen.
- Freischalten nur mit Lars: Stapel mergen, dann Schalter auf dem Server. Lars-Entscheidungen O1, O2, O7–O13, D41 unverändert offen.

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
