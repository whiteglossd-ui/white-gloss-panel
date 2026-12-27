# White-Gloss Faktenblatt (kanonisch)

Status: **Stand 24.12.2026. Preise und Pakete (Abschnitt 2) nach Lars, 24.12.2026, 01:54 bis 02:12 Uhr; übrige Punkte nach F1–F12 vom 21.12.2026.** Offene Punkte stehen in Abschnitt 6.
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

### 2.1 Pakete (Kompakt, Zustand leicht)

| Paket | Preis | Standzeit / Garantie |
| --- | --- | --- |
| Classic | 169 € | keine Angabe |
| Signature | 379 € | keine Angabe |
| Ceramic | 599 € | Standzeit bis zu 1 Jahr, keine Garantie |
| Ceramic High End | 1.199 € | Standzeit 3 bis 4 Jahre, 3 Jahre Garantie auf die Schutzleistung mit jährlicher Kontrolle |

- **Leasingrückgabe ist kein eigenes Paket mehr** (Lars, 24.12.2026, 02:12 Uhr). Empfohlen wird Signature ab 379 €. 349 € entfällt überall. Die Seite `/leistungen/leasingrueckgabe` bleibt.
- Reihenfolge immer Classic, Signature, Ceramic, Ceramic High End. Ein kleineres Paket ist nie teurer als das nächstgrößere; das Panel warnt sonst.
- **Zeiten erscheinen nirgends im Konfigurator** (Lars, 23.12.2026).
- Frühere Preise (149, 349, 649, 899 €) dürfen nirgends als aktueller Paketpreis stehen. Bestehende Aufträge und Rechnungen behalten ihre Beträge.

### 2.2 Zustands-Aufschläge je Paket

Fester Betrag, ohne Größenfaktor. „Im Paket“ = kostet nichts extra. Innen zählt die höhere Stufe aus Innenraum und Sitzen, nur einmal.

| Bereich | Classic | Signature | Ceramic | High End |
| --- | --- | --- | --- | --- |
| Innen mittel / stark | +60 / +140 € | im Paket / +60 € | +60 / +140 € | im Paket |
| Außen mittel / stark | +30 / +80 € | im Paket / +50 € | im Paket | im Paket |
| Lack mittel / stark | keine Politur | im Paket / +70 € | im Paket / +70 € | im Paket |

**Formel:** Grundpreis × Größenfaktor + Aufschläge des Pakets + Zusätze, die nicht enthalten sind. Danach Rundung (2.6).

### 2.3 Größenfaktoren

Nur auf den Grundpreis des Pakets. Lars kann im Panel je Paket und Klasse einen eigenen Preis eintragen, der dann statt des Faktors gilt. Heute ist keiner eingetragen.

| Klasse | Faktor |
| --- | --- |
| Kompakt (auch Kleinwagen) | 1,00 |
| SUV-Limousine (Mittelklasse, Kombi, Limousine, SUV, Cabrio) | 1,25 |
| Van-Transporter (auch VW Touran und Caddy) | 1,55 |
| Luxus, Oldtimer | kein Preis, nur persönliche Begutachtung |

### 2.4 Express

Nur bei normalem Zustand, spontan bei freier Lücke, per WhatsApp, der Kunde bringt das Auto. Keine Termingarantie, kein Hol- und Bringservice.
Ohne Shampoonieren, Flecken, Tierhaare, Geruch, Politur und Versiegelung.

| Leistung | Kompakt | SUV-Limousine | Van-Transporter |
| --- | --- | --- | --- |
| Außen waschen | 39 € | 49 € | 59 € |
| Innen-Schnellreinigung | 49 € | 59 € | 69 € |
| Express komplett | 79 € | 99 € | 119 € |

### 2.5 Zusätze (je Auto, ohne Faktor)

Geringe Verschmutzung kostet nichts und erscheint nicht als Zusatz (Lars, 24.12.2026, 08:52 Uhr), in der Tabelle „–“. Erst ab der
nächsten Stufe steht der Zusatz mit Grund da. Trägt Lars im Panel für die Stufe einen Betrag über 0 € ein, erscheint sie wieder.

