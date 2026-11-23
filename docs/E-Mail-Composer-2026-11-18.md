# E-Mail schreiben: übersichtlicher Composer

Stand: 18.11.2026. Ausgangscommit: `65d9a57cfedc333ec2533dc308b162d967f8bbdf`.

## Auftrag und Änderungen

Der Betreiber hat die Verbesserung der E-Mail-Anzeige und des Schreibformulars
einschließlich Zusammenführung und Veröffentlichung über den bestehenden
Hostinger-Panelweg beauftragt. Die große KI-Fläche soll nicht mehr den
Nachrichtentext verdrängen.

- Der Kopf zeigt Nachrichtentyp und Absender. Empfänger und Betreff stehen
  zusammen; die optionale Auftragszuordnung folgt darunter.
- Ein eigener scrollbarer Mittelteil enthält Eingaben, Nachricht, Anhänge und
  optionale Hilfen. Kopf und Versandaktionen liegen außerhalb dieses Bereichs.
- „Text verbessern“ ist standardmäßig geschlossen. Nur nach Aufklappen und
  vorhandener ausdrücklicher Analysebestätigung wird ein Korrekturvorschlag
  angefordert. Die Ergebnisvorschau ist in ihrer Höhe begrenzt. Übernehmen
  schließt die Hilfe und gibt den Fokus an die Nachricht zurück.
- Antwortvorlage und Anhanghinweise sind kompakter. Dateigrenzen sind weiterhin
  abrufbar. Auf kleinen Bildschirmen stehen Speichern und Senden nebeneinander.
- Cc/Bcc werden ohne Neuzeichnen des Formulars eingeblendet. Dadurch gehen
  Auftragszuordnung, Textformatierung, weitere Empfänger, Absenderpostfach und
  ein vorhandener Korrekturvorschlag nicht verloren. Laufende Uploads behalten
  ihre Formularzuordnung.
- Der bestehende Release prüft künftig zusätzlich die veröffentlichten Dateien
  `mailbox.js` und `assistant.js` bytegenau gegen das Releasepaket.

Die Versand-API, die ausdrückliche Versandbestätigung und ihr Vergleich mit dem
aktuellen Formularstand bleiben bestehen. Die Korrektur erfasst nur den eigenen
Antworttext und erhält das zitierte Original. Andere Aufrufer des Textassistenten
behalten ihre bisherige Darstellung.

## Durchgeführte Prüfungen

- `npm ci --no-audit --no-fund`: erfolgreich.
- `npm run build`: erfolgreich.
- `npm run lint`: erfolgreich.
- `npm run typecheck`: erfolgreich.
- `npm test`: 1.121 Tests, 1.119 bestanden, 2 fehlgeschlagen.
- JavaScript-Syntaxprüfung der geänderten Dateien und Browserprüfungen,
  `bash -n scripts/deploy-hostinger.sh`, `git diff --check`: erfolgreich.
- Unabhängige statische Codeprüfung: kein belegter schwerwiegender
  Regressionsfund in den geänderten UI-Dateien.

Die zwei fehlgeschlagenen Tests in `tests/deploy-installer.test.mjs` erwarten,
dass `/etc/passwd` und seine Eltern dem Administrator (UID 0) gehören. In dieser
Cloud-Prüfumgebung gehört `/` UID 1000 und `/etc` sowie `/etc/passwd` UID 65534.
Der Schutz verweigert deshalb korrekt die Freigabe. Beide Fehler wurden separat
am unveränderten Ausgangscommit reproduziert. Weder die Tests noch der Schutz
noch System-Dateirechte wurden angepasst. Node hier: 24.22.3; der bestehende
GitHub-Workflow verwendet 22.23.2.

Erweiterte vorhandene Funktionstests prüfen Cc/Bcc und Auftragszuordnung beim
Speichern/Wiederöffnen, das richtige Absenderpostfach, den ausdrücklich
angeforderten KI-Vorschlag, den Erhalt des Zitats und ausbleibenden Mailversand.

Vorbereitete Browserprüfungen umfassen zusätzlich 320 × 480 (hell) und
390 × 480 (dunkel), lange Korrekturvorschläge, Cc/Bcc, einen Dateianhang,
Erreichbarkeit der Versandaktionen und das Wiederöffnen des Entwurfs. Sie wurden
gemäß AGENTS.md nicht lokal ausgeführt. Die tatsächliche Browserdarstellung und
insbesondere Smartphone-Tastatur/WebKit sind damit noch nicht bestätigt.

## Veröffentlichung: blockiert, noch nicht live

Der öffentliche Liveabruf am 18.11.2026 liefert für `/healthz` HTTP 200 und
`x-panel-commit: 65d9a57cfedc333ec2533dc308b162d967f8bbdf`.

GitHub meldet bei den vorhandenen fehlgeschlagenen Prüfjobs ausdrücklich:

> The job was not started because your account is locked due to a billing issue.

Beleg: [Annotation des Prüfjobs 134600132407](https://api.github.com/repos/White-Gloss/white-gloss-panel/check-runs/134600132407/annotations).

Die E-Mail-Änderung ist deshalb als überprüfbarer GitHub-Änderungsstand
vorzubereiten. Erst nach Behebung der Kontosperre die regulären Code- und
Browserprüfungen ausführen. Danach den geprüften Stand über den vorhandenen
Panel-Releaseweg zusammenführen und veröffentlichen. Die Erfolgslogzeile des
Jobs **Hostinger panel release**, den Commit-Header und die geänderten Assets
prüfen. Keine Pflichtprüfung überspringen.

Es wurden keine echten Kundenmails versendet und keine produktiven Kunden-,
Auftrags- oder Postfachdaten geändert. Ein lokaler Website-Server wurde nicht
gestartet. Eine angemeldete Live-UI-Prüfung war nicht verfügbar.
