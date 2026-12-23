---
name: wg-preissystem-v10
description: Preissystem V10 von White-Gloss (Pakete, Zustand, Größenfaktor, Extras, 9er-Rundung). Nutze bei jeder Arbeit an Preisen, Konfigurator, Angeboten oder Preistexten.
---

# Preissystem V10

**Quelle:** `docs/panel-zentrale/faktenblatt.md` Abschnitt 2. Faktenblatt ist Gesetz. Nichts erfinden.

## Rechnen

- `src/price-engine-v10.mjs` rechnet Pakete (`quoteV10`, `roundToNine`), `src/konfigurator-bausteine.mjs` rechnet die Bausteine des Konfigurators
  (`rechne`, `empfehle`). Tests halten beide gleich. Keine weitere Formel bauen.
- Beide Dateien sind Byte für Byte gleich auf der Webseite. Änderung nur zusammen mit `glanz-buchung-meister`.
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

- Konfigurator (Lars, 23.12.2026): erst Zustand, dann Ziel und Bausteine. Keine Pakete, keine Zeiten. Der Größenfaktor gilt für jeden Baustein. Keramik ist ein Gesamtpreis mit 2-Stufen-Politur, nie doppelt mit Politur oder Versiegelung. Innenreinigung normal ist in beiden Keramiken dabei; Intensiv, Kunststoffpflege, Leder-Pflege, Leder-Farbe und Tierhaare extra. Dachhimmel 0/39/79. Reparaturen und Partnerleistungen nie in der Summe.
- Alle Start-Bausteinpreise sind von Lars freigegeben (23.12.2026, 21:15 Uhr), er passt sie im Panel an. Neue Preise ohne Freigabe bleiben `vorschlag`.

## Prüfen

- `node --test tests/price-engine-v10.test.mjs` (Kontrollbeispiele, Rundung, Sonderfälle), `node --test tests/konfigurator-bausteine.test.mjs` (Bausteine gegen `quoteV10`).
- Offene Punkte (Dauer O1/O2, „ab“-Preise O8): Faktenblatt Abschnitt 6. Offen = nicht verwenden. Engine gibt keine Dauer zurück.
