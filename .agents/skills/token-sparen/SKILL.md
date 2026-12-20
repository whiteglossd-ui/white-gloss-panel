---
name: token-sparen
description: Senkt Token-Verbrauch bei Eingabe, Tool-Nutzung und Kontext. Nutze bei jeder Coding-Aufgabe, bei langen Sitzungen und beim Lesen großer Dateien oder Logs.
---

# Token sparen

Antworten kürzen übernimmt `caveman`. Dieser Skill spart auf der **Eingabeseite**, dort liegt der Großteil der Kosten.

## Lesen
- **Erst suchen, dann lesen:** `Grep`/`Glob` mit engem Muster. Keine Ordner komplett einlesen.
- **Teilweise lesen:** `Read` mit `offset` und `limit`. Ganze Datei nur, wenn sie geändert wird.
- **Nichts doppelt lesen:** Datei nach `Edit` nicht erneut lesen.
- **Nie lesen:** `node_modules/`, `dist/`, `build/`, Lockfiles, `*.min.*`, Bilder, `.env`, `secrets/`.

## Befehle
- **Ausgabe begrenzen:** `| head -n 40`, `| tail -n 40`, `--silent`, `--quiet`, `-q`.
- **Logs filtern:** `grep -E 'error|fail|warn'`. Nie komplette Build-Logs ausgeben.
- **Unabhängige Aufrufe bündeln:** mehrere Tool-Calls in einer Antwort.
- **Tests gezielt:** nur betroffene Datei, nicht die ganze Suite. Erst am Ende `lint`, `typecheck`, `build`.

## Ausgabe
- **Nur Diffs:** geänderte Zeilen plus 1–2 Zeilen Kontext. Nie unveränderte Dateien zeigen.
- **Kein Recap:** Aufgabe nicht wiederholen, nichts ankündigen, keine Abschlussfloskel.
- **Kein Raten:** Unklar? Eine kurze Rückfrage kostet weniger als ein falscher Durchlauf.

## Kontext
- **Ein Thema pro Sitzung.** Themenwechsel: `/clear`.
- **Bei etwa 60 % Kontext:** `/compact` mit Fokus, z. B. `/compact Behalte Dateiliste und offene Aufgaben`.
- **Große Recherche auslagern:** Subagent (`Explore`) liefert nur das Ergebnis zurück, nicht die Dateiauszüge.
- **Kurze Prompts:** Datei und Zeile nennen statt Beschreibung.
- **Schwere Arbeit nur wenn nötig:** kleine Aufgaben mit kleinerem Modell (`/model`).

## Projektdateien
- `CLAUDE.md` unter 100 Zeilen halten. Sie wird in **jeder** Anfrage geladen.
- Selten genutzte Skills entfernen. Jede Skill-Beschreibung kostet Kontext.
