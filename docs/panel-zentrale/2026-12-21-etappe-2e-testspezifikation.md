# Etappe 2E: Testspezifikation und Gegenproben (nur Spezifikation)

Gehört zum [Verdrahtungsplan 2E](2026-12-21-etappe-2e-plan.md). **Noch kein Testcode.** Jeder Schritt schreibt diese
Tests zuerst. Sie müssen gegen den alten Stand **rot** sein und nach dem Bau **grün**. Danach folgen die Gegenproben:
Wird eine Schutzstelle ausgebaut, muss mindestens ein Test rot werden.

**Testumgebung:**
- Node-Testrunner mit `PanelDatabase(':memory:')` bzw. einem temporären Datenordner.
- `createApplication` mit Testumgebung (`NODE_ENV=test`, `PANEL_ORIGIN=http://127.0.0.1`), wie die bestehenden
  Anwendungstests.
- Browser-Tests nur in der GitHub-CI (`npm run test:browser`), kein lokaler Server (AGENTS.md).
- Nur synthetische Daten: keine Kundendaten und keine echten Fotos.

## 1. Bestehende Tests, die 2E bewusst umstellt

| Test heute | Datei | Neu in 2E |
| --- | --- | --- |
| „… ist nicht im Server-Bündel“ / „gebautes Bündel enthält keinen Datenkern“ | `tests/datenkern-inhalte.test.mjs:49–53` | Bleibt für `dist/server/index.js` (Worker-Bündel). Neu: Nur `server/application.mjs` und die Datenkern-Server-Module importieren den Datenkern, und nur über `server/datenkern-schalter.mjs`. |
| „Nicht verdrahtet: kein Eintrag in Navigation, Build, öffentlichen Dateien oder Server“ | `tests/datenkern-ui.test.mjs:422` | Bis 2E-5: kein Eintrag in `public/app.js` (Navigation). Ab 2E-4 liegen Modul und CSS in `dist/client`. Ab 2E-6 nur mit Lars' Freigabe. |
| „Recht noch nicht in den Einstellungen verdrahtet“ | `tests/datenkern-api.test.mjs:114` | Bis 2E-4 unverändert. Ab 2E-5 steht `datenkern.entwurf` in `grants` und ist nicht mit `workshop.operate` kombinierbar. |
| Browser-Test über `/__2d/…` | `browser-tests/datenkern-ui.test.mjs` | Ab 2E-4 über die echte Anwendung und `/webseite-preise`. |

**Unverändert Pflicht** in jedem 2E-PR:
- `V10_LIVE_GATE.open===false` und `loadLiveRelease → null`.
- Alle Tests aus 2K (`tests/datenkern-korrekturen.test.mjs`).
- Die MCP-Dateien sind unverändert (2C).
- Alle bestehenden Browser-Tests, vor allem `navigation`, `mobile-audit`, `website-publication` und `website-tabs`.

## 2. Neue Tests je Schritt

### 2E-1 Schalter, Schema, Route

| ID | Fall | Erwartet |
| --- | --- | --- |
| T1.1 | Start ohne `PANEL_DATENKERN_ENABLED` | Keine Tabelle `dk_%` in `sqlite_master`. `GET /api/datenkern/live` als Betreiber → 404. |
| T1.2 | Start mit `PANEL_DATENKERN_ENABLED=false`, `1` oder `TRUE` | wie T1.1 (nur genau `true` schaltet ein) |
| T1.3 | Start mit `true` | Tabellen und Startwerte sind angelegt, `dk_schema_version` = aktuell. Ein zweiter Start ändert nichts (Protokoll-Anzahl gleich). |
| T1.4 | Betreiber `GET /api/datenkern/live` | 200, `live:null`, `gate.open:false` |
| T1.5 | Kunden-Sitzung `GET /api/datenkern/live` | 403, ohne Datenkern-Inhalt |
| T1.6 | Ohne Anmeldung | 401 „Bitte persönlich anmelden.“ (wie andere `/api/`-Pfade), ohne Datenkern-Inhalt |
| T1.7 | Mitarbeiter-Sitzung auf `/api/datenkern/*` | kein Zugriff (404 oder 403). Mitarbeiter kommen nur über `/api/team-work/datenkern/*` (ab 2E-5). |
| T1.8 | Betreiber-POST ohne eigenen `Origin` | 403 (Schutz aus 2C greift auch verdrahtet) |
| T1.9 | Anfrage mit `rolle`/`role` im JSON oder in der Abfrage | 400, nichts gespeichert |
| T1.10 | **Migration Altstand:** Datenbank mit dem Schema von `83f1ab7` (ohne `confirmed_json`, alte Trigger), eine Freigabe vorhanden | Nach dem Start: Spalte vorhanden, alte Zeile `confirmed_json='[]'`. Trigger tragen den neuen Inhalt (Fotos-Sperre 2K greift). Version = aktuell. Freigabe-Prüfsumme unverändert. |
| T1.11 | **Migration unbekannte Version** (Version größer als im Code) | Datenkern-Route 503. Der Rest des Panels antwortet normal (`/healthz` 200). Es wird nichts geschrieben. |
| T1.12 | **Selbstkontrolle:** ein Datenkern-Trigger fehlt nach dem Start | Datenkern-Route 503 mit klarer Meldung |
| T1.13 | Fehler im Datenkern-Start (z. B. Schema-Fehler) | Das Panel startet trotzdem, nur der Datenkern ist aus (503). |

