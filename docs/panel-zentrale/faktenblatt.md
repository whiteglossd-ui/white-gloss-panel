# White-Gloss Faktenblatt (kanonisch)

Status: **Stand 21.12.2026, Antworten von Lars zu F1–F12 eingearbeitet.** Offene Punkte stehen in Abschnitt 6.
Gilt für Claude, Codex und Muse gleichermaßen. Alle Beträge sind später im Panel änderbar (Entscheidung Lars).

**Quellenhierarchie:** Lars' Entscheidung > dieses Faktenblatt > Live-System > Code >
alte Dokumente > eigenes Wissen. Widerspruch gefunden? Melden, nicht still entscheiden.

Spalte „Status“:
- **Entscheidung** = von Lars festgelegt (Master-Prompt 21.12.2026), noch nicht live.
- **Live** = am 21.12.2026 00:18 UTC auf white-gloss.de gelesen.
- **Code** = im Repository belegt, Datei angegeben.
- **Offen** = ungeklärt. Nicht verwenden, nicht raten.

---

## 1. Unternehmen

| Fakt | Wert | Status / Quelle |
| --- | --- | --- |
| Name | White-Gloss Detailing | Code `glanz-buchung-meister/src/data/site.ts` |
| Slogan | „No Compromise. Only Results.“ (Singular, exakt) | Entscheidung; Live-Text 3× Singular |
| Werkstatt, Büro, Annahme | Arnistal 27, Horb am Neckar | Code `site.ts` |
| Werkstatt Loßburg | Hauptstraße 45, 72290 Loßburg, **ab 01.01.2027** | Code `docs/lossburg-standort-2026-11-28.md`, `src/data/home-location.ts` |
| Telefon | 0152 33540284 | Code `site.ts` |
| E-Mail öffentlich | info@white-gloss.de | Code `site.ts` |
| E-Mail Benachrichtigungen | Anfrage@white-gloss.de | `CLAUDE.md` (Webseite); PR #93 offen |
| Öffnungszeiten | Mo–Fr 09:00–17:00. Sa/So und an Feiertagen geschlossen. Telefonisch erreichbar. | Lars (über Muse, QA 21.12.2026); Mo–Fr auch im Code `src/data/workshop-hours.ts`. Termine außerhalb: **offen (O7), nicht behaupten.** |
| Feiertage | 24., 25., 26., 31.12.2026 und 01.01.2027 geschlossen, telefonisch erreichbar | Code `workshop-hours.ts` |
| Google-Bewertung | 4,9 von 5 · 22 Bewertungen | Live, 21.12.2026 00:19 UTC. Wert ändert sich, nur aus Live-Quelle anzeigen. |
| Logo | `White-Gloss-Logo-Auto-korrigiert-transparent.png`, 2258 × 1079, RGBA, SHA-256 `474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48` | **Verbindlich** (Lars, F11, 21.12.2026). Panel-PR #102, nicht gemergt. Geprüft 21.12.2026: Slogan „NO COMPROMISE. ONLY RESULTS.“ (Singular), Hintergrund transparent (Ecken Alpha 0). Halbtransparente Metallfläche hinter der Schrift: nur auf dunklem Grund verwenden. |

---

## 2. Preise V10

Alle Preise in Euro inkl. 19 % MwSt. **Freigabe Livegang: Lars, 22.12.2026** (Webseite und Panel gemeinsam).
V10 ist der eingebaute Stand in Webseite und Panel. Eine veröffentlichte Freigabe aus dem Editor geht vor.

### 2.1 Grundpreise (Kompaktklasse, Zustand leicht)

| Paket | Preis | Dauer leicht / mittel / stark |
| --- | --- | --- |
| Classic | 169 € | ca. 3 Std. / 4 Std. / 5 Std. |
| Signature | 379 € | ca. 6 Std. / 7–8 Std. / nach Prüfung |
| Ceramic | 899 € | ca. 2 Tage / 2–3 Tage / nach Prüfung |
| Leasingrückgabe | ab 349 € | Eigenes Paket bleibt (Lars, F7). **Eigener Datenwert, nicht an Signature gekoppelt.** Dauer: offen. |

