# Etappe 2B „Entitäten, Fotos, SEO“: Abnahmebericht

Stand 21.12.2026. Eigener Draft-PR, gestapelt auf PR #104 (Branch `claude/etappe-2b-entitaeten-fotos-seo`, Basis `claude/gifted-bell-j4ycfd`).
Kein Merge, kein Livegang, V10-Gate gesperrt, nichts gelöscht, keine Serveränderung, keine Kosten.

## 1. Ergebnis kurz

- **Sechs neue `dk_`-Tabellen:** Leistungen, Inhalte (Seiten und Bausteine), FAQ, Öffnungszeiten, Ortsseiten und Mediathek.
  Sie laufen über **dieselben Funktionen wie 2A**: Version Pflicht, Protokoll per Trigger mit Wächter, Papierkorb statt Löschen, Entwurf → Freigabe, Probe-Laden, KI und Mitarbeiter nur Entwürfe, Veröffentlichen nur Betreiber.
- **Eine Freigabe = ein geprüfter Stand** aus Preismodell, Abholung und Inhalten. Live wirkt nichts: `loadLiveRelease` bleibt `null`, solange das V10-Gate zu ist.
- **Faktenwächter** für jeden öffentlichen Text: keine Preise, Garantien, Bewertungszahlen, km-Angaben oder Termine außerhalb der Öffnungszeiten. Der Slogan geht nur exakt.
- **SEO-Felder** als geprüfte Daten: Pfad, Titel, Beschreibung, Canonical, Schema-Typ, Fokus-Suchbegriff und llms-Zusammenfassung.
- **Mediathek:** nur eigene Bilder, Alt-Text Pflicht. EXIF/GPS, XMP, IPTC und Kommentare werden entfernt, die Bilddaten bleiben unverändert. Das ist im Code und in Tests festgehalten, mit künstlichen Testbytes: keine echten Fotos, keine Kundendaten.
- **Befund live:** Die Webseite sagt „nach Absprache auch am Wochenende“. Das widerspricht „keine Wochenendtermine“, siehe Abschnitt 9. Die Webseite habe ich nicht geändert.
- **Lokal:** Lint ✓, Typecheck ✓. `npm test`: 1694 Tests, 1693 bestanden. Der eine Fehler ist der bekannte Root-Test des Installers, siehe Abschnitt 8.

## 2. Auftrag (Muse, 21.12.2026 05:33) → Umsetzung

| Auftrag | Umsetzung | Beleg |
| --- | --- | --- |
| Eigener Draft-PR, gestapelt auf #104 | Eigener Branch. Der PR zielt auf `claude/gifted-bell-j4ycfd`. #104 bleibt unverändert. | PR-Basis |
| Eigene `dk_`-Tabellen über dieselben Funktionen | `CONTENT_TABLES` in `src/datenkern-inhalte-schema.mjs`, eingehängt in `DATENKERN_TABLES`. Trigger, Protokoll-Wächter, Papierkorb-Ansicht und Versionen entstehen automatisch. | Test „Inhalte-Tabellen: additiv …“ |
| Version Pflicht, Protokoll, Papierkorb | gleiche Funktionen `createEntry`, `updateEntry`, `reorderEntries`, `revertEntry`, `moveToTrash`, `restoreFromTrash` | Test „Anlegen, Reihenfolge, Zurücksetzen und Papierkorb auch für Inhalte“ |
| Entwurf → Freigabe, Gate zu | Inhalte sind Teil der Freigabe (`content`). Rückgängig stellt alte Inhalte her. | Test „Entwurf → Freigabe …“ |
| Probe-Laden | Vor jedem Schreiben wird der ganze Stand gebaut und geprüft, Verweise eingeschlossen. Ungültig = 422, nichts gespeichert. | Tests „SEO-Felder …“, „Verweise …“ |
| KI/Mitarbeiter nur Entwürfe, Veröffentlichen nur Betreiber | gleiche Sperren (403) und Trigger | Test „KI und Mitarbeiter: nur Entwürfe, auch bei Inhalten und Medien“ |
| Mediathek nur Datenmodell + Tests | `dk_media` plus `src/mediathek.mjs` (Prüfen, Bereinigen, Vorbereiten). Kein Upload, keine Dateiablage. | `tests/mediathek.test.mjs` |
| Nur Lars' eigene Bilder | `origin` muss `eigen` sein (Datenbank und Code). Fremde, Stock- und KI-Bilder werden abgelehnt. | Mediathek-Tests |
| Alt-Text Pflicht | 10–200 Zeichen, Pflichtfeld, Faktenwächter | Mediathek-Tests |
| EXIF/GPS entfernen als Anforderung | `metadata_removed` muss 1 sein (Datenbank). `prepareMediaEntry` entfernt alles vor dem Speichern und prüft danach erneut. | Test „JPEG: EXIF mit GPS …“ |
| Keine fremden Bilder, keine echten Fotos | nur künstliche Testbytes | Testdateien |
| SEO-Felder mit Validierung, keine Live-Wirkung | siehe Abschnitt 4 | Test „SEO-Felder werden geprüft …“ |
| Build-Falle | Kein Import in `src/schema.mjs`, kein Eintrag in `scripts/build.mjs`, `dist/server/index.js` ohne `dk_` | Build-Test in beiden Testdateien |
| Slogan exakt | Baustein `slogan` mit „No Compromise. Only Results.“. Abweichungen werden abgelehnt, auch beim Betreiber. | Test „Faktenwächter …“ |
| Mo–Fr 09:00–17:00, keine Wochenendtermine | Startwerte aus dem Faktenblatt. Der Faktenwächter sperrt Wochenend-Zusagen im Text. | Test „Startwerte …“ |
| 149/349/899 € live bis V10 | Preise nie im Freitext. Live ändert sich nichts. | Regel `preis` |
| Keine Garantien | Regel `garantie` („keine Garantie“ bleibt erlaubt) | Test „Faktenwächter …“ |
| Tests zuerst, rot → grün | Tests zuerst geschrieben (rot: Module fehlten), dann gebaut. Mutationsprobe: eine abgeschaltete Regel lässt die Tests scheitern. | Abschnitt 8 |

