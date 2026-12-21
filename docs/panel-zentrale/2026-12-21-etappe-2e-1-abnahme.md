# Abnahmebericht Etappe 2E-1: Schalter, Schema beim Start, Route (nur Betreiber)

Stand 21.12.2026. Branch `claude/etappe-2e-1-schalter`, Draft-PR #110 gestapelt auf #109 (Stapel nicht umgeschrieben).
Grundlage: [Verdrahtungsplan §2–3](2026-12-21-etappe-2e-plan.md) und [Testspezifikation 2E-1](2026-12-21-etappe-2e-testspezifikation.md).
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten. Handy-Leiste (O13) und `public/app.js` nicht angefasst.

## 1. Ergebnis in Kürze

- **Dunkel hinter `PANEL_DATENKERN_ENABLED`.** Nur die Zeichenkette `true` schaltet ein.
  Ohne Schalter: keine `dk_`-Tabelle, Route `/api/datenkern/*` antwortet 404, keine Seite, und kein Datenkern-Modul wird geladen.
- **Mit Schalter (nur Betreiber):** Beim Start laufen Migration, Selbstkontrolle und Startwerte. `/api/datenkern/*` läuft über die
  geprüfte 2C-Schnittstelle mit `ownerAuth()`. Kunden bekommen 403, ohne Anmeldung kommt 401, Mitarbeiter haben keinen Zugriff.
- **V10-Gate bleibt zu.** Auch nach einer Freigabe im Test liefert `/live` `live:null`. 149/349 € bleiben live.
- **Fehler halten das Panel nicht an.** Unbekannte Version, Abweichung in der Selbstkontrolle oder ein Schema-Fehler betreffen nur
  den Datenkern (503). `/healthz` und alle anderen Bereiche laufen weiter.
- **Tests zuerst:** Die ersten 15 Tests (T1.1–T1.13, gleichzeitiger Start, Quelltext) entstanden vor dem Code. Gegen den alten
  Stand waren 14 davon rot. T1.6 (401 ohne Anmeldung) war schon vorher grün und wacht jetzt über die Reihenfolge.
  T1.14 (Rückweg) kam nach dem Bau als Beleg dazu. Insgesamt sind es 16 neue Tests.
- **Gegenproben:** G1–G9 aus der Testspezifikation und 4 Zusatzproben. Jede Schutzstelle wurde einzeln ausgebaut.
  Danach wurde jedes Mal ein Test rot (13/13, Abschnitt 4).
- **Rückweg belegt:** Schalter aus, Revert auf den alten Code, Installer-Rücknahme. Die Daten bleiben jeweils erhalten (Abschnitt 5).

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `server/datenkern-schalter.mjs` (neu) | `datenkernEnabled(env)` (`=== 'true'`), `isDatenkernPath`, `startDatenkern(env)` (wirft nie, Status `aus`/`an`/`fehler`), `datenkernRoute(env,request,{isOwner})`. Keine statischen Importe: Die Datenkern-Module kommen per `import()` erst nach der Schalter-Prüfung. |
| `src/datenkern-migration.mjs` (neu) | `DATENKERN_SCHEMA_VERSION=1`, Tabelle `dk_schema_version` (eine Zeile, nie löschen, nie zurück), `applyDatenkernMigrations` (frisch, Altstand, neuere Version), `checkDatenkernSchema` (Selbstkontrolle gegen eine frische Referenz). |
| `server/application.mjs` | 4 Zeilen: Import des Schalters, `env.datenkernStatus=await startDatenkern(env)` vor dem Request-Handler, Routenzeile direkt nach `isOwner` (nach der Anmeldung, vor der Kunden-Sperre). |
| `server/datenkern-api.mjs` | Rollen-Schlüssel in der Abfrage (`?rolle=`, `?actorKind=` …) → 400 statt still ignoriert (D77). |
| `tests/datenkern-schalter.test.mjs` (neu) | T1.1–T1.14, gleichzeitiger Start (2 Verbindungen auf einer Datei), Quelltext-Wächter. |
| `tests/fixtures/datenkern-altstand-2d.json` (neu) | Datenbank-Stand von `83f1ab7` (2D, vor 2K): altes Schema, Startwerte, eine Freigabe. Mit dem alten Code erzeugt. Keine Kundendaten, keine E-Mail. |
| `tests/datenkern-api.test.mjs` | Ein Prüfschritt aus 2C angepasst: Abfrage-Rolle jetzt 400 (vorher 201 mit Rolle aus der Anmeldung). Kopfzeilen bleiben wirkungslos. |
| Skills `wg-panel-datenkern` (beide Spiegel) | Abschnitt „Schalter und Start (Etappe 2E-1)“. |

