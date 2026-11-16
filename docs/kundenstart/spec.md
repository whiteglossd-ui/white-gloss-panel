# Kundenstart direkt bei der Website-Anfrage

Anschlussauftrag: Nach einer Website-Anfrage erhält der Kunde die bestehende kombinierte Eingangs-/Zugangsmail, legt sein Passwort fest und gelangt unmittelbar zu seiner Anfrage. Dort kann er Wünsche ergänzen, Besonderheiten mitteilen, Fotos hochladen und WhatsApp öffnen. Der bestehende Angebots-, Termin- und Auftragsablauf bleibt bestehen. Die bereits erteilte Veröffentlichungsfreigabe für diesen zusammenhängenden Kommunikationsablauf gilt fort. Keine echten Testmails oder Kundenaktionen.

Aktuelle Basis: Panel `7852d996905dbeee0ccee8efcdb7f2e6b2f6fc5a` (Live-Release nachgewiesen), Website `b40e02445860d949527fbf7cd2a47b379efa6981` frisch abgerufen. Panel-Basis zuletzt mit 992 Tests und 145 nativen CI-Browsertests erfolgreich geprüft. Beide Arbeitsbäume waren vor Beginn sauber.

Website-Provenienz: Zuletzt nachgewiesener Website-Release ist `ca4fbc77fb9aeda96bc4a6abe9d9d8208ff8c365`, Deploymentlauf `43686103851` und späterer erfolgreicher Production-Smoke `43749723023`. Die hier relevanten Website-Intake-/Übergabedateien sind zwischen diesem Release und dem neueren Website-main unverändert. Auch die WhatsApp-Nummer ist im veröffentlichten `src/data/site.ts` belegt. Für diese Änderung wird ausschließlich das Panel angepasst.

## Abnahme

1. Die Anfrage wird vor dem Versand gespeichert. Bestehender unmittelbarer Versandversuch und Wiederholungs-/Fehlerstatus bleiben erhalten; kein zweiter Mailweg und keine zusätzliche Bestätigung.
2. Neue Eingangsbestätigungen enthalten den sicheren Einrichtungsweg bzw. für bestehende Passwörter einen normalen Login-Link und das konkrete Anfrageziel. Die E-Mail erklärt kurz Wünsche, Nachrichten und Fotos im Kundenbereich; Auftrag und Termin bleiben unverbindlich.
3. Nach erfolgreicher Passwortvergabe entsteht atomar eine frische geschützte, revisionsgebundene Sitzung. Der Kunde landet unmittelbar im eigenen Vorgang. Bestehende Passwörter werden nicht durch Einrichtung überschrieben; widerrufene/abgelaufene/verbrauchte Grants erzeugen keine Sitzung. Eine ausdrücklich angeforderte Passwortzurücksetzung behält ihre vorhandene Verifikation und widerruft alte Sitzungen; nach erfolgreichem Speichern wird auch dabei ausschließlich der verifizierte Kunde frisch angemeldet.
4. Weiterleitungen erlauben nur bekannte interne Kundenpfade und kanonische `/kunde#<UUID>`-Ziele. Das Ziel allein gewährt keinen Datenzugriff. Bestehende Tokenpfad-Prüfungen werden nicht versehentlich aufgeweitet. Mehrfachanfragen, fremde Sitzungen und manipulierte Ziele werden getestet.
5. Kundenübersicht zeigt die aktuelle Anfrage kompakt und bietet klare nächste Schritte: Wünsche/Anfrage ergänzen, Nachricht schreiben, Fotos senden. Vorhandene Formulare und Chat werden verwendet; keine automatische Preis-, Angebots- oder Terminänderung.
6. WhatsApp verwendet ausschließlich die im aktuellen Website-Code hinterlegte Nummer `4915233540284`. Es öffnet separat und überträgt keine Nachricht automatisch ins Panel. Vorbefüllter Text enthält höchstens die Vorgangsnummer, keine Zugangstokens oder privaten Gesprächsinhalte.
7. Konten, Dateien, Anfragen, Kommunikationskanäle, Entwurfsschutz und bestehende Folgeprozesse bleiben erhalten. Kein Massenversand oder Passwortreset zur Umstellung.
8. Nachweis durch gezielte serverlose Integrationstests, vollständige Regression, Typprüfung/Lint/Build, native CI-Mail→Einrichtung→eigene-Anfrage-Prüfungen, Mobil-/Desktopbilder und getrennte Sicherheits-/Spec-Reviews. Veröffentlichung erst nach Abnahme über bestehenden Hostinger-Weg; echter HTTPS-Releasebeleg erforderlich.

## User Stories

1. As a new customer, I want one receipt email with secure access, so that I can continue my inquiry without searching for another message.
2. As a new customer, I want to enter my own inquiry immediately after choosing my password, so that I do not need to sign in a second time.
3. As an existing customer, I want the email to open the relevant inquiry after login, so that my other requests do not distract me.
4. As a customer, I want to add wishes and photos and explain special circumstances, so that White Gloss can prepare the right offer.
5. As a customer, I want a clearly separate WhatsApp contact, so that I can choose that channel without expecting automatic portal synchronization.
6. As a customer, I want expired links and failed or repeated submissions handled safely, so that my account and stored inquiry remain protected.
7. As an operator, I want customer additions to remain identifiable and nonbinding, so that existing agreed services and prices are not silently changed.

## Umsetzung und Grenzen

Bestehende Authentifizierung, Konto- und Anfragerouten verwenden. Weiterleitungsziel als Navigationshinweis, niemals als Berechtigung behandeln. Frische Sitzung innerhalb der geschützten Passworttransaktion; mehrere Set-Cookie-Header korrekt über den bestehenden Node-Adapter weiterreichen. Keine neue Authentifizierungsplattform. Für den Mailablauf genügt der vorhandene Hash-Anker; ein allgemeiner Bookmark-/Routingumbau ist nicht Teil dieser Änderung.

Die bestehende Kundenkarte und die vorhandenen Änderungswünsche bilden die Oberfläche. Keine zusätzlichen Leistungskarten, zweite Chatabläufe oder automatische WhatsApp-Anbindung. Keine Garantie einer sofortigen Zustellung durch einen externen E-Mail-Anbieter; Speicherung, Versandversuch, Annahme und Zustellung werden weiterhin getrennt behandelt.
