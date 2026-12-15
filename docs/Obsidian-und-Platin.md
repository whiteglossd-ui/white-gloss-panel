# Optik „Obsidian & Platin“

Stand: 04.11.2026. Gilt für alle Oberflächen: Vor-Ort-App, Panel, Monatsbuchhaltung, Kundenportal,
Kundenchat, Steuerberaterzugang und die Anmeldeseiten. Spec:
`docs/superpowers/specs/2026-11-04-obsidian-platin-alle-oberflaechen-design.md`.

## Aufbau

- `public/tokens.css` (zuerst geladen): alle Farben, Radien und Schatten als Variablen. Dunkel ist
  Standard, Hell folgt `prefers-color-scheme`. Dort werden neue Farben eingetragen, nirgends sonst.
- `public/surface.css` (zuletzt geladen): leitet die alten Variablen (`--ink`, `--blue`, `--wg-*` …) auf
  die Tokens um und enthält Komponentenregeln, Druckansicht und Bewegungsreduktion.
- `<html data-area="field|operator|customer|advisor">` wählt Bereichsregeln in `surface.css`.
- `public/motion.js`: Federn, Momentum-Projektion, Gummiband und Sheet-Geste (Dialoge auf dem Handy
  lassen sich am Kopf nach unten wegwischen; ohne Bewegungsreduktion, Schließen-Knopf bleibt).

## Regeln für neue Farben

- Keine festen Farbwerte (`#…`, `rgb()`) in den Stylesheets. `npm test` prüft das (`tests/design-colors`).
- Text und Hintergrund in einer Regel müssen in beiden Modi mindestens 3 : 1 erreichen
  (`tests/design-pairs`). Kontraste der Token-Werte: mindestens 4,5 : 1 (`tests/design-tokens`).
- Ausnahmen mit `/* keep: Grund */` in derselben Zeile, zum Beispiel die Lightbox oder das schwarze Video.
- Werkzeug für Altbestand: `node scripts/tokenize-colors.mjs public/datei.css`.

## Prüfung

- Lokal ohne Website-Server: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Browser (nur GitHub-Runner): `browser-tests/design.test.mjs` prüft jede Seite in Dunkel und Hell,
  Handy- und Desktop-Breite, mit Screenshots in `test-results/`.
- Service Worker der Vor-Ort-App: Cache `wg-vor-ort-v5`; neue Programmdateien müssen in `SHELL`
  (`public/sw.js`) stehen, sonst scheitert die Installation.

## Stand 06.11.2026: Webseiten-Farben, Tag/Nacht-Schalter, Struktur

- **Dunkel wie die Webseite:** Hintergrund `#0e1218`, Flächen `#151d27` und `#202c3a`, Text `#f4f3ed` (am Screenshot der
  Webseite gemessen). Akzent bleibt Platin, Gold sparsam. Hell (Elfenbein) ist unverändert.
- **Tag/Nacht-Schalter:** Knopf oben rechts im Panel und in der Vor-Ort-App (`data-theme-toggle`). Ohne Wahl folgt die
  Anzeige dem Gerät; die Wahl wird im Browser gemerkt (`wg-theme`). `public/theme.js` läuft im `<head>` vor den
  Stylesheets (kein Aufblitzen). Das Panel navigiert über `closest('[data-view]')`: **kein** `data-view` auf Containern
  setzen (Bildschirmname steht in `data-screen`).
- **Abmelden** steht unten im Seitenmenü. Im Postfach entfällt die obere Suche (eigene Suche im Postfach).
- **Untere Leiste (Handy):** Start, Mail, Anfragen, Laufend, Mehr. Kalender und Finanzen liegen im Menü.
- **Benachrichtigungen außerhalb der App:** Der Server sendet nur allgemeine Hinweise (Website-Anfrage, Kundennachricht,
  WhatsApp, E-Mail). Der Service Worker (`public/sw.js`) zeigt sie nur an, wenn Text und Ziel in seiner Liste stehen. Ein
  Test (`tests/device-pwa.test.mjs`) prüft, dass jede Server-Meldung dort bekannt ist. Einrichten: Einstellungen oder
  Vor-Ort-Startseite, „App & Benachrichtigungen“. Auf dem iPhone funktioniert Web-Push nur bei installierter App
  (Zum Home-Bildschirm).

