# Abnahmebericht Etappe 2E-2K: Härtung aus den Gegenprüfungen von 2E-2 und 2E-1

Stand 21.12.2026. Branch `claude/etappe-2e-2k-haertung`, Draft-PR #PRNR gestapelt auf #111 (Head `22b6f3d`, Stapel nicht umgeschrieben).
Grundlage: Muse-QA und unabhängige Gegenprüfung von #111 (kein kritischer oder hoher Umgehungsweg), Gemini-Gegenprüfung von #110
(21.12.2026, 14:08 Uhr, von Muse geprüft). Nur diese Härtung, keine neue Funktion.
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt). V10-Gate zu, live bleiben 149/349/899 €.
`public/app.js`, Handy-Leiste (O13), O1, O2, O7–O12 und D41 nicht angefasst.

## 1. Ergebnis in Kürze

| Nr. | Härtung | Ergebnis |
| --- | --- | --- |
| H1 | Prüfsumme auch in der Engine Pflicht (`publishRelease`, `rollbackRelease`) | Ohne oder mit ungültiger Prüfsumme → 422, nichts gespeichert. Die Rolle wird zuerst geprüft (KI bleibt 403). API unverändert. |
| H2 | Freigabe-Prüfung zeigt keinen gemischten Alt/Neu-Stand | Protokoll-Nummer vor und nach dem Lesen. Weicht sie ab: einmal neu lesen, dann 409 „Der Stand ändert sich gerade …“ (D95). |
| H3 | `priceDeviations` erweitert | Entferntes Paket immer mit Häkchen. Extras (je Stufe), Aufschläge, Größenfaktoren: über 20 %, von 0 bzw. ohne Preis auf mehr als 0, auf 0 bzw. entfernt, Wechsel Preis ↔ „nach Prüfung“ → Häkchen. Kleine oder keine Änderung ohne Häkchen. |
| H4 | Falsche 409 durch Umsortieren | **Nicht umgebaut, Verhalten belegt.** Die Reihenfolge ist die Anzeige-Reihenfolge auf der Webseite. Eine kanonische Sortierung würde die Bedeutung ändern. Das 409 ist deshalb richtig, nicht falsch (D97). |
| H5 | Migration löscht nur bekannte Objekte | Ein fremder `dk_`-Trigger, eine fremde Sicht oder ein fremder Index wird nicht gelöscht. Datenkern 503 mit Name, nichts geändert, Panel läuft. |
| H6 | Ehrliche Startmeldung, wiederholbare Startwerte | „nichts geändert“ nur bei einem Fehler vor oder in der Migration. Danach nennt die Meldung den Schema-Stand. Startwerte zweimal = einmal (belegt). Ein später hinzugekommener Startwert bricht den Start nicht mehr ab, wenn ein eigener Eintrag seinen Schlüssel schon hat (D100). |

- **Tests zuerst:** 25 neue Tests (`tests/datenkern-haertung.test.mjs`). Die Endfassung lief gegen den alten Code `22b6f3d`:
  **19 rot, 6 grün**. Die 6 grünen sind gewollte Wächter für Verhalten, das bleiben muss (Abschnitt 3).
- **Gegenproben:** 13 Schutzstellen einzeln ausgebaut, **12/13 rot**. K1b bleibt grün, weil die erste Schicht vorher greift (Abschnitt 4).
- **Rückweg:** Der alte Code `22b6f3d` (2E-2) läuft auf einer Datenbank, die 2E-2K beschrieben hat. Daten unverändert (Abschnitt 5).

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `src/datenkern.mjs` | `publishRelease`/`rollbackRelease`: `checkHash` immer, Vergleich immer (D94). `loadReleaseCheck`: stabiler Lesevorgang über die Protokoll-Nummer, ein Lesevorgang in `readReleaseCheck` (D95). `seedDatenkern`: `ON CONFLICT DO NOTHING` (D100). |
| `src/price-engine-v10.mjs` | `priceDeviations`: entfernte Pakete, Preis-Punkte für Extras, Aufschläge und Größenfaktoren (D96). Paket-Regel und Meldungstext aus 2K unverändert. |
| `src/datenkern-migration.mjs` | `KNOWN_OBJECTS` aus dem eigenen Schema. Fremdes Objekt im Altstand → Fehler `DATENKERN_UNBEKANNT`, nichts gelöscht (D98). |
| `server/datenkern-schalter.mjs` | Startphasen (Migration, Selbstkontrolle, Startwerte). Ehrliche Meldung je Phase, eigener Fall `unknown_objects` (D99). |
| `tests/datenkern-haertung.test.mjs` (neu) | H1–H6, 25 Tests. Zwischenschritte (zweites Gerät) über eine Datenbank-Hülle. |
| `tests/datenkern.test.mjs`, `-inhalte`, `-korrekturen`, `-pruefsumme` | Bewusst angepasst (D101). |
| Skills `wg-panel-datenkern` (beide Spiegel) | Abweichungen, Prüfsumme, stabiles Lesen, Umsortieren, Nachrüsten, Startwerte. |