**Zeiten erscheinen nirgends im Konfigurator** (Lars, 23.12.2026). Die Spalte „Dauer“ ist nur noch interne Planung.

**Seit dem V10-Livegang (F1 A):** Classic 149 € und Signature 349 € dürfen nirgends mehr als aktueller Preis erscheinen. In bestehenden Aufträgen und Rechnungen bleiben die damals vereinbarten Beträge.

### 2.2 Zustands-Aufschläge

| Bereich | mittel | stark | Faktor |
| --- | --- | --- | --- |
| Innen | +60 € | +140 € | **vor** Größenfaktor |
| Außen | +30 € | +80 € | ohne Faktor |
| Lack (nur Signature/Ceramic) | +75 € | +150 € | ohne Faktor |

**Formel:** (Grundpreis + Innenaufschlag) × Größenfaktor + Außenaufschlag + ggf. Lackaufschlag.

### 2.3 Größenfaktoren

| Klasse | Faktor |
| --- | --- |
| Kompakt | 1,00 |
| Mittelklasse, Limousine, SUV, Cabrio | 1,25 |
| Van, Transporter | 1,55 |
| Kleinwagen | 1,00 (Entscheidung Lars, 21.12.2026) |
| Luxus, Oldtimer | kein Preis, keine Dauer, nur persönliche Prüfung |

### 2.4 Innenreinigung einzeln

Wieder möglich (Lars, 23.12.2026): Im Konfigurator wählt der Kunde Innen und Außen einzeln. Innen mit Zustand stark kostet einzeln 229 €.
Innenreinigung 89 € ergibt mit dem Aufschlag für starken Zustand (+140 €) genau 229 €. Aufteilung der Bausteine: Abschnitt 2.5a.
Die Einzelseiten der Webseite bieten „nur innen“ weiterhin nicht als eigenes Paket an.
Höhere Stufe aus Innenraum und Sitzflecken zählt weiterhin nur einmal.

### 2.5 Extras (je Auto, ohne Faktor)

| Extra | Preise | Hinweis |
| --- | --- | --- |
| Tierhaare | 30 / 60 / 99 € | |
| Geruch | leicht 0 € · deutlich 50 € · stark 99 € | 3 Stufen (Entscheidung Lars, 21.12.2026). „Keiner“ = nicht gewählt. |
| Dachhimmel | leicht 0 € (inklusive) · Flecken 39 € · stark ab 79 € | Lars, 23.12.2026, 20:53 Uhr. 39 € und 79 € sind Vorschläge. „Stark“ nach Prüfung. |
| Lederpflege | 149 € | in Ceramic enthalten |
| Alcantara | ab 99 € | |
| Motorraum | ab 99 € | Baustein des Konfigurators (Lars, 23.12.2026) |
| Reparatur Leder / Textil | ab 139 € / ab 119 € | Richtwert nach Prüfung, nie in der Online-Summe (Lars, 23.12.2026) |
| Felgen bei Ceramic | ab 119 € | nur Demontage/Tiefenreinigung |
| Dreistufige Politur bei Ceramic | +250 € | |
| Polymer-Upgrade im Paket | +30 € | Nur **Classic und Signature** (enthalten Sprühschutz bzw. Wachs). Nicht Ceramic. Leasing: nicht genannt, vorerst nicht angeboten. (Lars, F8) |

Alcantara + Dachhimmel beide wählbar. Online-Summe = Höchstbetrag. Derselbe Arbeitsgang an
derselben Fläche nur einmal. Verbindlicher Preis nach Prüfung, Hinweis sichtbar.

### 2.5a Bausteine des Konfigurators

