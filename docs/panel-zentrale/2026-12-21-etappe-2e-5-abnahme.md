# Abnahmebericht Etappe 2E-5: Mitarbeiter im Bereich „Webseite & Preise“

Stand 21.12.2026. Branch `claude/etappe-2e-5-mitarbeiter`, Draft-PR gestapelt auf #114 (2E-4, Head `0512e34`, CI grün).
Grundlage: Freigabe Muse (16:03 Uhr), [Verdrahtungsplan 2E](2026-12-21-etappe-2e-plan.md) §2.2 (Schritt 2E-5) und die
[Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md) (T5.1–T5.6, Gegenproben G22–G23).
Kein Merge, kein Livegang, nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt). V10-Gate zu, live bleiben 149/349/899 €.
`public/app.js`, Handy-Leiste (O13), O1, O2, O7–O13 und D41 nicht angefasst. 2E-6 (Menüpunkt) nicht gebaut.
Nach 2E-5 Stopp: wartet auf die Abnahme durch Muse.

## 1. Ergebnis in Kürze

| Teil | Ergebnis |
| --- | --- |
| Recht | `datenkern.entwurf` steht in `grants` (`server/team.mjs`). Angeboten wird es nur mit Schalter an. Nie zusammen mit `workshop.operate`. Ein Mitarbeiter mit `team.manage` gibt es nur weiter, wenn er es selbst hat. |
| Weg | `/api/team-work/datenkern/*` mit `teamAuth(who)`. Intern wird der Pfad auf `/api/datenkern/*` abgebildet. Dort gelten dieselben Regeln wie für Lars: eigener Ursprung, Stundengrenze 120, nur Entwürfe. |
| Mitarbeiter darf | Lesen, Entwürfe anlegen und eigene Entwürfe ändern. Im Protokoll steht `mitarbeiter:<Kontokennung>`, nie die E-Mail. |
| Mitarbeiter darf nicht | Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen, Reihenfolge, Protokoll, Freigaben, Bild-Upload, Fotos ändern, Samstag öffnen, endgültig löschen. Das gibt 403 bzw. 405 und ändert nichts. |
| Einstieg | Ein Bereich „Webseite & Preise“ auf der Mitarbeiterseite `/mitarbeiter`. Er erscheint nur mit Recht und Schalter an. Oberfläche und Stile werden erst beim Öffnen geladen. |
| Schalter aus | Alles wie vor 2E-5. Kein Häkchen, ein unbekanntes Recht gibt 400, der Weg gibt 404 „Bereich nicht gefunden.“. Die Sitzung nennt das Recht nicht. Es wird keine Datenkern-Tabelle angelegt. |
| Einstellungen | Ja, sie zeigen das neue Recht **ohne Änderung an ihrer Oberfläche**. Belegt in Abschnitt 5. |
| Panel-Startseite | Unverändert: kein Menüpunkt, Handy-Leiste wie vorher. `public/app.js` hat 0 Zeilen Unterschied. |

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `server/team.mjs` | `datenkern.entwurf` in `grants`. Neue Funktion `offered(env)`: Schalter aus → wie vorher. `managerAccess`: Das Recht gibt nur weiter, wer es hat (wie beim Kontorecht). Ein gespeichertes, gerade verborgenes Recht bleibt beim Speichern erhalten (D120). Neuer Weg nach `session()`. Die Sitzung nennt das Recht nur mit Schalter an. Importiert nur den Schalter. |
| `server/datenkern-schalter.mjs` | `DATENKERN_TEAM_GRANT`, `DATENKERN_TEAM_LABEL`, `isDatenkernTeamPath` und `datenkernTeamRoute` (Mitarbeiter-Weg und die zwei Dateien). Lädt Datenkern-Module weiter nur per `import()` und nur mit Schalter an. |
| `public/team.js` | Bereich „Webseite & Preise“ (nur mit Recht). Fragt zuerst die Rolle ab, dann lädt er Modul und Stile über den Mitarbeiter-Weg. Der Client spricht nur `/api/team-work/datenkern`. Beim Wechsel wird der Bereich abgebaut. Formulare im Bereich lösen nie die Anmeldung aus. |
| `src/datenkern-ui.css` | Vier Zeilen (D126). Auf der Mitarbeiterseite sehen Felder und Reiter so aus wie auf `/webseite-preise`. Dort ändern sie nichts. |
| `browser-tests/datenkern-ui.test.mjs` | Mitarbeiter über die echte Seite `/mitarbeiter` und den echten Weg. Das ersetzt die abgefangene Antwort aus 2E-4 (D116). Dazu der Fall ohne Recht bzw. mit Schalter aus. |
| Tests | Neu: `tests/datenkern-team.test.mjs` (12 Tests). Eine ältere Prüfung ist bewusst angepasst (D130). |