**Nicht geändert:** `public/*` (keine Seite, kein Menüpunkt), `server/team.mjs`, `server/mcp*.mjs`, `scripts/build.mjs`, `src/schema.mjs`,
Handy-Leiste, Webseiten-Repo, Server.

**Wirkung eines Merges ohne Schalter** (heute steht er nicht in der Server-Umgebung):
- Betreiber `GET /api/datenkern/*` antwortet 404 statt 405. Kunden bekommen 404 statt 403. Ohne Anmeldung bleibt es 401.
- Sonst ändert sich nichts. Der Datenkern-Start kostet ohne Schalter 0,1 ms. Bündel `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`.

**Start mit Schalter:** Der erste Start dauert 50 ms, jeder weitere 40 ms (gemessen im Speicher, Node 22).
Der Großteil ist die Referenz-Datenbank der Selbstkontrolle.

## 3. Tests (Spezifikation → Umsetzung)

| Test | Prüft | Ergebnis |
| --- | --- | --- |
| T1.1 | Ohne Schalter: 0 `dk_`-Objekte, `/api/datenkern`, `/live`, `/eintraege/…` und POST → 404, auch nach Anfragen keine Tabelle, `/webseite-preise` ohne eigene Seite, `/healthz` 200 | ✓ |
| T1.2 | `false`, `1`, `TRUE`, `True`, leer, `" true"`, `"true "`, `yes`, `on` sowie die Werte `true` und `1` (kein Text) → aus | ✓ |
| T1.3 | `true`: Tabellen, Startwerte und Version 1 sind angelegt. Ein zweiter Start ändert nichts (Schema, Protokoll-Anzahl, Startwerte, Versionszeile). Gleich wie die Referenz. Versionszeile nicht löschbar, nicht rückwärts | ✓ |
| T1.4 | Betreiber `/live`: 200, `live:null`, `gate.open:false`, Gate-Text nennt 149. Veröffentlichen (mit Bestätigung je Abweichung) → 201, danach weiter `live:null` | ✓ |
| T1.5 | Kunde: 403 ohne Datenkern-Inhalt, auch mit `?rolle=betreiber` und Kopfzeile `x-rolle: betreiber`. Nichts gespeichert | ✓ |
| T1.6 | Ohne Anmeldung (Schalter aus und an, GET und POST): 401 „Bitte persönlich anmelden.“ | ✓ |
| T1.7 | Mitarbeiter-Sitzung auf `/api/datenkern/*` und `/api/team-work/datenkern/*`: kein Zugriff, nichts gespeichert (D83) | ✓ |
| T1.8 | Betreiber-POST ohne `Origin` und mit fremdem `Origin`: 403, nichts gespeichert. Lesen ohne `Origin` bleibt möglich | ✓ |
| T1.9 | `rolle`/`role` im JSON, `?rolle=`, `?actorKind=`, `?role=` beim Lesen, `?Rolle=` beim Veröffentlichen: 400, nichts gespeichert | ✓ |
| T1.10 | Altstand `83f1ab7`: `confirmed_json` nachgerüstet (alte Zeile `[]`). Spalten wie frisch. Alle Trigger, Sichten und Indizes zeichengleich mit der Referenz, keine alten übrig. Version 1. Freigabe 1 und Prüfsumme `e67a2e81…` unverändert. Altes Protokoll vollständig. Fotos-Sperre (2K) greift direkt in der Datenbank | ✓ |
| T1.11 | Version 2 (neuer als der Code): 503 „Unbekannte Datenkern-Version 2 (dieser Stand kennt bis 1)“. `/healthz` und `/api/team` laufen. Schema, Protokoll und Version unverändert, Veröffentlichen 503 | ✓ |
| T1.12 | Fehlt ein Trigger (Fotos-Sperre, Protokoll-Wächter), die Papierkorb-Sicht oder ein Index: 503 „Selbstkontrolle: … fehlt“ mit Namen. Kein stilles Reparieren | ✓ |
| T1.13 | Schema-Fehler (falsches `dk_media`): Panel startet, `/healthz` und `/api/team` 200, Datenkern 503. Nichts halb angelegt (eine Transaktion). Warnung `start_failed` im Protokoll, ohne Sitzung | ✓ |
| T1.14 | Rückweg: an → Freigabe → aus (`false` und ohne Zeile) → 404. Tabellen und Daten unverändert. Wieder an → keine doppelten Startwerte, Freigabe sichtbar | ✓ |
| Gleichzeitiger Start | Zwei Verbindungen auf einer Datei (Panel und Wartungsdienst rufen beide `createApplication`), frisch und Altstand: beide erfolgreich, Version 1, Objekte wie die Referenz | ✓ |
| Quelltext | `application.mjs` importiert nur `./datenkern-schalter.mjs`. Der Schalter hat keine statischen Importe. Keine `datenkern-ui`. `scripts/build.mjs` ohne Datenkern | ✓ |

