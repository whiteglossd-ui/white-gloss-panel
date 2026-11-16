# Versandzugang: Abnahme und Veröffentlichung

Stand vor finaler GitHub-CI und Veröffentlichung. Grundlage: [Spec](spec.md), Basis `e5c413dbaf2d0ad9d163e0b61171aefeb4867347`. Keine lokale Website oder Browserinstanz gestartet, keine echten Testmails versendet.

| Anforderung | Umsetzung | Nachweis |
|---|---|---|
| Aktuelle Konfiguration lesen | `panel_connections` und `panel_dashboard.connections`; feste Statusfelder, keine Secrets; gespeicherte Prüfzeitpunkte klar gekennzeichnet | `tests/mcp-delivery.test.mjs`, öffentliche RPC-Integration |
| Versandstände nachvollziehen | `panel_email_deliveries`, begrenzte paginierte sichtbare Mailjobs, keine Inhalte/Empfänger | Jobstatus-/Cursor-/Exportfiltertests |
| Einen Zustellstand prüfen | `panel_email_delivery_check(jobId)`, vorhandene feste Anbieterreferenz und ursprünglicher Empfänger; ausschließlich Resend-GET | Echte Anwendungs-/OAuth-/RPC-Seams mit synthetischen Anbieterantworten |
| Leseschutz erhalten | Gemeinsame unveränderte Sichtbarkeitsregeln, erneute Prüfung nach jedem Anbieter-Await und erneute Bearerprüfung vor Ergebnisausgabe | Fremd-/gesperrte/verknüpfte Akten, Datenänderung, Widerruf und Ablauf geprüft |
| Fehler ehrlich erklären | Fehlende/unlesbare Konfiguration, Anbieter-401/403, 404, 429, Timeout, Fehler und falsche Antwort getrennt | Fehlerfallmatrix; keine Rohfehler/Secrets in Ausgaben |
| Bestand und Verbindung erhalten | Keine Geschäftsdatenschreibvorgänge, keine Datenmigration, keine neuen Sende-/Retrywerkzeuge; OAuth bleibt `panel:read` | Vorher-/Nachher-Snapshots der Geschäftstabellen, bestehende MCP-Regression |
| Vollständig prüfen | Lokal **1028/1028 Tests**, keine Fehler oder übersprungenen Fälle; 88,848 Sekunden. Lint, Typprüfung, Build, Syntax und Diffcheck grün | `/workspace/versandzugang-final-tests.log`; finale CI noch ausstehend |
| Tatsächlich veröffentlichen und aufrufen | Bestehender Hostinger-Weg und derselbe private App-/Pluginzugang | Konkreter Release- und Host-Livebeleg wird nach Abschluss in der PR ergänzt |

Neue Tests: `tests/mcp-delivery.test.mjs` und `tests/mcp-delivery-integration.test.mjs`. Die unabhängigen Reviews liegen neben dieser Datei. Gezielte Testmengen überschneiden sich und werden nicht zu einer künstlichen Gesamtzahl addiert.

## Betrieb und Rückfall

Keine neuen Schlüssel, Umgebungsvariablen oder Datenbankmigrationen sind erforderlich. Konfigurations- und Postfachprüfungen verändern keine gespeicherten Verifikationsflags. Fehlt das Postfachschema, wird seine Diagnose als nicht verfügbar angezeigt; das Dashboard funktioniert weiter. Vorhandene technische OAuth-/Ratenbegrenzungsbuchführung bleibt erhalten.

Für eine tatsächliche Resend-Einzelprüfung benötigt der bereits hinterlegte Schlüssel Leserechte für die gespeicherte E-Mail. Fehlen diese, meldet das Werkzeug einen konkreten Prüfblocker; es erzeugt keinen neuen Schlüssel, versendet nichts und ändert keine Freigabe.

Veröffentlichungsfolge: finalen Code-/Browserlauf prüfen, PR über den bestehenden Main-/Hostinger-Weg veröffentlichen, exakten aktiven Commit und vorgeschriebene HTTPS-Logzeile bestätigen. Danach vorhandenes privates OS-Plugin mit denselben App-/Plugin-IDs und unveränderter Sichtbarkeit aktualisieren; nur Skill-/README-Anweisungen und Paketversion ändern. Neue Tools im Host erneut entdecken und wirklich aufrufen. Ein gespeichertes Pluginupdate beweist keine Host-Neuentdeckung.

Rückfall über einen geprüften Revert des Serverchanges auf den bisherigen Stand `e5c413dbaf2d0ad9d163e0b61171aefeb4867347`, ohne Datenbank-/Dateiwiederherstellung. Alle bestehenden Konten, Versandjobs und OAuth-Verbindungen bleiben erhalten. Bei einem nötigen Pluginrückfall die vorherigen Skill-/README-Inhalte mit neuer zulässiger Paketversion und derselben Identität wiederherstellen; kein Plugin-Klon.

## Nachweisgrenzen

Anbieterannahme ist keine Zustellbestätigung. Ein bestätigtes `delivered` bedeutet Annahme durch den empfangenden Mailserver, nicht Posteingang statt Spam oder persönliches Lesen. Die Jobliste umfasst auftragsbezogene Resend-Mailjobs; SMTP-Postfachsendungen und separat angeforderte Kontocodes werden dort nicht als vollständig erfasst behauptet.

Der Host hatte zu Beginn weiterhin zwölf bekannte Panelwerkzeuge und keinen expliziten Refresh-Aufruf. Die neue gespeicherte Verbindungsdiagnose ist deshalb zusätzlich im vorhandenen Dashboard verfügbar. Die tatsächliche Verfügbarkeit der drei neuen dedizierten Werkzeuge ist nach Deployment zu prüfen; fehlende Host-/Anbieterrechte sind konkrete verbleibende Grenzen, keine erfolgreichen Liveprüfungen.