## Stand 10.11.2026: iOS-Hülle auf dem Handy (WG-IOS-001, Phase 1)

- Plan und Phasen: `docs/plans/2026-11-10-wg-ios-001.md`.
- **Aufgaben** steht als runder Knopf in der Kopfleiste. Über dem Inhalt schwebt nichts mehr.
- **Tab-Leiste:** aktiver Eintrag nur über Gold, kein Kasten. Beschriftung 11 px, Ziele mindestens 44 px.
- **Schrift:** Titel 28–32 px fett, Lesetext 15–17 px, keine Firmenzeile über dem Titel (`heading-brand`).
- Die Regeln stehen am Ende von `public/surface.css` und gelten nur bis 760 px im Bereich `operator`.


## Stand 14.12.2026: Dark Edition wie white-gloss.de (Sandbox)

- **Sandbox:** Pull Request, kein Merge ohne ausdrückliche Freigabe des Betreibers. Ein Merge auf `main` veröffentlicht automatisch auf Hostinger.
- **Palette** (`public/tokens.css`): Hintergrund `#090a0e`, Flächen `#101114` / `#17181c`, warmes Weiß `#f3f0e8` als Text und Akzent, Textstufe `#a6a198`. Die blauen „Luminous“-Verläufe sind neutral (warmes Weiß).
- **Form:** Radien 4 / 6 / 8 px, Haarlinien statt Schatten, flache Karten. Etiketten (Gruppen, Tabellenköpfe, Kennzahlen) in Barlow, Großbuchstaben, 0,16 em Abstand.
- **Schrift:** Überschriften und Kennzahlen in WG Display (400), Fließtext Barlow.
- **Schaltflächen:** Standard als Haarlinie, Hauptaktion gefüllt in warmem Weiß; beim Überfahren wechselt die Füllung weich (`--ease`). Pro Fläche bleibt nur eine Hauptaktion gefüllt (`data-secondary-action`).
- **Navigation:** aktiver Eintrag über feine Linie, Handy-Leiste mit Linie oben statt Kasten, Reiter mit Unterstrich.
- **Funktionen:** unverändert. Geändert sind nur Tokens (`tokens.css`), der Block „Dark Edition“ am Ende von `surface.css` und `ki-assistent.css` (Emblem).

## Stand 15.12.2026: Apple-Design Etappe 1 (Bewegung und Gesten)

- **Umfang:** nur Verhalten, die Optik der Dark Edition bleibt. Etappen: 1 Bewegung, danach Handy-Shell, Vor-Ort-App, Kundenportal.
- `touch-action: manipulation` und kein graues Tipp-Aufblitzen auf allen bedienbaren Elementen (Ende von `surface.css`).
- Bewegungsreduktion: Dialoge, Hintergrund und Meldungen blenden in 150 ms nur über Deckkraft ein, ohne Verschiebung.
- **Hover nur mit Maus:** alle reinen `:hover`-Regeln stehen in `@media (hover:hover)`, damit auf dem Handy nichts hängen bleibt. Ausnahme: die Sternebewertung (`[data-rating]`, `surface.css` und `kunde.css`).
- **Sheet-Geste:** der dunkle Hintergrund blendet beim Wegwischen mit aus (`--sheet-fade`; wo `::backdrop` die Variable nicht erbt, bleibt er voll sichtbar).
- Service-Worker-Cache `wg-vor-ort-v15`.
- Gilt über `surface.css` und `motion.js` auch in Vor-Ort-App und Kundenportal.
- Offen: das Handy-Menü (untere Leiste „Mehr“) lässt sich noch nicht wegwischen.
