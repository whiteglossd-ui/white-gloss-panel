# Etappe 2A „Datenkern härten“ und QA-Korrekturen PR #104: Abnahmebericht

Stand 21.12.2026. Draft in PR #104 (Branch `claude/gifted-bell-j4ycfd`). Kein Merge, kein Livegang, V10-Gate gesperrt.

## 1. Ergebnis kurz

- **Alle 7 QA-Punkte (Muse) und alle 5 Befunde der Gegenprüfung (Antigravity) sind umgesetzt oder als offen festgehalten.**
- **Zwei Schichten:** Arbeitsstand (Entwurf, nur Vorschau) und unveränderliche Freigaben. Live wirkt nur eine Freigabe, und auch die erst bei offenem V10-Gate.
- **KI und Mitarbeiter:** nur Entwürfe. Sonst 403 im Code **und** Sperre im Trigger.
- **Protokoll:** Wächter-Trigger lehnt eingeschobene Zeilen und Direkt-SQL ohne neue Zeit ab.
- **Ungültige Werte** (379,5 € oder Text) erreichen die Datenbank nicht. Probe-Laden vor jedem Schreiben.
- Lokal: Lint ✓, Typecheck ✓, `npm test` 1680 Tests, 1679 bestanden. Der eine Fehler ist der bekannte Root-Test des Installers (Sandbox), siehe Abschnitt 7.

## 2. QA-Punkte (Muse) → Umsetzung

| Nr. | Punkt | Umsetzung | Beleg |
| --- | --- | --- | --- |
| 1 | Öffnungszeiten: „nach Absprache auch außerhalb“ unbestätigt | Gestrichen. Gilt: Mo–Fr 09:00–17:00, Sa/So und Feiertage geschlossen, telefonisch erreichbar. Termine außerhalb = **O7 offen, nicht behaupten**. | `faktenblatt.md` Abschnitt 1 und 6 |
| 2 | Verbot 149/349 € widerspricht F1 A | Zeitlich gebunden: gelten live **bis** zum V10-Gesamtlivegang, erst danach verboten. Skill `wg-preissystem-v10` gleich angepasst. | `faktenblatt.md` 2.1 |
| 3 | `loadPriceModel` lud auch Entwurf | Entfernt. Neu: `loadDraftRelease` (Vorschau), `publishRelease`, `rollbackRelease`, `loadPublishedRelease`, `loadLiveRelease` (Gate). Freigabe übernimmt nur Status `aktiv`. | Test „Entwurf wirkt nicht live“ |
| 4 | `createEntry` fehlt, Status/Reihenfolge nicht änderbar | `createEntry` (Version 1, Protokoll „anlegen“), `updateEntry` mit `status` und `sort_order`, `reorderEntries`, `revertEntry`. | Test „Anlegen, Status, Reihenfolge und Rückgängig“ |
| 5 | Validierung vertiefen | `validatePriceModel` prüft Verweise (`onlyFor`, `includedIn`, Kein-Preis-Regeln, Höchstbetrag-Gruppen), lehnt unbekannte Felder, Stufen und Regelarten ab, Faktor 50–300 %. Datenbank-CHECK zusätzlich. | Test „Validierung …“ (19 Fälle) |
| 6 | Dauer klären | Nichts erfunden. Engine gibt **keine** Dauer zurück. O1 (Leasing-Dauer), O2 (Auswahlregel), O8 („ab“-Preise: Plan nennt Ceramic „ab 899 €“) offen, **vor dem Konfigurator mit Lars klären**. | `faktenblatt.md` Abschnitt 6 |
| 7 | `dk_places` PLZ und Aliase | PLZ der 9 Orte (öffentliche Verzeichnisse), Schreibweisen und Teilorte, `matchPickupPlace`. Im Zweifel „nach Prüfung“. | Test „Abhol-Erkennung …“ |

## 3. Gegenprüfung (Antigravity) → Umsetzung

| Nr. | Befund | Umsetzung |
| --- | --- | --- |
| 1 | Entwurf wirkt sofort wie veröffentlicht | Zwei Schichten, `dk_releases` unveränderlich mit SHA-256-Prüfsumme, lückenlose Nummern. |
| 2 | KI setzt Classic auf 1 € und legt Kein-Preis-Regel in den Papierkorb | KI/Mitarbeiter: nur Entwürfe anlegen und Entwürfe ändern. Papierkorb, Status, Reihenfolge, Zurücksetzen, Veröffentlichen nur Betreiber. Trigger sperrt auch Direkt-SQL. Kein-Preis-Regel zusätzlich **geschützt**. |
| 3 | Protokoll: alte Person/Zeit bei Direkt-SQL, gefälschter INSERT möglich | Trigger verlangt neue Zeit je Änderung. Wächter: Protokollzeile muss exakt zum aktuellen Stand passen (Version, Zeit, Person, Werte). `UNIQUE(entity, entity_id, entity_version)`. |
| 4 | Leasing verliert „ab“, `listedAsFrom` nie gelesen | `quoteV10` setzt `fromPrice: true` bei gelisteten Ab-Paketen. Hinweis „Ab-Preis“ im Ergebnis. |
| 5 | 379.5 oder Text legt alle Preise lahm | CHECK `typeof(...)='integer'` je Betrag, Feldarten-Prüfung im Code (422), Probe-Laden beider Stände vor dem Schreiben. |

## 4. Etappe 2A: Umfang

| Baustein | Datei |
| --- | --- |
| Schema als eigene Datei (Build-Falle) | `src/datenkern-schema.mjs` |
| Funktionen, Gate, Orte | `src/datenkern.mjs` |
| Tiefere Prüfung, Faktor-Grenzen, Leasing „ab“ | `src/price-engine-v10.mjs` |
| Tests | `tests/datenkern.test.mjs` (12), `tests/price-engine-v10.test.mjs` (14) |
| Skills | `wg-panel-datenkern`, `wg-preissystem-v10` (je `.claude` und `.agents`, gleich) |