**Nicht geändert:** `server/datenkern-api.mjs` (API-Verhalten gleich, T2.5 grün), `src/datenkern-ui.mjs`, `server/application.mjs`,
`server/storage.mjs`, Schema (keine Migration, Version bleibt 1), `public/*`, Handy-Leiste, Webseiten-Repo, Server.

**Wirkung eines Merges ohne Schalter:** keine. Alle `/api/datenkern/*`-Pfade antworten 404. Bündel `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`.

## 3. Tests (vorher → nachher)

„Vorher“ = Endfassung der Testdatei gegen `22b6f3d` (2E-2). „Nachher“ = dieser Branch.

| Test | Prüft | Vorher | Nachher |
| --- | --- | --- | --- |
| H1 Veröffentlichen | Engine-Direktaufruf ohne Prüfsumme, mit `null`, leer, `abc`, Großbuchstaben, 63/65 Zeichen, Zahl, Liste → 422. Keine Freigabe, kein Protokolleintrag. KI ohne Prüfsumme → 403. Richtige Prüfsumme → Freigabe 1 | rot | ✓ |
| H1 Rückgängig | ohne/ungültig → 422; Prüfsumme einer anderen Freigabe → 409; richtige → Freigabe 3 | rot | ✓ |
| H2 Veröffentlichen während der Prüfung | Basis = Freigabe beim Abschluss der Prüfung, Alt und Neu gleich wie bei einer frischen Prüfung | rot (Basis 0 statt 1) | ✓ |
| H2 Zwei Tabellen während der Prüfung | Paket und Extra aus demselben Stand. Veröffentlichen mit genau dieser Prüfsumme klappt (kein falsches 409) | rot (Paket alt, Extra neu) | ✓ |
| H2 Änderung bei jedem Lesen | genau ein zweiter Versuch, dann 409 „ändert sich gerade“ | rot (kein 409) | ✓ |
| H2 Rückgängig-Prüfung | Veröffentlichen zwischen zwei Lesern → Basis aktuell (Freigabe 3) | rot (Basis 2) | ✓ |
| H3 Unverändert | V10 gegen V10 → keine Abweichung | ✓ Wächter | ✓ |
| H3 Paket entfernt | `preis:leasing`, Text „Leasingrückgabe … entfernt“ | rot | ✓ |
| H3 Paket-Regel 2K | über 20 % oder neu → Häkchen, 199 € (+17,8 %) ohne | ✓ Wächter | ✓ |
| H3 Extras Einzelpreis | 99→110 (+11 %) und 99→80 (−19 %) ohne; 99→119 (+20,2 %) und 99→0 mit; Text „99 € → 149 €“ | rot | ✓ |
| H3 Extras Stufen | Geruch leicht 0→10 mit, 0→0 ohne, Tierhaare leicht +10 % ohne, Tierhaare stark +30 % und Dachhimmel leicht −51 % mit | rot | ✓ |
| H3 Extras neu/entfernt | neues Extra 50 € mit, neues Extra 0 € ohne, entferntes Extra mit, neue und entfernte Stufe mit, Wechsel Einzelpreis → Stufen: alle drei Kennungen | rot | ✓ |
| H3 Aufschläge | innen mittel 60→70 (+17 %) ohne, 60→80 (+33 %) mit, Lack stark → 0 mit | rot | ✓ |
| H3 Größenfaktoren | 125→140 ohne, 125→160 mit, Kompakt → „nach Prüfung“ mit, Luxus → 150 % mit, neue Klasse 180 % mit, neue Klasse „nach Prüfung“ ohne, entfernte Klasse mit Faktor mit, ohne Faktor ohne | rot | ✓ |
| H3 Kennungen | bei 20+ Abweichungen eindeutig und höchstens 120 Zeichen | rot | ✓ |
| H3 Veröffentlichen | Alcantara 99→199 € nur mit Häkchen `preis:extra:alcantara`, danach 199→209 € ohne. KI darf ein neues Extra für 500 € weiter als Entwurf vorschlagen. Gate zu | rot | ✓ |
| H4 Umsortieren | Reihenfolge im Stand = neue Anzeige-Reihenfolge, neue Prüfsumme, alte Prüfsumme → 409, nichts gespeichert | ✓ Wächter | ✓ |
| H5 fremder Trigger / Sicht / Index (3 Tests) | Altstand + fremdes Objekt: Datenkern „fehler“, Meldung „Trigger dk_fremd_trigger … unbekannt … Nicht gelöscht, nichts geändert“. Alle `dk_`-Objekte und Daten unverändert | rot (fremdes Objekt gelöscht, Start „an“) | ✓ |
| H5 Altstand ohne fremde Objekte | wird weiter nachgerüstet, Version 1 | ✓ Wächter | ✓ |
| H6 Fehler in der Migration | „nichts geändert“ stimmt, kein `dk_`-Objekt | ✓ Wächter | ✓ |
| H6 Fehler bei den Startwerten | Meldung ohne „nichts geändert“, mit „Startwerte“ und „Schema ist angelegt (Version 1)“. Schema wirklich angelegt, keine halben Startwerte | rot | ✓ |
| H6 Startwerte zweimal | zweimal = einmal, auch nach einer Preisänderung und einem Eintrag im Papierkorb | ✓ Wächter | ✓ |
| H6 späterer Startwert kollidiert | eigener Eintrag mit dem Schlüssel `extra`/`alcantara` bleibt (111 €), Startwert übersprungen, übrige Startwerte angelegt | rot (UNIQUE-Fehler, Start bricht ab) | ✓ |

