# Etappe 7K – Sicherheitsbefunde Antigravity (22.12.2026)

Draft auf #121. Nichts live, kein Merge, Schalter aus, V10-Gate zu. Wirkt erst nach Lars' „Live gehen“ und Merge.

## Entscheidungen Lars (22.12.2026)
- Editor „Preise, Texte & Fotos“ strikt nur Betreiber.
- Rechte `datenkern.entwurf` vergibt und entzieht nur Lars.
- `setup-link` aus.
- EXIF bei Kundenfotos entfernen.

## Befunde und Korrekturen

| Nr. | Befund (selbst geprüft) | Korrektur | Beleg (Test) |
|---|---|---|---|
| B-1 | `request` mit `purpose: setup-link` legte sofort ein Konto mit Passwort an und schickte das Passwort im Klartext per E-Mail. Ohne E-Mail-Bestätigung. Eingangsbestätigung mit Schalter aus schickte ebenfalls ein Passwort. **Betrifft auch das live laufende main.** | `setup-link` läuft jetzt wie `access-link`: neutrale Antwort, nur 24-Stunden-Einladungslink. Kein Konto, kein Passwort vor der Bestätigung. Alte wartende `setup-link`-Aufträge werden ohne Mail storniert. Eingangsbestätigung immer mit Einladungslink. | `customer-start`, `customer-link-renewal`, `kundenweg-einladung`, `website-intake-http` |
| B-2 | Mitarbeiter und KI konnten Preis-Entwürfe, Einstellungen, Fotos und Foto-Zuordnungen (`media_ids`) anlegen. | Sperre in der Engine (`src/datenkern.mjs`, gilt für API, Team-Zugang, MCP und KI-Assistent): Preistabellen, Einstellungen, `dk_media`, `preistext:`-Einträge und `media_ids` nur Betreiber. Texte als Entwurf bleiben für Mitarbeiter/KI erlaubt. Editor-Bereich im UI nur für Betreiber. | `datenkern-editor`, `datenkern`, `datenkern-inhalte`, `datenkern-haertung`, `datenkern-pruefsumme`, `datenkern-mcp`, `datenkern-ui`, `mediathek` |
| B-3 | Mitarbeiter mit `team.manage` und eigenem `datenkern.entwurf` konnten das Recht weitergeben. | `team.mjs`: `datenkern.entwurf` nie über delegierte Verwaltung vergebbar oder entziehbar. Nur Lars. | `datenkern-team` T5.6 |
| B-4 | Medien-GET setzte CSP `default-src 'none'; sandbox` und Cache `private, max-age=300`. Der globale Header-Wrapper überschrieb beides (behält nur CSP, die mit `sandbox` beginnt). | Editor-Medien und Webseiten-Medien setzen `sandbox; default-src 'none'` und `no-store`. | `datenkern-ablage` (durch die echte App), `datenkern-editor` |
| EXIF | Kundenfotos wurden mit EXIF (GPS, Kamera, Zeit) gespeichert. | Neues Modul `server/kundenfoto-metadaten.mjs`. Bereinigt vor dem Speichern: Webseiten-Anfrage (`booking-photos`), Kunden-Chat (`chat`), Geschäftskunden-Portal (`business-portal`). JPEG: EXIF/XMP/Kommentare weg, nur Ausrichtung bleibt. PNG: eXIf/tEXt/zTXt/iTXt/tIME und Daten hinter IEND weg. WebP: EXIF/XMP weg. Unlesbar mit Metadaten: Ablehnung (422). Videos/PDFs unverändert. | `kundenfoto-metadaten`, `chat`, `chat-ui` |
| B-5 bis B-9 | **Nicht verifiziert – Bericht liegt nicht vor.** Weder auf GitHub noch in dieser Sitzung. Ersatzweise eigene Prüfung E-1 bis E-7 (unten). | Antigravity-Text weiter nötig, um B-5 bis B-9 abzuhaken. | – |

## Prüfungen lokal
- `npm test`: 1874/1875. Einziger Fehlschlag, bekannt: „panel data directories are created and repaired through directory descriptors“ (läuft im Container als root, auf dem GitHub-Runner grün).
- `npm run lint`: bestanden. `npm run typecheck`: 0 Fehler.
- `npm run test:browser`: nur auf dem GitHub-Runner.