Grundlage: Lars, 23.12.2026, 19:03 bis 20:56 Uhr (Ortszeit). Erst der Zustand, daraus der Grundpreis, dann Ziel und Bausteine. Pakete
erscheinen im Konfigurator nicht, ihre Preise dienen nur zum Abgleich. Werte für Kompaktklasse in gutem Zustand, pflegbar unter
„Webseite & Preise“ → „Konfigurator“, dort auch die Abhängigkeiten.

| Baustein | Bereich | Preis | Stand |
| --- | --- | --- | --- |
| Innenreinigung | Innenraum | 89 € | bestätigt |
| Innenraum intensiv reinigen | Innenraum | 60 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Kunststoffpflege mit Farbauffrischung | Innenraum | 39 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Tierhaare entfernen | Innenraum | 30 / 60 / 99 € | bestätigt |
| Geruch entfernen | Innenraum | 0 / 50 / 99 € | bestätigt |
| Dachhimmel reinigen | Innenraum | 0 / 39 / ab 79 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Leder-Reinigung nach Größe | Innenraum | inklusive | steckt in der Innenreinigung |
| Leder-Pflege | Innenraum | ab 149 € | bestätigt |
| Leder-Farbauffrischung | Innenraum | ab 99 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Alcantara reinigen | Innenraum | ab 99 € | bestätigt |
| Außen normal | Außen | 39 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Außen intensiv | Außen | 89 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Felgen abnehmen und tief reinigen | Außen | ab 119 € | bestätigt |
| Kunststoff außen auffrischen | Außen | 39 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Politur 1 Gang mit Versiegelung | Lack | 129 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Lackkorrektur 2 Gänge mit Versiegelung | Lack | 249 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Sprühversiegelung | Schutz | 39 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Polymer-Versiegelung | Schutz | 69 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Keramik bis zu 1 Jahr | Schutz | ab 649 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Keramik bis zu 4 Jahre | Schutz | ab 899 € | Von Lars freigegeben (23.12.2026, 21:15 Uhr), im Panel änderbar |
| Scheiben versiegeln | Schutz | ab 99 € | bestätigt |
| Motorraum reinigen | Extras | ab 99 € | bestätigt |
| Leasingrückgabe vorbereiten | Extras | 171 € (ergibt sich aus dem Leasing-Preis 349 €) | bestätigt |
| Leder reparieren | Reparaturen | ab 139 € | Richtwert, nie in der Summe |
| Textil reparieren | Reparaturen | ab 119 € | Richtwert, nie in der Summe |
| Dellen entfernen | Partnerleistungen | eigener Preis des Partnerbetriebs | Partner, nie in der Summe |
| Autofolierung | Partnerleistungen | eigener Preis des Partnerbetriebs | Partner, nie in der Summe |
| Lackierarbeiten | Partnerleistungen | eigener Preis des Partnerbetriebs | Partner, nie in der Summe |
| Scheinwerfer prüfen | Partnerleistungen | eigener Preis des Partnerbetriebs | Partner, nie in der Summe |
| Smart Repair | Partnerleistungen | eigener Preis des Partnerbetriebs | Partner, nie in der Summe |

- **Größe:** Der Faktor gilt für jeden Baustein in der Summe. Zustandsaufschläge außen und Lack kommen danach dazu.
- **Außen:** „Außen intensiv“ ersetzt „Außen normal“. Politur (+129 €) und Lackkorrektur (+249 €) setzen „Außen intensiv“ voraus und bringen die Versiegelung mit.
- **Keramik:** Gesamtpreis mit Außenreinigung, Dekontamination, Lackdickenmessung, immer 2-Stufen-Politur, Entfettung und Auftrag. Ersetzt Politur und
  Versiegelung. Starker Lack: dritte Polierstufe als Zustandsaufschlag (+150 €), Richtwert. Standzeit nur als „bis zu“, immer mit „Keine Garantie“.