| Zusatz | Preis | Enthalten in |
| --- | --- | --- |
| Tierhaare leicht / mittel / stark | – / 60 / 100 € | High End |
| Geruch leicht / deutlich / stark | – / 50 / 100 € | High End |
| Dachhimmel Standard / leicht / Flecken / stark | – / – / 80 / ab 140 € | High End |
| Tierhaare, Geruch und Dachhimmel zusammen | höchstens 190 € | |
| Lederpflege | ab 150 € | High End |
| Leder-Farbauffrischung | ab 100 € | |
| Alcantara | ab 100 € | High End |
| Kunststoffpflege | 40 € | Signature, High End |
| Räder abnehmen, Felgen reinigen und versiegeln | ab 120 € | High End |
| Glasversiegelung Frontscheibe / alle Scheiben | 60 / 130 € | High End |
| Motorraumreinigung | ab 100 € | High End |
| Klavierlack innen polieren | Preis nach Prüfung | High End |
| Cabrioverdeck reinigen | ab 100 € | High End |
| Cabrioverdeck imprägnieren | ab 180 € | |
| Leder- / Textilreparatur | ab 140 / ab 120 € | nie, Richtwert nach Prüfung |

Nur im Panel, nicht im Konfigurator: dreistufige Politur bei Ceramic (+250 €) und Polymer-Upgrade bei Classic und Signature (+30 €, Lars F8).

Partnerleistungen (Dellen, Hagelschaden, Folierung, Lackierung, Smart Repair, Scheinwerfer) immer auf Anfrage, nie in der Summe.
Den Ratgeber mit einzelnen Bausteinen (23.12.2026) gibt es nicht mehr. Die alten Werte bleiben in der Datenbank, sie wirken nirgends.

### 2.6 Rundung und Anzeige

- Endpreis ohne Cent, auf die **nächstgelegene** Zahl mit Endziffer 9, Gleichstand nach oben. Die Rundung gilt für die ganze Summe, auch mit Zusätzen.
- Zusätze in runden Zehnern. Preis auf der Karte = Preis in der Preisbox. Keine Rundungszeile.
- Keine internen Faktoren in der Kundenansicht.

### 2.7 Regeln

- „Stark“ ist ein Richtwert, verbindlich nach der Prüfung. Der Preis gilt, wenn die Angaben zum Zustand stimmen.
- Persönliche Begutachtung statt Preis: Oldtimer, Luxus, katastrophaler Zustand, Van-Transporter mit Ceramic oder High End nur bei starkem Zustand. Bei leicht und mittel gilt dort der Festpreis.
- Begutachtung ab rund 100.000 € Neupreis (Lars, 25.12.2026, 19:24 Uhr), im Panel einstellbar. Darunter gilt der Preis der Fahrzeugklasse, auch für Sportwagen. Ausnahmen: Oldtimer, Luxusmarken und Modelle, die Lars im Panel auf „Begutachtung“ stellt (zum Beispiel Porsche 911). Die Grenze ist ein Geldbetrag in Euro, der Kilometerstand spielt keine Rolle.
- Größe und Klasse ergeben sich aus Marke, Modell und Baujahr. Es gibt keine Klassenfrage. Nur bei einem Auto, das nicht in der Liste steht, fragt der Konfigurator einmal nach der Fahrzeugart.
- Cabrio ist keine eigene Preisklasse. Es zählt die Größe des Autos (Mazda MX-5 = Kompakt), das Verdeck ist ein eigener Zusatz.
- VW Touran und VW Caddy zählen als Van (Lars, 24.12.2026, 17:06 Uhr).
- Tiefe Kratzer lassen sich nicht wegpolieren. Zu dünner Lack begrenzt die Politur.
- Lederpflege, Glas- und Felgenversiegelung sind in Ceramic **nicht** enthalten, nur in High End.
- **Garantie nur bei High End:** 3 Jahre auf die Schutzleistung, mit jährlicher Kontrolle und Pflege bei White-Gloss. Sonst keine Garantieaussage.
- Leasing: **keine Garantie auf null Nachzahlung.**
- Keine Doppelberechnung: Was im Paket steckt, kostet nie noch einmal.
- Hol- und Bringservice erst ab Signature (Abschnitt 3).
- Alles davon ist im Panel änderbar und wirkt erst nach „Veröffentlichen“. Fest bleiben nur die Zustandsfragen selbst, weil die Rechnung an ihnen hängt.