**Build-Falle:** `scripts/build.mjs` fügt `src/schema.mjs` als Text zusammen und entfernt dort keine `import`-Zeilen. Der Datenkern bleibt deshalb außerhalb von `schema.mjs` und außerhalb des Server-Bündels. Ein Test prüft beides und das gebaute Bündel.

## 5. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D1 | Startwerte stehen im Arbeitsstand als `aktiv` | Es sind Lars' Faktenblatt-Werte. Live wirkt trotzdem nichts: keine Freigabe, Gate zu. Sonst müsste Lars ~40 Einträge einzeln aktivieren. |
| D2 | Mitarbeiter wie KI: nur Entwürfe | Rechte vergibt laut `AGENTS.md` der Betreiber. Das kommt in 2C. Bis dahin der sichere Weg. |
| D3 | Rolle `system` nur für Startwerte | Über die Funktionen legt `system` nur Entwürfe an. |
| D4 | Faktor 50–300 %, Einzelbetrag ≤ 100.000 € | Tippfehler-Schutz, **kein Geschäftswert**. Änderung nur per Code-PR. |
| D5 | Freigabe = Preismodell **und** Abholung | Abholregeln sind kundenwirksam. Sie dürfen genauso wenig aus dem Entwurf live wirken. |
| D6 | Lackaufschlag nur am Paket (`lack_surcharge`) | Vorher stand die Zuordnung doppelt (Paket und Regel). Eine Wahrheit. |
| D7 | Rückgängig für Live (`rollbackRelease`) lässt den Arbeitsstand unverändert | Live sofort sicher zurück. Den Entwurf setzt `revertEntry` je Eintrag zurück. |
| D8 | Teilorte: Webseiten-Zusage = kostenlos, sonst nach Prüfung | Webseite sagt es für Sulz und Freudenstadt ausdrücklich. Für Horb und Loßburg nicht (O9). |
| D9 | V10-Gate als Code-Konstante, kein Datenbank-Schalter | Öffnen nur über einen geprüften PR von Lars. Kein Klick, keine KI kann es öffnen. |
| D10 | Schema-Änderungen ohne Migration | Der Datenkern war nie auf einer Live-Datenbank. |

## 6. Grenzen (ehrlich)

- Wer Schreibrechte auf die Datenbankdatei hat, kann Trigger entfernen. Der Schutz wirkt gegen versehentliche und einfache Direkt-SQL-Änderungen und gegen eingeschobene Protokollzeilen. Echte Abhilfe: Dateirechte nur für den Panel-Benutzer.
- Direkt-SQL mit neuer Zeit, aber ohne neue Person, landet unter der alten Person. Auch hier helfen nur Dateirechte.
- Probe-Laden prüft den gelesenen Stand. Gleichzeitige Änderungen an **anderen** Einträgen prüft erst das Veröffentlichen erneut. Für ein Panel mit einem Betreiber reicht das.
- `matchPickupPlace` ist ein Vorschlag für Lars. Es rechnet nichts ab. Der Mindestwert 200 € prüft die Buchung.

## 7. Prüfläufe

| Prüfung | Ergebnis |
| --- | --- |
| `npm run lint` | ✓ |
| `npm run typecheck` | ✓ |
| `node --test tests/datenkern.test.mjs` | 12/12 ✓ |
| `node --test tests/price-engine-v10.test.mjs` | 14/14 ✓ |
| `node --test tests/wg-skills.test.mjs` | 3/3 ✓ |
| `npm test` (mit Build) | 1680 Tests, 1679 ✓. Fehler: `deploy-installer` „Eigener unprivilegierter Panelbenutzer erforderlich.“ Gleich auf sauberem `main`, nur in der Root-Sandbox. Auf GitHub grün. |
| GitHub CI für Etappe 1 (`7d40aac`) | check ✓, browser ✓, Hostinger-Release übersprungen (Draft) |
| GitHub CI für Etappe 2A (`5776f00`) | check ✓, browser ✓, Hostinger-Release übersprungen (Draft) |

## 8. Abnahmekriterien für 2B bis 2E

- **Alle:** gleiche Regeln wie hier: Version Pflicht, Protokoll per Trigger, Papierkorb, Entwurf → Freigabe, Probe-Laden, KI nur Entwürfe. Je Stufe Draft und Gegenprüfung (Antigravity/Grok).
- **2B Entitäten, Fotos, SEO:** eigene `dk_`-Tabellen über dieselben Funktionen. Fotos nur Lars' Bilder.
- **2C API, MCP, Rechte:** Rolle kommt immer aus der Anmeldung auf dem Server, **nie** aus der Eingabe. KI-Zugang = `ki`. Test: KI-Token kann nicht veröffentlichen. Mitarbeiterrechte aus den zentralen Einstellungen.
- **2D Oberfläche:** Entwurf, Vorschau, Veröffentlichen, Rückgängig, Papierkorb, Protokoll. Mobil 390 px und Desktop 1366 px über CI.
- **2E Verdrahtung:** eigener Startpfad für `applyDatenkernSchema`, kein Import in `src/schema.mjs`. Build-Test bleibt. Gate bleibt zu bis „Live gehen“.

## 9. Offen

| Punkt | Wer |
| --- | --- |
| O1 Leasing-Dauer, O2 Dauer-Auswahlregel, O8 „ab“-Preise | Lars, vor dem Konfigurator |
| O7 Termine außerhalb der Öffnungszeiten | Lars |
| O9 Kostenlose Abholung in allen Teilorten? | Lars |
| D1–D10 bestätigen oder ändern | Lars/Muse |
