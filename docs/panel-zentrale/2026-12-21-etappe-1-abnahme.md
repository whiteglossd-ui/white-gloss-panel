# Etappe 1 „Fundament ohne Sichtwirkung“: Abnahmebericht

Stand: 21.12.2026. Branch `claude/gifted-bell-j4ycfd`, Draft-PR #104. **Nicht gemergt, nicht live.**

Freigabe: Lars über Muse, 21.12.2026. Umfang laut Freigabe: Preis-Rechner V10 als Test (Kontrollbeispiele, Rundung, Sonderfälle, Leasing getrennt ab 349 €), Datenmodell im Panel (Pakete, Preisregeln, Fahrzeugklassen, Orte, Papierkorb, Änderungsprotokoll), Projekt-Skills, gemeinsame Design-Datei aus Live-Werten.

---

## 1. Ergebnis kurz

- **Preis-Engine V10** gebaut. Alle 8 aktiven Kontrollbeispiele exakt. Kundenpreise ohne Cent, immer Endziffer 9.
- **Leasing ist entkoppelt.** Eigener Wert 349 €. Test: Signature auf 999 € → Leasing bleibt 349 €.
- **Datenmodell** additiv (`dk_*`), mit Papierkorb, Versionen und unveränderlichem Änderungsprotokoll. **Noch nicht** in die Live-Datenbank eingebunden.
- **4 Projekt-Skills** für Claude und Codex, gleich, ≈ 240 Token Startlast zusammen.
- **Design-Datei** mit 37 Werten, jeder aus der Live-Messung vom 21.12.2026 belegt.
- Nichts Sichtbares geändert. Nichts gelöscht. Keine Serveränderung.

## 2. Was gebaut wurde

| Datei | Zweck | Test |
| --- | --- | --- |
| `src/price-engine-v10.mjs` | Reine Rechenfunktion `quoteV10`, Rundung `roundToNine`, Modell `PRICE_MODEL_V10`, Prüfung `validatePriceModel` | `tests/price-engine-v10.test.mjs` (12) |
| `src/datenkern.mjs` | Tabellen `dk_packages`, `dk_price_rules`, `dk_vehicle_classes`, `dk_no_price_rules`, `dk_places`, `dk_settings`, `dk_change_log`, Sicht `dk_trash`; Funktionen zum Anlegen, Befüllen, Ändern, Papierkorb, Laden als Preismodell | `tests/datenkern.test.mjs` (7) |
| `design/white-gloss-tokens.json`, `.css` | Gemeinsame Design-Werte der Webseite, live gemessen | `tests/wg-design-tokens.test.mjs` (3) |
| `.claude/skills/wg-*`, `.agents/skills/wg-*` | Skills Preissystem, Design-System, SEO/KI-Fakten, Datenkern | `tests/wg-skills.test.mjs` (3) |

## 3. Kontrollbeispiele

| Nr. | Fall | Soll | Ist (Test) |
| --- | --- | --- | --- |
| 1 | Kompakt leicht Classic | 169 € | 169 € ✓ |
| 2 | Innen mittel Classic | 229 € | 229 € ✓ |
| 3 | Außen mittel Classic | 199 € | 199 € ✓ |
| 4 | SUV innen + außen mittel, Signature, Lack mittel | 649 € | Rohwert 653,75 € → 649 € ✓ |
| 5 | Kompakt leicht Ceramic | 899 € | 899 € ✓ |
| 6, 7 | Innenreinigung einzeln | ausgesetzt (F6) | nicht gebaut |
| 8 | Transporter Ceramic stark | kein Preis | kein Preis ✓ (für innen, außen und Lack stark) |
| 9 | Leasing Kompakt mittel | 439 € | 439 € ✓ |
| 10 | Luxus / Oldtimer | kein Preis | kein Preis, keine Teilpreise ✓ |

Dieselben Beispiele rechnen auch mit dem Modell, das aus dem Datenkern geladen wird (`tests/datenkern.test.mjs`).

