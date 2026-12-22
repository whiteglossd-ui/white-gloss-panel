# Etappe 3 + 4: Fassung für die Webseite, Preis-Konfigurator (Entwurf)

Stand 21.12.2026. **Entwurf, nicht gemergt, nichts live.** Freigabe: Lars über Muse („gebündelt bis zur klickbaren Konfigurator-Vorschau“).

| Repo | PR | Basis | Inhalt |
|---|---|---|---|
| Panel | dieser PR | #117 (2E-6) | Fassungs-Endpunkt, Konfigurator-Testanfragen |
| Webseite | #126 `[Sandbox]` | #124 | Fassungsleser, `/konfigurator`, Browser-Ablauf mit Bildern |

## 1. Was jetzt geht

- **Panel → Webseite (Etappe 3):** `GET /api/website/fassung`, signiert (HMAC-SHA-256, Website-Schlüssel), Protokoll `white-gloss-fassung/v1` (seit Etappe 7: `v2` mit Karten, siehe `2026-12-22-etappe-7-webseite-texte-fotos.md`).
  - Nur mit Schalter `PANEL_DATENKERN_ENABLED`. Schalter aus: Pfad verhält sich wie jeder unbekannte.
  - Nur Server: Browser (Origin, Fetch-Metadaten) → 403. Falscher Schlüssel → 401. Nicht eingerichtet → 503.
  - V10-Gate zu → immer `live: null`. Die Webseite bleibt bei 149/349/899 €.
- **Webseite liest (Etappe 3):** Lesekopie im Prozess. Reihenfolge gültige Kopie → letzte gültige Kopie → eingebauter Stand.
  - Panel aus, falsche Signatur, kaputte Daten: letzte gültige Kopie bleibt (Webseite bleibt online).
  - Signiertes `live: null` verwirft die Kopie (Zurück-Fall aus Plan 2E §5.2).
  - Seitenaufrufe warten nie auf das Panel.
- **Konfigurator (Etappe 4):** `/konfigurator` auf der Webseite.
  - Ablauf: Auto → Zustand (Innen/Außen/Lack) → Paket → Wünsche → Hol-/Bringservice → Kontakt am Ende.
  - Jede Karte: Preis, Dauer, Erklärung, Tipp. Laufender Preis und Zeit immer sichtbar.
  - Preise nur aus der V10-Engine, byte-gleich mit dem Panel (Prüfsummen-Test in der Webseite).
- **Testanfragen (Etappe 4):** Konfigurator-Anfragen kommen im Panel als **Testauftrag** an.
  - Sichtbar im **Testbereich** (TEST-Nummer, Banner „Synthetische Testdaten · kein Versand“).
  - Keine Mail an Betreiber oder Kunde. Kein Eintrag im Website-Postfach. Kein echter Kunde, kein Kundenkonto.
  - E-Mail und Telefon werden nicht gespeichert, der Name bekommt „TEST · “ davor.

## 2. Kontrollbeispiele (exakt)

| Eingabe | Erwartet | Engine-Test | Seitenlogik | Browser 390/1366 |
|---|---|---|---|---|
| Classic Kompakt leicht | 169 € | ✓ | ✓ | CI |
| Classic + Innen mittel | 229 € | ✓ | ✓ | CI |
| Classic + Außen mittel | 199 € | ✓ | ✓ | CI |
| SUV (Mittelklasse) Signature alles mittel | 649 € · ca. 7–8 Std. | ✓ | ✓ | CI |
| Ceramic Kompakt leicht | 899 € | ✓ | ✓ | CI |
| Leasing Kompakt Innen+Außen mittel | ab 439 € | ✓ | ✓ | CI |
| Transporter + Ceramic + stark | Preis nach Prüfung | ✓ | ✓ | CI |
| Luxus, Oldtimer | Preis nach Prüfung | ✓ | ✓ | CI |

Rechenweg SUV: (379 + 60) × 1,25 + 30 + 75 = 653,75 → 9er-Rundung 649.

## 3. Harte Gates (geprüft)