- **Innenraum bei Keramik (Lars, 24.12.2026, 0:13 Uhr):** In beiden Varianten ist die normale Innenreinigung dabei, mit Dachhimmel Standard und
  Leder-Reinigung nach Größe. Extra kosten Intensiv, Kunststoffpflege, Leder-Pflege, Leder-Farbauffrischung und Tierhaare. Der Zustand innen zählt wie überall.
- **Leder:** Reinigung nach Größe inklusive. Pflege und Farbauffrischung nur bei Ledersitzen, zusätzlich zur Reinigung.
- **Abgleich:** Innenreinigung + Außen normal + Sprühversiegelung = 167 € (Anker 169 €, gerundet gleich). Innen + Intensiv + Außen intensiv + Politur 1 Gang = 367 €
  (Anker 379 €, gerundet 369 €). Keramik und Leasing treffen 899 € und 349 € genau. Ab 10 % Lücke fragt der Veröffentlichen-Dialog nach.

Rechenmodul: `src/konfigurator-bausteine.mjs`, Byte für Byte gleich auf der Webseite.

### 2.6 Rundung und Anzeige

- Endpreis ohne Cent, auf die **nächstgelegene** Zahl mit Endziffer 9. Gleichstand nach oben.
  Beispiele: 653,75 → 649; 541,25 → 539.
- Anker exakt: 169, 349, 379, 899 €.
- Keine Centbeträge, keine internen Faktoren in der Kundenansicht.

### 2.7 Regeln

- „Stark“ immer mit: „Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.“
- Transporter + Ceramic + stark: kein Preis.
- Ceramic: mehrstufige Politur vor der Versiegelung inklusive. Lederpflege, Glas- und Felgenversiegelung enthalten. **Keine Garantiezeiten.** Einzige Ausnahme beim Wort Standzeit: die zwei Keramik-Bausteine (Abschnitt 2.5a).
- Leasing: **keine Garantie auf null Nachzahlung.**
- Keine Doppelberechnung.
- **Schutzwechsel mit Gutschrift:** Kunde zahlt nur die Differenz zum enthaltenen Schutz, nie beides. Das Polymer-Upgrade +30 € ist bereits dieser Differenzbetrag. (Lars, F8)
- Leasing hat keinen Lackaufschlag (Lack nur Signature/Ceramic, Kontrollbeispiel 9).

### 2.8 Kontrollbeispiele (müssen exakt stimmen)

| Fall | Preis |
| --- | --- |
| Kompakt leicht Classic | 169 € |
| Innen mittel Classic | 229 € |
| Außen mittel Classic | 199 € |
| SUV mittel (innen + außen) Signature, Lack mittel | 649 € |
| Kompakt leicht Ceramic | 899 € |
| Transporter Ceramic stark | kein Preis |
| Leasing Kompakt mittel | 439 € |
| Luxus / Oldtimer | kein Preis |

---

Mit einzelnen Bausteinen (Konfigurator, geprüft in `tests/konfigurator-bausteine.test.mjs`):

| Fall | Preis |
| --- | --- |
| Kompakt, guter Zustand, Innen und Außen | 169 € |
| Kompakt, nur Innen, Zustand stark | 229 € (Richtwert) |
| Kompakt, innen und außen stark, Tierhaare und Geruch stark | 589 € (Richtwert) |
| SUV, guter Zustand, Innen und Außen (Faktor 1,25) | 209 € |
| SUV, innen und außen mittel (Faktor 1,25) | 319 € |
| Transporter, guter Zustand, Innen und Außen (Faktor 1,55) | 259 € |
| Luxus | kein Preis, Rückruf nach Prüfung |
| Transporter, Keramik, Lack stark | kein Preis, Rückruf nach Prüfung |
| Kompakt, Bausteine wie signature | 379 € |
| Kompakt, Bausteine wie ceramic | 899 € |
| Kompakt, Bausteine wie leasing | 349 € |

## 3. Hol- und Bringservice

