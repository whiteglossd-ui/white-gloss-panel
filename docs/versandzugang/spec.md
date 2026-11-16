# Lesender Zugang zur Versandprüfung

Auftrag: „Dann passe den Zugang an“, bezogen auf die noch fehlende Prüfung der Live-Versandkonfiguration und der tatsächlichen Anbieter-Zustellstände. Vorherige Implementierungs- und Veröffentlichungsfreigabe gilt für diese zusammenhängende Zugangserweiterung. Keine echten Testmails oder Kundenaktionen.

Basis frisch geprüft: `e5c413dbaf2d0ad9d163e0b61171aefeb4867347`, letzter belegter Hostinger-Release 16.11.2026 01:40:41 UTC, Lauf `43787324241`. Unmittelbar zuvor 1007 serverlose und 149 native Browserfälle erfolgreich. Panel-App erneut als `panel:read`, Betreiber und read-only verbunden; Profilabruf ist ausschließlich Verbindungsnachweis.

## Abnahmekriterien

1. `panel_connections` gibt eine feste Whitelist lesbarer Statusfelder für Website-Übergabe, erste Zugangsmail, Kundenkonto, gespeicherten Hintergrundlauf und vorhandene Postfachkonfiguration aus. Gespeicherte Konfiguration/Prüfzeitpunkte sind keine neue Anbieterprüfung. Fehlende Zeitpunkte bleiben unbekannt. Schlüssel, verschlüsselte Werte, Passwörter, Codes und freie Fehlertexte werden nie ausgegeben. Gleiche kompakte Verbindungsdiagnose ergänzt das bestehende `panel_dashboard`, sodass diese gespeicherten Statusdaten auch mit bereits geladenem Werkzeugkatalog abrufbar sind.
2. `panel_email_deliveries` listet paginiert ausschließlich sichtbare auftragsbezogene Mailjobs, optional gefiltert nach WG-Nummer. Ausgabe: interne Jobreferenz, WG-Nummer, Art, begrenzter lokaler Status, Zeitpunkte und Kennzeichen einer prüfbaren Anbieterreferenz. Keine Empfängeradressen, Inhalte, PDFs, Zugangstokens, Providerantworten oder freien Fehlertexte. Gespeichert/vorgemerkt/Anbieterannahme/Zustellung bleiben getrennt. `attempts` ist keine behauptete Anzahl tatsächlicher Provideraufrufe.
3. `panel_email_delivery_check` nimmt genau eine interne `jobId` aus diesen Daten an. Es prüft nur die fest zugeordnete, vorhandene Anbieterreferenz per begrenztem HTTPS-GET bei Resend. Kein frei wählbarer Anbieter, URL oder Empfänger, keine Wiederholung eines Versands. Geprüfte Anbieter-ID und gespeicherter Empfänger müssen passen. Zustellung bedeutet Annahme durch den empfangenden Mailserver; kein Beweis für Posteingang oder persönliches Lesen. Mehrere Empfänger bleiben ausdrücklich eingeschränkt beurteilbar.
4. OAuth bleibt Betreiberbindung plus `panel:read`. Unauthentifizierte, falsche/abgelaufene/widerrufene Grants, Kundenkonten und falsche Ursprünge bleiben gesperrt. Die vorhandenen strengen MCP-Exportfilter gelten vor und nach externen Prüfungen, auch für Papierkorb, synthetische, blockierte/anonymisierte Aufträge und verknüpfte gesperrte Kunden. Keine Geschäftsdatenschreibvorgänge, keine neuen E-Mails; vorhandene technische Auth-/Ratenbegrenzungsbuchführung bleibt erlaubt.
5. Konfigurationsfehler, unlesbarer Schlüssel, fehlende Anbieterreferenz, fehlende Leseberechtigung (401/403), unbekannte Referenz (404), Rate-Limit, Ausfall, ungültige/abweichende Anbieterantwort und unbekannte Ereignisse erzeugen sichere verständliche Ergebnisse. Keine Providertexte oder vertraulichen Antwortinhalte in Ausgaben/Logs. Bestehende Sende-Freigaben werden nicht verändert; `backgroundApproved` ist nicht als Voraussetzung der ersten Receipt-Mail oder Konto-Wiederherstellung darzustellen.
6. `panel_profile` behält seine bisherige ausschließliche Verbindungsfunktion. Bestehende Werkzeuge bleiben rückwärtskompatibel. Neue Werkzeugmetadaten beschreiben tatsächlich lesende Zugriffe; der gezielte externe GET wird als `openWorldHint:true` gekennzeichnet. Keine globalen ChatGPT-Berechtigungsänderungen oder neue Plugin-Identität.
7. Authentifizierte MCP-Integrationstests am bestehenden öffentlichen JSON-RPC-Seam prüfen neue Tools, Redaction, unveränderte Geschäftsdatensätze, Providerzuordnung/Fehler, Einschränkungen und Berechtigungen. Vollständige Tests, Typprüfung, Lint, Build und bestehende native CI sowie unabhängiger Spec-/Sicherheitsreview vor Veröffentlichung.
8. Bestehender Hostinger-Releaseweg, konkreter HTTPS-Commitbeleg und anschließend Live-Aufruf der tatsächlich verfügbaren Diagnosewerkzeuge. Plugin/App-Identität und Sharing unverändert. Serverseitig verfügbare Tools und im aktuellen Host tatsächlich entdeckte Tools getrennt berichten; fehlenden Host-Refresh oder fehlende Resend-Leseberechtigung konkret dokumentieren. Kein Zustellnachweis ohne echte Anbieterantwort.

## User Stories

1. As the operator, I want to see the configured inquiry and email connections, so that I can identify the exact missing prerequisite without revealing secrets.
2. As the operator, I want to distinguish queued, accepted and delivered email, so that I do not promise receipt without evidence.
3. As the operator, I want to check one existing message at the provider, so that I can diagnose delivery without sending a duplicate.
4. As the operator, I want access and provider failures explained safely, so that I can resolve the actual blocker.
5. As a customer, I want restricted records and access links excluded from diagnostics, so that checking a connection does not expose my private data.
6. As the operator, I want existing customer and connector access preserved, so that this change does not disrupt daily communication.
7. As the operator, I want the host's available tools and the server's deployed tools distinguished, so that a deployment is not mistaken for a successful live check.

## Entscheidungen und Grenzen

Bestehenden MCP-Server im Panelrepo erweitern. Gemeinsame unveränderte SQL-Sichtbarkeitsregeln dürfen in ein kleines Modul ausgelagert werden; keine parallelen schwächeren Filter. Bestehende reine Provider-Zustellsemantik bevorzugen, jedoch keine `checkProvider`-/`checkMailbox`-Funktionen verwenden, die gespeicherte Verifikationsflags ändern. Konfiguration explizit abbilden, niemals ein vollständiges `settings`-/`configuration`-Objekt exportieren. Keine neue Datenbankmigration nötig.

Außerhalb des Umfangs: Versand-/Retry-/Resetwerkzeuge, automatische Mailtests, Konten-/Preis-/Terminänderungen, allgemeiner Server- oder Datenbankzugang, globale „immer erlauben“-Rechte, neue Credentials, Garantien für Posteingangszustellung. Eine notwendige Provider-Leseberechtigung wird geprüft und gegebenenfalls als konkreter Blocker benannt, nicht durch erfundene Zugangsdaten ersetzt.
