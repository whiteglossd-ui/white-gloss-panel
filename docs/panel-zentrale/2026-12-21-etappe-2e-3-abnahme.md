# Abnahmebericht Etappe 2E-3: Bildablage, Sicherung, Ratenbegrenzung

Stand 21.12.2026. Branch `claude/etappe-2e-3-ablage`, Draft-PR #PRNR gestapelt auf #112 (2E-2K, Head `7f47edb`, CI grün).
Grundlage: [Verdrahtungsplan 2E](2026-12-21-etappe-2e-plan.md) §2.2 (Schritt 2E-3) und §2.4 sowie die
[Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md) (T3.1–T3.8, Gegenproben G14–G18).
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt). V10-Gate zu, live bleiben 149/349/899 €.
`public/app.js`, Handy-Leiste (O13), O1, O2, O7–O12 und D41 nicht angefasst.

## 1. Ergebnis in Kürze

| Teil | Ergebnis |
| --- | --- |
| Bildablage | `mediaStore` legt jedes Bild im vorhandenen privaten Speicher (`env.BUCKET`) unter einer eigenen Datei-ID (UUID) ab. Die Zuordnung Prüfsumme → Datei-ID steht in `dk_media_files`. Sie wird nie geändert und nie gelöscht. |
| Migration v2 | `DATENKERN_SCHEMA_VERSION` = 2, versioniert wie D66. Schritt 1→2 legt alle bekannten Trigger, Sichten und Indizes neu an. Fremdes `dk_`-Objekt oder unbekannte Version → nur der Datenkern antwortet 503, das Panel läuft. |
| Sicherung | `server/backup.mjs` sichert jede Datei aus `dk_media_files` und prüft sie gegen die Prüfsumme. Wiederherstellen liefert dieselben Bytes. |
| Upload-Grenze | `requestBodyLimit` erlaubt für `/api/datenkern/medien` genau 26 MB, alle anderen Grenzen bleiben gleich. |
| Ratenbegrenzung | Je Stunde: Schreiben Betreiber 600, Mitarbeiter 120, Bild-Upload 60, Texte prüfen 300. Darüber 429, nichts gespeichert. Lesen bleibt frei. |

- **Tests zuerst:** 14 neue Tests (`tests/datenkern-ablage.test.mjs`). Die Endfassung lief gegen den alten Code `7f47edb`:
  **13 rot, 1 grün**. Grün ist der Wächter „fremder Trigger im Stand v1“: Ihn fängt schon die Selbstkontrolle aus 2E-1 (D78).
- **Gegenproben:** 15 Schutzstellen einzeln ausgebaut, **15/15 rot** (Abschnitt 4).
- **Rückweg:** Der alte Code `7f47edb` läuft auf der Datenbank und dem Speicherordner von 2E-3. Das Panel läuft, nur der Datenkern
  antwortet 503. Daten und Dateien bleiben unverändert (Abschnitt 5).

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `server/datenkern-ablage.mjs` (neu) | `createMediaStore(db,bucket)`: Datei-ID per `randomUUID()`, erst Datei, dann Zuordnung. Gleiche Prüfsumme = vorhandene Datei-ID, keine zweite Datei (D102, D104, D105). |
| `src/datenkern-schema.mjs` | Tabelle `dk_media_files` mit Prüfregeln (Prüfsumme 64 Zeichen 0–9/a–f, Datei-ID als UUID, nur JPEG/PNG, Größe 1 B bis 25 MB) und zwei Sperr-Triggern (nie ändern, nie löschen). |
| `src/datenkern-migration.mjs` | Version 2, Schritt von Version 1, Version wird angehoben (nie zurück), Ergebnis `aktualisiert` (D103). |
| `server/datenkern-schalter.mjs` | Route gibt Ablage und Zähler mit. `DATENKERN_UPLOAD_BYTES` = 26 MB, `isDatenkernUploadPath`. Startmeldung kennt „aktualisiert“. |
| `server/datenkern-api.mjs` | `DATENKERN_RATE_LIMITS` und Zählung je Person und Art (D107). Upload: gleiche Prüfsumme → 409 mit Kennung, auch im Papierkorb (D104). |
| `server/application.mjs` | `requestBodyLimit`: `/api/datenkern/medien` → 26 MB (D106). |
| `server/backup.mjs` | `dk_media_files` in der Liste der gesicherten Dateien. |
| `tests/datenkern-ablage.test.mjs` (neu), `tests/fixtures/datenkern-v1-2e2k.json` (neu) | T3.1–T3.8 und Migration. Stand v1 synthetisch mit dem alten Code erzeugt. |
| `tests/datenkern-schalter.test.mjs`, `tests/datenkern-haertung.test.mjs` | Bewusst angepasst: Version 2 statt 1 (D109). |
| Skills `wg-panel-datenkern` (beide Spiegel) | Abschnitt 2E-3. |