| Fakt | Wert | Status |
| --- | --- | --- |
| Kostenlos in | Horb am Neckar, Vöhringen, Sulz am Neckar, Schopfloch, Dornstetten, Empfingen, Freudenstadt, Loßburg, Alpirsbach | Entscheidung; Live und Webseiten-Code identisch (`site.ts:496–499`) |
| Weiter weg | Preis nach Entfernung ab Horb, kein Festpreis, kein „ab 20 km“-Aufschlag | Entscheidung Lars, 23.12.2026 |
| PLZ der 9 Orte | Horb 72160, Vöhringen 72189, Sulz 72172, Schopfloch 72296, Dornstetten 72280, Empfingen 72186, Freudenstadt 72250, Loßburg 72290, Alpirsbach 72275 | Öffentliche PLZ-Verzeichnisse (dastelefonbuch.de, suche-postleitzahl.org, statistikportal.de), geprüft 21.12.2026. **PLZ allein reicht nicht:** 72250 gilt laut Verzeichnis auch für Zuflucht (Bad Peterstal-Griesbach), 72160 laut meinestadt.de auch für einen Teil von Eutingen im Gäu. Der Ortsname muss passen. |
| Teilorte | Webseite nennt ausdrücklich: Sulz „Kernstadt und Teilorte“ (Fischingen, Glatt, Holzhausen), Freudenstadt „auch in den Stadtteilen“ (Wittlensweiler, Musbach, Grüntal, Kniebis). Weitere Teilorte nennt sie bei Empfingen, Vöhringen, Dornstetten, Schopfloch, Alpirsbach. | Webseiten-Code `site.ts`, `city-area-pages.ts`. Übrige Teilorte: **offen (O9).** |
| Mindestwert | 200 € Auftragswert für die **kostenlose Abholung** bei reinen Innenarbeiten | Entscheidung Lars, 21.12.2026 |
| Panel-Code | Neun Orte kostenlos, sonst Preis nach Entfernung von Hand | Seit 22.12.2026 gleich wie Webseite (`src/catalog.mjs`, `src/workshop-pricing.mjs`). km-Staffel und 30-€-Ausnahmen sind entfernt. |

---

## 4. Design-Entscheidungen

| Fakt | Wert | Status |
| --- | --- | --- |
| Chrome-Effekt auf Schrift | Live-Stand gilt: Schrift ohne Chrome, Chrome nur auf Buttons | Entscheidung Lars, 21.12.2026 |

## 5. Verbote

- Keine erfundenen Preise, Zeiten, Bewertungen, Garantien, Kundendaten oder Rechtsangaben.
- Keine Centbeträge und keine internen Faktoren in Kundenansichten.
- Keine Preise und Testfunktionen der Referenz-Vorschau übernehmen (Sandbox, Editor, TEST10, TEST50).
- Auf der öffentlichen Webseite kein Editor, keine Sandbox, kein Bearbeitungs-Login (Zielbild).
- Kein Logo nachbauen. Nur Lars' Originaldatei.
- Kein zweites Slogan-Element. Slogan-Schriftband unverändert.
- Keine Platzhalter oder fremden Motive. Nur Lars' Bilder.
- Webseite und Panel nie lokal hosten (`AGENTS.md` beider Repos).
- Keine echte Anfrage, Kundenmail, Rechnung oder Zahlung beim Testen.
- Nicht mergen ohne Lars. Merge auf `main` = automatischer Livegang in beiden Repos.
- Externe Plattformen (Google-Profil, Ads, Verzeichnisse) nie als „geändert“ melden. Nur Änderungsbericht.

---

## 6. Offene Punkte