## 4. Gegenproben (Schutzstelle ausbauen → Test muss rot werden)

Jede Stelle wurde einzeln per Skript geändert. Danach liefen alle 9 Datenkern-Testdateien, anschließend wurde die Datei
zurückgesetzt (`git status` danach nur die gewollten Änderungen).

| Nr. | Ausgebaut | Rot wurden |
| --- | --- | --- |
| K1 | `checkHash` im Engine-Veröffentlichen entfernt | H1 Veröffentlichen |
| K1b | Vergleich nur, wenn eine Prüfsumme da ist | **keiner** (siehe Hinweis) |
| K2 | `checkHash` im Engine-Rückgängig entfernt | H1 Rückgängig |
| K3 | Freigabe-Prüfung ohne Stabilitätsprüfung | alle 4 H2-Tests, T2.1 Lesevorgang |
| K4 | Nach dem zweiten Versuch gilt der letzte Stand statt 409 | H2 Änderung bei jedem Lesen |
| K5 | Entferntes Paket ohne Häkchen | H3 Paket entfernt |
| K6 | Extras nicht geprüft | H3 Extras (3 Tests), H3 Kennungen, H3 Veröffentlichen |
| K7 | Aufschläge nicht geprüft | H3 Aufschläge, H3 Kennungen |
| K8 | Größenfaktoren nicht geprüft | H3 Größenfaktoren |
| K9 | Schwelle 50 % statt 20 % | H3 Extras Einzelpreis, H3 Extras Stufen, H3 Aufschläge, H3 Größenfaktoren |
| K9b | „von 0 bzw. ohne Preis auf mehr als 0“ ohne Häkchen | H3 Extras Stufen, H3 Extras neu/entfernt, H3 Größenfaktoren |
| K10 | Migration löscht auch unbekannte Objekte | H5 Trigger, Sicht, Index |
| K11 | Startmeldung immer „nichts geändert“ | H6 Fehler bei den Startwerten |
| K12 | Startwerte nur bei gleicher `id` übersprungen | H6 späterer Startwert kollidiert |

**Hinweis zu K1b:** `checkHash` (K1) lässt nur eine gültige Prüfsumme durch. Danach ist `expectedHash` nie `undefined`.
Deshalb kann K1b allein nichts ändern. Das ist eine zweite Schicht, keine Lücke (wie G7 in 2E-1).

