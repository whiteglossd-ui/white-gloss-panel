---
name: wg-design-system
description: Design-System von White-Gloss (live gemessene Farben, Schriften, Buttons, Chrome-Regel, Logo). Nutze bei UI-Arbeit an Panel, Konfigurator, Kundenlogin oder Webseite.
---

# Design-System White-Gloss

**Werte:** `design/white-gloss-tokens.json` und `.css` (live gemessen 21.12.2026, Beleg in `docs/panel-zentrale/belege-2026-12-21/`).
Neue Werte nur nach neuer Messung der Live-Seite. Nie schätzen.

## Regeln

- Das Design der Webseite steht über allem. Nichts darf wie ein fremdes Tool aussehen.
- Dunkel, ruhig, hochwertig. Chrome-Verlauf nur auf Buttons und Linien, **nicht auf Schrift** (F9).
- Logo: nur `brand/White-Gloss-Logo-Auto-korrigiert-transparent.png` (Panel-PR #102), nur auf dunklem Grund. Nie nachbauen.
- Slogan exakt „No Compromise. Only Results.“ (Singular). Slogan-Schriftband unverändert.
- Nur Lars' echte Bilder. Keine Platzhalter, keine fremden Motive.
- Mobil: Navigation unten. Panel: warme Dark Edition, Handy-Leiste Start · Kalender · Aufträge · Postfach · Mehr.
- Panel hat eigene Tokens in `public/tokens.css`. Nicht still angleichen, Abweichung melden.

## Abnahme

- Screenshots 390 und 1366 gegen die Live-Webseite. Nur über CI-Bildjobs, **nie lokalen Server starten** (`AGENTS.md`).