## Offene Punkte
- **O-7K-1:** B-5 bis B-9 – Bericht nachreichen.
- **O-7K-2 (erledigt 22.12.2026):** B-1 allein als Hotfix #124 gegen `main`, nach Lars' Freigabe gemergt (`4aebb2e`) und veröffentlicht. Beleg unten.
- **O-7K-3 (teilweise erledigt):** WhatsApp-Fotos, die Lars einem Auftrag zuordnet, werden jetzt ohne Metadaten gespeichert (Nachtrag unten). Offen: das WhatsApp-Nachrichtenarchiv (`whatsapp-media`, Original im Chatverlauf) bleibt unverändert. Mitarbeiter-Fotos (`order-media`, Übergabe) sind keine Kundenfotos und bleiben unverändert.
- **O-7K-4 (erledigt):** Tote Helfer für Passwort-Mails (`prepareCustomerPassword`, `issueCustomerPassword`, `customerPasswordText`) entfernt. Nachtrag unten.

## Nachtrag: Preis-Engine gleich wie Webseite (Gegenprüfung Grok zu Webseite #126)
- **Befund (selbst geprüft):** Alcantara + Dachhimmel bekamen nur den Hinweis „Höchstbetrag“, addiert wurde trotzdem beides. Faktenblatt 2.5: „Online-Summe = Höchstbetrag. Derselbe Arbeitsgang an derselben Fläche nur einmal.“
- **Korrektur:** Je Höchstbetrag-Gruppe zählt online nur der höhere Betrag. Die andere Zeile steht mit 0 € und `maxAmount: true` da. Beispiel Classic kompakt + Dachhimmel Flecken (79 €) + Alcantara (ab 99 €): 269 € statt 349 €. Hinweis „verbindlicher Preis nach Prüfung“ bleibt.
- Ersetzt die Etappe-1-Auslegung L4 („Kennzeichnung ohne Abzug“).
- `src/price-engine-v10.mjs` ist byte-gleich mit der Webseite (Prüfsumme dort im Test festgeschrieben). Test: `price-engine-v10`.

## Nachtrag: Browserprüfung START001/START002 an B-1 angepasst
- **Befund (CI `aabe568`, Job browser):** 4 rot. START001 (320/390/1440) und START002 erwarteten noch das Passwort in der Eingangsbestätigung.
- **Korrektur:** Beide Tests prüfen jetzt den neuen Weg: Mail nur mit 24-Stunden-Link, kein Konto vorher, Kunde wählt sein Passwort selbst, Link behält sein eigenes Anfrage-Ziel (manipuliertes `returnTo` wirkungslos), Bestandskonto meldet sich normal an.
- Keine Schwelle abgeschwächt: fremde Konten, fremde Anfragen, Rücksprung nach außen und Sitzungsschutz bleiben geprüft.

## Nachtrag: Hotfix B-1 live (`4aebb2e`)
- Lars' Freigabe „Hotfix live gehen“, nur #124. Gesamt-Stapel, V10 und Konfigurator nicht gemergt, nicht live.
- Releasejob „Hostinger panel release“ (Lauf 50970450330) grün, Logzeile: „Hostinger-Panel veröffentlicht und über HTTPS geprüft: 4aebb2e826ca23588981fd95856f206df7160ad5“.
- `GET https://panel.white-gloss.de/healthz`: 200, `X-Panel-Commit: 4aebb2e826ca23588981fd95856f206df7160ad5` (vorher `9b18d8e…`).
- `POST /auth/customer/request` mit Zweck `setup-link` und reservierter Test-Adresse `…@example.invalid` (nicht berechtigt: keine Mail, kein Konto): 200, „… erhalten Sie einen persönlichen Zugangslink per E-Mail …“. Alter Code hätte „… erhalten Sie Zugangsdaten per E-Mail.“ geantwortet. setup-link ist live aus.
- `GET /auth/customer`: 200, `cache-control: no-store`, CSP gesetzt.
- Eingangsbestätigung ohne Passwort, nur 24-Stunden-Link: live **Nicht verifiziert** (nur mit echter Anfrage prüfbar, nicht ausgelöst). Belegt durch die grünen Prüfungen check und browser auf `4aebb2e`.

