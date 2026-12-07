# Communication Center und Finanzautomatik

## Umgesetzter Ablauf

- Im Communication Center öffnen die Reiter **Übersicht**, **Nachrichten** und **E-Mail** die jeweilige Ansicht. Die linke Navigation fasst E-Mail, automatische Ansichten, eigene Ordner und CRM in aufklappbaren Gruppen zusammen. Der gemeinsame Eingang lädt ältere E-Mails seitenweise nach; der IMAP-Abruf holt auch ältere Nachrichten in begrenzten Schritten nach.
- Die freigegebene und geprüfte KI-Verbindung ordnet vorhandene und neue E-Mails in die bisherigen Kategorien ein. Ohne diese Freigabe gelten die lokalen Regeln. Originalnachrichten, Lesestatus und IMAP-Ordner bleiben unverändert.
- Mailanhänge mit klaren Rechnungs- oder Quittungshinweisen gelangen in die Beleg-Inbox. Auftragsbestätigungen und eingebettete Bilder bleiben nur an der E-Mail. Frühere, eindeutig als Auftragsbestätigung erkennbare Fehlimporte werden aus den Finanzansichten ausgeblendet; das Original und der Audit-Verlauf bleiben erhalten.
- Dieselbe freigegebene KI kann Originalbelege auf Dokumentart, Bruttobetrag, Datum und Partner prüfen. Hohe Sicherheit ohne Warnhinweis wird als prüfbarer Vorschlag gespeichert. Zweifelhafte Ergebnisse bleiben zur manuellen Prüfung; eine KI-Prüfung allein erzeugt keine Buchung.
- Qonto-Umsätze werden regelmäßig gelesen. Ein Beleg wird nur bei eindeutigem Betrag, passendem Datum und Partner einem einzelnen gebuchten Umsatz zugeordnet. Der Upload zum Qonto-Umsatz verwendet eine feste Idempotenzkennung. Unklare Uploadantworten werden nicht automatisch erneut gesendet.
- Unter **Barkasse** erscheinen Barzahlungen aus Aufträgen und separat erfasste Bareinnahmen. **Privat** zeigt privat bezahlte Belege sowie als Privateinlage oder Privatentnahme zugeordnete Bankbewegungen. Bareinnahmen stehen als eigene Quellen in der Monatsbuchhaltung.
- Automatische DATEV-Buchungen sind nur für **Miete** und **Reiniger / Polituren** vorgesehen, wenn der Betreiber die passende Konto-, Gegenkonto- und BU-Regel ausdrücklich aktiviert hat. Sie gelten erst für neue Bankumsätze ab Aktivierung. Zusätzlich müssen Beleg, Qonto-Abgleich und Qonto-Anhang eindeutig sein. Andere Fälle bleiben offen. Der Monatsabschluss erfordert weiterhin die ausdrückliche Betreiberprüfung.
- Am ersten Tag des Folgemonats nach 08:00 Uhr Berliner Zeit wird ein offener Monatsabschluss einmalig im Panel und per Push gemeldet. Bei freigegebenem Mailversand geht zusätzlich eine E-Mail an die verifizierte Betreiberadresse.
- Für bestätigte Auftragstermine werden 3, 2 und 1 Tag vorher sowie am Terminmorgen konkrete Pushtexte mit Auftragsnummer und Uhrzeit erzeugt. Wichtige Aufgaben und Terminmorgen erhalten eine verstärkte Vibration und, bei offenem Panel, einen Ton. Das Betriebssystem bestimmt den Ton einer gesperrten Push-Benachrichtigung.
- PDF-Belege werden im Panel selbst gerendert. Der Originaldownload bleibt verfügbar.

## Prüf- und Einrichtungsbedarf

1. Im Panel die KI-Verbindung mit Inhaltsfreigabe prüfen. Ohne Verbindung startet weder KI-Zuordnung noch automatische Belegauslese.
2. Qonto-Zugang und die vorhandenen Bankkonten prüfen. Bei fehlenden Rechten für `attachment.write` bleibt der Uploadstatus sichtbar und muss im Qonto-Konto geklärt werden.
3. DATEV-Mandatsdaten und Kontierung mit der Kanzlei abstimmen; erst danach einzelne Automatikregeln aktivieren.
4. Push auf den gewünschten Geräten aktivieren und den freigegebenen Betreiber-Mailversand prüfen. Ein gesperrtes Telefon kann einen individuellen Weckton nicht zuverlässig durch eine Webanwendung erzwingen.

## Konkrete weitere Verbesserungen

- Für unklare Qonto-Uploads einen lesenden Nachabgleich der Anbieter-Anhangliste ergänzen, bevor ein manueller Wiederholungsversuch angeboten wird.
- Eine gemeinsame Prüfliste für fehlende Belegdaten, gescheiterte KI-Auslese und unvollständige Bankreferenzen ergänzen, damit die wenigen Ausnahmefälle an einer Stelle abgearbeitet werden können.
- Den Monatsabschluss um eine gesonderte Kassenbestandszählung mit dokumentierter Differenz erweitern. Die vorhandene Bareinnahmenliste ist noch kein vollständiges steuerliches Kassenbuch.

## Qonto-Finanzübersicht (nur lesender Ausbau)

Unter **Finanzen → Qonto-Finanzübersicht** sieht der Betreiber die gespeicherten
Qonto-Kundenrechnungen am Auftrag und die seitenweise angezeigten importierten Kontobewegungen
der aktuell verbundenen Qonto-Konten. Restbeträge aus Panel-Zahlungen sind
ausdrücklich als solche gekennzeichnet. Bei einer Abweichung, altem Stand oder
fehlerhaftem Abruf wird kein Zahlungseingang behauptet. Die Anzeige nennt ihre
Grenzen; sie ist kein vollständiger Kontoauszug.

**Qonto-Belege abrufen** fragt Anhänge eines bekannten Umsatzes lesend ab,
auch wenn die Originale direkt in Qonto hochgeladen wurden. Das Original wird
erst bei Auswahl über einen kurzlebigen Qonto-Link geöffnet, ohne neue lokale
Belegkopie. Der Testbereich und andere Rollen erhalten keinen Zugriff auf die
neue Betreiberansicht. Die bisherigen Kanzleirechte bleiben unverändert.

Die gleiche Ansicht kann auf Betreiberklick Qonto-Lieferantenrechnungen und
Dokumente zur Prüfung seitenweise lesen, auch ohne zugeordnete Bankbewegung.
Der Status bleibt Qontos Angabe; bei fehlender Berechtigung gibt es keinen
ersatzweisen Zahlungsstatus. Die Original- statt Vorschau-ID dient zum Öffnen
von strukturierten Rechnungen; Freigabe und Konto sind vor Produktivbetrieb zu prüfen. Keine
Zahlungen, neuen Hintergrundläufe oder Qonto-Schreibaktionen für diese Ansicht.
