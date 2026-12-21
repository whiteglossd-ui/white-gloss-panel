# Etappe 2E: Verdrahtungsplan (nur Planung)

Stand 21.12.2026. Draft-PR #109, gestapelt auf #108 (2K). **Dieser PR verdrahtet nichts.** Er enthält nur dieses Dokument
und die [Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md). Es gibt keinen Code, keinen Merge, keinen Livegang,
keine Serveränderung, keine Kosten und keine Kundendaten. Die Handy-Leiste (O13) bleibt unberührt.

Die Grundlage ist der gelesene Code auf dem Stand `952f9be` (Panel) bzw. `47fb04a` (Webseite, main).
Was nicht geprüft werden konnte, ist als **Nicht verifiziert** markiert.

## 0. Kurzfassung

- **Ziel von 2E:** Datenkern, API und Oberfläche gehen in den Live-Build des Panels. Danach sind sie nur für Lars sichtbar
  und nur intern. Die Webseite merkt nichts, denn das V10-Gate bleibt zu.
- **Sechs kleine Schritte (2E-1 bis 2E-6).** Jeder Schritt ist ein eigener Draft-PR mit Tests zuerst. Jeder ist nach dem
  Merge **dunkel**, bis Lars den Schalter setzt.
- **Schalter `PANEL_DATENKERN_ENABLED`** nach dem vorhandenen Muster `PANEL_MCP_ENABLED`. Ohne den Schalter passiert
  nichts: Es werden keine Tabellen angelegt, die Route antwortet 404 und es gibt keine Seite.
- **Abschalten** geht auf drei Wegen: den Schalter aus- und den Dienst neu starten, einen Revert-PR mergen, oder
  automatisch über die vorhandene Release-Rücknahme.
- **Die Navigation im Panel bleibt in 2E unverändert.** Sie gehört zum geschützten Stand nach #100/#101. Lars öffnet
  „Webseite & Preise“ zuerst über eine eigene Seite. Der Menüpunkt kommt erst mit Lars' OK, am besten zusammen mit O13.
- **Neue Befunde aus der Code-Prüfung, die der Plan löst:**
  1. `CREATE TRIGGER IF NOT EXISTS` ersetzt keinen geänderten Trigger. Probe siehe Abschnitt 3.
  2. Der private Dateispeicher nimmt keine SHA-256-Schlüssel an.
  3. Die Server-Sicherung kennt keine Datenkern-Fotos.
  4. Der Veröffentlichen-Dialog vergleicht mit dem Stand vom letzten Laden der Übersicht.
  5. Der Server nimmt je Anfrage nur 16 MB an, der Datenkern erlaubt aber Bilder bis 25 MB.

## 1. Ausgangslage (geprüft)

| Thema | Befund | Beleg |
| --- | --- | --- |
| Live-Server | `server/start.mjs` → `createApplication` in `server/application.mjs`. Schemata entstehen beim Start (`teamSchema`, `mcpSchema` …). | `deploy/white-gloss-panel.service` (`ExecStart=/usr/bin/node server/start.mjs`) |
| Datenkern heute | Kein Live-Modul importiert ihn. Bündel `dist/server/index.js`: 0 × `dk_`. | Tests `datenkern-inhalte` (Bündel), `datenkern-ui` „Nicht verdrahtet …“, `datenkern-api` (team.mjs) |
| Datenkern-Tabellen live | Laut Code nie angelegt. | Live **nicht verifiziert** (kein Serverzugang, nicht nötig) |
| Statische Dateien | Jede Datei `public/*.{css,js,mjs,…}` wird ohne Anmeldung ausgeliefert. | `server/application.mjs:109`, `scripts/build.mjs` (kopiert `public/` nach `dist/client`) |
| Sicherheitsregeln Browser | CSP `script-src 'self'; style-src 'self'`. `src/datenkern-ui.mjs` setzt keine `style`-Attribute. | `application.mjs:69`, `grep style=` → 0 |
| Schalter-Muster | `env.PANEL_MCP_ENABLED==='true'`, Abschalten laut Doku mit „…=false und freigegebener Dienstneustart“. | `server/mcp-auth.mjs:10`, `docs/WG-MCP-001.md:137` |
| Umgebung | `/etc/white-gloss-panel/environment` wird einmalig erzeugt (`flag:'wx'`). Jede spätere Änderung ist eine Serveränderung. | `deploy/prepare-environment.mjs` |
| Release | Merge auf `main` → Job „Hostinger panel release“. Vor der Umschaltung läuft eine Pflicht-Sicherung, bei Fehler folgt eine automatische Rücknahme auf den alten Stand. | `.github/workflows/checks.yml:75–`, `deploy/install-panel.sh:121–134, 227–239` |
| Dateispeicher | `env.BUCKET` = `PrivateBucket` im Datenordner. Schlüssel nur `^[a-f0-9-]{36}$`. | `server/storage.mjs:14–16` |
| Sicherung | Kopiert `panel.sqlite` und nur Upload-Dateien aus `assets`, `accounting_documents`, `whatsapp_attachment_files` und `cloud_files`. | `server/backup.mjs:12–18` |
| Größe je Anfrage | Standard 16 MB; nur benannte Upload-Pfade bis 100 MB (`MEDIA_BYTES`). Der Datenkern erlaubt Bilder bis 25 MB (`MEDIA_MAX_BYTES`), sie würden heute mit 413 enden. | `server/application.mjs:6`, `server/media-upload.mjs:3`, `src/datenkern-inhalte-schema.mjs:13` |
| Ratenbegrenzung | Vorhanden: `limited(env,subject,now,max)` mit Stundenfenster (`auth_rates`). | `server/auth.mjs:53` |
| Mitarbeiter | Eigene Sitzung (`/mitarbeiter`, `/api/team-work/*`). Rechte stehen in `grants`, Werkstattzugänge sind begrenzt. | `server/team.mjs:9, 28–33, 125–169` |
| MCP | Scope fest `panel:read`, an 4 Stellen streng geprüft. | `server/mcp-auth.mjs:3, 43, 65, 116, 130` |
| Navigation | `menus` / `operatorNavigationSections` sowie `canRefreshScreen()` kennt nur `dialog[open]`. | `public/app.js:84–89, 170–175, 1018–1021` (geschützter Stand) |
| Veröffentlichen-Dialog | Der Unterschied kommt aus `state.ready`, also dem Stand vom letzten Laden der Übersicht. Beim Öffnen werden nur die Abweichungen neu geholt. | `src/datenkern-ui.mjs:432–434, 560–563` |
| Prüfsumme | `payload_hash = SHA-256(JSON.stringify(payload))` | `src/datenkern.mjs:481–483` |

