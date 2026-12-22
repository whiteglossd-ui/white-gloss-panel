# Etappe 6: Panel-Editor „Preise, Texte & Fotos“

Stand 22.12.2026. Draft-PR, gestapelt auf #119. Schalter `PANEL_DATENKERN_ENABLED` bleibt aus. V10-Gate bleibt zu. Nichts ist live.

## 1. Was gebaut ist

- **Neue Lasche** „Preise, Texte & Fotos“ in „Webseite & Preise“, direkt nach „Übersicht“.
- **Aufbau nach Lars' Vorlage:**
  - 8 Bereiche als Akkordeon, mit Anzahl.
  - Eintrag antippen öffnet: Name, Preis(e), Erklärung, „Foto wählen“, „Originalbild“, Alt-Text, Vorschau-Karte, „Verwerfen“, „Übernehmen“.
  - „Verlauf“ zeigt die Versionen und die Fassungen.
- **Bereiche:** Pakete, Fahrzeugklassen, Zustand & Aufschläge, Extras, Leistungen, Ortsseiten, Seiten & Textbausteine, Mediathek.
- **Abdeckung:** alle Preise (`dk_packages`, `dk_vehicle_classes`, `dk_price_rules`) und alle Foto-Plätze (`dk_services`, `dk_location_pages`, `dk_contents`, `dk_media`). Ein Test prüft: jede Zeile kommt genau einmal vor.
- **Preise:** V10 aus dem Datenkern, z. B. Classic 169, Signature 379, Ceramic 899, Leasing ab 349.
  - Ganze Euro, keine Centpreise.
  - Richtwert und Ab-Preise bleiben gekennzeichnet.
  - Luxus und Oldtimer: „Preis nach Prüfung“.

## 2. Echte Logik statt Vorlage-Sandbox

- **Übernehmen:**
  - Je geänderter Zeile ein PATCH mit Version.
  - Eine neue Erklärung entsteht als Baustein `preistext:*` im Status Entwurf.
  - Das Protokoll schreibt der Datenkern selbst.
- **Live:** nur über „Veröffentlichen“ (nur Lars, mit Prüfsumme) und nur bei offenem V10-Gate.
- **Verlauf:**
  - Versionen je Eintrag mit Unterschied (alt → neu).
  - „Diese Version wiederherstellen“ legt eine neue Version an. Nichts geht verloren.
- **Fassungen:** Liste aller Veröffentlichungen. „Diese Fassung wiederherstellen“ nutzt den vorhandenen Rückgängig-Dialog mit Prüfsumme.
- **Papierkorb** statt Löschen, unverändert.
- **Mitarbeiter:**
  - Freigegebene Einträge sind gesperrt.
  - Eine Erklärung können sie nur als Entwurf vorschlagen.
  - Kein Foto, kein Status, kein Verlauf.
- **KI:** wie bisher nur Entwürfe. Das erzwingt der Server-Trigger.
- **Nicht übernommen aus der Vorlage:** Gutscheine, Sandbox-Preise und -Faktoren, Import/Export, „Lokal übernehmen“, WebP und automatisches Verkleinern.

## 3. Warum so

- **Erklärung und Foto zu Preisen als Baustein, nicht als neue Spalten.**
  - Das Preismodell bleibt streng: `validatePriceModel` lehnt fremde Schlüssel ab.
  - Keine Schemaänderung, keine Migration.
  - Version, Papierkorb und Protokoll gelten automatisch.
- **Originalbild = Foto der letzten veröffentlichten Fassung.** Das ist der echte Stand der Webseite.
- **Häkchen „live“ nur für Lars.** Neue Bausteine starten als Entwurf, denn „Entwurf im Panel“ bleibt der Standard.
- **Bildvorschau über eine neue Lese-Route `GET /api/datenkern/medien/:id`:**
  - nur angemeldet;
  - Prüfsumme vor der Auslieferung;
  - `nosniff`, Sandbox-CSP, privater Cache;
  - kein öffentlicher Weg.
- **Mitarbeiter-Weg:** bekommt die Bildablage nur zum Lesen. Hochladen bleibt Lars vorbehalten (Recht `bild_hochladen`).
- **Getipptes bleibt erhalten**, wenn ein Foto gewählt, das Originalbild gesetzt oder hochgeladen wird.
- **Fix nebenbei: Kennungen mit „:“ in Pfaden.**
  - Problem: `encodeURIComponent` machte daraus `%3A`. Die Pfadhärtung (2E-5K) lehnt das mit 400 ab.
  - Betroffen: Bearbeiten, Papierkorb und Zurücksetzen von Aufschlägen und Extras, z. B. `aufschlag:innen:mittel`.
  - Lösung: Kennungen gehen jetzt roh in den Pfad. Sie sind laut `ID_PATTERN` pfadsicher.

## 4. Prüfungen

- jsdom: `tests/datenkern-editor.test.mjs` 9/9. `tests/datenkern-ui.test.mjs` ist an die neue Lasche angepasst.
- `npm test`: 1863/1864. Einziger Fehler: „panel data directories … directory descriptors“. Er tritt auch ohne diese Änderung auf (Root-Container).
- `npm run lint`, `npm run typecheck`, `npm run build`: ok.
- Browser (nur echter GitHub-Runner):
  - Test: `browser-tests/datenkern-ui.test.mjs` → „Etappe 6 Editor …“, für 390-dunkel und 1366-dunkel.
  - Bilder: `datenkern-e6-editor-{bereiche,pakete,foto-waehlen,eintrag,uebernommen,verlauf}-*.png`.
  - Testbild: im Test erzeugtes PNG. Keine Kundendaten.
- CI Head `01984a7` (Lauf 50953148866): check und browser grün. Bilder in `bilder-6/`.
- Befund aus dem ersten Bildbeleg (`c64cfb7`): Die klebende Knopfleiste verdeckte bei 1366 px Foto und Alt-Text.
  - Fix: Die Leiste steht jetzt normal am Formularende.
  - Warum: Ein langes Formular mit verdeckten Feldern ist schlechter als ein kurzer Weg nach unten.

## 5. Offene Punkte

- **O-6-1:** Die Webseite liest Erklärungen und Fotos noch nicht aus der Fassung, nur das Preismodell. Nächster Schritt nach Lars' OK (= O-V1).
- **O-6-2:** Die vorhandenen Fotos der Webseite sind nicht in der Mediathek.
  - Lars lädt sie hoch: nur eigene Fotos, Metadaten werden entfernt.
  - Kein automatischer Import, wegen Bildrechten und Herkunft.
- **O-6-3:** Den Status von Preisen ändert man weiter unter „Preise & Pakete“. Schutz: Ein Paket auf Entwurf würde es aus der Freigabe nehmen.
- **O-6-4:** Ein Titelbild je Eintrag. Eine Galerie je Eintrag gibt es nur, wenn Lars sie braucht.