## 4. Gegenproben (Schutzstelle ausbauen → Test muss rot werden)

Jede Stelle wurde einzeln per Skript geändert (Endstand, nach T1.14). Danach liefen `tests/datenkern-schalter.test.mjs` und `tests/datenkern-api.test.mjs`,
anschließend wurde die Datei zurückgesetzt (`git diff` danach nur die gewollten Änderungen).

| Nr. | Ausgebaut | Erwartet (Spezifikation) | Rot wurden |
| --- | --- | --- | --- |
| G1 | Schalter-Prüfung entfernt (immer an) | T1.1, T1.2 | T1.1, T1.2, T1.14, Quelltext |
| G2 | `=== 'true'` durch Wahrheitswert ersetzt | T1.2 | T1.2, T1.14, Quelltext |
| G3 | Betreiber-Prüfung vor der Route entfernt | T1.5, T1.7 | T1.5 (T1.7 bleibt grün: Mitarbeiter scheitern schon an der Anmeldung, 401) |
| G4a | `ownerAuth()` durch Rolle aus der Abfrage ersetzt, Sperre bleibt | T1.9, T1.5 | T1.4, T1.8, T1.9, T1.10, T1.14 |
| G4b | Rolle aus Kopfzeile öffnet die Sperre | T1.9, T1.5 | T1.5 |
| G5 | `confirmed_json` wird nicht nachgerüstet | T1.10 | T1.10 |
| G6 | Trigger bleiben stehen (`IF NOT EXISTS` statt Löschen und Neuanlegen) | T1.10 | T1.10, gleichzeitiger Start |
| G7 | Unbekannte Version wird ignoriert | T1.11 | T1.11 |
| G8 | Selbstkontrolle entfernt | T1.12 | T1.12 |
| G9 | Datenkern-Fehler bricht den Panel-Start ab | T1.13 | T1.11, T1.13 |
| Z1 | Rollen-Schlüssel in der Abfrage nicht mehr geprüft | – | T1.9, 2C „Rolle nur aus der Anmeldung“ |
| Z2 | Route vor die Anmeldung gesetzt | – | T1.5, T1.6, T1.7 |
| Z3 | Wiederholung bei gleichzeitigem Start entfernt | – | gleichzeitiger Start |

