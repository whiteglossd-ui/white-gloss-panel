# n8n-Testverbindung im Panel

Der Betreiber startet unter **Einstellungen** einen von zwei fest hinterlegten Testfällen.
Das Panel erhält eine Arbeitskarte als Entwurf. Keine Freitexte, SMTP-/WhatsApp-Aktionen,
Bankdaten, CRM-Schreibzugriffe oder Produktivdaten in dieser Schnittstelle.

## Schnittstelle

- Infrastruktur: eigener n8n-Webhook-Workflow mit Header-Authentifizierung und eigener
  zufälliger Zugangsinformation, ohne Verbindung zu Kundenkanälen oder Buchhaltung.
- Panel-Konfiguration: HTTPS-Ursprung der Hostinger-n8n-Instanz in `WG_N8N_PILOT_ORIGIN`,
  ohne Pfad oder abschließenden Schrägstrich, und `WG_N8N_PILOT_KEY` ausschließlich
  in der Server-Konfiguration. Fehlt ein Wert, bleibt der Test deaktiviert.
- POST `/webhook/white-gloss-panel-agent-pilot-v1`; n8n prüft den Header
  `X-White-Gloss-Pilot-Key` vor einer Ausführung. Wert nicht im Workflow, Git oder
  Editortext hinterlegen; eigener Zugang im n8n Credential Store.
- Eingabe: `{version:1,caseId:"interior"|"ceramic",testOnly:true,inquiry:{...}}`.
  Der Workflow verwirft alle Werte bis auf den Fallbezeichner und verarbeitet nur
  eigene fest hinterlegte Testdaten. Kein generischer öffentlicher Agentenkanal.
- Antwort: `{version:1,caseId,summary,missing,replyDraft}`, mit `missing` als
  Textliste. Weder Einträge anlegen noch Anweisungen oder Aktionen zurückgeben.
- Bei Fehler keine automatische Wiederholung und keine Ausweichroute mit mehr Rechten.
  Panel-Anzeige unterscheidet Konfiguration von einem ausgeführten Test.

## Freigabekriterien

Vor Live-Schaltung gesondert nachweisen: Anfrage ohne Header und mit falschem Header wird
abgewiesen; beide Testfälle liefern nur einen Entwurf; nichts wird an Kunden gesendet,
keine Termine oder Zahlungen werden ausgelöst. Anbieter-Fehler und ungültige Antworten
bleiben ohne Seiteneffekt. Bestehende Hermes-, Mira- und Qonto-Wege bleiben unverändert.
