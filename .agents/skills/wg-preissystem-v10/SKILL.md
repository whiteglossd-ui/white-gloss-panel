---
name: wg-preissystem-v10
description: Preissystem V10 von White-Gloss (Pakete, Zustand, Größenfaktor, Extras, 9er-Rundung). Nutze bei jeder Arbeit an Preisen, Konfigurator, Angeboten oder Preistexten.
---

# Preissystem V10

**Quelle:** `docs/panel-zentrale/faktenblatt.md` Abschnitt 2. Faktenblatt ist Gesetz. Nichts erfinden.

## Rechnen

- `src/price-engine-v10.mjs` rechnet (`quoteV10`, `roundToNine`), `src/konfigurator-angebot.mjs` hält Texte, Express, Partner, Ziele und Empfehlungen.
  Keine zweite Formel bauen.
- Beide Dateien sind Byte für Byte gleich auf der Webseite. Änderung nur zusammen mit `glanz-buchung-meister`.
- Formel (Lars, 24.12.2026): Grundpreis × Größenfaktor + Aufschläge des Pakets + nicht enthaltene Zusätze. Der Faktor gilt **nur** für den Grundpreis.
- Intern in Cent. Die ganze Summe geht auf die nächstgelegene Endziffer 9, Gleichstand nach oben, keine Cent.
- Werte sind Daten (`PRICE_MODEL_V10`, Datenkern-Freigabe). Preis ändern = Daten ändern, nicht Code.
- `validatePriceModel` lehnt unbekannte Felder, Stufen, Regelarten und Verweise ab. Faktor nur 50–300 % (Tippfehler-Schutz).

## Feste Regeln (Entscheidungen Lars, 24.12.2026)

- Classic 169 €, Signature 379 €, Ceramic 599 €, Ceramic High End 1.199 €. Kleineres Paket nie teurer als das nächstgrößere.
- Kein Leasing-Paket. Leasingrückgabe = Empfehlung für Signature. Alte Preise 149, 349, 649 und 899 € nie als aktueller Paketpreis.
- Aufschläge je Paket (`surcharges` im Paket). High End enthält jeden Zustand. Enthaltenes kostet nie extra (`includedIn`).
- Geringe Verschmutzung (Tierhaare, Geruch, Dachhimmel „leicht“) kostet nichts und erscheint nirgends als Zusatz. Eine Stufe mit 0 € ergibt keine Zeile.
- Tierhaare, Geruch und Dachhimmel zusammen höchstens 190 € (`bundles`).
- Express 39/49/59, 49/59/69, 79/99/119 €: nur normaler Zustand, per WhatsApp, ohne Hol- und Bringservice.
- Hol- und Bringservice erst ab Signature. Partnerleistungen und Reparaturen nie in der Summe.
- Kein Online-Preis: Luxus, Oldtimer, katastrophaler Zustand, Van-Transporter + Ceramic/High End + stark (leicht und mittel: Festpreis). Sportwagen: nur Luxus-Sportwagen, normale nach ihrer Klasse. VW Touran und Caddy = Van-Transporter.
- Klassennamen überall genau so: „Kompakt“ (auch Kleinwagen), „SUV-Limousine“, „Van-Transporter“ (Lars, 24.12.2026).
- Garantie nur bei High End (3 Jahre, jährliche Kontrolle). Keine Null-Nachzahlung bei Leasing. Keine Zeiten im Konfigurator.
- Neue Preise nur von Lars. Er pflegt sie im Panel.

## Prüfen

- `node --test tests/price-engine-v10.test.mjs` (Matrix aus Faktenblatt 2.8, Rundung, Sonderfälle), `node --test tests/konfigurator-panel.test.mjs` (Pflege im Panel).
- Offene Punkte: Faktenblatt Abschnitt 6. Offen = nicht verwenden. Die Engine gibt keine Dauer zurück.
