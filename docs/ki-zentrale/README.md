# KI-Zentrale

Stand 24.12.2026. Eigene Seite `/ki-zentrale` (nur Lars). Grundlage: White-Gloss-KI-Masterplan und Fahrzeugwert-Konzept vom 24.12.2026.

## Grenzen
- Die KI ändert keine Preise, sendet nichts, veröffentlicht nichts und löscht nichts. Dafür gibt es keinen Weg im Code; `tests/ki-zentrale.test.mjs` prüft das.
- Der Fahrzeugwert wirkt nur auf Empfehlung und Begutachtung. `preiswirkung` kennt nur `aus`.
- An n8n gehen nur Auftragskennung, WG-Nummer, Terminbeginn oder Woche. Nie Name, Telefon, E-Mail, Kennzeichen oder FIN.
- An einen KI-Anbieter geht nur etwas, wenn der Schalter an ist. Personendaten werden vorher entfernt, die Antwort wird gegen Preise, Zusagen und Links geprüft. Sonst gilt der feste Text.

## Dateien
| Datei | Aufgabe |
| --- | --- |
| `server/ki-zentrale.mjs` | Schnittstelle `/api/ki-zentrale/*`, Seite, Hintergrundlauf, erlaubte n8n-Aufgaben |
| `server/ki-zentrale-regeln.mjs` | Wertregeln, Bewertung, Simulator (reine Rechnung) |
| `server/ki-zentrale-speicher.mjs` | Tabellen `kz_*`, Schalter, Entwurf, Fassungen, Papierkorb, Protokoll |
| `server/ki-zentrale-wert.mjs` | Wertdienst-Adapter mit Speicher, Zeitgrenze, Kostenbremse, Pause |
| `server/ki-zentrale-arbeit.mjs` | Fahrzeugpass, Entwürfe, Heute, Messung, Wochenbericht |
| `server/ki-zentrale-n8n.mjs`, `-transport.mjs`, `-workflow.mjs` | Signierte Verbindung, Warteschlange, Workflow-Datei |
| `server/ki-zentrale-kunde.mjs`, `-partner.mjs` | Fahrzeugpass im Kundenportal, Partneraufträge |
| `server/website-ki.mjs` | Auswahl passender Antworten und Zähler für die Webseite |

## Schalter beim Start
Aus: Wertdienst, KI-Anbieter, Fotoerkennung, n8n-Automatik. An: Hilfe auf der Webseite (nur geprüfte Antworten).

## n8n-Vertrag
- Panel zu n8n: `POST` an die Webhook-Adresse, Körper `{v:1,id,zeit,art,daten}`, Kopf `x-wg-signatur`. `daten` ist ein JSON-Text.
- Signatur: HMAC-SHA-256 (hex) über `richtung.id.zeit.art.daten`, Richtung `panel` oder `n8n`.
- n8n antwortet `{ok:true,id}`. Sonst wartet das Ereignis und wird bis zu achtmal wiederholt.
- n8n zu Panel: `POST /api/n8n/eingang`, fünf Minuten Zeitfenster, jede Kennung nur einmal, nur die Aufgaben aus `AUFGABEN`.
- Geprüft am 24.12.2026 mit n8n 2.50.20 in einer Wegwerf-Umgebung: Import, Zugangsdatum Typ „Crypto“, Test in beide Richtungen, sieben Ereignisse.

## Wertdienst anschließen (später)
`env.WERT_ADAPTER={id,lookup(fahrzeug,{signal}),timeoutMs?,centJeAufruf?}`. Rückgabe: `{vonEur,bisEur,sicherheit,quelle,stand}` oder `null`. Es ist kein Anbieter angeschlossen und keiner beauftragt.

## Rückweg
- Regeln: „Diese wieder verwenden“ legt eine neue Fassung an.
- Sofort-Stopp: „Not-Aus“ (n8n) oder Schalter aus.
- Code: Commit `87926d8` kennt die Tabellen `kz_*` nicht und lässt sie unberührt.