## 2. Verdrahtung: Schritte, Reihenfolge, Schalter, Rückweg

### 2.1 Grundsätze

- **Dunkel zuerst.** Jeder Schritt wird gemergt, ohne dass sich live etwas ändert. Sichtbar wird er erst durch den Schalter.
- **Jeder Schritt ist ein eigener Draft-PR** im Stapel. Tests werden zuerst rot geschrieben, Gegenproben laut
  [Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md). Die CI ist grün (`check` und `browser`).
- **Merge nur mit Lars' Freigabe.** Ein Merge auf `main` ist ein Release von panel.white-gloss.de. Das gilt auch für
  #104–#108, die vorher in dieser Reihenfolge auf `main` müssten. Bis 2E-1 haben sie keine Live-Wirkung (Tests belegen das).
- **Rolle nur aus der Anmeldung.** Sie kommt aus `ownerAuth()` nach `isOwner` bzw. `teamAuth(account)` aus der Team-Sitzung.
  Rollenangaben in der Anfrage lehnt die API bereits ab (2C).
- **Kein Weg zur Webseite.** Es gibt in 2E keine Übertragung an white-gloss.de. Der bestehende Reiter „Website“ und
  `website_publications` laufen unverändert weiter.

### 2.2 Schritte

| Schritt | Inhalt | Dateien (geplant) | Sichtbar nach Merge? |
| --- | --- | --- | --- |
| **2E-1 Schalter, Schema, Route (Betreiber)** | `server/datenkern-schalter.mjs`: `datenkernEnabled(env)` ist genau dann wahr, wenn `env.PANEL_DATENKERN_ENABLED==='true'`. In `createApplication` laufen nur dann Migration (Abschnitt 3) und `seedDatenkern`. Die Route `/api/datenkern/*` ruft `handleDatenkernApi(request,{db:env.DB,auth:ownerAuth(),origin:env.PANEL_ORIGIN,now})` auf, nur bei `isOwner`. Ist der Schalter aus, antwortet sie 404. Kunden-Sitzungen bekommen 403 über die vorhandene Sperre. | `server/application.mjs`, neu `server/datenkern-schalter.mjs`, `src/datenkern.mjs` (Migration) | nein |
| **2E-2 Prüfsumme** | Neuer Abruf `GET /api/datenkern/freigabe-pruefung` liefert `{stand, pruefsumme, basisFreigabe, abweichungen}` aus **einem** Lesevorgang. `POST /veroeffentlichen` verlangt `pruefsumme`. Details in Abschnitt 4. | `src/datenkern.mjs`, `server/datenkern-api.mjs`, `src/datenkern-ui.mjs` | nein |
| **2E-3 Bildablage, Sicherung, Ratenbegrenzung** | `mediaStore` auf `env.BUCKET` mit eigener Datei-ID (UUID). Zuordnung SHA-256 → Datei-ID in `dk_media_files`. `server/backup.mjs` nimmt `dk_media_files` in die Sicherung auf. `requestBodyLimit` erlaubt für `/api/datenkern/medien` genau 26 MB (25 MB Bild plus Formular-Rahmen), nicht 100 MB. `limited()` für Schreibaktionen und Upload (Vorschlagswerte in Abschnitt 2.4). | `server/datenkern-api.mjs`, neu `server/datenkern-ablage.mjs`, `server/backup.mjs`, `server/application.mjs:6`, Migration v2 | nein |
| **2E-4 Oberfläche ausliefern (eigene Seite)** | Der Build kopiert `src/datenkern-ui.mjs` und `.css` nach `dist/client`. Neue Seite `/webseite-preise` (HTML in `public/`, Route nur Betreiber, bei Schalter aus 404). Ein kleines Startskript holt die Rolle vom Server (nur Anzeige, D43) und bindet `mountDatenkernUi` ein. Der Browser-Test läuft über die echte Anwendung statt über `/__2d/`. | `scripts/build.mjs`, neu `public/webseite-preise.html`, neu `public/webseite-preise.js`, `server/application.mjs`, `browser-tests/datenkern-ui.test.mjs` | nein (erst mit Schalter) |
| **2E-5 Mitarbeiter** | Das Recht `datenkern.entwurf` kommt in `grants` (`server/team.mjs`), nicht kombinierbar mit `workshop.operate`. Route `/api/team-work/datenkern/*` mit `teamAuth(who)` (Pfad intern auf `/api/datenkern/*` abgebildet). Dazu ein Einstieg auf der Mitarbeiterseite. Ob die Einstellungen das neue Recht ohne Oberflächenänderung anzeigen: **Nicht verifiziert**, beim Bau prüfen. | `server/team.mjs`, Mitarbeiterseite | nein; erst wenn Lars das Recht vergibt |
| **2E-6 Menüpunkt im Panel** *(Lars-Gate, geschützter Stand)* | „Webseite & Preise“ unter BETRIEB bzw. „Mehr“. `canRefreshScreen()` erkennt zusätzlich `[role="dialog"]` und offene Formulare des Bereichs (2D §8). Am besten zusammen mit O13 als ein freigegebener Schritt, mit Browser-Test 390/1366 px. | `public/app.js` | ja, nur für Lars |