## 5. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Fehler im Datenkern | Schalter aus und Dienstneustart (Serveränderung, nur mit Lars). Heute ist er nicht gesetzt. | T1.14 grün: Route 404, Daten unverändert |
| Fehler im Code | Revert-PR (Merge = Release, nur Lars) | Probe im Arbeitsordner (kein Server): 2E-2K ändert Alcantara auf 199 €. Die Prüfung meldet `preis:extra:alcantara`. Ohne Prüfsumme kommt 422, mit Prüfsumme und Häkchen 201. Danach läuft der **alte Code `22b6f3d` (2E-2)** auf derselben Datenbank: `/healthz` 200, `/api/team` 200, `/live` 200 mit `live:null`, `/freigaben` 200, `/freigabe-pruefung` 200. Alle `dk_`-Zahlen (90 Objekte, 59 Protokollzeilen, 1 Freigabe, Version 1) und die Prüfsumme sind unverändert. Danach läuft der neue Code wieder an, Stand gleich. |
| Daten | Keine Schemaänderung. Freigaben aus 2E-2K sind für 2E-2 lesbar. | Probe oben |

Beim Rückweg wird nichts gelöscht.

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D94 | **Ersetzt D87.** Die Prüfsumme ist auch in der Engine Pflicht. Reihenfolge: Rolle (403), Notiz, Freigabe-Nummer (400), Prüfsumme (422), dann Lesen und Vergleich (409). `requireHash` in der API bleibt mit derselben Meldung. | Auftrag. Die Rolle zuerst, damit KI und Mitarbeiter weiter 403 sehen und nichts über den Stand erfahren. Die API-Antworten bleiben gleich (T2.5). |
| D95 | **Ersetzt D91.** Die Freigabe-Prüfung liest stabil: letzte Protokoll-Nummer vor und nach dem Lesen. Sind beide gleich, gilt der Stand. Sonst wird einmal neu gelesen, danach kommt 409 „Der Stand ändert sich gerade (anderes Gerät). Bitte in einem Moment neu prüfen.“ | Kleinste sichere Lösung. Jede Änderung an Datenkern-Tabellen und Freigaben schreibt per Datenbank-Trigger einen Protokolleintrag (`*_log_insert`, `*_log_update`, `dk_releases_log`), Löschen ist gesperrt. Ein Lese-Stapel ginge nicht: `PanelDatabase.batch` liefert bei `SELECT` keine Zeilen, das hieße `server/storage.mjs` ändern. `publishRelease` baut beim Speichern weiter neu und vergleicht die Prüfsumme, speichert also nie etwas, das nicht gezeigt wurde. |
| D96 | Preis-Abweichungen: „fehlt“ zählt als „kein Preis“. Neu mit Preis über 0 → Häkchen. Neu mit 0 € oder neue Klasse „nach Prüfung“ → kein Häkchen. Entfernt mit Preis → Häkchen. Wechsel Preis ↔ „nach Prüfung“ → Häkchen. Wechsel Einzelpreis ↔ Stufen: jede Stufe und der alte Einzelpreis einzeln. Schwelle wie bei Paketen 20 % (`PRICE_JUMP_PERCENT`). Kennungen: `preis:<paket>`, `preis:extra:<extra>[:<stufe>]`, `preis:aufschlag:<bereich>:<stufe>`, `preis:faktor:<klasse>`. | Auftrag „von 0 auf >0“ und „entferntes Paket immer“ sinngemäß auf Extras und Faktoren übertragen: Ein neuer oder wegfallender Preis ist keine kleine Änderung. Im Zweifel ein Häkchen mehr, nie eines weniger. Paket-Kennungen haben keinen Doppelpunkt, deshalb gibt es keine Überschneidung. KI und Mitarbeiter dürfen Preisvorschläge weiter als Entwurf anlegen (Bereich `preise`, Regel aus 2K). |
| D97 | **Umsortieren: keine kanonische Reihenfolge.** Pakete, Extras und Fahrzeugklassen stehen im Freigabe-Inhalt in `sort_order`-Reihenfolge, Orte und Inhalte als Listen. Das ist die Anzeige-Reihenfolge der Webseite. Nach dem Umsortieren ändert sich die Prüfsumme, ein offener Dialog bekommt 409. Das ist richtig, nicht falsch. | Auftrag: nur umbauen, wenn es ohne Bedeutungsänderung sicher geht. Das geht hier nicht. H4 belegt das Verhalten. **Lücke im Dialog** (seit 2D, nicht neu): Der Alt→Neu-Vergleich (`releaseDiff`) zeigt die Reihenfolge nicht. Wurde seit der letzten Freigabe nur umsortiert, steht im Dialog „Keine Änderung“ und der Knopf ist gesperrt. Gibt es andere Änderungen, geht die neue Reihenfolge ohne eigenen Hinweis mit. Vorschlag für einen eigenen kleinen Schritt: eine Zeile „Reihenfolge geändert“ im Dialog. Nicht gebaut. |
| D98 | Bekannte Objekte = alle Trigger, Sichten und Indizes aus `DATENKERN_SCHEMA` und `DATENKERN_VERSION_SCHEMA`. Der Altstand `83f1ab7` hat nur bekannte Namen (73 von 73, geprüft). Ein fremdes Objekt → Fehler `DATENKERN_UNBEKANNT`, die Meldung nennt Typ und Name, nichts wird gelöscht oder geschrieben. Unbekannte `dk_`-Tabellen bleiben wie bisher unberührt. | Auftrag (Gemini, Muse). Tabellen werden ohnehin nie gelöscht. Mit gespeicherter Version meldet die Selbstkontrolle fremde Objekte schon seit 2E-1 (D78). |
| D99 | Die Startmeldung hängt an der Phase. Migration (eine Transaktion): „Start abgebrochen, nichts geändert.“ Selbstkontrolle oder Startwerte: „Start abgebrochen bei … Schema ist angelegt / nachgerüstet / war schon aktuell (Version 1). Startwerte nicht angelegt (ein Schritt, nichts halb).“ Schlägt die Selbstkontrolle nach einer schreibenden Migration fehl, steht der Schema-Hinweis dahinter. | Auftrag. Die Startwerte laufen in einem Stapel (`db.batch`), also ganz oder gar nicht. H6 belegt, dass dann keine Startwerte da sind. |
| D100 | Startwerte mit `ON CONFLICT DO NOTHING` statt `ON CONFLICT(id) DO NOTHING`. | Die Idempotenz hielt schon vorher (H6, Wächter). Sie hatte aber eine Lücke: Kommt in einer späteren Fassung ein Startwert dazu, dessen eindeutiger Schlüssel (`dk_price_rules_active`, Pfad-Indizes) schon ein eigener Eintrag belegt, brach bisher jeder Start ab (Datenkern dauerhaft 503). Jetzt gewinnt der eigene Eintrag. CHECK- und Trigger-Fehler brechen weiter ab. |
| D101 | Bewusst angepasste Tests: 20 Engine-Aufrufe (`datenkern` 6, `inhalte` 3, `korrekturen` 11) senden die Prüfsumme aus `loadReleaseCheck`, wie der Dialog. KI- und Mitarbeiter-Aufrufe ohne Prüfsumme bleiben (403 zuerst). „T2.1 Lesevorgang“ erwartet jetzt den neu gelesenen Stand (vorher D91: veralteter Stand, später 409). | Die Absicht der Tests bleibt. Ohne Anpassung endeten sie mit 422 statt mit ihrem Prüfziel. |

## 7. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1784 Tests, 1783 grün (2E-2: 1759, +25 neue). Rot ist nur `deploy-installer` „directory descriptors“. Er ist auch ohne diese
  Änderungen rot (lokal als root), also bekannt und unabhängig. In der CI war er bisher grün.
- Alle 9 Datenkern-Testdateien und `wg-skills`: 115/115 grün.
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`
- `npm run test:browser` bleibt dem GitHub-Runner vorbehalten (AGENTS.md). Ergebnis im PR.
- Kein Server gestartet, keine Website lokal gestartet.

## 8. Offen und nächste Schritte

- **D97-Lücke** (Reihenfolge im Dialog nicht sichtbar): Vorschlag für einen eigenen kleinen Schritt. Nicht gebaut.
- **2E-3** (Bildablage, Sicherung, Ratenbegrenzung) erst, wenn dieser PR steht und die CI grün ist (Auftrag).
- Freischalten nur mit Lars: Stapel mergen, dann Schalter auf dem Server. Lars-Entscheidungen O1, O2, O7–O13, D41 unverändert offen.

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
