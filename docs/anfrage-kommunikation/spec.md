# Direkte Kommunikation an der Kundenanfrage

Auftrag: bestehende Kommunikation Kunde ↔ Betreiber direkt bei einer Anfrage verbessern und nach bestandenen Prüfungen über den vorhandenen Panelweg veröffentlichen. Der neue Auftrag enthält hierfür ausdrücklich die Veröffentlichungsfreigabe. Keine Freigabe für unaufgeforderte Nachrichten an echte Kunden oder Massenversand.

Basis: frisch geprüfter main `14262776e669132a465dd90ec8d74ecd046fc713`. Bestehender auftragsgebundener Chat, privater Dateispeicher, Kundenpasswortkonto und Resend-Benachrichtigung werden weiterverwendet. Screenshot zeigt eine Rundum-Anfrage mit tief verstecktem Kommunikationszugang.

## Anforderungen / Abnahme

1. Betreiber sieht direkt an der Anfrage einen kompakten Kommunikationsbereich mit ungelesenem Status und letzter Nachricht, ohne bereits beim Anzeigen Nachrichten als gelesen zu markieren.
2. Betreiber schreibt und beantwortet Nachrichten im Kontext der Anfrage. Vorlagen für Rückfrage, Fotos und Abholung werden nur als bearbeitbarer Entwurf eingesetzt.
3. Kunde erreicht dieselbe Unterhaltung direkt aus der eigenen Anfrage und kann Nachricht oder Foto auch vor einem Angebot ergänzen.
4. Die erste Betreiberantwort an einen bisher nicht geöffneten Chat kann den vorhandenen E-Mail-Hinweisweg nutzen. Ein widerrufener Zugang wird niemals still reaktiviert.
5. Speicherung, Benachrichtigungsbereitschaft, Anbieterannahme und Lesen werden ehrlich unterschieden. Fehlende Konfiguration oder Versandfehler werden verständlich angezeigt; gespeicherte Nachrichten bleiben erhalten.
6. Ungesendete Texte/Dateien und fehlgeschlagene Sendungen gehen durch Navigation nicht unbemerkt verloren. Doppelklick und technischer Retry erzeugen keine doppelten Nachrichten; Kunde und Anfrage bleiben korrekt zugeordnet.
7. Bestehende Dateien, Konten, Nachrichten, Einwilligungen und Kommunikationskanäle bleiben erhalten. Keine zusätzlichen Passwörter, keine unaufgeforderten Resets, kein zweites Nachrichtensystem.
8. Responsive Oberfläche bei 320, 768, 1024 und 1440 px; Tastaturbedienung, sichtbare Fehler, ausreichende Touchflächen, keine Überlagerung der unteren mobilen Navigation.
9. Vor Veröffentlichung: Unit-/Integrationstests, Lint, Typprüfung, Build, native Browserprüfungen im echten GitHub-CI und unabhängige Standards-/Spec-Reviews. Danach exakten geprüften Stand veröffentlichen und den tatsächlichen Hostinger-Release samt HTTPS prüfen.

## User Stories

1. As an operator, I want to reply within the selected request, so that I do not lose customer and vehicle context.
2. As an operator, I want unread and recent-message information, so that I can identify requests awaiting my response.
3. As a customer, I want to send questions and photos from my own request, so that every message reaches the correct conversation.
4. As an operator, I want editable prompts for common questions, so that I can respond quickly without sending unintended text.
5. As a customer, I want a secure notification of a reply, so that I can return to my existing password account.
6. As a sender, I want clear storage and notification outcomes, so that I can distinguish a saved message from an email delivery.
7. As a sender, I want draft and retry protection, so that navigation or connection problems do not lose or duplicate my message.
8. As an existing customer, I want my account, files and history preserved, so that improved communication does not disrupt my access.

## Architektur und Tests

Auftragsbezogene lesende Summary ohne Threadanlage oder Readreceipt. Explizites Öffnen nutzt vorhandenes `/api/chats/open` und die bestehende gemeinsame Chatkomponente. Sicherheits-, Replay- und Dateitests an echten Anwendungsrouten mit isolierten Daten und abgefangenen Anbietern. Mobile-/Desktopbilder aus dem freigegebenen Linux-GitHub-Browserlauf, kein lokales Hosting.

Nicht umfasst: neue CRM-/WhatsApp-Anbieteranbindung, Umzug, automatische Preise/Termine/Rechnungen, Massenmails oder Produktivtest mit echten Kunden. Eine absolute fehlerfreie 100%-Garantie wird nicht behauptet; tatsächliche Prüfergebnisse und etwaige Laufzeitgrenzen werden dokumentiert.
