# Bestandsaufnahme des Betriebspanels

Stand: 27.11.2026. Ursprüngliche Ausgangsbasis: Code auf `main` (`e41906e`), Dokumentation, Tests und
GitHub-Lauf 42891989349. Ergänzungen auf `sandbox/ki-assistent` sind unveröffentlicht. Nicht
Geprüftes ist als offen markiert. Die Reihenfolge der Aufgaben steht in der [Roadmap](Roadmap.md).

## Prüfbasis

- 6 bisherige Seiten: `/`, `/vor-ort`, `/kunde`, `/chat`, `/buchhaltung`, `/kanzlei`;
  der Arbeitsbranch ergänzt die zweistufige Widerrufsseite. Oberfläche ohne Framework.
- Eigene Node-22-Laufzeit (`server/start.mjs`), SQLite mit 88 Tabellen (`src/schema.mjs` und
  `server/*.mjs`). Aufträge liegen als JSON in `orders.data`.
- Prüfungen ohne Website-Server: lint, typecheck, `npm test`, build, `node --check`.
  Browserprüfungen laufen nur auf dem GitHub-Runner.
- In der aktuellen Cloud-Sandbox scheitern zwei Tests in `tests/deploy-installer.test.mjs`,
  weil `/etc/passwd`, `/etc` und `/` dort als UID 65534 statt root erscheinen. Die
  Installerschutzprüfung darf dafür nicht abgeschwächt werden; der GitHub-Runner
  muss diese beiden Tests in seiner normalen Dateisystemumgebung prüfen.
- Ein Merge auf `main` wird automatisch veröffentlicht (Job „Hostinger panel release“, siehe
  [Hostinger-Umzug](Hostinger-Umzug.md)).

## Bereiche

