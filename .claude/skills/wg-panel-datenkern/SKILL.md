---
name: wg-panel-datenkern
description: Panel-Datenkern (dk_*): Preise, Orte, Inhalte, FAQ, Zeiten, Fotos, Rechte, API, KI-Werkzeuge, Oberfläche. Entwurf/Freigabe, Papierkorb, KI nur Entwürfe. Nutze bei Änderungen an Panel-Daten.
---

# Panel-Datenkern

**Code:** `src/datenkern.mjs` (Funktionen), `src/datenkern-schema.mjs` (SQL Preise/Orte), `src/datenkern-inhalte-schema.mjs` (SQL Inhalte),
`src/datenkern-inhalte.mjs` (Inhalte prüfen), `src/mediathek.mjs` (Bilder), `src/datenkern-sql.mjs` (SQL-Helfer).
**Zugriff (2C):** `server/datenkern-rechte.mjs` (Rollen), `server/datenkern-api.mjs` (HTTP `/api/datenkern`), `server/datenkern-mcp.mjs` (KI-Werkzeuge).
**Oberfläche (2D):** `src/datenkern-ui.mjs`, `src/datenkern-ui.css` (Bereich „Webseite & Preise“).
**Tests:** `tests/datenkern.test.mjs`, `tests/datenkern-inhalte.test.mjs`, `tests/mediathek.test.mjs`, `tests/datenkern-api.test.mjs`, `tests/datenkern-mcp.test.mjs`, `tests/datenkern-ui.test.mjs`, `browser-tests/datenkern-ui.test.mjs` (nur CI).

## Zwei Schichten

- Alle Änderungen landen im **Arbeitsstand**. `loadDraftRelease` = nur Vorschau, wirkt nie live.
- Live wirkt nur eine **Freigabe** (`dk_releases`, unveränderlich, Prüfsumme): Preismodell, Abholung und Inhalte in einem Stand.
  Anlegen: `publishRelease`, Rückgängig: `rollbackRelease` (neue Freigabe). Nur Betreiber.
- Freigabe übernimmt nur Status `aktiv`. `entwurf` = Vorschlag, nur Vorschau.
- `loadLiveRelease` liefert `null`, solange `V10_LIVE_GATE.open` false ist. Gate öffnet nur Lars per eigenem PR.

## Regeln

- Nie `DELETE`. Nur `moveToTrash` / `restoreFromTrash` (Betreiber).
- Schreiben nur über `createEntry`, `updateEntry` (auch `status`, `sort_order`), `reorderEntries`, `revertEntry`, immer mit `version`. Veraltet = 409.
- Probe-Laden vor jedem Schreiben: Ungültiger Stand = 422, nichts gespeichert. Gilt auch für Verweise (Paket, Ort, Bild, FAQ-Seite).
- KI und Mitarbeiter: nur Entwürfe anlegen und Entwürfe ändern. Sonst 403, Trigger sperrt zusätzlich.
- Protokoll schreibt der Trigger. Wächter lehnt eingeschobene Zeilen und Änderungen ohne neue Zeit ab.
- Neue Tabelle = Eintrag in `DATENKERN_TABLES` (oder `CONTENT_TABLES`). Dann gelten alle Regeln automatisch.

## Inhalte (Etappe 2B)

- Tabellen: `dk_services`, `dk_contents` (Seite oder Baustein), `dk_faq`, `dk_opening_hours` (mo–so + Sondertage), `dk_location_pages`, `dk_media`.
- Faktenwächter `checkPublicText`: keine Preise im Freitext (nur aus dem Preis-Datenkern), keine Garantien, keine Bewertungszahlen,
  keine km-Angaben, keine Termine außerhalb der Öffnungszeiten, Slogan exakt „No Compromise. Only Results.“.
  Auch Zahlwörter, „169,-“, „EUR169“, „Sa & So“, „täglich“, „zugesichert“, Haltbarkeit in Jahren. Verneinung zählt nur im selben Teilsatz.
- SEO-Felder: Pfad, Titel 15–65, Beschreibung 50–160, Canonical nur auf vorhandene Seite, Schema-Typ je Seite, Fokus-Suchbegriff eindeutig, llms ≤ 300.
- Mediathek: nur eigene Bilder (`origin` = `eigen`), Alt-Text Pflicht, `prepareMediaEntry` entfernt EXIF/GPS/XMP/IPTC vor dem Speichern.
  Nur JPEG und PNG. Datei-Identität (Prüfsumme, Maße) unveränderlich.
