# Hotfix B-1 – „setup-link“ aus, nur 24-Stunden-Einladung (gegen `main`)

Stand: 22.12.2026 · Draft-PR gegen `main`, getrennt vom Gesamt-Stapel (#118–#123).
Kein Merge und kein Livegang ohne Lars' Vorschau-Freigabe. Ein Merge auf `main` startet den Job „Hostinger panel release“.

## Umfang (kleinster sicherer Schnitt)

Nur 2 Server-Dateien, 3 Unit-Tests, 1 Browser-Test. Kein V10, kein Konfigurator, kein Datenkern, kein Schalter, keine Migration.

| Datei | Änderung |
|---|---|
| `server/customer-auth.mjs` | Neu `prepareCustomerInvite` (24-Stunden-Link, nur Hash gespeichert). Anfrage-Zweck `setup-link` wird wie `access-link` behandelt. Alte, noch wartende `setup-link`-Aufträge werden beim Versand storniert. Kein Passwort-Versand mehr aus diesem Weg. |
| `server/website-receipts.mjs` | Eingangsbestätigung: statt erzeugtem Passwort nur der Einladungslink. Bestandskunden bekommen wie bisher nur den Login-Link. |
| `tests/customer-start.test.mjs`, `tests/customer-link-renewal.test.mjs`, `tests/website-intake-http.test.mjs`, `browser-tests/customer-start.test.mjs` | Prüfen den neuen Weg. Fremdzugriff, fremde Anfragen, Rücksprung nach außen und Sitzungsschutz bleiben geprüft. |

Gleicher Code wie im Stapel (#122, `63a33d6` + `e330322`). Zwischen `main` und Stapel-Basis unterscheiden sich diese Dateien nur durch `prepareCustomerInvite`.

## Was sich live ändern würde

1. **Neue Website-Anfrage, noch kein Kundenkonto:** Die Eingangsbestätigung enthält kein Passwort mehr. Sie enthält „Zugang einrichten (24 Stunden gültig, nur einmal nutzbar)“. Das Kundenkonto entsteht erst, wenn der Kunde über den Link sein eigenes Passwort festlegt.
2. **Neue Anfrage, Konto vorhanden:** unverändert, nur Login-Link.
3. **Direkter API-Aufruf mit Zweck `setup-link`:** legt kein Konto und kein Passwort mehr an. Antwort und Mail wie „Zugang per Link“ (neutral, 24-Stunden-Link). Die Kundenoberfläche nutzt diesen Zweck nicht; dort ändert sich nichts.
4. **Noch wartende alte `setup-link`-Aufträge:** werden storniert statt versendet.
5. **Bereits versendete Passwörter und Links:** bleiben gültig. Wer schon ein Passwort hat, meldet sich wie bisher an.
6. **Unverändert:** Datenbank-Schema (Tabelle `auth_customer_setup_links` gibt es schon), Kunden-Oberfläche, Mitarbeiter- und Betreiberbereich, Preise, Webseite.

## Rollback

1. Auf GitHub den Merge-Commit auf `main` zurücknehmen („Revert“). Der Job „Hostinger panel release“ veröffentlicht den alten Stand.
2. Keine Datenbereinigung nötig: Einladungs-Zeilen bleiben liegen und laufen nach 24 Stunden ab. Bereits versendete Einladungslinks bleiben mit dem alten Code einlösbar (gleiche Tabelle, gleicher Einlöseweg über die Prüfsumme).
3. Nach dem Rollback bekommen neue Kunden wieder ein Passwort per Mail (alter Zustand, Befund B-1 wieder offen).

## Prüfungen

- Lokal auf diesem Zweig: Lint, Typecheck, Build grün. `npm test` 1647 bestanden, 1 rot: der bekannte Root-Container-Test „panel data directories are created and repaired through directory descriptors“ (scheitert nur als root im Container).
- Browserprüfung: nur in der Linux-CI.
- Live-Prüfung nach einem Livegang (nur mit Lars' Freigabe): Releasejob mit Zeile „Hostinger-Panel veröffentlicht und über HTTPS geprüft: <Commit>“, dann lädt `/auth/customer`. Keine echte Kundenanfrage auslösen.

## Offen

- Echte Kunden sehen den neuen Mailtext erst nach dem Livegang. Ein Probelauf mit echter Mail nur mit eigener Freigabe.
- Ungenutzte Passwort-Helfer bleiben im Code (O-7K-4). Kein Kundenweg ruft sie mehr auf.
