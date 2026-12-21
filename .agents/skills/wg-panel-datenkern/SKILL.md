---
name: wg-panel-datenkern
description: Datenkern im Panel (dk_*, Entwurf und Freigaben, Papierkorb, Protokoll, Versionen, KI nur Entwürfe). Nutze bei Änderungen an Paketen, Preisregeln, Fahrzeugklassen, Orten oder Einstellungen.
---

# Panel-Datenkern

**Code:** `src/datenkern.mjs` (Funktionen), `src/datenkern-schema.mjs` (SQL). **Tests:** `tests/datenkern.test.mjs`.

## Zwei Schichten

- Alle Änderungen landen im **Arbeitsstand**. `loadDraftRelease` = nur Vorschau, wirkt nie live.
- Live wirkt nur eine **Freigabe** (`dk_releases`, unveränderlich, Prüfsumme). Anlegen: `publishRelease`, Rückgängig: `rollbackRelease` (neue Freigabe). Nur Betreiber.
- Freigabe übernimmt nur Status `aktiv`. `entwurf` = Vorschlag, nur Vorschau.
- `loadLiveRelease` liefert `null`, solange `V10_LIVE_GATE.open` false ist. Gate öffnet nur Lars per eigenem PR.

## Regeln

- Nie `DELETE`. Nur `moveToTrash` / `restoreFromTrash` (Betreiber).
- Schreiben nur über `createEntry`, `updateEntry` (auch `status`, `sort_order`), `reorderEntries`, `revertEntry`, immer mit `version`. Veraltet = 409.
- Probe-Laden vor jedem Schreiben: Ungültiger Stand = 422, nichts gespeichert.
- KI und Mitarbeiter: nur Entwürfe anlegen und Entwürfe ändern. Sonst 403, Trigger sperrt zusätzlich.
- Protokoll schreibt der Trigger. Wächter lehnt eingeschobene Zeilen und Änderungen ohne neue Zeit ab.
- Geschützte Kein-Preis-Regel: erst Schutz aufheben (eigener Schritt), dann Papierkorb.
- Abholung: `matchPickupPlace`. PLZ allein reicht nie. Im Zweifel `nach_pruefung`.
- Build-Falle: nie in `src/schema.mjs` importieren (`scripts/build.mjs`). Verdrahtung erst Etappe 2E.
- Merge auf `main` = Livegang. Nur Draft-PRs, nie mergen ohne Lars.
