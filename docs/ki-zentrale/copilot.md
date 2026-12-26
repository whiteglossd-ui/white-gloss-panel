# Copilot, KI-Router und Claude Code

Stand: 26.12.2026. Seite `/copilot`, nur für Lars. Alles gehört zu einem Projekt. White-Gloss ist das erste.

## Wer macht was

| Teil | Aufgabe |
|---|---|
| Panel | Modelle, Budgets, Freigaben und Verlauf. Bestimmt für jede Anfrage, welche Modelle in welcher Reihenfolge antworten |
| n8n „Copilot OpenRouter Route“ | Kurzer Weg zu OpenRouter. Hält den Schlüssel, nimmt nur unterschriebene Anfragen vom Panel an |
| Koordinator (Hauptmodell) | Plant, nutzt Lese-Werkzeuge, startet Unterchats, fasst zusammen. Am Code darf er nur Aufträge vorschlagen |
| Unterchats: Helfer, Analyst, Recherche, starkes Modell | Erledigen je eine Teilaufgabe, parallel |
| Prüfer (Claude) | Kontrolliert die Antwort, wenn Unterchats beteiligt waren, und jedes Auftragsergebnis |
| Claude Code | Programmiert, testet, öffnet einen Pull Request. Führt nichts zusammen |
| n8n „KI-Copilot Ablauf“ | Gibt den Takt, liest GitHub, führt nur den freigegebenen Stand zusammen |
| KI-Router (Bifrost) | Ersatz mit eigenem Schlüssel und Weg für EU-Anbieter. Nur `127.0.0.1:3190` |

Feste Knöpfe („Was ist offen?“, „Webseite prüfen“, „Kosten zeigen“) brauchen keine KI und gehen auch bei Ausfall der Modelle.

## Pipeline je Nachricht (26.12.2026)

1. Das Hauptmodell antwortet immer als JSON: direkt, mit Werkzeug, mit Unterchats oder mit einem Auftrag.
2. Höchstens 5 Runden, 5 Unterchats, davon 3 gleichzeitig. Jeder Unterchat sieht nur seinen Auftrag, Anhänge nur mit `dateien: true`.
3. Waren Unterchats beteiligt, prüft Claude Sonnet die Antwort. Bei „nein“ geht die Kritik einmal zurück.
4. Grenze je Aufgabe (Voreinstellung 0,15 $, unter „Modelle & Kosten“ änderbar): Danach startet nichts Neues, Lars sieht warum. Monats- und Projektbudget gelten zusätzlich.
5. Jeder Schritt steht in `cp_laeufe` mit Modell, Status, Kosten und Ergebnis. Die Seite zeigt ihn live (`GET /api/copilot/lauf`) und danach unter der Antwort. Nach einem Neustart steht „abgebrochen“.
6. Dauert es länger als 8 Sekunden, arbeitet das Panel im Hintergrund weiter. Eine zweite Nachricht im selben Projekt wird bis dahin abgelehnt.

## Unterchats von Hand

- Oben im Chat: „Hauptchat“, offene Unterchats, „+ Unterchat“ (höchstens 12 offen). Jeder Unterchat hat eigenen Verlauf, aber Regeln, Gedächtnis, Werkzeuge und Kosten des Projekts.
- „Ergebnis in den Hauptchat“ legt die letzte Antwort des Unterchats in den Hauptchat, ohne KI-Aufruf.
- „Unterchat schließen“ blendet ihn aus. Der Verlauf bleibt in `cp_verlauf` (Feld `daten.chat`), die Liste in `cp_einstellungen` (`unterchats:<Projekt>`).
- Davon unabhängig startet das Hauptmodell selbst Unterchats (Agenten) für Teilaufgaben, siehe oben.

## Werkzeuge (nur lesen)

Jedes Werkzeug braucht das Recht im Projekt. Geprüft wird im Panel, nicht im Modell. Jede Nutzung steht im Protokoll, ohne Inhalte.

| Werkzeug | Recht | Liefert |
|---|---|---|
| offen | Panel-Stand | Zahlen zu Anfragen, Angeboten, Terminen, Aufträgen |
| kosten | immer | KI-Kosten des Monats |
| gedaechtnis | immer | Suche im bestätigten Gedächtnis |
| webseite | Webseite prüfen | Seiten und Preise |
| seite | Seiten lesen | Text einer Seite: white-gloss.de oder eine Adresse aus Lars' Nachricht |
| github | GitHub lesen | Offene Pull Requests, letzte Änderungen, Prüfungen der Projekt-Repositories |
| stand | Stand prüfen | Live-Fassung, Vergleich mit GitHub, n8n-Weg |
| kalender | Kalender | Panel-Termine der nächsten 14 Tage ohne Namen, kein privater Google-Kalender |
| post | Post zählen | Anzahl ungelesener Mails, keine Inhalte |

