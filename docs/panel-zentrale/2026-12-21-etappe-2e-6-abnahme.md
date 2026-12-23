# Abnahmebericht Etappe 2E-6: Menüpunkt „Webseite & Preise“ und Handy-Leiste (O13)

Stand 21.12.2026. Branch `claude/etappe-2e-6-menue`, Draft-PR gestapelt auf #116 (2E-5K, Head `3c0368c`, CI grün).

Grundlage:
- Lars-Freigabe 21.12.2026 23:10: „Ja, Menüpunkt und Handy-Leiste als Entwurf bauen, nichts live schalten“.
- Lars' Entscheidung zu O13 vom 20.12.2026: Handy-Leiste Start · Kalender · Aufträge · Postfach · Mehr.
- Verdrahtungsplan (#109) Schritt 2E-6 und Testspezifikation T6.1–T6.4, Gegenprobe G24.

Harte Gates:
- Kein Merge, kein Livegang.
- Nichts gelöscht, keine Serveränderung, keine Kosten, keine Kundendaten, keine externe KI.
- Schalter `PANEL_DATENKERN_ENABLED` bleibt aus (nicht gesetzt).
- V10-Gate zu, live bleiben 149/349/899 €.

## 1. Ergebnis in Kürze

| Punkt | Jetzt |
| --- | --- |
| 1. Menüpunkt (T6.1/T6.2) | „Webseite & Preise“ steht am Ende von **BETRIEB** als Verweis auf `/webseite-preise`. Auf dem Handy liegt er unter **„Mehr“**. Er erscheint nur für den Betreiber und nur bei Schalter an. Bei Schalter aus gibt es keinen Eintrag, keine Anfrage und ein unverändertes `/api/state`. |
| 2. Handy-Leiste (O13, T6.4) | **Start · Kalender · Aufträge · Postfach · Mehr.** Postfach ist das bisherige „E-Mail“ (Communication Center) und behält seine Zahl. „Nachrichten“ liegt unter „Mehr“; seine Zahl steht jetzt am Knopf „Mehr“. Die Leiste ist mit und ohne Schalter gleich. |
| 3. Neuzeichnen (T6.3, G24) | `canRefreshScreen()` sperrt zusätzlich bei einem sichtbaren `[role="dialog"]` und bei einem Formular von „Webseite & Preise“ (`.dk-ui`) mit Eingabe. Versteckte Dialoge sperren nicht. |

**Wichtig für den späteren Livegang:**
- Die Handy-Leiste und die Neuzeichnen-Sperre hängen **nicht** am Schalter. Ein Merge zeigt beide sofort (D144).
- Der Menüpunkt erscheint erst, wenn Lars den Schalter setzt.

## 2. Was sich ändert

| Datei | Änderung |
| --- | --- |
| `public/app.js` | `navigationGroups`: In BETRIEB steht der Verweis `<a class="navlink" href="/webseite-preise">`, nur bei `state.datenkern===true`. `mobileNavigation`: neue Leiste, Zahl `data-unified-count` am Knopf „Mehr“. `canRefreshScreen`: dazu `openRoleDialog()` und `areaInput()`. |
| `server/datenkern-schalter.mjs` | Neu `datenkernMenuVisible(env)`: Schalter genau `'true'` und Start nicht `aus`. Auch im Fehlerzustand gibt sie wahr zurück, damit die Seite den Grund zeigt. |
| `server/application.mjs` | `env.panelStateExtras=()=>datenkernMenuVisible(env)?{datenkern:true}:{}` direkt nach `startDatenkern`. |
| `src/worker.mjs` | `state()` übernimmt `env.panelStateExtras?.()`. Der Zusatz steht vorn und überschreibt kein Kernfeld. Das Wort „datenkern“ kommt in `worker.mjs` nicht vor (Server-Bündel bleibt ohne, T4.1). |
| `public/surface.css` | Handy-Regel für das Blatt „Mehr“: Es blendet aus, was die Leiste trägt (Start, Kalender, Aufträge, Postfach). „Nachrichten“ bleibt im Blatt sichtbar (D145) und hat dort dieselbe Schrift wie die übrigen Zeilen, 17 px (D146). |
| `tests/datenkern-menue.test.mjs` | Neu: 11 Tests, 21 Prüfungen mit Unterprüfungen (jsdom, echte Anwendung, dazu eine Quelltext-Prüfung der Handy-Regel). |
| `tests/panel-ui-support.mjs` | `fixture(t,extra)`: zusätzliche Umgebung vor dem Start (additiv). |
| `browser-tests/datenkern-ui.test.mjs` | T4.5 ersetzt durch T6.1/T6.2/T6.4 bei 390 und 1366 px mit Bildern (§9). |
| Bestehende Tests mit der alten Leiste | Bewusst angepasst, siehe §4. |

Nicht geändert:
- Oberfläche „Webseite & Preise“ (`src/datenkern-ui.*`, `public/webseite-preise.*`).
- Mitarbeiterseite (`public/team.*`, `server/team.mjs`).
- Startseite (`public/index.html`), Service Worker, Manifeste.
- CSS außer den zwei Handy-Regeln für das Blatt „Mehr“ in `public/surface.css` (D145, D146). Desktop-CSS ist unverändert.
- Rechte, Schema, Engine.
- Webseiten-Repo, Server.

## 3. Neue Tests (vorher → nachher)

`tests/datenkern-menue.test.mjs`. Rot-zuerst-Lauf gegen `3c0368c`: **11 rot, 9 grün**. Die grünen sind Kontrollen und T6.2. T6.2 war vorher schon wahr (kein Menüpunkt), jetzt ist es dauerhaft gesichert. Die Prüfung „Blatt „Mehr““ kam nach dem ersten CI-Lauf dazu (§9, D145). Sie war gegen den alten CSS-Stand rot. Nach Lauf 2 prüft sie zusätzlich die Schrift von „Nachrichten“ im Blatt (D146), auch das zuerst rot.

| Test | Was er belegt | `3c0368c` | Neu |
| --- | --- | --- | --- |
| T6.1 Betreiber, Schalter an | `/api/state` meldet `datenkern:true`. Es gibt genau einen Eintrag „Webseite & Preise“ in BETRIEB, in der Seitenleiste und nicht in der Leiste. „Mehr“ öffnet sie, BETRIEB klappt auf. Das Panel stellt keine Anfrage an `/api/datenkern` oder `datenkern-ui`. | rot | grün |
| T6.2 Schalter aus | Für nicht gesetzt, `false`, `TRUE` und `1`: kein Feld `datenkern` in `/api/state`, kein Eintrag, kein Text, keine Anfrage. | grün | grün |
| T6.2 Nur Betreiber | Eine Kundensitzung bekommt `/api/state` mit 403 und keinen Hinweis. | grün | grün |
| T6.2 Regel | `datenkernMenuVisible`: an → ja, Fehler → ja, `aus` bzw. kein Start → nein, nur die Zeichenkette `'true'` zählt. | rot | grün |
| T6.3 Kontrolle | Ohne Dialog und ohne Eingabe zeichnet eine echte Aktualisierung neu (neuer Auftrag, Fokus weckt die Abfrage). | grün | grün |
| T6.3 Dialog | Ein offenes `<div role="dialog">` verhindert das Neuzeichnen. | rot | grün |
| T6.3 versteckter Dialog | `hidden`, auch über einen versteckten Rahmen, sperrt nicht. | grün | grün |
| T6.3 Formular mit Eingabe | Textfeld, Textbereich, Häkchen oder Auswahl geändert, ohne Fokus: kein Neuzeichnen. | rot (4) | grün |
| T6.3 Formular ohne Eingabe | Ein unberührtes Formular sperrt nicht. Das gilt auch für eine Auswahl ohne Vorauswahl und für eine gesperrte erste Option. | grün | grün |
| T6.4 Handy-Leiste | Mit und ohne Schalter: `overview·calendar·orders·mailbox·menu` mit Start · Kalender · Aufträge · Postfach · Mehr. Postfach hat die E-Mail-Zahl, „Mehr“ die Nachrichten-Zahl. Kalender und Postfach öffnen ihren Bereich (`aria-current`), Nachrichten geht über „Mehr“. | rot | grün |
| T6.4 Blatt „Mehr“ (nach CI-Lauf 1) | Die Handy-Regel in `surface.css` blendet genau Start, Kalender, Aufträge und Postfach aus, nicht den Block mit „Nachrichten“. jsdom kennt kein CSS, darum liest der Test die Regel; sichtbar belegt es der Browser-Test `visual-phone`. | rot | grün |

## 4. Bestehende Tests: bewusst angepasst (D142)

Alle angepassten Tests prüften die alte Leiste oder „kein Datenkern in `app.js`“. Gegen den alten Code sind sie jetzt rot, mit dem neuen grün. Keiner ist gelöscht oder übersprungen.

| Test | Vorher | Jetzt |
| --- | --- | --- |
| `tests/ui.test.mjs` Navigation (Betreiber) | Leiste `overview, mailbox, inbox, orders`, „Nachrichten“ darin | `overview, calendar, orders, mailbox`, „Postfach“ darin, kein `inbox` |
| `tests/ui.test.mjs` Handy-Navigation (ohne eigene Anmeldung) | Kommentar „Kalender liegt im Menü“ | Leiste `overview, calendar, orders` (ohne Postfach, D139) |
| `tests/mailbox-display.test.mjs` Abzeichen | „Nachrichten“ über die Leiste geöffnet | „Nachrichten“ über „Mehr“ → Seitenleiste geöffnet. Zahlen und Ablauf sind unverändert geprüft. |
| `tests/design-theme.test.mjs` „five entries“ | `Start, E-Mail, Nachrichten, Aufträge` | `Start, Kalender, Aufträge, Postfach`, weiter 5 Spalten |
| `tests/dark-edition.test.mjs` Reihenfolge | „E-Mail vor Nachrichten“ in Menü und Leiste | Im Menü unverändert. In der Leiste: Postfach direkt, Nachrichten unter „Mehr“, Zahl am Knopf „Mehr“. |
| `tests/datenkern-seite.test.mjs` T4.5 | Kein Wort zum Datenkern in `app.js` | Startseite, Service Worker und Manifeste weiter ohne Verweis. `app.js` hat genau einen Verweis und genau eine Beschriftung, nur hinter `state.datenkern===true`, nie `/api/datenkern`, `datenkern-ui` oder `webseite-preise.js`. |
| `tests/datenkern-team.test.mjs` Mitarbeiterseite | `app.js` ohne „datenkern“ | `app.js` ohne `/api/team-work/datenkern`, `/api/datenkern`, `datenkern-ui` und `datenkern.entwurf`. Die übrigen Dateien bleiben unverändert streng. |
| `tests/datenkern-ui.test.mjs` „nicht verdrahtet“ | Kommentar „bis 2E-6 ohne Eintrag“ | Nur der Kommentar ist neu. Die Prüfung (kein `datenkern-ui` in `app.js`) gilt weiter. |
| Browser `datenkern-ui` T4.5 | Menü und Leiste mit und ohne Schalter gleich | T6.1/T6.2/T6.4: Mit Schalter gibt es **genau einen** Eintrag mehr, sonst ist alles gleich. Die Leiste ist gleich und entspricht O13. |
| Browser `typography` | Kurze Beschriftungen `Start, E-Mail, Mehr`, Name „Nachrichten“ | `Start, Kalender, Postfach, Mehr` in einer Zeile, Namen „Kalender“ und „Aufträge“ exakt, „Postfach“ am Anfang (die Zahl darf folgen) |
| Browser `visual-phone` | Nachrichten über die Leiste. Blatt „Mehr“ ohne Start, Aufträge, Nachrichten, E-Mail. Zurück-Geste über „Mehr“ → Kalender. | Nachrichten über „Mehr“ → Seitenleiste. Blatt „Mehr“ ohne Start, Kalender, Aufträge, Postfach, und „Nachrichten“ ist dort **sichtbar** (neu geprüft). Zurück-Geste über „Mehr“ → Finanzen, weil Kalender jetzt in der Leiste steht. Die übrigen Messungen sind unverändert. |

Unverändert grün, ohne Anpassung:
- Browser `panel-counts`: verlangt bei 390 px ein sichtbares Nachrichten-Abzeichen. Das trägt jetzt der Knopf „Mehr“ (D140).
- jsdom `panel-counts-ui`.
- `pr67-mail-invoice`: `[data-mail-count]` in der Leiste sitzt jetzt am Postfach.
- `navigation`, `mobile-audit`, `design-surface`, `mobile-keyboard`, `panel-refresh`.

## 5. Gegenproben (Schutzstelle einzeln ausbauen → Test muss rot werden)

| Nr. | Ausgebaut | Ergebnis |
| --- | --- | --- |
| G24 | `canRefreshScreen` ohne `role="dialog"` | rot (T6.3 Dialog) |
| G24b | `role="dialog"` ohne Blick auf `hidden` (die Bildansicht im Chat würde dauerhaft sperren) | rot (T6.3 versteckt) |
| G25 | Formulare des Bereichs nicht geprüft | rot (T6.3 Eingabe, 4 von 4) |
| G26 | Auswahl ohne Vorauswahl gilt als Eingabe | rot (T6.3 ohne Eingabe) |
| G27 | Menüpunkt ohne Schalter-Prüfung im Panel | rot (T6.2, 4 von 4) |
| G28 | `/api/state` meldet den Bereich immer | rot (T6.2, 4 von 4) |
| G29 | Regel ohne Startzustand | rot (T6.2 Regel) |
| G30 | Handy-Leiste wie vor O13 | rot (T6.4) |
| G31 | Nachrichten-Zahl fehlt am Knopf „Mehr“ | rot (`panel-counts-ui` Platzhalter) |
| G21 neu | Zweiter Verweis auf `/webseite-preise` in `app.js` (ersetzt G21 „Menüpunkt vor 2E-6“) | rot (T4.5 → 2E-6) |
| K27 | Anderes Symbol am Menüpunkt | **grün** (Kontrolle: Form egal, Ort und Schalter zählen) |
| K24 | Hidden-Prüfung anders geschrieben, gleiche Wirkung | **grün** (Kontrolle) |

Ergebnis: **10 von 10 Gegenproben rot, 2 von 2 Kontrollproben grün.** `public/app.js` und `dist/client/app.js` wurden je gleich geändert und danach zurückgeschrieben.

Hinweis zum Ablauf: G28 war im ersten Lauf grün. Die Ersetzung `()=>{datenkern:true}` war ein Funktionsblock ohne Rückgabe, die Probe also wirkungslos. Mit `({datenkern:true})` ist sie rot. Der Test war richtig, die Probe falsch.

## 6. Wirkung im Panel

- **Schalter aus (heute live, nach einem Merge weiter so):**
  - Kein Menüpunkt, `/api/state` unverändert, keine neue Anfrage.
  - Die Handy-Leiste ist neu (O13).
  - Die Neuzeichnen-Sperre greift bei offenen `role="dialog"`. Im Panel gibt es diese heute an drei Stellen:
    - „E-Mail schreiben“ und „Postfach-Einstellungen“ im Postfach. Die Postfach-Ansicht prüfte das schon selbst, also ändert sich hier nichts.
    - Die Bildansicht im Chat am Auftrag: Eine offene Bildansicht wird nicht mehr durch ein Neuzeichnen geschlossen.
- **Schalter an:**
  - Zusätzlich „Webseite & Preise“ in BETRIEB.
  - Der Klick öffnet die eigene Seite `/webseite-preise` (2E-4). Hat das Panel ungespeicherte Formulare, fragt der Browser vorher nach (bestehendes `beforeunload`).
  - Der Bereich selbst hängt nicht im Panel (D65). `areaInput()` greift daher erst, wenn er später einmal im Panel eingehängt wird. Es ist vorbereitet und getestet.

## 7. Kleine Entscheidungen (selbst getroffen, bitte bei Bedarf widersprechen)

| Nr. | Entscheidung | Warum |
| --- | --- | --- |
| D137 | Das Panel erfährt den Schalterstand aus `/api/state` (Feld `datenkern:true`). Es fragt nicht selbst `/api/datenkern/rolle` ab. Das Feld fehlt bei Schalter aus. Im Fehlerzustand ist es gesetzt. Gesetzt wird es über einen neutralen Haken `env.panelStateExtras`; der Zusatz steht vorn. | Keine Zusatzanfrage und kein 404 im Browser bei Schalter aus, die Antwort bleibt gleich. `/api/state` bekommt nur der Betreiber. Im Fehlerzustand zeigt die Seite den Grund (wie `datenkernPage`). Der neutrale Haken hält das Server-Bündel ohne „datenkern“ (T4.1 unverändert). Ein Zusatz kann kein Kernfeld überschreiben. |
| D138 | Der Menüpunkt ist ein Verweis am **Ende** von BETRIEB, abgesetzt wie „Vor-Ort-App“, mit dem Symbol `docs`. Auf dem Handy: „Mehr“ → BETRIEB aufklappen. | Wie „Vor-Ort-App“ öffnet er eine eigene Seite; der abgesetzte Verweis zeigt das. D65 bleibt: `app.js` lädt weder Oberfläche noch Schnittstelle. Die Liste der `data-view`-Einträge bleibt unverändert, ebenso die bestehenden Menü-Tests. |
| D139 | „Postfach“ ist das bisherige „E-Mail“ (Bereich `mailbox`, Communication Center, intern schon `#postfach-…`) und behält die E-Mail-Zahl. „Nachrichten“ (Kundenchat und WhatsApp) liegt unter „Mehr“ in ZENTRALE (unverändert). Ohne eigene Panel-Anmeldung gibt es kein Postfach: Start · Kalender · Aufträge · Mehr. | Das Postfach ist der Ort, an dem Lars E-Mails bearbeitet. Ohne eigene Anmeldung zeigt dieser Bereich nur die Übersicht (das gab es schon vorher). Live setzt das Panel die eigene Anmeldung immer (`configureFromEnvironment`), dort gilt die volle Leiste. |
| D140 | Die Nachrichten-Zahl steht am Knopf „Mehr“. | Sonst wären neue Kundennachrichten auf dem Handy unsichtbar. Der bestehende Vertrag „Eine Zahl, überall gleich“ (Browser `panel-counts`, Leistenabzeichen bei 390 px) bleibt so ohne Anpassung grün. **Grenze:** Vorlesesoftware nennt am Knopf „Mehr“ nur „Alle Bereiche öffnen“; die Zahl hört man am Eintrag „Nachrichten“ im Menü. Ist die Zahl am Knopf „Mehr“ nicht gewünscht, fällt sie mit einer Zeile weg. |
| D141 | Die Neuzeichnen-Sperre greift bei einem sichtbaren `[role="dialog"]` (nicht `hidden`, auch nicht in einem versteckten Rahmen) und bei Formularen in `.dk-ui`, deren Werte vom Ausgangswert abweichen (Text, Häkchen, Auswahl, Datei), auch ohne Fokus. Ein unberührtes Formular sperrt nicht, eine Auswahl ohne Vorauswahl ist keine Eingabe. | So steht es in T6.3. Ohne die Prüfung auf `hidden` hielte z. B. die versteckte Bildansicht im Chat jedes Neuzeichnen an. Ohne den Vergleich mit dem Ausgangswert würde ein nur geöffnetes Formular für immer sperren. |
| D142 | Die bestehenden Tests zur alten Leiste sind bewusst angepasst (§4). Keiner ist gelöscht, übersprungen oder abgeschwächt. Wo möglich ist die Prüfung strenger als vorher, z. B. vier Kurzbeschriftungen statt drei. | Lars' Entscheidung zu O13 ändert genau das, was diese Tests festhielten. Alle anderen Navigations-Tests bleiben unverändert grün. |
| D143 | T4.5 (jsdom und Browser) und Gegenprobe G21 sind durch die 2E-6-Fassung ersetzt: Mit Schalter gibt es genau ein Element mehr, sonst ist alles gleich. | Der Satz „Startseite unverändert“ galt bis 2E-6. Jetzt ist genau eine Abweichung gewollt, die Prüfung wird dadurch enger. |
| D145 | Das Blatt „Mehr“ blendet auf dem Handy genau die vier Leisten-Ziele aus: Start, Kalender, Aufträge, Postfach. „Nachrichten“ bleibt im Blatt sichtbar. | Vorher blendete die Regel den ganzen Kommunikationsblock aus, also auch „Nachrichten“. Nach O13 wäre „Nachrichten“ auf dem Handy dann nirgends erreichbar gewesen. Der erste CI-Lauf hat das gefunden (§9). Doppelte Ziele in Leiste und Blatt bleiben wie bisher ausgeschlossen. |
| D146 | „Nachrichten“ hat im Blatt „Mehr“ dieselbe Schrift wie die übrigen Zeilen (17 px, normal). | Bildprüfung Lauf 2: Die Beschriftung kam aus dem Desktop-Block (`communication.css`, 13,5 px fett) und stand kleiner als alle anderen Zeilen. Am Desktop gibt es dieselbe Angleichung schon. `visual-phone` misst jetzt die Beschriftung selbst, nicht nur den Knopf. |
| D144 | Handy-Leiste und Neuzeichnen-Sperre hängen **nicht** am Schalter. | O13 ist eine Navigationsentscheidung von Lars, unabhängig vom Datenkern. Die Sperre schützt auch bestehende Dialoge. Ein Schalter für beides würde zwei Entscheidungen vermischen. Live geht ohnehin nur, was Lars mit „Live gehen“ und Merge freigibt. **Bitte beim Livegang bewusst bestätigen**, dass die neue Leiste mit live geht. |

## 8. Prüfläufe

- `npm run lint` ✓
- `npm run typecheck` ✓
- `npm test`: 1845 Tests, 1844 grün (2E-5K: 1824, dazu 21 neue Prüfungen). Rot ist nur der bekannte root-Test `deploy-installer` „directory descriptors“. Er tritt lokal als root auf, ist unabhängig davon und in der CI grün.
- Lauf um 23:00 UTC: Zusätzlich rot war einmal `T3.7 Betreiber` (`datenkern-ablage`, aus 2E-3). **Nicht durch 2E-6.**
  - Ursache: Der Zähler wechselt zur vollen Stunde (`Math.floor(now/3600000)`, `server/auth.mjs`). Fällt die volle Stunde in die rund 4 s des Tests, zählt er neu und die 601. Änderung geht durch (`201 !== 429`).
  - Beleg: Mit einer Uhr 1,5 s vor der vollen Stunde ist er reproduzierbar rot. Einzeln danach ist er grün. 2E-6 ändert weder den Test noch `server/auth.mjs` noch `server/datenkern-api.mjs`.
  - Folge: nur der Test hängt an der Uhrzeit, die Grenze selbst arbeitet wie geplant. Als eigener Vorschlag festgehalten: Der Test soll die Uhr festlegen statt die echte Zeit zu nutzen.
- `npm run build` ✓. `dist/server/index.js` hat 0 × `dk_` und 0 × `datenkern`.
- Gegenproben: 10 rot, 2 Kontrollen grün (§5).
- `npm run test:browser` läuft nur auf dem GitHub-Runner (AGENTS.md). Ergebnis: siehe §9 und PR.
- Kein Server gestartet, keine Website lokal gestartet.

## 9. Bilder (synthetische Daten, GitHub-Prüflauf)

- **CI-Lauf 1** (`6091308`, Lauf 50916406631): `check` grün. `browser` rot, 278 von 279 grün.
  - Rot war `visual-phone` „phone layout …“: „Nachrichten“ war im Blatt „Mehr“ nicht sichtbar.
  - Ursache: Die Handy-Regel in `surface.css` blendete den ganzen Kommunikationsblock aus. Nach O13 war „Nachrichten“ auf dem Handy damit nirgends erreichbar.
  - Behoben mit D145, dazu eine neue Quelltext-Prüfung (§3) und eine sichtbare Prüfung in `visual-phone` (§4).
  - Die 2E-6-Browser-Tests T6.1/T6.2/T6.4 waren schon in Lauf 1 bei 390 und 1366 px grün.
- **CI-Lauf 2** (`31e03f3`, Lauf 50918720645): `check` und `browser` grün. Bildprüfung danach, zwei Befunde:
  - Im Blatt „Mehr“ stand „Nachrichten“ kleiner und fett (13,5 px statt 17 px). Behoben mit D146, Test zuerst rot.
  - Bei 1366 px stand „Webseite & Preise“ 5 px weiter rechts als die übrigen Einträge. Vermutete Ursache: der Mauszeiger vom Aufklappen (Hover-Regel `padding-left:16px`). Der Test nimmt die Maus jetzt vor dem Bild weg und prüft, dass das Symbol bündig steht. Lauf 3 zeigt, ob das stimmt.
- **CI-Lauf 3** (`a60923b`, Lauf 50920883472): `check` und `browser` grün. Bildprüfung: „Nachrichten“ steht im Blatt in 17 px wie die übrigen Zeilen. „Webseite & Preise“ steht bei 1366 px bündig, die Ursache war der Hover-Zustand (bestätigt).
- **CI:** grün (Lauf 50920883472).

Bilder in [`bilder-2e6/`](bilder-2e6/README.md), je 390 und 1366 px, dunkel, synthetische Daten. Liste und Inhalt im README.

## 10. Offen und nächste Schritte

- **Etappe 3** (Webseite liest die Fassung, neuer Konfigurator) braucht vorher **Lars' Entscheidung zu #123/#124 und O11**. Ohne diese Entscheidung wird sie nicht begonnen.
- Beim Livegang zu bestätigen: Die Handy-Leiste geht ohne Schalter mit live (D144). Die Nachrichten-Zahl steht am Knopf „Mehr“ (D140).
- Kleine Namensfrage für Lars: Die Handy-Leiste sagt „Postfach“ (O13), die Desktop-Seitenleiste weiter „E-Mail“. O13 betrifft nur die Handy-Leiste, darum ist die Seitenleiste nicht umbenannt. Gleich benennen geht in einem Satz, wenn gewünscht.
- Weiter offen: der Umbruch „Sloga / n“ in der Vorschau (seit 2D), D134 (Recht erst nach Bestätigung aktiv, Produktentscheidung), O10, Sicherung und Schalter, die D97-Lücke sowie die Lars-Entscheidungen O1, O2, O7–O12 und D41.

## 11. Stopp

Dieser PR ist ein Draft. Er wird nicht gemergt, nicht live geschaltet und setzt keinen Schalter auf dem Server.
Nach 2E-6 wird nicht weitergebaut.
