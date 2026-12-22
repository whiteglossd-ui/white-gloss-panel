# Etappe 2D „Oberfläche Webseite & Preise“: Abnahmebericht

Stand 21.12.2026. Eigener Draft-PR #107, gestapelt auf PR #106 (Branch `claude/etappe-2d-oberflaeche`, Basis `claude/etappe-2c-api-mcp-rechte`).
Kein Merge, kein Livegang, V10-Gate gesperrt, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten.

## 1. Ergebnis kurz

- **Neuer Bereich „Webseite & Preise“, noch nirgends eingebunden** (Verdrahtung = Etappe 2E).
  - `src/datenkern-ui.mjs`: Oberfläche als eigenständiges Modul ohne Importe. Sie spricht nur mit `/api/datenkern` aus 2C.
  - `src/datenkern-ui.css`: Gestaltung nur mit den Panel-Farben und -Schriften aus `public/tokens.css`, alles unter `.dk-ui`.
  - Navigation, Handy-Leiste, `public/`, Build und Server sind **unverändert**. Ein Test prüft das.
- **Pflegbar:** Preise (Pakete, Fahrzeugklassen, Aufschläge und Extras, Kein-Online-Preis-Regeln, Einstellungen), Leistungen, FAQ, Öffnungszeiten, Orte und Ortsseiten, Seiten und Bausteine, Fotos.
- **Entwurf → Vorschau → Veröffentlichen.** Veröffentlichen und Rückgängig nur für den Betreiber. Vorher zeigt ein Dialog den Unterschied je Bereich und den Gate-Hinweis. Ohne Bestätigung wird nichts gesendet.
- **Papierkorb statt Löschen.** Das Wort „Löschen“ kommt im Bereich nicht vor. Es gibt keine DELETE-Anfrage.
- **Protokoll** mit Wer, Was, Wann in Klartext. Verlauf je Eintrag und „Auf diesen Stand zurücksetzen“ (nur Betreiber).
- **Fotos:** nur Betreiber, nur JPEG oder PNG, Alt-Text Pflicht (10–200 Zeichen), Häkchen „eigenes Foto, Kennzeichen und Personen geprüft“ Pflicht. Nach dem Upload steht da, welche Metadaten entfernt wurden.
- **Rolle nie gesendet.** Die Rolle steuert nur, welche Knöpfe zu sehen sind. Der Server entscheidet (2C).
- **Lokal:** Lint ✓, Typecheck ✓. `npm test`: 1722 Tests, 1721 bestanden (bekannter Root-Test, Abschnitt 10). 13 Oberflächen-Tests, 16 Gegenproben rot. Bilder 390 und 1366 px nur aus dem GitHub-Prüflauf.

## 2. Auftrag → Umsetzung

