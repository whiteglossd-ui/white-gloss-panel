# Getrennter Qonto-Eingang für unbezahlte Lieferanten-PDFs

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
