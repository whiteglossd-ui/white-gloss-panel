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

## Zusätzliches Gmail-Postfach

Unter **Einstellungen → Verbindungen → Postfach → Gmail-Konto verbinden** wählt der Betreiber das Google-Konto. Die Adresse kommt aus dem Google-Profil. Der bestehende Google-Webclient benötigt die Mailbox-Callback-Adresse aus den Postfach-Einstellungen und Zugriff auf die Gmail API. Die Kalender-Verbindung bleibt getrennt.

Den lesenden Abruf und SMTP separat prüfen. Beim neuen Postfach holt die Gmail API den Eingang seitenweise nach und speichert anschließend die History-ID. Wiederholte Seiten importieren dieselbe Nachricht nicht erneut. Bei einem abgelaufenen Verlauf liest das Panel den Eingang erneut in Seiten ein und behält die Nachweise. Versand bleibt bei Google-SMTP und den bisherigen Bestätigungen. Archivierung und Ordner im Panel ändern keine Gmail-Labels beim Anbieter. Bereits über IMAP angebundene Konten bleiben auf ihrem bisherigen Abrufweg.

Neue Gmail-API-Postfächer beginnen im Privatmodus. Die beiden Freigaben für KI-Sortierung und automatische Beleg-/Qonto-Suche sind pro Postfach einstellbar. Der Privatmodus hat Vorrang. Beim Trennen entfernt das Panel nur seine gespeicherte Google-Zugangsinformation für dieses Postfach und deaktiviert den Hintergrundabruf. Alte E-Mails bleiben lesbar. Ein neuer Login für dieselbe Adresse setzt am vorhandenen Abrufstand fort.

## Qonto- und Mira-Ausbau

- Ein abgeschlossener Transfer zählt als intern, wenn Qonto `is_external_transaction: false` meldet, der Vorgangstyp zur Umsatzrichtung passt und das nachgewiesene Gegenkonto ein anderes Konto derselben aktiven Organisation ist. Der Name allein genügt nicht. Die Automatik vergibt nur die lokale neutrale Kategorie, keine Journalbuchung und keine Überweisung. Eindeutige ausstehende Null-Euro-Kartenvormerkungen gelangen nicht neu in den Bankeingang.
- Beleg-Uploads mit HTTP 429 werden zum angegebenen Zeitpunkt höchstens zweimal mit demselben Qonto-Idempotenzschlüssel wiederholt. Ein unklarer Netz- oder Serverfehler bleibt ein Prüffall. Vor einem Wiederholungsversuch gelten erneut der aktuelle Qonto-Umsatz, die Belegprüfsumme und die Postfachfreigabe.
- Die Belegprüfung liest unterstützte eingebettete Factur-X-/ZUGFeRD-XML ohne KI. Ein durchsuchbares PDF geht bei ausreichender Textqualität als Text zur Prüfung. Erfolgreiche Ergebnisse können je Datei-Prüfsumme und Modellkonfiguration wiederverwendet werden. Zahlungen und Kontierung werden nicht aus XML ausgelöst.
- Mira kann präzise Auftragsstatusfragen lokal lesen. Separate Testaufträge bleiben isoliert. Kundenkommunikation bleibt ein Entwurf, bis der Betreiber den konkreten Versand bestätigt. Kanzlei-Rückfragen erscheinen in der Betreiberübersicht und im Mira-Briefing, ohne der Kanzlei Buchungs- oder Freigaberechte zu geben.

## Prüf- und Einrichtungsbedarf

1. Im Panel die KI-Verbindung mit Inhaltsfreigabe prüfen. Ohne Verbindung startet weder KI-Zuordnung noch automatische Belegauslese.
2. Qonto-Zugang und die vorhandenen Bankkonten prüfen. Bei fehlenden Rechten für `attachment.write` bleibt der Uploadstatus sichtbar und muss im Qonto-Konto geklärt werden.
3. DATEV-Mandatsdaten und Kontierung mit der Kanzlei abstimmen; erst danach einzelne Automatikregeln aktivieren.
4. Push auf den gewünschten Geräten aktivieren und den freigegebenen Betreiber-Mailversand prüfen. Ein gesperrtes Telefon kann einen individuellen Weckton nicht zuverlässig durch eine Webanwendung erzwingen.

## Konkrete weitere Verbesserungen

- Bei unklarem Qonto-Upload kann der Betreiber am Umsatz „Anhang in Qonto prüfen“ wählen. Das Panel liest nur die Anhangliste dieses Umsatzes und vergleicht Name, Größe und Dateityp. Ein Treffer ist kein Dateinachweis: Das Original muss in Qonto verglichen werden. Diese Prüfung speichert keinen neuen Status, lädt keine Qonto-Datei herunter und löst weder Upload noch Buchung aus. Fehlt der lesende Zugriff, bleibt der Status unverändert; die Rolle oder der Schlüssel wird nicht geändert. [Qonto-Transaktionen und Anhänge](https://docs.qonto.com/guides/use-cases/sync-transactions)
- Unbezahlte Lieferantenrechnungen sind ein anderer Importweg als Anhänge bereits gebuchter Umsätze. Der [Qonto-Sammelimport](https://docs.qonto.com/guides/use-cases/bulk-upload-supplier-invoices) dokumentiert `supplier_invoice.write` und einzelne Fehler trotz HTTP 200. Der vorhandene Bankzugang mit Login/API-Schlüssel ist kein Nachweis dieser Rechte. Diesen Weg separat mit Freigabe und Kontoabnahme erst als Prüf-Import einrichten; kein Zahlungsaufruf und keine doppelte Übergabe per API und E-Mail.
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
