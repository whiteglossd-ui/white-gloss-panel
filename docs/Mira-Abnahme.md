# Mira – aktueller Abnahmestand

PR #67 enthält die Code-Abnahme. Veröffentlicht wird erst nach grünen Code-, Contract- und Browser-Prüfungen des exakten PR-Stands.

## Schreibaktionen und Freigabe

- [x] Mira versendet E-Mail und WhatsApp über dieselbe sitzungsgebundene Freigabewarteschlange wie Nachtragsrechnungen. Der ausführende Dienst erhält nur die gespeicherten Angaben. Ein ungeklärter Versand bekommt keinen automatischen Neuversuch.
- [x] Die native Sitzung kann eine vorbereitete Freigabe vorlesen und ein gesprochenes „Ja“ oder „Ja, mach das“ aus dem neuen Nutzerturn annehmen. „Nein“, „Stopp“, Timeout oder ein Kontextwechsel verwerfen die offene Aktion. Die sichtbare Karte kann ebenfalls bestätigt werden. Unterstützt sind Nachtrag sowie exakt formulierbare Mail- und WhatsApp-Vorlagen. Ein Modellargument kann keine Freigabe auslösen.
- [x] Der typisierte Tool-Bus bietet zusätzlich Auftrags-Arbeitsschritte, Werkstattentwürfe, Aufgabenstatus, Mail-Archivierung und Cloud-Dateiänderungen. Die Werkstattwerkzeuge ändern keine unterschriebenen Kundendokumente.
- [x] Terminbuchung und -verschiebung im Panel über sitzungsgebundene Freigabe. Der Slot wird vor Vorschau und Ausführung geprüft, der Google-Kalender nur bei bestehender verifizierter Verbindung. Eine verbindliche Freigabe ohne Kundenunterschrift braucht einen ausdrücklich genannten Grund und einen angenommenen Auftrag. Es wird keine Nachricht versendet.
- [x] Reguläre Rechnungsausstellung für einen eindeutig passenden, vollständigen Qonto-Rechnungskunden mit geprüftem Betrag, Steuer, Zahlungskonto und ausdrücklicher Versandwahl. Die Freigabe ist an Sitzungs- und Auftragsstand gebunden.
- [x] Vorbereitete Lieferantenbelege und fällige Mahnentwürfe nutzen die sitzungsgebundene Freigabe. Der Lieferantenbeleg geht ausschließlich zur Prüfung an Qonto, keine Zahlung. Mira kann eine Antwort im bestehenden Vorgang zur Kanzlei-Rückfrage hinterlegen.
- [x] Bereits geprüfte offene Angebote und verbindlich bestätigte Termine können nach eigener Freigabe per E-Mail übergeben werden. Ein Termin wird dadurch nicht angenommen oder verschoben.
- [x] Kundenakten und Aufträge anlegen und bearbeiten, Angebotsentwurf speichern und geprüftes Angebot erstellen sowie Website-Seitenentwürfe bearbeiten. Alle Aktionen laufen über getypte Tools und dieselbe sitzungsgebundene Freigabe. Unterzeichnete oder festgeschriebene Daten bleiben geschützt. Website-Entwürfe werden nicht veröffentlicht.

- [x] Nachtrags- und Korrekturentwürfe werden getrennt von der Originalrechnung vorbereitet. Sie füllen die bestehenden Rechnungsdialoge vor. Eine echte Stornierung bleibt außerhalb der Mira-Freigabe geschützt.

## Rückgängig