**Weitere Prüfungen in den Tests:** Rundung 653,75 → 649 · 541,25 → 539 · Gleichstand 654 → 659 und 644 → 649 · Anker 169/349/379/899 exakt · Innenaufschlag vor Faktor, Außen und Extras ohne Faktor · Kleinwagen = Kompakt · Polymer nur Classic/Signature, nur Differenz · Lederpflege in Ceramic ohne Doppelpreis · Lack nur Signature/Ceramic · Richtwert bei „stark“ · Ab-Preis bei Dachhimmel stark, Alcantara, Felgen · Höchstbetrag bei Alcantara + Dachhimmel · Sitzflecken und Innen zählen nur einmal · ungültige Eingaben werden abgelehnt · alle Kombinationen enden auf 9.

## 4. Lesarten (bitte bestätigen)

Wo das Faktenblatt zwei Deutungen zulässt, ist die vorsichtigere gebaut. Jede ist eine Zeile Daten oder Code und schnell änderbar.

| Nr. | Lesart | Warum so |
| --- | --- | --- |
| L1 | „Transporter + Ceramic + stark“ = **eine** Zustandsstufe (innen, außen oder Lack) **oder ein Extra** (Tierhaare, Geruch, Dachhimmel) ist stark. Geändert am 22.12.2026 nach Gegenprüfung Grok; vorher zählten Extras nicht. | Lieber kein Preis als ein falscher. |
| L2 | Polymer +30 € **ist** der Schutzwechsel-Differenzbetrag. Keine weitere Gutschrift-Rechnung. | Lars: „nur die Differenz, nie beides“. |
| L3 | Lack bei Classic oder Leasing wird **abgelehnt** (Fehler), nicht still ignoriert. | Der Konfigurator darf die Frage dort gar nicht stellen. |
| L4 | „Höchstbetrag“ (Alcantara + Dachhimmel) = Kennzeichnung mit Hinweis. Kein automatischer Abzug. | Faktenblatt nennt keinen Abzugsbetrag. |
| L5 | Leasing darf alle allgemeinen Extras (Tierhaare, Geruch, Dachhimmel, Lederpflege, Alcantara). Nicht: Polymer, Ceramic-Extras. | Faktenblatt schränkt nicht ein. |
| L6 | Dauer wird **nicht** berechnet. Werte liegen als Daten vor. | Auswahlregel offen (O2). |

## 5. Datenmodell: Regeln

> **Überholt durch Etappe 2A** ([Abnahmebericht 2A](2026-12-21-etappe-2a-abnahme.md)): Entwurf und Freigabe getrennt, Startwerte im Arbeitsstand `aktiv`, `loadPriceModel` ersetzt.

- Tabellen nur mit `CREATE … IF NOT EXISTS`. Kein `DROP`, kein `ALTER`. Test prüft das.
- Endgültiges Löschen ist per Trigger gesperrt. Nur Papierkorb (`deleted_at`). Zurückholen geht.
- Jede Änderung, auch direkt per SQL, schreibt ein Trigger ins Protokoll: wer, wann, Rolle, vorher, nachher.
- Protokoll ist unveränderlich (Trigger).
- Ändern nur mit aktueller Version. Veraltete Version → Fehler 409, kein stilles Überschreiben.
- Startwerte aus dem Faktenblatt als **Entwurf**. Erneutes Befüllen überschreibt keine Panel-Änderung.
- Hol-/Bring: 9 Orte kostenlos, sonst „nach Prüfung“, Mindestwert 200 € als Einstellung. Die alte km-Staffel mit 30-€-Ausnahmen ist **nicht** übernommen (W10).

**Bewusst nicht eingebunden:** `src/schema.mjs` bleibt unverändert. Grund: Das Build-Skript verkettet `schema.mjs` als Text, und ohne Bildschirm wären die Tabellen in der Live-Datenbank ungenutzt. Einbindung mit Etappe 2 (Panel „Webseite & Preise“). Ein Test sichert diesen Stand ab.

## 6. Skills

| Skill | Inhalt | Startlast |
| --- | --- | --- |
| `wg-preissystem-v10` | Formel, Rundung, feste Regeln F1/F7/F8, Testbefehl | 203 B |
| `wg-design-system` | Token-Datei, Chrome-Regel F9, Logo, Slogan, Abnahme ohne lokalen Server | 202 B |
| `wg-seo-ki-fakten` | Verbote, alte Fakten, Schema-/FAQ-Regeln | 221 B |
| `wg-panel-datenkern` | Papierkorb, Versionen, Protokoll, nicht live | 217 B |