### 2E-2 Prüfsumme

| ID | Fall | Erwartet |
| --- | --- | --- |
| T2.1 | `GET /freigabe-pruefung` | `pruefsumme` = SHA-256 von `JSON.stringify(stand)`. `abweichungen` stammen aus demselben `stand`. |
| T2.2 | Veröffentlichen mit passender Prüfsumme und Bestätigung | 201. `payload_hash` der Freigabe = gesendete Prüfsumme. |
| T2.3 | Zweites Gerät ändert einen aktiven Eintrag nach dem Abruf, dann Veröffentlichen | 409 „Der Stand hat sich seit dem Öffnen geändert …“, keine neue Freigabe |
| T2.4 | Ein Mitarbeiter legt nach dem Abruf einen **Entwurf** an | Veröffentlichen klappt (201), denn Entwürfe gehören nicht zur Freigabe |
| T2.5 | Prüfsumme fehlt oder ist kein 64-stelliger Hex-Wert | 422 |
| T2.6 | Rückgängig mit falscher Prüfsumme der Ziel-Freigabe | 409, nichts gespeichert |
| T2.7 | Oberfläche: Der Dialog lädt `freigabe-pruefung` beim Öffnen, zeigt Diff und Abweichungen daraus und sendet `pruefsumme`. | jsdom: Anfrage-Body enthält genau die geladene Prüfsumme. Ein Diff aus einem veralteten `state.ready` wird nicht verwendet. |
| T2.8 | Oberfläche bei 409 | Meldung sichtbar, Dialog lädt neu, nichts gilt als bestätigt |

### 2E-3 Bildablage, Sicherung, Ratenbegrenzung

| ID | Fall | Erwartet |
| --- | --- | --- |
| T3.1 | Upload eines synthetischen JPEG | Datei unter einer UUID-Datei-ID im privaten Speicher. Zeile in `dk_media_files` mit SHA-256 und Datei-ID. SHA-256 der Datei = `dk_media.sha256`. |
| T3.2 | Upload als Mitarbeiter oder ohne Betreiber | 403, keine Datei |
| T3.3 | Doppeltes Bild (gleiche SHA-256) | keine zweite Datei, klare Meldung |
| T3.4 | `backupData` mit Datenkern-Bild | Das Archiv enthält `uploads/<Datei-ID>` mit passender Prüfsumme. Wiederherstellen liefert dieselben Bytes. |
| T3.5 | Bild von 20 MB (synthetisch, gültig) | Erreicht den Datenkern (kein 413 durch die 16-MB-Grenze) |
| T3.6 | Anfrage über 26 MB auf `/api/datenkern/medien` | 413 vor dem Lesen des ganzen Körpers |
| T3.7 | Schreibgrenze je Stunde überschritten (Betreiber, Mitarbeiter, Upload, Texte prüfen) | 429 mit Meldung, nichts gespeichert. Das nächste Stundenfenster ist wieder frei. |
| T3.8 | Ablage schlägt fehl (Speicher wirft) | 500/503, **kein** `dk_media`-Eintrag (keine Zeile ohne Datei) |

### 2E-4 Oberfläche ausliefern

| ID | Fall | Erwartet |
| --- | --- | --- |
| T4.1 | Build | `dist/client/datenkern-ui.mjs`, `.css` und `webseite-preise.js` sind vorhanden. `dist/server/index.js` hat weiterhin 0 × `dk_`. |
| T4.2 | `GET /webseite-preise` als Betreiber, Schalter an | 200, HTML mit Modul-Skript ohne Inline-Skript und ohne Inline-Stil (CSP) |
| T4.3 | `GET /webseite-preise` mit Schalter aus, als Kunde oder ohne Anmeldung | 404 bzw. die übliche Anmeldung. Es wird kein Datenkern-Inhalt ausgeliefert. |
| T4.4 | Browser (CI) 390 und 1366 px | Seite lädt, Übersicht und Veröffentlichen-Dialog mit Wertediff und Häkchen. Keine CSP-Fehler in der Konsole. Bilder für den Bericht. |
| T4.5 | Browser: Panel-Startseite | unverändert, kein neuer Menüpunkt, Handy-Leiste unverändert (Vergleich mit dem bestehenden Navigations-Test) |

