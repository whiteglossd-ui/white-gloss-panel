# Unabhängiger Standards- und Sicherheitsreview

Geprüft am 16.11.2026: eingefrorener Arbeitsstand von `codex/panel-versandpruefung-20261116` gegen `e5c413dbaf2d0ad9d163e0b61171aefeb4867347`, einschließlich neuer Module, Integrationstests und Dokumentation. Reviewachse gemäß `c20/code-review`: Standards/Sicherheit, keine Gesamtbewertung der Spezifikation.

**Ergebnis: keine belegten blockierenden Befunde im geprüften Änderungsstand.**

- Gemeinsame unveränderte Exportfilter schließen synthetische, gelöschte, blockierte/anonymisierte und entsprechend verknüpfte Datensätze aus. Die Diagnose nutzt sie für Liste und Einzelabruf (`server/mcp-visibility.mjs:3`, `server/mcp-delivery.mjs:43`, `:49`).
- Der externe Abruf akzeptiert ausschließlich eine interne Jobreferenz. Anbieter-ID und ursprünglicher Empfänger stammen aus gespeicherten Daten. Sichtbarkeit und Zuordnung werden vor dem GET, nach der Antwort und nach dem asynchronen Body-Lesen erneut geprüft; geänderte Daten unterdrücken das Ergebnis (`server/mcp-delivery.mjs:73`, `server/mail-delivery-status.mjs:32`).
- HTTPS-Ziel ist fest, Referenz URL-kodiert, Methode GET, Weiterleitungen deaktiviert und Zeitlimit 15 Sekunden. Anbieter-ID und Empfänger müssen zur Antwort passen. Keine frei übergebene URL, Anbieterreferenz oder Versandfunktion (`server/mail-delivery-status.mjs:34`, `:46`).
- Bestehende Betreiberbindung und `panel:read` bleiben erhalten. Nach dem externen Warten wird derselbe echte Bearer erneut authentifiziert; zwischenzeitlicher Widerruf oder Ablauf liefert 401 statt Zustellstatus (`server/mcp.mjs:26`).
- Konfiguration und Ergebnisse verwenden begrenzte Whitelists. Schlüssel, Empfänger, Zugangstokens, Nachrichteninhalte und freie Anbieterfehler werden nicht exportiert. Diagnosepfade enthalten keine Geschäftsdatenschreibvorgänge; technische OAuth-/Ratenbuchführung bleibt bestehen. Listenlimit, Cursorbindung, Ausgabebegrenzung und sichere Fehler bleiben wirksam.

**Eigene Prüfung:** 29/29 Tests für Diagnose, Zustellhelper und bestehende MCP-Integrationsregressionen; zusätzlich 26/26 Tests für neue authentifizierte Anwendungsintegration, OAuth, MCP-Sicherheit und Werkzeugvertrag. Keine Fehler oder übersprungenen Fälle. Kontrollierte Provider-Mocks, keine echten Nachrichten oder Anbieterzugriffe. Integration prüft unveränderte Geschäftsdatensätze, Redaction, gesperrte Verknüpfungen sowie Widerruf/Ablauf während des GET. `git diff --check` erfolgreich.

Echte CI, Veröffentlichung, Live-Anbieterberechtigungen und Erneuerung des Host-Werkzeugkatalogs gehören nicht zum Nachweis dieses Reviews. Keine lokalen Website-Server oder Browser gestartet. Es bleiben aus dieser Reviewachse keine offenen Codeblocker.