- Keine Texte erfinden. Startwerte: Öffnungszeiten, Feiertage, Slogan und die heutigen Texte der Webseite (`src/webseite-startbestand.json`, wörtlich).
- `seedWebseite` legt sie einmalig aktiv an, vorhandene Einträge gewinnen. `textProblems` lässt nur unveränderte heutige Texte am Faktenwächter vorbei.
- FAQ-Kennungen `web-…` nie ändern: Die Webseite erkennt daran ihre eingebauten Fragen.
- Preis-Platzhalter `{preis:classic}` in SEO-Feldern liegen kurz (`{p:c}`) in der Datenbank (`src/preismarken.mjs`), sonst überall in der langen Form.
- Vertrag v3: `GET /api/website/fassung?v=3` liefert alle Inhalte. Neue Seiten, Leistungen oder Orte brauchen zusätzlich die Webseite.

## Angebot des Konfigurators (Schema-Version 7, 25.12.2026)

- Pakete mit Umfang, Standzeit, Garantie und Schalter „Im Konfigurator zeigen“ in `dk_packages`; Aufschläge und Regeln in `dk_price_rules`; dazu `dk_express`, `dk_partner`, `dk_empfehlungen`.
- Startwerte `ANGEBOT_V10` und Prüfung `validateAngebot` in `src/konfigurator-angebot.mjs` (Byte für Byte gleich auf der Webseite). Nur Lars ändert, KI liest nur.
- Vorschau: `server/konfigurator-vorschau.mjs` rechnet mit `quoteV10` aus dem Arbeitsstand. Nie live.
- Texte und Fotos zu Fragen, Stufen und Zielen: `dk_contents` mit Kennung `konfigurator:frage:…`, `konfigurator:option:…`, `konfigurator:ziel:…`.
- Zeitangaben lehnt der Server ab (`nenntDauer`). Pakete lassen sich ausblenden, nicht entfernen.
- Vertrag v5: `GET /api/website/fassung?v=5`, `docs/panel-zentrale/vertrag-v5.md`. Oberfläche: Abschnitte „Preise ändern“ und „Konfigurator“.
- Vertrag v6 (`?v=6`, `docs/panel-zentrale/vertrag-v6.md`): `dk_fahrzeuge` (Modell → Größe) und `dk_packages.klassenpreise` (Preis je Klasse). Neue Felder immer auch in `angebotV5` weglassen, sonst lehnt eine ältere Webseite die Fassung ab.
- Vertrag v7 (`?v=7`, `docs/panel-zentrale/vertrag-v7.md`): ganze Fahrzeugliste mit Baujahren und Neupreis, `begutachtung_ab_eur` (Startwert 100.000 €). Startwerte `src/fahrzeugliste.mjs`, Erkennung `src/fahrzeugerkennung.mjs`, beide Byte für Byte gleich auf der Webseite. Neue Felder auch in `angebotV6` weglassen.
- Eigene Autos von Lars gewinnen: `seedDatenkern` legt ein Modell nicht an, das er schon selbst eingetragen hat. Über 1.000 Einträge: im Editor nur mit Marke oder Suche, über MCP nur mit `suche` oder `kennung`.
- `dk_bausteine` (Ratgeber vom 23.12.2026) bleibt als Tabelle erhalten, ohne Oberfläche und ohne Wirkung.
- Tests: `tests/konfigurator-panel.test.mjs`, `tests/datenkern-editor.test.mjs`, `tests/datenkern-ablage.test.mjs` (Umstellung alter Stände).

## Rechte, API, KI-Werkzeuge (Etappe 2C)

- Rolle **nur** aus `ownerAuth()`, `teamAuth(account)`, `mcpAuth(grant)`, `kiAssistantAuth()` (gekennzeichnet). Nie aus Text, Abfrage oder Kopfzeilen.
  Rollen-Felder in der Eingabe → 400. Nachgebautes Objekt → 401. Angemeldet ohne Recht → 403.
- Matrix `DATENKERN_ACTIONS`: lesen und entwurf für alle Rollen. Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen,
  Reihenfolge, Protokoll, Freigaben-Liste und Bild-Upload nur `betreiber`. Neue Aktion = neuer Eintrag plus Test.