Nicht geändert: Datenkern-Schema (Version 2), Rechte-Modul, Engine, Schnittstelle, `server/application.mjs`, `public/app.js`,
`public/index.html`, `public/team.html`, `public/sw.js`, Handy-Leiste, Webseiten-Repo, Server.

## 3. Tests (vorher → nachher)

| Test | Was er belegt | Alter Code `0512e34` | Neu |
| --- | --- | --- | --- |
| T5.1 | Ohne Recht → 403 auf Rolle, Vorschau, Liste, Live, Anlegen, Ändern und Text prüfen. Gilt auch für einen Werkstattzugang mit Recht (direkt gespeichert). Nichts geschrieben, keine E-Mail in der Antwort. | rot | grün |
| T5.2 | Mit Recht: Rolle `mitarbeiter`. Entwurf 201 `{status:'entwurf'}`. Zeile `updated_by` = `mitarbeiter:<id>`, Art `mitarbeiter`. Eigener Entwurf änderbar (Version 2). Protokoll (bei Lars) zeigt `anlegen` und `aendern` mit `mitarbeiter`, ohne E-Mail. Ohne Ursprung → 403. Stundengrenze gezählt; bei 120 → 429, nichts gespeichert. | rot | grün |
| T5.3 | Mit Recht → 403: Veröffentlichen, Rückgängig, Papierkorb, Wiederherstellen, Zurücksetzen, Reihenfolge. Ebenso die Listen Papierkorb, Protokoll, Freigaben, Abweichungen und Freigabe-Prüfung. Foto ändern → „Fotos ändert nur Lars“. Samstag öffnen → 403 auf beiden Wegen: Wochentag `sa` ist freigegeben, ein neuer Samstag-Termin ist eine Abweichung („nur Lars“). Bild-Upload → 403. Löschen → 405. Danach ist alles unverändert: Protokoll, Freigaben, Einträge, Foto, Samstag. | rot | grün |
| T5.4 | Recht mit `workshop.operate` beim Anlegen und beim Ändern → 403 „Werkstattzugänge dürfen keine erweiterten Rechte erhalten.“. Der Werkstattzugang bleibt unverändert. Ohne Werkstatt vergibt Lars das Recht. | rot | grün |
| T5.5 | Lars sperrt das Konto → der Weg gibt 401, weil die Sitzung gelöscht ist. Ist das Konto direkt gesperrt und die Sitzung noch da → 401. Die Routenfunktion mit gesperrtem Konto → 403. Nichts geschrieben. | rot | grün |
| T5.6 | `team.manage` ohne eigenes Recht: nicht angeboten. Anlegen → 403 „Diese Berechtigung kann hier nicht vergeben werden.“. Ein Konto mit dem Recht verwaltet er nicht (`editable:false`) und kann es ihm nicht entziehen. Mit eigenem Recht: angeboten und vergebbar. `team.manage` selbst und Werkstatt bleiben gesperrt. | rot | grün |
| Schalter aus (×3) | Für `undefined`, `'false'` und `'TRUE'`: kein Häkchen, Anlegen mit dem Recht → 400 wie vorher. Sitzung ohne das Recht. Weg und Dateien → 404 „Bereich nicht gefunden.“, ohne Anmeldung 401. Gespeichertes Recht bleibt beim Speichern. Bei einem Werkstattzugang fällt es weg. Keine `dk_`-Tabelle. | rot | grün |
| Dateien | `/api/team-work/datenkern-ui.mjs` und `.css`: mit Recht 200, richtiger Typ, `no-store`, CSP, dieselbe Datei wie für Lars. Ohne Recht oder als Werkstatt → 403, ohne Anmeldung oder als Kunde → 401, jeweils ohne Inhalt. POST → 405. `/webseite-preise` und die Betreiber-Dateien bleiben für Mitarbeiter bei der Anmeldung (303). Fehlerzustand: mit Recht 503 mit Grund, ohne Recht 403. | rot | grün |
| Einstellungen | Abschnitt 5 | rot | grün |
| Quelltext | `team.mjs` importiert nur den Schalter und lädt nichts nach. `team.js` lädt die Oberfläche nur per `import()` beim Öffnen und spricht nie `/api/datenkern`. `team.html`, `app.js`, `index.html` und `sw.js` sind ohne Datenkern. | rot | grün |
| Browser T5.2/T5.3 (CI) | `/mitarbeiter` 390 und 1366 px, dunkel. Einstieg da, Oberfläche erst beim Öffnen, Rolle vom Server. Kein Veröffentlichen, kein Papierkorb, kein Protokoll. Entwurf über das Formular → 201 über den Mitarbeiter-Weg, Zeile `mitarbeiter:<id>`. Keine CSP-Verstöße, 44-px-Ziele, kein waagerechtes Scrollen, Reiter in einer Zeile. Nie der Betreiber-Weg. Bilder. | – | grün (CI) |
| Browser T5.1 (CI) | `/mitarbeiter` 390: ohne Recht und mit Schalter aus kein Einstieg, keine Datenkern-Anfrage. | – | grün (CI) |

