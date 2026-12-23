# Etappe 7 (O-6-1): Webseite liest Erklärungen und Fotos aus der Panel-Fassung

Stand 22.12.2026. Draft-PRs:
- Panel #121, gestapelt auf #120.
- Webseite #127, gestapelt auf #126.

Lars' Entscheidung: erst die Webseite an den Editor anschließen, dann live gehen.

## 1. Was jetzt geht

- **Panel → Webseite:** `GET /api/website/fassung` mit Protokoll `white-gloss-fassung/v2`.
  - Die Live-Fassung trägt zusätzlich `karten`: je Eintrag die Kennung (`paket:signature`, `aufschlag:innen`, `extra:lederpflege` …), die Erklärung und ein Foto (Prüfsumme, Typ, Maße, Alt-Text).
  - Quelle sind die Bausteine `preistext:<bereich>:<schlüssel>`, die der Editor (Etappe 6) anlegt.
- **Fotos:** `GET /api/website/medien/:sha256` im Panel.
  - Gleiche Sperre wie die Fassung: Schalter, Website-Schlüssel, keine Browser, nur GET.
  - Nur Karten-Fotos der Live-Fassung. Die Prüfsumme wird vor dem Senden geprüft.
- **Webseite:**
  - Liest v2 und weiter v1 (v1 ohne Karten).
  - Holt die Fotos server-zu-server und prüft Prüfsumme, Dateikopf (JPEG/PNG) und Größe (≤ 3 MB).
  - Liefert die Fotos selbst aus: `/api/fassung-bild/<sha256>`, ein Tag Browser-Zwischenspeicher.
- **Darstellung** (Aufbau wie in der Vorlage, Optik der Webseite):
  - Paketkarten (Classic, Signature, Ceramic, Leasing): Foto oben, Erklärung aus der Fassung.
  - Leistungskarten (Lederpflege, Alcantara, Felgen, Politur, Polymer): Foto oben, Erklärung aus der Fassung.
  - Zustandszeilen Innenraum, Außenwäsche, Lack, Tierhaare, Geruch und Dachhimmel: kleines Foto neben dem Namen und die Erklärung unter dem Stufen-Hinweis.
  - Name und Preis kommen wie bisher aus dem Preismodell der Fassung.
- **Schema:** `Service` mit Angeboten auf `/konfigurator`, nur mit Live-Fassung.
- **Sitemap:** hängt `/konfigurator` erst mit Live-Fassung an.

## 2. Regeln, die gelten (mit Test)

| Regel | Beleg |
|---|---|
| Entwurf nie live | Panel W1: Ein Baustein im Entwurf fehlt in der echten Freigabe. Eine Änderung im Arbeitsstand wirkt erst nach dem Veröffentlichen. |
| V10-Gate zu → nichts | Panel W5: Die Fassung bleibt „live: keiner“, die Bild-Route antwortet 404. Webseite: Ohne Live-Fassung sind die Inhalte leer. |
| Panel-Ausfall → letzte gültige Fassung | Webseite: Leser-Test. Fassung und Fotos bleiben, wenn das Panel ausfällt oder falsch signiert. |
| Fassung und Fotos nur zusammen getauscht | Webseite: Erst sind alle Fotos geprüft, dann wird getauscht. Die Seite zeigt nie ein Foto, das noch fehlt. |
| Eins zu eins ohne Fassung | Unit: Karten sind identisch, ohne Foto-Feld. Browser: keine Fotos, keine Fassung-Texte (390/1366). |
| Fremdes verwirft die Fassung | Webseite: falsche Kennung, doppelte Karte, unbekanntes Feld, GIF, fremde Bild-URL, Steuerzeichen. |
| Foto ungültig → nur das Foto fehlt | Webseite: Bei zu groß, falschem Dateikopf oder falscher Prüfsumme zeigt die Karte kein Foto. Der Text gilt trotzdem. |
| Gate zu leert alles | Webseite: Nach signiertem „live: keiner“ gilt der eingebaute Stand, die Fotos sind aus dem Speicher. |

## 3. Warum so

- **Fotos über die Webseite, nicht direkt vom Panel:**
  - Das Panel bleibt hinter Anmeldung und Website-Schlüssel.
  - Besucher sehen nur `white-gloss.de`.
  - Die CSP der Webseite (`img-src 'self'`) bleibt unverändert.
- **Adresse = Prüfsumme:** Ein geändertes Foto hat eine neue Adresse, also nie ein veraltetes Bild im Zwischenspeicher. Nach einem Tag fragt der Browser neu. Ein zurückgezogenes Foto ist dann weg.
- **Speicher im Prozess statt Datei auf dem Server:**
  - Keine Serveränderung, keine neuen Ordner.
  - Grenzen: 3 MB je Foto, 40 MB gesamt.
  - Nach einem Neustart gilt bis zur ersten Antwort des Panels der eingebaute Stand, wie bisher bei den Preisen (O-3/4-1).
