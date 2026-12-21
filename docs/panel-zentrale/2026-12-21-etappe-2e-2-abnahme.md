# Abnahmebericht Etappe 2E-2: Prüfsumme beim Veröffentlichen (Veröffentlichen-Flow im Panel)

Stand 21.12.2026. Branch `claude/etappe-2e-2-pruefsumme`, Draft-PR #PRNR gestapelt auf #110 (Stapel nicht umgeschrieben).
Grundlage: [Verdrahtungsplan §4](2026-12-21-etappe-2e-plan.md#4-prüfsumme-des-gezeigten-stands-grenze-2k-5-schließen) und
[Testspezifikation 2E-2](2026-12-21-etappe-2e-testspezifikation.md#2e-2-prüfsumme).
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten. Handy-Leiste (O13) und `public/app.js` nicht angefasst.
Offene Lars-Entscheidungen O1, O2, O7–O12 und D41 nicht berührt.

## 1. Ergebnis in Kürze

- **Weiter dunkel hinter `PANEL_DATENKERN_ENABLED`** (Standard aus). Ohne Schalter antwortet auch der neue Abruf 404. Es wird nichts geladen.
- **Veröffentlichen nur mit Alt→Neu-Dialog und Prüfsumme.** Der Dialog holt beim Öffnen `GET /api/datenkern/freigabe-pruefung`.
  Er zeigt Alt (letzte Freigabe) → Neu (geprüfter Stand) und die Abweichungen aus genau dieser Antwort.
  Er sendet genau deren `pruefsumme`. Der Server baut den Stand neu und vergleicht.
  - Ungleich → 409 „Der Stand hat sich seit dem Öffnen geändert. Bitte neu prüfen.“ Es wird nichts gespeichert.
  - Fehlt oder ungültig → 422.
  - Gespeichert wird genau der gezeigte Stand: `payload_hash` der neuen Freigabe = gesendete Prüfsumme.
- **Rückgängig ebenso:** Alt→Neu-Dialog, Prüfsumme der Ziel-Freigabe. Ein falsches Ziel → 409.
- **Entwurf wirkt nie live und nie in einer Freigabe.** Der geprüfte Stand enthält nur aktive Einträge. Ein Mitarbeiter-Entwurf
  (auch ein Paket für 999 €) erscheint weder im Stand noch in der Freigabe.
- **V10-Gate bleibt zu.** Nach jeder Freigabe im Test liefert `/live` `live:null`. Der Gate-Text nennt jetzt alle drei Live-Preise:
  Classic 149 €, Signature 349 €, Ceramic 899 € (D85).
- **Papierkorb statt Löschen:** `DELETE` → 405 „Endgültig löschen gibt es nicht …“. Der Papierkorb behält die Zeile.
- **Kein Weg nach außen:** Im Test gibt es keinen einzigen Aufruf von `fetch` nach außen. `website_publications` bleibt unverändert.
  Keine Kundendaten in Tests, keine externe KI.
- **Tests zuerst:** 12 neue Tests. Die Endfassung lief gegen den alten Code `6437deb` (2E-1): **12/12 rot**.
  Mit dem Bau sind alle grün (Abschnitt 3).
- **Gegenproben:** G10–G13 aus der Spezifikation und 7 Zusatzproben. Jede Schutzstelle wurde einzeln ausgebaut.
  Danach wurde jedes Mal mindestens ein Test rot (**11/11**, Abschnitt 4).
- **Rückweg belegt:** Schalter aus (T1.14), Revert-Probe mit dem Code von 2E-1 auf derselben Datenbank (Abschnitt 5).

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `src/datenkern.mjs` | Neu `loadReleaseCheck(db,{toRevision})`. `publishRelease` und `rollbackRelease` vergleichen `expectedHash`, wenn er gesetzt ist (D87). Neu `checkHash` (422). Gate-Text mit Ceramic 899 € (D85). |
| `server/datenkern-api.mjs` | Neu `GET /freigabe-pruefung` (nur Betreiber, Aktion `freigaben`). Optional `?freigabe=N` (D88), sonst 400. `POST /veroeffentlichen` und `/rueckgaengig` verlangen `pruefsumme` (`requireHash`, 422). |
| `src/datenkern-ui.mjs` | `publishDialog` und `rollbackDialog` bauen den Dialog nur aus dem frischen Abruf (nicht aus `state.ready`). Gesendet wird `pruefsumme`. Bei 409 lädt der Dialog neu (D90). |
| `tests/datenkern-pruefsumme.test.mjs` (neu) | T2.1–T2.8, Gate und Webseite, Papierkorb, Rückgängig-Dialog. Alles über `createApplication` mit Schalter `true`. Die Oberfläche läuft in jsdom über `app.fetch`. |
| `tests/datenkern-api.test.mjs`, `tests/datenkern-ui.test.mjs`, `tests/datenkern-schalter.test.mjs` | Bewusst angepasst, weil die Prüfsumme jetzt Pflicht ist (D93). |
| Skills `wg-panel-datenkern` (beide Spiegel) | Abschnitt „Prüfsumme beim Veröffentlichen (Etappe 2E-2)“. |

**Nicht geändert:** `public/*` (keine Seite, kein Menüpunkt), `server/application.mjs`, `server/datenkern-schalter.mjs`,
`server/team.mjs`, `server/mcp*.mjs`, `scripts/build.mjs`, `src/schema.mjs`, Schema (keine Migration, Version bleibt 1),
Handy-Leiste, Webseiten-Repo, Server.

**Wirkung eines Merges ohne Schalter:** keine. Alle `/api/datenkern/*`-Pfade (auch `/freigabe-pruefung`) antworten 404.
Bündel `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`, 0 × `freigabe-pruefung`.

**Mit Schalter (nur Betreiber):** Veröffentlichen und Rückgängig gehen nur noch mit Prüfsumme. Wer die Schnittstelle ohne
Prüfsumme ruft, bekommt 422 und es wird nichts gespeichert.

## 3. Tests (Spezifikation → Umsetzung)

„Vorher“ = Endfassung der Testdatei gegen `6437deb` (2E-1, ohne 2E-2-Code). „Nachher“ = dieser Branch.

| Test | Prüft | Vorher | Nachher |
| --- | --- | --- | --- |
| T2.1 Stand | Antwort hat genau `stand`, `pruefsumme`, `basisFreigabe`, `basisStand`, `abweichungen`. `pruefsumme` = SHA-256 von `JSON.stringify(stand)`. Abweichungen = `releaseDeviations(stand, basisStand)`. Ein Entwurf ist nicht im Stand. `?freigabe=0`, `abc`, `1.5` und leer → 400, nicht vorhandene Freigabe → 404 | rot (404 „Unbekannter Datenkern-Pfad.“) | ✓ |
| T2.1 Lesevorgang | Eine Änderung während des Lesens (Datenbank-Hülle ändert nach dem ersten Tabellenabruf): Abweichungen passen trotzdem zum gelieferten Stand | rot (Engine-Funktion fehlt) | ✓ |
| T2.2 | Veröffentlichen mit Prüfsumme und Bestätigung → 201. `payload_hash` = gesendete Prüfsumme, `payload_json` = `JSON.stringify(stand)` | rot (404) | ✓ |
| T2.3 | Zweites Gerät ändert nach dem Abruf einen aktiven Eintrag → 409 mit genauer Meldung, keine neue Freigabe | rot (404) | ✓ |
| T2.4 | Mitarbeiter legt nach dem Abruf Entwürfe an (darunter ein Paket für 999 €) → Veröffentlichen 201, kein Entwurf in der Freigabe | rot (404) | ✓ |
| T2.5 | `pruefsumme` fehlt, `null`, leer, `abc`, Großbuchstaben, 63 oder 65 Zeichen, Zahl, Liste → 422, nichts gespeichert | rot (404) | ✓ |
| T2.6 | Rückgängig: falsche Ziel-Prüfsumme → 409 „Ziel-Freigabe passt nicht …“, fehlt → 422, richtig → 201 (Freigabe 3) | rot (404) | ✓ |
| Gate und Webseite | Gate-Text nennt 149, 349 und 899 €. Nach einer Freigabe `/live` = `null`. Kein `fetch` nach außen, `website_publications` unverändert | rot (Gate-Text ohne 899 €) | ✓ |
| Papierkorb | `DELETE` → 405 mit Hinweis auf den Papierkorb. Papierkorb → 200, Zeile bleibt mit `deleted_at`, nicht im Stand, in `/papierkorb` gelistet | rot (404 beim Abruf) | ✓ |
| T2.7 | Dialog holt beim Öffnen frisch (Änderung nach dem Laden der Übersicht ist sichtbar: „Grundpreis (€): 169 → 159“) und sendet genau diese Prüfsumme | rot (kein frischer Abruf) | ✓ |
| T2.8 | 409 bei offenem Dialog: Meldung sichtbar, Dialog neu geladen (neuer Diff), alle Häkchen leer, Knopf gesperrt, 0 Freigaben. Neu bestätigen → 1 Freigabe | rot (Dialog ohne Neuladen) | ✓ |
| Rückgängig-Dialog | Holt `?freigabe=1`, zeigt Alt→Neu („159 → 169“), sendet die `payload_hash` von Freigabe 1 | rot (keine Prüfsumme gesendet) | ✓ |

**Hinweis zur Reihenfolge:** Die Tests entstanden vor dem Code und waren damals rot (fehlende Route, fehlende Engine-Funktion,
Gate-Text, kein frischer Abruf). Beim Bau wurden zwei Erwartungen im Test korrigiert, nicht im Code:
`shown_on:''` → `shown_on:[]` (Feld verlangt eine Liste) und in T2.8 „— → 159“ statt „169 → 159“ (ohne frühere Freigabe ist Classic neu).
Die Tabelle oben zeigt den Lauf der Endfassung gegen `6437deb`.

## 4. Gegenproben (Schutzstelle ausbauen → Test muss rot werden)

Jede Stelle wurde einzeln per Skript geändert. Danach liefen die Datenkern-Testdateien (`pruefsumme`, `ui`, `api`, `schalter`,
`datenkern`, `korrekturen`, `inhalte`), anschließend wurde die Datei zurückgesetzt (`git status` danach nur die gewollten Änderungen).

| Nr. | Ausgebaut | Erwartet (Spezifikation) | Rot wurden |
| --- | --- | --- | --- |
| G10 | Prüfsumme wird beim Veröffentlichen nicht verglichen | T2.3 | T2.3, T2.8 |
| G11 | Prüfsumme über den Vorschau-Stand (mit Entwürfen) | T2.4 | T2.1 Stand (T2.4 bleibt grün, siehe Hinweis) |
| G12 | Abweichungen aus einem zweiten Abruf (`loadDeviations`) | T2.1 | T2.1 Lesevorgang |
| G13 | Dialog nimmt `state.release`/`state.ready` statt des frischen Abrufs | T2.7 | T2.7, T2.8, Rückgängig-Dialog |
| Z4 | API verlangt keine Prüfsumme (fehlend = ohne Vergleich) | – | T2.5, T2.6 |
| Z5 | Rückgängig ohne Vergleich der Ziel-Prüfsumme | – | T2.6 |
| Z6 | Dialog lädt bei 409 nicht neu | – | T2.8 |
| Z7 | `V10_LIVE_GATE.open=true` (G25) | Gate-Tests 2A–2K | 2E-2 Gate, T1.4, T1.10 und 7 bestehende Gate-Tests (`datenkern`, `inhalte`, `ui`) |
| Z8 | `publishRelease` baut den Stand mit Entwürfen | – | T2.4, „KI und Mitarbeiter nur Entwürfe“ (`datenkern`), „Inhalte wirken nur über eine Freigabe“ (`inhalte`) |
| Z9 | `DELETE` wird nicht mehr abgelehnt | – | 2E-2 Papierkorb, „Ursprung, Format, Größe und Methode“ (`api`, 2C) |
| Z10 | Dialog sendet keine Prüfsumme | – | T2.7, T2.8, Rückgängig-Dialog, 3 bestehende UI-Tests (`ui`, 2D und 2K) |

**Hinweis zu G11:** T2.4 legt den Entwurf erst *nach* dem Abruf an. Die Prüfsumme des Vorschau-Stands ist dann noch gleich,
und das Veröffentlichen baut weiter ohne Entwürfe. T2.4 bleibt deshalb grün. T2.1 deckt G11 ab (Entwurf vor dem Abruf darf nicht
im Stand sein). Die umgekehrte Stelle (Veröffentlichen mit Entwürfen) prüft Z8, dort wird T2.4 rot.

## 5. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Fehler im Datenkern-Bereich | Schalter aus (`PANEL_DATENKERN_ENABLED` nicht `true`) und Dienstneustart. **Serveränderung, nur mit Lars' Freigabe.** Heute ist der Schalter nicht gesetzt. | T1.14 (mit 2E-2 angepasst: Veröffentlichen über `/freigabe-pruefung`): Route 404, alle `dk_`-Tabellen und Daten unverändert. Wieder an → gleicher Stand. |
| Fehler im Code | Revert-PR auf `main` (Merge = Release, nur Lars) | Probe im Arbeitsordner (kein Server): Der neue Code legt mit Schalter an. Ohne Prüfsumme kommt 422, mit Prüfsumme 201, und `payload_hash` = Prüfsumme. Danach läuft der **alte Code `6437deb` (2E-1)** auf derselben Datenbankdatei: `/healthz` 200, `/api/team` 200, `/live` 200 mit `live:null`, `/freigaben` 200, `/freigabe-pruefung` 404. Alle `dk_`-Zahlen (90 Objekte, 58 Protokollzeilen, 1 Freigabe, Version 1) und die Prüfsumme sind unverändert. Danach läuft der neue Code wieder an: `/live` 200, Stand gleich. |
| Daten | Keine Schemaänderung in 2E-2. Freigaben aus 2E-2 sind für 2E-1 lesbar (gleiche `payload_hash`-Regel). | Revert-Probe oben |

Beim Rückweg wird nichts gelöscht.

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D85 | Der Gate-Text nennt jetzt Classic 149 €, Signature 349 € **und Ceramic 899 €**. Das Gate bleibt zu (`open:false`). | Auftrag „live weiter 149/349/899 €“. Belegt: Faktenblatt (Ceramic 899 €), Plan §5.1, Webseite `src/data/prices.ts` (`keramik: 899`). Nur Text, keine Preisänderung. |
| D86 | `freigabe-pruefung` liefert zusätzlich `basisStand` (Inhalt der letzten Freigabe). Der Plan nannte `{stand, pruefsumme, basisFreigabe, abweichungen}`. | So kommen Alt und Neu aus derselben Antwort. `state.release` der Übersicht könnte veraltet sein. Die Übersicht zeigt `state.release`/`state.ready` weiter nur zur Information. |
| D87 | In der Engine ist `expectedHash` optional, in der API ist `pruefsumme` Pflicht (422). | Die Panel-Schnittstelle ist der einzige Weg zum Veröffentlichen. KI und MCP können ohnehin nicht veröffentlichen (403 seit 2C). Die abgenommenen Engine-Tests aus 2A–2K bleiben unverändert. |
| D88 | Ein Abruf für beide Fälle: ohne Parameter für Veröffentlichen, mit `?freigabe=N` für Rückgängig. Dann gilt: `stand` = Inhalt von N, `pruefsumme` = deren gespeicherte `payload_hash`, Abweichungen gegen die letzte Freigabe. | Ein Prüfweg statt zwei. Die Abweichungen werden genau so berechnet wie beim Rückgängig selbst (`releaseDeviations(Ziel, neueste)`). Damit passt die Bestätigung. `N` nur `1`–`999999999`, sonst 400, unbekannt 404. |
| D89 | Auch der Rückgängig-Dialog zeigt jetzt Alt→Neu je Eintrag (vorher nur Abweichungen). Entspricht das Ziel schon der letzten Freigabe, ist der Knopf gesperrt („Freigabe N entspricht der aktuellen Freigabe M.“). | Auftrag „nur mit Alt→Neu-Dialog“ gilt für beide Wege. Der Server lehnt „keine Änderung“ ohnehin mit 409 ab. Der Dialog sagt es vorher. |
| D90 | Bei 409 lädt der Dialog frisch neu: neuer Diff, neue Prüfsumme, alle Häkchen leer, Meldung sichtbar. Bei anderen Fehlern (422, 403, 503) bleibt der Dialog mit Meldung stehen, ohne Neuladen. Schlägt das Neuladen fehl, steht dessen Meldung da. | Plan §4 und T2.8: „nichts gilt als bestätigt“. Nur 409 bedeutet „Stand hat sich geändert“. |
| D91 | Die Engine liest Tabelle für Tabelle (keine Lese-Transaktion). `stand`, `pruefsumme` und `abweichungen` stammen aus demselben gebauten Objekt. Ändert sich während des Lesens etwas, passt die Prüfsumme beim Veröffentlichen nicht mehr → 409. Gespeichert wird immer genau der Stand, den der Server gerade gehasht und mit der Prüfsumme verglichen hat. | Sicher in jedem Fall: Es wird nie etwas gespeichert, das der Dialog nicht gezeigt hat. Eine Lese-Transaktion bräuchte Änderungen an `PanelDatabase`. T2.1 Lesevorgang belegt das. |
| D92 | „Veröffentlichen-Flow im Panel verdrahtet“ heißt in 2E-2: Der Weg läuft über die echte Panel-Anwendung (`createApplication`, Route nur Betreiber, Schalter), und das UI-Modul nutzt ihn. Belegt ist das durchgehend in jsdom über `app.fetch`. Die Seite `/webseite-preise` (2E-4) und der Menüpunkt (2E-6, Lars-Gate) bleiben im Plan. Deshalb gibt es in 2E-2 kein Bild 390/1366 px. | Plan §2.2 trennt die Schritte. Eine Seite vor 2E-4 würde Build und Auslieferung mit anfassen. Die Bilder kommen mit T4.4. |
| D93 | Bestehende Tests bewusst angepasst, Absicht unverändert: `datenkern-api` (Helfer `pruefsumme()`, Veröffentlichen und Rückgängig mit Prüfsumme, `/freigabe-pruefung` in der Liste „KI/Mitarbeiter verboten“), `datenkern-ui` (Prüfsumme im gesendeten Body; „Fehler vom Server“ öffnet erst den Dialog, dann veröffentlicht ein zweites Gerät), `datenkern-schalter` (T1.4 und T1.14 veröffentlichen über `/freigabe-pruefung`, T1.4-Titel „149/349/899 €“). | Die Prüfsumme ist jetzt Pflicht. Ohne Anpassung hätten diese Tests mit 422 statt ihres eigentlichen Prüfziels geendet. |

## 7. Prüfläufe

- `npm run lint` ✓ (ESLint und Syntaxprüfung)
- `npm run typecheck` ✓
- `npm test`: 1759 Tests, 1758 grün (2E-1: 1747, +12 neue). Rot ist nur `deploy-installer` „panel data directories … directory descriptors“.
  Er ist auch ohne diese Änderungen rot (lokal als root, uid 0), also bekannt und unabhängig. In der CI (`check`) war er bisher grün.
- Datenkern-Dateien einzeln (`pruefsumme`, `ui`, `api`, `schalter`): 53/53 grün.
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`, 0 × `freigabe-pruefung`
- `npm run test:browser` bleibt dem GitHub-Runner vorbehalten (AGENTS.md). Ergebnis im PR.
- Kein Server gestartet, keine Website lokal gestartet.
- CI #110 (2E-1, Head `6437deb`): `check` ✓, `browser` ✓, Release übersprungen.

## 8. Offen und nächste Schritte

- **2E-3 Bildablage, Sicherung, Ratenbegrenzung** (Plan §2.2). Startet erst nach Muses Abnahme von 2E-2.
- **Freischalten** (Plan §2.3) nur mit Lars: Stapel in Reihenfolge mergen, dann den Schalter in der Server-Umgebung setzen.
  Beides sind Lars-Gates (Merge = Release, Schalter = Serveränderung).
- Lars-Entscheidungen unverändert offen: O1, O2, O7 (keine Wochenendtermine), O8–O13, D41. V10-Gate zu.
- **Nicht verifiziert:** Verhalten mit echten Daten auf dem Server (kein Serverzugriff, Schalter nicht gesetzt).

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
Nächster Schritt erst nach Muses Abnahme.