Rot-zuerst-Lauf: Die neue Testdatei gegen den Stand `0512e34`: 12 von 12 rot. Es fehlten Export, Weg und Recht.

## 4. Gegenproben (Schutzstelle einzeln ausbauen → Test muss rot werden)

| Nr. | Ausgebaut | Rot |
| --- | --- | --- |
| G22 | Recht mit `workshop.operate` kombinierbar | T5.4 |
| G23 | Mitarbeiter-Weg mit `ownerAuth()` statt `teamAuth(who)` | T5.3 |
| Z8 | `team.manage` gibt das Recht ohne eigenes weiter | T5.6 |
| Z9 | Recht auch mit Schalter aus angeboten | Schalter aus |
| Z10 | Weg ohne Schalter-Prüfung (beide Stellen) | Schalter aus |
| Z11 | Sitzung nennt das verborgene Recht | Schalter aus |
| Z12 | Verborgenes Recht geht beim Speichern verloren | Schalter aus |
| Z13 | Dateien ohne Rechte-Prüfung | Dateien |
| Z14 | Gesperrtes Konto gilt als aktiv | T5.5 |
| Z15 | Mitarbeiter-Weg ohne Stundengrenze | T5.2 |
| Z16 | Einstieg lädt die Betreiber-Datei `/datenkern-ui.mjs` | Quelltext |
| Z17 | Rollenprofil „Werkstatt“ setzt das Recht | Einstellungen |
| Z18 | Fehlerzustand vor der Rechte-Prüfung (verrät sich ohne Recht) | Dateien |

Ergebnis: **13 von 13 rot**. Jede Datei wurde danach zurückgeschrieben. `git status` zeigt nur die gewollten Änderungen.

Probelauf ohne Browser (jsdom, keine Website gestartet): `/mitarbeiter` über die echte Anwendung, `team.js` mit echter Schnittstelle.
- Bereiche „Mein Tag | Termine | Webseite & Preise“. Nach dem Klick: Rolle `mitarbeiter`, Gate-Text da, Stile von `/api/team-work/datenkern-ui.css`, kein Veröffentlichen-Knopf.
- FAQ-Entwurf über das Formular → „… als Entwurf gespeichert.“, Zeile `entwurf` / `mitarbeiter:<id>`. Der Mitarbeiter-Status bleibt leer, also keine Fehl-Anmeldung.
- Wechsel zu „Mein Tag“ → Bereich abgebaut. Alle Anfragen liefen über `/api/team-work/…`.
- Fehlerzustand → „Datenkern ist gerade nicht verfügbar. Selbstkontrolle: Testgrund. Bitte Lars informieren.“. Recht entzogen → „Webseite & Preise ist für diesen Zugang nicht freigegeben. …“. In beiden Fällen nichts eingehängt.

## 5. Zeigen die Einstellungen das neue Recht ohne Oberflächenänderung? (Auftrag Muse)

**Ja, belegt.**

- Lars öffnet die Einstellungen in `public/app.js` (`mountAccessSettings($('#team-settings'))`, Endpunkt `/api/team`). Mitarbeiter mit `team.manage` nutzen dieselbe Funktion mit `/api/team-work/team`.
- `mountAccessSettings` zeichnet über `matrix(grants,…)` je Recht, das der Server liefert, ein Häkchen (`Object.entries(grants).map`). Es gibt keine feste Liste in der Oberfläche.
- Test „Einstellungen zeigen das Recht ohne Änderung an ihrer Oberfläche“ (jsdom, echte Anwendung beantwortet `/api/team`):
  - Schalter an: Häkchen „Webseite & Preise · Entwürfe anlegen und ändern, veröffentlichen nur der Betreiber“, nicht vorausgewählt.
  - Kein Rollenprofil (Werkstatt, Büro, Partner) setzt es.
  - Schalter aus: kein Häkchen.
- `public/app.js` hat 0 Zeilen Unterschied. In `public/team.js` sind `mountAccessSettings` und `matrix` unverändert. Geändert ist nur der Mitarbeiter-Arbeitsbereich (Diff im PR).

