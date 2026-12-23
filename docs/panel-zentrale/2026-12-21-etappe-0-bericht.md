# Etappe 0: Audit „Webseite vorne, Panel als Zentrale“

Stand: 21.12.2026, 00:15–00:40 UTC. Nur geprüft, nichts gebaut.

- **Panel:** `white-gloss-panel` @ `9b18d8e` (main, nach PR #100/#101).
- **Webseite:** `glanz-buchung-meister` @ `47fb04a` (main, nach PR #122).
- **Live:** `white-gloss.de` gelesen per HTTP und Chromium. Keine Formulare, keine Anfrage, kein Login.
- **Nicht geändert:** kein Code, nichts gelöscht, nichts veröffentlicht, nichts gemergt.
- **Quellenhierarchie:** Lars' Entscheidung > Faktenblatt > Live > Code > alte Dokumente > eigenes Wissen. Widersprüche sind gemeldet, nicht entschieden.

Begleitdateien:
- [Faktenblatt (Entwurf)](faktenblatt.md)
- [Etappenstand und Entscheidungen](etappenstand.md)
- [Belege](belege-2026-12-21/): Live-Startseite 390/1366, Referenz-Konfigurator 390, gemessene Design-Tokens (JSON)

---

## 0. Kurzfazit

1. **V10 ist nirgends umgesetzt.** Code und Live zeigen Classic **149 €** und Signature **349 €**. Zustands-Aufschläge, 9er-Rundung und Extra-Stufen fehlen. Kunden sehen Centbeträge.
2. **Es gibt schon ein Fundament.** Das Panel hat Website-Tabellen mit Entwurf, Fassungen und unveränderlicher Veröffentlichung. Die Webseite hat einen signierten Empfänger (`/api/panel-catalog`). Die Webseite **liest diese Daten aber noch nicht**.
3. **Der alte Bearbeitungsbereich ist doppelt.** Webseite: `/login` + `/admin` mit „Website Studio“ und Alt-Editor. Panel: Reiter „Website“ mit Formularen. Keiner kann alles. Das Panel kann noch **keine Fotos hochladen** und hat **keine echte Vorschau**.
4. **Logo:** Die angehängte Datei dieser Sitzung ist ein **altes JPG mit Plural-Slogan**. Nicht verwendet. Das richtige Original liegt in **Panel-PR #102**.
5. **Empfehlung Etappe 1:** Datenkern + Preis-Engine V10 mit den 10 Kontrollbeispielen als Tests. Keine sichtbare Änderung, kein Livegang.

---

## 1. Alter Admin-/Webseiten-Bearbeitungsabschnitt

### 1.1 Wo er liegt

| Ort | Datei | Was es ist |
| --- | --- | --- |
| Webseite `/login` | `src/routes/login.tsx` | Betreiber-Login (better-auth). Live: HTTP 200. `noindex`. |
| Webseite `/admin` | `src/routes/admin.tsx` | Rahmen mit Betreiberprüfung (`getOperatorAccess`). Live: 307 → `/admin/bitrix`. |
| Webseite `/admin/studio` | `src/routes/admin.studio.tsx`, `src/components/website-studio*.tsx` (≈1.600 Zeilen) | **Website Studio**: Entwurf, Veröffentlichen, Fassungen, Mediathek. Nur aktiv mit `WEBSITE_STUDIO_ENABLED=true` (`src/lib/cms.functions.ts:29`). |
| Webseite `/admin/leistungen`, `/faqs`, `/galerie`, `/blog` | `src/components/cms-editor.tsx`, `cms-legacy-editor.tsx` | **Alt-Editor**: Zusatzeinträge in `cms_items`. Speichern = sofort öffentlich. |
| Webseite `/admin/einstellungen` | `src/routes/admin.einstellungen.tsx`, `src/lib/backup.functions.ts` | Übersicht + Knopf „Sicherung“. |
| Webseite `/admin/bitrix` | `src/routes/admin.bitrix.tsx` (337 Zeilen) | Bei `backend=panel` nur Hinweis „im Panel bearbeiten“. |
| Webseite `/admin/kunden`, `/zustand`, `/dellen`, `/index` | je 7 Zeilen | Nur Weiterleitung auf `/admin/bitrix`. |
| Panel Reiter „Website“ | `public/website.js` (219 Zeilen), `src/website-catalog.mjs` (551 Zeilen), `src/schema.mjs:34–50` | Formulare: Leistungen, Seiten, Medien, Kontakt/Visitenkarte, SEO. |

### 1.2 Was er kann (Gleichwertigkeits-Matrix)

| Fähigkeit | Webseite Studio | Webseite Alt-Editor | Panel „Website“ |
| --- | --- | --- | --- |
| Seiten: Start, Über uns, Galerie, Leistungs-, Orts-, FAQ-, Ratgeberseiten | ja (`src/lib/cms.model.ts:1`) | FAQ, Ratgeber, Galerie, Zusatzleistungen | nur Leistungen + Landingpages `/leistungen/…` |
| Felder | Titel, Lead, Text, Abschnitte, FAQ, Bilder, Hero, Meta | Titel, Text, Slug, Zusatzfeld | Name, Texte, Schritte, FAQ, Bilder (Pfad), Vorher/Nachher, Bewertungen, SEO, Preis, interner Preis |
| Preise | nein | nein | ja, Panel-Preisliste (`service_prices`) |
| Foto-Upload | **ja**: JPEG/PNG/WebP ≤ 12 MiB → WebP ≤ 2400 px, EXIF weg, Alt-Text + Freigabe Pflicht | nein (Bildadresse als Text) | **nein**: nur Bildpfade als Text (`public/website.js:33–37`) |
| Entwurf → Veröffentlichen | ja | **nein**, sofort live | Entwurf → „Übertragen“, **Website liest es nicht** |
| Vorschau | Studio-Vorschau | nein | **nur JSON** („keine Layout-Vorschau“, `public/website.js:39`) |
| Fassungen / Wiederherstellen | ja | nein | ja (`website_*_revisions`) |
| Löschen | Archiv/Zurückziehen | Löschen | Archiv; sonst **endgültig löschen** mit Namenseingabe, kein Papierkorb |
| Änderungsprotokoll | Fassungen mit Nutzer | nein | Fassungen mit `actor` |
| Handy | nicht verifiziert | nicht verifiziert | Formulare, nicht als Bild belegt |

### 1.3 Welche Daten daran hängen

- **Webseite, PostgreSQL:** `cms_items` (Migration 0003), `cms_revisions`, `cms_media` (0025), Studio-Bilddateien in `CMS_MEDIA_DIR`, Betreiberkonten/Sitzungen (better-auth, 0001), `panel_catalog_snapshots` (0027).
- **Panel, SQLite:** `service_prices`, `website_services`, `website_pages`, `website_settings`, je `…_revisions`, `website_redirects`, `website_publish_log`, `website_publications` (unveränderlich per Trigger).
- **Live-Bestand unbekannt.** Ob das Studio live aktiv ist und wie viele Einträge in `cms_items` stehen: **Nicht verifiziert.** Letzter dokumentierter Stand: 08.11.2026, Flag nicht gesetzt, Studio-Tabellen nicht vorhanden (`WEBSITE-STUDIO-RELEASE.md`).

### 1.4 Was beim Entfernen verloren ginge

1. **Foto-Upload mit Optimierung** (nur im Studio vorhanden).
2. **Bearbeitung von Start, Über uns, Galerie, Orts-, FAQ- und Ratgeberseiten** (Panel kann nur Leistungen/Landingpages).
3. **Veröffentlichte Studio-/Alt-Inhalte**, falls live vorhanden. Öffentliche Seiten lesen sie: `index.tsx`, `galerie.tsx`, `ueber-uns.tsx`, `leistungen.$slug.index.tsx`, `abholservice.$city.tsx`, `home-page.tsx`, `city-landing.tsx`, `customer-photo-gallery.tsx`. Ohne Export fallen diese Seiten auf feste Texte zurück.
4. **Betreiber-Login der Webseite.** Nach Umzug nicht mehr nötig.
5. **Kein Verlust:** Knopf „Sicherung“. Er packt laut Code nur `/workspace/src`, `public`, `package.json` (`src/lib/backup.functions.ts:26–43`). Keine Datenbank. Altlast aus der Sandbox-Zeit. Ein echtes DB-Backup fehlt dort.

**Vorbedingung fürs Entfernen:** lesender Export von `cms_items`, `cms_revisions`, `cms_media` + Bilddateien aus Produktion. Dafür braucht es Serverzugang und Lars' Freigabe.

---

## 2. Wo Daten heute liegen

| Daten | Webseite (Code) | Panel (Code) | Live (21.12., 00:18 UTC) |
| --- | --- | --- | --- |
| Grundpreise | `src/data/prices.ts:4–7`: 149 / 349 / 899 | `src/catalog.mjs:82/98/114`: 14900 / 34900 / 89900 Cent, überschreibbar per `service_prices` | `/preise`: „ab 149 €“, „ab 349 €“, „ab 899 €“ |
| Leasing | `site.ts:605` `leasingFromPrice = prices.premium` | kein eigenes Paket | „ab 349 €“ |
| Größenfaktoren | `prices.ts:1`: 1 / 1,25 / 1,55, 3 Klassen | `catalog.mjs:62–74`: 100 / 125 / 155 % | 3 Klassen |
| Zustands-Aufschläge | **keine** | **keine** | keine |
| Extras | `prices.ts:8–23`, **mit** Faktor (`site.ts:546`) | `catalog.mjs:135–244`, **mit** Faktor (`:47`) | – |
| Hol-/Bring | `site.ts:496–499`: 9 Orte kostenlos, sonst „Preis nach Entfernung“ | `catalog.mjs:319–342`: km-Staffel, Ceramic bis 60 km frei; `workshop-pricing.mjs:5–10`: 30 € für Sulz, Vöhringen, Schopfloch | kostenlos in 9 Orten |
| Dauer | `site.ts:118/135/153`: 3 Std. / 6 Std. / 2 Tage | `catalog.mjs:9`: 180 / 360 / 2880 min | – |
| Texte, FAQ, Seiten | `src/data/*.ts` (fest) + `cms_items`/Studio (DB) | `website_pages` (Auszug), `docs/website-baseline.json` | – |
| Fotos | `public/media/**`, Studio-Mediathek | nur Pfade | – |
| Öffnungszeiten | `src/data/workshop-hours.ts`: Mo–Fr 09–17 Uhr | `website_settings.hoursLabel` | – |
| Schema / llms.txt | im Build aus `src/data` (`scripts/write-offers.mjs:23,116`) | – | `/llms.txt`: „ab 149 €“, „ab 349 €“ |
| Kundenansicht | – | `/kunde` mit Auftragspreisen aus `catalog.mjs` | nicht geprüft (Login) |

**Volltextsuche Altpreise** (`149 €`, `349 €`, `14900`, `34900`): Webseite 90 Treffer in 31 Dateien, Panel 53 Treffer in 19 Dateien. V10-Anker `169 €`/`379 €`: **0 Treffer** in beiden Repos.

---

## 3. Widersprüche

Gemeldet, nicht entschieden. Reihenfolge nach Wirkung.

| Nr. | Widerspruch | Belege | Maßgeblich laut Hierarchie |
| --- | --- | --- | --- |
| W1 | Grundpreise 149/349 statt V10 169/379 | `prices.ts:5–6`, `catalog.mjs:82/98`, Live `/preise`, `/llms.txt` | V10 (Lars). **Livegang erst nach „Live gehen“.** |
| W2 | **Offener PR #123** schreibt „Classic 149 €, Signature 349 €“ in die Beschreibung und ändert `preise.tsx`, `pakete.$slug.tsx`, `configurator.tsx` | PR #123 Text und Dateiliste | V10. #123 nicht angefasst. Frage F1. |
| W3 | Leasing an Signature gekoppelt | `site.ts:605` | V10: Leasing 349, Signature 379. Muss entkoppelt werden. |
| W4 | Zustands-Aufschläge fehlen | `site.ts:528–556`, `catalog.mjs:21–49` | V10 |
| W5 | Extras werden mit Größenfaktor multipliziert | `site.ts:546`, `catalog.mjs:47` | V10: „Extras je Auto ohne Faktor“ |
| W6 | Extras ohne Stufen | Tierhaare 99 statt 30/60/99, Geruch 99 statt 0/50/99, Dachhimmel 139 statt 39/79/ab 139 (`prices.ts:10–19`) | V10 |
| W7 | Innenreinigung „ab 149 €“ | `site.ts:711` `fromPrice: prices.basis` | V10: einzeln 89/149/229 |
| W8 | **Centbeträge in der Kundenansicht** | `money()` zeigt 2 Nachkommastellen (`src/lib/utils.ts:12–20`); Konfigurator „ab 436,25 €“ für Signature SUV (`configurator.tsx:422`) | V10: keine Cent, 9er-Rundung |
| W9 | Fahrzeugklassen | Webseite 3 Klassen (`site.ts:73–90`). V10: Kompakt, Mittelklasse/Limousine/SUV/Cabrio, Van/Transporter, Luxus/Oldtimer ohne Preis. Referenz zeigt zusätzlich „Kleinwagen“. | V10; Kleinwagen offen (F2) |
| W10 | Hol-/Bring im Panel anders als auf der Webseite | Panel: km-Staffel + 30 € Ausnahmen (`workshop-pricing.mjs:5–10`, Prüfstand 07.12.). Webseite und Live: 9 Orte kostenlos. | V10 = Webseite. Panel-Angebote können falsche Gebühren vorschlagen. |
| W11 | Panel-Doku veraltet | `docs/Website-Verwaltung.md` (18.11.) sagt: `/admin` leitet ins Panel, Bitrix ist aus der Webseite entfernt, öffentliche Preise lesen die Panel-Fassung. Webseite main: nichts davon (`admin.studio.tsx`, `admin.bitrix.tsx`, `panel-catalog.server.ts` nur Empfänger). | Code. Doku korrigieren (Etappe 1). |
| W12 | Logo mit Plural-Slogan | Webseite `public/wgd-logo-760.webp` „NO COMPROMISES.“ (in `docs/google-unternehmensprofil-ausfuellen.md:194` genannt). Angehängtes JPG dieser Sitzung ebenfalls Plural. Panel `public/wg-logo-auto.png` Singular. | Lars: Singular |
| W13 | Chrome-Effekt auf Schrift live aus | `src/styles/sandbox-edition.css:37` setzt `.chrome` auf Volltonfarbe. Live gemessen: 0 Elemente mit `background-clip:text`. Panel ebenso aus (`public/tokens.css:31–32`). | Designregel sagt „Chrome bei Schrift“. Frage F9. |
| W14 | Design-Doku veraltet | `docs/studio-design-system.md`: Cormorant/Geist, `#080808`. Live: Barlow / Barlow Semi Condensed, `#090a0d`/`#07080a`. | Live |
| W15 | Fehlende Dateien | `White-Gloss-Umsetzungsplan-Maximaloptimierung-2026-12-21.md` und `White-Gloss-Gesamtplan-Startseite-bis-Panel-SEO-KI-2026-12-21.md` sind weder angehängt noch in einem Repo. | Frage F10 |

Kein Widerspruch: Ceramic 899 €, Lederpflege 149 € (in Ceramic enthalten), Alcantara ab 99 €, Felgen ab 119 €, 9 kostenlose Orte auf der Webseite, Leasing-Hinweis „keine Garantie“ (`site.ts:606`), Slogan als Text live Singular (3×).

---

## 4. V10: Kontrollbeispiele nachgerechnet

Formel: (Grundpreis + Innenaufschlag) × Faktor + Außenaufschlag + Lackaufschlag. Danach auf die nächstgelegene Zahl mit Endziffer 9, Gleichstand nach oben.

| Nr. | Fall | Rechnung | V10 | Heute (Code) |
| --- | --- | --- | --- | --- |
| 1 | Kompakt, leicht, Classic | 169 | 169 ✓ | 149 |
| 2 | Kompakt, innen mittel, Classic | (169 + 60) × 1,00 = 229 | 229 ✓ | 149 |
| 3 | Kompakt, außen mittel, Classic | 169 + 30 = 199 | 199 ✓ | 149 |
| 4 | SUV, innen + außen mittel, Signature, Lack mittel | (379 + 60) × 1,25 + 30 + 75 = 653,75 → 649 | 649 ✓ | 436,25 |
| 5 | Kompakt, leicht, Ceramic | 899 | 899 ✓ | 899 |
| 6 | Nur innen: mittel + Tierhaare mittel + Geruch deutlich | 149 + 60 + 50 = 259 | 259 ✓ | nicht abbildbar |
| 7 | Innen stark einzeln | 229 + Richtwert-Hinweis | 229 ✓ | nicht abbildbar |
| 8 | Transporter, Ceramic, stark | kein Preis | ✓ Regel | 1.393,45 |
| 9 | Leasing, Kompakt, mittel | (349 + 60) × 1,00 + 30 = 439 | 439 ✓ | 349 |
| 10 | Luxus / Oldtimer | kein Preis, keine Dauer | ✓ Regel | keine Klasse |

**Ergebnis:** Alle 10 Beispiele sind in sich stimmig. Drei Lesarten sind dabei nötig:
- Beispiel 4 stimmt nur, wenn „SUV mittel“ = innen **und** außen mittel.
- Beispiel 6 stimmt nur, wenn „Geruch deutlich“ = 50 €.
- Beispiel 9 stimmt nur, wenn bei Leasing **kein** Lackaufschlag gilt.
- „Nächste 9er-Endung“ heißt laut Beispiel 653,75 → 649 **nächstgelegene**, nicht nächsthöhere.

Diese Lesarten stehen als offene Fragen in Abschnitt 11.

---

## 5. Offene PRs

Nichts davon angefasst oder rückgängig gemacht.

### Webseite (18 offen)

| PR | Inhalt | Bezug zum Vorhaben |
| --- | --- | --- |
| **#123** Entwurf | QR-Visitenkarte, Logo-Import, Paket-Zweitlinks, Slogan-Band | **Hoch.** Ändert `configurator.tsx`, `preise.tsx`, `pakete.$slug.tsx`, `slogan-marquee.tsx`. Nennt 149/349. Logo-Import wartet auf die Original-PNG. Konfliktgefahr mit Etappe 3. |
| #121 | HTML-Kopie der Startseite (Sandbox) | Mittel. Nicht veröffentlichen. |
| #114 | 624 ungenutzte CSS-Regeln entfernen | Mittel. Hilft beim Design-System. |
| #109, #107, #92 | Skills/Plugin/CLAUDE.md | Mittel. Überschneidet sich mit dem Skill-Aufräumen. |
| #93 | Benachrichtigungen an `Anfrage@white-gloss.de` | Mittel. Kundenweg. |
| #81, #77, #52, #50, #47, #42, #41, #24, #9, #2, #1 | ältere Einzelthemen (Nov.) | Niedrig. Viele vermutlich überholt. Prüfung empfohlen, nicht in dieser Etappe. |

### Panel (12 offen)

| PR | Inhalt | Bezug |
| --- | --- | --- |
| **#102** Entwurf | Logo überall, **Original-PNG** `brand/…transparent.png` | **Hoch.** Einzige Quelle des richtigen Logos. |
| **#103** Entwurf | Etappe 3 Sicherheit im Ablauf (nur Tests) | Niedrig, keine Überschneidung. |
| #99 Entwurf | Kundenportal, Rückgabeprotokoll | Mittel. Kundenweg. |
| #98 | Sandbox im Betreiberpanel sichtbar | Niedrig. Laut Master-Prompt keine Sandbox. |
| #97 | Claude-Zugang (MCP, nur lesend, aus) | **Hoch.** Basis für KI-Zugriff. |
| #96, #94, #82, #70, #65, #2, #1 | ETag, Mail-Leiste, Obsidian, Android-Push, n8n, Altlasten | Niedrig bis mittel. |

**Panel-Stand nach Etappe 0–2:** PR #100 und #101 sind gemergt (Zähler, Website-Reiter-Fehler, Papierkorb-Liste, Logo in der Seitenleiste). Bleibt erhalten.

---

## 6. Logo

| Datei | Format | Slogan | Status |
| --- | --- | --- | --- |
| Anhang dieser Sitzung (`78601.jpg`) | JPEG 1200 × 1200, RGB, kein Alpha | **Plural** „NO COMPROMISES.“ | **Nicht verwendet.** Altes Logo. |
| Panel-PR #102 `brand/White-Gloss-Logo-Auto-korrigiert-transparent.png` | PNG 2258 × 1079, RGBA | Singular | Richtiges Original. SHA-256 `474459a9…fe48`. Nicht gemergt. |
| Panel main `public/wg-logo-auto.png` | PNG 1000 × 478, RGBA | Singular | Verkleinert aus dem Original. |
| Webseite `public/wgd-logo-760.webp` | WebP 760 × 437 | Plural | Alt, nur in einer Anleitung genannt. |
| Webseite live `media/brand/wordmark-*.webp` | Wortmarke ohne Slogan | – | In Kopfzeile genutzt. |

Kein Logo nachgebaut. Webseiten-PR #123 erwartet genau die 2258 × 1079-PNG für den Import.

---

## 7. Skills und Token-Dauerlast

**Gemessen:** Beim Start lädt Claude Code nur Name + Beschreibung jedes Skills. Der Text lädt erst beim Aufruf. Skills mit `disable-model-invocation: true` kosten beim Start nichts.

| Repo | Skills automatisch (Claude) | Startlast (Frontmatter) | Nur manuell | Codex-Spiegel / Plugin |
| --- | --- | --- | --- | --- |
| Webseite `.claude/skills` | 21 | 6.840 Byte ≈ 1.950 Token | 5 | 1 Plugin `verify` (278 Byte) |
| Panel `.claude/skills` | 7 | 2.242 Byte ≈ 640 Token | 13 | 4 in `.agents/skills` (819 Byte, nur Codex) |

Token ≈ Byte ÷ 3,5 (Schätzung für deutschen/englischen Mischtext, keine Tokenizer-Messung).

Weitere Dauerlast:
- **Webseite `AGENTS.md`: 21.599 Byte.** Davon **18.734 Byte (87 %)** „Historischer App-Builder-Vertrag“ für Grok Build (Port 8080, Vercel, `startup.sh`). Für dieses Projekt falsch. Codex lädt ihn jede Sitzung (≈ 5.000 Token).
- Webseite `CLAUDE.md`: 3.421 Byte. Panel hat keine `CLAUDE.md`.
- **In dieser Cloud-Sitzung** waren zusätzlich Konto-Plugins geladen: über 40 Databricks-Skills, Founder, Napkin-Math, Superpowers, Caveman. Databricks hat keinen Bezug zu White-Gloss.

**Doppelte oder irrelevante Skills (Webseite):**

| Skill | Größe | Befund |
| --- | --- | --- |
| `write-swift` | 42 KB | Swift/iOS. Kein Swift im Projekt. |
| `animate-expo` | 18 KB | React Native/Expo. Nicht im Projekt. |
| `ask-sonner` | 7 KB | `sonner` steht in `package.json:89`, wird in `src/` nicht importiert. |
| `luxury-webdesign`, `token-sparen`, `caveman` | klein | Doppelt: Repo-Skill + Konto-Plugin. |
| `onpage-optimierung` | 6 KB | Beschreibung leer (3 Byte Frontmatter). Wird nie automatisch gewählt. |

**In dieser Etappe nichts installiert oder gelöscht** (Stopp-Regel). Vorschläge mit Quelle stehen im Bauplan, Etappe 1.

---

## 8. Design-Tokens der Webseite

Live gemessen per `getComputedStyle`, 390 und 1366 px. Rohdaten: [design-tokens-live.json](belege-2026-12-21/design-tokens-live.json).

| Token | Live-Wert | Quelle im Code |
| --- | --- | --- |
| Hintergrund | `#090a0d` (Theme), `#07080a` (Startseite) | `src/styles.css:110`, `--sb-bg` |
| Fläche | `#101217`, `#0d0f12` | `--color-surface`, `--sb-bg2` |
| Schrift | `#f4f3ed`, Startseite `#f2f1ee` | `--color-fg`, `--sb-fg` |
| Gedämpft | `#bbc5d1`, `#a9acb2` | `--color-muted`, `--sb-mute` |
| Linie | `rgba(255,255,255,.10–.12)` | `--color-line`, `--sb-line` |
| Chrome (Buttons) | `linear-gradient(180deg,#fbfbfc,#cfd2d8)` | `--sb-silver` |
| Chrome (Akzent) | `linear-gradient(135deg,#f4f6fa,#bfcee0 48%,#8ca4bf)`, fest `#bfcee0` | `--chrome-gradient`, `--chrome-solid` |
| Display-Schrift | „WG Public Display“ = Barlow Semi Condensed, 300/400 | `first-paint-fonts.css`, `/fonts/de-v1/bsc-*.woff2` |
| Text-Schrift | „WG Public Text“ = Barlow 300–600 | `/fonts/de-v1/barlow-*.woff2` |
| H1 | 32 px mobil / 74 px Desktop, Gewicht 300, −0,01 em | gemessen |
| Überzeile | 13 px, Sperrung 0,18 em | gemessen |
| Button | Radius 14 px, Schatten `inset 0 1px 0 rgba(255,255,255,.6)`, Text `#0a0b0d` 15 px/500 | `--r` |
| Radien | 2 / 4 / 8 / 12 / 14 / 20 / 28 px | `styles.css:137–145`, `--r` |
| Bewegung | `cubic-bezier(.22,1,.36,1)`, `(.23,1,.32,1)`, `(.77,0,.175,1)` | `--ease`, `--sb-ease`, `--sb-ease-io` |
| Abstand Seite | `clamp(20px,5vw,72px)` | `--sb-pad` |
| Kopf | mobil fest 68 px, **nur Logo**, Menü ausgeblendet; Desktop 84 px mit Menü | gemessen |
| Navigation unten (mobil) | fest 72 px: Menü · Termin · Kontakt | `nav[aria-label=Schnellnavigation]` |

**Befund:** 36 CSS-Dateien, 10.202 Zeilen. Drei Schichten überlagern sich (Theme, Dark-Template, Sandbox). Das wirksame System ist die **Sandbox-Schicht**. Panel nutzt eigene warme Werte (`public/tokens.css`: `#f3f0e8`, `--button-sheen:none`).

---

## 9. Bauplan

### 9.1 Zielbild

```
Panel (Zentrale, SQLite)                      Webseite (Theke, PostgreSQL, SSR)
──────────────────────────                    ─────────────────────────────────
Entwurf ──► Vorschau ──► Veröffentlichen ──►  /api/panel-catalog (signiert, vorhanden)
  │            │              │                 │
  │            │              └─ Fassung N      └─ panel_catalog_snapshots (vorhanden)
  │            │                 unveränderlich      │
  │            └─ Vorschau-Token ───────────────►  Vorschau-Render (neu, noindex)
  │                                                  │
  └─ KI-Entwürfe (MCP, neu)                        Leser (neu): Konfigurator, /preise,
                                                   Paketseiten, FAQ, Schema, llms.txt,
Anfragen ◄──────── panel_intake_queue (vorhanden) ◄─ Sitemap. Rückfall: letzte gültige Fassung,
Kundenportal /kunde (vorhanden)                      danach eingebauter Stand aus src/data.
```

**Grundsatz:** Vorhandenes erweitern, nicht neu bauen. Protokoll v1, unveränderliche Fassungen, Hash und Wiederholungsschutz sind fertig und getestet.

### 9.2 Datenmodell (Panel, additiv)

| Tabelle | Zweck | Wichtige Felder |
| --- | --- | --- |
| `catalog_items` | Pakete, Leistungen, Extras | `id`, `kind` (paket/leistung/extra), `slug`, `name`, `beschreibung`, `tipp`, `bild_id`, `reihenfolge`, `status` (aktiv/inaktiv), `geloescht_am` (Papierkorb) |
| `price_rules` | Alle Preise als Daten | `item_id`, `stufe` (leicht/mittel/stark), `betrag_eur`, `mit_faktor` (ja/nein), `nach_pruefung` (ja/nein), `dauer_text` |
| `condition_surcharges` | Zustands-Aufschläge | `bereich` (innen/außen/lack), `stufe`, `betrag_eur`, `vor_faktor`, `gilt_fuer` (Paketliste) |
| `vehicle_classes` | Größen | `id`, `label`, `faktor`, `preismodus` (preis/nur_pruefung) |
| `no_price_rules` | Kein Online-Preis | z. B. Transporter + Ceramic + stark; Luxus; Oldtimer |
| `pickup_places` | Hol-/Bring | `slug`, `name`, `kostenlos`, `hinweis`; `mindestwert_eur` |
| `content_blocks` | Texte, Abschnitte, FAQ, Zeiten, Standorte, Kontakt, Bewertungszeile | `seite`, `schluessel`, `inhalt` |
| `media_assets` | Fotos | `original_pfad` (bleibt), `ableitungen` (WebP-Größen), `alt` (Pflicht), `zuschnitt`, `verwendet_in`, `geloescht_am` |
| `releases` | Veröffentlichungen | baut auf `website_publications` auf; `rueckgaengig_von`, `veroeffentlicht_von` |
| `audit_log` | Protokoll | `wer` (Nutzer oder KI-Zugang), `wann`, `was`, `vorher`, `nachher`, `ki_entwurf` |
| `api_tokens` | KI-Zugänge | `name`, `rechte`, `erstellt`, `widerrufen`, `zuletzt_genutzt`, `limit` |

Bestehende Aufträge, Angebote und Rechnungen behalten ihre gespeicherten Preise. Das macht das Panel heute schon so.

### 9.3 Etappen

Nummerierung nur für dieses Vorhaben, getrennt von „Panel-Optimierung Etappe 0–9“ (`docs/panel-optimierung/`, PR #100–#103).

Jede Etappe: eigener Draft-PR, Tests vorher rot, nachher grün, Bilder 390/1366, **nicht mergen**.

| Etappe | Ziel | Sichtbar live? | Abnahme |
| --- | --- | --- | --- |
| **1 Fundament** | Faktenblatt bestätigt. Projekt-Skills. Preis-Engine V10 als reine Funktion. Datenmodell additiv. Gemeinsame Token-Datei. | nein | 10 Kontrollbeispiele + Rundung + Sonderfälle als Tests grün. Engine in beiden Repos byte-gleich (wie `catalog-reference.mjs`). |
| **2 Panel „Webseite & Preise“** | Preise, Pakete, Leistungen, Extras, Orte bearbeiten. Entwurf → Vorschau → Veröffentlichen. Versionen, Rückgängig, Protokoll, Papierkorb. Handy. | nein (Panel-intern) | Test: KI-Zugang darf Entwurf, nicht veröffentlichen. Bilder mobil/Desktop. |
| **3 Webseite liest Fassung** | Konfigurator neu (1 Zustand · 2 Leistungen · 3 Übersicht). `/preise`, Paketseiten, FAQ, Schema, llms.txt, Sitemap aus der Fassung. Rückfall. | erst nach „Live gehen“ | Propagationstest: Entwurf → Vorschau zeigt neu, live alt → Veröffentlichen → alle neu → Rückgängig → alle alt. Panel-Ausfall-Test. |
| **4 Inhalte und Fotos** | Texte, FAQ, Zeiten, Standorte, Bewertungszeile. Mediathek mit Upload, WebP, Original, Alt-Pflicht, Zuschnitt. Studio-Bestand übernehmen. | nach Freigabe | Export des Live-Bestands liegt vor. Gleicher Propagationstest mit Foto ersetzen/löschen. |
| **5 Kundenweg** | Anfrage → Panel „Heute“/Postfach. E-Mail-Bestätigung, Einladungslink ins `/kunde`. Zwischenspeicher bei Panel-Ausfall. | nach Freigabe | Keine echte Anfrage. Synthetische Daten. |
| **6 KI-Zugriff** | MCP-Schreibwerkzeuge nur als Entwurf. Token-Verwaltung, Rechte, Rate-Limit. | nein | Test: Veröffentlichen und endgültig Löschen abgelehnt. |
| **7 SEO und Messung** | Suchabsicht je Seite, Breadcrumb, Sitelink-Navigation, GA4 über Consent, Ereignisse, Core Web Vitals. | nach Freigabe | Lighthouse je Release, Schema-Validierung. |
| **8 Design-System überall** | Panel, Konfigurator, Kundenlogin auf gemeinsamen Tokens. | nach Freigabe | Bildvergleich zur Webseite. |
| **9 Altbereich entfernen** | Webseite `/admin`, `/login`, Studio, Alt-Editor, „Sicherung“ weg. Eigener PR. | nach Freigabe | Gleichwertigkeits-Matrix (1.2) komplett „ja“ im Panel. Export + Backup vorhanden. |

### 9.4 Risiken

| Risiko | Wirkung | Gegenmittel |
| --- | --- | --- |
| **Merge = Livegang** (beide Repos) | Ungeprüfte Preise live | Nur Draft-PRs, Titel „nicht mergen“. |
| Preis-Umstellung live | Google-Profil, Ads, Verzeichnisse zeigen alte Preise | Änderungsbericht für externe Stellen. Nicht behaupten, sie seien geändert. |
| Leasing hängt an Signature (W3) | Leasing springt auf 379 € | In Etappe 1 entkoppeln, Test. |
| Website-Migrationen laufen nicht automatisch | Empfänger/Leser ohne Tabelle | Migration getrennt, mit Lars und Serverzugang. |
| Live-Studio-Bestand unbekannt | Inhalte gehen beim Entfernen verloren | Export vor Etappe 4 und 9. |
| PR #123 ändert dieselben Dateien wie Etappe 3 | Merge-Konflikte, alte Preise | Lars entscheidet #123 vor Etappe 3. |
| 30 offene PRs | Konflikte, Überholtes | Eigene Aufräum-Runde (nur Liste, Lars entscheidet). |
| Kein lokaler Server erlaubt | Bildabnahme nur über CI oder Live | CI-Bildjob je Etappe nutzen. |
| Zwei Datenbanken (SQLite, PostgreSQL) | Doppelte Wahrheit | Panel = einzige Quelle. Webseite speichert nur Lesekopien. |
| Loßburg öffnet am 01.01.2027 | Fakten ändern sich in 11 Tagen | Im Faktenblatt mit Datum führen. |
| Claude-Kontingent | Abbruch mitten in Etappe | Kleine Etappen, `/uebergabe` an Codex. |

---

## 10. Eigene Meinung und Verbesserungsvorschläge

Getrennt von Lars' Entscheidungen. Aufwand: S = Stunden, M = 1–2 Tage, L = mehrere Tage.

1. **Vorhandenes Protokoll weiterverwenden.** Panel-Fassungen und Website-Empfänger sind getestet. Neu bauen kostet Wochen und bringt neue Fehler. Aufwand: spart L.
2. **Preise als Daten, Rechner als kleine gemeinsame Datei.** Gleiche Datei in beiden Repos, ein Test prüft Byte-Gleichheit. Das Muster läuft schon mit `catalog-reference.mjs`. Ein npm-Paket aus einem privaten Repo würde den Hostinger-Build verkomplizieren. Aufwand: M.
3. **Webseite liest die Fassung zur Laufzeit, nicht beim Build.** Die Webseite rendert serverseitig. Ein Neu-Build je Preisänderung wäre langsam und hängt am Deploy. Mit Zwischenspeicher und Rückfall bleibt sie bei Panel-Ausfall online. Aufwand: M.
4. **Erst Formulare mit Vorschau daneben, später „anklicken statt suchen“.** Ein Klick-Overlay auf 390 px ist fehleranfällig. Formulare mit großen Feldern und Live-Vorschau sind schneller stabil. Das Overlay danach in Etappe 8. Aufwand: L → M.
5. **Webseiten-`AGENTS.md` kürzen.** 87 % betreffen Grok Build, nicht White-Gloss. Ins Archiv verschieben spart ≈ 5.000 Token je Codex-Sitzung und verhindert falsche Anweisungen (Port 8080, `startup.sh`). Aufwand: S. Braucht Lars' OK.
6. **Konto-Plugins aufräumen.** Databricks (über 40 Skills) abschalten. Das spart mehr als alle Repo-Skills zusammen. Nur Lars kann das im Konto. Aufwand: S.
7. **Panel-Abholpreise sofort angleichen** (W10). Sonst schlägt das Panel bei Website-Anfragen aus Sulz 30 € vor, die Webseite sagt „kostenlos“. Gehört fachlich zu Etappe 1/2. Aufwand: S.
8. **Centbeträge sofort sperren** (W8). Gilt auch ohne V10. Aufwand: S. Aber: ändert Live-Anzeige, also erst nach „Live gehen“.
9. **Alte PRs schließen lassen.** 11 Webseiten-PRs sind älter als 3 Wochen. Eine Liste mit Empfehlung „schließen/übernehmen“ spart später Konflikte. Aufwand: S.

---

## 11. Offene Fragen an Lars

1. **PR #123** nennt 149/349 €. Soll #123 beim Livepreis bleiben, bis V10 live geht, oder auf V10 umgestellt werden?
2. **Kleinwagen:** V10 nennt keinen Faktor. Gilt 1,00 wie Kompakt?
3. **Geruch:** 4 Stufen in der Referenz (keiner, leicht, deutlich, stark), 3 Preise in V10 (0/50/99). Ist keiner = leicht = 0 €, deutlich = 50 €, stark = 99 €?
4. **Dachhimmel 39/79/ab 139 €:** Welche Stufe kostet 39 €? Die Referenz hat „sauber/leicht“, „einzelne Flecken“, „stark“.
5. **Mindestwert 200 €:** Gilt er nur für kostenlose Abholung bei reinen Innenarbeiten? Oder ist er Mindestpreis jeder reinen Innenreinigung (dann wäre „leicht 89 €“ nie allein möglich)?
6. **Innenreinigung einzeln:** Mit Größenfaktor für SUV und Van, oder fester Preis?
7. **Leasing:** Gilt der Lackaufschlag? Beispiel 9 (439 €) geht nur ohne. Welche Dauer?
8. **Polymer-Upgrade +30 € und Schutzwechsel mit Gutschrift:** Für welche Pakete? Wie hoch ist die Gutschrift?
9. **Chrome-Schrift:** Live ist sie aus. Wieder einschalten wie in der Designregel, oder gilt der Live-Stand?
10. **Fehlende Pläne:** Bitte `White-Gloss-Umsetzungsplan-Maximaloptimierung-2026-12-21.md` und `White-Gloss-Gesamtplan-Startseite-bis-Panel-SEO-KI-2026-12-21.md` anhängen.
11. **Logo:** Ist die PNG aus Panel-PR #102 (SHA-256 `474459a9…fe48`) die verbindliche Datei?
12. **Live-Inhalte exportieren:** Darf vor Etappe 4 ein lesender Export von `cms_items`, `cms_revisions`, `cms_media` gezogen werden? Wer gibt Serverzugang?

---

### Antworten von Lars (21.12.2026)

| Frage | Antwort | Folge |
| --- | --- | --- |
| F1 PR #123 | A: bleibt bei 149/349 €, bis V10 als Ganzes live geht (Nachtrag über Muse) | #123 nicht auf V10 umstellen |
| F2 Kleinwagen | ja, 1,00 | Faktenblatt 2.3 |
| F3 Geruch | 3 Preise | 3 Stufen: leicht 0 €, deutlich 50 €, stark 99 € |
| F4 Dachhimmel | Claude legt fest, im Panel änderbar | leicht 39 €, einzelne Flecken 79 €, stark ab 139 € nach Prüfung |
| F5 Mindestwert | gilt für kostenlose Abholung | Faktenblatt 3 |
| F6 Innenreinigung einzeln | weglassen, Preis nur nach Zustand und Wunsch | Kontrollbeispiele 6 und 7 ausgesetzt |
| F7 Leasing | Paket „ab 349 €“ bleibt, später im Panel bearbeitbar. Technisch von Signature entkoppeln. Kein Entfernen, kein reiner Tipp. (Nachtrag) | Etappe 1: eigener Datenwert + Test |
| F8 Polymer/Schutzwechsel | Polymer +30 € nur Classic und Signature, nicht Ceramic. Schutzwechsel: nur Differenz, nie beides. Beträge im Panel änderbar. (Nachtrag) | Etappe 1: Regeln in der Engine + Tests |
| F9 Chrome-Schrift | Live-Stand gilt | Schrift ohne Chrome |
| F10 Pläne | Dateien kamen nach (Nachtrag) | eingearbeitet, Abschnitt 13.2 |
| F11 Logo | PNG aus PR #102 verbindlich | geprüft, Abschnitt 13.3 |
| F12 Export | nur exportieren und sichern, nichts ändern | Ergebnis Abschnitt 13.4 |

## 12. Empfehlung für Etappe 1

**Stand Nachtrag:** Lars hat Etappe 1 am 21.12.2026 freigegeben. Umsetzung und Abnahme: [Etappe-1-Abnahmebericht](2026-12-21-etappe-1-abnahme.md).

**„Fundament ohne Sichtwirkung“.** Begründung: Alles andere hängt am Preis-Rechner und am Datenmodell. Diese Etappe ändert nichts live und ist deshalb risikoarm.

1. Faktenblatt mit Lars' Antworten auf F2–F8 abschließen.
2. **Preis-Engine V10** im Panel: reine Funktion, keine Abhängigkeiten.
   - Tests zuerst rot: 10 Kontrollbeispiele, Rundung (653,75 → 649, 541,25 → 539, Gleichstand nach oben), Anker exakt, kein Preis bei Transporter/Ceramic/stark und Luxus/Oldtimer, Richtwert-Hinweis bei „stark“, Extras ohne Faktor, Leasing unabhängig von Signature.
   - Byte-gleiche Kopie in der Webseite, noch **nicht** verdrahtet.
3. **Datenmodell additiv** im Panel (9.2), befüllt aus dem Faktenblatt, unveröffentlicht.
4. **Projekt-Skills** anlegen: `wg-design-system`, `wg-preissystem-v10`, `wg-seo-ki-fakten`, `wg-panel-datenkern`. Klein, mit Verweis aufs Faktenblatt.
5. **Gemeinsame Token-Datei** aus den Live-Werten (Abschnitt 8). Noch nicht verdrahtet.
6. Panel-Doku `Website-Verwaltung.md` korrigieren (W11).

Nicht in Etappe 1: keine Preisänderung live, kein Entfernen, keine Skill-Löschung ohne Lars' OK.

---

## 13. Nachtrag 21.12.2026: Entscheidungen, Pläne, Prüfungen

Stand 01:00 UTC. Nur gelesen und dokumentiert. Nichts am Server geändert, keine Kosten ausgelöst, nichts gelöscht.

### 13.1 Was neu ist

- Lars' Antworten F1, F7, F8, F10, F11, F12 stehen in Tabelle 11, im [Faktenblatt](faktenblatt.md) und im [Etappenstand](etappenstand.md).
- Lars hat Etappe 1 freigegeben („Fundament ohne Sichtwirkung“).
- **Beide Repositories sind öffentlich** (`visibility: public`, geprüft 21.12.2026). Folge für diesen Bericht: Server-Details (Zugangsschlüssel, Dienste, Ports) und interne Plan-Inhalte stehen **nicht** hier, nur im Chat-Bericht an Lars.

### 13.2 Plan-Dateien (F10)

| Datei (im Chat erhalten) | Größe | SHA-256 |
| --- | --- | --- |
| `Umsetzungsplan_Maximaloptimierung.md` | 11.016 B | `47d6bad489ecd1642b7ee19b7899f47be93c0c6ad097b619d665c0b8db327149` |
| `Gesamtplan_Startseite_bis_Panel.md` | 9.830 B | `ccfa7af340e4212b84985735e5af035943b9272079d512cfe65d9ddc579bc4c4` |

**Nicht ins Repository kopiert.** Grund: Repository öffentlich, die Pläne enthalten interne Geschäftsdaten (Zahlungsmittel, Werbebudget, Messwerte). Eingearbeitet sind nur die Regeln für den Bau.

**Stimmt mit dem Faktenblatt überein:** Classic 169 €, Signature 379 €, Ceramic ab 899 € (Politur inklusive, ca. 2 Tage), Leasing ab 349 €, 9 Orte kostenlos, Mindestwert 200 € nur Innenarbeiten, „stark“ = Richtwert, kein Preis bei Transporter/Ceramic/stark und Luxus/Oldtimer, keine Doppelberechnung (Schutzwechsel mit Gutschrift, Alcantara/Dachhimmel Höchstbetrag), keine Garantiejahre, keine Null-Nachzahlung, Slogan Singular, Panel-Design (warme Dark Edition, Handy-Leiste).

**Etappen-Zählung im Vergleich:**

| Plan „Maximaloptimierung“ | Bauplan 9.3 | Bemerkung |
| --- | --- | --- |
| 0 Audit und Bauplan | 0 | gleich |
| 1 Datenkern im Panel (inkl. Fotos, Texte, Entwurf → Vorschau → Veröffentlichen, Gate Propagationstest) | 1 Fundament + 2 Panel + 4 Inhalte/Fotos | Lars' Freigabe legt Etappe 1 als „Fundament ohne Sichtwirkung“ fest. Propagationstest folgt mit Etappe 3. |
| 2 Panel-Admin und KI-Zugriff | 2 + 6 | |
| 3 Webseite auf Datenkern | 3 | |
| 4 Preis-Konfigurator | 3 | Konfigurator gehört im Bauplan zu 3 |
| 5 Kundenweg | 5 | |
| 6 SEO, KI, Sitelinks | 7 | |
| 7 Google, Karten, Verzeichnisse | – | Muse/Lars, kein Code |
| 8 Reichweite | – | Muse/Lars, kein Code |
| 9 Loßburg und Schleife | – | laufend |
| – | 8 Design-System, 9 Altbereich entfernen | im Plan „oberste Regel“ bzw. nicht genannt |

**Vorschlag:** Ab Etappe 2 nur noch die Plan-Nummern verwenden. Eine Zählung für alle. Lars entscheidet.

**Neue Widersprüche:**

| Nr. | Widerspruch | Gilt bis zur Klärung |
| --- | --- | --- |
| W16 | Plan: „Chrome-Effekt bei Schrift und Buttons“. Antwort F9: Live-Stand gilt, Schrift ohne Chrome. | F9 (jüngere, ausdrückliche Antwort). Faktenblatt O5. |
| W17 | Plan: doppelte/irrelevante Skills entfernen. Stoppregel: nichts löschen. | Nichts entfernt. Vorschlagsliste in Abschnitt 7. Löschen nur mit Lars' OK. |
| W18 | Plan-Etappe 1 umfasst Fotos, Texte, Vorschau und Propagationstest. Freigabe-Text umfasst Engine, Datenmodell, Skills, Design-Datei. | Freigabe-Text (jünger). Rest in Etappe 2–4. |

**Für spätere Etappen vorgemerkt (nicht Etappe 1):**
- **Sitemap:** Live liefert 74 Adressen (Beleg `belege-2026-12-21/studio-export/live-sitemap.xml`). Die statische Sitemap im Webseiten-Code (`src/data/sitemap-static.xml`, main `47fb04a`) enthält zusätzlich Rechtsseiten und 190 Ort-×-Leistung-Seiten. Ursache nicht geprüft. → SEO-Etappe.
- **whitegloss.de** (ohne Bindestrich) ist nicht im Hostinger-Konto. Wo registriert: nicht verifiziert. → SEO-Etappe, Lars klärt.
- Konfigurator-Muss-Liste aus dem Plan (3 Kernfragen, Live-Preis angeheftet, Empfehlung statt Druck, Kontakt am Ende, mobil zuerst, Messung) → Etappe 3.

### 13.3 Logo (F11)

| Prüfung | Ergebnis |
| --- | --- |
| Datei | `brand/White-Gloss-Logo-Auto-korrigiert-transparent.png`, Branch `panel/logo-ueberall` (PR #102) |
| SHA-256 | `474459a9…fe48`, gleich wie in `brand/README.md` |
| Format | PNG 2258 × 1079, RGBA |
| Slogan | „NO COMPROMISE. ONLY RESULTS.“ in Versalien. Wortlaut = „No Compromise. Only Results.“, **Singular**. ✓ |
| Transparenz | Alle 4 Ecken Alpha 0. 40,6 % der Pixel voll transparent, 0,6 % voll deckend, Rest halbtransparent (gebürstete Metallfläche, Lichtkanten). ✓ |
| Hinweis | Logo ist hell. Auf hellem Grund kaum sichtbar. Nur auf dunklem Grund einsetzen. |

**Ergebnis: stimmt. Kein Nachbau.**

### 13.4 Studio-Export (F12)

Auftrag: alten Studio-Bestand nur exportieren und sichern. Nichts ändern, nichts löschen.

| Schritt | Ergebnis |
| --- | --- |
| Live-Sitemap gelesen | 74 Adressen. `/ueber-uns` (einzige Studio-Seite) fehlt → nicht veröffentlicht oder Studio aus. |
| 21 Ratgeber-Artikel live | Alle 21 liegen im Code (`src/data/editorial-guides.json`, `src/data/ratgeber.ts`). Gesichert durch Git. Kein Datenbank-Inhalt. |
| Öffentlich sichtbarer Studio-Inhalt | **keiner** |
| Entwürfe, unveröffentlichte Einträge, Studio-Fotos (`cms_items`, `cms_revisions`, `cms_media`, Ordner `CMS_MEDIA_DIR`) | **Nicht exportiert.** Nur per Admin-Login oder Serverzugang lesbar. Diese Sitzung hat keins von beiden. Zugang einrichten wäre eine Serveränderung. |
| Vorhandene Sicherung | Hostinger-Wochensicherung des ganzen Servers vom 18.12.2026. Enthält die Datenbank, ist aber kein gezielter Export. |

**Backup-Ort dieses Laufs:** `belege-2026-12-21/studio-export/live-sitemap.xml` (öffentliche Daten). Kein Datenbank-Export erstellt.

**Was noch fehlt (braucht Serverzugang, Lars oder Codex mit Lars' Freigabe):**
1. Webseiten-Skript `scripts/backup-production.mjs` erzeugt einen Datenbank-Abzug mit Prüfsumme und überschreibt nichts.
2. Studio-Fotos: Ordner `CMS_MEDIA_DIR` als Archiv kopieren.
3. Beides **außerhalb** der Repositories ablegen (öffentlich).

Laut letzter Doku (08.11.2026) waren Studio-Schalter und Studio-Tabellen nicht vorhanden. Dann gibt es nichts zu sichern. Live-Stand: nicht verifiziert.

### 13.5 Hosting-Audit (nur lesend)

| Bereich | Ergebnis | Einstufung |
| --- | --- | --- |
| Server | 1 VPS, Plan KVM 4, Düsseldorf, läuft, keine Aktion hängt | gesund |
| Letzte Aktionen | 15 neueste gelesen, alle erfolgreich | gesund |
| Auslastung 24 h | CPU ≈ 2 %, Arbeitsspeicher ≈ 19 %, Platte ≈ 40 %, keine Drosselung | gesund |
| Datenverkehr | ≈ 0,9 GB pro Tag (Schätzung aus 24 h), weit unter Kontingent | gesund |
| Firewall | Gruppe aktiv und synchron. Offen nur SSH, HTTP, HTTPS. Keine Datenbank-Ports. | gesund |
| Sicherungen | wöchentlich, letzte 18.12.2026 | gesund |
| Malware-Scanner | installiert, Scan lief bei Prüfung, bisher 0 Funde | beobachten |
| SSH-Zugänge | mehrere Schlüssel für `root`, teils von früheren Werkzeugen | **bald prüfen** (Details nur im Chat) |
| Zusatzdienste | mehrere Docker-Projekte neben Webseite und Panel, eines gestoppt (passende Stopp-Aktion vom 16.12.2026) | wissenswert (Details nur im Chat) |
| Vertrag | automatische Verlängerung an | gesund |
| Ports von außen | aus dieser Sandbox nicht prüfbar (ausgehende TCP-Verbindungen gesperrt, Gegenprobe ebenso abgelehnt). HTTP Port 80 antwortet mit 301. | nicht geprüft |

**Nichts Kritisches.** Keine Änderung am Server, keine Kosten.

Nicht über die API sichtbar: Dienste im Server, Sicherungsplan, Malware-Dateiliste, ob SSH-Passwort-Login aktiv ist.
