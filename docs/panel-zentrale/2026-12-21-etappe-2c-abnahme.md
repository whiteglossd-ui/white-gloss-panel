# Etappe 2C „API, MCP, Rechte“: Abnahmebericht

Stand 21.12.2026. Eigener Draft-PR, gestapelt auf PR #105 (Branch `claude/etappe-2c-api-mcp-rechte`, Basis `claude/etappe-2b-entitaeten-fotos-seo`).
Kein Merge, kein Livegang, V10-Gate gesperrt, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten an externe KI.

## 1. Ergebnis kurz

- **Drei neue Server-Module, noch nirgends eingebunden** (Verdrahtung = Etappe 2E). Es gibt keine Live-Wirkung, denn kein bestehender Code importiert sie.
  - `server/datenkern-rechte.mjs`: Wer darf was. Die Rolle kommt nur aus der Anmeldung.
  - `server/datenkern-api.mjs`: HTTP-Schnittstelle `/api/datenkern/…` für die Oberfläche (2D).
  - `server/datenkern-mcp.mjs`: KI-Werkzeuge im MCP-Format. Sie können nur lesen, Entwürfe anlegen und ändern und Texte prüfen.
- **Rolle nie aus der Eingabe.** Anmeldungen entstehen nur über vier gekennzeichnete Fabriken. Ein nachgebautes Objekt zählt als „nicht angemeldet“ (401). Rollen-Felder im Text werden mit 400 abgelehnt. Abfrage und Kopfzeilen werden nie gelesen.
- **KI und Mitarbeiter nur Entwürfe.** Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen, Reihenfolge, Protokoll und Bild-Upload darf nur der Betreiber.
  Drei Schichten: Rechte-Modul, Datenkern-Engine und Datenbank-Trigger.
- **Die heutige ChatGPT-Verbindung schreibt nichts.** KI-Entwürfe über MCP brauchen einen eigenen Scope (`panel:datenkern.entwurf`), den es noch nicht gibt. Ob er kommt, entscheidet Lars (O12).
- **Bild-Upload** nur für den Betreiber. `prepareMediaEntry` ist Pflicht: EXIF/GPS und Co. werden vor der Ablage entfernt. Der Eintrag startet als Entwurf. Die Ablage liegt außerhalb des Repositorys und wird erst in 2E eingerichtet; bis dahin kommt 503 und nichts wird gespeichert.
- **Faktenwächter** wirkt über API und MCP gleich (Preise, Garantien, Wochenendtermine, Slogan exakt „No Compromise. Only Results.“).
- **Lokal:** Lint ✓, Typecheck ✓. `npm test`: 1709 Tests, 1708 bestanden. Der eine Fehler ist der bekannte Root-Test des Installers (Abschnitt 10). 13 Gegenproben (Abschnitt 7).

## 2. Auftrag → Umsetzung