**Nicht geändert:** `server/storage.mjs`, `server/start.mjs`, `src/mediathek.mjs`, `src/datenkern.mjs`, `src/datenkern-ui.mjs`,
`public/*`, Handy-Leiste, Webseiten-Repo, Server. Die Oberfläche zeigt noch keine Bilder an (2E-4).

**Wirkung eines Merges ohne Schalter:** keine Datenkern-Wirkung. Alle `/api/datenkern/*`-Pfade antworten 404, es entsteht keine
`dk_`-Tabelle. Einzige Änderung ohne Schalter: Für den Pfad `/api/datenkern/medien` nimmt der Server bis 26 MB statt 16 MB an und
antwortet dann 404 (D106). Bündel `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`.

## 3. Tests (vorher → nachher)

„Vorher“ = Endfassung der Testdatei gegen `7f47edb` (2E-2K). „Nachher“ = dieser Branch.

| Test | Prüft | Vorher | Nachher |
| --- | --- | --- | --- |
| T3.1 Upload | Datei unter einer UUID, nicht unter der Prüfsumme. Zeile in `dk_media_files`. Prüfsumme der Datei = `dk_media.sha256`. EXIF entfernt, Typ `image/jpeg`. Antwort nennt die Datei-ID nicht. Gate zu | rot (503, keine Ablage) | ✓ |
| T3.2 ohne Betreiber | andere Sitzung 403, ohne Sitzung 401, Mitarbeiter mit Datenkern-Recht 403. Keine Datei, keine Zeile | rot (Modul fehlt) | ✓ |
| T3.3 Doppeltes Bild | zweites Hochladen → 409 „schon in der Mediathek (Kennung …)“. Im Papierkorb → 409 „Papierkorb … wiederherstellen“. Scheitert der Eintrag nach der Ablage, nutzt der zweite Versuch die vorhandene Datei | rot | ✓ |
| T3.4 Sicherung | Archiv enthält `uploads/<Datei-ID>` und `.json`, Prüfsumme = `dk_media.sha256`. Nach dem Entfernen liefert das Archiv dieselben Bytes. Beschädigte Datei → Sicherung nicht bestätigt | rot | ✓ |
| T3.5 Bild 20 MB | Server-Grenze reicht für 20 MB plus Formular. Upload 201, ganze Datei abgelegt | rot (Grenze 16 MB) | ✓ |
| T3.6 über 26 MB | Grenze genau 26 MB nur für `/api/datenkern/medien`, übrige Pfade unverändert (16 MB bzw. 100 MB). 40 MB mit Längenangabe → 413 nach höchstens einem Block, ohne Längenangabe → 413 nach etwa 26 MB. Nichts abgelegt | rot | ✓ |
| T3.7 Betreiber | 600 Änderungen gehen, die 601. → 429 „höchstens 600 je Stunde … Nichts gespeichert“, kein Eintrag, kein Protokoll. Ändern ebenso. Lesen frei. Nächste Stunde wieder frei | rot | ✓ |
| T3.7 Upload und Texte | 60 Uploads gehen, der 61. → 429 ohne Datei und ohne Zeile. Schreiben bleibt frei (eigene Grenze). 300 Textprüfungen gehen, die 301. → 429. Nächste Stunde wieder frei | rot | ✓ |
| T3.7 Mitarbeiter | 120 Entwürfe gehen, der 121. → 429 ohne Speichern. Nächste Stunde wieder frei | rot | ✓ |
| T3.8 Ablage scheitert | Speicher wirft → 500 ohne interne Details. Kein `dk_media`-Eintrag, keine Zuordnung | rot | ✓ |
| Migration frisch | Version 2, `dk_media_files` lässt sich nicht ändern oder löschen, Prüfregeln greifen | rot | ✓ |
| Migration v1 → v2 | Stand `7f47edb` mit Freigabe: Datenkern „an“, Version 2, jede alte Tabelle Zeile für Zeile gleich, Selbstkontrolle ohne Abweichung, Upload danach möglich | rot (503) | ✓ |
| Migration v1 + fremder Trigger | nichts gelöscht, Version bleibt 1, keine neue Tabelle, Datenkern 503, `/healthz` 200 | ✓ Wächter | ✓ |
| Gleichzeitiger Start auf v1 | Panel und Wartungsdienst migrieren gleichzeitig: beide ohne Fehler, Version 2, Schema wie frisch | rot (Version 1) | ✓ |