Abrufe gehen nur über https an öffentliche Adressen, auch nach Weiterleitungen (`holeHttps`).

Noch nicht angebunden: Browser mit Klicken und Anmelden, Verwalten von Hostinger und n8n (bräuchte eigene Zugänge von Lars), Mail-Inhalte.

## Anhänge

- Bilder, Videos, PDF, Word und Textdateien, höchstens 8 Teile. Die Art wird am Inhalt geprüft.
- Fotos verkleinert das Gerät selbst (ohne EXIF und Standort), aus Videos nimmt es 4 Standbilder ohne Ton.
- Nichts wird gespeichert, im Verlauf stehen nur die Namen. Vor dem Senden fragt die Seite nach, weil Bilder nicht gefiltert werden.
- Texte aus Dateien werden von Schlüsseln und Personendaten befreit.
- Bilder zusammen höchstens 260.000 Zeichen, damit die Anfrage unter der n8n-Grenze von 400.000 bleibt.

## Gedächtnis

Arten: Projekt, Entscheidung, Vorliebe, Stand. Suche im Panel und als Werkzeug. Vorschläge des Modells gelten erst nach „Merken“. Fertige Aufträge schreiben ihren Stand selbst.

## Kurzer Weg: Panel, n8n, OpenRouter (26.12.2026)

Auftrag von Lars: ein Schlüssel, der schon in n8n liegt, kein zweiter im Panel, kein offener Eingang.

1. Das Panel schreibt einen Brief `copilot.frage` und unterschreibt ihn mit dem Geheimnis, das Panel und n8n schon teilen (Kopfzeile `x-wg-signatur`).
2. n8n prüft Unterschrift und Uhrzeit (fünf Minuten). Passt etwas nicht, antwortet es mit 401 und fragt OpenRouter nie.
3. n8n fragt OpenRouter mit der Modellliste aus dem Panel. Fällt das erste Modell aus, nimmt OpenRouter das nächste aus der Liste.
4. Lehnt OpenRouter die ganze Anfrage ab (zum Beispiel, weil es ein Modell nicht mehr gibt), fragt das Panel einmal nur die letzte Reserve.
5. Ist n8n weg, springt der eigene Router ein, aber nur mit einem eigenen Schlüssel im Panel. Sonst steht da, was fehlt.

- Voreinstellung nach Lars' Aufteilung in n8n (26.12.2026, 01:33 Uhr), änderbar unter „Modelle & Kosten“:

| Rolle | Modell | Reserve |
|---|---|---|
| Koordinator | Mistral 5 Flash | DeepSeek V4.1 Flash, GPT-6.1 Terra |
| Prüfer | Claude Sonnet 5.6 | Claude Haiku 5.5, GPT-6.1 Terra |
| Recherche (mit Websuche) | Perplexity Sonar | GPT-6.1 Terra |
| Analyst | Kimi K3.2 Flash | Mistral 5 Flash |
| Helfer | DeepSeek V4.1 Flash | Kimi K3.2 Flash, Tencent Hy4.1 Flash |
| Schwere Aufgaben | Claude Opus 5.6 | GPT-6.2 Sol |
| Fotos | Mistral 5 Flash | Claude Haiku 5.5 |

- Hat Lars eigene Modelle gewählt, bleiben sie. „Empfohlene Modelle übernehmen“ setzt diese Tabelle.
- Die Recherche nennt Quellen. Sie kommen aus der Websuche des Modells (`quellen`), nicht aus seinem Text.
- Seine Regeln für das Hauptmodell stehen als `VERSTEHEN` in `server/copilot-ablauf.mjs`.
- Die Rolle „Kundendaten“ und EU-Modelle gehen nie über diesen Weg.
- `provider.data_collection: deny` schließt Anbieter aus, die mit den Texten trainieren. Speichern dürfen sie trotzdem, deshalb keine Kundendaten.
- n8n speichert zu diesem Ablauf keine Ausführungsdaten.
- „Verbindung testen“ schickt einen festen Satz ohne Daten, höchstens einmal je Minute.
- Sicherung des Ablaufs: `n8n-copilot-openrouter.workflow.js`. `tests/copilot-weg.test.mjs` führt den Code daraus aus.

## Sicherheit