**Nicht in 2E:**
- MCP-Schreiben (O12, Etappe 6) und KI-Assistent im Panel (`kiAssistantAuth`).
- Übertragung zur Webseite (Etappe 3).
- HEIC/WebP (D41).
- Entfernen alter Bereiche (Etappe 9).

### 2.3 Freischalten (Ablauf nach dem Merge, nur mit Lars)

1. Alle 2E-PRs bis zum gewünschten Schritt sind gemergt, der Release ist bestätigt (`/healthz` liefert den Commit).
   Eine grüne CI allein ist kein Release-Beleg.
2. Lars oder Codex mit Lars' Freigabe setzt `PANEL_DATENKERN_ENABLED=true` in der Panel-Umgebung. Das ist eine
   **Serveränderung**, danach folgt ein freigegebener Dienstneustart.
3. Beim Start legt das Panel die Datenkern-Tabellen an und schreibt die Startwerte. Die Startwerte sind V10, nur intern.
4. Lars öffnet `/webseite-preise` und prüft. Es gibt keine echten Kundenvorgänge, die Webseite ändert sich nicht.

### 2.4 Ratenbegrenzung (Vorschlag, beim Bau mit Tests festlegen)

| Aktion | Grenze je Stunde | Warum |
| --- | --- | --- |
| Schreiben (anlegen, ändern, Papierkorb, veröffentlichen), Betreiber | 600 | Normale Pflege bleibt frei, eine Schleife wird gebremst. |
| Schreiben, Mitarbeiter | 120 | Entwürfe ja, Massenänderungen nein. |
| Bild-Upload | 60 | Jedes Bild wird geprüft und bereinigt, das kostet Rechenzeit. |
| Texte prüfen | 300 | Nur Rechnen, kein Speichern. |

Die Antwort ist dann 429 mit einer klaren Meldung, gespeichert wird nichts.

### 2.5 Abschaltweg und Rückweg

| Fall | Weg | Wirkung | Wer |
| --- | --- | --- | --- |
| Fehler im Datenkern-Bereich | `PANEL_DATENKERN_ENABLED=false` (oder Zeile entfernen) und Dienstneustart | Route 404, Seite 404, kein Menüpunkt. **Daten bleiben** (Tabellen sind additiv). | Lars / Codex mit Freigabe (Serveränderung) |
| Fehler im Code eines Schritts | Revert-PR auf `main` | Release des vorherigen Codes inklusive Pflicht-Sicherung. Datenkern-Tabellen bleiben und werden ignoriert. | Lars (Merge) |
| Release startet nicht | vorhandene automatische Rücknahme im Installer | Der alte Release-Link wird wieder aktiv. | automatisch |
| Falscher Inhalt veröffentlicht | Datenkern „Rückgängig“ auf eine frühere Freigabe (mit Bestätigung, 2K) | Nur panel-intern, solange das Gate zu ist | Lars |

**Warum die Tabellen beim Rückweg bleiben:** Löschen wäre endgültig. Leere oder ungenutzte `dk_`-Tabellen stören
keinen anderen Bereich. Aufräumen geht nur mit Lars' ausdrücklicher Freigabe.

## 3. Migration `confirmed_json` beim ersten Anlegen