Zusammen ≈ 840 B ≈ 240 Token je Sitzung. Codex-Spiegel in `.agents/skills/` byte-gleich (Test). Nichts entfernt (W17).

## 7. Design-Datei

- 37 Werte: Farben, Chrome-Verläufe, Button, Schriften, Größen, Laufweite, Kurve, Kopfzeilenhöhe.
- Jeder Wert nennt seinen Pfad im Beleg `belege-2026-12-21/design-tokens-live.json`. Test vergleicht exakt.
- CSS-Variablen mit Präfix `--wg-`. Noch nirgends eingebunden.
- Mobil-Kontrolle am Beleg-Bild: oben nur Wortmarke, Navigation unten (Menü · Termin · Kontakt). Passt zum Plan.
- **Abweichung gefunden:** Das Panel hat eigene Werte in `public/tokens.css` (z. B. Hintergrund `#090a0e`, Webseite `#090a0d`). Nicht angeglichen. Entscheidung in der Design-Etappe.

## 8. Abnahme-Checkliste (aus dem Umsetzungsplan)

| Punkt | Stand |
| --- | --- |
| Tests grün ohne ausgelassene | siehe Abschnitt 9 |
| Kontrollbeispiele exakt | ✓ |
| Keine Centpreise | ✓ Test über alle Kombinationen |
| Screenshots mobil/Desktop | entfällt: keine Sichtwirkung |
| Design gegen Webseite | Token-Datei = Live-Messung ✓ |
| Keine alten Preise im Volltext | neue Dateien nennen 149/349 € nur als „Live bis V10“ |
| Schema/llms.txt aktuell | entfällt: Etappe 3 |
| Offene Punkte ehrlich benannt | Abschnitt 10 |
| Kein Merge, kein Livegang | ✓ |

## 9. Prüfläufe

Lokal in der Cloud-Sandbox (Node 22.23.5), ohne Website-Server:

| Befehl | Ergebnis |
| --- | --- |
| `npm run lint` | ✓ bestanden |
| `npm run typecheck` | ✓ bestanden |
| `npm test` (inkl. Build) | 1672 von 1673 grün, 0 ausgelassen |
| neue Tests allein | 25 von 25 grün |

**Der eine rote Test ist alt und kommt von der Sandbox:** `tests/deploy-installer.test.mjs` „panel data directories are created and repaired through directory descriptors“ meldet „Eigener unprivilegierter Panelbenutzer erforderlich.“ Die Sandbox läuft als `root`. Gegenprobe auf unverändertem `main` (`9b18d8e`): derselbe Fehler. Etappe 1 ändert keine Installer-Datei.

Maßgeblich ist der GitHub-Lauf (kein root): Ergebnis steht im PR.

## 10. Offen und nächste Schritte

| Punkt | Wer | Wann |
| --- | --- | --- |
| Lesarten L1–L6 bestätigen | Lars | vor Etappe 3 |
| Offene Punkte O1–O6 (Faktenblatt 6) | Lars | vor Etappe 3 |
| Etappen-Zählung vereinheitlichen (Bericht 13.2) | Lars | vor Etappe 2 |
| Engine byte-gleich in die Webseite kopieren | Claude | Etappe 3 |
| Skills auch im Webseiten-Repo | Claude | Etappe 3 |
| Panel-Tokens vs. Webseiten-Tokens | Lars | Design-Etappe |
| Studio-Datenbank-Export | Lars/Codex mit Serverzugang | vor Altbereich-Entfernung |
| Eigener Branch je Etappe? Diese Sitzung darf nur auf `claude/gifted-bell-j4ycfd` pushen, deshalb liegt Etappe 1 im selben Draft-PR wie Etappe 0. | Lars | jetzt |

**Empfehlung Etappe 2:** Datenkern in `src/schema.mjs` einbinden und Panel-Bereich „Webseite & Preise“ bauen (Bearbeiten, Entwurf → Vorschau → Veröffentlichen, Papierkorb, Protokoll, mobil). Gate: Test „KI darf Entwurf, nicht veröffentlichen“, Bilder 390/1366 über CI.
