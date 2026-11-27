# Offene Punkte nach Quellcodeprüfung vom 27.11.2026

- `server/withdrawal.mjs:15`: Wortlaut der Widerrufserklärung und rechtliche Voraussetzungen einschließlich Fristen durch Rechtsberatung prüfen. Die Implementierung legt keine rechtliche Wirksamkeit fest.
- `docs/Kundenportal.md:127` und `docs/Kundenchat.md:80`: Datenschutzangaben zu Speicherort, Speicherdauer und Auftragskommunikation rechtlich prüfen. Der Speicherort wurde auf Hostinger korrigiert.
- `docs/Server-Haertung-Checkliste.md:5`: SSH-, Port- und Backup-Einstellungen sind Betreiberaufgaben. Externe Sicherung und Wiederherstellungstest (V13) sind nicht nachgewiesen.
- `public/withdrawal.css:1`: Die Quellcode- und jsdom-Prüfungen ersetzen keine Browserprüfung der neuen Seite bei 320 und 1440 px, in Dunkel und Hell sowie im Druck. Diese Prüfung ist nur auf dem GitHub-Runner vorgesehen.
- `tests/deploy-installer.test.mjs:33` und `:71`: Die aktuelle Sandbox weist `/etc/passwd` und dessen Eltern als UID 65534 aus; deshalb schlagen zwei Root-Schutztests lokal fehl. Der Installer wurde nicht gelockert. Die CI-Prüfung auf dem GitHub-Runner steht aus.
- `src/website-baseline.mjs:3`: Preise und Öffnungszeiten wurden mit `glanz-buchung-meister/src/data/site.ts` im zugänglichen Quellstand verglichen (Classic 149 €, Signature 349 €, Ceramic 899 €, Mo–Fr 09:00–17:00 Uhr). Der aktuelle veröffentlichte CMS-Stand war hier nicht lesbar; eine Liveabweichung kann deshalb nicht ausgeschlossen werden.
