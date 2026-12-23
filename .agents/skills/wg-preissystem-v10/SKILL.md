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
- Werte sind Daten (`PRICE_MODEL_V10`, Datenkern-Freigabe). Preis ändern = Daten ändern, nicht Code.
- `validatePriceModel` lehnt unbekannte Felder, Stufen, Regelarten und Verweise ab. Faktor nur 50–300 % (Tippfehler-Schutz).

## Feste Regeln (Entscheidungen Lars)

- Leasing „ab 349 €“ ist ein **eigener Wert**. Nie aus Signature ableiten (F7). Quote trägt `fromPrice: true`.
- Polymer +30 € nur Classic und Signature. Schutzwechsel: Kunde zahlt nur die Differenz (F8).
- Lackaufschlag nur Signature und Ceramic. Lederpflege in Ceramic enthalten.
- Kein Online-Preis: Luxus, Oldtimer, Transporter + Ceramic + starke Stufe.
- „Stark“ = Richtwert-Hinweis. Keine Garantiejahre. Keine Null-Nachzahlung bei Leasing.
- V10 ist seit 22.12.2026 freigegeben (Lars): Classic 169 €, Signature 379 €, Ceramic 899 €. 149/349 € nie mehr als aktueller Paketpreis (F1 A).

## Prüfen

- `node --test tests/price-engine-v10.test.mjs` (Kontrollbeispiele, Rundung, Sonderfälle).
- Offene Punkte (Dauer O1/O2, „ab“-Preise O8): Faktenblatt Abschnitt 6. Offen = nicht verwenden. Engine gibt keine Dauer zurück.