### 2E-5 Mitarbeiter

| ID | Fall | Erwartet |
| --- | --- | --- |
| T5.1 | Mitarbeiter ohne `datenkern.entwurf` auf `/api/team-work/datenkern/*` | 403 |
| T5.2 | Mitarbeiter mit Recht: Entwurf anlegen | 201, Status `entwurf`, Protokoll `mitarbeiter` |
| T5.3 | Mitarbeiter mit Recht: veröffentlichen, Papierkorb, Foto ändern, Öffnungszeiten Sa offen | 403 (Engine, Trigger, 2K) |
| T5.4 | Recht zusammen mit `workshop.operate` vergeben | abgelehnt (Werkstattzugänge ohne erweiterte Rechte) |
| T5.5 | Deaktiviertes Konto mit Recht | 403 |
| T5.6 | Ein Mitarbeiter mit `team.manage` vergibt `datenkern.entwurf` | nur wenn er es selbst hat (bestehende Regel `allowed`) |

### 2E-6 Menüpunkt (nur mit Lars' Freigabe)

| ID | Fall | Erwartet |
| --- | --- | --- |
| T6.1 | Betreiber, Schalter an | Menüpunkt „Webseite & Preise“ unter BETRIEB bzw. „Mehr“ |
| T6.2 | Schalter aus | kein Menüpunkt |
| T6.3 | Offener Bestätigungsdialog (`role="dialog"`) bzw. Formular mit Eingabe im Bereich | `canRefreshScreen()` → false, kein Neuzeichnen |
| T6.4 | Browser 390/1366 | Navigation, Handy-Leiste laut Lars' Entscheidung zu O13, alle bestehenden Navigations-Tests grün |

## 3. Gegenproben (Schutzstelle ausbauen → Test muss rot werden)

| Nr. | Ausbau | rot in |
| --- | --- | --- |
| G1 | Schalter-Prüfung entfernt (Datenkern immer an) | T1.1, T1.2 |
| G2 | `=== 'true'` durch einen Wahrheitswert ersetzt | T1.2 |
| G3 | Betreiber-Prüfung vor der Route entfernt | T1.5, T1.7 |
| G4 | `ownerAuth()` durch eine Rolle aus der Anfrage ersetzt | T1.9, T1.5 |
| G5 | Migration rüstet `confirmed_json` nicht nach | T1.10 |
| G6 | Trigger mit `IF NOT EXISTS` statt Löschen und Neuanlegen | T1.10 |
| G7 | Unbekannte Version wird ignoriert | T1.11 |
| G8 | Selbstkontrolle entfernt | T1.12 |
| G9 | Datenkern-Fehler bricht den Panel-Start ab | T1.13 |
| G10 | Prüfsumme wird nicht verglichen | T2.3 |
| G11 | Prüfsumme über den Vorschau-Stand (mit Entwürfen) statt über den Freigabe-Stand | T2.4 |
| G12 | Abweichungen aus einem zweiten Abruf statt aus demselben Stand | T2.1 |
| G13 | Dialog nimmt `state.ready` statt des frischen Abrufs | T2.7 |
| G14 | Ablage mit SHA-256 als Schlüssel | T3.1 (Speicher lehnt ab) |
| G15 | `dk_media_files` fehlt in der Sicherung | T3.4 |
| G16 | Eigene Größengrenze für den Upload entfernt | T3.5 |
| G17 | Ratenbegrenzung entfernt | T3.7 |
| G18 | `dk_media`-Zeile vor der Ablage geschrieben | T3.8 |
| G19 | Inline-Stil im HTML der Seite | T4.2 |
| G20 | Seite ohne Schalter-Prüfung | T4.3 |
| G21 | Menüpunkt in `public/app.js` vor 2E-6 | T4.5 |
| G22 | Recht mit `workshop.operate` kombinierbar | T5.4 |
| G23 | Mitarbeiter-Route mit `ownerAuth()` | T5.3 |
| G24 | `canRefreshScreen` ohne `role="dialog"` | T6.3 |
| G25 | `V10_LIVE_GATE.open=true` | bestehende Gate-Tests (2A–2K) |

## 4. Bericht je Schritt

- Ergebnis jedes Tests vor dem Bau (rot) und danach (grün).
- Gegenproben mit dem Ergebnis „x/y rot“.
- Lint, Typecheck, `npm test`, CI `check` und `browser`, Bündel-Prüfung (`dk_` in `dist/server/index.js`).
- Bilder 390/1366 px, wo der Schritt eine Oberfläche hat (CI, synthetische Daten).
- Was nicht geprüft werden konnte, als **Nicht verifiziert**.
