# Etappe 7T – Texte, FAQ und SEO aus dem Textpaket #125 über Editor und Fassung

Stand: 22.12.2026 · Draft, nichts live, Schalter aus, V10-Gate zu.
Grundlage: Webseiten-PR #125 (`docs/konfigurator-texte-seo-testpaket.md`), Auftrag „Gegenprüfung Grok“ (O-6-1-Anschluss).

## Ergebnis

| Teil | Was | Warum |
|---|---|---|
| Vorlage | `src/konfigurator-texte-vorlage.mjs`: 17 Bausteine `konfigurator:<schlüssel>`, Seite `/konfigurator` (SEO), 9 FAQ | Texte aus #125 stehen im Panel und sind dort bearbeitbar, nicht fest im Webseiten-Code. |
| Nur Entwurf | `seedKonfiguratorTexte` beim Einschalten: Status `entwurf`, `ON CONFLICT DO NOTHING` | Nichts geht ohne Lars online. Ein zweiter Start doppelt nichts und überschreibt keine Änderung. |
| Keine Preise im Text | Preise nur als `{preis:classic|signature|ceramic|leasing}` | Faktenwächter sperrt Ziffern mit €. Die Webseite setzt den Preis aus derselben Fassung ein: Text und Preisliste können nie auseinanderlaufen. |
| SEO | Seite `/konfigurator` (Art „seite“): Titel, Beschreibung, Fokus „Fahrzeugaufbereitung Horb“, Schema `WebPage` | Nutzt die vorhandenen SEO-Felder. FAQPage-Markup baut die Webseite aus der veröffentlichten FAQ, nur wenn es FAQ gibt. |
| FAQ | `shown_on ["/konfigurator"]` | Panel prüft: FAQ nur auf einer aktiven Seite. Aktivieren ohne aktive Seite wird abgelehnt, nichts gespeichert. |
| Fassung | `live.texte` (`{key,text}`) und `live.faq` (`{frage,antwort}`), nur aktive Einträge | Ein Weg für alles: Entwurf → Vorschau → Veröffentlichen. Fremde Schlüssel kommen nicht in die Fassung. |
| Webseite (#127, `8c49d03`) | prüft beide Felder strikt (nur beide zusammen, feste Schlüssel, nur gültige Platzhalter); ohne Fassung eins zu eins | Panel-Ausfall oder alter Panel-Stand ändert nichts an der Seite. |

Weggelassen: FAQ „Gelten 169 € schon auf der Live-Seite?“ aus #125. Grund: Aussage ist zeitabhängig (V10-Gate) und wäre nach dem Livegang falsch.

## Tests

- Panel: W6 (Vorlage nur Entwurf, Faktenwächter für alle 27 Zeilen, keine Preise, Entwurf nie in der Fassung, FAQ ohne Seite abgelehnt, nach Freigabe Texte und FAQ in der Fassung), W7 (nur feste Schlüssel, SEO nur aus der Seite, KI darf Texte vorschlagen), F4/W3 (Vertrag mit `texte`/`faq`), 2E-3-Migration (alte Zeilen unverändert, neue nur Entwürfe).
- Panel gesamt: 1875 bestanden, 2 rot vor dieser Anpassung: 2E-3-Migration (angepasst, jetzt grün) und der bekannte Root-Container-Test „panel data directories …“ (läuft nur im Container als root rot, CI grün).
- Webseite: 1072/1072, Lint, Typecheck, Build, `check:design-content` grün. QA-Browserprüfung mit Probe-Texten und Bild `9-fassung-faq` (390/1366) läuft in der CI.

## Offene Punkte

- O-7T-1: Lars prüft die Entwürfe im Editor (Inhalte, FAQ), setzt sie aktiv und veröffentlicht erst nach „Live gehen“.
- O-7T-2: Antworten mit „ab {preis:…}“ zeigen nach V10-Livegang die V10-Preise. Vorher bleibt das Gate zu, die Fassung ist leer.

## Bilder (CI Webseite `8c49d03`, Probe-Fassung, keine echten Inhalte)

`docs/panel-zentrale/bilder-7t/`: `390/1366-7-fassung-zustand.jpg` (Einleitung und Innenraum-Tipp aus der Fassung, oben zugeschnitten), `390/1366-9-fassung-faq.jpg` (Ausschnitt FAQ unter dem Konfigurator).
Konfigurator-QA in diesem Lauf: 47 Prüfungen bestanden.
