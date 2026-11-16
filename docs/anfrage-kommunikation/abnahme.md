# Abnahme: Kommunikation direkt an der Anfrage

Die Änderung ergänzt den vorhandenen auftragsbezogenen Chat. Sie ersetzt weder das Communication Center noch die vorhandenen Konten, Uploads oder E-Mail-Anbieter. Grundlage und Abnahmekriterien: [spec.md](spec.md).

## Anforderung → Umsetzung → Nachweis

| Anforderung | Umsetzung | Nachweis |
|---|---|---|
| Direkter Einstieg für Betreiber | Kommunikationskarte an der Anfrage; letzte Nachricht und ungelesene Anzahl; Unterhaltung öffnet im Vorgang | `public/order-communication.js`, `public/app.js`; `tests/order-communication.test.mjs`; Browserabnahme |
| Lesende Übersicht ohne Seiteneffekt | Summary legt keine Unterhaltung an und bestätigt keine Nachricht als gelesen | `server/chat.mjs`; Chat-Routentests |
| Rückfragen schnell vorbereiten | Bearbeitbare Entwürfe für Fotos, Rückfrage und Abholung; vorhandener Entwurf wird nicht überschrieben | UI-Komponententests und Browserabnahme |
| Kunde antwortet und ergänzt Fotos | Nachrichtenkarte direkt bei der eigenen Anfrage, auch vor dem Angebot; bestehender privater Upload | `public/kunde.js`, `server/portal.mjs`; Portal- und Browsertests |
| Erste Betreiberantwort erreichbar | Vorhandener sicherer Kundenzugang wird für die Benachrichtigung bereitgestellt; Widerruf bleibt wirksam | `server/chat.mjs`; Tests für erste Antwort und gesperrten Zugang |
| Ehrliche E-Mail-Zustände | Nachrichtenspeicherung, Anbieterannahme und Lesen getrennt; Fehler und unklare Annahme sichtbar | Benachrichtigungs-Routentests; UI-Statusprüfung |
| Sichere Wiederholung | Stabile Nachrichten-ID, Inhalt-/Absenderabgleich; verschlüsselte Benachrichtigung mit stabilem Anbieterschlüssel | Chat-/Composer-Tests für Replay, verlorene Antwort und Anbieterfehler |
| Entwürfe erhalten | Bestehender Auftrag behält Chat beim Rendern; Navigation warnt vor ungesendetem Inhalt; laufender Versand wird geschützt | Komponenten- und Browsertests |
| Zugriff und Bestand schützen | Bestehende Konto-, Rollen-, Auftrags- und Dateiprüfungen; keine Löschung oder Passwortänderung | Chat-/Portaltests sowie vollständige Regression |
| Mobil und Desktop | Breitenprüfung und synthetische Screenshots im echten Linux-GitHub-CI | `browser-tests/request-communication.test.mjs`, Artefakt `panel-browser-evidence` |
| Getesteten Stand veröffentlichen | Bestehender Hostinger-Workflow; öffentlicher Commitheader und geänderte Dateien werden verglichen | Release-Job mit expliziter HTTPS-Erfolgszeile |

## Prüfprotokoll

Gezielte Prüfungen vor dem PR: 23 Backend-Chattests, 27 Kunden-/Composer-Tests sowie 55 Tests der Betreiber-/Assistent-/bestehenden Paneloberfläche bestanden. Die beiden unabhängigen Reviews ([Standards](review-standards.md), [Spec](review-spec.md)) haben nach Korrektur und Nachprüfung keine verbleibenden wesentlichen Befunde gemeldet.

Die vollständigen Ergebniszahlen, nativen Browserläufe, Bilder und der veröffentlichte Commit werden am Pull Request mit den zugehörigen GitHub-Läufen protokolliert. Maßgeblich ist jeweils der tatsächlich ausgeführte Commit. Ein vorbereiteter Test ist noch kein bestandener Test; ein grüner Build ist kein Funktions- oder Releasebeleg.

## Konfiguration und Migration

- Kein neuer Anbieter und kein neuer Zugangsschlüssel erforderlich. Die bestehenden Resend-Einstellungen einschließlich Versandfreigabe gelten weiter. Fehlende Freigaben werden an der Anfrage angezeigt.
- Die Chat-Benachrichtigung nutzt eine additive Tabelle für Versandversuche und einen neuen Marker am Chat für die ausdrücklich angeforderte Erstbenachrichtigung. Die vorhandene Datenbankinitialisierung legt beide automatisch an. Der Marker bleibt für historische Unterhaltungen standardmäßig aus. Bestehende Nachrichten, Dateien und Kundenkonten werden nicht verändert oder gelöscht.
- Die Schemaerweiterung selbst versendet keine E-Mail. Es gibt keine Massenmigration von Kundenkonten und keine Massenbenachrichtigung.
- Benachrichtigungspayloads bleiben verschlüsselt in der vorhandenen Datenbank. Zugangstokens und Passwörter gehören nicht in Logs oder Review-Artefakte.

## Veröffentlichung und Rückfall

1. Getrennte Code-/Spec-Reviews und alle Prüfungen abschließen; nur den geprüften PR freigeben.
2. Merge nach `main` startet den vorhandenen Panel-Workflow. Der Releasejob prüft den aktiven Commit vor und nach der Installation.
3. Öffentliche HTTPS-Gesundheitsprüfung, Commitheader, Anmeldung und Bytevergleich der geänderten Oberflächendateien müssen erfolgreich sein. Erst die ausdrückliche Erfolgsmeldung des Releasejobs belegt die Veröffentlichung.
4. Bei einem Releasefehler den vorhandenen atomaren Release-/Rückfallmechanismus verwenden. Bei einem nachträglichen Oberflächenfehler bevorzugt nur die Oberfläche zurücknehmen und den abgesicherten Benachrichtigungsdienst erhalten. Ein älterer Backendstand kennt die neue Versandtabelle nicht: Vor einem vollständigen Backendrückfall offene oder unbestätigte Versandversuche prüfen und automatische Benachrichtigungen kontrolliert pausieren, damit der alte Code sie nicht erneut verschickt. Den geprüften Rückfall über denselben Workflow veröffentlichen. Keine Kundendatenbank zurücksetzen und keine Nachrichten, Dateien oder Versandversuche löschen.

## Grenzen der Aussage

Automatisierte Funktionstests verwenden isolierte Testkonten und abgefangene E-Mail-Anbieter. Screenshots zeigen synthetische Daten in echten Browser-Engines mit emulierten Bildschirmgrößen; sie sind keine Tests auf physischen Mobilgeräten. Produktive Anbieterannahme und tatsächliche E-Mail-Zustellung werden nicht aus einem UI-Test abgeleitet. Es werden keine Testnachrichten an echte Kunden versendet.
