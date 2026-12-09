# Mira – aktueller Abnahmestand

Entwurfs-PR #67 bleibt vor dem Produktionsgate. Grüne Tests ersetzen die noch fehlende Funktionsabnahme nicht.

## Schreibaktionen und Freigabe

- [x] Mira versendet E-Mail und WhatsApp über dieselbe sitzungsgebundene Freigabewarteschlange wie Nachtragsrechnungen. Der ausführende Dienst erhält nur die gespeicherten Angaben. Ein ungeklärter Versand bekommt keinen automatischen Neuversuch.
- [x] Die native Sitzung kann eine vorbereitete Freigabe vorlesen und ein gesprochenes „Ja“ oder „Ja, mach das“ aus dem neuen Nutzerturn annehmen. „Nein“, „Stopp“, Timeout oder ein Kontextwechsel verwerfen die offene Aktion. Die sichtbare Karte kann ebenfalls bestätigt werden. Unterstützt sind Nachtrag sowie exakt formulierbare Mail- und WhatsApp-Vorlagen. Ein Modellargument kann keine Freigabe auslösen.
- [x] Der typisierte Tool-Bus bietet zusätzlich Auftrags-Arbeitsschritte, Werkstattentwürfe, Aufgabenstatus, Mail-Archivierung und Cloud-Dateiänderungen. Die Werkstattwerkzeuge ändern keine unterschriebenen Kundendokumente.
- [ ] Die übrigen Schreibwege sind nicht lückenlos über denselben Tool-Bus und dieselbe Sprachfreigabe abgedeckt. Dazu gehören insbesondere Terminbuchung und Terminverschiebung, vollständige Kunden- und Auftragsbearbeitung, Angebots- und Rechnungsausstellung, Kanzleiantworten und Website-Entwürfe. Der bisherige Ausweichpfad mit Gerätestimme ist für andere Gesprächsfälle weiterhin vorhanden.

## Rückgängig

- [x] Versionsgeprüftes Undo für Mira-Rechnungspositionen, ausgewählte Arbeitsschritte, interne Protokollnotizen und einzelne Checklistenpunkte sowie Aufgabenstatus.
- [x] Undo für Archivierung und Rückführung von E-Mails sowie für Umbenennen und Verschieben eigener Cloud-Dateien. Die Änderungen werden an den konkreten Datensatz gebunden. Ein neuer Bearbeitungsstand darf nicht überschrieben werden.
- [x] Über die Mira-Freigabewarteschlange übergebene Nachrichten und ausgestellte Nachträge sind im Aktionslog nicht rückgängig machbar.
- [ ] Undo ist noch nicht für die Erstellung und Pflege sämtlicher Aufgaben, Smart-Tab-Korrekturen und alle Entwurfsarten vorhanden.

## Multimodal

- [x] PDF und Rechnungs-XML lokal prüfen. Smartphone-Bilder für KI-Prüfung clientseitig als verkleinerte JPEG-Derivate vorbereiten, Originale unverändert lassen. Bis zu 20 Bilder werden nacheinander verarbeitet und das Vision-Stundenbudget wird serverseitig begrenzt.
- [x] Typisierte Vorschläge zu Fahrzeugzustand, Fahrzeugschein und fotografierten Belegen. Keine automatische Übernahme ungeprüfter Fahrzeugdaten.
- [x] Bestehende Cloud-PDFs mit eindeutiger expliziter Behördenfrist können per Mira in Behördenpost abgelegt werden. Eine deduplizierte Tagesaufgabe übernimmt das erkannte Datum. Mehrdeutige oder relative Fristen werden nicht übernommen.
- [x] Neue WhatsApp-Sprachnotizen können nach gesonderter Freigabe im Hintergrund transkribiert werden. Der Auszug erscheint bei der Nachricht. Ein Auftrag wird nur bei eindeutiger Verknüpfung über den vorhandenen Kundendatensatz zugeordnet.
- [ ] Vollständige direkte Aktenübernahme von Fahrzeugscheinen, automatische Klassifikation aller Formen von Behördenpost und die native Anbieterstimme im autorisierten Live-Test sind nicht abschließend abgenommen.

Solange ein vereinbarter Punkt offen ist, weder PR #67 mergen noch Hostinger-Backup, Release oder Rollback auslösen.
