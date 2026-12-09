# White Gloss Mein Panel

Privates Betriebspanel für Anfragen, manuelle Aufträge, Preisprüfung, Angebote,
Termine, Fahrzeugprotokolle, Kundenbetreuung und direkten Kundenchat.

Im aktuellen Quellstand ergänzen ein getrennter Bereich für Kundenanfragen,
laufende Aufträge und Finanzen sowie ein freischaltbarer B2B-Firmenbereich die
bestehenden Abläufe. Der Finanzbereich besitzt einen ersten Belegeingang und
manuelle Zuordnungsentwürfe; eine vollständige Buchhaltung ist noch im Aufbau.

Das produktive Panel läuft seit 22.10.2026 auf dem Hostinger-VPS. Dieses
Repository enthält die eigenständige Laufzeit mit Anmeldung, SQLite, privatem
Fotospeicher, Google-OAuth, Qonto-Rechnungsablauf mit Mahnwesen, Kundenbereich
und Zeitplänen sowie den bisherigen privaten Sites-Worker. Ein Merge auf
`main` startet den [Hostinger-Releaseweg](docs/Hostinger-Umzug.md#hostinger-releaseweg).
Geplante Verbesserungen stehen in der [Roadmap](docs/Roadmap.md).

- [Eigenes Panel](https://panel.white-gloss.de/)
- [Bisherige private Sites-Kopie](https://white-gloss-mein-panel.info261616.chatgpt.site/)
- [Hostinger-Betrieb und Kalenderanbindung](docs/Hostinger-Umzug.md)
- [Passwort, Kunden-PIN und Protokoll-PDF](docs/Passwort-PIN-und-Protokoll-PDF.md)
- [Qonto: Rechnungen, Quittungen und Mahnwesen](docs/Qonto-Rechnungen-und-Mahnwesen.md)
- [Vor-Ort-App, Kundenstamm und Bearbeitung](docs/Vor-Ort-App-und-Bearbeitung.md)
- [Optik „Obsidian & Platin“](docs/Obsidian-und-Platin.md)
- [Communication Center: E-Mail, Kalender, Aufträge, Notizen](docs/Communication-Center.md)
- [Kundenchat mit Fotos, Videos und PDFs](docs/Kundenchat.md)
- [Angebot, Termin, Mischrechner und mobile Bedienung](docs/Angebot-Termin-und-Mischrechner.md)
- [Kundenportal mit B2B-Firmenbereich](docs/Kundenportal.md)
- [Buchhaltung: genauer Implementierungsstand](docs/Buchhaltung-Implementierungsstand.md)
- [Handlungszentrale auf der Übersicht](docs/Handlungszentrale.md)
- [Bestandsaufnahme mit Stärken und Schwächen](docs/Bestandsaufnahme.md)

## Aufbau

`src/worker.mjs` enthält die HTTP-Endpunkte und die Hintergrundprüfung.
`src/domain.mjs` prüft den Auftragsablauf; `src/customers.mjs` führt Kunden und Fahrzeuge;
`src/schema.mjs` definiert SQLite-Tabellen und Trigger. `public/` enthält das Panel (`index.html`)
und die installierbare Vor-Ort-Web-App (`vor-ort.html`, `/vor-ort`). Das Build erzeugt einen Sites-Worker
und statische Dateien; `server/start.mjs` stellt separat die eigenständige Hostinger-Laufzeit bereit.

Sites nutzt seine Anmeldung, D1 und R2. Die eigenständige Hostinger-Laufzeit nutzt Betreiberpasswörter,
persönliche E-Mail-Bestätigung zur Einrichtung/Wiederherstellung, Kundenlinks mit
einmaliger PIN, serverseitige Sitzungen, SQLite und private Dateien außerhalb
des Webroots. Alle Geheimnisse liegen außerhalb des Codes. Kundendaten,
Fotos und Zugangsschlüssel gehören nicht in dieses Repository.

## Prüfungen ohne lokalen Website-Server

Node.js ab Version 22.23.2 und npm sind für die bestehenden Prüfungen geeignet.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
node --check dist/server/index.js
```

Die Tests nutzen synthetische Daten und isoliertes SQLite. Die UI-Tests laden die gebauten
Seiten in jsdom und rufen die Serverlogik direkt im Prozess auf; es wird kein Server gestartet. Der GitHub-Workflow
führt dieselben Prüfungen auf einem Linux-Runner aus. Für den Hauptbranch folgt
nach erfolgreichen Code- und Browserprüfungen die automatische Veröffentlichung
über den Job `Hostinger panel release` auf dem Hostinger-VPS. Dieser Releasejob
benötigt die einmalig eingerichteten Hostinger-Zugänge; die Prüfjobs benötigen keine
Anbieterzugänge.
Einrichtung und Live-Nachweise: [Hostinger-Umzug](docs/Hostinger-Umzug.md#hostinger-releaseweg).

**Auf dem Rechner des Betreibers darf diese White-Gloss-App unter keinen Umständen
lokal gehostet werden.** Keine Dev-, Preview-, QA-, Docker-, Tunnel- oder statischen
Website-Server starten. Browserprüfungen erfolgen ausschließlich am erlaubten
veröffentlichten Stand.

## Betriebsstand

Das Panel unterstützt Website-Anfragen und geschützte Buchungsfotos sowie das
manuelle Anpassen von Paketen, Extras und Abholung. Unter `/kunde` stehen
Kundenportal mit Status, Termin, Dokumenten, Rechnung, Chat und Anfragen für
Zusatzleistungen bereit (siehe [Kundenportal](docs/Kundenportal.md)).

Die Hostinger-Laufzeit unterstützt die Website-Hub-Anbindung, Hostinger-Mailpostfächer,
Resend für den Transaktionsversand, Google-Kalender-Anbindung und Qonto für
Rechnungen, Quittungen und Zahlungsabgleich. Den tatsächlichen Verbindungsstand
zeigt das Panel in seinen Einstellungen. Der WG-Nummernabgleich ist eine
gesonderte Voraussetzung für neue Aufträge und Rechnungen. Das Panel führt
Wartung und Sicherungen über eigene Timer aus. Betriebsdaten, Zugangsprüfungen
und Freigaben gehören zur geschützten Installation.

Hostinger Mail verwendet `imap.hostinger.com` mit Port 993 und
`smtp.hostinger.com` mit Port 465, jeweils mit direktem TLS. Der Benutzername
ist die vollständige Postfachadresse. Die [Hostinger-Anleitung](https://www.hostinger.com/support/1575756-how-to-get-email-account-configuration-details-for-hostinger-email/)
führt die Verbindungsdaten auf.

`node scripts/verify-live.mjs <vollständiger Commit> [dist/client]` prüft das
Hostinger-Panel lesend über HTTPS. Geprüft werden Release-Header, Anmeldung und
der Zugriffsschutz der Mira-Endpunkte. Mit lokalem Build-Verzeichnis kommt der
Bytevergleich der öffentlichen Assets hinzu. Die Prüfung verwendet keine
Nutzerzugänge und löst keine Kundenaktion aus.