## 3. Umfang

| Datei | Inhalt |
| --- | --- |
| `src/datenkern-inhalte-schema.mjs` (neu) | Tabellen, SQL-Prüfregeln, Indizes (Pfad je Tabelle, Bild-Prüfsumme), Grenzwerte |
| `src/datenkern-inhalte.mjs` (neu) | Faktenwächter `checkPublicText`, `mediaProblems`, Startwerte, `buildContent`, `validateContent`, `SITE_ORIGIN`, `SLOGAN` |
| `src/mediathek.mjs` (neu) | `inspectImage`, `stripImageMetadata`, `prepareMediaEntry` (JPEG, PNG) |
| `src/datenkern-sql.mjs` (neu) | SQL-Helfer aus 2A ausgelagert, damit es keinen Kreis-Import gibt. 2A-Verhalten unverändert. |
| `src/datenkern-schema.mjs` | Inhalte-Tabellen und -Indizes eingehängt, Helfer importiert |
| `src/datenkern.mjs` | Freigabe mit `content`, Startwerte für Inhalte, Feldarten für unveränderliche Spalten (`fixedTypes`) |
| `tests/datenkern-inhalte.test.mjs` (neu, 10 Tests), `tests/mediathek.test.mjs` (neu, 4 Tests) | siehe Abschnitt 2 |
| `tests/datenkern.test.mjs` | Löschtest nur für Tabellen mit Zeilen (D23) |
| Skills `wg-panel-datenkern`, `wg-seo-ki-fakten` | 2B-Regeln, in `.claude/` und `.agents/` gleich |
| `docs/panel-zentrale/faktenblatt.md` | O7 mit Live-Beleg, neu O10 und O11 |

**Tabellen:**

| Tabelle | Zweck | Wichtigste Regeln |
| --- | --- | --- |
| `dk_services` | Leistungen | Text und SEO Pflicht. `package_id` muss ein Paket im selben Stand sein. Preis nie im Text. |
| `dk_contents` | Seiten und Bausteine | Seite: Pfad und SEO Pflicht. Baustein: keine SEO-Felder. Slogan-Baustein nur exakt. |
| `dk_faq` | Fragen und Antworten | Frage endet mit „?“. `shown_on` nur auf vorhandene Seiten. |
| `dk_opening_hours` | mo–so und Sondertage (Datum) | Woche vollständig. Geschlossen = ohne Uhrzeit. Offen = HH:MM, Beginn vor Ende. Telefon: ja/nein/keine Angabe. |
| `dk_location_pages` | Ortsseiten | `place_id` optional, aber wenn gesetzt, muss der Abholort im selben Stand existieren. |
| `dk_media` | Mediathek (nur Datensatz) | nur `eigen`, Alt-Text Pflicht, Metadaten entfernt, nur JPEG/PNG. Prüfsumme, Maße und Herkunft unveränderlich, gleiches Bild nur einmal. |

## 4. SEO-Felder (nur Daten, keine Live-Wirkung)