## 4. Gegenproben (Schutzstelle ausbauen → Test muss rot werden)

Jede Stelle wurde einzeln per Skript geändert. Danach liefen sechs Testdateien (`datenkern-ablage`, `-schalter`, `-haertung`, `-api`,
`backup`, `panel-media`), dann wurde die Datei zurückgesetzt (`git status` danach nur die gewollten Änderungen).
Die Proben liefen vor dem 14. Test („Gleichzeitiger Start auf v1“). Der zählt deshalb in der Tabelle nicht mit.

| Nr. | Ausgebaut | Rot wurden |
| --- | --- | --- |
| G14 | Prüfsumme als Datei-ID | T3.1, T3.3, T3.4, T3.5, T3.7 Upload, Migration frisch, Migration v1 → v2 (Speicher lehnt ab) |
| G15 | `dk_media_files` fehlt in der Sicherung | T3.4 |
| G16 | eigene Größengrenze entfernt | T3.5, T3.6 |
| G17 | Ratenbegrenzung in der API entfernt | T3.7 Betreiber, T3.7 Upload und Texte, T3.7 Mitarbeiter |
| G17b | Route gibt keinen Zähler mit | T3.7 Betreiber, T3.7 Upload und Texte |
| G18 | `dk_media`-Eintrag vor der Ablage | T3.3, T3.8 |
| Z1 | Doppel-Prüfung entfernt | T3.3 |
| Z2 | vorhandene Zuordnung nicht genutzt | T3.3 |
| Z3 | Upload-Grenze 100 MB statt 26 MB | T3.6 |
| Z4 | Betreiber-Grenze 6000 statt 600 | T3.7 Betreiber |
| Z5 | Mitarbeiter mit der Betreiber-Grenze | T3.7 Mitarbeiter |
| Z6 | kein Schritt von Version 1 | Migration v1 → v2, Migration v1 + fremder Trigger |
| Z7 | Version wird nicht angehoben | Migration v1 → v2 |
| Z8 | Zuordnung änder- und löschbar | Migration frisch |
| Z9 | Papierkorb zählt nicht als vorhanden | T3.3 |

## 5. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Fehler im Datenkern | Schalter aus und Dienstneustart (Serveränderung, nur mit Lars). Heute ist er nicht gesetzt. | T1.14 grün: Route 404, Daten unverändert |
| Fehler im Code | Revert-PR (Merge = Release, nur Lars) | Probe im Arbeitsordner (kein Server, nur synthetische Daten): 2E-3 legt ein Bild ab (201), Version 2, eine Datei im Speicherordner. Danach läuft der **alte Code `7f47edb` (2E-2K)** auf derselben Datenbank und demselben Ordner: Datenkern „fehler“ mit „Unbekannte Datenkern-Version 2 (dieser Stand kennt bis 1). Nichts geändert.“, `/healthz` 200, `/api/team` 200, `/api/datenkern/live` 503. Datenbank-Objekte (93), Protokoll (58), `dk_media` (1), `dk_media_files` (1), Version 2, Dateien und ihre Prüfsummen sind unverändert. Danach läuft der neue Code wieder: Datenkern „an“, `/live` 200, Stand gleich. |
| Sicherung nach einem Revert | – | Die Sicherung des alten Codes enthält das Datenkern-Bild **nicht** (belegt). Die Datei bleibt im Speicherordner liegen und steckt in jeder Sicherung, die der neue Code gemacht hat. Der neue Code sichert sie wieder (belegt). |
| Daten | Keine Tabelle und keine Datei wird gelöscht. | Probe oben |

