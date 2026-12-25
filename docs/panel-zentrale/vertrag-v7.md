# Vertrag v7: Panel → Webseite, ganze Fahrzeugliste und Preisgrenze

Stand 25.12.2026 (Lars, 19:19 und 19:24 Uhr: Marke, Modell und Baujahr auswählen, Klasse automatisch, Begutachtung ab rund 100.000 € Neupreis).
Code: `server/website-fassung.mjs`, `src/fahrzeugliste.mjs`, `src/fahrzeugerkennung.mjs`, `src/konfigurator-angebot.mjs`.
Baut auf [v6](vertrag-v6.md) auf. v2 bis v6 antworten weiter und enthalten nichts, was eine ältere Webseite ablehnt.

`GET /api/website/fassung?v=7`, Protokoll `white-gloss-fassung/v7`, Signatur wie v3.

## Neu gegenüber v6
| Feld | Inhalt |
| --- | --- |
| `angebot.fahrzeuge` | Die ganze Liste statt einzelner Ausnahmen: `{id, marke, modell, aufbau, von, bis, namen, verdeck, oben, wertEur}`. Höchstens 2.000 Einträge. |
| `von`, `bis` | Baujahre, `null` = offen. Dasselbe Modell darf mehrmals vorkommen, wenn sich die Jahre nicht überschneiden (Ford Puma bis 2002 und ab 2019). |
| `namen` | Ausführungen, die dasselbe Auto meinen („Golf GTI“ beim Golf). |
| `verdeck` | Cabrio: Der Zusatz „Verdeck“ wird angeboten. Keine eigene Preisklasse. |
| `oben` | Steht in der Auswahl ganz oben. |
| `wertEur` | Neupreis in Euro oder `null` = normaler Preis. |
| `angebot.begutachtung.abEur` | Ab diesem Neupreis persönliche Begutachtung statt Festpreis. Startwert 100.000. |

Rechnung: `nurBegutachtung(eintrag, abEur)`. `aufbau: begutachtung` gilt immer, unabhängig vom Neupreis.

## Ausführung bei mehrdeutigen Modellen (Lars, 25.12.2026, 23:19 Uhr)
„Opel Astra 2023“ kann ein Schrägheck (Kompakt) oder ein Kombi (SUV-Limousine) sein. Die Webseite fragt dann „Welche Ausführung ist es?“ und leitet die Klasse daraus ab. Der Kunde wählt nie eine Klasse.
- Code: `ausfuehrungen(liste, marke, modell, {baujahr, abEur})` in `src/fahrzeugerkennung.mjs`. Es gibt kein neues Feld und keine Änderung am Vertrag.
- Die Antworten kommen nur aus der Liste: alle Modelle, deren Name mit dem Grundmodell beginnt („Astra“, „Astra Sports Tourer“, „Astra Cabrio“), passend zum Baujahr.
- Gefragt wird, wenn sich Klasse, Verdeck oder Begutachtung unterscheiden oder das Modell einen Kombi als weiteren Namen hat („Passat Variant“, „A4 Avant“).
- Nicht gefragt wird, wer die Ausführung schon nennt („Golf Variant“, „Golf GTI“, „Astra Schrägheck“), und bei eindeutigen Autos (Touran, Caddy, MX-5, 911).
- Neue Ausführung: im Panel ein eigenes Fahrzeug anlegen, zum Beispiel „ID.3 Kombi“ neben „ID.3“, und veröffentlichen. Die Frage erscheint ohne Codeänderung.

## Woher die Liste kommt
- Einmalig gefüllt, danach pflegt Lars sie. Kein Anbieter, kein Abo, keine Anfrage an Dritte, weder beim Bauen noch beim Kunden.
- Quellen und Lizenzhinweis stehen im Kopf von `src/fahrzeugliste.mjs`.
- `wertEur` steht nur bei Modellen mit belegtem Neupreis. Es ist der Grundpreis der Reihe, nicht der heutige Zeitwert.

## Was v6 und v5 weglassen
v6 bekommt `abEur` nicht und nur die Autos, die von der eingebauten Liste abweichen, in der alten Form. Autos über der Preisgrenze stehen dort als `begutachtung`. v5 bekommt wie bisher keine Fahrzeuge.

## Im Panel
- „Konfigurator“ → „Fahrzeugliste“: Marke wählen oder Modell suchen, Größe, Baujahre, Namen und Neupreis ändern.
- „Konfigurator“ → „Regeln“: „Neupreis ab (€)“.
- Der Dialog „Veröffentlichen“ zeigt nur Autos, die von der eingebauten Liste abweichen.
- Schema-Version 7 rüstet `dk_fahrzeuge` nach. Was Lars geändert, abgeschaltet oder selbst angelegt hat, bleibt.
- Nur Lars ändert das. KI und Mitarbeiter haben keinen Zugriff. Live erst nach „Veröffentlichen“.

## Änderungen
`src/fahrzeugliste.mjs`, `src/fahrzeugerkennung.mjs`, `src/konfigurator-angebot.mjs` und `src/price-engine-v10.mjs` sind in beiden Repositories Byte für Byte gleich. Reihenfolge beim Livegang: erst Panel, dann Webseite.
