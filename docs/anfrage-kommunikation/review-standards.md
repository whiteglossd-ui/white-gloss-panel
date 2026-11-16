# Standards- und Sicherheitsreview

Basis: `14262776e669132a465dd90ec8d74ecd046fc713`; geprüft wurde der finale Working Tree von `codex/anfrage-kommunikation-20261116`, einschließlich unversionierter Kommunikationskomponente, Tests, Browserprüfung und Abnahmedokumentation. Maßstab: `AGENTS.md`, bestehende Berechtigungsgrenzen und sichere Zustands-/Wiederholungsbehandlung. Der Specreview erfolgt getrennt.

**Ergebnis: keine verbleibenden blockierenden Standards- oder Sicherheitsbefunde im geprüften Stand.**

Die im Review gefundenen Probleme wurden korrigiert und erneut geprüft:

- Erstzugang ist mit der neuen Betreiberantwort atomar vorgemerkt (`server/chat.mjs:212`). Ein unterbrochener Sofortlauf wird nachgeholt; historische, nie eingeladene Chats bleiben inaktiv. Widerrufe bleiben wirksam.
- Die verschlüsselte Benachrichtigung trennt Reservierung, Anbieterannahme und Ungewissheit. Spätere Ablehnungen beseitigen frühere Ungewissheit nicht; alte unklare Versuche werden nicht außerhalb des Wiederholungsfensters neu gesendet. Geänderte Empfänger oder Chatlinks stoppen alte Payloads (`server/chat.mjs:376`). Neue Nachrichten können einen eigenen Hinweis auslösen.
- Übersichten bleiben lesend und kundengebunden; gesperrte Kundenzugänge liefern keine Nachrichtenvorschau. Nachrichten-Replay prüft Absender, Text und Dateien. Keine Passwörter oder vollständigen Zugangstokens werden neu protokolliert.
- Entwürfe, Dateivorbereitung und laufende Speicherung sind bei Navigation und Abmeldung geschützt. Zerstörte Komponenten starten keine nachgelagerten Sends; BFCache und nachträgliche Pollbestätigung erhalten den korrekten Zustand.

**Eigene Prüfung:** `node --test tests/chat.test.mjs tests/chat-composer-lifecycle.test.mjs tests/order-communication.test.mjs` — **35/35 bestanden**, keine übersprungenen Tests. Anschließende Realm-Korrektur separat nachgeprüft: Komponentenlistener verwenden `root.ownerDocument.defaultView.AbortController`; **8/8 Betreiber-Tests** einschließlich neuer Realm-Regression bestanden. Enthalten sind fremde Konten/Dateien, unveränderte Passwörter, Parallel-Replay, Lease/Neustart, verlorene Antworten, Widerruf, Linkrotation, historische Threads und unterbrochene Erstfreigabe. Ausschließlich isolierte Daten und abgefangene Anbieter; kein lokaler Server oder echte Kundenmail.

Der dokumentierte Rückfall erhält Daten und berücksichtigt, dass ein älteres Backend die neue Versandtabelle nicht versteht. Browser-CI, Bildsichtung, tatsächliches Deployment und produktive Zustellung sind durch diesen Code-Review nicht nachgewiesen und bleiben separat zu belegen.

## Nachprüfung des Testdeltas

Gegen `fe08b07abae8a0c37d736557a47ad09fabc40776`: keine Testumgehung gefunden. WebKit nutzt für den Foto-POST den bestehenden, streng auf den GitHub-Browserjob beschränkten HTTPS-Transport mit echten Cookies und unveränderten Uploadbytes. Die Anwendung prüft und speichert die Datei weiterhin selbst; Größe, Zuordnung, Fremdzugriff und genau eine Nachricht nach absichtlich verlorener erfolgreicher Antwort bleiben geprüft. Die übrigen Anfragen verwenden weiterhin den isolierten Anwendungshandler. Die Diagnose enthält keine Tokens; zusätzliche Bildpositionierung entfernt keine Geometrieprüfung. FLOW003 prüft beide zulässigen Abschnittspositionen mit Abstand, vollständiger Überschrift und Trefferfläche. Eigene Syntaxprüfungen beider Browserdateien und `git diff --check` bestanden. Kein Browser/Server lokal gestartet; der erneute native CI-Lauf steht aus.