- **Pfad:** beginnt mit „/“, nur a–z, 0–9 und „-“. Kein doppelter und kein abschließender „/“. Eindeutig über Leistungen, Seiten und Ortsseiten.
- **Titel** 15–65 Zeichen, **Beschreibung** 50–160 Zeichen, beide mit Faktenwächter.
- **Canonical:** leer = eigener Pfad. Sonst nur auf eine vorhandene Seite und ohne Kette. Gespeichert als volle Adresse `https://white-gloss.de…`; die Domain ist im Webseiten-Code belegt.
- **Schema-Typ:** Leistung `Service`. Ortsseite `Service` oder `WebPage`. Seite `WebPage`, `FAQPage` (nur mit mindestens einer FAQ auf dieser Seite) oder `AutomotiveBusiness` (nur auf „/“). BreadcrumbList und Offer entstehen später aus den Daten, nie von Hand.
- **Fokus-Suchbegriff:** Pflicht und eindeutig, Groß-/Kleinschreibung egal. Das setzt die Regel „eine Suchabsicht pro Seite“ um.
- **llms-Zusammenfassung:** optional, höchstens 300 Zeichen, mit Faktenwächter.
- **Erzeugung** von `llms.txt`, Schema-JSON und Sitemap aus diesen Feldern: erst in Etappe 2E.

## 5. Faktenwächter (`checkPublicText`)

| Regel | Lehnt ab (Beispiele aus den Tests) | Erlaubt |
| --- | --- | --- |
| `preis` | „Classic ab 169 €“, „379 Euro“, „EUR 899“, „149,00 €“ | „Der verbindliche Preis steht nach der Prüfung fest.“ |
| `garantie` | „5 Jahren Garantie“, „Wir garantieren …“ | „Keine Garantie auf null Nachzahlung.“ |
| `nachzahlung` | „Leasingrückgabe ohne Nachzahlung.“ | mit „keine Garantie“ im selben Satz |
| `bewertung` | „4,9 Sterne“, „22 Bewertungen“ | Anzeige nur aus der Live-Quelle |
| `entfernung` | „bis 60 km“ | Ortsliste |
| `termine` | „Termine am Wochenende nach Absprache möglich.“, „Samstags geöffnet.“ und die beiden Live-Sätze der Webseite | „Am Wochenende und an Feiertagen geschlossen.“ |
| `slogan` | „No Compromises. Only Results.“, „Only Result.“ | exakt „No Compromise. Only Results.“ |

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D11 | Preise stehen nie im Freitext, nur im Preis-Datenkern. | Eine Quelle. 149/349 € können nach dem V10-Livegang nicht im Text stehen bleiben. |
| D12 | Eine Freigabe enthält Preise, Abholung und Inhalte, mit einem Gate (V10). | Ein Stand ist immer in sich stimmig, z. B. verweist eine Leistung nie auf ein fehlendes Paket. Folge: Inhalte gehen erst mit V10 live (O11). |
| D13 | Eine Ortsseite darf ohne kostenlosen Abholort existieren. | Live gibt es `/abholservice/reutlingen`, und Reutlingen ist kein kostenloser Ort. |
| D14 | Öffnungszeiten in einer Tabelle: mo–so plus Sondertage per Datum. Die Woche muss vollständig sein. | Ein geschlossener Tag bleibt sichtbar als „geschlossen“ und geht nicht verloren. |
| D15 | Startwerte: Mo–Fr 09:00–17:00, telefonisch erreichbar. Sa/So geschlossen, Telefon „keine Angabe“. Feiertage 24., 25., 26. und 31.12.2026 und 01.01.2027 geschlossen, tagsüber telefonisch erreichbar. | Faktenblatt und Webseiten-Code. Ob man am Wochenende anrufen kann, ist nicht belegt, also keine Angabe. |
| D16 | Wochenend-Öffnungszeiten sind im Datenmodell nicht hart gesperrt. Nur der Betreiber darf die Zeiten ändern. | Öffnungszeiten sind Lars' Geschäftsentscheidung. Wochenend-Zusagen im Text sperrt der Faktenwächter. |
| D17 | Die Mediathek nimmt in 2B nur JPEG und PNG an. | iPhone-Fotos (HEIC) und WebP brauchen eine Umwandlung mit einer Bibliothek. Das gehört in die Upload-Strecke (2C/2E). |
| D18 | Metadaten werden per Positivliste entfernt: Bild-, Farb- und Animationsdaten bleiben, alles andere fliegt raus. Keine Neukompression. Metadaten mitten in den Bilddaten führen zur Ablehnung. | Sicherer als eine Sperrliste, ohne Qualitätsverlust. Lieber ablehnen als eine Datei halb bereinigen. |
| D19 | Datei-Identität ist unveränderlich (Prüfsumme, Format, Maße, Größe, Herkunft, Metadaten-Status). Ein neues Bild ist ein neuer Eintrag. | Die Prüfsumme belegt, welches Bild freigegeben wurde. |
| D20 | SEO-Grenzen: Titel 15–65 und Beschreibung 50–160 Zeichen. Canonical ohne Kette. `AutomotiveBusiness` nur auf „/“, `FAQPage` nur mit FAQ. | Schutz vor Tippfehlern und üblichen SEO-Fehlern, keine Geschäftswerte. |
| D21 | Der Slogan ist ein Baustein und auch für den Betreiber im Panel nicht änderbar. Änderung nur per PR. | „Slogan exakt“ (Faktenblatt 1, Muse). |
| D22 | SQL-Helfer stehen in `src/datenkern-sql.mjs`. | Preis- und Inhalte-Schema nutzen dieselben Regeln ohne Kreis-Import. |
| D23 | Der 2A-Löschtest prüft nur Tabellen mit Zeilen. Die Löschsperre der Inhalte prüft ein eigener Test. | SQLite löst auf leeren Tabellen keinen Trigger aus. Der alte Test hätte sonst etwas Unmögliches verlangt. |
| D24 | Eigener Branch und Draft-PR mit Basis `claude/gifted-bell-j4ycfd`. | Auftrag Muse: #104 nicht weiter aufblähen. |