- Kein Merge, nichts live. `PANEL_DATENKERN_ENABLED` bleibt aus. V10-Gate zu (`V10_LIVE_GATE.open=false`, unverändert).
- Live weiter 149/349/899 €: Preisseite, Pakete, Rechner der Webseite unverändert.
- Konfigurator auf dem Webseiten-Server ohne Live-Fassung: „in Vorbereitung“, noindex, nicht in Sitemap, nicht im Menü.
- Vorschau nur im isolierten GitHub-Prüfserver: Schalter `KONFIGURATOR_VORSCHAU=1` **und** isolierte CI erkannt.
- Keine Migration, keine neue Tabelle, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
- Slogan unverändert. Keine Garantien. Wunschtag nur Montag bis Freitag.

## 4. Prüfungen

| Prüfung | Panel | Webseite |
|---|---|---|
| Lint | 0 Fehler | 0 Warnungen |
| Typen | ok | ok (+ Edge Functions ok) |
| Tests | 1850/1851 (1 bekannter Root-Test, vorbestehend) | 1054/1054 |
| Neue Tests | 6 (`tests/website-fassung.test.mjs`) | 23 (Engine, Fassung, Konfigurator, Server) |
| Build | ok | ok |
| Inhaltsstände/SEO | – | `check:design-content` ok, SEO-Gate 16/16, Abholorte 15/15 |
| Browser-Ablauf | – | `scripts/qa/check-konfigurator.mjs`, nur CI (lokales Starten verboten) |

CI-Ergebnis und Bilder: siehe Abschnitt 8.

## 5. Tests zuerst

- Webseite: Engine-Gleichheit und Kontrollbeispiele zuerst grün gegen die kopierte Engine; Fassungsleser rot (Modul fehlte), dann grün.
- Panel: F1–F4 und K1–K2 rot (Modul fehlte), dann grün.
- Ein Testfehler im Test selbst: Frist im Leser-Test falsch angesetzt (korrigiert). Ein Muster prüfte „1.069 €“ als Centbetrag (Tausenderpunkt; korrigiert auf Komma).

## 6. Erster CI-Lauf Webseite rot (behoben)

- Ursache: `src/routes/sitemap[.]xml.ts` steht in der Liste geschützter SEO-Quellen (`check:design-content`).
- Folge: Build und Vorschau-Export liefen danach nicht (Folgefehler).
- Lösung: Änderung zurückgenommen, **Sperre nicht umgangen**. Helfer `appendFassungSitemap` bleibt mit Test bereit (offener Punkt O-3/4-2).

## 6a. Nachtrag 22.12.2026 (Gegenprobe aus Etappe 5)

- Befund: Testaufträge behielten E-Mail und Telefon in den Rohdaten (`source.raw`). Alle Testanfragen teilten eine synthetische Adresse, die Kundenansicht im Testbereich zeigte deshalb alle zusammen.
- Behoben: Rohdaten ohne Kontaktdaten, eigene synthetische Adresse je Testanfrage. Test K1 prüft beides.

## 7. Kleine Entscheidungen (D147–D162)