## 6. Rückweg (belegt)

| Fall | Weg | Beleg |
| --- | --- | --- |
| Mitarbeiter sollen nicht mehr ran | Lars nimmt das Häkchen weg (Einstellungen). Bestehende Regel: Speichern beendet die Sitzungen. | T5.5 (Sperren → 401) |
| Bereich soll weg | Schalter aus und Dienstneustart (Serveränderung, nur mit Lars). Heute ist er nicht gesetzt. | Schalter-aus-Tests: Weg und Dateien 404, Recht unsichtbar |
| Rückweg ohne Verlust | Gespeicherte Rechte bleiben bei Schalter aus erhalten. Beim Wiedereinschalten wirken sie wieder. | Schalter-aus-Tests (D120) |
| Fehler im Code | Revert-PR (Merge = Release, nur Lars) | Keine Migration. `team_accounts` ist unverändert, das Recht steht nur im vorhandenen Feld `permissions`. |

## 7. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D119 | Das Recht steht in `grants`, angeboten wird es nur mit Schalter an (`offered`). Schalter aus: Einstellungen, Prüfung, Sitzung und Weg verhalten sich wie vor 2E-5. Der Name kommt aus dem Schalter (`DATENKERN_TEAM_GRANT`), ein Test prüft die Gleichheit mit `DATENKERN_STAFF_GRANT`. | Harte Gates: Schalter aus = nichts sichtbar. `team.mjs` lädt so kein Datenkern-Modul (dunkel). |
| D120 | Ein gespeichertes, gerade verborgenes Recht (Schalter aus) bleibt beim Speichern erhalten. Ausnahme: Lars macht daraus einen Werkstattzugang, dann fällt es weg. | Abschalten soll nichts zerstören (wie bei den `dk_`-Tabellen). Bei einem Werkstattzugang gilt die Werkstatt-Regel, ohne verwirrende Ablehnung für etwas Unsichtbares. |
| D121 | T5.5 „Deaktiviertes Konto → 403“: Über den echten Weg kommt 401, denn beim Sperren löscht das Panel die Sitzungen, und `session()` verlangt ein aktives Konto. Die Routenfunktion selbst antwortet mit 403. Beides ist getestet. | Strenger als gefordert, wie D83 in 2E-1. Ein gesperrtes Konto erreicht den Datenkern auf keinem Weg. |
| D122 | Mitarbeiter laden Modul und Stile über `/api/team-work/datenkern-ui.mjs` und `.css` (nur mit Recht). Die Sperre der Betreiber-Dateien (D112) bleibt unverändert. `server/application.mjs` ist nicht geändert. | Ein Mitarbeiter kommt so nie an die Betreiber-Seite `/webseite-preise`. Alle Mitarbeiter-Regeln bleiben an einer Stelle (`handleTeam` → Schalter). Bericht 2E-4 §8 kündigte an, die Sperre aus D112 zu erweitern. Ein eigener Pfad ist enger, als sie aufzuweichen. |
| D123 | Der Mitarbeiter-Weg bekommt keine Bildablage. | Bild-Upload ist Betreiber-Recht. Fehlt die Ablage, ist das eine zweite Sperre (503 statt Speichern). |
| D124 | Reihenfolge: zuerst das Recht, dann der Zustand. Ohne Recht kommt immer 403, auch im Fehlerzustand. Mit Recht kommt im Fehlerzustand 503 mit Grund („Bitte Lars informieren.“). | Kein Hinweis auf den Zustand für Unberechtigte. Berechtigte sehen den Grund (wie D113). |
| D125 | Der Einstieg ist ein Bereichsknopf „Webseite & Preise“ in der Leiste der Mitarbeiterseite `/mitarbeiter`. Er erscheint nur mit Recht und Schalter an. Das ist **kein** Menüpunkt im Panel (`public/app.js`). Die Mitarbeiterseite hat keine Handy-Leiste. Zuerst holt `team.js` die Rolle (401 → Anmeldung, 403/503 → Grund), danach lädt es Modul und Stile. | So steht es in der Freigabe („Einstieg auf der Mitarbeiterseite“). 2E-6 (Menüpunkt Panel) und O13 bleiben Lars-Gate. Fehler zeigen eine klare deutsche Meldung statt eines Ladefehlers. **Bitte bestätigen**, dass dieser Bereichsknopf als „Einstieg“ gemeint war. |
| D126 | Vier Zeilen in `src/datenkern-ui.css` (`label.dk-field`, `label.dk-check-field`, `.dk-tabs`, `.dk-tabs button`) heben auf `/mitarbeiter` die Regeln von `.advisor-shell` für `label`, `nav` und `nav button` auf. Die Zeile für `.dk-tabs` kam nach dem ersten CI-Lauf dazu: Dessen Bilder zeigten bei 390 px die Reiter in drei Zeilen (`.advisor-shell nav{flex-wrap:wrap}`). Der Browser-Test prüft jetzt, dass die Reiter in einer Zeile stehen. `team.js` reicht Formulare aus dem Bereich nie an die Anmeldung weiter. | Ohne diese Zeilen hätten Felder dort Blockabstände und die Reiter wären gestaucht. Auf `/webseite-preise` gelten dieselben Werte schon (keine Änderung). |
| D127 | Delegation wie beim Kontorecht: `team.manage` vergibt das Recht nur, wenn er es hat. Ein Konto mit dem Recht ist für Verwalter ohne Recht „vom Betreiber verwaltet“. Kein Rollenprofil enthält das Recht. | Bestehende Regel `allowed` (T5.6). Das Recht wird nur bewusst vergeben, nie über eine Vorlage. |
| D128 | Browser-Test: Die Mitarbeiter-Ansicht läuft jetzt über `/mitarbeiter` und den echten Weg. Sie ersetzt das Abfangen der Schnittstelle aus D116. Bilder `datenkern-2e5-*`. Der Entwurf wird über das Formular angelegt. | Belegt den ganzen Weg: Sitzung, Recht, Weg, Engine, Protokoll. |
| D129 | Bezeichnung des Häkchens: „Webseite & Preise · Entwürfe anlegen und ändern, veröffentlichen nur der Betreiber“. | Es sagt in einer Zeile, was das Recht erlaubt und was nicht. Es steht in derselben Form wie „Adminrecht · …“ und „Kontorecht · …“. |
| D130 | Bewusst angepasster Test: Der Wächter „Recht noch nicht in den Einstellungen verdrahtet“ in `tests/datenkern-api.test.mjs` prüft jetzt, dass das Recht verdrahtet ist und im Schalter denselben Namen trägt. | Die Testspezifikation §0 (Zeile 20) sieht genau diese Anpassung ab 2E-5 vor. |