- **Tipp bleibt eingebaut:** Der Editor hat kein Tipp-Feld. So bleibt die Karte vollständig.
- **Text über 600 Zeichen:** passt nicht in eine Karte. Dann bleibt der eingebaute Text (siehe O-7-2).
- **Foto in der Auswahlkarte ist Schmuck (`aria-hidden`):** Ein Screenreader liest weiter nur „Signature 549 €“. Der Alt-Text steht im HTML. In den Zustandszeilen ist das Foto kein Schalter, dort liest der Screenreader den Alt-Text.
- **Sitemap neu gepinnt (geschützte Datei):**
  - Auftrag Lars 22.12. („Schema/llms/Sitemap Anschluss O-3/4-2 wenn sicher“).
  - Sicher, weil die Antwort ohne Live-Fassung dieselbe bleibt (Test „ohne Fassung dieselbe Antwort“).
  - Pin `FASSUNG_SITEMAP_BLOBS` nur für `src/routes/sitemap[.]xml.ts`.
  - Bitte bestätigen (Muse/Lars).
- **llms.txt nicht angeschlossen:** Das ist eine statische, geschützte Datei. Ein Anschluss zur Laufzeit wäre ein Umbau der Auslieferung, also nicht „sicher“. Der Preisabschnitt kommt beim Livegang als geprüfte Änderung, der Generator `llmsPriceSection` ist fertig.
- **Probe-Inhalte nur im Prüfserver (`?probe=fassung`):**
  - Zeigen, wie eine Fassung mit Texten und Fotos aussieht. Die Fotos sind erzeugte Farbverläufe.
  - Doppelt gesperrt: Sie wirken nur bei `KONFIGURATOR_VORSCHAU=1` im isolierten GitHub-Lauf. Live wird der Wunsch ignoriert (Test).

## 4. Prüfungen

- **Panel:**
  - `tests/website-fassung-karten.test.mjs` 5/5, `tests/website-fassung.test.mjs` grün (Vertrag v2).
  - `npm test` lokal 1868/1869. Der eine Fehler („panel data directories … directory descriptors“) ist bekannt und liegt am Root-Container der Sitzung, nicht an dieser Etappe. Er läuft auf dem GitHub-Runner grün.
  - Lint und Typecheck: ok.
- **Webseite:**
  - `npm test` 1065/1065.
  - Lint, Typecheck, Build und `check:design-content`: ok.
  - `check:release`, `check:rls`, `check:auth` und `check:migrations` brauchen Datenbank und Schlüssel, sie laufen nur in der CI.
- **Browser** (isolierter Prüfserver, CI): `scripts/qa/check-konfigurator.mjs`.
  - Prüft „eins zu eins ohne Fassung“, Probe-Fotos und -Texte, „Preis unverändert 379 €“ und die Bild-Route (200 und 404).
  - Bilder: `7-fassung-zustand`, `8-fassung-leistungen` je 390 und 1366 px.
- **CI grün:** Webseite #127 (`25899bb`): unit, verify, cross-browser, lighthouse, schema, studio. Panel #121 (`5bf8b6b`): check, browser.
- **Bilder** (CI `25899bb`, Probe-Fassung mit Beispieltexten und Verlaufsbildern, keine echten Fotos), Ordner `bilder-7/`:

| Schritt | Handy 390 px | Desktop 1366 px |
|---|---|---|
| Zustand: Text + Foto Innenraum, Foto Tierhaare | ![](bilder-7/390-7-fassung-zustand.jpg) | ![](bilder-7/1366-7-fassung-zustand.jpg) |
| Leistungen: Signature Text + Foto, Lederpflege Foto, Preis 379 € unverändert | ![](bilder-7/390-8-fassung-leistungen.jpg) | ![](bilder-7/1366-8-fassung-leistungen.jpg) |

Cookie-Karte und Leisten stehen bei Ganzseiten-Aufnahmen mitten im Bild; die echte Lage prüft der Browser-Ablauf.

## 5. Offene Punkte

- **O-7-1 Fahrzeugklassen:** Die Webseite zeigt Aufbauten (Limousine, SUV, Cabrio …), der Editor Klassen (Mittelklasse …). Mehrere Aufbauten teilen eine Klasse. Fotos und Texte der Klassen zeigt die Webseite deshalb noch nicht. Lösung nach Lars: Einträge je Aufbau im Editor.
- **O-7-2 Textlänge:** Der Editor erlaubt lange Texte, eine Karte zeigt bis 600 Zeichen. Vorschlag: Der Editor warnt ab 600 Zeichen.
- **O-7-3 Fotogröße:** Das Panel nimmt Fotos bis 25 MB an, die Webseite zeigt bis 3 MB (Ladezeit am Handy). Vorschlag: Das Panel erzeugt beim Hochladen eine Webfassung (z. B. 2000 px).
- **O-7-4 Sitzflecken:** Die Zeile hat keinen eigenen Editor-Eintrag. Sie zählt wie der Innenraum.
- **O-7-5 llms.txt:** Den Preisabschnitt beim Livegang ändern (geschützte Datei, Freigabe Lars).
- **O-7-6 Sitemap-Pin:** Bestätigung Muse/Lars (siehe §3).
- **O-3/4-1 bleibt:** Nach einem Neustart der Webseite gilt bis zur ersten Panel-Antwort der eingebaute Stand.