| Nr. | Entscheidung | Warum |
|---|---|---|
| D147 | Webseite holt die Fassung (Abruf), Panel schiebt nicht. | Kein neuer Eingang auf dem Webseiten-Server, keine Serveränderung. |
| D148 | Lesekopie nur im Prozess, keine Tabelle. | „Neue Tabelle nur mit Lars“. Nach Neustart gilt bis zum ersten Abruf der eingebaute Stand. |
| D149 | v1 liefert nur das Preismodell (nicht Orte, Inhalte). | Konfigurator braucht nur Preise; Orte/Inhalte folgen mit 3E–3H. |
| D150 | Engine als Byte-Kopie mit SHA-256-Test; Typen über `.d.mts`, `.mjs` aus `checkJs` ausgenommen. | Eine Rechenquelle; Abweichung fällt sofort auf. |
| D151 | Vorschau nur mit Schalter **und** isolierter CI; live nur mit Live-Fassung. | Ein falsch gesetzter Schalter auf dem Server zeigt nichts. |
| D152 | Lack zählt bei Classic/Leasing nicht; Hinweis statt Fehler. | V10: kein Lackaufschlag ohne Politur. |
| D153 | Vor der Paketwahl zeigt der Preis „ab“ mit Classic. | Kunde sieht ab Schritt 1 einen Preis. |
| D154 | Dauer = höchste zählende Zustandsstufe (O2); Leasing ohne Dauer (O1). | Wie in V10 festgelegt. |
| D155 | Karten zeigen den Gesamtpreis bei dieser Wahl, nicht den Aufschlag. | 9er-Rundung bleibt exakt, keine Rechenlücken. |
| D156 | Testanfragen als synthetischer Auftrag, Schlüssel `test:<id>`, ID aus der Uhrzeit. | Vorhandener Testbereich; echte Website-Nummern bleiben frei. |
| D157 | Wunschtag optional, Mo–Fr, ab morgen, höchstens 1 Jahr. | Keine Wochenendtermine. |
| D158 | Konfigurator legt kein Konto an; Text: Konto erst nach E-Mail-Bestätigung. | Vorgabe Lars; Live-Anschluss offen (O-3/4-4). |
| D159 | Sitemap-Anschluss zurückgenommen (geschützte Quelle). | CI-Sperre nicht umgehen. |
| D160 | Absenden höchstens 5× je 10 Minuten je Adresse. | Schutz vor Missbrauch, vorhandener Begrenzer. |
| D161 | Prüfkopie: Absenden nur simuliert, Seite direkt über `/konfigurator`. | Kopie hat keinen Server; kein Menüpunkt vor dem Livegang. |
| D162 | Engine-Änderung nur in beiden Repos zugleich, Prüfsumme in beiden Tests nachziehen. | Sonst schlägt der Gleichheitstest fehl. |

## 8. CI und Bilder

- Panel #118: grün (`check`, `browser`), Head `227b479`.
- Webseite #126: grün, Head `0fff2ab` (Lauf 50933961273, Re-run der Lighthouse-Schwelle).
  - Rot vorher: Handy-Lighthouse Paketseiten/Startseite Median 98 statt ≥ 99. Haupt-Bundle nur +797 Byte JS, +21 Byte CSS gegenüber #124; Paketseiten laden keinen Konfigurator-Code. Je Stand ein Re-run, dann grün. Schwankung an der Schwelle bleibt ein Risiko (O-3/4-11).
  - Befund beim Sichten: Handy-Preisleiste lag unter der Webseiten-Leiste → `bottom:var(--bottom-bar)`, Browser-Prüfung ergänzt.
- Bilder: [bilder-3-4](bilder-3-4/README.md), 390 px und 1366 px, alle 7 Schritte.
- Vorschau zum Klicken: Artefakt „White-Gloss-Vorschau“ im selben Lauf, `node Start.mjs`, dann `/konfigurator`.

## 9. Offene Punkte (gesammelt, keine Zwischenfragen)

| Nr. | Punkt | Wer |
|---|---|---|
| O-3/4-1 | Dauerhafte Lesekopie (Tabelle auf dem Webseiten-Server) | Lars (Migration) |
| O-3/4-2 | Sitemap, llms.txt, Schema aus der Fassung: Dateien sind geschützt, brauchen freigegebenen Inhaltsstand | Lars |
| O-3/4-3 | 3E–3H: Orte, Inhalte, Preisseite und Startseite aus der Fassung | nächste Etappe |
| O-3/4-4 | Kundenkonto erst nach E-Mail-Bestätigung: Heute schickt das Panel bei echten Anfragen ein Passwort mit der Eingangsbestätigung. Für den Konfigurator-Livegang festlegen. | Lars |
| O-3/4-5 | Texte der Karten (Erklärung, Tipp) gegenlesen | Lars |
| O-3/4-6 | Konfigurator verlinken (Menü, Preisseite) erst mit Livegang | Lars |
| O-3/4-7 | Alter Rechner auf `/preise` (`configurator.tsx`) bleibt; Ablösung später | Lars |
| O-3/4-8 | „Anderer Ort“ beim Hol-/Bringservice: Preis nach Entfernung, kein Online-Preis | Lars |
| O-3/4-9 | Zwei gleichzeitige gleiche Testanfragen können zwei Testaufträge anlegen (nur Testbereich) | später |
| O-3/4-10 | Konflikte #123/#124 mit `src/components/configurator.tsx`: #126 baut auf #124 und ändert diese Datei nicht | Lars (#123/#124) |
| O-3/4-11 | Handy-Lighthouse-Schwelle ≥ 99 schwankt im CI-Runner um 98/99 (auch ohne Bezug zum Diff) | Lars/Muse |
| aus 2E-6 | Benennung „E-Mail“ (Desktop) vs. „Postfach“ (Handy), D144 Leiste ohne Schalter, D140 Zähler, T3.7-Uhrzeit-Test | Lars |