| Nr. | Punkt | Bis zur Klärung |
| --- | --- | --- |
| O1 | Dauer Leasingrückgabe | keine Dauer anzeigen. **Vor dem Konfigurator mit Lars klären.** |
| O2 | Welche Zustandsstufe bestimmt die Dauer (höchste gewählte Stufe?) | Dauer-Werte nur als Daten. Die Preis-Engine gibt **keine** Dauer zurück. **Vor dem Konfigurator mit Lars klären.** |
| O3 | Ersatz für die ausgesetzten Kontrollbeispiele 6 und 7 | 8 Beispiele aktiv |
| O4 | Polymer bei Leasing | nicht anbieten |
| O5 | Chrome-Schrift: Plan „Maximaloptimierung“ sagt Chrome bei Schrift **und** Buttons, Antwort F9 sagt Live-Stand (Schrift ohne Chrome) | F9 gilt (jüngere, ausdrückliche Antwort). Lars bestätigt. |
| O6 | Weitere Schutz-Arten außer Polymer für den Schutzwechsel | nur Polymer abbilden |
| O7 | Termine oder Hol-/Bringservice außerhalb der Öffnungszeiten (abends, Wochenende) | **Nicht behaupten.** Die frühere Zeile „nach Absprache auch außerhalb“ war unbestätigt (QA Muse) und ist gestrichen. **Widerspruch live:** white-gloss.de und /abholservice sagen am 21.12.2026 04:59 UTC „nach vorheriger Absprache … auch außerhalb der Werkstattzeiten und am Wochenende möglich“ (Code `glanz-buchung-meister/src/data/workshop-hours.ts`). Webseite unverändert, Lars entscheidet. Der Panel-Faktenwächter lehnt solche Sätze ab. |
| O8 | Welche Pakete als „ab“-Preis erscheinen. Plan „Gesamtplan“ nennt Ceramic „ab 899 €“, Faktenblatt nennt 899 € fest. | Nur Leasing „ab 349 €“ (Daten `listed_as_from`). Ceramic 899 € ohne „ab“. Vor dem Konfigurator klären. |
| O9 | Gilt die kostenlose Abholung in **allen** Teilorten der 9 Gemeinden? | Hauptort und auf der Webseite genannte Teilorte: kostenlos. Übrige amtliche Teilorte (z. B. Horb, Loßburg): **nach Prüfung**, nie automatisch kostenlos. |
| O10 | Fotos von Kundenfahrzeugen: Kennzeichen und Personen unkenntlich machen? Einwilligung nötig? | Mediathek nimmt nur eigene Bilder mit Alt-Text und entfernt EXIF/GPS. Kennzeichen und Gesichter erkennt sie **nicht**. Bis zur Klärung: Lars prüft jedes Bild vor der Freigabe. |
| O11 | Sollen Inhalte (Texte, FAQ, Bilder) vor dem V10-Preis-Livegang live gehen dürfen? | Nein. Eine Freigabe enthält Preise, Abholung und Inhalte; es gibt ein Gate (V10). Ein eigenes Inhalte-Gate nur auf Lars' Wunsch. |
| O12 | Darf die ChatGPT-Verbindung (MCP) Entwürfe im Datenkern anlegen und ändern? | Nein. Die heutige Verbindung hat nur `panel:read`. Die Datenkern-Werkzeuge (Etappe 2C) sind nicht in `/mcp` eingebunden. Schreiben bräuchte den eigenen Scope `panel:datenkern.entwurf` und eine neue Zustimmung. Veröffentlichen und Löschen gibt es in den KI-Werkzeugen nicht; sie geben keine Kundendaten aus. |
| O13 | Handy-Leiste auf Start · Kalender · Aufträge · Postfach · Mehr umstellen? Heute: Start · E-Mail (nur mit eigener Panel-Anmeldung) · Nachrichten · Aufträge · Mehr. | **Entschieden (Lars, 20.12.2026):** Start · Kalender · Aufträge · Postfach · Mehr. Als Entwurf gebaut in 2E-6 ([Abnahmebericht](2026-12-21-etappe-2e-6-abnahme.md)), Browser-Test 390/1366 px. Live erst mit Lars' „Live gehen“; die Leiste hängt nicht am Schalter (D144). |

Fragen und Antworten: [Bericht Etappe 0, Abschnitt 11](2026-12-21-etappe-0-bericht.md#11-offene-fragen-an-lars).