**Lage:**
- Live gibt es laut Code keine `dk_`-Tabellen.
- Das erste Anlegen in 2E-1 nutzt das aktuelle Schema, darin ist `confirmed_json` schon enthalten.
- Ein echtes Nachrüsten braucht es heute deshalb nicht.
- Später ändert sich das Schema aber, das zeigt 2E-3 mit `dk_media_files`.
- Außerdem kann es Datenbanken mit einem älteren Stand geben, z. B. aus einer früheren Prüfung.

**Probe** (21.12.2026, Node 22, SQLite 3.54.1, nur im Speicher):
- `ALTER TABLE … ADD COLUMN confirmed_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(…) AND json_type(…)='array')`
  funktioniert auf einer gefüllten Tabelle. Alte Zeilen bekommen `[]`, ungültige neue Werte lehnt die CHECK-Regel ab.
- Ein Sperr-Trigger (BEFORE UPDATE) stört das Nachrüsten nicht.
- **`CREATE TRIGGER IF NOT EXISTS` mit neuem Inhalt lässt den alten Trigger stehen.**
  Folge: Geänderte Schutz-Trigger, wie die Fotos-Sperre aus 2K oder das Protokoll mit `confirmed`, würden auf einer
  älteren Datenbank **still fehlen**.
- Die SQLite-Version des Live-Servers ist **nicht verifiziert** (eingebaut in die dortige Node-Version).

**Plan (D66):**
1. Neue Tabelle `dk_schema_version(version INTEGER NOT NULL)` mit genau einer Zeile, ohne Löschen und ohne Rückwärts-Änderung.
2. `applyDatenkernMigrations(db)` statt `applyDatenkernSchema(db)` beim Start:
   - **Keine `dk_`-Tabelle vorhanden:** volles aktuelles Schema anlegen und Version setzen, beides in einem `batch`.
   - **Tabellen ohne Versionszeile (Altstand):** fehlende Spalten nachrüsten (`confirmed_json`), alle `dk_`-Trigger mit
     `DROP TRIGGER IF EXISTS` löschen und neu anlegen, dann Version 1 setzen. Auch das läuft in einem `batch`.
   - **Version kleiner als im Code:** die Schritte v→v+1 der Reihe nach ausführen. Jeder Schritt legt seine Trigger neu an.
   - **Version größer als im Code** (älterer Code nach einem Revert): Der Datenkern startet nicht, die Route meldet 503.
     Der Rest des Panels läuft weiter. Ein älterer Code schreibt nie in ein neueres Schema.
3. Danach prüft eine Selbstkontrolle beim Start Spalten und Trigger mit `PRAGMA table_info` und `sqlite_master`.
   Bei einer Abweichung antwortet der Datenkern mit 503 statt mit halbem Schutz.
4. Vorher läuft die Pflicht-Sicherung des Releases. Es kommt keine neue Sicherung hinzu.

## 4. Prüfsumme des gezeigten Stands (Grenze 2K §5 schließen)

**Problem heute:**
- Der Dialog zeigt den Unterschied aus `state.ready`, also dem Stand vom letzten Laden der Übersicht.
- Der Server veröffentlicht den Arbeitsstand zum Zeitpunkt des Klicks.
- Dazwischen kann ein zweites Gerät aktive Einträge ändern.
- Die Bestätigung bindet nur Kennungen, keine Werte.

**Lösung (D67):**
1. `GET /api/datenkern/freigabe-pruefung` baut den Freigabe-Stand **einmal** und liefert daraus:
   - `stand`: der Inhalt, den der Dialog zeigt,
   - `pruefsumme`: `SHA-256(JSON.stringify(stand))`, derselbe Text, den `insertRelease` als `payload_hash` speichert,
   - `basisFreigabe`: die Nummer der letzten Freigabe,
   - `abweichungen`: die aus genau diesem Stand berechneten Abweichungen.
2. Der Dialog lädt das beim **Öffnen** neu und vergleicht `releaseDiff(freigabe, stand)`.
3. `POST /veroeffentlichen` verlangt `{expectedRevision, pruefsumme, bestaetigt}`. Der Server baut den Stand neu, rechnet
   die Prüfsumme und vergleicht sie.
   - Ungleich → 409 „Der Stand hat sich seit dem Öffnen geändert. Bitte neu prüfen.“ Es wird nichts gespeichert.
   - Fehlt die Prüfsumme → 422.
4. **Rückgängig:** Der Dialog sendet die `payload_hash` der Ziel-Freigabe mit. Der Server vergleicht sie mit der
   gespeicherten Freigabe (Schutz gegen ein falsches Ziel). `expectedRevision` schützt wie bisher den Stand der letzten Freigabe.
5. Die Bestätigung (2K) bleibt. Gespeichert wird zusätzlich die Prüfsumme des bestätigten Stands. Das ist die
   `payload_hash` der neuen Freigabe, damit ist der Beleg vollständig.

**Warum Prüfsumme statt Protokoll-Nummer (Vorschlag 2D §8):**
- Die Prüfsumme bindet genau die gezeigten Werte.
- Eine Protokoll-Nummer ändert sich auch bei Entwürfen, die gar nicht in die Freigabe gehen. Das würde unnötige 409 erzeugen.

## 5. V10-Gate: 149/349 € bleiben live bis zur Freigabe als Ganzes