O1, O2, O8, O9, O11 aus dem Faktenblatt: O1 (Leasing ohne Dauer) und O2 (höchste Stufe) umgesetzt wie entschieden. O8 (nur Leasing „ab“): Paketkarten zeigen „ab“ nur bei Leasing; Extras mit „ab“ (Alcantara, Felgen, Dachhimmel stark) machen den Endpreis zum Ab-Preis, wie die Engine es festlegt. O9 (Abholorte): die neun kostenlosen Orte aus `src/data/site.ts`. O11 (ein Gate für alles): unverändert, ein V10-Gate steuert Fassung und Konfigurator.

## 10. Umbau nach Lars' Vorlage (22.12.2026)

- **Stand:** Webseite #126, Head `7fdcf6c`. CI und Lighthouse grün, ohne Re-run. Bilder in `bilder-3-4/` (6 Schritte je Breite).
- **Übernommen aus der Vorlage:** Aufbau und Ablauf in 3 Schritten (Zustand → Leistungen → Übersicht). Design der echten Webseite, Preise V10.

### Warum so

- **Kontaktformular in der Übersicht:** wie in der Vorlage. Ein Schritt weniger.
- **Keine Einzelleistungen und kein „Nur innen“:** V10 kennt dafür keine Preise. Pakete sind immer innen und außen.
- **Lack ohne „Unsicher“, keine Felgen-Zeile:** V10 hat dafür keine Stufe.
- **Kein Foto-Upload:** Testanfragen tragen keine Uploads.
- **Keine Partnerleistungen, Gutscheine, Sandbox oder Editor:** Lars' Vorgabe. Bearbeiten gehört ins Panel (Etappe 6, #120).
- **Luxus als Schalter:** Luxus ist eine eigene Klasse und gilt für jeden Aufbau. Der Preis kommt nach Prüfung.
- **Zustands-Extras zählen schon vor der Paketwahl:** wie in der Vorlage.
- **Loßburg ohne Straße:** Die Adresse ist auf der Webseite nicht belegt.

### CI-Befunde am alten Head `2a92db6`, mit Beleg

| Prüfung | Befund | Ursache | Lösung |
|---|---|---|---|
| verify | `FEHLER … erwartet ab 259 €, angezeigt 259 €` | Die Bilderstrecke lief ohne Neuladen. Classic aus dem Kontrollbeispiel davor blieb gewählt. | Das Prüfskript lädt vor der Bilderstrecke neu (`7fdcf6c`). Modell und Schwellen bleiben unverändert. |
| Lighthouse Audit | `LighthouseError: NO_FCP` | Der Lauf misst die Live-Seite `https://white-gloss.de/`, nicht den PR-Code. Die Seite antwortete nicht rechtzeitig. Danach war sie per curl erreichbar (200). | Auf dem neuen Head grün. |
| cross-browser | Firefox `page.goto: Timeout 15000ms … networkidle` auf der Startseite | Wackelnder Test, unabhängig vom Konfigurator. | Auf dem neuen Head grün. |

### Offene Punkte

- **O-V1:** Fotos je Bereich und Paket aus der Panel-Fassung. Den Editor gibt es in #120. Die Webseite liest noch nur das Preismodell.
- **O-V2:** Die Kartentexte stehen im Webseiten-Code. Grok prüft sie.
- **O-V3:** Die Straße in Loßburg muss bestätigt werden.
- **O-V4:** Einzel- und Partnerleistungen gibt es nur, wenn Lars dafür V10-Preise festlegt.
