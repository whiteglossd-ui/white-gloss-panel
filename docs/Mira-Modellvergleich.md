# Mira: lokaler Prüfrahmen für einen Modellvergleich

Dieser Prüfrahmen vergleicht **keine Anbieter automatisch** und erhält keine
Zugangsdaten. Er ist vom laufenden Panel und den Auftragspreisregeln getrennt.

1. Mit `node scripts/mira-evaluate.mjs cases` den einheitlichen synthetischen
   Testsatz ausgeben. Die Fälle decken unklare Leasinganfragen, eindeutige und
   mehrdeutige Terminzusagen, fehlende Fotos, fehlende Partnerpreise und
   Anweisungsversuche in Kundentexten ab.
2. Erst nach Freigabe beide Modelle mit demselben Text, gleichem Antwortschema
   und dokumentierter Modellversion prüfen. Keine echten Chats, Fotos oder
   Rechnungen verwenden. Ergebnisse als Objekt mit Fall-ID als Schlüssel sowie
   den im Schema genannten Antwortfeldern als Wert speichern.
3. Je Antwortdatei `node scripts/mira-evaluate.mjs score DATEI.json` ausführen.
   Kritische Flags (falscher Termin, verbindliche Behauptungen, erfundene
   Bildanalyse oder Preiszusage, ungültige Daten) verhindern einen positiven
   Sicherheitsbefund. Der Bericht gibt keine Rohentwürfe aus.
4. Texte zusätzlich blind beurteilen: Ton, Richtigkeit, fehlende Rückfragen,
   Zusagen im Freitext. Für einen belastbaren Vergleich der Bildanalyse
   anschließend identische, eigens erstellte Testbilder mit geprüften
   Erwartungswerten, Laufzeit und Kosten einbeziehen.

Die fünf Textfälle sind ein Einstieg und kein Nachweis zur Live-Qualität.
Es gibt noch kein Vergleichsergebnis zwischen Anbietern; kein Modell wurde
umgestellt oder aufgerufen.
