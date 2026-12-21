---
name: luxury-webdesign
description: Gestaltet und prüft edle High-End-Weboberflächen für White-Gloss Detailing (white-gloss.de) mit dunkler Luxus-Ästhetik, flüssigen Animationen und optimaler Mobile-Performance.
---

# Luxury Webdesign – White Gloss

## Gestaltung
- **Farben:** tiefes Schwarz/Anthrazit, harte Kontraste, sparsame Akzente.
- **Raum:** großzügiger Weißraum, klare Raster, wenige Elemente pro Bildschirm.
- **Typografie:** edel und ruhig, wenige Schnitte, klare Hierarchie.
- **Bewegung:** flüssige Scroll-Animationen, kurze, weiche Übergänge.

## Vermeiden
- Billige Standard-Karten
- Bunte Verläufe
- Überladene Effekte

## Prüfen (immer)
1. Desktop- **und** Smartphone-Ansicht.
2. Schnelle Ladezeiten bei Bildern und Videos (Größe, Format, Lazy-Loading).
3. Bewegung respektiert `prefers-reduced-motion`.
4. Kontrast und Lesbarkeit auf dunklem Grund.

Repo-Regeln aus `CLAUDE.md`/`AGENTS.md` gelten: Website nie lokal starten, Prüfung nur auf der veröffentlichten Seite.

## Marke (feste Regeln, Stand 20.12.2026)
- **Slogan:** exakt „No Compromise. Only Results.“ (Singular). Keine andere Schreibweise, auch nicht „Compromises“ und nicht abgewandelt.
- **Logo:** nur Lars' Datei `White-Gloss-Logo-Auto-korrigiert-transparent.png`. Nichts nachzeichnen, kein Ersatzlogo, keine Platzhalter. Liegt die Datei nicht im Repo, gilt der Logo-Schritt als „blockiert, Datei fehlt“.
- **Chrome (neutral)** nur für Seitentitel, große Zahlen/Preise und Fokus:
  - Text: `linear-gradient(180deg,#fff 0%,#e9ecf0 38%,#b9c2cd 62%,#f1f3f6 100%)` mit `background-clip:text`; ohne Unterstützung einfarbig `#f3f0e8`.
  - Fokusring: `2px solid #f3f0e8`, Abstand 2px.
- **Dunkel:** warme Dark Edition (`#090a0e`, Text `#f3f0e8`). **Hell:** Platin/Graphit, kein Blau, kein Violett.
- **Tokens:** Farben, Radien, Schatten nur aus `public/tokens.css`. Keine Schrift unter 12 px, Tippziele mindestens 44 px.
- **Bewegung:** nur `transform`/`opacity`, immer mit `prefers-reduced-motion`-Variante.