Auftrag Muse 2D und Kriterien aus [Bericht 2C, Abschnitt 12](2026-12-21-etappe-2c-abnahme.md#12-abnahmekriterien-für-2d-oberfläche-und-2e-verdrahtung).

| Auftrag | Umsetzung | Beleg (Test) |
| --- | --- | --- |
| Entwürfe ansehen und bearbeiten | Je Tabelle eine Liste mit Status (Entwurf, Aktiv, Inaktiv) und Version. „Neuer Entwurf“ und „Bearbeiten“ öffnen ein Formular. Mitarbeiter ändern nur Entwürfe und wählen keinen Status. | ui 3 „Mitarbeiter: Entwurf anlegen …“ |
| Vorschau | Übersicht zeigt Pakete, Öffnungszeiten, Seiten, Bausteine und FAQ. Umschalter „mit Entwürfen“ und „nur Aktives“. | ui 2, 4 |
| Veröffentlichen und Rückgängig nur Betreiber | Knöpfe nur für den Betreiber. Mitarbeiter sehen „Veröffentlichen und Rückgängig macht nur Lars.“ und laden keine Freigaben, kein Protokoll und keinen Papierkorb. | ui 2, 4 |
| Vorher Vorschau und Unterschied (Bericht 2C §12) | Dialog mit Unterschied je Bereich (`releaseDiff`: neu, geändert, entfernt), Gate-Text und optionaler Notiz. Fokus startet auf „Abbrechen“. | ui 4, 11, 12 |
| Papierkorb statt Löschen | „In den Papierkorb …“ mit Bestätigung. Bereich Papierkorb mit „Wiederherstellen“. | ui 5 |
| Protokoll-Ansicht | Letzte 200 Einträge, neueste zuerst. Wer: „Lars (Betreiber)“, „Mitarbeiter“, „KI“, „System (Startwerte)“. Interne Kennungen erscheinen nicht. | ui 6 |
| Fotos mit Pflicht-Alt-Text | Upload-Formular nur für den Betreiber. Prüfung vor dem Senden. Der Server prüft erneut. | ui 7 |
| Nur JPEG/PNG (D41 offen) | `accept="image/jpeg,image/png"`. Andere Formate: „Nur JPEG oder PNG. HEIC- oder WebP-Fotos bitte vorher als JPEG exportieren.“ | ui 7 |
| Faktenwächter, Slogan exakt | Knopf „Texte prüfen“ im Formular. Der Server lehnt beim Speichern ab. Die Meldung steht im Formular. Slogan-Baustein zeigt „No Compromise. Only Results.“ | ui 8 |
| Keine Wochenendtermine | Sa und So zeigen „geschlossen“. Keine Formulierung „nach Absprache“ oder „außerhalb der“. | ui 8 |
| V10-Gate zu | Hinweis oben: „V10-Gate zu: Nichts aus dem Datenkern wirkt live.“ plus Grund mit 149 € und 349 €. Auch im Veröffentlichen-Dialog. | ui 2, 4; Browser-Bildbeleg |
| KI-Schreiben bleibt aus (O12) | Die Oberfläche hat keine KI-Schreibfunktion. KI-Entwürfe erscheinen nur, wenn es sie gibt, und sind als „KI“ markiert. | ui 6 |
| Keine Kundendaten | Der Bereich liest nur `/api/datenkern`. Bildbeleg mit Startwerten und zwei Beispiel-FAQ („Testdaten“). | ui 9, Browser-Bildbeleg |
| Noch nicht live verdrahten | Kein Import in `public/app.js`, `public/index.html`, `scripts/build.mjs` oder `server/*.mjs`. Keine Datei in `public/`. `dist/` enthält 0 × `dk_` und 0 × `datenkern-ui`. | ui 13, Abschnitt 10 |
| Design wie Webseite/Panel | Warme Dark Edition und helle Platin-Variante über die Panel-Tokens, neutrales Chrome, Schriften Barlow und WG Display. Logo unverändert. | Bilder Abschnitt 9 |
| Handy-Leiste Start · Kalender · Aufträge · Postfach · Mehr | **Nicht umgesetzt.** Die Leiste gehört zum geschützten Stand nach #100/#101. Befund und Vorschlag: Abschnitt 6, O13. | – |
| Tests zuerst | `tests/datenkern-ui.test.mjs` lief zuerst rot (`ERR_MODULE_NOT_FOUND`), der Tastatur-Test ebenfalls (Abschnitt 4). | Abschnitt 10 |
| Bilder mobil und Desktop | `browser-tests/datenkern-ui.test.mjs`: 390 und 1366 px, dunkel und hell, Betreiber und Mitarbeiter. Nur im echten Linux-GitHub-Prüflauf. | Abschnitt 9 |

## 3. Aufbau

| Bereich | Inhalt | Wer |
| --- | --- | --- |
| Übersicht | Gate-Hinweis, Freigabe-Stand, Arbeitsstand (Unterschied, Zahl der Entwürfe), Vorschau, Freigaben mit „Rückgängig …“ | alle; Freigaben-Liste nur Betreiber |
| Preise | Pakete, Fahrzeugklassen, Aufschläge und Extras, Kein Online-Preis, Einstellungen | alle |
| Leistungen | Leistungsseiten mit SEO-Feldern | alle |
| FAQ | Fragen und Antworten | alle |
| Öffnungszeiten | Wochentage und Sondertage | alle |
| Orte & Ortsseiten | Orte mit Hol- und Bringservice, Ortsseiten mit SEO-Feldern | alle |
| Inhalte | Seiten und Bausteine (z. B. Slogan) | alle |
| Fotos | Upload (Betreiber) und Liste | Upload nur Betreiber |
| Papierkorb | Einträge im Papierkorb mit „Wiederherstellen“ | nur Betreiber |
| Protokoll | Änderungen, wer, wann | nur Betreiber |

- **Felder** je Tabelle: `DATENKERN_UI_FIELDS`. Ein Test gleicht sie mit `DATENKERN_TABLES` ab: jede Spalte genau einmal, Pflicht/optional und Art passend.
- **Formular-Werte:** Listen als Kommaliste. JSON nur für „Dauer je Zustand“ und den Einstellungswert. Euro als ganze Zahl. Feste Felder (z. B. Art, Schlüssel) sind beim Bearbeiten gesperrt.
- **Abläufe** mit Bestätigung: Veröffentlichen, Rückgängig, Papierkorb, Zurücksetzen. Jeder sendet die erwartete Version bzw. Freigabe mit. Ist der Stand veraltet, zeigt der Dialog die Server-Meldung (z. B. „Freigabe-Stand hat sich geändert“) und nichts gilt als bestätigt.

## 4. Barrierefreiheit und Bedienung

- Reiter als `role="tab"` mit `aria-selected` und `aria-controls`. Pfeiltasten, Pos1 und Ende wechseln den Bereich. Nur der aktive Reiter liegt in der Tab-Reihenfolge.
- Bestätigung als `role="dialog"` mit `aria-modal`. Fokus startet auf „Abbrechen“. Tab bleibt im Dialog. Escape schließt ohne zu senden. Danach geht der Fokus an den auslösenden Knopf zurück.
- Meldungen: Statuszeile `role="status"`, Fehler `role="alert"`.
- Tippflächen mindestens 44 px. Eingabefelder 16 px Schrift (kein Zoom auf dem iPhone). Auf dem Handy erscheint die Bestätigung als Blatt von unten.
- Texte aus der Datenbank werden immer als Text gesetzt, nie als HTML. Keine `style`-Attribute (passt zur Content-Security-Policy `style-src 'self'`).
- Befund beim Bau: Die Reiter hatten zuerst keine Pfeiltasten. Mit der Tab-Taste war dann nur der aktive Reiter erreichbar. Ein Test lief rot, danach wurde es gebaut (zweiter Commit).
- Befunde aus dem ersten Bildbeleg (Lauf auf `2cec65e`), behoben. Der Browser-Test prüft die ersten drei jetzt mit:
  - Formular in einer Listenzeile saß auf dem Desktop nur in der linken Spalte. Jetzt volle Kartenbreite.
  - Große Lücken zwischen Feldern: Das Panel gibt jedem `label` 16 px Abstand. Im Bereich jetzt 0, das Raster regelt den Abstand.
  - „Speichern“ wirkte nicht wie ein Hauptknopf. Ursache: `public/theme.js` hebt je sichtbarer Fläche nur die erste Hauptaktion hervor, und „Neuer Entwurf“ im Kartenkopf stand davor. Die Regel bleibt. „Neuer Entwurf“ ist jetzt ein Nebenknopf, im offenen Formular ist „Speichern“ hervorgehoben (zweiter Lauf, `645495e`).
  - Desktop: Die Karte „Letzte Freigabe“ wurde auf die Höhe der Nachbarkarte gestreckt. Die Zahl „4 Einträge“ stand mitten im Kartenkopf. Der Gate-Kasten hatte unten zu viel Abstand.
  - Nicht geändert: „Choose File“ ist der Text, den Chromium für die Dateiauswahl selbst vorgibt (englische Spracheinstellung im Prüflauf). In einem deutschen Browser steht dort Deutsch.

## 5. Gegenproben (Schutz einzeln abschalten → Tests müssen rot werden)

| Nr. | Abgeschaltet | Ergebnis |
| --- | --- | --- |
| 1 | Maskierung von Texten (`esc`) | rot (Sicherheit) |
| 2 | Mitarbeiter sehen Betreiber-Knöpfe | rot (Übersicht, Mitarbeiter, Fotos) |
| 3 | Rolle wird im Text mitgeschickt | rot (sechs Tests; der Server lehnt mit 400 ab) |
| 4 | Alt-Text-Prüfung | rot (Fotos) |
| 5 | GIF erlaubt | rot (Fotos) |
| 6 | Dateiauswahl `image/*` | rot (Fotos) |
| 7 | Veröffentlichen ohne Dialog | rot (Veröffentlichen, Fehleranzeige) |
| 8 | Status-Feld für Mitarbeiter | rot (Mitarbeiter) |
| 9 | Papierkorb per DELETE | rot (Papierkorb) |
| 10 | Server-Fehler im Dialog verschluckt, Erfolg gemeldet | rot (Fehleranzeige) |
| 11 | Interne KI-Kennung im Protokoll | rot (Protokoll) |
| 12 | Häkchen „eigenes Foto“ nicht Pflicht | rot (Fotos) |
| 13 | Escape schließt nicht | rot (Tastatur) |
| 14 | Fokusfalle im Dialog | rot (Tastatur) |
| 15 | Pfeiltasten | rot (Tastatur) |
| 16 | Fokus geht nicht zurück | rot (Tastatur) |

Nach jeder Probe wurde das Original zurückgeschrieben. Danach liefen wieder alle 13 Tests grün.

## 6. Befund Handy-Leiste (O13, neu)

- **Ziel laut Auftrag:** Start · Kalender · Aufträge · Postfach · Mehr.
- **Heute** (`public/app.js`, `mobileNavigation()`): Start · E-Mail (nur mit eigener Panel-Anmeldung) · Nachrichten · Aufträge · Mehr.
- **Nicht geändert.** Die Leiste gehört zum geschützten Panel-Stand nach PR #100/#101 („Nicht anfassen ohne Lars“). 2D baut nur den neuen Bereich.
- **Vorschlag:** eigener kleiner Schritt mit Lars' Freigabe (z. B. zusammen mit 2E): Leiste auf die fünf Ziel-Punkte umstellen, „Webseite & Preise“ unter „Mehr“. Mit Browser-Test für 390 px.

## 7. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D42 | Oberfläche in `src/`, nicht in `public/`. Keine Importe, nicht im Build. | So hat 2D sicher keine Live-Wirkung. Lint und Typecheck prüfen die Datei trotzdem. 2E liefert sie aus. |
| D43 | Die Rolle steuert nur die Anzeige. | Rechte prüft der Server (2C). Eine falsche Anzeige kann nichts freischalten. |
| D44 | „Bearbeiten“: Betreiber immer, Mitarbeiter nur bei Entwürfen. Status-Feld nur für den Betreiber. | Die Datenkern-Engine erlaubt Mitarbeitern und KI nur Entwürfe. Die Oberfläche zeigt nichts an, was der Server ablehnen würde. |
| D45 | Jede folgenreiche Aktion mit Bestätigung. Fokus startet auf „Abbrechen“. | Bestätigen braucht einen bewussten zweiten Schritt, auch auf dem Handy. |
| D46 | Unterschied je Bereich zählen (neu, geändert, entfernt), nicht feldgenau. | Reicht als Kontrolle vor der Freigabe und bleibt auf dem Handy lesbar. Feldgenau ist später möglich. |
| D47 | Listen als Kommaliste, JSON nur für zwei Felder. | Einfach am Handy. JSON nur, wo die Struktur verschachtelt ist. |
| D48 | Knopf „Texte prüfen“ vor dem Speichern. | Lars sieht Faktenwächter-Treffer früh. Der Server prüft beim Speichern ohnehin. |
| D49 | Foto-Prüfung im Browser zusätzlich zum Server. | Klare Meldung ohne Upload. Der Server bleibt die Sperre. |
| D50 | Protokoll in Klartext, ohne interne Kennungen, letzte 200 Einträge. | Lesbar und ohne Kennungen, die nur intern Sinn haben. Ältere Einträge bleiben in der Datenbank. |
| D51 | Das Wort „Löschen“ kommt nicht vor. | Es gibt nur den Papierkorb. Ein Test prüft das. |
| D52 | Bildbeleg nur im GitHub-Prüflauf. Das Modul wird nur in diesen Prüf-Browser geladen (`/__2d/…`), die Schnittstelle läuft im Prozess. | Kein lokaler Server (Betreiberregel). Echter Panel-Rahmen mit Kopf und Handy-Leiste. |
| D53 | Handy-Leiste nicht angefasst. | Geschützter Stand (#100/#101). Befund als O13. |
| D54 | Reihenfolge ändern ist nicht in der Oberfläche. | Die Schnittstelle gibt es (2C, nur Betreiber). Die Liste zeigt die gespeicherte Reihenfolge. Bei Bedarf kommt ein Schritt nach 2E. |

## 8. Grenzen (ehrlich)

- **Veröffentlichen nimmt den Arbeitsstand beim Klick.** Der Dialog zeigt den Unterschied beim Öffnen. Ändert der Betreiber auf einem zweiten Gerät dazwischen einen aktiven Eintrag, geht diese Änderung mit. Entwürfe von KI oder Mitarbeitern gehen nie mit, denn sie sind nicht aktiv. `expectedRevision` schützt nur vor einer parallelen Freigabe. Vorschlag für 2E: den letzten Protokolleintrag mitsenden und bei Abweichung ablehnen.
- **Bildablage fehlt bis 2E.** Bis dahin meldet der Upload „Bildablage ist noch nicht eingerichtet. Nichts gespeichert.“
- **Panel-Aktualisierung (2E):** `canRefreshScreen` in `public/app.js` kennt nur `<dialog open>`. Die Bestätigung hier ist ein `div` mit `role="dialog"`. Beim Einbau muss 2E diesen Fall ergänzen, sonst kann ein Neuzeichnen den Dialog schließen.
- **Layout prüft nur der Browser-Test.** jsdom prüft Abläufe, nicht Pixel.
- **Kein HEIC/WebP** (D41 offen) und **kein KI-Schreiben** (O12 offen).

## 9. Bilder (synthetische Daten, GitHub-Prüflauf)

20 Bilder aus GitHub-Lauf 50742609001 (Commit `90fb58f`, `check` und `browser` grün). Alle Bilder und das Namensschema: [`bilder-2d/`](bilder-2d/README.md).
Der Browser-Test prüft dabei: keine waagerechte Verschiebung, Tippflächen ≥ 44 px, Dialog ganz im Bild, vor der Bestätigung keine Anfrage,
Formular in voller Kartenbreite, eine hervorgehobene Aktion je Fläche, keine Rolle in Anfragen, kein DELETE, Mitarbeiter ohne Betreiber-Listen.

| Handy 390 px, dunkel | Desktop 1366 px, dunkel |
| --- | --- |
| ![Übersicht Handy](bilder-2d/datenkern-2d-uebersicht-390-dunkel.png) | ![Übersicht Desktop](bilder-2d/datenkern-2d-uebersicht-1366-dunkel.png) |
| ![Veröffentlichen Handy](bilder-2d/datenkern-2d-veroeffentlichen-390-dunkel.png) | ![Veröffentlichen Desktop](bilder-2d/datenkern-2d-veroeffentlichen-1366-dunkel.png) |
| ![Paket bearbeiten Handy](bilder-2d/datenkern-2d-paket-bearbeiten-390-dunkel.png) | ![Paket bearbeiten Desktop](bilder-2d/datenkern-2d-paket-bearbeiten-1366-dunkel.png) |
| ![Mitarbeiter Handy](bilder-2d/datenkern-2d-mitarbeiter-uebersicht-390-dunkel.png) | ![Protokoll Desktop](bilder-2d/datenkern-2d-protokoll-1366-dunkel.png) |

| Handy 390 px, hell | Desktop 1366 px, hell |
| --- | --- |
| ![Übersicht Handy hell](bilder-2d/datenkern-2d-uebersicht-390-hell.png) | ![Veröffentlichen Desktop hell](bilder-2d/datenkern-2d-veroeffentlichen-1366-hell.png) |

Auf den Handy-Bildern ist die heutige Handy-Leiste zu sehen (Start · E-Mail · Nachrichten · Aufträge · Mehr), siehe O13.

## 10. Prüfläufe

- `node --test tests/datenkern-ui.test.mjs`: 13 von 13 bestanden. Erstlauf rot (`ERR_MODULE_NOT_FOUND`), Tastatur-Test zuerst rot.
- `npm run lint` ✓, `npm run typecheck` ✓.
- `npm test`: 1722 Tests, 1721 bestanden. Der eine bekannte Fehler ist der Root-Test des Installers („panel data directories …“). Er scheitert nur als root in der Sandbox und ist auf GitHub grün.
- `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern-ui`. `dist/client`: keine Datenkern-Datei.
- GitHub-Prüflauf: `check` und `browser` grün auf `2cec65e`, `645495e` und `90fb58f` (Release-Job übersprungen, nur auf `main`). Der erste Lauf auf `9c3c362` wurde durch den nächsten Push abgelöst.

## 11. Offen für Lars

- **O13 (neu):** Handy-Leiste auf Start · Kalender · Aufträge · Postfach · Mehr umstellen? Berührt den geschützten Stand nach #100/#101.
- **O12:** KI-Schreiben über MCP. Bleibt aus.
- **D41:** HEIC/WebP. Bleibt bei JPEG/PNG.
- Weiter offen: O1, O2, O7, O8, O9, O10, O11 (Faktenblatt).

## 12. Abnahmekriterien für 2E (Verdrahtung)

- Bereich unter „Mehr“ bzw. in den Einstellungen einhängen, nur für angemeldete Nutzer. Modul und CSS über `public/` ausliefern, ohne `dk_` im Server-Bündel, solange das Gate zu ist.
- Route `/api/datenkern` mit `ownerAuth()` bzw. `teamAuth(account)` aus der Anmeldung. Recht `datenkern.entwurf` in den Einstellungen anbieten.
- `canRefreshScreen` beachtet den offenen Bestätigungsdialog und offene Formulare des Bereichs.
- Veröffentlichen mit Prüfung des letzten Protokolleintrags (Abschnitt 8).
- Bildablage außerhalb des Repositorys mit Sicherung.
- Browser-Test im echten Panel ohne `/__2d/`-Umweg, 390 und 1366 px.
