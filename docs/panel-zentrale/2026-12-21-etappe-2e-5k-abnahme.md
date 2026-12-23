# Abnahmebericht Etappe 2E-5K: Härtung aus der Gegenprüfung von PR #115

Stand 21.12.2026. Branch `claude/etappe-2e-5k-haertung`, Draft-PR gestapelt auf #115 (2E-5, Head `1e467d3`, CI grün, von Muse abgenommen).

Grundlage: Auftrag Muse. Er nennt drei niedrige Punkte aus der unabhängigen Gemini-Gegenprüfung von #115. Es kommen keine neuen Funktionen dazu.

Harte Gates:
- Kein Merge, kein Livegang.
- Nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
- Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt).
- V10-Gate zu, live bleiben 149/349/899 €.
- `public/app.js` und die Handy-Leiste (O13) sind nicht angefasst. 2E-6 ist nicht gebaut.

## 1. Ergebnis in Kürze

| Punkt | Befund vorher | Jetzt |
| --- | --- | --- |
| 1. Pfad-Normalisierung | Schon sicher: Die Prüfung `SEGMENT` ließ kein `%` durch, also gab jeder Trick 400. Die Sicherheit hing aber an dieser einen Regel. Der Mitarbeiter-Weg baute den inneren Pfad mit einem erneuten URL-Parse. | Eine eigene Prüfstelle `datenkernPathSegments` prüft roh, vor jeder Dekodierung. `%`, `\` und Punkt-Abschnitte geben 400. Was durchkommt, ist dekodiert gleich roh. Der Mitarbeiter-Weg bildet den inneren Pfad nur aus geprüften Teilen. Auch eine spätere manuelle Dekodierung öffnet so keinen Weg (Kontrollproben K19, K21). |
| 2. Recht bei Schalter aus | D120: Ein gespeichertes Recht bleibt erhalten. Nach dem Wiedereinschalten wirkte es sofort, ohne Test und ohne Hinweis. | Verhalten bleibt, ist jetzt **getestet und dokumentiert**. Neu: Beim Einschalten zählt das Dienstprotokoll, wie viele Zugänge das Recht ab jetzt nutzen können. Lars sieht das Häkchen gesetzt und kann es abwählen; das beendet die Sitzungen. |
| 3. HEAD auf UI-Dateien | Seite und Dateien von `/webseite-preise` beantworteten HEAD wie GET (200). Der Mitarbeiter-Weg gab schon 405. | Nur GET: HEAD gibt 405 `Allow: GET`, erst nach der Sperre. Kunden bekommen weiter 404 und keinen Hinweis. |

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `server/datenkern-api.mjs` | Neu `datenkernPathSegments(rest)` (exportiert, damit getestet). `handleDatenkernApi` nutzt sie statt der Prüfung im Ablauf. |
| `server/datenkern-schalter.mjs` | `datenkernTeamRoute` baut `/api/datenkern/…` nur aus geprüften Abschnitten, sonst 400. `datenkernPage` nimmt nur GET an. `startDatenkern` ruft nach den Startwerten `countStaffGrants` auf. Das lädt das Rechte-Modul nur per `import()` und nur mit Schalter an. |
| `tests/datenkern-haertung-5k.test.mjs` | Neu, 6 Tests. |
| `tests/datenkern-seite.test.mjs` | T4.2: `Allow` bei POST jetzt `GET` statt `GET, HEAD` (bewusst angepasst, D133). |

Nicht geändert:
- Oberfläche (`src/datenkern-ui.*`, `public/*`) und Browser-Test.
- `server/team.mjs`, `server/application.mjs`.
- Schema, Engine, Rechte-Regeln.
- Webseiten-Repo, Server.

## 3. Tests (vorher → nachher)

| Test | Was er belegt | Alter Code `1e467d3` | Neu |
| --- | --- | --- | --- |
| 5K.1 Pfadteile | Eine Prüfstelle. 10 feindliche Pfade geben 400 „Ungültiger Pfad.“: `%2F..%2F`, `%2f%2e%2e%2f`, `%2e%2e%2f…`, doppelt kodiert (`%252e`, `%252F`), `%5c`, `%00`, kaputte Folge, kodierter Buchstabe `%61`, Umlaut. Dazu rohe `..`, `.`, `\`, `%`. Was durchkommt, ändert sich durch `decodeURIComponent` nicht. | rot | grün |
| 5K.1 Anwendung | Lars und Mitarbeiter bekommen für jeden Trick bei GET, POST und PATCH 400. Keine `dk_`-Tabelle ändert sich. Reine Punkt-Abschnitte (`%2e%2e`) löst der URL-Parser vor jeder Rechteprüfung auf. Danach gelten die Rechte des Ziels: Mitarbeiter landen nie in Protokoll oder Papierkorb. | grün (war sicher) | grün |
| 5K.1 Mitarbeiter-Weg | Abbildung aus geprüften Teilen. `//` geht wie bisher. Die Abfrage geht mit durch (`?stand=freigabe` bzw. 400 für Unsinn, Rollen-Schlüssel 400). Ohne Recht kommt trotz Pfad-Trick 403 (D124). | grün (war so) | grün |
| 5K.2 Wiedereinschalten | Ablauf in vier Schritten:<br>1. Schalter an: Lars vergibt das Recht, der Mitarbeiter legt einen Entwurf an.<br>2. Schalter aus: 404, die Sitzung nennt das Recht nicht, kein Häkchen.<br>3. Wieder an: Das Recht wirkt **sofort**, auch mit der alten Sitzung. Das Dienstprotokoll zählt `count:1` (ohne Adresse und Kennung). Lars sieht das Häkchen gesetzt.<br>4. Lars wählt es ab: Sitzung beendet (401), neu angemeldet 403. Der Entwurf bleibt Entwurf. | rot | grün |
| 5K.2 Zählung | Nur aktive Zugänge mit Recht zählen. Werkstatt, gesperrte Zugänge und unlesbare Rechte zählen nicht. Ohne Zugänge steht 0 im Protokoll. | rot | grün |
| 5K.3 HEAD | Lars bekommt für HEAD auf alle 5 Pfade (`/webseite-preise`, `.html`, `.js`, `/datenkern-ui.mjs`, `.css`) 405 `Allow: GET`, `no-store` und keinen Inhalt. POST gibt 405 `Allow: GET`, GET bleibt 200. Kunde mit HEAD bekommt 404. Mitarbeiter-Dateien und Schnittstelle geben für HEAD 405 (wie bisher). | rot | grün |

Rot-zuerst-Lauf gegen `1e467d3`: 4 von 6 rot. Die 2 grünen belegen den Befund zu Punkt 1, dass die Anwendung schon vorher sicher war. Sie sichern ihn jetzt dauerhaft ab.

## 4. Gegenproben (Schutzstelle einzeln ausbauen → Test muss rot werden)

| Nr. | Ausgebaut | Ergebnis |
| --- | --- | --- |
| Z19 | Prüfung vor Dekodierung entfernt und `SEGMENT` für eine spätere Dekodierung gelockert (`%` und `.`) | rot (5K.1) |
| K19 | Nur `SEGMENT` gelockert, Prüfung bleibt | **grün** (Kontrolle: die Prüfung hält allein) |
| Z20 | Punkt-Abschnitte erlaubt | rot (5K.1) |
| Z21 | Mitarbeiter-Weg dekodiert den Rest vor der Abbildung, ohne Prüfung | rot (5K.1) |
| K21 | Mitarbeiter-Weg dekodiert erst nach der Prüfung | **grün** (Kontrolle: spätere Dekodierung harmlos) |
| Z22 | Keine Zählung beim Einschalten | rot (5K.2) |
| Z23 | Zählung ohne Rechte-Regel (Werkstatt und gesperrt zählen mit) | rot (5K.2) |
| Z24 | Zählung nennt Kennungen | rot (5K.2) |
| Z25 | HEAD wieder wie GET | rot (5K.3) |
| Z26 | Methode vor der Sperre geprüft (verrät die Seite) | rot (5K.3) |

Ergebnis: **8 von 8 Gegenproben rot, 2 von 2 Kontrollproben grün.** Jede Datei wurde danach zurückgeschrieben.

## 5. Recht beim Wiedereinschalten: was gilt (Punkt 2)

- **Schalter aus:**
  - Das Recht ist unsichtbar und wirkt nicht.
  - Lars kann es nicht abwählen, weil es nicht angeboten wird.
  - Speichert er den Zugang, bleibt es erhalten (D120). Ausnahme: Er macht daraus einen Werkstattzugang.
- **Schalter wieder an:**
  - Jedes gespeicherte Recht wirkt **sofort**. Eine noch gültige Sitzung des Mitarbeiters reicht.
  - Das ist gewollt (Rückweg ohne Verlust), jetzt aber belegt (5K.2) und sichtbar:
    - Das Dienstprotokoll schreibt beim Start `{"component":"datenkern","event":"staff_grants_active","count":N,…}` mit dem Hinweis „Prüfen und bei Bedarf in den Einstellungen abwählen.“
    - In den Einstellungen steht das Häkchen am Zugang gesetzt.
- **Für „Live gehen“ und jedes Wiedereinschalten:**
  - Nach dem Neustart die Zeile `staff_grants_active` lesen.
  - Ist `count` größer 0, mit Lars die Zugänge in den Einstellungen durchgehen.
  - Abwählen beendet die Sitzungen sofort (5K.2).

## 6. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D131 | Eine Prüfstelle `datenkernPathSegments` für Lars- und Mitarbeiter-Weg. Sie prüft roh und vor jeder Dekodierung, ohne `%` und `\`, ohne Punkt-Abschnitte. Danach gilt `SEGMENT`. Leere Abschnitte fallen wie bisher weg. | Es gibt nur eine Regel, und sie gilt an beiden Stellen. Die Sicherheit hängt nicht mehr allein an `SEGMENT` (K19). Das Wegfallen leerer Abschnitte ist unverändert, damit kein gültiger Aufruf bricht. |
| D132 | Reine Punkt-Abschnitte (`..`, `%2e%2e`, `.%2e`) gibt es auf dem Server roh nicht: Der URL-Parser löst sie in `server/start.mjs` (`new URL`) vor jeder Prüfung auf. Getestet ist, dass danach die Rechte des Ziels gelten. Eine eigene 400 dafür ist nicht nötig. | Was der Server nie sieht, kann er nicht ablehnen. Entscheidend ist, dass die Auflösung vor der Rechteprüfung passiert, und das ist belegt. |
| D133 | Seite und Dateien von `/webseite-preise` nehmen nur GET an. HEAD und alles andere geben 405 `Allow: GET`. Geprüft wird erst nach der Sperre (Kunde 404, ohne Anmeldung wie bisher). T4.2 ist darauf angepasst. | Gleich wie der Mitarbeiter-Weg (2E-5). HEAD braucht hier niemand: Der Browser lädt mit GET. Die Reihenfolge verrät Unberechtigten nichts (Z26). |
| D134 | Punkt 2: D120 bleibt. Das gespeicherte Recht wirkt nach dem Wiedereinschalten sofort, das ist jetzt getestet und dokumentiert (§5). Dazu kommt die Zählung im Dienstprotokoll. **Nicht gebaut** ist „erst nach erneuter Bestätigung aktiv“. | Der Auftrag erlaubt „dokumentiert/getestet“. Eine Bestätigungspflicht wäre eine neue Funktion mit eigener Oberfläche und eine Produktentscheidung. Wenn Lars oder Muse sie wollen, wird es ein eigener Schritt. |
| D135 | Die Zählung nutzt dieselbe Regel wie die Route (`teamAuth` und `datenkernActor`). Sie schreibt nur die Anzahl, keine Adresse und keine Kennung. Ein Fehler beim Zählen stoppt den Start nie (`staff_grants_unknown`). | Keine personenbezogenen Daten im Protokoll. Die Zahl stimmt genau mit dem überein, was wirkt (Z23). Der Datenkern startet auch dann, wenn das Zählen scheitert. |
| D136 | Keine Bildbelege: Die Oberfläche ist nicht berührt (`src/datenkern-ui.*`, `public/*` und Browser-Test unverändert). Der Browser-Job läuft in der CI trotzdem. | Laut Auftrag gibt es Bildbelege nur, wenn die Oberfläche berührt ist. |

## 7. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1824 Tests, 1823 grün (2E-5: 1818, dazu 6 neue). Rot ist nur der bekannte root-Test `deploy-installer` „directory descriptors“. Er tritt lokal als root auf, ist unabhängig davon und in der CI grün.
- `npm run build` ✓. `dist/server/index.js` hat 0 × `dk_` und 0 × `datenkern`.
- `npm run test:browser` läuft nur auf dem GitHub-Runner (AGENTS.md). Ergebnis: siehe PR.
- Kein Server gestartet, keine Website lokal gestartet.

## 8. Offen und nächste Schritte

- **2E-6** (Menüpunkt im Panel und Handy-Leiste) ist ein **Lars-Gate mit O13**. Nicht gebaut, und es wird ohne Lars' Entscheidung nicht gebaut.
- Optional, falls gewünscht: „Recht nach dem Wiedereinschalten erst nach Bestätigung aktiv“ (D134). Das ist eine Produktentscheidung und ein eigener Schritt.
- Weiter offen aus 2E-5 §9: der Umbruch „Sloga / n“ in der Vorschau (seit 2D).
- Weiter offen wie bisher: O10, Sicherung und Schalter, die D97-Lücke sowie die Lars-Entscheidungen O1, O2, O7–O13 und D41.

## 9. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
Nach 2E-5K wird nicht weitergebaut. Der nächste Schritt 2E-6 wartet auf Lars.