Bei einem Revert von 2E-3 bleibt der Datenkern also bis zum erneuten Einspielen aus (503). Das ist der geplante Weg aus Plan §7.2
(„Älterer Code nach Revert auf neuerem Schema“). Das übrige Panel läuft weiter.

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D102 | Die Datei-ID kommt aus `randomUUID()`. `dk_media_files` hält Prüfsumme, Datei-ID, Typ, Größe und Zeit. Sie ist eine interne Ablage-Tabelle ohne Entwurf und ohne Protokoll. Sperr-Trigger verhindern Ändern und Löschen. Reihenfolge: Datei → Zuordnung → `dk_media`-Eintrag. | Der Speicher verlangt 36-Zeichen-IDs (D68). Die Zuordnung ist kein Inhalt, den jemand bearbeitet. Bleibt sie fest, finden Sicherung und Anzeige immer die Datei. Mit dieser Reihenfolge gibt es nie einen Eintrag ohne Datei (T3.8, G18). |
| D103 | Version 2. Der Schritt 1→2 nutzt dasselbe Verfahren wie das Nachrüsten aus 2E-1/2E-2K: nur bekannte Objekte neu, fremde → 503, alles in einer Transaktion. Die Version wird per Upsert angehoben und geht nie zurück. Älterer Code sieht Version 2 als unbekannt. | Wie D66 im Plan: Trigger dürfen nicht still alt bleiben. Unbekannte Version → nur der Datenkern ist aus, das Panel läuft. Ein zweiter gleichzeitiger Start (Panel und Wartungsdienst) endet ohne Fehler (Test „Gleichzeitiger Start auf v1“). |
| D104 | Gleiches Bild = gleiche Prüfsumme nach dem Bereinigen. Ist es schon in der Mediathek → 409 mit Kennung. Liegt es im Papierkorb → 409 mit Hinweis „dort wiederherstellen“. Gibt es nur die Zuordnung (der Eintrag scheiterte nach der Ablage), nutzt der nächste Versuch die vorhandene Datei. | Spezifikation T3.3: keine zweite Datei, klare Meldung. Ein Bild soll nur einmal in der Mediathek stehen. Der Papierkorb ist der vorgesehene Weg zurück. |
| D105 | Laden zwei Anfragen dasselbe neue Bild gleichzeitig hoch, gewinnt die erste Zuordnung. Die zweite Datei bleibt unzugeordnet liegen. Sie wird nicht gelöscht und nicht gesichert. | Nichts löschen. Der Fall ist selten (nur der Betreiber lädt hoch) und kostet höchstens Speicherplatz. Aufräumen nur mit Lars. |
| D106 | `requestBodyLimit` gibt genau 26 MB für `/api/datenkern/medien` (auch mit Abfrage). Die Konstante steht in `server/datenkern-schalter.mjs`, damit `server/application.mjs` kein Datenkern-Modul lädt. Die Grenze gilt auch bei ausgeschaltetem Schalter: Der Server liest dann höchstens 26 MB und antwortet 404. In der API bleibt die strengere Grenze 25 MB + 64 KB. Der Gesamtpuffer von 120 MB (`server/start.mjs`) bleibt. | Plan §2.2 und Spezifikation T3.5/T3.6. `server/start.mjs` müsste sonst die Umgebung an `requestBodyLimit` geben (zusätzliche Änderung an einer Datei außerhalb des Plans). 26 MB liegen unter den vorhandenen 100-MB-Pfaden. |
| D107 | Ratenbegrenzung nach Plan §2.4 mit `limited()` (Tabelle `auth_rates`, Stundenfenster, Schlüssel gehasht). Gezählt wird jeder erlaubte Versuch nach der Rechte- und Ursprungsprüfung, vor dem Lesen des Körpers. Ein Versuch mit 403 zählt nicht, ein fehlerhafter (400, 409, 422) schon. Je Person und Art ein eigener Zähler. KI teilt die Mitarbeiter-Grenze 120. Die Route gibt den Zähler immer mit. `handleDatenkernApi` ohne Zähler begrenzt nicht. | So bremst die Grenze auch eine Schleife aus fehlerhaften Anfragen. Die Modultests aus 2C laufen ohne Zähler unverändert. Dass die Route ihn mitgibt, belegt G17b. Mitarbeiter-Route und KI-Schreiben kommen erst mit 2E-5 bzw. O12; die Grenze steht dafür schon bereit. |
| D108 | Scheitert die Ablage, antwortet die API 500 „Interner Fehler. Nichts bestätigt.“ | Vorhandene Fehlerbehandlung: keine Pfade oder Systemmeldungen nach außen (T3.8). |
| D109 | Bewusst angepasste Tests: `VERSION` in `tests/datenkern-schalter.test.mjs` 1 → 2 (mit Kommentar), zwei Stellen in `tests/datenkern-haertung.test.mjs` prüfen jetzt `DATENKERN_SCHEMA_VERSION`. Neue Fixture `tests/fixtures/datenkern-v1-2e2k.json`, mit dem alten Code `7f47edb` erzeugt (Startwerte und eine Freigabe, synthetisch). | Die Absicht der Tests bleibt: Sie prüfen die aktuelle Version. Der Stand v1 braucht eine echte Vorlage wie die Altstand-Fixture aus 2E-1. |
| D110 | T3.2 „ohne Betreiber“: Ohne Sitzung antwortet das Panel 401, mit fremder Sitzung oder als Mitarbeiter 403. | Vorhandene Anmeldelogik (nicht angemeldet = 401). Die Spezifikation nennt 403. Entscheidend ist, dass nichts abgelegt wird, und das ist belegt. |

