---
name: wg-panel-datenkern
description: Datenkern im Panel (Tabellen dk_*, Papierkorb, Änderungsprotokoll, Versionen). Nutze bei Änderungen an Paketen, Preisregeln, Fahrzeugklassen, Orten oder Einstellungen im Panel.
---

# Panel-Datenkern

**Code:** `src/datenkern.mjs`. **Tests:** `tests/datenkern.test.mjs`. Panel = einzige Datenquelle.

## Regeln

- Nie `DELETE`. Nur `moveToTrash` / `restoreFromTrash`. Trigger blockieren Löschen.
- Ändern nur über `updateEntry` mit aktueller `version`. Veraltete Version = Fehler 409, nie überschreiben.
- Jede Änderung schreibt der Trigger ins `dk_change_log` (wer, wann, vorher, nachher). Protokoll ist unveränderlich.
- Neue Tabellen nur additiv mit Präfix `dk_`, `CREATE … IF NOT EXISTS`. Kein `DROP`, kein `ALTER` ohne Lars.
- Startwerte (`seedDatenkern`) überschreiben nie Panel-Änderungen.
- Stand Etappe 1: **nicht** in `src/schema.mjs` eingebunden. Live-Datenbank unverändert bis Etappe 2.
- KI-Zugänge dürfen später nur Entwürfe anlegen. Veröffentlichen und endgültig Löschen nur Lars.
- Merge auf `main` = Livegang. Nur Draft-PRs, nie mergen ohne Lars' „Live gehen“.