## 7. Grenzen (ehrlich)

- **Faktenwächter = Mustererkennung**, kein Textverständnis. Er fängt typische Verstöße, nicht jede Umschreibung. Die Freigabe durch den Betreiber bleibt Pflicht.
- **Mediathek** erkennt keine Kennzeichen und keine Gesichter auf dem Bild (O10). Die Bilddaten werden nicht dekodiert: Beschädigte Pixeldaten bleiben unerkannt, ebenso fehlerhafte PNG-Prüfsummen (CRC).
- **Kein Upload, keine Dateiablage, keine Bildgrößen** für die Webseite (srcset): Das kommt in 2C/2E.
- **Leistungen, FAQ und Ortsseiten starten leer.** Texte habe ich nicht erfunden. Übernahme aus dem Webseiten-Code erst in 2E.
- **Direkter Schreibzugriff auf die Datenbankdatei** umgeht die Sperren, wie in 2A. Schutz: Dateirechte auf dem Server.

## 8. Prüfläufe

| Prüfung | Ergebnis |
| --- | --- |
| Tests zuerst | `node --test tests/datenkern-inhalte.test.mjs` rot (Modul fehlte), danach grün |
| Mutationsprobe (je eine Regel abgeschaltet: Preis, Herkunft, FAQPage, JPEG-Bereinigung) | jeweils ≥ 1 Test rot, danach Original wiederhergestellt |
| `npm run lint` | ✓ |
| `npm run typecheck` | ✓ |
| `node --test tests/datenkern-inhalte.test.mjs tests/mediathek.test.mjs tests/datenkern.test.mjs tests/price-engine-v10.test.mjs` | 40/40 ✓ |
| `node --test tests/wg-skills.test.mjs` | 3/3 ✓ |
| `npm test` (mit Build) | 1694 Tests, 1693 ✓. Fehler: `deploy-installer` „Eigener unprivilegierter Panelbenutzer erforderlich.“ Gleich auf sauberem `main`, nur in der Root-Sandbox. Auf GitHub grün. |
| `dist/server/index.js` enthält `dk_` | 0 Treffer (Build-Falle hält) |
| GitHub CI | wird im PR gemeldet |

## 9. Offen für Lars

- **O7, mit Beleg:** `white-gloss.de` und `/abholservice` sagen live (21.12.2026 04:59 UTC): „Nach vorheriger Absprache sind Termine und Abholungen auch außerhalb der Werkstattzeiten und am Wochenende möglich.“ Quelle: Code `glanz-buchung-meister/src/data/workshop-hours.ts`. Das widerspricht „keine Wochenendtermine“. Webseite unverändert. **Lars entscheidet:** Text anpassen oder Aussage bestätigen.
- **O10:** Fotos von Kundenfahrzeugen: Müssen Kennzeichen und Personen unkenntlich sein? Braucht es eine Einwilligung? Bis dahin prüft Lars jedes Bild vor der Freigabe.
- **O11:** Sollen Inhalte vor dem V10-Preis-Livegang live gehen dürfen? Bis dahin: ein Gate für alles.
- Weiter offen: O1/O2 (Dauer), O8 („ab“-Preise), O9 (Teilorte Horb/Loßburg).

## 10. Abnahmekriterien für 2C (API, MCP, Rechte)

- Die Rolle kommt immer aus der Anmeldung auf dem Server, **nie** aus der Eingabe. KI-Zugang = `ki`.
- Test: Ein KI-Token kann nicht veröffentlichen, nicht in den Papierkorb legen und keine aktiven Einträge ändern.
- Mitarbeiterrechte kommen aus den zentralen Einstellungen.
- Upload-Strecke für die Mediathek: `prepareMediaEntry` ist Pflicht, Dateiablage außerhalb des Repositorys. HEIC und WebP werden umgewandelt (eigene Entscheidung zur Bibliothek).