## Nachtrag: WhatsApp-Fotos ohne Metadaten (O-7K-3)
- `server/whatsapp.mjs` (`assignMedia`): Erst wird die Prüfsumme des WhatsApp-Originals geprüft, dann `stripCustomerPhoto`. Gespeichert werden nur die bereinigten Bytes; Prüfsumme und Größe in `assets` passen zu ihnen. PDFs bleiben unverändert.
- Test `tests/whatsapp.test.mjs` (Fotozuordnung): synthetisches JPEG mit EXIF/GPS → gespeichert ohne „Exif“ und ohne Kameratext, Bilddaten erhalten, Prüfsumme passt. Gegenprobe ohne Fix: rot („stored WhatsApp photo carries no metadata“).

## Nachtrag: Eigene Sicherheitsprüfung E-1 bis E-7 (Ersatz, solange B-5 bis B-9 fehlen)
Geprüft sind die neuen Angriffsflächen aus dem Stapel (Panel #118 bis #123, Webseite #126/#127). Nur Code gelesen und Tests laufen lassen, nichts live ausgelöst.

| Nr. | Stelle | Ergebnis |
|---|---|---|
| E-1 | Panel `GET /api/website/fassung` (`server/website-fassung.mjs`) | In Ordnung. Nur GET, Browser-Aufrufe (Origin/Sec-Fetch-Site) 403, Bearer-Schlüssel ab 32 Zeichen mit zeitkonstantem Vergleich, Antwort signiert, `no-store`. |
| E-2 | Panel Bildroute der Fassung | In Ordnung. Liefert nur Fotos der veröffentlichten Fassung, nie Entwürfe oder Kundenfotos. Prüfsumme der Bytes, `sandbox`-CSP, `nosniff`, `same-origin`. |
| E-3 | Webseite JSON-LD aus Panel-Texten (FAQ, Seiten-Schema) | In Ordnung. `serializeJsonLd` maskiert `<`, ein Text kann den `<script>`-Block nicht verlassen. |
| E-4 | Webseite `/api/fassung-bild/$sha` | In Ordnung. Nur beim Abholen geprüfte Bytes der Fassung; Probe-Fotos nur in der Prüfserver-Vorschau; `nosniff`. |
| E-5 | Konfigurator-Anfrage | In Ordnung. Ratenbegrenzung, der Server rechnet den Preis selbst, Testanfragen sind synthetisch und lösen keine Eingangsmail aus. |
| E-6 | Kundenzugang nach B-1 | **Behoben.** Tote Passwort-Mail-Helfer entfernt (kein Weg zurück zum Klartext-Passwort per Mail). Beschriftung „Zugangslink anfordern“ statt „Zugangsdaten anfordern“, Mail-Liste „Eingangsbestätigung & Zugangslink“. |
| E-7 | Vorschlagspasswort (seit 28.11.2026 live) | **Hinweis, keine Änderung.** Das Panel schlägt beim Festlegen ein 7-stelliges Passwort vor (54 Zeichen Alphabet, rund 40 Bit). Selbst gewählte brauchen 15. Anmeldung ist ratenbegrenzt. Entscheidung Lars: so lassen oder Vorschlag auf 15 Zeichen anheben. |

## Nachtrag: WhatsApp-Nachrichtenarchiv (O-7K-3)
- Fotos, die einem Auftrag zugeordnet werden: ohne Metadaten (siehe oben).
- Das Archiv im Chatverlauf bleibt bewusst das **unveränderte Original**: Dieselbe Datei kann als Buchhaltungsbeleg übernommen werden (`eligibleWhatsAppDocument` erlaubt Bilder), und die Prüfsumme wird gegen WhatsApp geprüft. Ein Bereinigen würde den Beleg verändern. Zugriff nur Betreiber.
- Ob WhatsApp selbst Standortdaten aus Fotos entfernt: **Nicht verifiziert.**

## Nachtrag: Antigravity B-5 bis B-9 (Gegenprüfung 22.12.2026)
Die Gegenprüfung nannte die Punkte ohne festen Wortlaut für B-5 bis B-9. Festgelegt und geprüft wie folgt. Alles nur im Draft, nichts live.

| Nr. | Befund | Ergebnis | Beleg |
|---|---|---|---|
| B-5 | EXIF bei WhatsApp, Kundenportal und Buchung bereinigen, ohne das Buchhaltungsoriginal zu zerstören | **Behoben.** Neuer Helfer `serveCleanImage` (`server/private-file.mjs`): JPEG/PNG/WebP werden **beim Ausliefern** bereinigt, auch Altbestand. Die gespeicherte Datei bleibt Byte für Byte (Prüfsumme, Belegimport über `readStoredWhatsAppOriginal`). Gilt für WhatsApp-Archiv, Auftragsfotos (Buchung, Galerie, Kundenportal), Chat, Geschäftskundenportal und Befundfotos. Beim Hochladen wurde schon vorher bereinigt (Buchung, Portal, Chat, WhatsApp→Auftrag). | `tests/sicherheit-b5-b9.test.mjs`, `tests/whatsapp-documents.test.mjs` (B-5); Gegenprobe ohne Fix rot |
| B-6 | Editor nur Lars, auch Nicht-Preis-Inhalte | **Behoben.** Mitarbeiter legen keine Entwürfe mehr an und ändern nichts, auch nicht FAQ, Texte, Orte, Zeiten. Drei Schichten: Engine (`noStaffWrites`), Rechte-Matrix (`entwurf` nur Betreiber und KI), Oberfläche (nur ansehen, kein „Neuer Entwurf“, kein „Bearbeiten“). Häkchen heißt jetzt „Webseite & Preise · nur ansehen, ändern und veröffentlichen nur der Betreiber“. | `tests/sicherheit-b5-b9.test.mjs`, angepasste 2E-5-Tests (T5.2, T3.7, 5K.2), Browsertest `datenkern-b6-mitarbeiter-nur-ansehen` |
| B-7 | KI überschreibt fremde Entwürfe nicht | **Behoben.** KI ändert nur Entwürfe, die zuletzt **dieselbe** KI-Verbindung bearbeitet hat. Entwürfe von Lars, vom System (z. B. Textpaket #125) oder einer anderen KI bleiben unberührt (403). | `tests/sicherheit-b5-b9.test.mjs` |
| B-8 | Kundenweg-Umgehung über `/auth/request` + `/auth/redeem` | **Geprüft, keine Lücke. Entscheidung Lars.** Der Weg ist die bestehende Kundenportal-Anmeldung (live): Link **und** 6-stellige PIN in derselben Mail an die Adresse eines echten Auftrags oder eines freigegebenen Geschäftskunden-Zugangs. Er legt **kein Konto und kein Passwort** an, nur eine Sitzung (24 h). Schutz: Link 256 Bit, 10 Minuten, einmalig; PIN höchstens 5 Versuche; Ratenbegrenzung je Adresse (5/h) und IP (20/h); neutrale Antwort (verrät nicht, ob es einen Auftrag gibt); Testaufträge und Papierkorb sind ausgeschlossen. Wer die Mail nicht hat, kommt nicht hinein. Schließen würde bestehende Kunden ohne Einladung aus dem Portal aussperren. | `tests/password-pin.test.mjs` („customer needs both link and PIN …“, „five incorrect PINs …“, „customer access refuses foreign, synthetic and revoked offers“), `tests/auth-compat.test.mjs` |
| B-9 | Restprüfung neue Angriffsflächen | **E-1 bis E-5 in Ordnung, E-6 behoben, E-7 Hinweis** (Tabelle oben). | siehe Abschnitt E-1 bis E-7 |

**Entscheidung Lars zu B-8 (Empfehlung zuerst):**
1. **So lassen (empfohlen).** Grund: gleich stark wie die 24-h-Einladung (beides beweist nur den Zugriff auf das Postfach), bestehende Kunden behalten den Zugang.
2. Nur noch für Kunden mit eingerichtetem Zugang (Einladung angenommen). Folge: Altkunden müssen eine neue Einladung bekommen.
3. Ganz schließen. Folge: Kundenportal nur noch mit Passwort; „Passwort vergessen“ schickt eine neue 24-h-Einladung.

**WhatsApp-Archiv (ersetzt die Aussage oben):** Das Original bleibt gespeichert und für die Buchhaltung prüfbar. Angezeigt und heruntergeladen wird es seit B-5 nur noch bereinigt.
