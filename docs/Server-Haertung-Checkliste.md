# Server-Härtung und externe Sicherung – Betreibercheckliste

Stand: 27.11.2026. Diese Liste dokumentiert Prüfaufgaben; sie führt keine Serveränderung aus.

- [ ] Vor der Änderung einen funktionsfähigen zweiten SSH-Zugang mit Schlüssel prüfen.
- [ ] SSH-Passwortanmeldung deaktivieren und erneuten Schlüsselzugang in einer neuen Sitzung prüfen.
- [ ] Offene Ports und zugehörige Dienste aufnehmen; nicht benötigte Ports schließen, auch Weiterleitungen der KI-Container.
- [ ] Panel-, Proxy- und KI-Container-Zugriffe auf die erforderlichen Quellen und Ports begrenzen.
- [ ] Tägliche Sicherung außerhalb des VPS verschlüsselt und mit dokumentierter Aufbewahrung einrichten (V13).
- [ ] Wiederherstellung der SQLite-Daten, privaten Dateien und Konfiguration in einer isolierten Umgebung tatsächlich testen; Datum, Umfang und Ergebnis festhalten.
- [ ] Hostinger-Sicherung hinsichtlich Inhalt, Verschlüsselung, Aufbewahrung und Wiederherstellbarkeit prüfen.