**Hinweis zu G7:** Die Selbstkontrolle meldet eine falsche Version ebenfalls (zweite Schicht). Deshalb prüft T1.11 die genaue
Meldung der Versionsprüfung. Nur so wird G7 rot.

## 5. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Fehler im Datenkern-Bereich | In `/etc/white-gloss-panel/environment` `PANEL_DATENKERN_ENABLED=false` setzen oder die Zeile entfernen, dann den Dienst neu starten. **Serveränderung, nur mit Lars' Freigabe.** Der Haupt-, Wartungs- und Sicherungsdienst lesen dieselbe Datei (`EnvironmentFile`, `deploy/white-gloss-panel*.service`). `applicationEnvironment` übernimmt die ganze Umgebung (`server/application.mjs:272`). | T1.14: Route 404, alle `dk_`-Tabellen und Daten unverändert. Wieder an → gleicher Stand. |
| Fehler im Code | Revert-PR auf `main` (Merge = Release, nur Lars) | Probe im Arbeitsordner (kein Server): Der neue Code legt mit Schalter an und veröffentlicht (201, 90 `dk_`-Objekte, 58 Protokollzeilen, Freigabe 1). Danach läuft der **alte Code `99048c7`** auf derselben Datenbankdatei: `/healthz` 200, `/api/team` 200, `/api/datenkern/live` 405 wie vor 2E-1, und alle `dk_`-Zahlen und die Prüfsumme sind unverändert. Danach läuft der neue Code wieder an: `/live` 200, Stand gleich. |
| Release startet nicht | Vorhandene automatische Rücknahme im Installer | `deploy/install-panel.sh`: Pflicht-Backup vor der Umschaltung (Zeilen 119–123), `rollback()` setzt den alten Release-Link (227–239). Nicht ausgeführt (keine Serveränderung). |
| Daten | Die `dk_`-Tabellen liegen in `panel.sqlite`. Die Sicherung kopiert die ganze Datenbank (`VACUUM INTO`, `server/backup.mjs:11`). | Quelltext gelesen |
| Späteres, älteres Programm auf neuerem Schema | Der Datenkern startet nicht (503), der Rest läuft. Ein älterer Code schreibt nie in ein neueres Schema. | T1.11 |

