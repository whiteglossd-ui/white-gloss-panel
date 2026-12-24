# Vertrag v5: Panel → Webseite, Pakete mit High End

> Erweitert seit 24.12.2026 durch [Vertrag v6](vertrag-v6.md) (Fahrzeuge zuordnen, Klassenpreise). `?v=5` antwortet unverändert weiter.

Stand 24.12.2026 (Lars, 01:54 bis 02:12 Uhr). Code: `server/website-fassung.mjs`, `src/konfigurator-angebot.mjs`, `src/price-engine-v10.mjs`.
Ersetzt den Ratgeber ohne Pakete aus [v4](vertrag-v4.md). v2, v3 und v4 antworten weiter, damit eine ältere Webseite nichts verliert.

`GET /api/website/fassung?v=5`, Protokoll `white-gloss-fassung/v5`, Signatur wie v3.

- `live` wie v4 (`revision`, `payloadHash`, `publishedAt`, `priceModel`, `karten`, `texte`, `fotos`, `faq`, `inhalte`), **ohne** `bausteine`, zusätzlich `live.angebot`.
- `live: null` (noch nichts veröffentlicht) oder `live.angebot: null` (Freigabe von vor v5): eingebautes `ANGEBOT_V10` nehmen.
- Vor dem Anzeigen `validatePriceModel(priceModel)` und `validateAngebot(angebot, priceModel)`. Schlägt eins fehl: beides eingebaut nehmen, nie mischen.
- `durations` ist immer `null`. Zeiten gibt es im Konfigurator nicht.

## Angebot
| Feld | Inhalt |
| --- | --- |
| `pakete` | Reihenfolge, Titel, Erklärung, „Enthalten“, Standzeit und Garantie. Nur Pakete, die im Konfigurator gezeigt werden. |
| `extras` | Titel und Erklärung der Zusätze. Preise stehen nur im Preismodell. |
| `express` | drei Leistungen mit Preis je Größe. Nur bei normalem Zustand (`expressMoeglich`), Anfrage per WhatsApp. |
| `partner` | Partnerleistungen. `preisEur: null` = auf Anfrage. Nie in der Summe. |
| `ziele`, `empfehlungen` | Ziele und Regeln, von oben nach unten. Die erste passende gilt (`empfehle`). |
| `holBring` | Pakete mit Hol- und Bringservice und der Satz dazu. |
| `begutachtung`, `upgradeBisEur` | Text für die persönliche Begutachtung; Preisabstand, bis zu dem das größere Paket vorgeschlagen wird. |

## Preis
Nur `quoteV10(angaben, priceModel)` rechnet. Grundpreis × Größenfaktor, dazu die Aufschläge des Pakets, dazu Zusätze, die nicht enthalten sind.
Endpreis auf 9, keine Cent. Kontrollpreise: [Faktenblatt 2.8](faktenblatt.md).

## Texte
Schlüssel wie v4, dazu `abschnitt:preisrechner:…`, `abschnitt:paketwahl:…` und `abschnitt:express:…`.

## Ältere Webseite (v2 bis v4)
`frueheresPreismodell` lässt weg, was sie nicht rechnen kann (High End, Aufschläge je Paket, Höchstbetrag, Zusätze ohne Preis). Das frühere
Leasing-Paket trägt dort den Signature-Preis, der alte Leasing-Preis erscheint nirgends mehr.

## Anfrage an das Panel
`package_id` ist wieder die Kennung des Pakets. Alte Anfragen mit `bausteine` und `leasing` bleiben lesbar.

## Änderungen
`src/price-engine-v10.mjs` und `src/konfigurator-angebot.mjs` sind in beiden Repositories Byte für Byte gleich. Reihenfolge beim Livegang:
erst Panel, dann Webseite.
