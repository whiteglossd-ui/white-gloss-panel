# Abnahmebericht Korrektur-Etappe 2K (QA Muse zu #104–#107)

Stand 21.12.2026. Branch `claude/etappe-2k-korrekturen`, Draft-PR #108 gestapelt auf #107 (Stapel nicht umgeschrieben).
Auftrag: die 7 Befunde aus der QA und der Gegenprüfung (Muse statt Antigravity) beheben. Zuerst Tests mit genau
den Gegenproben (rot), dann die Fixes. Kein Merge, kein Livegang, 2E nicht begonnen, Handy-Leiste (O13) nicht angefasst.

## 1. Ergebnis in Kürze

- **Alle 21 Gegenproben aus der QA** liefen im alten Stand durch (Lücke belegt) und werden jetzt abgelehnt (Abschnitt 3).
- **Neuer Grundsatz „nie still“:** Weicht ein Stand vom Faktenblatt ab, braucht Veröffentlichen eine Bestätigung je
  Abweichung durch Lars. Das gilt für Wochenende oder Feiertag offen, Mo–Fr außerhalb 09–17 Uhr, einen kostenlosen Ort
  außerhalb der 9 Orte und einen Paketpreis-Sprung über 20 %. Die Bestätigung steht danach in der Freigabe und im Protokoll.
- **KI und Mitarbeiter** können Abweichungen bei Öffnungszeiten oder Abholung gar nicht anlegen (403, auch nicht als Entwurf).
- **22 Gegenproben am Code:** Jede Schutzstelle wurde einzeln ausgebaut. Danach wurde jedes Mal ein Test rot (22/22).
- **Fehlalarme:** 351 echte Texte der Webseite gegen den alten und den neuen Faktenwächter geprüft. Beide markieren dieselben
  10 Texte (Preis-Platzhalter im Text und einmal „Garantiebedingungen“). Es gibt also keinen neuen Fehlalarm.

## 2. Befunde und Korrekturen

| Nr. | Befund (Muse) | Korrektur | Test |
| --- | --- | --- | --- |
| 1 HOCH #105 | Strukturierte Öffnungszeiten: Sa/So offen ließ sich still speichern und veröffentlichen | `openingHoursDeviations`: Sa/So offen, Feiertag offen, Mo–Fr vor 09:00 oder nach 17:00 = Abweichung. KI/Mitarbeiter: 403. Lars: speichern ja, veröffentlichen nur mit Bestätigung je Abweichung. Pauschale oder veraltete Bestätigung → 409. | `datenkern-korrekturen` 1, API-Test |
| 2 MITTEL #105 | Faktenwächter umgehbar (13 Sätze) | Verneinung nur im selben Teilsatz. Floskeln („keine Frage“, „kein Problem“, „nicht nur“) verneinen nicht. „Sa & So“, „Mo–Sa“, „täglich“, „7 Tage“ werden ausgeschrieben. Neu erkannt: Zahlwörter, „169,-“, „EUR169“, „Kilometer“, „Fünf Sterne“, „zugesichert“, Haltbarkeit in Jahren und „No-Compromise“. | `datenkern-korrekturen` 2 (29 abgelehnt, 16 erlaubt) |
| 3 MITTEL #104 | Paketpreis 0/1 € gültig, ergibt 9 € Kundenpreis | Untergrenze 50 € je Paket (Tippfehlerschutz), auch in `quoteV10`. Sprung über 20 % gegenüber der letzten Freigabe = Abweichung mit Bestätigung, auch bei Rückgängig. Extras und Aufschläge dürfen 0 € bleiben (Geruch leicht). | `datenkern-korrekturen` 3 |
| 4 MITTEL #104 | „Stuttgart, kostenlos“ gültig | `pickupDeviations`: kostenlos außerhalb der 9 Orte, neue bestätigte Teilorte (O9) oder neue PLZ bei den 9 Orten = Abweichung. KI/Mitarbeiter: 403. | `datenkern-korrekturen` 4 |
| 5 MITTEL #107 | Dialog zeigt nur Zähler | `releaseDiff` liefert je Eintrag die Felder mit Alt- und Neu-Wert. Der Dialog zeigt sie als „Grundpreis (€): 169 → 99“. Preise, Orte, Abholregeln und Öffnungszeiten sind farbig hervorgehoben („Wichtig“). Jede Abweichung muss Lars einzeln anhaken, vorher bleibt „Veröffentlichen“ gesperrt. Die Übersicht zeigt Abweichungen schon vor dem Dialog. | `datenkern-ui` „releaseDiff …“, „Korrektur 5 …“ |
| 6 NIEDRIG #105 | PNG ohne IDAT oder mit CRC 0 angenommen; „alle Metadaten entfernt“ zu absolut | PNG: CRC jedes Chunks, IDAT Pflicht, IHDR genau 13 Byte, IEND leer. JPEG: Bilddaten nach dem Scan-Start Pflicht. JFIF-/JFXX-Vorschaubild wird entfernt. Das Farbprofil bleibt bewusst und wird genannt (`kept`, Meldung „Erhalten: Farbprofil“). | `datenkern-korrekturen` 6, `mediathek` |
| 7 NIEDRIG #106 | Medien-Entwürfe per KI/Mitarbeiter änderbar | Ausgeschlossen: Engine 403, Datenbank-Trigger, MCP bietet `dk_media` nicht zum Ändern an, kein „Bearbeiten“ in der Oberfläche. | `datenkern-korrekturen` 7, `datenkern-ui` „Korrektur 7 …“ |