## 7. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1798 Tests, 1797 grün (2E-2K: 1784, +14 neue). Rot ist nur `deploy-installer` „directory descriptors“. Er ist auch ohne diese
  Änderungen rot (lokal als root), also bekannt und unabhängig. In der CI ist er grün.
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`
- `npm run test:browser` bleibt dem GitHub-Runner vorbehalten (AGENTS.md). Ergebnis im PR.
- Kein Server gestartet, keine Website lokal gestartet. Die Server-Schleife in `server/start.mjs` lief deshalb nicht. Sie ruft
  `requestBodyLimit(incoming.url)` auf, das die Tests direkt prüfen. Die Schleife selbst ist **nicht verifiziert**.

## 8. Offen und nächste Schritte

- **O10 (Fotos von Kundenfahrzeugen)** bleibt Lars' Entscheidung, bevor der Upload mit dem Schalter live geht (Plan §7.3). Heute ist er dunkel.
- **Sicherung und Schalter:** Die Umgebungsliste in `server/backup.mjs` enthält `PANEL_DATENKERN_ENABLED` nicht. Nach einer
  Wiederherstellung aus dieser Datei wäre der Datenkern aus (sichere Richtung, die Daten bleiben). Nicht geändert. Vorschlag: beim
  Freischalten mit Lars entscheiden.
- **D97-Lücke aus 2E-2K** (Reihenfolge im Dialog nicht sichtbar) bleibt ein Vorschlag für einen eigenen kleinen Schritt.
- **2E-4** (Oberfläche ausliefern, eigene Seite) erst nach Muses Abnahme.
- Freischalten nur mit Lars: Stapel mergen, dann Schalter auf dem Server. Lars-Entscheidungen O1, O2, O7–O13, D41 unverändert offen.

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