- Start und Veröffentlichung brauchen je einen Tipp von Lars. Die Freigabe gilt nur für genau einen Commit.
- Vorschläge für das Gedächtnis gelten erst nach „Merken“.
- E-Mail, Telefon, Kennzeichen und Fahrgestellnummer werden vor dem Modell entfernt. Namen erkennt der Filter nicht sicher, deshalb der Hinweis am Eingabefeld.
- Rolle „Kundendaten“ lässt nur EU-Anbieter zu. Sie ist vorbereitet, aber mit nichts verbunden, bis Lars den Datenschutz freigibt.
- Budgets doppelt: Projektbudget und Bereichsbudget, beide im Panel und für jeden Weg. Der Router hält das Bereichsbudget zusätzlich. Gerechnet wird mit den Kosten, die OpenRouter meldet. Bei 80 % kommt ein Hinweis in die Prüfliste. Ein laufender Aufruf wird nicht abgebrochen, der Stopp gilt ab dem nächsten.
- Der Router speichert keine Texte, nur Zahlen (`disable_content_logging`).

## Router-Vergleich (25.12.2026, nachgebauter Anbieter)

| | Bifrost 2.9.2 | LiteLLM 1.108.35 |
|---|---|---|
| Speicher | rund 200 MB, keine Datenbank | rund 840 MB mit Postgres |
| Antwortzeit (Anbieter 20 ms) | 24 ms | 46 ms |
| 50 gleichzeitig | 99 ms, 50 ok | 972 ms, 49 ok |
| Ausfall 500 / 429 / hängt | Reserve antwortet | Reserve antwortet |
| Budget 0,05 $ | stoppt nach 5 Aufrufen | stoppt nach 5 Aufrufen |
| Falscher Schlüssel / fremdes Modell | 401 / 403 | 401 / 403 |
| Prompt-Texte gespeichert | nein | nein |

Gewählt: Bifrost. Gleiche Schutzwirkung im Test, schneller, kleiner, keine zweite Datenbank.

## Modellvergleich Koordinator (25.12.2026, echte Modelle über OpenRouter)

Zehn erfundene Aufgaben, keine Kundendaten, je ein Lauf, von Claude bewertet. Gesamtkosten 0,0145 $.

| Modell | Richtig | Zeit im Schnitt | Kosten je Aufgabe | Fehler |
|---|---|---|---|---|
| Muse Ember 1.1 | 9 von 10 | 2,4 s | 0,00041 $ | bereitete eine Preisänderung als Code vor |
| Claude Haiku 5.5 | 8 von 10 | 2,1 s | 0,00027 $ | Codeauftrag nicht angelegt, Textthema Wohnung und Büro |
| Mistral Small | 6 von 10 | 1,0 s | 0,00008 $ | falsches Repository, Preis live schalten, falsches Werkzeug, falsches Textthema |
| Muse Spark 1.3 | 1 von 1 | 6,8 s | 0,0068 $ | zu wenig Daten |

Nicht getestet: Claude Sonnet und Mistral Large (Guthaben zu klein), Autofotos. Empfehlung: Muse Ember als Koordinator, Claude als Reserve. Am 26.12.2026 hat Lars die Aufteilung selbst festgelegt, siehe „Kurzer Weg“.
Daraus geändert: Branche steht in der Projektbeschreibung, Preise sind für Aufträge und Code gesperrt, mehr Platz für das Nachdenken der Modelle.

Lehren: `keep_alive_timeout_in_seconds` muss kleiner sein als beim Anbieter, sonst 502 nach Pausen. Bifrost hängt `/v1/chat/completions` selbst an die Adresse.

## Router auf dem Server

Datei: `deploy/ki-router/compose.yaml`, Projekt `white-gloss-ki-router`. Erst das Panel veröffentlichen (es legt `ki-router/config.json` an), dann den Router starten. Er übernimmt Änderungen selbst innerhalb weniger Sekunden.

## Vertrag Panel und n8n

