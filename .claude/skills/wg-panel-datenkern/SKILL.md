---
name: wg-panel-datenkern
description: Datenkern im Panel (dk_*: Preise, Orte, Leistungen, Inhalte, FAQ, Öffnungszeiten, Mediathek; Entwurf/Freigabe, Papierkorb, Protokoll, KI nur Entwürfe). Nutze bei jeder Änderung an Panel-Daten.
---

# Panel-Datenkern

**Code:** `src/datenkern.mjs` (Funktionen), `src/datenkern-schema.mjs` (SQL Preise/Orte), `src/datenkern-inhalte-schema.mjs` (SQL Inhalte),
`src/datenkern-inhalte.mjs` (Inhalte prüfen), `src/mediathek.mjs` (Bilder), `src/datenkern-sql.mjs` (SQL-Helfer).
**Tests:** `tests/datenkern.test.mjs`, `tests/datenkern-inhalte.test.mjs`, `tests/mediathek.test.mjs`.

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

## Grenzen

- Geschützte Kein-Preis-Regel: erst Schutz aufheben (eigener Schritt), dann Papierkorb.
- Abholung: `matchPickupPlace`. PLZ allein reicht nie. Im Zweifel `nach_pruefung`.
- Build-Falle: nie in `src/schema.mjs` importieren (`scripts/build.mjs`). Verdrahtung erst Etappe 2E.
- Merge auf `main` = Livegang. Nur Draft-PRs, nie mergen ohne Lars.
