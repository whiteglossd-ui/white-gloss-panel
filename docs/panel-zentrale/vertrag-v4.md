# Vertrag v4: Panel → Webseite, Bausteine des Konfigurators

> **Überholt seit 24.12.2026 durch [Vertrag v5](vertrag-v5.md).** Das Panel antwortet auf `?v=4` weiter, mit `bausteine: null`. Die Dateien `konfigurator-bausteine.*` gibt es im Panel nicht mehr.

Stand 23.12.2026. Code: `server/website-fassung.mjs`, `src/konfigurator-bausteine.mjs`. v2 und v3 bleiben unverändert.

`GET /api/website/fassung?v=4`, Protokoll `white-gloss-fassung/v4`, Signatur wie v3.

- `live` wie v3 (`revision`, `payloadHash`, `publishedAt`, `priceModel`, `karten`, `texte`, `faq`, `inhalte`), zusätzlich `live.bausteine`.
- `live.bausteine`: Liste genau in der Form `Baustein` aus `konfigurator-bausteine.d.mts`, in Anzeigereihenfolge. Einziger Unterschied: `foto` ist `{sha256,mime,width,height,alt}` oder `null`, wie bei `karten`. Bytes über `/api/website/medien/:sha256`.
- Vor dem Rechnen `pruefeBausteine(liste, priceModel)`. Schlägt das fehl: eingebaute `BAUSTEINE` und eingebautes Preismodell zusammen nehmen, nie mischen.
- Neu seit 23.12.2026, 20:56 Uhr: `preisArt: "inklusive"` (kein Betrag, steckt in dem Baustein aus `braucht`) und `nurMaterial` (leer oder fehlend = bei jedem Sitzbezug). `rechne` und `ergaenze` nehmen dafür `material`.
- `live.bausteine: null` (Freigabe ohne Bausteine): eingebaute Bausteine mit dem Preismodell der Freigabe, wenn `pruefeBausteine` passt, sonst beides eingebaut.
- `live: null`: eingebaute Bausteine und V10-Preise.
- `inhalte.dauer` fehlt in v4, `durations` ist im Preismodell immer `null`. Zeiten gibt es im Konfigurator nicht mehr.

## Texte und Fotos zu Fragen und Zielen
`live.texte`: nur der Erklärungssatz je Schlüssel. `live.fotos`: Liste `{key, foto}`, nur Einträge mit Foto. Schlüssel:
- `frage:<zeile>` mit zeile = fahrzeug, luxus, innen, sitze, material, tierhaare, geruch, dachhimmel, aussen, felgen, lack, versiegelung, leasing
- `option:<zeile>:<stufe>` (z. B. `option:innen:stark`, `option:geruch:deutlich`)
- `ziel:<ziel>`
Fehlt ein Schlüssel, gilt der Text der Webseite.

## Ratgeber
`empfehle({ziele, zustand})` liefert `[{id, weil}]`, Karte: „Empfohlen, weil {weil}.“ Die Regeln (`empfehlungen` je Baustein) sind im Panel änderbar.
Pakete kommen im Ratgeber nicht vor (Lars, 23.12.2026, 19:24 Uhr). `pakete`, `voreinstellung`, `paketKey` und `VOREINSTELLUNGEN` dienen nur dem internen Preisabgleich.

## Anfrage an das Panel
`package_id` = immer `bausteine`. `extra_ids` = gewählte Baustein-Kennungen. `total_cents` = `totalEur * 100` (0 bei Prüfung).
`note` enthält die Aufschlüsselung als Text (höchstens 2600 Zeichen).
Das Panel zeigt die Anfrage als „Eigene Zusammenstellung“ mit den Namen aus der Freigabe. Die Summe steht in einer Zeile. Reparaturen und
Partnerleistungen stehen ausdrücklich als „Nicht in der Summe · Preis nach Prüfung“ daneben (`offeneExtras`).

## Preise, die auch anderswo gelten
Motorraum, Scheiben, Leder- und Textilreparatur sind auch Leistungen im Panel. Ihr veröffentlichter Baustein-Preis gilt für neue Angebote mit
(`server/fassung-preise.mjs`). Die Leistungsseiten der Webseite lesen diese vier weiter aus „Weitere Preise auf der Webseite“; der Dialog zum
Veröffentlichen weist darauf hin.

## Änderungen am Rechenmodul
Webseite und Panel nutzen dieselbe Datei. Jede Änderung zuerst abstimmen, dann in beiden Repos gleichzeitig einspielen.