### 5.1 Bis zum Umschalten (2E und Etappe 3 gemergt, Gate zu)

| Ort | Was live gilt | Warum es so bleibt |
| --- | --- | --- |
| Webseite `/preise`, Pakete, Konfigurator, `llms.txt`, Schema | 149 / 349 / 899 € aus `src/data/prices.ts` | Die Webseite liest den Datenkern in 2E nicht. Ab Etappe 3 liest sie nur `live`, und das ist bei geschlossenem Gate immer `null` (`loadLiveRelease`). |
| Panel: Preisrechner, Angebote, Aufträge | wie heute aus `src/catalog.mjs` / `service_prices` | 2E fasst diese Wege nicht an. Gespeicherte Auftragspreise bleiben unverändert. |
| Panel-Datenkern | V10 als Arbeitsstand und Freigaben, **nur intern** | `V10_LIVE_GATE.open=false` ist eine Konstante im Code. Öffnen geht nur per eigenem PR. |

Die Tests aus 2A–2K (`V10_LIVE_GATE.open===false`, `loadLiveRelease → null`) bleiben Pflicht in jedem 2E-PR.

### 5.2 Umschaltmoment (frühestens nach Etappe 3, nur auf Lars' „Live gehen“)

**Vorbedingungen (alle):**
1. Etappe 3 ist gemergt und läuft dunkel. Die Webseite liest, findet bei geschlossenem Gate nichts und zeigt den eingebauten Stand.
2. Es gibt eine Datenkern-Freigabe mit den V10-Werten. Alle Abweichungen sind bestätigt (2K), die Wertediffs hat Lars gesehen.
3. O1, O2 und O8 sind entschieden (Konfigurator). Über #123 und #124 (Webseite) ist entschieden.
4. Frische Sicherungen beider Systeme liegen vor. Eine Ausgangsmessung per `whitegloss-live-check` ist abgelegt.

**Ablauf:**
1. PR „V10 live“ im Panel: `V10_LIVE_GATE.open=true`. Die Tests werden bewusst umgestellt: Das Gate ist offen,
   `loadLiveRelease` liefert die Freigabe. Merge nur auf „Live gehen“.
2. Nach dem Release überträgt das Panel die Freigabe über den signierten Kanal (Etappe 3) an die Webseite.
3. Die Webseite prüft Signatur, Prüfsumme und Schema. Ist alles in Ordnung, zeigt sie V10. Sonst bleibt sie beim eingebauten Stand.
4. Live-Prüfung ohne echte Anfragen: `/preise`, Paketseiten, Konfigurator, `llms.txt`, Schema-JSON.
5. Änderungsbericht für externe Stellen (Google-Profil, Anzeigen). Nicht behaupten, dass diese schon geändert sind.

**Zurück:**
- **Inhalt falsch:** Datenkern-Rückgängig auf eine frühere Freigabe. Das wirkt sofort und braucht eine Bestätigung.
- **V10 als Ganzes zurück:** Revert des Gate-PR. Das Panel sendet dann ein signiertes „live: keiner“. Die Webseite
  **verwirft** die Lesekopie und zeigt wieder den eingebauten Stand (149/349). Das muss in Etappe 3 gebaut und getestet sein.
  Sonst bliebe die alte V10-Kopie stehen.

## 6. Alter Bearbeitungsbereich und Studio: Gleichwertigkeit, Entfernen erst nach Export

**In 2E wird nichts entfernt (D72).**
- Der Panel-Reiter „Website“ (`public/website.js`, geschützter Stand) bleibt.
- Webseite `/admin`, `/login`, Studio und Alt-Editor bleiben.
- Das Entfernen ist Etappe 9, als eigener PR und nur mit Lars.

### 6.1 Gleichwertigkeits-Matrix (Stand nach 2K)

| Fähigkeit | Studio (Webseite) | Panel „Website“ | Datenkern nach 2E | gleichwertig? |
| --- | --- | --- | --- | --- |
| Preise, Pakete, Klassen, Extras | nein | ja (`service_prices`) | ja (V10, Abweichungen, Wertediff) | ja |
| Leistungen | Seiten | ja | ja (`dk_services`, SEO-Pflicht) | ja |
| Orts-/Landingpages | ja | Landingpages | ja (`dk_location_pages`) | ja |
| FAQ | ja | je Leistung | ja (`dk_faq`) | ja |
| Öffnungszeiten | – | `hoursLabel` | ja (strukturiert, Faktenblatt-Wächter) | ja |
| Start, Über uns, Galerie | ja | nein | `dk_contents` (Seite/Baustein: Titel, Text, Bilder) | **teilweise**: kein Hero/Lead/Abschnitte als eigene Felder |
| Ratgeber (21 Artikel) | Studio-Modell | nein | nein | **nein**. Liegt heute im Code (Git), daher kein Datenverlust. |
| Kontakt/Visitenkarte | – | ja | nein | **nein** |
| Bewertungen, Vorher/Nachher | – | ja | nein. Bewertungen nur aus der Live-Quelle (Faktenwächter). | **nein** |
| Foto-Upload | ja: WebP ≤ 2400 px | nein (nur Pfad) | ja: JPEG/PNG, Metadaten bereinigt, Alt-Pflicht, Ablage ab 2E-3 | **teilweise**: keine Bildgrößen oder WebP-Ableitungen (Etappe 4) |
| Entwurf → Veröffentlichen | ja | Übertragen, die Webseite liest es nicht | ja, mit Bestätigung und Prüfsumme | ja (panel-intern) |
| Vorschau | Studio-Vorschau | nur JSON | Wertediff, kein Layout | **teilweise**: Layout-Vorschau kommt mit Etappe 3 |
| Fassungen, Rückgängig, Papierkorb, Protokoll | ja | Fassungen; endgültig löschen | ja, ohne endgültiges Löschen | ja |
| Handy | nicht verifiziert | nicht belegt | ja (Browser-Test 390 px) | ja |

