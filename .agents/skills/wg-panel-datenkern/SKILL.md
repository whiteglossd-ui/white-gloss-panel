---
name: wg-panel-datenkern
description: Panel-Datenkern (dk_*): Preise, Orte, Inhalte, FAQ, Zeiten, Fotos, Rechte, API, KI-Werkzeuge, Oberfläche. Entwurf/Freigabe, Papierkorb, KI nur Entwürfe. Nutze bei Änderungen an Panel-Daten.
---

# Panel-Datenkern

**Code:** `src/datenkern.mjs` (Funktionen), `src/datenkern-schema.mjs` (SQL Preise/Orte), `src/datenkern-inhalte-schema.mjs` (SQL Inhalte),
`src/datenkern-inhalte.mjs` (Inhalte prüfen), `src/mediathek.mjs` (Bilder), `src/datenkern-sql.mjs` (SQL-Helfer).
**Zugriff (2C):** `server/datenkern-rechte.mjs` (Rollen), `server/datenkern-api.mjs` (HTTP `/api/datenkern`), `server/datenkern-mcp.mjs` (KI-Werkzeuge).
**Oberfläche (2D):** `src/datenkern-ui.mjs`, `src/datenkern-ui.css` (Bereich „Webseite & Preise“, noch nicht eingebunden).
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
- SEO-Felder: Pfad, Titel 15–65, Beschreibung 50–160, Canonical nur auf vorhandene Seite, Schema-Typ je Seite, Fokus-Suchbegriff eindeutig, llms ≤ 300.
- Mediathek: nur eigene Bilder (`origin` = `eigen`), Alt-Text Pflicht, `prepareMediaEntry` entfernt EXIF/GPS/XMP/IPTC vor dem Speichern.
  Nur JPEG und PNG. Datei-Identität (Prüfsumme, Maße) unveränderlich.
- Keine Texte erfinden: Startwerte nur Öffnungszeiten, Feiertage und Slogan.

## Rechte, API, KI-Werkzeuge (Etappe 2C)

- Rolle **nur** aus `ownerAuth()`, `teamAuth(account)`, `mcpAuth(grant)`, `kiAssistantAuth()` (gekennzeichnet). Nie aus Text, Abfrage oder Kopfzeilen.
  Rollen-Felder in der Eingabe → 400. Nachgebautes Objekt → 401. Angemeldet ohne Recht → 403.
- Matrix `DATENKERN_ACTIONS`: lesen und entwurf für alle Rollen. Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen,
  Reihenfolge, Protokoll, Freigaben-Liste und Bild-Upload nur `betreiber`. Neue Aktion = neuer Eintrag plus Test.
- Mitarbeiter brauchen das Recht `datenkern.entwurf` (zentrale Einstellungen, ab 2E). Werkstattzugänge nie.
- KI über MCP schreibt nur mit Scope `panel:datenkern.entwurf` (O12 offen). `panel:read` liest nur.
- `dk_media` nur über `POST /api/datenkern/medien` (Betreiber, `prepareMediaEntry` Pflicht, erst Ablage, dann Eintrag).
- Protokoll ohne E-Mail: `betreiber`, `mitarbeiter:<id>`, `ki:mcp:<8 Zeichen>`, `ki:assistent`.
- Noch **nicht verdrahtet**. Nicht in `server/mcp*.mjs` oder `server/team.mjs` einbauen ohne Lars-Gate (Tests prüfen das).

## Oberfläche (Etappe 2D)

- Spricht nur mit `/api/datenkern` über `createDatenkernClient`. Schickt nie eine Rolle. `role` steuert nur die Anzeige.
- Veröffentlichen, Rückgängig, Papierkorb, Zurücksetzen nur mit Bestätigungsdialog (Unterschied `releaseDiff`, Gate-Text). Fokus startet auf „Abbrechen“.
- Kein „Löschen“, kein DELETE. Fotos nur JPEG/PNG, Alt-Text 10–200 und Häkchen „eigenes Foto“ Pflicht.
- Neue Spalte im Datenkern = Feld in `DATENKERN_UI_FIELDS` (Test gleicht mit `DATENKERN_TABLES` ab).
- Texte nur über `esc()`. Keine `style`-Attribute (CSP). Tippflächen 44 px. Handy-Leiste nicht anfassen (O13).

## Grenzen

- Geschützte Kein-Preis-Regel: erst Schutz aufheben (eigener Schritt), dann Papierkorb.
- Abholung: `matchPickupPlace`. PLZ allein reicht nie. Im Zweifel `nach_pruefung`.
- Build-Falle: nie in `src/schema.mjs` importieren (`scripts/build.mjs`). Verdrahtung erst Etappe 2E.
- Merge auf `main` = Livegang. Nur Draft-PRs, nie mergen ohne Lars.
