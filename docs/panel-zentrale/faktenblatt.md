# White-Gloss Faktenblatt (kanonisch)

Status: **Entwurf vom 21.12.2026, Antworten von Lars eingearbeitet.** Wird nach Lars' Antworten auf die offenen Fragen
festgeschrieben. Gilt für Claude, Codex und Muse gleichermaßen.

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
| Öffnungszeiten | Mo–Fr 09:00–17:00, Sa/So geschlossen; Termine und Hol-/Bring nach Absprache auch außerhalb | Code `src/data/workshop-hours.ts` |
| Feiertage | 24., 25., 26., 31.12.2026 und 01.01.2027 geschlossen, telefonisch erreichbar | Code `workshop-hours.ts` |
| Google-Bewertung | 4,9 von 5 · 22 Bewertungen | Live, 21.12.2026 00:19 UTC. Wert ändert sich, nur aus Live-Quelle anzeigen. |
| Logo | `White-Gloss-Logo-Auto-korrigiert-transparent.png`, 2258 × 1079, RGBA, SHA-256 `474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48` | Panel-PR #102 (nicht gemergt). **Offen:** Lars' Bestätigung. |

---

## 2. Preise V10

Alle Preise in Euro inkl. 19 % MwSt. Status aller Werte dieses Abschnitts: **Entscheidung, nicht live.**
Live gilt noch: Classic 149 €, Signature 349 €.

### 2.1 Grundpreise (Kompaktklasse, Zustand leicht)

| Paket | Preis | Dauer leicht / mittel / stark |
| --- | --- | --- |
| Classic | 169 € | ca. 3 Std. / 4 Std. / 5 Std. |
| Signature | 379 € | ca. 6 Std. / 7–8 Std. / nach Prüfung |
| Ceramic | 899 € | ca. 2 Tage / 2–3 Tage / nach Prüfung |
| Leasingrückgabe | 349 € | **Offen:** eigenes Paket behalten oder nur Leasing-Tipp bei den Leistungen (Lars entscheidet noch) |

**Verbot:** Classic 149 € und Signature 349 € nirgends mehr als aktueller Preis.

### 2.2 Zustands-Aufschläge

| Bereich | mittel | stark | Faktor |
| --- | --- | --- | --- |
| Innen | +60 € | +140 € | **vor** Größenfaktor |
| Außen | +30 € | +80 € | ohne Faktor |
| Lack (nur Signature/Ceramic) | +75 € | +150 € | ohne Faktor |

**Formel:** (Grundpreis + Innenaufschlag) × Größenfaktor + Außenaufschlag + ggf. Lackaufschlag.

### 2.3 Größenfaktoren

| Klasse | Faktor |
| --- | --- |
| Kompakt | 1,00 |
| Mittelklasse, Limousine, SUV, Cabrio | 1,25 |
| Van, Transporter | 1,55 |
| Kleinwagen | 1,00 (Entscheidung Lars, 21.12.2026) |
| Luxus, Oldtimer | kein Preis, keine Dauer, nur persönliche Prüfung |

### 2.4 Innenreinigung einzeln

**Entfällt vorerst** (Entscheidung Lars, 21.12.2026). Kein eigenes Angebot „nur innen“.
Der Preis ergibt sich aus Paket, Zustand und gewählten Extras.
Die früheren Werte 89 / 149 / 229 € werden nicht verwendet.
Höhere Stufe aus Innenraum und Sitzflecken zählt weiterhin nur einmal.

### 2.5 Extras (je Auto, ohne Faktor)

| Extra | Preise | Hinweis |
| --- | --- | --- |
| Tierhaare | 30 / 60 / 99 € | |
| Geruch | leicht 0 € · deutlich 50 € · stark 99 € | 3 Stufen (Entscheidung Lars, 21.12.2026). „Keiner“ = nicht gewählt. |
| Dachhimmel | leicht 39 € · einzelne Flecken 79 € · stark ab 139 € | „Stark“ nach Prüfung. „Sauber“ = nicht gewählt. Zuordnung von Claude festgelegt, von Lars zur Anpassung im Panel freigegeben (21.12.2026). |
| Lederpflege | 149 € | in Ceramic enthalten |
| Alcantara | ab 99 € | |
| Felgen bei Ceramic | ab 119 € | nur Demontage/Tiefenreinigung |
| Dreistufige Politur bei Ceramic | +250 € | |
| Polymer-Upgrade im Paket | +30 € | **Offen:** welche Pakete |

Alcantara + Dachhimmel beide wählbar. Online-Summe = Höchstbetrag. Derselbe Arbeitsgang an
derselben Fläche nur einmal. Verbindlicher Preis nach Prüfung, Hinweis sichtbar.

### 2.6 Rundung und Anzeige

- Endpreis ohne Cent, auf die **nächstgelegene** Zahl mit Endziffer 9. Gleichstand nach oben.
  Beispiele: 653,75 → 649; 541,25 → 539.
- Anker exakt: 169, 349, 379, 899 €.
- Keine Centbeträge, keine internen Faktoren in der Kundenansicht.

### 2.7 Regeln

- „Stark“ immer mit: „Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.“
- Transporter + Ceramic + stark: kein Preis.
- Ceramic: mehrstufige Politur vor der Versiegelung inklusive. Lederpflege, Glas- und Felgenversiegelung enthalten. **Keine Garantiezeiten.**
- Leasing: **keine Garantie auf null Nachzahlung.**
- Keine Doppelberechnung. Schutzwechsel mit Gutschrift (**Offen:** Höhe).

### 2.8 Kontrollbeispiele (müssen exakt stimmen)

| Fall | Preis |
| --- | --- |
| Kompakt leicht Classic | 169 € |
| Innen mittel Classic | 229 € |
| Außen mittel Classic | 199 € |
| SUV mittel (innen + außen) Signature, Lack mittel | 649 € |
| Kompakt leicht Ceramic | 899 € |
| ~~Innen mittel + Tierhaare mittel + Geruch deutlich~~ | ~~259 €~~ **ausgesetzt**: beruhte auf Innenreinigung einzeln (entfällt). Ersatzbeispiel offen. |
| ~~Innen stark~~ | ~~229 €~~ **ausgesetzt**: beruhte auf Innenreinigung einzeln (entfällt). |
| Transporter Ceramic stark | kein Preis |
| Leasing Kompakt mittel | 439 € |
| Luxus / Oldtimer | kein Preis |

---

## 3. Hol- und Bringservice

| Fakt | Wert | Status |
| --- | --- | --- |
| Kostenlos in | Horb am Neckar, Vöhringen, Sulz am Neckar, Schopfloch, Dornstetten, Empfingen, Freudenstadt, Loßburg, Alpirsbach | Entscheidung; Live und Webseiten-Code identisch (`site.ts:496–499`) |
| Weiter weg | nach Adressprüfung, kein Festpreis | Entscheidung; Live identisch |
| Mindestwert | 200 € Auftragswert für die **kostenlose Abholung** bei reinen Innenarbeiten | Entscheidung Lars, 21.12.2026 |
| Panel-Code | km-Staffel und 30-€-Ausnahmen | **Widerspricht.** Nicht verwenden (`catalog.mjs:319`, `workshop-pricing.mjs:5`). |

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

## 6. Offene Fragen

Siehe [Bericht Etappe 0, Abschnitt 11](2026-12-21-etappe-0-bericht.md#11-offene-fragen-an-lars).
