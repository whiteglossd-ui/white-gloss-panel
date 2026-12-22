# Gesamt-Vorschau 22.12.2026 – Webseite vorne, Panel als Zentrale (nicht live)

Stand für Lars' Vorschau-Freigabe. Gemergt und live ist nur der Hotfix B-1 (#124, `4aebb2e`). Alles andere liegt als Draft.
V10-Gate zu, Schalter `PANEL_DATENKERN_ENABLED` aus, live gelten weiter Classic 149 €, Signature 349 €, Ceramic 899 €.

## Stand der Pull Requests

| Repo | PR | Inhalt | Spitze des Stapels |
|---|---|---|---|
| Panel | #104 bis #121 | Preis-Engine V10, Datenkern mit Freigaben, Seite „Webseite & Preise“, signierte Fassung (#118), Kundenweg mit Einladungslink (#119), Editor „Preise, Texte & Fotos“ (#120), Karten und Fotos (#121) | – |
| Panel | #122 | Sicherheit B-1 bis B-4, EXIF, WhatsApp-Fotos, eigene Prüfung E-1 bis E-7, `main` (Hotfix) eingemischt | – |
| Panel | #123 | Texte, FAQ und SEO aus #125 als Entwürfe, Fassung trägt Texte und FAQ | **ja** |
| Webseite | #126 | Fassung lesen, Preis-Konfigurator, Gegenprüfung Grok | – |
| Webseite | #127 | Erklärungen, Fotos, Texte, FAQ, SEO aus der Fassung; enthält #126 und `main` | **ja**, `[Sandbox]` |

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

### Editor (Panel, nur Betreiber)
| Ansicht | 390 | 1366 |
|---|---|---|
| Preise, Texte & Fotos | ![](bilder-gesamt/390-editor.jpg) | ![](bilder-gesamt/1366-editor.jpg) |
| Veröffentlichen | ![](bilder-gesamt/390-editor-veroeffentlichen.jpg) | ![](bilder-gesamt/1366-editor-veroeffentlichen.jpg) |

### Kundenweg (Panel, synthetische Testdaten)
Der Panel-Browser-Test fotografiert Desktop mit 1440 statt 1366 Pixel Breite.

| Schritt | 390 | 1440 |
|---|---|---|
| 1. Anfrage eingegangen (eigener Bereich) | ![](bilder-gesamt/390-kunde-1-anfrage.jpg) | ![](bilder-gesamt/1440-kunde-1-anfrage.jpg) |
| 2. Passwort selbst festlegen (Link aus der Mail, 24 Stunden) | ![](bilder-gesamt/390-kunde-2-passwort.jpg) | ![](bilder-gesamt/1440-kunde-2-passwort.jpg) |
| 3. Link öffnet genau die eigene Anfrage | ![](bilder-gesamt/390-kunde-3-eigene-anfrage.jpg) | ![](bilder-gesamt/1440-kunde-3-eigene-anfrage.jpg) |
| 4. Kundenportal und Wunschtag | ![](bilder-gesamt/390-kunde-4-portal.jpg) | ![](bilder-gesamt/1440-kunde-4-portal.jpg) |

## Sicherheit
- B-1 bis B-4 und EXIF erledigt. B-1 ist live (Beleg im Bericht 7K).
- B-5 bis B-9: **Nicht verifiziert – Bericht liegt nicht vor.** Ersatzweise eigene Prüfung E-1 bis E-7: fünf Stellen in Ordnung, eine behoben (E-6), ein Hinweis (E-7). Details im Bericht `2026-12-22-etappe-7k-sicherheit.md`.
- WhatsApp: Fotos, die einem Auftrag zugeordnet werden, ohne Metadaten. Das Archiv im Chatverlauf bleibt Original.

## Kleine Entscheidungen, selbst getroffen
- Kundenzugang sagt jetzt „Zugangslink anfordern“ statt „Zugangsdaten anfordern“. Grund: Nach B-1 kommt nur noch ein Link, nie ein Passwort.
- Tote Helfer für Passwort-Mails entfernt. Grund: Kein Weg zurück zum Klartext-Passwort per Mail.
- WhatsApp-Archiv nicht bereinigt. Grund: Dieselbe Datei kann ein Buchhaltungsbeleg sein, ein Bereinigen würde ihn verändern.
- Live-Stand (`main` mit Hotfix) in den Stapel gemischt. Grund: Die Vorschau zeigt genau „live plus neu“.
- #127 trägt `[Sandbox]`. Grund: Nur so baut die CI die klickbare Vorschau des ganzen Webseiten-Stands.

## Offene Entscheidungen für Lars
1. **Vorschau-Freigabe.** Danach Merge der Stapel von unten nach oben (Panel #104 bis #123, Webseite #123/#124 bis #127). Erst danach separat: Schalter `PANEL_DATENKERN_ENABLED` an.
2. **V10-Gate öffnen** (Classic 169 €, Signature 379 €, Ceramic 899 €, Leasing ab 349 €). Eigenes „Live gehen“, bis dahin live 149/349/899.
3. **Texte aus #125:** Entwürfe im Editor prüfen, aktivieren, veröffentlichen. Die FAQ „Gelten 169 € schon live?“ ist bewusst weggelassen.
4. **Feiertage:** Gesperrt sind 24. bis 26.12., 31.12. und 01.01. Weitere Feiertage in Baden-Württemberg auch sperren?
5. **Alcantara und Dachhimmel:** Es zählt nur der höhere Betrag (ersetzt die frühere Regel L4, Summe). Bestätigen?
6. **WhatsApp-Archiv** bleibt Original. Bestätigen?
7. **Vorschlagspasswort** hat 7 Zeichen (seit 28.11. live, Anmeldung ratenbegrenzt). So lassen oder auf 15 anheben?
8. **B-5 bis B-9:** Antigravity-Text nachreichen, dann gezielt prüfen.
9. **Hinweis Adresse:** Das Kundenportal zeigt in der Fußzeile „Amistal 27, Horb am Neckar“ und als Standort Loßburg. Ob das so gewollt ist: **Nicht verifiziert.**