Neue Schnittstellen (alle noch nicht verdrahtet):

- `GET /api/datenkern/abweichungen` (optional `?freigabe=N`) – nur Betreiber.
- `POST /veroeffentlichen` und `POST /rueckgaengig` nehmen `bestaetigt: [Kennungen]` an.
- `dk_releases.confirmed_json` hält die bestätigten Abweichungen mit Text. Das Protokoll enthält sie ebenfalls.

## 3. Gegenproben aus der QA (gleiche Eingaben, alter und neuer Stand)

| Gegenprobe | Stand 83f1ab7 (#107) | Stand 2K |
| --- | --- | --- |
| Samstag offen 09–13, veröffentlichen | angenommen, Freigabe 1 | abgelehnt (409 „Bestätigung fehlt: Samstag steht auf geöffnet …“) |
| „Termine am Samstag sind möglich, keine Frage.“ | angenommen | abgelehnt |
| „Nicht nur Montag bis Freitag, auch Samstag Termine möglich.“ | angenommen | abgelehnt |
| „Sa & So geöffnet“ | angenommen | abgelehnt |
| „Täglich Termine möglich.“ | angenommen | abgelehnt |
| „Ohne jede Nachzahlung“ | angenommen | abgelehnt |
| „Nachzahlung: null.“ | angenommen | abgelehnt |
| „hundertneunundsechzig Euro“ | angenommen | abgelehnt |
| „169,-“ | angenommen | abgelehnt |
| „EUR169“ | angenommen | abgelehnt |
| „60 Kilometer“ | angenommen | abgelehnt |
| „Fünf Sterne“ | angenommen | abgelehnt |
| „5 Jahre Haltbarkeit zugesichert“ | angenommen | abgelehnt |
| „No-Compromise.“ | angenommen | abgelehnt |
| Paketpreis 0 € | angenommen, Kundenpreis 9 € | abgelehnt („mindestens 50 €“) |
| Paketpreis 1 € | angenommen, Kundenpreis 9 € | abgelehnt („mindestens 50 €“) |
| „Stuttgart, kostenlos“, veröffentlichen | angenommen, Freigabe 1 | abgelehnt (409 „… gehört aber nicht zu den 9 kostenlosen Orten“) |
| PNG ohne IDAT, CRC 0 | angenommen | abgelehnt („beschädigt“) |
| PNG mit IDAT, CRC 0 | angenommen | abgelehnt („beschädigt“) |
| Mitarbeiter ändert Foto-Entwurf | angenommen | abgelehnt (403 „Fotos ändert nur Lars“) |
| MCP bietet `dk_media` zum Ändern an | ja | nein |

Echte Verneinungen gehen weiter durch, zum Beispiel „Wochenendtermine bieten wir nicht an.“,
„Am Wochenende und an Feiertagen geschlossen.“, „Termine am Samstag sind nicht möglich.“ und
„Leasingrückgabe: keine Garantie, dass keine Nachzahlung anfällt.“

### Gegenproben am Code (Schutzstelle ausbauen, Test muss rot werden)

22/22 rot:

- **Öffnungszeiten (1):**
  - Abweichung ausgebaut
  - KI-Sperre ausgebaut
  - Bestätigungspflicht ausgebaut
  - Pauschal-Bestätigung erlaubt
- **Faktenwächter (2):**
  - Verneinung wieder satzweit
  - Floskel zählt als Verneinung
  - Abkürzungen nicht ausgeschrieben
  - Zahlwort-Preis ausgebaut
  - Haltbarkeit in Jahren ausgebaut
- **Paketpreis (3):**
  - Untergrenze ausgebaut
  - Preissprung-Bestätigung ausgebaut
- **Abholung (4):** Abweichung ausgebaut
- **Dialog (5):**
  - nur Zähler
  - Hervorhebung ausgebaut
  - Häkchen-Sperre ausgebaut
- **Bildparser (6):**
  - CRC-Prüfung ausgebaut
  - IDAT-Pflicht ausgebaut
  - JFIF-Vorschaubild bleibt
- **Fotos (7):**
  - Engine-Sperre ausgebaut
  - Trigger-Sperre ausgebaut
  - MCP bietet Fotos an
  - Bearbeiten-Knopf für Mitarbeiter

Im ersten Lauf blieben 2 von 22 grün:

- **Testlücke:** Der Fall „Floskel ohne Komma“ war nicht getestet. Zwei Sätze sind jetzt ergänzt: „Termine am Samstag sind kein Problem.“ und „Nicht nur werktags auch samstags Termine möglich.“
- **Fehler in der Gegenprobe selbst:** Die MCP-Mutation war falsch gebaut und ist korrigiert.

Danach waren 22/22 rot.

## 4. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D55 | **Bestätigungspflicht statt stiller Speicherung.** Abweichungen gibt es bei Öffnungszeiten und Abholung (gegen das Faktenblatt) und bei Paketpreisen (gegen die letzte Freigabe). Veröffentlichen und Rückgängig gehen nur, wenn die Bestätigung genau diese Abweichungen nennt. Fehlt eine, ist eine zu viel oder ist die Bestätigung veraltet, gibt es 409. Ersetzt D16 (2B). | Muse: „Lars-Override nur mit ausdrücklicher Bestätigung, nicht still“. Eine Pauschal-Bestätigung wäre wieder blind. |
| D56 | **KI und Mitarbeiter:** Abweichungen bei Öffnungszeiten oder Abholung → 403, auch als Entwurf. Preis-Abweichungen dürfen sie als Entwurf vorschlagen. | Muse: Zeiten „hart“. Ein Preisvorschlag ist ein normaler Entwurf (z. B. der bestehende Test „KI schlägt Paket Gold vor“). Lars bestätigt ihn beim Veröffentlichen mit Wertediff. |
| D57 | **Weniger ist erlaubt:** Geschlossen oder kürzer als 09–17 Uhr ist keine Abweichung. Eine dauerhafte Änderung (z. B. Wochenende nach O7) geht nur per Code-PR an `WORKSHOP_HOURS` und Faktenblatt. Bis dahin muss Lars bei jedem Veröffentlichen neu bestätigen. | Der Wächter schützt vor Mehr-Behauptungen. Das Faktenblatt bleibt die eine Quelle. |
| D58 | **Paket-Untergrenze 50 €** (Tippfehlerschutz, kein Geschäftswert, wie Faktor 50–300 %). **Preissprung über 20 %** oder neues Paket → Bestätigung. Ohne frühere Freigabe wird gegen die V10-Werte des Faktenblatts verglichen. | Keine erfundenen Preise. Der 9-€-Fall ist unmöglich, normale Preispflege (+5 %) bleibt ohne Häkchen. |
| D59 | **Abholung: Maßstab sind die 9 Orte im Code** (`PICKUP_PLACES`, Faktenblatt 3). Abweichung ist ein Ort außerhalb, der kostenlos steht, sowie neue bestätigte Teilorte (O9) oder neue PLZ bei den 9 Orten. | Sonst ließe sich „Stuttgart“ als Schreibweise von Horb eintragen und wäre kostenlos. |
| D60 | **Verneinung nur im selben Teilsatz.** Teilsätze trennen Komma, Semikolon, Doppelpunkt (nicht in Uhrzeiten), Gedankenstrich sowie „und“, „oder“, „aber“, „sondern“ usw. Muses Vorgabe „vor dem Verstoß“ ist als „im selben Teilsatz“ umgesetzt. | „Wochenendtermine bieten wir nicht an“ trägt die Verneinung hinter dem Nomen und muss durchgehen. |
| D61 | **Bilder:** Das Farbprofil (ICC/iCCP) bleibt bewusst und wird als „erhalten“ genannt. JFIF-/JFXX-Vorschaubilder werden entfernt. | Ohne Profil kippen die Farben (Lack!). Ein Vorschaubild kann das unbeschnittene Original zeigen. |
| D62 | **Fotos ändert nur Lars** (Engine, Trigger, MCP, Oberfläche). Ersetzt das 2B-Verhalten „KI darf Alt-Text im Entwurf verbessern“. | Upload ist Betreiber-Sache. KI-Schreiben bleibt aus (O12). Bei einer O12-Freigabe neu entscheiden. |
| D63 | **Kritisch hervorgehoben** sind Pakete, Fahrzeugklassen, Aufschläge, Extras, Kein-Online-Preis, Preis-Einstellungen, Orte, Abholregeln und Öffnungszeiten. Bei neuen und entfernten kritischen Einträgen zeigt der Dialog alle Felder. | Das sind die Werte, die Kunden direkt sehen oder zahlen. Der Dialog scrollt, die Knöpfe bleiben sichtbar. |

## 5. Grenzen (ehrlich)

- **Der Faktenwächter bleibt Mustererkennung.** Er ist strenger als vorher, versteht Sprache aber nicht. Ein Satz ohne Satzzeichen
  wie „Samstag Termine möglich nicht verpassen“ kann durchrutschen. Die Freigabe durch Lars bleibt das letzte Tor.
- **Die Bestätigung bindet an Kennungen** (z. B. `oeffnungszeiten:sa`), nicht an Werte. Ändert jemand zwischen dem Öffnen des
  Dialogs und dem Klick den Samstag, prüft der Server mit dem Stand zum Zeitpunkt des Klicks. Das ist die bekannte Grenze aus 2D §8.
  In 2E soll der Dialog die Prüfsumme des gezeigten Stands mitsenden.
- **Bei Preisen bekommen nur Paket-Grundpreise ein Pflicht-Häkchen.** Extras, Aufschläge und Faktoren sind im Wertediff
  hervorgehoben, haben aber kein Pflicht-Häkchen.
- **Die neue Spalte `confirmed_json` in `dk_releases` braucht heute keine Migration.** Es gibt noch keine Datenbank mit Datenkern
  (Build-Falle, nicht verdrahtet). 2E muss sie beim ersten Anlegen berücksichtigen.
- **Keine neuen Bildbelege:** Der bestehende Browser-Test (2D) läuft in der CI mit. Bilder des neuen Dialogs mit Häkchen gibt es
  erst bei Bedarf (Auftrag verlangte Gegenproben-Bericht).

## 6. Prüfläufe (lokal, Linux-Container)

| Prüfung | Ergebnis |
| --- | --- |
| `npm run lint` | bestanden |
| `npm run typecheck` | 0 Fehler |
| `npm test` | 1731 Tests, 1730 bestanden. Einziger Fehler: bekannter Root-Test „panel data directories … directory descriptors“, nur im Container als root, auf GitHub grün |
| Bündel `dist/server/index.js` | 0 × `dk_`, kein Datenkern im Live-Build |
| Gegenproben QA (21) | alter Stand 21/21 angenommen, neuer Stand 21/21 abgelehnt |
| Gegenproben am Code (22) | 22/22 rot |
| Fehlalarm-Check (351 Webseiten-Texte) | alt 10, neu 10 markiert (identisch) |

CI-Ergebnis: siehe PR.

## 7. Nicht gemacht (Stopp-Regeln)

- Kein Merge, kein Livegang. Das V10-Gate bleibt zu, live gelten 149/349 €.
- 2E (Verdrahtung) ist nicht begonnen. Handy-Leiste (O13), Logo, PR #102/#103 und `public/app.js` sind nicht angefasst.
- Keine Server-Änderung, keine Kosten, keine Kundendaten, keine echten Uploads.
- O7 (Wochenende), O9 (Teilorte), O12 (KI-Schreiben) und D41 (HEIC/WebP) bleiben Lars-Entscheidungen.
