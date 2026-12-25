# Vertrag v6: Panel → Webseite, Größe aus dem Fahrzeug und Klassenpreise

> Erweitert seit 25.12.2026 durch [Vertrag v7](vertrag-v7.md) (ganze Fahrzeugliste, Preisgrenze). `?v=6` antwortet weiter.

Stand 24.12.2026 (Lars, 13:57 Uhr: „keine Klassenfrage“, „alles anpassbar im Panel“). Code: `server/website-fassung.mjs`, `src/konfigurator-angebot.mjs`, `src/price-engine-v10.mjs`.
Baut auf [v5](vertrag-v5.md) auf. v2 bis v5 antworten weiter und enthalten nichts, was eine ältere Webseite ablehnt.

`GET /api/website/fassung?v=6`, Protokoll `white-gloss-fassung/v6`, Signatur wie v3.

## Neu gegenüber v5
| Feld | Inhalt |
| --- | --- |
| `angebot.fahrzeuge` | Zuordnung von Lars: `{id, marke, modell, aufbau}`. Geht der eingebauten Erkennung der Webseite vor. Vergleich mit `fahrzeugSchluessel()`: Groß- und Kleinschreibung, Leerzeichen und Bindestriche zählen nicht. Startwerte: VW Touran und VW Caddy = Van (Lars, 24.12.2026, 17:06 Uhr). |
| `aufbau` | `kleinwagen`, `kompakt`, `mittelklasse`, `limousine`, `suv`, `cabrio`, `van` oder `begutachtung` (kein Festpreis). |
| `priceModel.packages.<paket>.classPricesEur` | Optional: eigener Paketpreis je Fahrzeugklasse in ganzen Euro. Ersetzt Grundpreis × Größenfaktor. Aufschläge kommen wie sonst dazu. Rechnet nur `quoteV10`. |
| Geruch `leicht` | Neue Stufe, kostet nichts. Auch als Bedingung in Empfehlungen. |
| Texte | `abschnitt:paketwahl:preis`, `abschnitt:aufpreis:titel`, `abschnitt:aufpreis:text`, `option:material:gemischt`, `option:material:weiss_nicht`, `option:geruch:leicht`. |

Fehlt `angebot.fahrzeuge` (Freigabe von vor v6), liefert v6 eine leere Liste.

## Was v5 weglässt
`fahrzeuge`, `classPricesEur`, die neuen Texte und „leicht“ in den Bedingungen. Eine Empfehlung, die nur für leichten Geruch gilt, entfällt dort ganz.

## Im Panel
- „Preise“: Übersicht „Alle Paketpreise auf einen Blick“ und je Paket ein eigener Preis pro Fahrzeugklasse. Leer heißt: errechneter Preis.
- „Konfigurator“: „Fahrzeuge zuordnen“ und „Kein Festpreis“ (welche Klasse, welches Paket, welcher Zustand nur nach Begutachtung).
- Nur Lars ändert das. KI und Mitarbeiter haben keinen Zugriff. Live erst nach „Veröffentlichen“.
- Neue Angebote und Aufträge im Panel nutzen dieselben Klassenpreise.

## Änderungen
`src/price-engine-v10.mjs` und `src/konfigurator-angebot.mjs` sind in beiden Repositories Byte für Byte gleich. Reihenfolge beim Livegang: erst Panel, dann Webseite.