### 2.8 Kontrollpreise (müssen exakt stimmen)

Alle Bereiche auf derselben Stufe, ohne Zusätze. Geprüft in `tests/price-engine-v10.test.mjs`.

| Fahrzeug, Zustand | Classic | Signature | Ceramic | High End |
| --- | --- | --- | --- | --- |
| Kompakt leicht | 169 € | 379 € | 599 € | 1.199 € |
| Kompakt mittel | 259 € | 379 € | 659 € | 1.199 € |
| Kompakt stark, mit Tierhaaren, Geruch und Dachhimmel | 579 € | 749 € | 999 € | 1.199 € |
| SUV-Limousine leicht | 209 € | 469 € | 749 € | 1.499 € |
| SUV-Limousine mittel | 299 € | 469 € | 809 € | 1.499 € |
| SUV-Limousine stark, mit Tierhaaren, Geruch und Dachhimmel | 619 € | 839 € | 1.149 € | 1.499 € |
| Van-Transporter leicht | 259 € | 589 € | 929 € | 1.859 € |
| Van-Transporter mittel | 349 € | 589 € | 989 € | 1.859 € |
| Van-Transporter stark, mit Tierhaaren, Geruch und Dachhimmel | 669 € | 959 € | Begutachtung | Begutachtung |

---

## 3. Hol- und Bringservice

