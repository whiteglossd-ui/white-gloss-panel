# Mira – aktueller Abnahmestand

Der Entwurfs-PR bleibt vor dem Produktionsgate. Diese Liste trennt vorhandene Anbindungen von den für Lauf 2 noch fehlenden Nachweisen.

## Im Panel prüfbar

- Einstellungen → KI & Mira bündelt Hauptmodell, optionale Fast- und Vision-Modelle, native Anbieterstimme, Diktat und Dokumentzuordnung. Alte Einstellungslinks führen dorthin. Dot und Hermes sind nicht mehr in der Oberfläche verlinkt. Bestehende separat autorisierte Integrationsendpunkte bleiben kompatibel.
- Lokale Befehle wie „Postfach durchsuchen: Rechnung“, „WhatsApp durchsuchen: Abholung“, „Cloud durchsuchen: Pflegemittel“, „Kalender prüfen: 2026-12-10“, „Monatsabschluss 2026-11“, „Beleg-Jäger starten“ und „Lieferantenentwürfe vorbereiten“ sind ohne Modellplanung möglich. Die Kalenderprüfung zählt lokale Paneltermine und behauptet keine externe Verfügbarkeit.
- Die native Realtime-Sitzung kann eine Auftragsstatusantwort in derselben Stimme ausgeben. Die Statusfunktion ist lesend, auf die Betreiber-Sitzung und den aktiven Bereich beschränkt. Unterbrochene Antworten werden verworfen.
- Der Drawer prüft Rechnungs-XML und eingebettete strukturierte PDF-Daten lokal. Fotoanhänge werden ausdrücklich und privat am aktuellen Auftrag gespeichert. Eine komprimierte Vorschau ersetzt nicht das Original.
- Zusatzpositionen im Rechnungsentwurf lassen sich ohne Ausstellung speichern. Das Aktionslog dokumentiert diese Änderungen mit versionsgeprüftem Undo. Es überschreibt keinen neueren Auftrag und keine festgeschriebene Rechnung.
- „Nachtrag: Ozonbehandlung für 65 Euro“ legt für eine bereits ausgestellte Rechnung eine sitzungsgebundene Vorschau an. Eine Freigabe gilt fünf Minuten und kann per Schaltfläche oder nach manuell gestarteter Diktatbestätigung mit „Ja“ erfolgen. Ausgestellt wird ein separater Nachtrag ohne Mailversand. Unklare Anbieterresultate werden nicht automatisch wiederholt.

## Vor der Freigabe noch offen

- Der Tool-Bus deckt noch nicht alle geforderten Schreib- und Entwurfsabläufe ab, insbesondere Kalenderbuchung, vollständige Protokollbearbeitung, Website-Updates und Kanzlei-Rückfragen.
- Die Realtime-Sitzung bleibt bei der Auftrags-Statusauskunft durchgängig. Andere Panelbefehle können weiterhin in den separaten Planungs- und Diktatablauf wechseln. Die Freigabe per Sprache ist noch nicht für alle Stufe-2-Aktionen durchgängig implementiert. Die bisherige Geräte-Ausgabe bleibt als Fallback vorhanden.
- Undo ist für Mira-Zusatzpositionen belegt. Ein vollständiges Rückgängig-Protokoll für Status, Sortierung, Datei-Verschiebungen, Protokolle und Aufgaben fehlt.
- Die lokale Rechnungsprüfung ist kein Ersatz für die noch geforderte durchgängige Multimodalverarbeitung von Bescheiden, Fahrzeugscheinen und Fotos mit automatischer Aufgabenanlage. Eine echte natürliche Anbieter-Stimme muss im dafür autorisierten Live-Test geprüft werden.
- Ein grüner Testlauf allein gibt diese offenen Punkte nicht frei. Kein Merge, Hostinger-Backup oder Release, bis das Produktionsgate vollständig erfüllt ist.
