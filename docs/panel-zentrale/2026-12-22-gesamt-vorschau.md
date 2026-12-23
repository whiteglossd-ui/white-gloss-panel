# Gesamt-Vorschau 22.12.2026 – Webseite vorne, Panel als Zentrale (nicht live)

**Nachtrag 22.12.2026:** Lars hat den Gesamt-Livegang freigegeben. Der Stand danach steht im [Etappenstand](etappenstand.md). Dieser Bericht bleibt als Beleg der Vorschau unverändert.

Stand für Lars' Vorschau-Freigabe. Gemergt und live ist nur der Hotfix B-1 (#124, `4aebb2e`). Alles andere liegt als Draft.
V10-Gate zu, Schalter `PANEL_DATENKERN_ENABLED` aus, live gelten weiter Classic 149 €, Signature 349 €, Ceramic 899 €.

## Stand der Pull Requests

| Repo | PR | Inhalt | Spitze des Stapels |
|---|---|---|---|
| Panel | #104 bis #121 | Preis-Engine V10, Datenkern mit Freigaben, Seite „Webseite & Preise“, signierte Fassung (#118), Kundenweg mit Einladungslink (#119), Editor „Preise, Texte & Fotos“ (#120), Karten und Fotos (#121) | – |
| Panel | #122 | Sicherheit B-1 bis B-9 (B-5 Fotos ohne EXIF beim Ausliefern, B-6 Editor nur Lars, B-7 KI nur eigene Entwürfe, B-8 geprüft), `main` (Hotfix) eingemischt | – |
| Panel | #123 | Texte, FAQ und SEO aus #125 als Entwürfe, Fassung trägt Texte und FAQ; Preis-Engine Grok Runde 2 | **ja** |
| Webseite | #126 | Fassung lesen, Preis-Konfigurator, Gegenprüfung Grok Runde 1 und 2 | – |
| Webseite | #127 | Erklärungen, Fotos, Texte, FAQ, SEO aus der Fassung; enthält #126 und `main` | – |
| Webseite | #128 | Meta-Pixel nach Einwilligung (nur white-gloss.de, kein Advanced Matching), Datenschutz 6b | **ja**, `[Sandbox]` |

