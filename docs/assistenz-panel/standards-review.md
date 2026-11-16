# Standards-/Sicherheitsreview — vorläufiger Arbeitsbaum

Basis mit `git rev-parse` bestätigt: `0b3b536d6c35f464a0d5226b305747566905b18b`; HEAD zum Prüfstart identisch. Branch: `codex/assistenz-panel-20261116`. Geprüft wurden die aktuellen Änderungen einschließlich neuer Module, Tests und `docs/assistenz-panel`; Prüfsnapshot separat unter `/workspace/assistenz-standards-snapshot.json`.

**Keine offenen, konkret belegten Standards-/Sicherheitsfindings.** Kein blindes Freigabeurteil: Der abschließende Abgleich gegen den eingefrorenen Commit steht noch aus. Spec-Abnahme erfolgt getrennt.

Maßstab: `AGENTS.md` (Betreiber-/Kundengrenzen, Geheimnisschutz, ausdrückliche Anbieterfreigabe, keine lokalen Website-Server), vorhandene Sicherheitsgrenzen und modulare Architektur. Keine Format-/Lint-Nitpicks.

Geprüft: Betreiber-/Origin-Schutz; Testbereichisolation; enge PDF-Headerausnahme nur für erfolgreiche autorisierte Originale; WhatsApp-Festhosts ohne Redirects, Datei-/Hashprüfung, persistente Importidentität, Leasing und atomarer `ADVISOR_WITHHELD`-Nachweis; keine standardmäßige Fotoautomatik. Mailkategorien bleiben lokale Ansichten mit vollständigen Filtern. Bewertungsversand verwendet denselben Auftrag/Job und Idempotenzschlüssel wie der Hintergrundlauf, prüft aktuelle Freigabe und sperrt unklare Ergebnisse.

Kalender separat gegengeprüft: OAuth-State/PKCE, verschlüsselte Tokens, feste Google-Endpunkte, private Cacheansichten sowie Revision-/Claim-Guards. Ein zusätzlicher In-Memory-Raceversuch mit Deaktivierung unmittelbar vor Commit wird durch `server/calendar-sources.mjs:119` korrekt mit 409 verworfen.

**Verifikation:** 82/82 gezielte serverlose Tests zu Import, Mail, Vorschau, Erinnerung, Schnelleingabe und Kamera; anschließend 21/21 Kalender-/UI-/MCP-Tests. Die zusätzliche MCP-Diagnose verwendet eine ausdrückliche Whitelist für Bereitschaft, Zähler und Zeitpunkte; keine Tokens, Kalendernamen, Absender oder Provideranfragen. Letzte UI-Bereinigung von Mailbox-/Kalender-Mounts mitgeprüft. Keine echten Anbieteraufrufe, Kundenaktionen oder lokalen Website-/Browser-Server. Native PDF-/Kamera-/Browserkompatibilität und Live-OAuth bleiben außerhalb dieses Reviews.