Beim Rückweg wird nichts gelöscht. Leere oder ungenutzte `dk_`-Tabellen stören keinen anderen Bereich (Plan §2.5).

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D74 | Die Migration liegt in einem eigenen Modul `src/datenkern-migration.mjs`, nicht in `src/datenkern.mjs` (Plan §2.2 nannte diese Datei). | Sie wird nur mit Schalter geladen und ist getrennt testbar. `datenkern.mjs` bleibt unverändert. |
| D75 | Der Schalter hat keine statischen Importe. Die Datenkern-Module kommen per `import()` erst bei `true`. | Ohne Schalter wird kein Datenkern-Code geladen. Auch ein Ladefehler wäre dann wirkungslos. Ein Quelltext-Test wacht darüber. |
| D76 | Eigene Betreiber-Prüfung in der Route, direkt nach `isOwner` und vor der allgemeinen Kunden-Sperre. Der Plan sagte „über die vorhandene Sperre“. | So ist der Schutz für sich prüfbar (G3) und hängt nicht an der Ausnahmeliste der allgemeinen Sperre. |
| D77 | Rollen-Schlüssel in der Abfrage → 400 (2C hat sie still ignoriert). Ein Prüfschritt aus 2C wurde angepasst. Kopfzeilen liest die API weiter nie. | Testspezifikation T1.9 und die 2C-Regel „immer abgelehnt, nicht still ignoriert, damit Fehlversuche auffallen“. |
| D78 | Die Selbstkontrolle vergleicht mit einer frischen Referenz-Datenbank im Speicher, nicht mit einer Handliste. Trigger, Sichten und Indizes werden zeichengenau verglichen, Tabellen bis auf Leerzeichen. Fremde `dk_`-Trigger, -Sichten oder -Indizes zählen als Abweichung. Es wird nichts still repariert, die Antwort ist 503. | SQLite schreibt nach `ADD COLUMN` `, ` statt `,` (Probe). Eine Handliste würde bei Schema-Änderungen veralten. 503 statt halbem Schutz (Plan §3). |
| D79 | Schalter aus → 404 für alle Angemeldeten, auch für Kunden (vorher 403). Ohne Anmeldung bleibt es 401. | „Ohne Schalter Route 404“ (Auftrag). Ein 404 verrät nichts. |
| D80 | `dk_schema_version` hat `id=1` als einzige Zeile, Trigger gegen Löschen und Rückwärts-Ändern sowie `updated_at`. | Plan D66. Ein älterer Code kann die Version nicht still zurücksetzen. |
| D81 | Gleichzeitiger Start: jeder Prozess in einer eigenen Transaktion. Der Verlierer liest die Version neu; ist sie aktuell, gilt das als Erfolg. | Der Wartungsdienst ruft ebenfalls `createApplication` (`server/maintenance.mjs:3`). Mit zwei Verbindungen auf einer Datei getestet. |
| D82 | Die 503-Meldung nennt dem Betreiber den Grund (Version, fehlendes Objekt). Das Protokoll enthält `component`, `event`, `reason` und eine gekürzte SQLite-Meldung, keine Sitzung und keine Kundendaten. | Kunden scheitern vorher mit 403. Lars sieht damit, was zu tun ist. |
| D83 | T1.7: Mitarbeiter bekommen auf `/api/datenkern/*` 401. Die Spezifikation erlaubte 404 oder 403. | Die Mitarbeiter-Sitzung ist keine Panel-Sitzung und scheitert an der Anmeldung. Das ist strenger als gefordert. Der Weg für Mitarbeiter kommt erst mit 2E-5. |
| D84 | Altstand-Fixture mit dem echten Code `83f1ab7` erzeugt: Startwerte und eine Freigabe, feste Zeiten. | So prüft T1.10 gegen den wirklichen alten Stand, nicht gegen einen Nachbau. Es sind keine Kundendaten und keine E-Mail-Adressen enthalten. |

## 7. Prüfläufe

- `npm run lint` ✓ (ESLint und Syntaxprüfung)
- `npm run typecheck` ✓
- `npm test`: 1747 Tests, 1746 grün. Rot ist nur `deploy-installer` „panel data directories … directory descriptors“. Er ist auch ohne
  diese Änderungen rot (lokal als root, uid 0), also bekannt und unabhängig von 2E-1. Die CI führt `npm test` im Job `check`
  aus (`.github/workflows/checks.yml:31`). Dort war er bisher grün.
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`
- `npm run test:browser` bleibt dem GitHub-Runner vorbehalten (AGENTS.md). Ergebnis im PR.
- Kein Server gestartet, keine Website lokal gestartet.

## 8. Offen und nächste Schritte

- **2E-2 Prüfsumme** (Plan §4). Startet erst nach Muses Abnahme von 2E-1.
- **Freischalten** (Plan §2.3) nur mit Lars: Stapel #104–#109 und 2E-1 in Reihenfolge mergen, dann den Schalter in der
  Server-Umgebung setzen. Beides sind Lars-Gates (Merge = Release, Schalter = Serveränderung).
- Lars-Entscheidungen unverändert offen: O1, O2, O7 (keine Wochenendtermine), O8–O13, D41. V10-Gate zu.

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
Nächster Schritt erst nach Muses Abnahme.
