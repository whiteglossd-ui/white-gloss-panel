# Bildbeleg: Original-Logo überall (PR #102)

Alle Bilder zeigen nur synthetische Beispieldaten. Es wurde kein lokaler Server gestartet und es sind keine echten Kundendaten sichtbar.

## Woher die Bilder stammen

- **`logo-anmeldung-*`, `logo-seitenleiste-*`, `logo-vor-ort-*`, `logo-app-symbole`:** Artefakt `panel-browser-evidence` des GitHub-Laufs 50695693370 (Commit `dfd76f3`, Jobs `check` 1653 von 1653 und `browser` 273 von 273 grün). Erzeugt von `browser-tests/logo-evidence.test.mjs`, das zugleich Maße, Grundfarbe aus dem Token und die Ladbarkeit der Dateien prüft.
- **`logo-pdf-auftragsbestaetigung-seite1.png`:** Seite 1 einer echten Auftragsbestätigung, die mit `acceptanceDocument` aus einem synthetischen Auftrag erzeugt und mit `pdftoppm` (110 dpi) gerendert wurde. **Nicht aus der CI**, sondern lokal im Container, ohne Server.
- **`vorher-icon-512.png`, `vorher-pdf-logo.png`:** die Dateien, wie sie vor diesem PR im Repo lagen (Stand `b891105`).

## Was die Bilder zeigen

| Bild | Inhalt |
| --- | --- |
| `logo-anmeldung-390-dunkel/hell`, `logo-anmeldung-1366-dunkel/hell` | Anmeldeseite mit dem vollen Logo in der dunklen Kachel (240 × 123 px, innen 8 px Luft) |
| `logo-seitenleiste-1366-dunkel/hell` | Seitenleiste mit dem Logo (190 × 91 px, innen 6 px Luft) |
| `logo-vor-ort-390-dunkel/hell` | Vor-Ort-App, kleine Marke (Fahrzeug) in der Kopfzeile |
| `logo-app-symbole` | Alle App-Symbole: 512, maskierbar (hier als Kreis), Apple-Touch 180, 192 und die kleine Marke |
| `logo-pdf-auftragsbestaetigung-seite1` | PDF-Kopf mit dem neuen Logo im schwarzen Band, Slogan vollständig |
| `vorher-icon-512` | Altes App-Symbol mit dem Slogan **„NO COMPROMISES. ONLY RESULTS.“** (falsche Schreibweise, mit S) |
| `vorher-pdf-logo` | Altes PDF-Logo, der Slogan trägt ebenfalls „COMPROMISES“ und liegt bündig am unteren Bildrand |

## Was der erste Lauf gezeigt hat

Im ersten Lauf (50694652085) stieß die Schrift „WHITE GLOSS“ links und rechts und der Slogan unten an den Rand der dunklen Kachel und wirkte angeschnitten. Ursache: Das Original ist randlos beschnitten. Daran wurde die Datei nicht verändert. Die Kacheln haben stattdessen innen Luft bekommen (siehe Commit `dfd76f3`).