## 8. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1818 Tests, 1817 grün (2E-4: 1806, +12 neue). Rot ist nur `deploy-installer` „directory descriptors“. Das ist lokal als root bekannt und unabhängig, in der CI grün.
- `npm run build` ✓, `dist/server/index.js`: 0 × `dk_`, 0 × `datenkern`.
- `npm run test:browser` läuft nur auf dem GitHub-Runner (AGENTS.md).
- CI erster Lauf (Head `7dbb23d`, Lauf 50842387651): `check` ✓, `browser` ✓, `Hostinger panel release` übersprungen. Die Bilder zeigten bei 390 px die Reiter auf `/mitarbeiter` in drei Zeilen statt in einer wie auf `/webseite-preise`. Behoben (D126), der Test prüft das jetzt.
- CI zweiter Lauf (Head `e35ccd6`, Lauf 50876554199): `check` ✓, `browser` ✓, `Hostinger panel release` übersprungen. Die Reiter stehen bei 390 px in einer Zeile.
- **Bilder:** 7 aus diesem Lauf liegen in [`bilder-2e5/`](bilder-2e5/README.md).
- Kein Server gestartet, keine Website lokal gestartet.

## 9. Offen und nächste Schritte

- **Befund aus den Bildern, nicht von 2E-5:** In der Vorschau (Bausteine, 1366 px) bricht die Bezeichnung „Slogan“ als „Sloga / n“ um. Das ist schon auf `/webseite-preise` so (Bild `bilder-2e4/datenkern-2e4-uebersicht-1366-dunkel.png`), stammt also aus 2D. Hier nicht behoben, weil es nicht zum Auftrag 2E-5 gehört. Kleine Stil-Korrektur für eine spätere Etappe, wenn Muse zustimmt.
- **Reihenfolge beim Freischalten** (Plan §7, „Live gehen“ 2E): Mitarbeiter erst nach einer Woche ohne Befund mit Lars allein. Das Recht vergibt nur Lars.
- **2E-6** (Menüpunkt im Panel) nicht gebaut, nur mit Lars' Freigabe. O13 (Handy-Leiste) unverändert.
- O10, Sicherung und Schalter, D97-Lücke wie in 2E-3 offen. Lars-Entscheidungen O1, O2, O7–O13, D41 unverändert offen.

## 10. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
Nach 2E-5 wird nicht weitergebaut. Er wartet auf die Abnahme durch Muse.