- Panel → n8n: `copilot.frage` mit `{modelle:[1 bis 3],nachrichten,maxTokens,sekunden,denken}` an `/webhook/copilot-openrouter`. Antwort `{ok,id,status,grund,modell,text,ende,ein,aus,kosten,quellen}`, `status` ist der von OpenRouter, 0 heißt keine Antwort.
- n8n → Panel: Aufgabe `copilot_test` prüft den ganzen Weg mit dem festen Satz und meldet Modell, Weg, Dauer und Kosten. Mit `{"pipeline":true}` läuft die ganze Kette mit zwei Unterchats und Prüfung, ohne Gespräch und Gedächtnis zu ändern.
- Panel → n8n: `copilot.auftrag` mit `{auftrag}` an `/webhook/ki-copilot`, signiert wie bisher. Fehlt dieser Workflow, läuft die White-Gloss Automatik trotzdem weiter.
- n8n → Panel: Aufgabe `auftrag_schritt` mit `{auftrag, github?}`. Kennung je Runde, wirkt einmal.
- Antwort: `{"tun":"weiter"|"warten"|"github"|"merge"|"ende", sekunden, repo, kennung, pr, sha}`.
- `github`: Offenen oder letzten Pull Request suchen, dessen Titel mit `[KI-<nr>]` beginnt, und melden: `{nr,url,sha,titel,eigen,erstellt,zusammengefuehrt,geschlossen,pruefungen:"gruen"|"rot"|"laeuft"}`. `gruen` nur, wenn mindestens eine Prüfung lief und alle fertig und erfolgreich sind.
- `merge`: genau diesen `sha` zusammenführen.
- „Beenden“ am Auftrag stoppt sofort und schließt offene Freigaben. Eine schon laufende Sitzung bei Claude Code beendet Lars dort.

## Claude Code verbinden (macht Lars einmal)

Läuft über sein Claude-Abo, ohne eigene API-Rechnung. Grenzen des Abos gelten. Die Funktion ist bei Anthropic noch eine Vorschau.

1. Auf claude.ai/code/routines eine neue Aufgabe „White-Gloss Programmieraufträge“ anlegen. Beide Repositories auswählen: `glanz-buchung-meister` und `white-gloss-panel`. Keine Verbindungen (Connectors) hinzufügen.
2. Diesen Text als Anweisung einfügen:
   > Bearbeite genau den Auftrag im Block `routine-fire-payload`. Er kommt aus dem White-Gloss-Panel und wurde von Lars freigegeben. Arbeite nur im dort genannten Repository und lies zuerst dessen CLAUDE.md und AGENTS.md. Öffne am Ende genau einen Pull Request, dessen Titel mit der Kennung in eckigen Klammern beginnt. Führe nichts zusammen, veröffentliche nichts, ändere keine Preise und lies keine Geheimnisse. Wenn etwas unklar ist oder ein Test scheitert, schreib das in den Pull Request.
3. Bei „Trigger“ auf „+“, dann „API“. Adresse kopieren, „Generate token“ drücken, Schlüssel kopieren (er erscheint nur einmal).
4. Beides im Panel unter Copilot, „Projekt“, „Claude Code“ einfügen. Nicht im Chat schicken.

Ausschalten: dort „Delete token“ oder im Panel „Trennen“.

## Kunden-KI der Webseite: EU-Weg (vorbereitet, aus)

Aus heißt: Hilfe und Fotoerkennung laufen wie bisher über Google Gemini. An heißt: nur noch Rolle „Kundendaten“ über EUrouter. Bei Störung antwortet die Webseite ohne KI, es geht nie etwas zurück an Google.

Reihenfolge zum Einschalten, jeder Schritt braucht Lars:
1. EUrouter-Konto und Guthaben, Schlüssel unter „Modelle & Kosten“ eintragen.
2. Vertrag zur Auftragsverarbeitung mit EUrouter abschließen und ablegen.
3. Test mit erfundenen Fragen und eigenen Autofotos ohne Kennzeichen (EUrouter und `response_format` sind noch nicht mit echtem Zugang geprüft).
4. Datenschutztext der Webseite, Abschnitt 3a, von Google auf EUrouter ändern und veröffentlichen. Text rechtlich prüfen lassen.
5. Knopf „Auf EU umstellen“. Zurück geht es mit „Zurück auf Google“.

## Rückweg je Stufe

| Stufe | Rückweg |
|---|---|
| Kurzer Weg stört | Ablauf „Copilot OpenRouter Route“ in n8n ausschalten. Mit eigenem Schlüssel unter „Modelle & Kosten“ übernimmt der Router, ohne antwortet kein Modell |
| Router | Docker-Projekt `white-gloss-ki-router` stoppen. Panel, Webseite und Konfigurator laufen weiter |
| n8n | Workflow „KI-Copilot Ablauf“ ausschalten. Aufträge gehen von Hand mit „Ohne n8n weiter“ |
| Claude Code | Unter „Projekt“ auf „Trennen“ tippen |
| Modellwahl | „Empfohlene Modelle übernehmen“ oder je Rolle „Modell wechseln“ |
| Panel-Fassung | Pull Request auf GitHub zurücknehmen (Revert) und zusammenführen. Die Tabellen `cp_*` und die Spalte `art` stören die alte Fassung nicht |
