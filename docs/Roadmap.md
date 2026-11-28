# Roadmap Betriebspanel

Stand: 27.11.2026. Die ursprüngliche Prüfbasis war Code auf `main` (`e41906e`) und
GitHub-Lauf 42891989349. Neuere Änderungen auf `sandbox/ki-assistent` sind noch nicht veröffentlicht.

## Arbeitsweise

Es wird immer nur eine Hauptaufgabe bearbeitet. Jede Aufgabe durchläuft:

1. Analyse
2. Planung
3. Freigabe
4. Umsetzung
5. Technische Tests (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`,
   `node --check dist/server/index.js`, Browserprüfung auf dem GitHub-Runner)
6. Anwender-Test (UI-Tests mit synthetischen Daten, Browser-Screenshots, Testbereich)
7. Online-Stellung über `main` und den Job **Hostinger panel release**
8. Überwachung
9. Abschluss mit getrenntem Bericht: implementiert, getestet, veröffentlicht, live geprüft

Betreiberentscheidung vom 03.11.2026: Der Agent gibt die Aufgaben dieser Liste nach
erfolgreichen Prüfungen selbst frei und stellt sie online. Der Betreiber arbeitet allein;
die Rollen bleiben Betreiber, Kunde und Steuerberater.

## Reihenfolge

| Nr. | Aufgabe | Priorität | Stand |
| --- | --- | --- | --- |
| V0 | Dokumentation an den belegten Hostinger-Releaseweg angleichen | Kritisch | veröffentlicht (PR #38) |
| V1 | Handlungszentrale auf der Übersicht: alle fälligen Schritte in einer Liste, Monatszahlen statt Gesamtsumme, Arbeitsvorrat nach Dringlichkeit, Wiedervorlagen abhaken ([Details](Handlungszentrale.md)) | Hoch | Liste veröffentlicht (PR #39); Abhaken in Prüfung |
| V8 | „Nächster Schritt“ an einer Stelle führen, ungenutzte `premium.*`/`agency.css` entfernen | Mittel | ungenutzte Dateien entfernt; Releaseprüfung auf aktive Paneldateien umgestellt |
| V2 | Auftragsdetail mit einer statt zwei Navigationen (Ablaufschritte und Reiter zusammenführen) | Hoch | eine gemeinsame Tab-Leiste; Angebot und Termin liegen im selben Bereich |
| V3 | WhatsApp und Panelchat unter „Nachrichten“ bündeln | Hoch | Desktop und Handy zeigen beide Kanäle in einer Liste mit Ungelesenfilter und Antworten im Gespräch. Geräte-Push öffnet die Unterhaltung. E-Mails liegen im [Communication Center](Communication-Center.md). |
| V16 | Fotos, Emojis und Dateien im Gespräch anzeigen und Dokumente zentral zuordnen | Hoch | Unter „Dokumente“ findet der Betreiber auch ältere Dateien. Die automatische Zuordnung berücksichtigt vorhandene Auftragsbezüge. Der Betreiber kann die Inhaltsauswertung für PDF- und Bilddateien verwalten und Zuordnungen korrigieren. |
| V17 | Belege automatisch übernehmen und freitags bearbeiten | Hoch | Erkennt die KI im Inhalt einer eingehenden E-Mail- oder WhatsApp-Datei eine Rechnung oder Quittung, landet sie ohne Rückfrage ungeteilt in der Beleg-Inbox. Die Freitagsmappe trennt Rechnungen, Barbelege und Prüffälle. Freitags ab 8 Uhr kommen Push und E-Mail an den Betreiber. Zuordnung, Buchung und Kanzleifreigabe bleiben beim Betreiber. |
| V18 | WhatsApp-Gespräch wie Panelchat, PDF-Vorschau im Chat, KI-Schreibhilfe | Hoch | Blasen, Tagestrenner und runde Eingabe wie im Panelchat; Enter bleibt Zeilenumbruch. PDFs zeigen die erste Seite im Chat und öffnen im Vollbild mit Zoom. KI-Vorschlag (WhatsApp) und „Text verbessern“ (WhatsApp, E-Mail) füllen nur den Entwurf; gesendet wird weiterhin nur per Klick. |
| V5 | Navigation straffen: gefilterte Auftragslisten zusammenführen | Mittel | umgesetzt: Anfragen, Laufend und Abgeschlossen filtern dieselbe Auftragsliste; Anfragealter sichtbar |
| V7 | Übersicht fälliger Mahnstufen | Mittel | auf `sandbox/ki-assistent` umgesetzt; Prüfung und Veröffentlichung offen |
| V6 | Offene Angebote nachfassen (Liste, Erinnerung nur mit Versandfreigabe) | Mittel | Liste und ausdrückliche einmalige Betreiber-Erinnerung auf `sandbox/ki-assistent` umgesetzt; Prüfung und Veröffentlichung offen |
| V12 | Rechnungsregister zeigt Rohstatus „unpaid“ statt „Offen“ (`invoiceRegister()` in `public/app.js` nutzt die Bezeichnungen aus `public/invoice-ui.js` nicht) | Mittel | umgesetzt: gemeinsame Statusbezeichnungen aus `public/invoice-ui.js`; erneute Sichtprüfung offen |
| V13 | Externe Datensicherung prüfen: Panel-Backup liegt nur auf dem VPS (`/var/lib/white-gloss-panel`, Dienst ohne Netzwerk). Laut Betreiber sind Hostinger-Sicherungen aktiv; Umfang und Wiederherstellung sind ungeprüft | Mittel | offen, Betreiber |
| V11 | Abhängigkeiten aktualisieren (`exceljs`-Kette, 8 mittlere Audit-Hinweise) | Niedrig | Neu geprüft: `exceljs` 4.4.0, `npm audit` 0 Hinweise; kein sicherheitsbedingtes Update nötig. Gesamtprüfungen laufen. |
| V14 | Optik „Obsidian & Platin“ für alle Oberflächen, Vor-Ort-App zuerst ([Details](Obsidian-und-Platin.md)) | Hoch | umgesetzt (PR #48); Widerrufsseiten auf Arbeitsbranch ergänzt, Browserprüfung offen |
| V15 | Panel auf dem Handy wie eine iOS-App: Tab-Leiste, Kopfleiste, Schrift, Listen, Auftragsdetail, Communication Center ([Plan](plans/2026-11-10-wg-ios-001.md)) | Hoch | Phase 1 bis 5 veröffentlicht (PR #81, #82, #83, #84, #89, #90, #91); Phase 6a in Prüfung |
| V9 | `public/app.js` in Module aufteilen | Niedrig | offen |
| V10 | Daten beim Aktualisieren gezielt nachladen | Niedrig | Das sichtbare Betreiberpanel prüft alle vier Sekunden, welche Bereiche sich geändert haben. Bei Geräte-Push und beim Zurückkehren ins Panel prüft es sofort. |

Entfallen: Mitarbeiterkonten und Rollen (V4). Der Betrieb hat keine Mitarbeiter
(Betreiberantwort vom 03.11.2026 bestätigt).

Grundlage und Belege aller Punkte: [Bestandsaufnahme](Bestandsaufnahme.md).

## Ergänzungen auf `sandbox/ki-assistent`

- Elektronischer Vertragswiderruf mit zweistufigem Formular, Eingangsbestätigung und Betreiberhinweis; rechtliche Texte und Fristen sind **rechtlich zu prüfen**.
- Kundenmail bei neuem Terminvorschlag nur nach bestehender Versandfreigabe; Zustellstatus ist gesondert zu prüfen.
- Lesende Übersicht fälliger Mahnstufen und offener Angebote; keine Aktion aus der Übersicht versendet eine Mail.
- V11: `npm audit` meldet am 27.11.2026 null Hinweise; `exceljs` 4.4.0 ist die aktuelle Hauptversion der Kette. Ein Versionswechsel ist nicht erforderlich.
- V13 bleibt bis zum externen Wiederherstellungstest offen.