- [x] Versionsgeprüftes Undo für von Mira vorbereitete Nachtrags- und Korrekturentwürfe, Mira-Rechnungspositionen, ausgewählte Arbeitsschritte, interne Protokollnotizen und einzelne Checklistenpunkte sowie Aufgabenstatus.
- [x] Undo für Archivierung und Rückführung von E-Mails sowie für Umbenennen und Verschieben eigener Cloud-Dateien. Die Änderungen werden an den konkreten Datensatz gebunden. Ein neuer Bearbeitungsstand darf nicht überschrieben werden.
- [x] Vorbereitete Freigaben lassen sich bis zur Ausführung in der eigenen Sitzung verwerfen. Ein konkurrierendes Bestätigen und Verwerfen kann nicht gleichzeitig gewinnen. Bereits übergebene Nachrichten und ausgestellte Rechnungen oder Nachträge sind im Aktionslog nicht rückgängig machbar.
- [x] Konfliktgeprüftes Undo für Aufgabenanlage und -bearbeitung, Smart-Tab-Korrekturen, Angebots- und Website-Entwürfe, E-Mail- und WhatsApp-Antwortentwürfe sowie Lieferanten- und Mahnentwürfe. Der jeweilige Datensatz muss unverändert sein. Ein bereits reservierter Versand ist gesperrt. Rückgängig gemachte automatisch vorbereitete Entwürfe werden nicht still erneut erzeugt.

## Multimodal

- [x] PDF und Rechnungs-XML lokal prüfen. Smartphone-Bilder für KI-Prüfung clientseitig als verkleinerte JPEG-Derivate vorbereiten, Originale unverändert lassen. Bis zu 20 Bilder werden nacheinander verarbeitet und das Vision-Stundenbudget wird serverseitig begrenzt.
- [x] Typisierte Vorschläge zu Fahrzeugzustand, Fahrzeugschein und fotografierten Belegen. Keine automatische Übernahme ungeprüfter Fahrzeugdaten.
- [x] Bestehende Cloud-PDFs mit eindeutiger expliziter Behördenfrist können per Mira in Behördenpost abgelegt werden. Eine deduplizierte Tagesaufgabe übernimmt das erkannte Datum. Mehrdeutige oder relative Fristen werden nicht übernommen.
- [x] Neue WhatsApp-Sprachnotizen können nach gesonderter Freigabe im Hintergrund transkribiert werden. Der Auszug erscheint bei der Nachricht. Ein Auftrag wird nur bei eindeutiger Verknüpfung über den vorhandenen Kundendatensatz zugeordnet.
- [x] Fahrzeugschein Teil I als Foto oder PDF mit Vorschau und ausdrücklicher Übernahme in die verknüpfte Fahrzeugakte. Ein fehlendes Fahrzeug kann am geöffneten Auftrag angelegt werden. Eine geänderte Zuordnung oder FIN blockiert die Übernahme.
- [x] Keine Browser-Gerätestimme im Mira-Panel. Freigegebene Trefferzahlen, Kalender- und Monatszusammenfassungen können in der laufenden nativen Verbindung vorgelesen werden. Wo keine native Sitzung aktiv ist, nutzt Mira die eingestellte Stimme desselben KI-Anbieters, sofern dieser TTS unterstützt. Panel-Antworten gehen dabei nur nach Freigabe des Antworttexts an den Anbieter. Ohne Freigabe oder bei einem Fehler bleibt die Antwort sichtbar.
- [x] Behördenpost und Bescheide aus lesbarem PDF-Text und OCR in der eigenen Cloud oder im Dokumentkatalog erkennen und getrennt von Eingangsrechnungen ablegen. Eindeutige Kalenderdaten erzeugen genau eine Tagesaufgabe pro Original. Unklare und relative Fristen werden nicht geraten.
- [x] Die sprachgesteuerten Panel- und Entwurfsaktionen, Rückfragen und Freigaben bleiben in derselben nativen Realtime-Verbindung. Contract-Tests prüfen die Provider-Ereignisse und Browser-Tests prüfen, dass das Mikrofon bei einer Panel-Aktion verbunden bleibt.

Die Hostinger-Pipeline sichert den aktiven Stand vor der Umschaltung. Die lesende HTTPS-Prüfung prüft den exakten Commit und löst bei einem Fehler die Rückkehr zum vorher geprüften Release aus.

## Nach Go-Live durch Nutzer zu prüfen

Diese drei externen Prüfungen sind keine Merge- oder Release-Voraussetzung. Voraussetzung bleiben die vollständig geprüften Codepfade und die grünen Unit-, Contract- und Browser-Tests.

- Gmail-Konto per OAuth im Live-Panel verbinden.
- Qonto-Schreibrechte am eigenen Konto im Live-Panel prüfen.
- Native Mira-Stimme am eigenen Anbieterzugang im Live-Panel testen.