**Ergebnis:** Die Gleichwertigkeit ist **noch nicht** erreicht. Offen sind Kontakt/Visitenkarte, Bewertungen,
Vorher/Nachher, Ratgeber, Bildgrößen und die Layout-Vorschau. Deshalb wird in 2E nichts entfernt.

### 6.2 Bedingungen für Etappe 9 (Entfernen)

Alle müssen erfüllt sein:
1. **Export Webseite:** `cms_items`, `cms_revisions`, `cms_media` und der Ordner `CMS_MEDIA_DIR` sind gezielt exportiert,
   mit Prüfsumme, außerhalb der Repositories. Das braucht Serverzugang und Lars' Freigabe (Etappe 0 §13.4).
   - Bisher gibt es nur die Hostinger-Wochensicherung vom 18.12.2026 (kein gezielter Export).
   - Ob die Studio-Tabellen live existieren: **nicht verifiziert**. Der letzte Doku-Stand vom 08.11.2026 sagt „nicht vorhanden“.
2. **Export Panel:** Für `website_*` und die Revisionstabellen genügt die tägliche Panel-Sicherung
   (`white-gloss-panel-backup.timer`, täglich 03:30 Uhr). Vor dem Entfernen wird sie zusätzlich manuell ausgelöst.
3. Jede Zeile der Matrix steht auf „ja“, oder Lars verzichtet ausdrücklich auf die Fähigkeit.
4. Übernahme: Studio-Inhalte, die es live gibt, stehen im Datenkern. Ein Propagationstest belegt das (Etappe 4).
5. Lars gibt frei. Danach folgt ein eigener PR je Repository. Ein Rückweg per Revert ist möglich, weil die Daten im Export liegen.

## 7. Abnahmekriterien, Tests, Risiken, Lars-Gates

### 7.1 Abnahme je Schritt (zusätzlich zur Testspezifikation)

- `npm run lint`, `npm run typecheck` und `npm test` sind grün. Die CI `check` und `browser` ist grün.
- **Schalter aus:**
  - Es gibt keine `dk_`-Tabelle in einer frisch gestarteten Test-Datenbank.
  - `/api/datenkern/*` und `/webseite-preise` antworten 404.
  - Der Menüpunkt fehlt.
- **Schalter an:**
  - Nur Lars sieht den Bereich. Mitarbeiter sehen ihn erst mit dem Recht und erst ab 2E-5.
  - KI hat keinen Zugang (O12).
- V10-Gate zu: `/api/datenkern/live` liefert `live:null` und `gate.open:false`.
- Der Slogan ist exakt „No Compromise. Only Results.“. Es gibt keine Wochenendtermine und keine Garantien. Der
  Faktenwächter läuft auch über die neuen Wege.
- Bestehende Bereiche bleiben unverändert: Reiter „Website“, Übertragung zur Webseite, Preisrechner, Handy-Leiste.
  Die vorhandenen Browser-Tests sind grün.
- Jeder Schritt hat einen Bericht mit Gegenproben (Schutzstelle ausbauen → Test rot) und Bildern 390/1366 px, wo es eine
  Oberfläche gibt.

### 7.2 Risiken