**CI-Stand (22.12.2026, früh):**
- Panel `f29cc1d` (#123): `check` und `browser` grün. Release übersprungen (kein `main`).
- Webseite `6c38d820` (#126): alle sechs Prüfungen grün, auch `lighthouse` nach einem Re-run.
- Webseite `80f4acee` (#127): `verify` rot nur in `package-lighthouse`: Handy `/pakete/signature` Leistung 98, Schwelle 99. Lauf 1 traf `/pakete/classic` mit 98. Konfigurator-Prüfung bestanden. Kein weiterer Re-run, Schwelle bleibt. `lighthouse` gegen die Live-Seite: `NO_FCP` (Netz des Prüfrechners), nicht wiederholt.
- Webseite `82a324ed` (#128, enthält #127): `verify` bis zum Abbruch durch den nächsten Push grün, darin `package-lighthouse passed` mit Handy-Leistung **99** auf `/pakete/classic`, `/signature`, `/ceramic`. Die 98 auf #127 ist also Schwankung des Prüfrechners, kein Fehler im Code. Schwelle 99 unverändert.
- Webseite `ea5e0924` (#128, Danke-Seiten-Fix): **alle sechs Prüfungen grün** (`verify`, `lighthouse`, `unit`, `schema`, `studio`, `cross-browser`). In `verify`: Design-Wächter PASS, `package-lighthouse` Handy 99 auf allen drei Paketseiten, `konfigurator`, `consent-startup`, `booking-ui`, `booking-recovery` bestanden.
- **Einziger roter Punkt im Stapel:** #127 `80f4acee` `verify` wegen Lighthouse Handy 98 statt 99. Derselbe Code liegt in #128 und erreicht dort 99. Schwelle bleibt 99, kein weiterer Re-run.

## Klickbare Vorschau
- **Webseite:** In #127 das CI-Artefakt „White-Gloss-Vorschau“ laden, `node Start.mjs`, dann `/konfigurator`. Absenden ist nur simuliert.
- **Panel:** Das Panel wird nicht lokal gestartet (Betreiberregel). Beleg sind die Bilder aus dem echten Browser-Test auf dem GitHub-Runner (Artefakt `panel-browser-evidence`).

## Bilder

### Konfigurator (Webseite)
| Schritt | 390 | 1366 |
|---|---|---|
| Zustand | ![](bilder-7g/390-1-zustand.jpg) | ![](bilder-7g/1366-1-zustand.jpg) |
| Leistungen | ![](bilder-7g/390-2-leistungen.jpg) | ![](bilder-7g/1366-2-leistungen.jpg) |
| Übersicht | ![](bilder-7g/390-3-uebersicht.jpg) | ![](bilder-7g/1366-3-uebersicht.jpg) |
| Übergabe | ![](bilder-7g/390-4-uebergabe.jpg) | ![](bilder-7g/1366-4-uebergabe.jpg) |
| Kontakt | ![](bilder-7g/390-5-kontakt.jpg) | ![](bilder-7g/1366-5-kontakt.jpg) |
| Ergebnis | ![](bilder-7g/390-6-ergebnis.jpg) | ![](bilder-7g/1366-6-ergebnis.jpg) |
| Texte aus der Fassung | ![](bilder-7t/390-7-fassung-zustand.jpg) | ![](bilder-7t/1366-7-fassung-zustand.jpg) |
| FAQ aus der Fassung | ![](bilder-7t/390-9-fassung-faq.jpg) | ![](bilder-7t/1366-9-fassung-faq.jpg) |
| Übersicht nach Grok Runde 2 (`6c38d820`) | ![](bilder-gesamt/konfigurator-grok2-390-3-uebersicht.jpg) | ![](bilder-gesamt/konfigurator-grok2-1366-3-uebersicht.jpg) |
| Ergebnis nach Grok Runde 2 | ![](bilder-gesamt/konfigurator-grok2-390-6-ergebnis.jpg) | ![](bilder-gesamt/konfigurator-grok2-1366-6-ergebnis.jpg) |

Prüfergebnis CI (`verify`, Lauf 50978495681, 390 und 1366): „Transporter + Ceramic + Tierhaare stark: Preis nach Prüfung“, „Classic + Lack stark: Richtwert 169 €“, „Luxus: Preis nach Prüfung“ (ohne Dauer), „Oldtimer: Preis nach Prüfung“. Konfigurator-Prüfung auf #126 und #127 grün (#127: 51 Prüfungen bestanden).

### Editor (Panel, nur Betreiber)
| Ansicht | 390 | 1366 |
|---|---|---|
| Preise, Texte & Fotos | ![](bilder-gesamt/390-editor.jpg) | ![](bilder-gesamt/1366-editor.jpg) |
| Veröffentlichen | ![](bilder-gesamt/390-editor-veroeffentlichen.jpg) | ![](bilder-gesamt/1366-editor-veroeffentlichen.jpg) |
| Mitarbeiter: nur ansehen (B-6, CI `f29cc1d`, Lauf 50982006073) | ![](bilder-gesamt/390-mitarbeiter-nur-ansehen.jpg) | ![](bilder-gesamt/1366-mitarbeiter-nur-ansehen.jpg) |

### Kundenweg (Panel, synthetische Testdaten)
Der Panel-Browser-Test fotografiert Desktop mit 1440 statt 1366 Pixel Breite.

| Schritt | 390 | 1440 |
|---|---|---|
| 1. Anfrage eingegangen (eigener Bereich) | ![](bilder-gesamt/390-kunde-1-anfrage.jpg) | ![](bilder-gesamt/1440-kunde-1-anfrage.jpg) |
| 2. Passwort selbst festlegen (Link aus der Mail, 24 Stunden) | ![](bilder-gesamt/390-kunde-2-passwort.jpg) | ![](bilder-gesamt/1440-kunde-2-passwort.jpg) |
| 3. Link öffnet genau die eigene Anfrage | ![](bilder-gesamt/390-kunde-3-eigene-anfrage.jpg) | ![](bilder-gesamt/1440-kunde-3-eigene-anfrage.jpg) |
| 4. Kundenportal und Wunschtag | ![](bilder-gesamt/390-kunde-4-portal.jpg) | ![](bilder-gesamt/1440-kunde-4-portal.jpg) |

### Meta-Pixel (Webseite, #128)
| Cookie-Hinweis nennt das Meta-Pixel (390) |
|---|
| ![](bilder-gesamt/390-cookie-banner-meta.jpg) |

- Bild aus der CI-Prüfung `consent-startup` (Stand `82a324ed`). Desktop und Datenschutz-Abschnitt 6b sind nicht im CI-Export. Eigene Bilder bräuchten einen lokalen Start der Seite, der ist verboten. Text von 6b steht im Diff von #128.
- Lädt nur nach „Akzeptieren“ und nur auf `white-gloss.de`. In der Vorschau und in CI sendet das Pixel nie.
- Danke-Seite: Vor dem Wechsel auf `/danke?vorgang=WG-…` pausiert das Pixel (`consent revoke`). Die Vorgangsnummer erreicht Meta nicht. Vorher war das eine Grenze, jetzt behoben.

## Sicherheit
- B-1 bis B-4 und EXIF erledigt. B-1 ist live (Beleg im Bericht 7K).
- B-5 bis B-9 (Gegenprüfung Antigravity, festgelegt im Bericht 7K):
  - **B-5 behoben:** Fotos verlassen das Panel ohne Standort- und Kameradaten, auch Altbestand (WhatsApp, Auftragsfotos, Kundenportal, Chat, Geschäftskundenportal, Befundfotos). Das gespeicherte Original bleibt für die Buchhaltung unverändert.
  - **B-6 behoben:** Mitarbeiter sehen „Webseite & Preise“ nur noch, ändern nichts, auch keine Texte oder FAQ.
  - **B-7 behoben:** KI ändert nur ihre eigenen Entwürfe, nie die von Lars, vom System oder einer anderen KI.
  - **B-8 geprüft, keine Lücke:** `/auth/request` + `/auth/redeem` ist die bestehende Portal-Anmeldung mit Link **und** PIN per Mail, legt kein Konto an. Entscheidung Lars (Punkt 8 unten).
  - **B-9:** eigene Prüfung E-1 bis E-7: fünf Stellen in Ordnung, eine behoben (E-6), ein Hinweis (E-7).
- Details im Bericht `2026-12-22-etappe-7k-sicherheit.md`.

## Kleine Entscheidungen, selbst getroffen
- Kundenzugang sagt jetzt „Zugangslink anfordern“ statt „Zugangsdaten anfordern“. Grund: Nach B-1 kommt nur noch ein Link, nie ein Passwort.
- Tote Helfer für Passwort-Mails entfernt. Grund: Kein Weg zurück zum Klartext-Passwort per Mail.
- WhatsApp-Archiv: Original bleibt gespeichert, angezeigt wird nur die bereinigte Fassung (B-5). Grund: Dieselbe Datei kann ein Buchhaltungsbeleg sein, ein Bereinigen der Datei würde ihn verändern.
- Konfigurator (Grok Runde 2): „Richtwert“ bei Lack stark ohne Lackaufschlag, „Preis nach Prüfung“ bei Transporter + Ceramic + Extra stark, „Dauer nach Prüfung“ bei Luxus/Oldtimer. Grund: lieber kein Preis als ein falscher.
- Regel L1 geändert: Extras auf „stark“ zählen für die Kein-Preis-Regel wie starke Verschmutzung. Grund: Befund Grok.
- Live-Stand (`main` mit Hotfix) in den Stapel gemischt. Grund: Die Vorschau zeigt genau „live plus neu“.
- #127 trägt `[Sandbox]`. Grund: Nur so baut die CI die klickbare Vorschau des ganzen Webseiten-Stands.

## Offene Entscheidungen für Lars
1. **Vorschau-Freigabe.** Danach Merge der Stapel von unten nach oben (Panel #104 bis #123, Webseite #123/#124 bis #127). Erst danach separat: Schalter `PANEL_DATENKERN_ENABLED` an.
2. **V10-Gate öffnen** (Classic 169 €, Signature 379 €, Ceramic 899 €, Leasing ab 349 €). Eigenes „Live gehen“, bis dahin live 149/349/899.
3. **Texte aus #125:** Entwürfe im Editor prüfen, aktivieren, veröffentlichen. Die FAQ „Gelten 169 € schon live?“ ist bewusst weggelassen.
4. **Feiertage:** Gesperrt sind 24. bis 26.12., 31.12. und 01.01. Weitere Feiertage in Baden-Württemberg auch sperren?
5. **Alcantara und Dachhimmel:** Es zählt nur der höhere Betrag (ersetzt die frühere Regel L4, Summe). Bestätigen?
6. **WhatsApp-Archiv:** Original bleibt gespeichert, Anzeige bereinigt (B-5). Bestätigen?
7. **Vorschlagspasswort** hat 7 Zeichen (seit 28.11. live, Anmeldung ratenbegrenzt). So lassen oder auf 15 anheben?
8. **B-8 Portal-Anmeldung mit Link + PIN:** (a) so lassen, empfohlen, gleich stark wie die Einladung, Altkunden behalten Zugang; (b) nur für Kunden mit angenommener Einladung; (c) ganz schließen, Portal nur mit Passwort.
9. **Hinweis Adresse:** Das Kundenportal zeigt in der Fußzeile „Amistal 27, Horb am Neckar“ und als Standort Loßburg. Ob das so gewollt ist: **Nicht verifiziert.**
10. **Mitarbeiter-Häkchen „Webseite & Preise“** heißt jetzt „nur ansehen“ (B-6). Wer es schon hat, sieht weiter, ändert aber nichts mehr. Bestätigen?
11. **Meta-Pixel (#128) nach Freigabe:** Im Events Manager „Automatischer erweiterter Abgleich“ und „Automatische Ereignisse“ ausschalten. Erst dann Test-Events mit dem Meta Pixel Helper auf der Live-Seite. Datenschutz 6b rechtlich gegenlesen lassen. Folge der Danke-Seiten-Sperre: Nach einer Anfrage zählt Meta in dieser Sitzung keine weiteren Seitenaufrufe.
12. **Google-Tag auf `/auftragsstatus` (heute schon live, nicht Teil von #128):** Laut Code lädt der Google-Tag nach „Akzeptieren“ auch auf `/auftragsstatus?vorgang=…&token=…`, ohne Sperre für diese Seite (`src/lib/googleTag.ts`). Der Standard-Aufruf `config` meldet dabei die volle Adresse, also mit Zugangsschlüssel. Ob Google ihn wirklich erhält: **Nicht verifiziert.** Empfehlung: kleiner Hotfix gegen `main` wie bei B-1 (Google-Tag auf `/auftragsstatus`, `/login`, `/admin` nicht laden), getrennt freigeben.