### Dashboard („Übersicht“)
- **Stand:** Handlungszentrale „Heute zu erledigen“ (`public/action-center.mjs`, PR #39),
  Kennzahl „Zahlungen · Monat“, Arbeitsvorrat nach Dringlichkeit, Systemleiste.
- **Stärken:** Liest nur, ein Klick öffnet den passenden Auftragsbereich.
- **Schwächen:** Wiedervorlagen ließen sich nicht abhaken; behoben mit „Wiedervorlage erledigen“
  ([Handlungszentrale](Handlungszentrale.md)). Fällige Mahnstufen fehlen (Roadmap V7).

### Navigation
- **Stand:** Aufträge erscheinen als eine Liste mit Gruppenfiltern für Anfragen, laufende und
abgeschlossene Arbeit. Die mobile Leiste enthält Start, Mail, Nachrichten und Aufträge;
weitere Bereiche liegen unter „Mehr“ (`menus`, `navigationSections` in `public/app.js`).
- **Stärken:** Gruppen merken ihren Zustand, Tastatur und Fokus sind geprüft.
- **Stand:** Die früher getrennten Einstiege Kundenanfragen, Laufende und Alle Aufträge sind
zusammengeführt. „Nachrichten“ ist mobil direkt erreichbar.

### Kunden
- **Stand:** Karten mit Suche, Kundenakte als Fenster mit Fahrzeugen und Aufträgen
  (`customersPage`, `customerModal`). Tabellen `customers`, `vehicles`, `customer_orders`.
- **Stärken:** Löschen per Trigger gesperrt, Versionen, Anrufen/WhatsApp/Navigation.
- **Schwächen:** Keine eigene Kundenseite, kein Umsatz und keine offenen Posten je Kunde.

### Fahrzeuge
- **Stand:** Teil der Kundenakte. Protokolle mit Lackschichtdicke, Schadensskizze und Fotos
  (`public/protocol-form.js`).
- **Schwächen:** Keine Behandlungshistorie je Fahrzeug.

### Anfragen
- **Stand:** Website-Import (`website_inbox`), WhatsApp-Übernahme, manuell, Vor-Ort-Sofortbuchung.
- **Stärken:** Prüfung und Dublettenschutz (`website_id UNIQUE`).
- **Stand:** Die gemeinsame Auftragsliste zeigt bei offenen Anfragen auch ihr Alter.

### Angebote
- **Stand:** Preisprüfung mit Katalog, Link mit PIN, gemeinsame Unterschrift für Angebot und
  Termin, Ersatzangebote. 14 Tage gültig, danach automatisch „Abgelaufen“ (`src/domain.mjs`).
- **Stärken:** Unterschriebene Fassungen bleiben unverändert.
- **Schwächen:** Kein Nachfassen vor Ablauf außer dem Hinweis 48 h vorher (V6).

### Termine
- **Stand:** Monatskalender, Google-Abgleich, Vorschlag und Bestätigung, Erinnerung 72 h vorher.
- **Stärken:** Trigger `no_overlap_*` verhindert Überschneidungen in der Datenbank.
- **Hinweis:** Der Trigger verbietet jede Überschneidung. Für einen Betrieb ohne Mitarbeiter
  passt das (Betreiberantwort 03.11.2026).

### Aufträge
- **Stand:** 10 Status, serverseitige Logik (`transition`), Versionen, Änderungsprotokoll,
  Papierkorb, Testbereich. Die sechs Auftragsbereiche teilen sich eine Tab-Leiste; Angebot und
  Termin liegen im selben Bereich. „Nächster Schritt“ ist an einer Stelle definiert (V2, V8).

### Rechnungen
- **Stand:** Qonto, Nummer = WG-Nummer, Summenprüfung, Mehrarbeitsentwurf, Kundenlink.
- **Stärken:** Schutz vor Doppelrechnung und Doppelversand.
- **V12:** Das Rechnungsregister verwendet die gemeinsamen deutschen Statusbezeichnungen aus `public/invoice-ui.js`; erneute Sichtprüfung offen.

### Zahlungen
- **Stand:** Bar, Karte, Überweisung; korrigieren und stornieren (`cancelledAt`); Qonto-Abgleich.
- **Stärken:** Überzahlungsschutz, Verlauf bleibt erhalten.

### Mahnwesen
- **Stand:** 3 Stufen ohne Gebühren, automatisch nur mit Freigabe (`server/qonto-billing.mjs`).
- **V7 auf Arbeitsbranch:** Die fällige Stufe wird mit `reminderPlan` aus `server/qonto-billing.mjs`
  für die lesende Übersicht zusammengeführt (`server/overview-work.mjs`). Versand bleibt eine getrennte Aktion.

### Kommunikation
- **Stand:** Kundenchat, WhatsApp Business API, Communication Center für E-Mail (PR #41,
  [Details](Communication-Center.md)), vorbereitete Hermes-Leseintegration
  ([Details](Hermes-Integration.md)), Web-Push.
- **Schwächen:** Kein gemeinsamer Posteingang über alle Kanäle (V3).

### Aufgaben
- **Stand:** Kein eigenes Aufgabenmodul. Wiedervorlagen sind Notizen mit Datum (`notes[].followUp`).
- **Behoben:** Wiedervorlagen lassen sich abhaken (`followUpDone`).
- **Offen:** Aufgaben ohne Auftrag.

### Mitarbeiter
- **Stand:** Nicht vorhanden. Rollen sind Betreiber, Kunde und Kanzlei.
- **Entscheidung:** Kein Bedarf (Betreiberantwort 03.11.2026, Roadmap V4 entfallen).

### Kundenportal
- **Stand:** `/kunde` mit Link und PIN, Status, Unterschriften, Termin, Extras, Chat,
  Dokumente, Rechnung, Bewertung, B2B-Bereich (`server/portal.mjs`).
- **Arbeitsbranch:** Ein neuer Terminvorschlag erzeugt bei bestehender Versandfreigabe eine Kundenmail.
  Die Datenschutzdokumentation nennt Hostinger als Speicherort. Texte und Fristen sind rechtlich zu prüfen.
- **Arbeitsbranch:** Zweistufiger Vertragswiderruf unter `/api/portal/widerruf` mit unveränderlicher
  Erklärung und Eingangsbestätigung. Rechtliche Prüfung ist offen.

### Finanzen
- **Stand:** 7 Unterpunkte plus `/buchhaltung` (Abgleich, Buchungsfreigabe, Monatsabschluss,
  DATEV) und `/kanzlei`.
- **Stärken:** Revisionssicher angelegt (Trigger, Hash-Prüfung).
- **Offen:** Kanzleiprofil fehlt, deshalb sind Abschluss und Export gesperrt. DATEV-Testimport ausstehend.

## Betrieb und Sicherheit

- **Datensicherung:** Täglich nach `/var/lib/white-gloss-panel` auf demselben VPS
  (`deploy/white-gloss-panel-backup.service`, `RestrictAddressFamilies=AF_UNIX`). Laut Betreiber
  sind Hostinger-Sicherungen aktiv. Umfang und Wiederherstellung sind ungeprüft (V13).
- **Server-Härtung:** Laut [Hostinger-Umzug](Hostinger-Umzug.md) vom 25.10.2026 sind SSH per
  Passwort und offene Ports von KI-Containern offen. Aktueller Stand ungeprüft.
- **Bereinigt:** Die ungenutzten Dateien `premium.js`, `premium.css` und `agency.css` sind
  entfernt. Der Hostinger-Release prüft stattdessen aktive Paneldateien (V8).