| Risiko | Wirkung | Gegenmittel |
| --- | --- | --- |
| Merge = Release (auch #104–#108) | Ungeprüftes geht auf panel.white-gloss.de | Nur auf Lars' Freigabe. Bis 2E-1 ohne Live-Wirkung (Tests). Ab 2E-1 hinter dem Schalter. |
| Trigger bleiben auf einer Alt-Datenbank alt | Schutz fehlt still | Versionierte Migration, Trigger werden neu angelegt, Selbstkontrolle → 503 (Abschnitt 3) |
| Älterer Code nach Revert auf neuerem Schema | Schreibfehler | Datenkern startet dann nicht (503), Rest läuft |
| Fotos fehlen in der Sicherung | Verlust bei einem Serverschaden | `dk_media_files` in `backup.mjs`, Test mit Sicherung und Wiederherstellung |
| Datenkern-Bilder füllen den Datenordner | Speicher | 25 MB je Bild (vorhanden), Upload-Grenze je Stunde, Anzeige der Gesamtgröße in der Übersicht (Vorschlag) |
| Bilder über 16 MB scheitern mit 413 | Upload bricht ohne Datenkern-Meldung ab | Eigene Grenze 26 MB für den Upload-Pfad (2E-3). Der Gesamtpuffer von 120 MB bleibt (`server/start.mjs`). |
| Navigation berührt geschützten Stand | Regression in #100/#101 | Eigene Seite zuerst, Menüpunkt nur mit Lars (2E-6) |
| Neuzeichnen schließt den Dialog | Bestätigung geht verloren | `canRefreshScreen` erweitern (2E-6); eigene Seite hat kein Neuzeichnen |
| Panel-Preisrechner und Angebote bleiben auf dem alten Katalog | Panel und Webseite weichen nach dem V10-Umschalten ab (vgl. W10) | Eigener Schritt nach dem Umschalten, nicht Teil von 2E oder Etappe 3. Lars entscheidet Zeitpunkt. |
| Schalter braucht Serveränderung | Abhängig von Lars/Codex | Bewusst so, gleiches Muster wie MCP. Abschalten geht auch per Revert ohne Serverzugang. |
| Faktenwächter bleibt Mustererkennung | Einzelne Umgehung | Freigabe mit Wertediff bleibt das letzte Tor (2K §5) |

### 7.3 Lars-Gates mit Empfehlung

| Punkt | Frage | Empfehlung | Nötig vor |
| --- | --- | --- | --- |
| **„Live gehen“ 2E** | Stapel #104–#108 und 2E-1… mergen, Schalter setzen | Schrittweise: zuerst 2E-1 bis 2E-4, Schalter nur für Lars. 2E-5 erst nach einer Woche ohne Befund. | jedem Merge |
| **O1** | Dauer Leasingrückgabe | Keine Dauer anzeigen, bis Lars einen Wert nennt. | Etappe 3 (Konfigurator) |
| **O2** | Welche Zustandsstufe bestimmt die Dauer | Die höchste gewählte Stufe (nie zu kurz zugesagt). Lars bestätigt den Wert. | Etappe 3 |
| **O7** | Termine außerhalb der Öffnungszeiten / Wochenende | Live-Widerspruch beheben: Webseiten-PR #124 („Wochenendzusagen … korrigieren“, Draft, laut Muse abnahmefähig) freigeben. Datenkern bleibt bei Mo–Fr 09–17. | sofort (live falsch); spätestens Etappe 3 |
| **O8** | Welche Pakete als „ab“-Preis | Nur Leasing „ab 349 €“, Ceramic 899 € ohne „ab“ (aktuelle Daten). | Etappe 3 |
| **O9** | Kostenlose Abholung in allen Teilorten? | So lassen: Hauptort und die auf der Webseite genannten Teilorte kostenlos, übrige nach Prüfung (D59). | Etappe 3 |
| **O10** | Fotos von Kundenfahrzeugen | Bis zur Klärung nur Fotos ohne erkennbares Kennzeichen und ohne Personen. Lars prüft jedes Bild. Rechtsfrage bei Bedarf mit Berater klären. | 2E-3 (Upload live) |
| **O11** | Inhalte vor V10 live? | Ein Gate für alles lassen (D12). Ein eigenes Inhalte-Gate erhöht den Aufwand in Etappe 3. | Etappe 3 |
| **O12** | KI-Schreiben über MCP | In 2E aus. Neu entscheiden, wenn 2E stabil läuft (Etappe 6, eigener Scope und neue Zustimmung). | Etappe 6 |
| **O13** | Handy-Leiste umstellen | Eigener Schritt zusammen mit 2E-6 (Menüpunkt), mit Browser-Test 390 px. | 2E-6 |
| **D41** | HEIC/WebP | Jetzt nicht. iPhone auf „Maximale Kompatibilität“ stellen (Kamera-Formate, liefert JPEG). Für WebP-Ableitungen (Etappe 4) zuerst die vorhandene Abhängigkeit `@jsquash/webp` prüfen, bevor eine neue Bibliothek kommt. Eignung **nicht verifiziert**. | Etappe 4 |
| **#123 / #124** (Webseite) | Offene PRs auf denselben Dateien wie Etappe 3 | Vor Etappe 3 entscheiden (Konflikte in `configurator.tsx`, `site.ts`, `preise.tsx`, `pakete.$slug.tsx`). | Etappe 3 |

## 8. Schätzung Etappe 3: Webseite liest Fassung + Konfigurator

**Legende:** S = Stunden, M = 1–2 Arbeitstage, L = 3–5 Arbeitstage. Die Werte gelten für Bau, Tests und Bericht. Wartezeit auf Lars,
Muse oder CI ist nicht enthalten. **Schätzung, keine Zusage.** Grundlage sind die Dateigrößen auf `main` (`47fb04a`):
- `configurator.tsx` hat 1000 Zeilen, `site.ts` 1340 Zeilen.
- 12 Dateien lesen `data/prices`.
- 90 Fundstellen mit Altpreisen verteilen sich auf 31 Dateien (Etappe 0).

| Teil | Inhalt | Aufwand | Abhängig von |
| --- | --- | --- | --- |
| 3A Übertragung | Das Panel sendet die Freigabe über den vorhandenen signierten Kanal (neues Protokoll neben `white-gloss-catalog/v1`). Dazu kommt das signierte „live: keiner“. Die Webseite speichert die Lesekopie. Neue Postgres-Tabelle: **Migration auf dem Webseiten-Server nur mit Lars**. | M | 2E-1/2E-2 |
| 3B Leser und Rückfall | Lesen in einer Reihenfolge: gültige Lesekopie, dann letzte gültige Lesekopie, dann eingebauter Stand. Gate-Status beachten. Panel-Ausfall-Test. | M | 3A |
| 3C Preis-Engine | V10-Engine byte-gleich in die Webseite (wie `catalog-reference.mjs`), die 10 Kontrollbeispiele als Tests. | S–M | – |
| 3D Konfigurator neu | Ablauf 1 Zustand · 2 Leistungen · 3 Übersicht. 9er-Rundung, keine Cent. Kein Preis, wo die Regel es sagt. | L | 3B, 3C, O1, O2, O8, #123/#124 |
| 3E `/preise` und Paketseiten | aus der Fassung, mit Rückfall | M | 3B |
| 3F Inhalte | FAQ, Öffnungszeiten, Orte, Ortsseiten, Texte aus der Fassung | M | 3B, O11 |
| 3G Schema, `llms.txt`, Sitemap | heute zur Bauzeit (`scripts/write-offers.mjs`). Entweder zur Laufzeit erzeugen oder nach der Übertragung neu bauen. Entscheidung in 3G. | M | 3B |
| 3H Vorschau | Vorschau-Render mit Token, `noindex`, nur für Lars | M | 3A |
| 3I Nachweise | Propagationstest: Entwurf → Vorschau neu → live alt → Veröffentlichen → alle neu → Rückgängig → alle alt. Gate-Revert-Test (Lesekopie wird verworfen). Bilder 390/1366 über CI. | M | 3A–3H |
| 3J Umschaltung | PR „V10 live“, Ablauf Abschnitt 5.2 | S | alles + „Live gehen“ |

**Summe:** etwa **11–21 Arbeitstage** Bauzeit, verteilt auf 8–10 Draft-PRs. Der größte Unsicherheitsposten ist 3D
(Konfigurator, offene Lars-Punkte, Konflikt mit #123/#124). Danach folgen Etappe 4 (Inhalte und Fotos, Studio-Übernahme)
und Etappe 9 (Entfernen, Abschnitt 6.2).

## 9. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D64 | Der Schalter ist die Umgebungsvariable `PANEL_DATENKERN_ENABLED`, Standard aus. | Das gleiche Muster wie `PANEL_MCP_ENABLED`. Es gibt keinen neuen Mechanismus und der Weg ist dokumentiert. |
| D65 | Zuerst eine eigene Seite `/webseite-preise`, der Menüpunkt kommt erst mit Lars (2E-6). | `public/app.js` gehört zum geschützten Stand #100/#101. So wird 2E-1 bis 2E-5 ohne diese Datei möglich. |
| D66 | Versionierte Migrationen (`dk_schema_version`), Trigger werden bei jedem Versionsschritt neu angelegt, unbekannte Version → 503. | Die Probe zeigt, dass `IF NOT EXISTS` alte Trigger stehen lässt. Der Schutz darf nicht still fehlen. |
| D67 | Die Prüfsumme ist der SHA-256 des Freigabe-Texts. Stand, Prüfsumme und Abweichungen kommen aus einem Abruf. | Sie bindet genau die gezeigten Werte, ohne unnötige 409 durch Entwürfe. |
| D68 | Die Bildablage nutzt den vorhandenen privaten Speicher (`env.BUCKET`) mit eigener Datei-ID. Die Sicherung wird erweitert. | Das braucht keine Serveränderung, der Ordner ist schon beschreibbar. Der Speicher verlangt 36-Zeichen-Schlüssel. |
| D69 | Die Ratenbegrenzung nutzt `limited()` mit den Vorschlagswerten aus 2.4. | Der Mechanismus ist vorhanden und getestet. |
| D70 | Mitarbeiter kommen erst in 2E-5, nach einer stabilen Phase nur mit Lars. | Ein kleinerer Kreis findet Fehler mit weniger Wirkung. |
| D71 | MCP und KI-Assistent bleiben in 2E unverdrahtet. | O12 ist offen. |
| D72 | In 2E wird nichts Altes entfernt. | Die Gleichwertigkeit fehlt (6.1) und der Export fehlt (6.2). |
| D73 | Die Webseite liest in Etappe 3 eine übertragene Lesekopie, nicht live beim Seitenaufruf. | Ein Panel-Ausfall darf die Webseite nicht stören (Bauplan 9.1). |

## 10. Stopp

- Dieser PR ist nur Planung. Er enthält nur Doku: keine Code-Änderung, keine Verdrahtung, keinen Merge, keinen Livegang.
- 2E-1 beginnt erst nach Muses Abnahme dieses Plans und Lars' Gate.
