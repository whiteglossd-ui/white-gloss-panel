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

## Getrennter Eingang für unbezahlte Lieferanten-PDFs

Nur nach einer gesonderten Freigabe mit `QONTO_SUPPLIER_INTAKE_ENABLED=true`. Der
Betreiber öffnet das Original in der Beleg-Inbox und bestätigt ausdrücklich,
dass es eine unbezahlte Lieferantenrechnung ist, die noch nicht in Qonto liegt.
Es erfolgt kein Upload beim Postfach-/WhatsApp-Abruf, kein Sammelimport und
keine Zahlung. Fotos und separate XML-Dateien bleiben unverändert.

Der [offizielle Qonto-Endpunkt](https://docs.qonto.com/api-reference/business-api/spend-management/supplier-invoices/create-supplier-invoices)
unterstützt API-Schlüssel sowie OAuth (dafür `supplier_invoice.write`).
Der tatsächlich hinterlegte Zugang ist für diesen Vorgang noch nicht live
abgenommen. Das Original-PDF (höchstens 10 MiB) wird unverändert zur Prüfung
eingereicht. Der separate Prüf-Weg startet keinen Bankanhang-Abgleich.
Gleiche Datei-Hashes teilen je Qonto-Organisation einen Auftrag, auch bei
verschiedenen Eingängen. Gleichzeitig vorgemerkte Bankanhänge sperren den
zweiten Weg. Dokumente, die schon manuell in Qonto geladen wurden, muss der
Betreiber vor der Übergabe ausschließen. Bei unklarer Rückmeldung weder den
Vorgang wechseln noch neu senden. Qonto zeigt einzelne Fehler auch unter
HTTP 200; nur ein eindeutig passender Prüfeingang zählt als bestätigt.