- Mitarbeiter brauchen das Recht `datenkern.ansehen` (nur lesen; hieß bis 23.12.2026 `datenkern.entwurf`). Werkstattzugänge nie.
- KI über MCP schreibt nur mit Scope `panel:datenkern.entwurf` (O12 entschieden, PR #128). `panel:read` liest nur.
- `dk_media` nur über `POST /api/datenkern/medien` (Betreiber, `prepareMediaEntry` Pflicht, erst Ablage, dann Eintrag).
- Protokoll ohne E-Mail: `betreiber`, `mitarbeiter:<id>`, `ki:mcp:<8 Zeichen>`, `ki:assistent`.
- MCP und Mitarbeiter sind verdrahtet. `/mcp` bietet nur Lesen und Entwürfe an, dazu Negativtests für Veröffentlichen, Löschen, Papierkorb und Kundendaten. Kundendaten sind für KI-Zugänge gesperrt, bis Lars sie unter Einstellungen → KI & Mira erlaubt.

## Abweichungen und Bestätigung (Korrektur-Etappe 2K)

- `releaseDeviations`: Öffnungszeiten (Sa/So, Feiertag offen, Mo–Fr außerhalb 09–17) und kostenlose Abholung außerhalb der 9 Orte
  gegen das Faktenblatt; Preise gegen die letzte Freigabe (`priceDeviations`): Paket neu, entfernt oder Grundpreis über 20 %;
  Extras (je Stufe), Aufschläge, Größenfaktoren über 20 %, von 0/ohne Preis auf mehr, auf 0/entfernt (2E-2K). Geschlossen oder kürzer ist keine Abweichung.
- KI und Mitarbeiter: Abweichung bei Zeiten oder Abholung = 403, auch als Entwurf. Preisvorschläge als Entwurf erlaubt.
- Veröffentlichen und Rückgängig nur mit `confirmed` = genau die Kennungen (`GET /abweichungen`). Steht in der Freigabe.
- Paket-Grundpreis mindestens 50 € (Tippfehlerschutz). Extras und Aufschläge dürfen 0 € sein.
- Fotos (`dk_media`) ändert nur Lars. Bildparser: PNG mit IDAT und CRC, Vorschaubilder weg, Farbprofil bleibt.

## Oberfläche (Etappe 2D)

- Spricht nur mit `/api/datenkern` über `createDatenkernClient`. Schickt nie eine Rolle. `role` steuert nur die Anzeige.
- Veröffentlichen, Rückgängig, Papierkorb, Zurücksetzen nur mit Bestätigungsdialog (Unterschied `releaseDiff`, Gate-Text). Fokus startet auf „Abbrechen“.
- Kein „Löschen“, kein DELETE. Fotos nur JPEG/PNG, Alt-Text 10–200 und Häkchen „eigenes Foto“ Pflicht.
- Neue Spalte im Datenkern = Feld in `DATENKERN_UI_FIELDS` (Test gleicht mit `DATENKERN_TABLES` ab).
- Texte nur über `esc()`. Keine `style`-Attribute (CSP). Tippflächen 44 px. Handy-Leiste nicht anfassen (O13).

## Schalter und Start (Etappe 2E-1)

- Seit dem Livegang (22.12.2026) ist der Bereich an, auch ohne Eintrag (`server/datenkern-schalter.mjs`). Notschalter: `PANEL_DATENKERN_ENABLED=false`. Dann keine `dk_`-Tabelle, Route 404, nichts geladen.
- Route `/api/datenkern/*` nur Betreiber (`isOwner` → `ownerAuth()`), nach der Anmeldung, vor der Kunden-Sperre.
- Start: `applyDatenkernMigrations` (`src/datenkern-migration.mjs`), Selbstkontrolle gegen frische Referenz, dann Startwerte.
  Neuere Version, Abweichung oder Fehler → nur Datenkern 503, Panel läuft weiter.
- Schema-Änderung = `DATENKERN_SCHEMA_VERSION` +1 mit Nachrüst-Schritt und Test (Fixtures `tests/fixtures/datenkern-altstand-2d.json`, `datenkern-v1-2e2k.json`, `datenkern-v2-e6127f1.json`, `datenkern-v4-2a4bcbe.json`, `datenkern-v5-0151171.json.gz`, `datenkern-v6-952c2cc.json.gz`).
- Rückweg: Schalter auf `false` + Dienstneustart. Tabellen bleiben, nie löschen.
- Nachrüsten löscht nur Trigger, Sichten, Indizes aus dem eigenen Schema. Fremdes `dk_`-Objekt → 503, nichts geändert (2E-2K).
- Startwerte: `ON CONFLICT DO NOTHING`, zweimal = einmal. Startmeldung sagt „nichts geändert“ nur vor bzw. in der Migration.

## Prüfsumme beim Veröffentlichen (Etappe 2E-2)

- `GET /api/datenkern/freigabe-pruefung` (`loadReleaseCheck` in `src/datenkern.mjs`): `stand` nur aus aktiven Zeilen, nie Entwürfe.
  Dazu `pruefsumme` (sha256), `basisFreigabe`, `basisStand` (Alt), `abweichungen`. `?freigabe=N` prüft das Rückgängig-Ziel.
- `POST /veroeffentlichen` und `/rueckgaengig` nur mit `pruefsumme` (64 Zeichen 0–9, a–f, sonst 422). Stand geändert → 409, nichts gespeichert.
- Dialog holt beim Öffnen frisch und zeigt Alt → Neu aus derselben Antwort. Bei 409: neu laden, Häkchen leer.
- `expectedHash` ist in Engine und API Pflicht (2E-2K). V10-Gate ist offen (Lars, 22.12.2026): Die neueste Freigabe wirkt live, ohne Freigabe gelten die eingebauten Preise 169/379/599/1.199 €.
- Freigabe-Prüfung liest stabil: Protokoll-Nummer vor und nach dem Lesen gleich, sonst einmal neu, dann 409 (2E-2K).
- Umsortieren ändert die Anzeige-Reihenfolge, also auch die Prüfsumme. Nie kanonisch sortieren.

## Bildablage, Sicherung, Ratenbegrenzung (Etappe 2E-3)

- Schema-Version 2: `dk_media_files` (Prüfsumme → Datei-ID, UUID), nie ändern, nie löschen. Älterer Code sieht Version 2 → nur Datenkern 503.
- Ablage `server/datenkern-ablage.mjs` auf `env.BUCKET`: erst Datei, dann Zuordnung, dann `dk_media`-Eintrag. Nie Prüfsumme als Datei-ID.
- Gleiches Bild (auch im Papierkorb) → 409, keine zweite Datei. `server/backup.mjs` sichert jede Datei aus `dk_media_files`.
- `requestBodyLimit`: genau 26 MB nur für `/api/datenkern/medien`, sonst unverändert.
- Je Stunde: Schreiben Betreiber 600, Mitarbeiter/KI 120, Bild-Upload 60, Texte prüfen 300 → 429, nichts gespeichert. Lesen frei.

## Eigene Seite „Webseite & Preise“ (Etappe 2E-4)

- `/webseite-preise` (`public/webseite-preise.html` + Startskript `public/webseite-preise.js`). Build kopiert `src/datenkern-ui.mjs`/`.css` nach `dist/client`.
- Eine Sperre (`datenkernPage` in `server/datenkern-schalter.mjs`) für Seite, Startskript, Modul, Stile: Schalter aus → 404, Kunde → 404, ohne Anmeldung → Anmeldung. Nie öffentlich ausliefern.
- Rolle nur vom Server: `GET /api/datenkern/rolle` → `{rolle}` (nur Anzeige, D43). Kein Inline-Skript, kein Inline-Stil (CSP).
- Browser-Test über die echte Seite, Schalter per Harness-Option `datenkern:true`.

## Menüpunkt und Handy-Leiste (Etappe 2E-6)

- Menüpunkt „Webseite & Preise“: Verweis `/webseite-preise` am Ende von BETRIEB (Handy: „Mehr“), nur bei `state.datenkern===true`. Das Feld setzt `application.mjs` über `env.panelStateExtras` mit `datenkernMenuVisible(env)` (Schalter `'true'` und Start nicht `aus`). Schalter aus → kein Feld, kein Eintrag, keine Anfrage.
- `app.js` lädt nie `datenkern-ui` und ruft nie `/api/datenkern` auf (D65). `src/worker.mjs` bleibt ohne das Wort „datenkern“ (Server-Bündel, T4.1).
- Handy-Leiste (O13): Start · Kalender · Aufträge · Postfach (`mailbox`, nur mit eigener Anmeldung) · Mehr. Nachrichten unter „Mehr“, Zahl `data-unified-count` am Knopf „Mehr“. Nicht am Schalter (D144).
- Blatt „Mehr“ (Handy, `public/surface.css`): blendet genau die Leisten-Ziele aus (Start, Kalender, Aufträge, Postfach). „Nachrichten“ muss im Blatt sichtbar bleiben (D145) und hat dort die Schrift der übrigen Zeilen (D146, Browser `visual-phone`).
- `canRefreshScreen`: zusätzlich sichtbares `[role="dialog"]` (nicht `hidden`, auch nicht im versteckten Rahmen) und `.dk-ui form` mit Eingabe (Wert ≠ Ausgangswert).

## Mitarbeiter (Etappe 2E-5)

- Recht `datenkern.ansehen` steht in `grants` (`server/team.mjs`), Name aus dem Schalter (`DATENKERN_TEAM_GRANT`). Angeboten nur mit Schalter an; aus → wie vor 2E-5 (unbekannt, Weg 404). Nie mit `workshop.operate`. `team.manage` gibt es nur weiter, wenn er es selbst hat.
- Weg `/api/team-work/datenkern/*` (`datenkernTeamRoute`): nach der Mitarbeiter-Anmeldung, `teamAuth(who)`, intern auf `/api/datenkern/*`. Nie `ownerAuth()`. Ohne Bildablage. Dateien für Mitarbeiter: `/api/team-work/datenkern-ui.mjs|.css` (nur mit Recht).
- Einstieg nur auf `/mitarbeiter` (`public/team.js`, Bereich „Webseite & Preise“). Der Menüpunkt im Panel (2E-6) ist nur für den Betreiber.
- 2E-5K: Pfade nur über `datenkernPathSegments` (roh prüfen, vor jeder Dekodierung; `%`, `\`, Punkt-Abschnitte = 400). Seite und Dateien nur GET (HEAD 405). Schalter wieder an: gespeichertes Recht wirkt sofort, Dienstprotokoll `staff_grants_active` zählt es (nur Anzahl).
- Etappe 3 (D147–D149): `GET /api/website/fassung` (`server/website-fassung.mjs`), nur mit Schalter an, sonst wie ein unbekannter Pfad. Nur Server mit Website-Schlüssel (Origin/Fetch-Metadaten 403, falscher Schlüssel 401). Text signiert per HMAC-SHA-256 (`x-white-gloss-fassung`), Protokoll `white-gloss-fassung/v1`. Gate zu → `live: null`, immer.
- Etappe 4 (D156): `test: true` gibt es nur mit `request_kind: konfigurator` und umgekehrt. Testanfrage → synthetischer Auftrag (TEST-Nummer, Testbereich), Schlüssel `test:<id>` in `website_intakes`, keine Mail, kein Website-Postfach, E-Mail/Telefon nicht gespeichert.
- Etappe 5: Mit Schalter an legt die Eingangsbestätigung kein Passwort an (`prepareCustomerInvite`, Hash-only, 24 h, Link+Mail in einer Transaktion). Schalter aus: Passwort wie bisher.

## Veröffentlichte Preise im Panel (PR #125)

- `server/fassung-preise.mjs` übersetzt die Live-Freigabe in den Panel-Katalog (Cent, Katalogkennungen). Es rechnet keinen Endpreis, das bleibt bei `catalogQuote`.
- Reihenfolge: eigener Preis unter „Dienstleistungen“, dann Freigabe, dann eingebaut. Nur `readServicePrices` fügt zusammen: `prices` (gültig), `own`, `published`, `rules` (Größenfaktoren, Orte, Mindestwert), `notes`, `revision`.
- Neue Preisstelle im Server: immer `prices` **und** `rules` weitergeben (`catalogQuote`, `assessmentSeed`, `pickupCities`, `packageLineCents`). Im Browser nur `applyPriceState(state.servicePrices)`.
- Bestehende Aufträge, Angebote und Rechnungen ändern sich nie. Eigene Preise löscht das Panel nie von selbst.
- Fest im Katalog, nicht aus der Freigabe: Höchstbetrag Alcantara/Dachhimmel, eine Klasse für Kleinwagen und Kompakt. Weicht eine Freigabe ab, steht ein Hinweis unter „Dienstleistungen“.
- Freigabe nicht lesbar: eingebaute und eigene Preise plus Hinweis, das Panel läuft weiter. Notschalter aus: nie geladen (`import()` erst beim Aufruf).
- Alter Leistungskatalog: Preise folgen beim Start und nach jeder Veröffentlichung (`syncCatalogPrices`). Texte dort ändern nie Preise.
- Test: `tests/fassung-preise.test.mjs` (jede Kombination gleich wie `quoteV10`).

## Grenzen

- Pakete, Fahrzeugklassen und Stufen aus V10 lassen sich ändern, aber nicht entfernen (`validateWebsiteModel`). Der Konfigurator fragt sie fest ab. Extras ohne Stufen dürfen weg. Neue Extras brauchen einen festen Preis (keine Stufen).
- Geschützte Kein-Preis-Regel: erst Schutz aufheben (eigener Schritt), dann Papierkorb.
- Abholung: `matchPickupPlace`. PLZ allein reicht nie. Im Zweifel `nach_pruefung`.
- Build-Falle: nie in `src/schema.mjs` importieren (`scripts/build.mjs`). `server/application.mjs` und `server/team.mjs` importieren nur den Schalter.
- Merge auf `main` = Livegang. Nur mit Lars' Freigabe mergen.
