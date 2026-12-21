---
name: wg-preissystem-v10
description: Preissystem V10 von White-Gloss (Pakete, Zustand, Größenfaktor, Extras, 9er-Rundung). Nutze bei jeder Arbeit an Preisen, Konfigurator, Angeboten oder Preistexten.
---

# Preissystem V10

**Quelle:** `docs/panel-zentrale/faktenblatt.md` Abschnitt 2. Faktenblatt ist Gesetz. Nichts erfinden.

## Rechnen

- Nur `src/price-engine-v10.mjs` rechnet (`quoteV10`, `roundToNine`). Keine zweite Formel bauen.
- Formel: (Grundpreis + Innenaufschlag) × Größenfaktor + Außen + Lack + Extras.
- Intern in Cent, Kundenpreis in ganzen Euro, nächstgelegene Endziffer 9, Gleichstand nach oben.
- Werte sind Daten (`PRICE_MODEL_V10` bzw. Datenkern `loadPriceModel`). Preis ändern = Daten ändern, nicht Code.

## Feste Regeln (Entscheidungen Lars)

- Leasing „ab 349 €“ ist ein **eigener Wert**. Nie aus Signature ableiten (F7).
- Polymer +30 € nur Classic und Signature. Schutzwechsel: Kunde zahlt nur die Differenz (F8).
- Lackaufschlag nur Signature und Ceramic. Lederpflege in Ceramic enthalten.
- Kein Online-Preis: Luxus, Oldtimer, Transporter + Ceramic + starke Stufe.
- „Stark“ = Richtwert-Hinweis. Keine Garantiejahre. Keine Null-Nachzahlung bei Leasing.
- Live gilt bis „Live gehen“: Classic 149 €, Signature 349 €. V10 nur als Ganzes live (F1).

## Prüfen

- `node --test tests/price-engine-v10.test.mjs` (Kontrollbeispiele, Rundung, Sonderfälle).
- Offene Punkte (Dauer, Ersatzbeispiele): Faktenblatt Abschnitt 6. Offen = nicht verwenden.