| Fakt | Wert | Status |
| --- | --- | --- |
| Ab welchem Paket | Signature, Ceramic und High End. Classic und Express bringt der Kunde. | Entscheidung Lars, 24.12.2026, 02:11 Uhr. Im Panel änderbar. |
| Texte zur Abholung | „kostenlos“ nur zusammen mit „ab Signature“, nicht neben „ab 169 €“ | Lars, 24.12.2026, 12:03 Uhr. Webseite PR #149, vorbelegte Panel-Texte angeglichen, Test `tests/webseite-startbestand.test.mjs`. |
| Kostenlos in | Horb am Neckar, Vöhringen, Sulz am Neckar, Schopfloch, Dornstetten, Empfingen, Freudenstadt, Loßburg, Alpirsbach; seit 26.12.2026 auch Bad Rippoldsau-Schapbach, Baiersbronn, Eutingen im Gäu, Glatten, Grömbach, Pfalzgrafenweiler, Seewald, Waldachtal, Wörnersberg | Entscheidung Lars, 26.12.2026. Webseite PR #161 (`site.ts`, `FREE_PICKUP`), Panel `PICKUP_PLACES` |
| Weiter weg | Preis nach Entfernung ab Horb, kein Festpreis, kein „ab 20 km“-Aufschlag | Entscheidung Lars, 23.12.2026 |
| PLZ der 18 Orte | Horb 72160, Vöhringen 72189, Sulz 72172, Schopfloch 72296, Dornstetten 72280, Empfingen 72186, Freudenstadt 72250, Loßburg 72290, Alpirsbach 72275, Bad Rippoldsau-Schapbach 77776, Baiersbronn 72270, Eutingen im Gäu 72184, Glatten 72293, Grömbach 72294, Pfalzgrafenweiler 72285, Seewald 72297, Waldachtal 72178, Wörnersberg 72299 | Öffentliche PLZ-Verzeichnisse (dastelefonbuch.de, suche-postleitzahl.org, statistikportal.de), geprüft 21.12.2026. **PLZ allein reicht nicht:** 72250 gilt laut Verzeichnis auch für Zuflucht (Bad Peterstal-Griesbach), 72160 laut meinestadt.de auch für einen Teil von Eutingen im Gäu. Der Ortsname muss passen. |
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
| O1 | Dauer Leasingrückgabe | Erledigt (24.12.2026): kein eigenes Paket mehr, keine Zeiten im Konfigurator. |
| O2 | Welche Zustandsstufe bestimmt die Dauer (höchste gewählte Stufe?) | Dauer-Werte nur als Daten. Die Preis-Engine gibt **keine** Dauer zurück. **Vor dem Konfigurator mit Lars klären.** |
| O3 | Kontrollbeispiele | Erledigt (24.12.2026): vollständige Matrix in 2.8. |
| O4 | Polymer bei Leasing | Erledigt (24.12.2026): Leasing = Signature. |
| O5 | Chrome-Schrift: Plan „Maximaloptimierung“ sagt Chrome bei Schrift **und** Buttons, Antwort F9 sagt Live-Stand (Schrift ohne Chrome) | F9 gilt (jüngere, ausdrückliche Antwort). Lars bestätigt. |
| O6 | Weitere Schutz-Arten außer Polymer für den Schutzwechsel | nur Polymer abbilden |
| O7 | Termine oder Hol-/Bringservice außerhalb der Öffnungszeiten (abends, Wochenende) | **Nicht behaupten.** Die frühere Zeile „nach Absprache auch außerhalb“ war unbestätigt (QA Muse) und ist gestrichen. **Widerspruch live:** white-gloss.de und /abholservice sagen am 21.12.2026 04:59 UTC „nach vorheriger Absprache … auch außerhalb der Werkstattzeiten und am Wochenende möglich“ (Code `glanz-buchung-meister/src/data/workshop-hours.ts`). Webseite unverändert, Lars entscheidet. Der Panel-Faktenwächter lehnt solche Sätze ab. |
| O8 | Welche Pakete als „ab“-Preis erscheinen | Kein Paket trägt `listed_as_from`. „ab“ steht nur auf Seiten ohne Zustandsangabe. |
| O9 | Gilt die kostenlose Abholung in **allen** Teilorten der 9 Gemeinden? | Hauptort und auf der Webseite genannte Teilorte: kostenlos. Übrige amtliche Teilorte (z. B. Horb, Loßburg): **nach Prüfung**, nie automatisch kostenlos. |
| O10 | Fotos von Kundenfahrzeugen: Kennzeichen und Personen unkenntlich machen? Einwilligung nötig? | Mediathek nimmt nur eigene Bilder mit Alt-Text und entfernt EXIF/GPS. Kennzeichen und Gesichter erkennt sie **nicht**. Bis zur Klärung: Lars prüft jedes Bild vor der Freigabe. |
| O11 | Sollen Inhalte (Texte, FAQ, Bilder) vor dem V10-Preis-Livegang live gehen dürfen? | Nein. Eine Freigabe enthält Preise, Abholung und Inhalte; es gibt ein Gate (V10). Ein eigenes Inhalte-Gate nur auf Lars' Wunsch. |
| O12 | Darf die ChatGPT-Verbindung (MCP) Entwürfe im Datenkern anlegen und ändern? | Nein. Die heutige Verbindung hat nur `panel:read`. Die Datenkern-Werkzeuge (Etappe 2C) sind nicht in `/mcp` eingebunden. Schreiben bräuchte den eigenen Scope `panel:datenkern.entwurf` und eine neue Zustimmung. Veröffentlichen und Löschen gibt es in den KI-Werkzeugen nicht; sie geben keine Kundendaten aus. |
| O13 | Handy-Leiste auf Start · Kalender · Aufträge · Postfach · Mehr umstellen? Heute: Start · E-Mail (nur mit eigener Panel-Anmeldung) · Nachrichten · Aufträge · Mehr. | **Entschieden (Lars, 20.12.2026):** Start · Kalender · Aufträge · Postfach · Mehr. Als Entwurf gebaut in 2E-6 ([Abnahmebericht](2026-12-21-etappe-2e-6-abnahme.md)), Browser-Test 390/1366 px. Live erst mit Lars' „Live gehen“; die Leiste hängt nicht am Schalter (D144). |

Fragen und Antworten: [Bericht Etappe 0, Abschnitt 11](2026-12-21-etappe-0-bericht.md#11-offene-fragen-an-lars).