Abnahmekriterien aus [Bericht 2B, Abschnitt 10](2026-12-21-etappe-2b-abnahme.md#10-abnahmekriterien-für-2c-api-mcp-rechte) und Auftrag Muse 2C.

| Auftrag | Umsetzung | Beleg (Test) |
| --- | --- | --- |
| Rolle immer aus der Anmeldung, nie aus der Eingabe | Fabriken `ownerAuth`, `teamAuth`, `mcpAuth`, `kiAssistantAuth` mit Kennzeichen (WeakSet). `datenkernActor` liest nur diese. | api „Rolle nur aus der Anmeldung …“ |
| KI-Zugang = `ki` | MCP und KI-Assistent ergeben `actorKind` `ki`. Im Protokoll steht `ki:mcp:<Kurzkennung>` bzw. `ki:assistent`. | api Test 1, mcp „KI legt Entwürfe an …“ |
| KI-Token: kein Veröffentlichen, kein Papierkorb, keine aktiven Einträge | 403 bei Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen, Reihenfolge, Protokoll, Freigaben, Papierkorb-Liste, Upload und Ändern aktiver Einträge. Gegenprobe: Der Betreiber darf alles davon. | api „KI kann nicht veröffentlichen …“, mcp „KI kann nicht freigeben …“ |
| Mitarbeiterrechte aus den zentralen Einstellungen | Recht `datenkern.entwurf` im bestehenden Kontomodell (`team_accounts.permissions`). Ohne das Recht: 403. Werkstattzugänge: nie. Das Angebot in den Einstellungen kommt in 2E (D27). | api „Mitarbeiterrecht …“ |
| `prepareMediaEntry` Pflicht, Ablage außerhalb des Repos | `POST /api/datenkern/medien` ruft `prepareMediaEntry` auf und legt nur die bereinigten Bytes ab (`mediaStore.put`). `dk_media` lässt sich anders nicht anlegen. | api „Bild-Upload …“, Gegenprobe 8 |
| HEIC/WebP | Nicht in 2C: Dafür braucht es eine neue Bibliothek (D41, offen). Bis dahin 415 mit klarer Meldung. | api Upload-Test (GIF → 415) |
| Faktenwächter, Slogan exakt | gleiche Prüfung über API (422) und MCP (`isError`), dazu ein eigenes Prüfwerkzeug `text-pruefen` | api „Faktenwächter …“, mcp „Faktenwächter über MCP …“ |
| Keine Wochenendtermine behaupten (O7) | Der Faktenwächter lehnt „Termine am Wochenende nach Absprache möglich“ ab (Meldung nennt O7). Der Widerspruch auf der Live-Seite wurde nicht übernommen. | api Test „Faktenwächter …“ |
| V10-Gate zu, live 149/349 € | `/live` liefert `{live:null, gate:{open:false}}`. MCP-Vorschau `live: null`. Die Gate-Konstante bleibt unverändert. | api Tests 2 und 4, mcp Test 2 |
| Nichts endgültig löschen | `DELETE` → 405 mit Hinweis auf den Papierkorb. Kein Lösch-Werkzeug. | api „Ursprung, Format …“ |
| Tests zuerst | Beide Testdateien liefen zuerst rot (`ERR_MODULE_NOT_FOUND`), danach wurde gebaut. | Abschnitt 10 |

## 3. Rechte-Matrix (`DATENKERN_ACTIONS`)

| Aktion | Betreiber | Mitarbeiter (mit Recht) | KI |
| --- | --- | --- | --- |
| lesen (Vorschau, Freigabe, Live, Einträge, Text prüfen) | ✓ | ✓ | ✓ |
| entwurf (anlegen, ändern) | ✓ (auch aktiv) | nur Entwürfe | nur Entwürfe, über MCP nur mit Scope `panel:datenkern.entwurf` |
| veroeffentlichen, rueckgaengig | ✓ | – | – |
| papierkorb, wiederherstellen, zuruecksetzen, reihenfolge | ✓ | – | – |
| protokoll, freigaben (Liste) | ✓ | – | – |
| bild_hochladen | ✓ | – | – |

- Nicht angemeldet → 401. Angemeldet ohne Datenkern-Recht (Kunde, Werkstatt, Mitarbeiter ohne Recht) → 403.
- Bei **Schreibzugriffen** prüft die Engine dasselbe noch einmal (`ownerOnly`, „nur Entwürfe“), der Datenbank-Trigger ein drittes Mal (Gegenprobe 13).
- **Lese-Listen** (Protokoll, Freigaben, Papierkorb) schützt nur die Rechte-Schicht, denn die Lesefunktionen der Engine kennen keine Rolle. Der Matrix-Test und der Verhaltens-Test sichern das ab (Gegenprobe 12).

## 4. HTTP-Schnittstelle (`handleDatenkernApi`)

Präfix `/api/datenkern`. Andere Pfade → `null` (gehören nicht hierher). Antworten: JSON, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.

| Methode und Pfad | Aktion | Antwort |
| --- | --- | --- |
| `GET /vorschau?stand=vorschau\|freigabe` | lesen | Arbeitsstand (Preise, Abholung, Inhalte) |
| `GET /freigabe` | lesen | neueste Freigabe oder `null` |
| `GET /live` | lesen | `{live, gate}`. Solange das Gate zu ist: `live: null` |
| `GET /eintraege/:tabelle` | lesen | Zeilen ohne Papierkorb. Für KI und Mitarbeiter ohne Bearbeiter-Felder |
| `POST /text-pruefen` `{text}` | lesen | `{problems, ok}` |
| `POST /eintraege/:tabelle` `{values}` | entwurf | 201 `{tabelle, kennung, version, status}`. `dk_media` → 400 (nur Upload) |
| `PATCH /eintraege/:tabelle/:id` `{version, changes}` | entwurf | `{version}` |
| `POST /eintraege/:tabelle/:id/papierkorb` \| `/wiederherstellen` `{version}` | papierkorb / wiederherstellen | `{version}` |
| `POST /eintraege/:tabelle/:id/zuruecksetzen` `{version, toVersion}` | zuruecksetzen | `{version}` |
| `POST /reihenfolge/:tabelle` `{order}` | reihenfolge | `{versions}` |
| `POST /veroeffentlichen` `{expectedRevision, note?}` | veroeffentlichen | 201 `{revision, payloadHash}` |
| `POST /rueckgaengig` `{toRevision, expectedRevision, note?}` | rueckgaengig | 201 `{revision, payloadHash}` |
| `GET /freigaben`, `GET /papierkorb`, `GET /protokoll?entity=&id=` | freigaben / papierkorb / protokoll | Listen |
| `POST /medien` (Formular: datei, kennung, dateiname, alt_text, bildunterschrift, herkunft) | bild_hochladen | 201 `{kennung, sha256, version, status, removed, gpsRemoved}` |

Schutz bei Eingaben:

- **Ursprung:** Browser-Sitzungen brauchen bei jeder Änderung den eigenen Panel-Ursprung, sonst 403 (Schutz gegen fremde Seiten). Token-Zugänge der KI haben keinen Browser-Ursprung.
- **Format:** nur `application/json` (sonst 415). Höchstens 256 KB (sonst 413, Abbruch beim Lesen). Ungültiges JSON, Liste statt Objekt, unbekannte Felder → 400.
- **Fehler:** Engine-Meldungen 4xx gehen durch (z. B. 409 „Version veraltet“, 422 Faktenwächter). Alles andere → 500 „Interner Fehler. Nichts bestätigt.“ Das Log nennt nur Komponente, Methode und Pfad, keine Fehlermeldung.

## 5. KI-Werkzeuge (`DATENKERN_MCP_TOOLS`, `callDatenkernTool`)

| Werkzeug | Art | Scope |
| --- | --- | --- |
| `datenkern_vorschau` | lesen | `panel:read` |
| `datenkern_eintraege` | lesen (ohne Bearbeiter-Felder) | `panel:read` |
| `datenkern_text_pruefen` | lesen | `panel:read` |
| `datenkern_entwurf_anlegen` | Entwurf (nicht `dk_media`) | `panel:datenkern.entwurf` |
| `datenkern_entwurf_aendern` | Entwurf (nur eigene Entwürfe, kein Status) | `panel:datenkern.entwurf` |

- Kein Werkzeug zum Veröffentlichen, Löschen, für den Papierkorb, zum Zurücksetzen, für die Reihenfolge, das Protokoll oder den Upload.
- Eingaben laufen streng nach `inputSchema` (`additionalProperties: false`). Rollen-Felder werden mit „Die Rolle kommt aus der Anmeldung“ abgelehnt.
- Nur KI-Zugänge. Betreiber und Mitarbeiter bekommen „Kein KI-Zugang“, denn sie arbeiten im Panel.
- Größte Antwort heute ca. 7 KB (`dk_price_rules`), die Vorschau ca. 6 KB. Grenze 60 000 Bytes, wie beim bestehenden MCP.
- **Nicht eingebunden:** `server/mcp.mjs`, `server/mcp-tools.mjs` und `server/mcp-auth.mjs` sind unverändert (ein Test prüft das). Die Einbindung kommt erst nach Lars' Entscheidung zu O12.

## 6. Bild-Upload (Ablauf)

1. Nur der Betreiber. Mitarbeiter und KI bekommen 403, bevor der Inhalt gelesen wird.
2. Fehlt die Ablage (bis 2E immer), kommt 503 und nichts wird gespeichert.
3. Ein Formular mit genau einer Datei und Textfeldern nach Liste. Höchstens 25 MB + 64 KB.
4. `prepareMediaEntry` prüft: nur `herkunft` = `eigen`, gültige Kennung, nur JPEG oder PNG (Inhalt, nicht die Angabe des Browsers), Alt-Text, Faktenwächter. Danach entfernt es die Metadaten und prüft erneut.
5. Die bereinigte Datei kommt in die Ablage (Name = SHA-256). **Erst danach** wird der Eintrag angelegt (Entwurf).
6. Die Antwort nennt, was entfernt wurde (`removed`, `gpsRemoved`).

Der Test belegt: Die abgelegte Datei enthält kein „Exif“, der Eintrag ist `entwurf`, `origin` `eigen` und `metadata_removed` 1. Die Testbilder sind künstliche Bytes, keine echten Fotos.

## 7. Gegenproben (Schutz einzeln abschalten → Tests müssen rot werden)

Ausgeführt mit einem Skript: jede Änderung einzeln, danach die Datei unverändert zurück (`git status` geprüft).

| Nr. | Abgeschaltet | Ergebnis |
| --- | --- | --- |
| 1 | Kennzeichen-Prüfung (nachgebautes Objekt gilt als Anmeldung) | rot ✓ |
| 2 | Entwurfs-Scope der KI ignoriert | rot ✓ |
| 3 | Werkstattzugang darf in den Datenkern | rot ✓ |
| 4 | Matrix: KI darf veröffentlichen | rot ✓ (Matrix-Test) |
| 5 | Rollen-Felder in der Eingabe nicht geprüft | rot ✓ |
| 6 | Ursprung nicht geprüft | rot ✓ |
| 7 | `dk_media` ohne Upload anlegbar | rot ✓ |
| 8 | Upload legt Original-Bytes statt bereinigter ab | rot ✓ |
| 9 | Bearbeiter-Felder in der KI-Ausgabe | rot ✓ |
| 10 | MCP nimmt Betreiber an | rot ✓ |
| 11 | MCP erlaubt Zusatzfelder | zuerst grün (der Test traf nur zufällig einen internen Fehler). **Test verschärft** (prüft jetzt die Meldung), danach rot ✓ |
| 12 | Matrix öffnet Veröffentlichen und Papierkorb für KI und Mitarbeiter | Rot ✓ (Matrix-Test und Verhaltens-Test). Schreiben hält die Engine weiter (403). Die **Lese-Listen** Papierkorb, Protokoll und Freigaben schützt nur die Rechte-Schicht: KI bekäme 200 auf `GET /papierkorb`, und der Test fängt das ab. |
| 13 | Engine-Prüfung „KI legt nur Entwürfe an“ entfernt | Der Datenbank-Trigger hält: „KI und Mitarbeiter legen nur Entwürfe an.“ (gewollte dritte Schicht) |

## 8. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D25 | Anmeldungen nur über gekennzeichnete Fabriken. Nachgebautes Objekt → 401, angemeldet ohne Recht → 403. | Damit kann keine Eingabe eine Rolle erzeugen. 401 und 403 zeigen klar, ob die Anmeldung fehlt oder das Recht. |
| D26 | Rollen-Felder (`actor`, `actorKind`, `rolle`, `role`, `via`, `updated_by…`, `now`) werden mit 400 abgelehnt, nicht still ignoriert. | Fehlversuche fallen auf. Es wird nichts gespeichert. |
| D27 | Mitarbeiterrecht `datenkern.entwurf` ist definiert, aber noch nicht in `server/team.mjs` angeboten (2E). Bis dahin haben Mitarbeiter keinen Zugriff. | Standard „verweigert“. Die Rechtevergabe bleibt beim Betreiber in den zentralen Einstellungen (AGENTS.md). |
| D28 | KI-Schreiben über MCP nur mit eigenem Scope `panel:datenkern.entwurf`. `panel:read` darf nur lesen. | Die heutige ChatGPT-Verbindung wurde nur zum Lesen erteilt. Mehr gibt es nur auf Lars' Freigabe (O12). |
| D29 | Protokoll: Betreiber = `betreiber`, Mitarbeiter = `mitarbeiter:<Konto-ID>`, MCP = `ki:mcp:<erste 8 Zeichen>`. Nie eine E-Mail. | Das Protokoll ist unveränderlich, darum keine personenbezogenen Daten und keine ganze interne Kennung. |
| D30 | Protokoll, Freigaben-Liste und Papierkorb lesen nur Betreiber. KI und Mitarbeiter sehen Einträge ohne Bearbeiter-Felder. | Datensparsamkeit. Für Entwürfe brauchen sie diese Felder nicht. |
| D31 | `dk_media` entsteht nur über den Upload. Alt-Text und Bildunterschrift dürfen KI und Mitarbeiter als Entwurf ändern. | Sonst gäbe es Einträge ohne bereinigte Datei. Texte zu verbessern ist harmlos und landet im Entwurf. |
| D32 | Erst die Datei ablegen, dann den Eintrag anlegen. | Scheitert der Eintrag, bleibt höchstens eine unbenutzte bereinigte Datei. Es gibt nie einen Eintrag ohne Datei. |
| D33 | Upload nur Betreiber. | Mit dem Upload bestätigt Lars „eigenes Bild“ (O10: Kennzeichen und Personen prüft er selbst). |
| D34 | Ursprungsprüfung nur für Browser-Sitzungen bei Änderungen. | Schutz gegen fremde Seiten (CSRF), wie in `server/chat.mjs`. Tokens haben keinen Browser-Ursprung. |
| D35 | JSON höchstens 256 KB, Upload höchstens 25 MB + 64 KB. Abbruch schon beim Lesen. | Der längste Text hat 20 000 Zeichen. Übergroße Anfragen werden nicht ganz geladen. |
| D36 | `DELETE` → 405 mit Hinweis auf den Papierkorb. | Endgültiges Löschen gibt es nicht. |
| D37 | Interne Fehler: Antwort ohne Details, Log ohne Fehlermeldung. | Fehlermeldungen können Pfade oder SQL enthalten. |
| D38 | MCP-Antwort höchstens 60 000 Bytes. | Gleiche Grenze wie das bestehende MCP. Heute höchstens ca. 7 KB. |
| D39 | MCP-Werkzeuge nur für KI-Zugänge. | Klare Wege: Menschen im Panel, KI über MCP. Das Protokoll bleibt eindeutig. |
| D40 | Die Werkstattrecht-Konstante steht doppelt, statt sie aus `server/workshop.mjs` zu importieren. Ein Test prüft die Gleichheit. | Der Import würde Fachmodule (Aufträge, Anmeldung) mitladen. |
| D41 | HEIC/WebP nicht in 2C. Upload nur JPEG/PNG, sonst 415. | Die Umwandlung braucht eine neue (native) Bibliothek auf dem Server. Das ist eine eigene Entscheidung mit Lars-Gate, vorgeschlagen für 2E. Bis dahin iPhone-Fotos als JPEG exportieren. |

## 9. Grenzen (ehrlich)

- **Nicht verdrahtet:** Es gibt keine Route im Server, keinen MCP-Eintrag und kein Recht in den Einstellungen. Die Module sind fertig und getestet, wirken aber nirgends.
- **Bildablage:** Nur die Schnittstelle (`mediaStore.put`) steht. Ordner, Rechte und Sicherung auf dem Server kommen in 2E. Keine Serveränderung in 2C.
- **Keine Ratenbegrenzung** in der Datenkern-API. Sie kommt beim Verdrahten über die bestehenden Panel-Mechanismen (2E).
- **Kennzeichen und Gesichter** erkennt der Upload nicht (O10). Lars prüft jedes Bild vor der Freigabe.
- **Bestehende MCP-Werkzeuge** geben schon heute Kundendaten aus (Name, E-Mail, Telefon). Das ist vorhandenes Verhalten außerhalb von 2C und wurde nicht geändert. Die neuen Datenkern-Werkzeuge geben keine Kundendaten aus.

## 10. Prüfläufe

- Tests zuerst: `node --test tests/datenkern-api.test.mjs tests/datenkern-mcp.test.mjs` → rot (`ERR_MODULE_NOT_FOUND` für beide Module).
- Danach grün: 9 API-Tests und 6 MCP-Tests.
- `npm run lint` ✓ (ESLint und Syntaxprüfung).
- `npm run typecheck` ✓ (`tsc`, schließt `server/*.mjs` ein).
- `npm test`: 1709 Tests, 1708 bestanden. Fehler: `panel data directories are created and repaired through directory descriptors` (`tests/deploy-installer.test.mjs`). Er schlägt nur als root in der Sandbox fehl und ist auf GitHub grün (wie in 2A und 2B).
- Build-Falle: `dist/server/index.js` enthält 0 × `dk_`.
- Datei `src/datenkern.mjs` nach Gegenprobe 13 unverändert (`git diff` leer).

## 11. Offen für Lars

- **O12 (neu):** Darf die ChatGPT-Verbindung Entwürfe im Datenkern anlegen? Wenn ja: neuer Scope `panel:datenkern.entwurf`, neue Zustimmung und Einbindung in `/mcp`. Bis dahin nur lesen, und auch das erst nach der Einbindung.
- **D41:** Bibliothek für HEIC/WebP (neue Server-Abhängigkeit) ja oder nein.
- Weiter offen: O1, O2, O7 (Wochenend-Widerspruch live), O8, O9, O10, O11.
- **Antigravity-Gegenprüfung 2A/2B/124:** Befunde kommen nach 2C als Korrektur in denselben Stapel.

## 12. Abnahmekriterien für 2D (Oberfläche) und 2E (Verdrahtung)

- 2D nutzt nur `handleDatenkernApi`. Die Oberfläche schickt nie eine Rolle mit. Veröffentlichen und Rückgängig zeigen vorher die Vorschau und den Unterschied.
- 2E bindet die Route mit `ownerAuth()` (nach `sessionIdentity` und Betreiber-Prüfung) bzw. `teamAuth(account)` ein, nie mit Daten aus der Anfrage. Es bietet `datenkern.entwurf` in den Einstellungen an, richtet die Bildablage außerhalb des Repositorys ein (mit Sicherung) und legt die Ratenbegrenzung fest.
- MCP-Einbindung nur nach Lars' Entscheidung zu O12.
