# Panel-Optimierung: Claudes Prüfung und Meinung

Stand: 20.12.2026. Geprüft wurde `main` auf Commit `748a220` (Merge von PR #95 vom 16.12.2026).
Branch dieses Laufs: `claude/gallant-rubin-jtpjpi`.
In diesem Lauf wurde **nichts am Panel geändert und nichts veröffentlicht**.

## Wie geprüft wurde

**Belegarten**

- **Code:** Datei und Zeile im Repository.
- **Test:** lokal im Cloud-Container ausgeführt, ohne Website-Server.
- **CI-Bild:** synthetischer Screenshot vom echten GitHub-Runner.
- **Live:** lesende HTTP-Abfrage ohne Anmeldung.
- **Nicht verifiziert:** nicht geprüft. Das ist kein „bestanden“.

**Prüfungen (lokal, ohne Server)**

| Befehl | Ergebnis |
| --- | --- |
| `npm ci` | erfolgreich |
| `npm run lint` | erfolgreich (17 s) |
| `npm run typecheck` | erfolgreich (5 s) |
| `npm test` | 1606 Tests: **1605 bestanden, 1 fehlgeschlagen** (155 s) |
| `npm run build` | erfolgreich |
| `node --check dist/server/index.js` | erfolgreich |
| `npm run test:browser` | **nicht ausgeführt.** Laut `AGENTS.md` nur auf dem GitHub-Runner erlaubt. |

- **Der eine Fehlschlag:** `tests/deploy-installer.test.mjs:76`, Meldung „Eigener unprivilegierter Panelbenutzer erforderlich.“
- **Ursache:** Der Container läuft als `root`. Das ist seit 27.11.2026 bekannt (`docs/Bestandsaufnahme.md`, PR #94).
- **CI auf GitHub:** Lauf 49689930781 für `748a220`. Die Jobs `check`, `browser` und `Hostinger panel release` waren alle erfolgreich.

**Screenshots ohne lokalen Server**

- Lokales Hosting ist verboten (`AGENTS.md`). Der Browser-Harness bricht außerhalb des GitHub-Runners ab (`browser-tests/harness.mjs:15`).
- **Lösung:** CI-Artefakt `panel-browser-evidence` (ID 16950965493) aus dem Lauf für genau `748a220` geladen.
- Inhalt: 658 Bilder mit synthetischen Daten („Erika Muster“, `example.invalid`, „Teststraße 1, Horb“).
- 10 davon liegen in [`screenshots-2026-12-20/`](screenshots-2026-12-20/).
- **Grenze:** Diese Bilder zeigen nur, was die vorhandenen Browser-Tests ansteuern. Eigene Klickpfade, zum Beispiel Website-Tabs, sind nicht als Bild belegt.

**Live (nur lesend)**

- `panel.white-gloss.de`: Weiterleitung auf `/auth/login` und Sicherheits-Header.
- `white-gloss.de`: öffentliches HTML und CSS als Design-Referenz.
- Keine Anmeldung, keine Kundendaten, keine Aktion.

---

## 1. Kurzfazit

| Bereich | Note | Begründung |
| --- | --- | --- |
| **Design** | **3** | Ruhig, dunkel, markennah. Aber Flickwerk: 17 Stylesheets, 234× `!important`, 82 verschiedene Schriftgrößen. Chrome-Effekt ist abgeschaltet. Das Logo zeigt den falschen Slogan. Im Hellmodus ist es eine schwarze Kachel. |
| **Benutzerfreundlichkeit** | **3** | Gute untere Leiste, große Tippziele, gute Leerzustände. Aber auf dem Handy sind oben 6 Symbolknöpfe. Der Kalender braucht 2 Tipper. Die Suche findet nur Aufträge. Auftragsdetail und Protokoll sind lange Scrollseiten. |
| **Richtigkeit & Vertrauen** | **4** | Zähler kommen aus verschiedenen Quellen. „Alles erledigt“ ignoriert E-Mails und WhatsApp. Die Website-Tabs springen nachweisbar zurück. Die Papierkorb-Liste sieht aus wie aktive Aufträge. Die Serverlogik selbst ist stark: Versionen, Trigger, Doppelversandschutz. |
| **Technik** | **2–3** | Strenge CSP ohne Inline-Skripte, 1606 Tests, 3 Browser-Engines in CI, abgesicherter Release. Aber `app.js` ist ein Monolith mit 204 KB. Über 1,1 MB JS und 400 KB CSS gehen ungebündelt und mit `no-store` raus. Ein globaler Klick-Handler koppelt Module. |

**Größter Hebel: „Eine Wahrheit“ für alle Zahlen.**

- Ein Serverendpunkt liefert alle Zähler.
- Startseite, Glocke, Leiste und Browser-Tab lesen nur diesen Endpunkt.
- „Heute“ enthält alles mit Handlungsbedarf: Aufträge, E-Mails, WhatsApp, Chat und Zahlungen.
- **Warum zuerst:** Ohne verlässliche Zahlen ist jedes schönere Design wertlos. Lars muss morgens der Startseite glauben können.

Danach kommt der **Design-System-Umbau**: ein Token-Satz, eine Typo-Skala, Chrome-Akzente wie auf der Website.

---

## 2. Skills-Bericht

### 2.1 Was in dieser Cloud-Sitzung wirklich geladen hat

- **Alle 26 Repo-Skills** aus `.claude/skills/` laden.
- 21 davon stehen in der Modell-Liste.
- 5 sind nur manuell aufrufbar (`disable-model-invocation: true`): `megacave`, `ultracave`, `pick-ui-library`, `prototype`, `review-animations`. Sie kosten deshalb **0 Tokens Dauerlast**.
- **Konto-Plugins laden auch**, unabhängig vom Repo: `superpowers`, `caveman`, `token-sparen`, `task-observer`, `founder`, `databricks`, `hostinger`, `napkin-math`, `codex-review`, `slop-stopper`, `claude-memory`.
- **Eingebaut verfügbar:** `/code-review` und `/security-review`. Separate Plugins `code-review` und `security-guidance` sind deshalb unnötig.
- **Nicht geladen:** Das Plugin `impeccable@impeccable` aus `.claude/settings.json` (Marketplace `pbakaus/impeccable`). Es erscheint in der Sitzung nicht. Ursache: Marketplace-Plugins installieren sich in Cloud-Sitzungen nicht automatisch.
- **Codex:** Es gibt kein `.agents/skills/`. Codex Cloud sieht also keine Repo-Skills, nur `AGENTS.md`.
- **`multi-ai-check`:** `PERPLEXITY_API_KEY`, `GEMINI_API_KEY` und `OPENAI_API_KEY` fehlen in der Cloud. Der Skill ist hier wirkungslos.

### 2.2 Bewertung der vorhandenen Repo-Skills

Die Dauerlast ist geschätzt: Zeichen der Beschreibung ÷ 3,6. Die Sitzung kürzt lange Beschreibungen, die echte Last ist also eher kleiner.

| Skill | Relevanz fürs Panel | Dauerlast (Tokens) | Empfehlung |
| --- | --- | --- | --- |
| `apple-design` | hoch: Bewegung, Gesten, Typo | ~120 | **behalten** |
| `emil-design-eng` | hoch: Feinschliff | ~45 | **behalten** |
| `luxury-webdesign` | hoch: Markenregeln | ~50 | **behalten**, um Slogan, Chrome-Werte und Logo-Regel ergänzen |
| `mobile-native` | hoch | ~205 | **behalten**, Beschreibung kürzen |
| `whitegloss-live-check` | hoch | ~40 | **behalten** |
| `token-sparen` | hoch | ~45 | **eine Kopie behalten:** existiert doppelt (Repo und Plugin `token-sparen:token-sparen`) |
| `caveman`, `caveman-commit`, `caveman-help`, `caveman-review` | Stil | ~135 zusammen | **Repo-Kopien entfernen:** identisch als Konto-Plugin `caveman:*`, das per SessionStart-Hook ohnehin lädt |
| `animate`, `animation-vocabulary`, `find-animation-opportunities`, `improve-animations` | mittel | ~475 zusammen | **zusammenführen** zu einem Bewegungs-Skill oder auf manuell stellen; `review-animations` bleibt manuell |
| `headroom` | gering: Bibliothek für LLM-Aufrufe einer App, **kein** Kompressor für Claude-Code-Sitzungen | ~90 | auf **manuell** stellen; erst relevant, wenn Mira-Serveraufrufe zu groß werden |
| `multi-ai-check` | mittel, aber ohne Schlüssel wirkungslos | ~40 | behalten, wenn Schlüssel kommen; sonst manuell |
| `awesome-design-md` | gering: Stile fremder Marken widersprechen der Markenregel | ~50 | **entfernen** oder manuell |
| `onpage-optimierung` | keine: SEO gehört zur Website | ~150 | **ins Website-Repo verschieben** |
| `animate-expo` | keine: React Native/Expo, das Panel nutzt kein React (`package.json`) | ~145 | **entfernen** |
| `ask-sonner` | keine: React-Toast-Bibliothek | ~120 | **entfernen** |
| `write-swift` | keine: kein Swift im Repo | ~135 | **entfernen** oder in ein iOS-Repo |
| `megacave`, `ultracave`, `pick-ui-library`, `prototype`, `review-animations` | manuell | 0 | behalten; `prototype` beachtet die Server-Sperre (`prototype/SKILL.md:62`) |

**Summe Dauerlast Repo-Skills:** ~1.880 Tokens pro Anfrage (obere Schätzung).
**Einsparung durch Entfernen der 4 irrelevanten Skills:** ~550 Tokens pro Anfrage.
Mit den caveman-Dubletten und dem Animations-Zusammenschluss: **~1.000 Tokens pro Anfrage**.

### 2.3 In diesem Lauf installiert

| Skill | Quelle | Version / Pin | Lizenz | Dauerlast |
| --- | --- | --- | --- | --- |
| `web-design-guidelines` | `vercel-labs/agent-skills`, Ordner `skills/web-design-guidelines`, Stand 20.12.2026 | `metadata.version 1.1.0`; Regeldatei gepinnt auf `vercel-labs/web-interface-guidelines@434b7f9`; SHA-256 `d246b026…0234`, nachgerechnet und identisch | MIT (`LICENSE` beigelegt) | ~50 Tokens; die Regeldatei (~2.200 Tokens) lädt nur bei Nutzung |

- **Ablage:** `.claude/skills/web-design-guidelines/`. Darin `SKILL.md` (SHA-256 `360b1240…a070`), `references/command.md` und `LICENSE`.
- **Sicherheit:** Inhalt gelesen. Keine Skripte, keine Hooks, keine Netzabrufe. Der Skill verbietet selbst das Nachladen aus dem Netz.
- **Nachweis:** Der Skill lädt in dieser Sitzung. Er erscheint nach dem Anlegen in der Skill-Liste.
- **Bereits genutzt:** für die Prüfungen in Abschnitt 4 (Fokus, Bilder ohne Maße, Leerzustände).
- **Nicht ermittelbar:** der Commit von `vercel-labs/agent-skills`. Die GitHub-API ist außerhalb des freigegebenen Repos gesperrt. Ersatzweise sind Datei-Hashes dokumentiert.

### 2.4 Geprüft und bewusst nicht installiert

| Kandidat | Grund |
| --- | --- |
| `webapp-testing` (Anthropic) | Startet Server über `scripts/with_server.py`. Verstößt gegen die Server-Sperre in `AGENTS.md`. |
| `frontend-design` (Anthropic, Apache 2.0) | Zielt auf „distinctive, opinionated“ Neugestaltung. Widerspricht „veredeln, nicht ersetzen“. `luxury-webdesign`, `apple-design` und `emil-design-eng` decken den Bedarf. |
| `superpowers` | Schon als Konto-Plugin aktiv. Eine zweite Installation wäre doppelt. |
| `code-review`, `security-guidance` | `/code-review` und `/security-review` sind eingebaut. |
| `mattpocock-skills` | Überschneidet sich stark mit `superpowers`. Mehr Kontext ohne klaren Mehrwert. |
| `typescript-lsp` | Das Panel ist JavaScript. TypeScript dient nur `npm run typecheck`. |
| `vercel-react-*` | Kein React im Panel. |
| `context7` | Braucht einen MCP-Zugang mit Schlüssel. Nicht ohne Lars einrichten. |
| `claude-md-management` | Es gibt kein `CLAUDE.md`. `AGENTS.md` hat 47 Zeilen und ist schlank. |
| RTK / `context-mode` | Erst messen, dann entscheiden (siehe 2.5). |

### 2.5 Token-Messung: ehrlich

- **`/context` und `/usage`:** in diesem Lauf **nicht gemessen**. Es sind interaktive Slash-Befehle, die der Agent in der Cloud-Sitzung nicht selbst ausführen kann.
- **Vorher/Nachher durch diesen Lauf:** ~+50 Tokens pro Anfrage (neue Skill-Beschreibung). Sonst keine Änderung.
- **Fixkosten pro Sitzung durch Konto-Hooks (Schätzung):**
  - Der SessionStart-Hook spielt den vollen `caveman`-Text und den vollen `superpowers:using-superpowers`-Text ein, zusammen ~2.500–3.000 Tokens.
  - Die Konto-Plugins `databricks` (41 Skills), `founder` (16) und `hostinger` (8, doppelt zu den Hostinger-MCP-Skills) kosten zusammen geschätzt **~2.000 Tokens pro Anfrage**, ohne Nutzen fürs Panel.
- **Empfehlung Eingabe-Kompressor: vorerst keiner.**
  - `caveman` kürzt nur Antworten.
  - `headroom` ist eine App-Bibliothek, kein Sitzungs-Kompressor.
  - Den größten messbaren Effekt haben eingebaute Mittel: `grep` und `head`, Teil-Lesen, Explore-Subagent.
  - **Erst messen:** dieselbe Aufgabe mit und ohne RTK, `/context` vorher und nachher. Die Werbeangabe „65 %“ in `caveman/SKILL.md` ist unbelegt.

### 2.6 Rangfolge bei Widersprüchen zwischen Skills

1. **`AGENTS.md` und Lars' Markenregeln.** Slogan exakt „No Compromise. Only Results.“, echtes Logo, dunkel, Chrome.
2. **`luxury-webdesign`.** White-Gloss-spezifisch.
3. **`web-design-guidelines`.** Harte Regeln zu Barrierefreiheit, Formularen und Fokus. Ausnahme: „Title Case“ und englische Textregeln gelten nicht für Deutsch.
4. **`apple-design` und `emil-design-eng`.** Bewegung und Feinschliff.
5. **`mobile-native`.**
6. **Animations-Skills.** Werkzeuge für Details.

**Konkrete Widersprüche**

- `luxury-webdesign` will „flüssige Scroll-Animationen“. `web-design-guidelines` und `apple-design` verlangen `prefers-reduced-motion` und nur `transform`/`opacity`.
  → **Regel:** Bewegung nur dezent, immer mit reduzierter Variante.
- `frontend-design` will „mutig neu“, die Marke will „veredeln“. Deshalb nicht installiert.

### 2.7 Empfohlene endgültige Liste

- **Claude Code (`.claude/skills/`):** `apple-design`, `emil-design-eng`, `luxury-webdesign`, `mobile-native`, `web-design-guidelines`, `whitegloss-live-check`, `token-sparen`, ein zusammengeführter Bewegungs-Skill, `review-animations` (manuell), `prototype` (manuell). Dazu die Konto-Plugins `superpowers` und `caveman`.
- **Konto (Lars, einmalig):** `databricks`, `founder` und das doppelte `hostinger`-Plugin für Panel-Sitzungen deaktivieren.
- **`.claude/settings.json`:** Den Eintrag `impeccable` entweder durch committete Skills ersetzen oder entfernen. Er lädt in der Cloud nicht.
- **Codex (`.agents/skills/`, neu):** nur `luxury-webdesign`, `token-sparen`, `whitegloss-live-check`, `web-design-guidelines` spiegeln. Klein und markenrelevant. Lange Verfahren bleiben in Skills, Regeln in `AGENTS.md`.

---

## 3. Prüfung der Liste vom 12.12.2026

| Nr. | Einstufung | Beleg | Empfehlung |
| --- | --- | --- | --- |
| **1** Zähler widersprüchlich, falsches „Alles erledigt“ | **bestätigt** | „Alles erledigt“ erscheint, sobald keine Auftragsschritte offen sind (`public/app.js:334`). „Heute“ zählt nur Panelchat (`public/app.js:289`, `public/action-center.mjs:126`), nicht WhatsApp (`server/chat.mjs:521` liefert es getrennt) und nicht E-Mails. Die Glocke zählt E-Mail + Chat + WhatsApp + Anfragen + Zahlungen (`public/task-alarms.js:88`). Der Postfach-Zähler startet bei 0 (`public/app.js:190`). Er zeigt „0 · Aktion nötig“, bis die erste Abfrage zurück ist (`public/app.js:194`, `public/panel-refresh.js:5`). „Gelesen“ gilt nur pro Gerät (`public/task-alarms.js:81,107`). **CI-Bild** `start-390-dunkel.png`: Glocke 1, „Heute offen 0“, „Alles erledigt“. | Serverendpunkt `/api/panel/counts` als einzige Quelle. „Heute“ enthält E-Mail „Aktion nötig“, WhatsApp, Chat und Zahlungen. Vor dem Laden „…“ statt 0. Gelesen-Status serverseitig. |
| **2** Benachrichtigungen ungruppiert, Geldeingänge ohne Datum | **teilweise** | Kategoriezeilen gibt es schon (`public/task-alarms.js:97-101`). Danach folgen bis zu 20 Einzelzeilen (`:103-104`). Geldeingänge tragen nur „Geldeingang · Betrag“, **kein Datum** (`:74`). | Nach Tag gruppieren („Heute“, „Gestern“, „Diese Woche“). Geldeingänge als Sammelzeile „5 Geldeingänge · 1.240 €“ mit Datum. Oben nur Handlungsbedarf. |
| **3** Doppelte E-Mails, generische KI-Zeilen | **bestätigt (Ursache im Code)** | Der Dublettenschutz greift nur je Konto + Ordner + UIDVALIDITY + UID (`server/mailbox.mjs:38,143`). Der Message-ID-Hash wird gespeichert, aber nicht zum Zusammenführen genutzt (`:164`). Dieselbe Mail in 2 Konten oder Ordnern erscheint doppelt. Generischer Ersatztext je Kategorie, sobald die KI-Zusammenfassung nicht deutsch ist: „Kundenanfrage zur Prüfung.“ (`server/mailbox-center.mjs:129`). Das Ausmaß in Live-Daten ist **nicht verifiziert**. | In Listen nach `message_id_hash` gruppieren. Nichts löschen, nur zusammen anzeigen. KI-Grund immer deutsch und konkret: Absender, Wunsch, Frist. Priorität je Eintrag. |
| **4** Papierkorb zeigt aktive Aufträge, kein Wiederherstellen | **teilweise** | Die Logik stimmt: Der Papierkorb enthält nur Aufträge mit `trash.deletedAt` (`src/worker.mjs:93`, `src/order-trash.mjs:3`). Aber die Liste nutzt die normale Auftragstabelle (`public/app.js:372` → `:160`). Sie zeigt den Originalstatus („Bezahlt“, „In Arbeit“) und den „Nächsten Schritt“. Es fehlen Löschdatum und Wiederherstellen-Knopf. Wiederherstellen gibt es nur im Detail (`:373`). Endgültiges Löschen gibt es bewusst nicht (`docs/Auftraege-Papierkorb.md:5-6`). Ob die 25 Einträge wirklich gelöscht waren: **nicht verifiziert**. | Eigene Papierkorb-Tabelle: gelöscht am, Grund, Status vor dem Löschen (ausgegraut), Knopf „Wiederherstellen“. Endgültiges Löschen nur, wenn Lars das rechtlich will (Aufbewahrungspflicht). |
| **5** Kaputte Tabs, Inhalt scrollt nicht | **5a bestätigt mit Ursache; 5b teilweise** | **5a:** Die Website-Reiter nutzen `data-tab` (`public/website.js:92`). Der globale Klick-Handler fängt **jedes** `[data-tab]` ab (`public/app.js:656`). Er ruft `render()` auf (`:696`, `:227`). Das baut die Website neu auf (`:235`), mit Startreiter `leistungen` (`public/website.js:64`). Folge: „Seiten“, „Medien“, „Kontakt“ und „SEO“ springen sofort zurück. Der Unit-Test prüft das Modul isoliert (`tests/website-publication-ui.test.mjs:210`). Kein Browser-Test klickt diese Reiter. **5b:** Ein Tabwechsel fokussiert nur den Reiterknopf (`public/app.js:696`). Er scrollt nicht zum Inhalt. Auf dem Handy liegt der Inhalt unter Anfrage und Chat (`auftrag-390-dunkel.png`). | `[data-tab]` im globalen Handler auf `#order-tabs` begrenzen oder umbenennen (`data-order-tab`). Browser-Test, der jeden Website-Reiter klickt. Nach Tabwechsel `scrollIntoView` aufs Panel. |
| **6** Kalender bietet nur 1 Auftrag | **teilweise** | Der Planer bietet **alle offenen** Aufträge an (`public/day-planner.js:85`). Er blendet Storniert, Abgelehnt, Abgelaufen, Bezahlt und Erledigt aus (`:7`). „Nur 1“ lag also vermutlich an den Daten. **Nicht verifiziert.** Eine **Konfliktwarnung fehlt** im Planer. Kalender fehlt in der unteren Leiste (`public/app.js:236`). Er hat einen „Zurück“-Knopf, obwohl er ein Hauptbereich ist (`kalender-390-dunkel.png`). | Konfliktwarnung beim Speichern: gleicher Zeitraum, nur Hinweis, kein Blocker. Kalender in die untere Leiste (Entscheidung 2). Auswahlfeld mit Suche und Status. |
| **7** Riskante Vorbelegung | **teilweise** | `pricesReviewed` startet neu mit `false` (`src/assessment.mjs:44`). Jede Änderung setzt es zurück (`public/pricing.js:13`). **Aber** die Vor-Ort-App speichert automatisch `pricesReviewed:true` (`public/vor-ort.js:117`). „Alle abhaken“ existiert (`public/protocol-form.js:26,53`). Es lässt Warnleuchten aus (`:50`). Es hakt aber „Vorschäden mit dem Kunden besprochen“ und „Wertsachen entnommen“ mit ab (`src/catalog.mjs:19`). Das Protokoll ist ein langes Formular mit 5 offenen Abschnitten (`public/protocol-form.js:21-45`), kein Assistent. **Konflikt:** Der offene PR #99 belegt im Rückgabeprotokoll „Keine“ Verschmutzung vor. | „Alle abhaken“ nur für Wasser und Strom. Vorschäden und Wertsachen einzeln. Vor-Ort: Preisprüfung als bewusster Haken. Übergabe als 5-Schritt-Assistent. PR #99-Vorbelegung **nicht** übernehmen (Entscheidung 4). |
| **8** Dubletten, Test-Einträge, technische IDs | **bestätigt** | Kein Dublettenvergleich und kein Zusammenführen im Kundencode (`src/customers.mjs`). Abgleich nur über exakte E-Mail; Telefon nur, wenn keine E-Mail da ist (`:35-45`). **Ohne E-Mail und Telefon entsteht immer ein neuer Kunde** (`:36`). Der Testbereich ist sauber getrennt (`synthetic`). Echte Test-Einträge in Live-Daten: **nicht verifiziert**. | Dublettenvorschläge: normalisierte Telefonnummer, Kennzeichen, Name + Ort. Zusammenführen nur nach Vorschau und Bestätigung, mit Version. Nie automatisch. |
| **9** Mobile Überlagerungen, abgeschnittene Filter | **teilweise** | Die Status-Chips auf „Start“ laufen rechts ohne Hinweis aus dem Bild („Angenommen“ abgeschnitten, `start-390-dunkel.png`). Oben bleiben 6 Symbolknöpfe + Suche (`start-390-dunkel.png`). Auftragsfilter umbrechen vollständig (`auftraege-390-dunkel.png`). Schwebende Knöpfe über Listen: in 10 Bildern nicht gesehen. Ein eigener Browser-Test dazu existiert (`phone-layout--equal-header-buttons--content-clear-of-the-tasks-button`). | Chip-Zeile mit Verlaufskante und Scroll-Hinweis oder umbrechen. Obere Leiste auf dem Handy auf 3 Elemente reduzieren (siehe 5). |
| **10** Suche findet nur Aufträge | **bestätigt (leicht erweitert)** | Die Kopfsuche heißt „Auftragssuche“ (`public/app.js:227`). Sie springt aus fast jeder Ansicht in die Auftragsliste. Sie sucht in WG-Nr., Name, Fahrzeug, Telefon und Kennzeichen (`:138`). Kunden ohne Auftrag, E-Mail, Termine, Mails und Nachrichten findet sie nicht. **Ohne Treffer steht „Noch keine Aufträge“** mit Hinweis auf Website-Anfragen (`:160`, keine Sonderbehandlung in `:388`). Das ist falsch. | Serverseitige globale Suche mit gruppierten Treffern (Kunden, Fahrzeuge/Kennzeichen, Aufträge, Termine, E-Mails). Ehrlich: „Keine Treffer für „…“". |
| **11** Erhalten | **bestätigt vorhanden** | Tagesaktionen oben (`public/app.js:334`). „Aktion nötig“ als Postfach-Reiter (`public/mailbox.js:227`). Angebot, Protokolle, Rechnung und Dateien als Reiter am Auftrag (`auftrag-1440-dunkel.png`). Preis- und Mischrechner im Menü. 160 Regeln mit `min-height:44px`. Ungelesen-Punkt in der Mailliste (`email-390-dunkel.png`). | In jeder Etappe als **Nicht-verändern-Liste** führen. |

---

## 4. Eigene Verbesserungen (nach Wirkung für Lars)

Aufwand: **S** < 1 Tag, **M** 1–3 Tage, **L** > 3 Tage.

### Richtigkeit

1. **Eine Zählerquelle** (siehe Punkt 1).
   - **Beleg:** `public/task-alarms.js:88` gegen `public/app.js:289/334`.
   - **Lösung:** `/api/panel/counts` plus ein Client-Store. Alle Anzeigen lesen nur dort.
   - **Aufwand/Risiko:** M / mittel. Viele Stellen, aber reine Leseänderung.
   - **Erfolg messen:** Browser-Test: Glocke = Summe der Heute-Gruppen = Leisten-Abzeichen = Tab-Titel, mit gemischten synthetischen Daten.
2. **Website-Reiter-Fehler** (siehe Punkt 5a).
   - **Beleg:** `public/app.js:696`.
   - **Lösung:** Handler auf `closest('#order-tabs [data-tab]')` begrenzen.
   - **Aufwand/Risiko:** S / niedrig.
   - **Erfolg messen:** Neuer Browser-Test klickt alle 5 Website-Reiter. Jeder Reiter bleibt aktiv.
3. **Paketanzeige im Auftragskopf.**
   - **Beleg:** Der Kopf zeigt das Paket nur aus der Anfrage (`public/app.js:568`). Nach angenommenem Angebot steht dort trotzdem „Paket noch offen“ (`auftrag-1440-dunkel.png`: „436,25 € · Angebot angenommen“).
   - **Lösung:** Erst Angebotszeile, dann Anfrage, dann „Paket offen“.
   - **Aufwand/Risiko:** S / niedrig.
   - **Erfolg messen:** UI-Test mit angenommenem Angebot ohne `source.package`.
4. **Ehrliche Suche ohne Treffer** (siehe Punkt 10).
   - **Beleg:** `public/app.js:160`.
   - **Aufwand:** S.
   - **Erfolg messen:** UI-Test: Suche „xyz“ zeigt „Keine Treffer“.
5. **Papierkorb-Liste** (siehe Punkt 4).
   - **Aufwand/Risiko:** S / niedrig.
   - **Erfolg messen:** UI-Test: Liste zeigt Löschdatum und einen Wiederherstellen-Knopf je Zeile.
6. **Gelesen-Status serverseitig.**
   - **Beleg:** `localStorage` je Gerät (`public/task-alarms.js:81,107`). Mac und iPhone zeigen sonst verschiedene Zahlen.
   - **Aufwand:** M.
   - **Erfolg messen:** Gleiche Zahl auf 2 Browser-Kontexten im Test.
7. **Status-Liste doppelt.**
   - **Beleg:** `src/domain.mjs:6` und `public/app.js:75-76`.
   - **Lösung:** eine Quelle, an den Client kopiert wie `catalog.mjs` (`scripts/build.mjs:20`).
   - **Aufwand/Risiko:** S / niedrig.

### Benutzerfreundlichkeit

8. **Mobile Kopfleiste entlasten.**
   - **Beleg:** 6 Symbolknöpfe + Suche (`start-390-dunkel.png`). Tag/Nacht und Mikrofon belegen Top-Plätze.
   - **Lösung:** Oben nur Titel plus 3 Knöpfe: Lupe, Glocke, „+“. Das „+“-Blatt enthält Neue Anfrage, Termin, Aufgabe, Beleg scannen und Mira fragen. Diktat und Tag/Nacht wandern in die Einstellungen.
   - **Aufwand/Risiko:** M / mittel (Browser-Tests prüfen Kopfmaße).
   - **Erfolg messen:** Kopf ≤ 56 px, ≤ 3 Bedienelemente.
9. **Kalender in die Leiste** (Entscheidung 2).
   - **Aufwand:** S.
   - **Erfolg messen:** Termin anlegen in ≤ 2 Tippern ab Start.
10. **Globale Suche** (siehe Punkt 10).
    - **Aufwand/Risiko:** L / mittel (neuer Endpunkt, Datenschutz: nur Betreiber).
    - **Erfolg messen:** Treffer für Kennzeichen, Kunde, Termin und E-Mail-Betreff in einem Feld.
11. **Übergabe als Schritt-Assistent** (siehe Punkt 7).
    - **Beleg:** `public/protocol-form.js:21-45`.
    - **Lösung:** 5 Schritte mit Fortschritt. Nur der aktuelle Schritt ist offen. Der Entwurf bleibt bei Netzabbruch erhalten.
    - **Aufwand/Risiko:** L / mittel.
    - **Erfolg messen:** Kein Abschluss ohne Pflichtschritte. Kein Datenverlust beim Neuladen.
12. **Startseite auf dem Desktop nutzen.**
    - **Beleg:** Die halbe Fläche bleibt leer (`start-1366-dunkel.png`). Status-Chips zeigen lauter Nullen.
    - **Lösung:** Rechts „Termine heute/morgen“ und „Zuletzt eingegangen“. Chips mit 0 ausblenden.
    - **Aufwand:** M.
13. **Auftragsreiter auf dem Handy lesbar.**
    - **Beleg:** Reiterschrift 10–11 px (`public/style.css:240-249`). Insgesamt 172 Schriftgrößen-Regeln ≤ 11 px.
    - **Lösung:** Mindestens 12 px, Reiter ≥ 44 px hoch.
    - **Aufwand:** S.
14. **Nach Tabwechsel zum Inhalt scrollen** (siehe Punkt 5b).
    - **Aufwand:** S.

### Design

15. **Ein Design-System statt Schichten.**
    - **Beleg:** 17 Stylesheets im Panel (`public/index.html`). 440 KB CSS. 234× `!important`. 82 Schriftgrößen, 35 Radien, 69 Schatten, 22 z-Index-Werte, über 25 Breakpoints.
    - **Lösung:** siehe Abschnitt 5. Alt-Regeln schrittweise löschen.
    - **Aufwand/Risiko:** L / hoch (optische Regressionen).
    - **Erfolg messen:** ≤ 8 Schriftgrößen, ≤ 3 Radien, ≤ 2 Schatten, `!important` ≤ 20, CI-Bilder vorher/nachher.
16. **Chrome-Effekt zurückholen, dosiert.**
    - **Beleg:** Im Panel abgeschaltet (`public/tokens.css:30-31`, `--button-sheen:none`, `--card-sheen:none`). Die Website nutzt ihn (Live: `.text-chrome` und `.wgt .chrome` mit `background-clip:text`, `--chrome-gradient`).
    - **Aufwand/Risiko:** M / niedrig.
17. **Logo.**
    - **Beleg:** Die Logo-Datei `public/wg-logo-wordmark.png` zeigt „NO COMPROMISE**S**. ONLY RESULTS.“ (Plural). Die Website schreibt „No Compromise. Only Results.“ (Live). Das Logo hat einen eingebackenen dunklen Hintergrund. Es liegt zusätzlich auf `background:#000` (`public/surface.css:1347`). Im Hellmodus ist es deshalb eine schwarze Kachel (`start-1366-hell.png`).
    - **Lösung:** Lars liefert das Logo mit Singular-Slogan als SVG oder transparentes PNG (Entscheidung 1). **Nicht selbst nachzeichnen.**
18. **Hellmodus markentreu.**
    - **Beleg:** Blau und Violett (`public/tokens.css:42,64`: `--luminous-cobalt:#2563eb`, `--luminous-violet:#7c3aed`). Sichtbar als blaue Mira- und Mikro-Knöpfe (`start-1366-hell.png`).
    - **Lösung:** Tinte/Graphit statt Blau.
    - **Aufwand:** S.
19. **Token-Namen bereinigen.**
    - **Beleg:** `--luminous-cobalt` ist im Dunkelmodus beige, `--gold` ist grau (`public/tokens.css:18,23`). `--subtle` ist definiert (`:22`), aber nirgends genutzt.
    - **Lösung:** semantische Namen (`--text-2`, `--accent-chrome`).
    - **Aufwand:** M (Suchen/Ersetzen über 23 Dateien).
20. **Fokus auf Eingabefeldern.**
    - **Beleg:** Nur ein 1-px-Randwechsel, `outline:none` (`public/surface.css:1240`).
    - **Lösung:** 2-px-Chrome-Ring wie die Website (`:focus-visible{outline:2px solid var(--chrome-solid);outline-offset:2px}`).
    - **Aufwand:** S.

### Technik

21. **Ladezeit.**
    - **Beleg:** `scripts/build.mjs:16` kopiert `public/` ungebündelt. Ab `app.js` laden statisch 89 Module mit ~1,14 MB. Dazu 17 CSS-Dateien mit ~400 KB (gzip ~76 KB). Statische Dateien gehen mit `no-store` raus (`server/storage.mjs:26`).
    - **Lösung:**
      1. PR #96 (ETag) prüfen und übernehmen.
      2. `esbuild` (schon `devDependency`) für JS-Bündel und CSS-Zusammenfassung mit Minify nutzen.
      3. Selten genutzte Bereiche (Buchhaltung, Cloud, Website) per `import()` nachladen.
    - **Aufwand/Risiko:** M / mittel.
    - **Erfolg messen:** Übertragene Bytes beim zweiten Aufruf < 50 KB. LCP am Handy-Profil im CI messen.
22. **`app.js` aufteilen** (Roadmap V9).
    - **Beleg:** 204 KB in 1042 Zeilen, 106 Zeilen > 400 Zeichen. Ein globaler Klick-Handler für alles (`public/app.js:656`). Er hat Fehler 5a verursacht.
    - **Lösung:** pro Bereich ein Modul mit eigenem Handler am eigenen Wurzelelement.
    - **Aufwand/Risiko:** L / hoch. Nur schrittweise, nach Etappe 1–3.
23. **Stilles Scheitern.**
    - **Beleg:** 29× `catch(()=>{})`, `catch(()=>null)` oder `catch{}` im Frontend. Beispiel: `public/mailbox.js:168`, die Zähleraktualisierung schweigt bei Fehler.
    - **Lösung:** zentrale Fehleranzeige „Daten konnten nicht geladen werden · Erneut versuchen“.
    - **Aufwand:** M.
24. **Bilder ohne Maße.**
    - **Beleg:** 26 von 28 `<img>`-Vorlagen ohne `width`/`height` (Regel aus `web-design-guidelines`). Verursacht Layoutspringen.
    - **Aufwand:** S.
25. **Doku-Abweichung.**
    - **Beleg:** Roadmap V10 sagt „alle vier Sekunden“. Der Code prüft alle 15 s (`public/panel-refresh.js:4,30`).
    - **Aufwand:** S. Doku korrigieren.

**Schon gut (Technik)**

- Strenge Header live: CSP `script-src 'self'`, HSTS, `X-Frame-Options: DENY`, `no-referrer`.
- Keine Inline-Styles im JS (0 Treffer). Das ist CSP-konform.
- 1.530 `esc()`-Aufrufe bei 224 `innerHTML`-Zuweisungen.
- Mikrofon nur auf Betreiberseiten erlaubt (`server/application.mjs:259`).
- Das Android-Test-APK ist nur mit Anmeldung abrufbar (Live: 401).

---

## 5. Design-Konzept

**Leitbild:** „Dark Edition“ der Website, aber als Werkzeug.
Ruhig, dunkel, viel Luft, Chrome nur als Akzent auf Titeln, großen Zahlen und Fokus.
**Kein Neuentwurf.** Die vorhandenen Farben bleiben die Basis.

### 5.1 Tokens (eine Datei: `public/tokens.css`)

**Farben, dunkel** (bestehend, nur umbenannt)

| Token | Wert | Verwendung |
| --- | --- | --- |
| `--bg` | `#090a0e` | Seitengrund |
| `--surface` | `#101114` | Karten |
| `--elevated` | `#17181c` | Blätter, Popover |
| `--line` | `rgba(243,240,232,.12)` | Haarlinien |
| `--text-1` | `#f3f0e8` | Text (17,4 : 1 auf `--bg`) |
| `--text-2` | `#a6a198` | Nebentext (7,7 : 1) |
| `--good` / `--warn` / `--danger` | `#6fc3a0` / `#e0b45c` / `#ef8a84` | Status |

**Chrome** (Werte von der Website übernommen, Live-CSS)

| Token | Wert | Verwendung |
| --- | --- | --- |
| `--chrome-text` | `linear-gradient(180deg,#fff 0%,#e9ecf0 38%,#b9c2cd 62%,#f1f3f6 100%)` | **nur** H1-Seitentitel, KPI-Zahlen, Preise |
| `--chrome-solid` | `#f3f0e8` | Fokusring, aktiver Reiter |
| `--chrome-line` | `linear-gradient(90deg,#fff0 0%,#bfcee0 32%,#91a8c2 68%,#fff0 100%)` | Abschnittstrenner |

Fallback ohne `background-clip:text`: einfarbig `--text-1`.

**Hellmodus**

- Platin statt Blau: Akzent `#242931`, Linien `rgba(20,23,27,.12)`.
- Chrome-Text als dunkler Graphit-Verlauf: `#14171b` → `#4d5664`.

### 5.2 Typografie

- **Schriften:** „WG Display“ für Titel und Zahlen, Barlow für die Oberfläche. Beide liegen schon im Panel (`public/tokens.css:4-8`).
- **Skala (6 Stufen):** 12 / 14 / 16 / 20 / 28 / 40 px. Auf dem Handy höchstens 28 px für H1.
- **Untergrenze 12 px.** Labels in Großbuchstaben: 12 px, Laufweite `+0.08em`.
- **Geldbeträge und Zahlen:** `font-variant-numeric: tabular-nums` (schon 56× im Einsatz).

### 5.3 Abstände, Radien, Schatten, Ebenen

- **Abstände:** 4er-Raster: 4, 8, 12, 16, 24, 32, 48.
- **Radien:** nur `--radius-s` 4 px, `-m` 6 px und `-l` 8 px (schon definiert, `public/tokens.css:32`).
- **Schatten:** nur `--shadow-1` und `--shadow-2`.
- **z-Index als benannte Ebenen:** Inhalt 0, Sticky 10, Leiste 20, Kopf 30, Popover 40, Blatt 50, Dialog 60, Toast 70.

### 5.4 Bewegung

- **Dauer:** 120 ms (Rückmeldung), 200 ms (Wechsel), 320 ms (Blätter).
- **Kurve:** `cubic-bezier(.22,1,.36,1)`. Das ist die `--ease-out-quart` der Website.
- **Nur `transform` und `opacity`.** Bei `prefers-reduced-motion` nur Überblenden.
- **Skelett-Platzhalter** für Listen und Kennzahlen statt springender Nullen.

### 5.5 Zustände (jede Ansicht)

| Zustand | Darstellung |
| --- | --- |
| **Laden** | Skelett, kein „0“ |
| **Leer** | Ehrlicher Satz plus eine Aktion |
| **Fehler** | Was fehlt, „Erneut versuchen“, kein stilles Scheitern |
| **Erfolg** | Toast 4 s mit „Rückgängig“, wo möglich |
| **Deaktiviert** | `aria-disabled`, Deckkraft 0,5, Grund im Tooltip |

### 5.6 Handy

- **Untere Leiste (5 Plätze):** Start · Kalender · Aufträge · Postfach · Mehr (Entscheidung 2).
- **Kopf:** Titel links, rechts 3 Knöpfe (Lupe, Glocke, „+“), höchstens 56 px.
- **„+“-Blatt:** Neue Anfrage, Termin, Aufgabe, Beleg scannen, Mira fragen. Keine reine Gestensteuerung.
- **Tippziele:** mindestens 44 × 44 px. Schrift mindestens 12 px.
- **Chip-Zeilen:** umbrechen oder Verlaufskante am Rand.

### 5.7 Desktop

- **Seitenleiste:** 240 px, Logo (transparent) oben, Gruppen wie heute.
- **Inhalt:** höchstens 1200 px breit, 12-Spalten-Raster.
- **Start:** links „Heute“ (8 Spalten), rechts „Termine heute/morgen“ und „Büro-Radar“ (4 Spalten).
- **Tastatur:** `/` fokussiert die Suche (existiert schon, `public/app.js:246`), sichtbarer 2-px-Fokusring.

---

## 6. Umsetzungsplan in Etappen

**Grundregeln für jede Etappe**

- Eigener Branch und eigener PR.
- **Kein Merge ohne Lars' „Live gehen“.** Merge auf `main` veröffentlicht automatisch.
- Nur synthetische Daten im Testbereich.
- **Rückweg:** PR zurücknehmen (Revert-Commit). Datenbank-Änderungen nur additiv: neue Spalten oder Tabellen, nichts löschen.

| Etappe | Ziel | Bereiche | Abnahme (messbar) |
| --- | --- | --- | --- |
| **0 Basis** | Ausgangslage sichern | PR-Lage, CI | PR #96 (ETag) entschieden. Browser-Tests für Website-Reiter und Zählergleichheit geschrieben; sie scheitern heute (rot = Beweis). CI-Bilder vom Stand `748a220` als Referenz. |
| **1 Eine Wahrheit** | Zahlen stimmen überall | Start, Glocke, Leiste, Postfach, Tab-Titel | Browser-Test: alle Zähler gleich. Nie „0“ vor dem Laden. „Alles erledigt“ nur bei 0 in allen Quellen. jsdom-Tests für den Zähler-Store. |
| **2 Fehler beheben** | Vertrauen | Website-Reiter, Suche ohne Treffer, Papierkorb-Liste, Paket im Kopf, Tab-Scroll | Je ein Test pro Fehler, vorher rot, nachher grün. CI-Bilder 390/1440, hell und dunkel. |
| **3 Sicherheit im Ablauf** | Nichts Haftungsrelevantes vorbelegt | Protokoll, Vor-Ort, Preisprüfung | „Alle abhaken“ nur Routine. Schritt-Assistent mit Pflichtschritten. Entwurf übersteht Neuladen. Test: kein Abschluss ohne Unterschrift oder Begründung. |
| **4 Navigation & Suche** | Jede Hauptaktion in ≤ 3 Tippern | Leiste, Kopf, Suche | Tipp-Zählung pro Hauptaktion dokumentiert. Globale Suche: Treffer in 5 Gruppen, „Keine Treffer“ ehrlich. Kopf ≤ 56 px. |
| **5 Design-System** | Ein Look | `tokens.css`, alle CSS | Metriken: ≤ 8 Schriftgrößen, ≤ 3 Radien, ≤ 2 Schatten, `!important` ≤ 20. Kontrast AA für alle Text-Tokens. Chrome nur auf Titeln, Zahlen und Fokus. CI-Bilder aller Bereiche hell und dunkel. Logo nur mit Lars' Datei. |
| **6 Postfach & Benachrichtigungen** | Wichtiges sichtbar | Glocke, Mailliste | Dubletten per Message-ID gruppiert (Test mit derselben Mail in 2 Konten). Geldeingänge mit Datum und als Sammelzeile. KI-Grund nie generisch (Test). |
| **7 Kunden-Datenqualität** | Saubere Kundenakte | Kunden | Dublettenvorschläge per Telefon, Kennzeichen und Name + Ort. Zusammenführen mit Vorschau und Version. Nichts automatisch. |
| **8 Ladezeit** | Schnell auf dem Handy | Build, Server | Zweiter Aufruf < 50 KB. Erster Aufruf mindestens 50 % weniger Bytes als heute (Messung im CI). Keine Funktionsänderung (alle Tests grün). |
| **9 Modularisierung** | Wartbar | `app.js` | Kein globaler `[data-*]`-Handler mehr ohne Bereichsgrenze. `app.js` < 80 KB. Alle Tests grün. |

**Warum diese Reihenfolge**

- Erst Zahlen und Fehler: das größte Vertrauensproblem, kleine Eingriffe.
- Dann Abläufe mit Haftungsrisiko.
- Dann Bedienung, dann Optik.
- Der große Design-Umbau kommt erst, wenn Tests die Logik absichern.
- Die Modularisierung ganz am Ende: sie hat das höchste Regressionsrisiko.

---

## 7. Risiken und offene Punkte

**Nicht prüfbar in diesem Lauf**

- Echte Live-Daten: Anzahl der Dubletten, die 25 Papierkorb-Einträge, Test-Einträge.
- Klickpfade im echten Browser, die kein CI-Test ansteuert. Fehler 5a ist **per Code** belegt, nicht per Bild.
- `/context` und `/usage` (siehe 2.5).
- Der Quellcode der Website (anderes Repo). Gelesen wurde nur das Live-HTML/CSS.

**Offene PRs, die dieselben Bereiche berühren**

| PR | Status | Berührt | Konflikt |
| --- | --- | --- | --- |
| #99 | Entwurf | `public/app.js`, `public/tokens.css`, `public/surface.css`, `public/protocol-form.js`, Kundenportal | **Ja:** Tokens und Design. Belegt „Keine“ Verschmutzung vor; widerspricht Punkt 7. |
| #98 | offen | `public/app.js`, Systemstatus | Kopfzeile und Seitenleiste (Sandbox-Schalter) |
| #96 | offen | `server/storage.mjs`, `server/application.mjs` | Voraussetzung für Etappe 8 |
| #94 | offen | `public/mailbox.js`, `server/mailbox*.mjs`, `public/communication.css` | Postfach-Zähler; Etappe 1 und 6 |
| #82 | Entwurf, seit 10.12. still | `public/app.js`, viele Browser-Tests | Hohe Konfliktgefahr. Vorher schließen oder neu aufsetzen. |
| #97, #70, #65, #2, #1 | offen/Entwurf | Server, Android, n8n, Archiv | kein direkter UI-Konflikt |

**Risiken**

- **Auto-Release:** Ein versehentlicher Merge geht sofort live. → Jede Etappe ausdrücklich „nicht mergen“ kennzeichnen.
- **Optische Regressionen beim Design-System.** → CI-Bild-Vergleich je Etappe.
- **`AGENTS.md` verbietet lokale Browserprüfung.** Jede optische Abnahme hängt am GitHub-Runner. → Mehr CI-Bilder gezielt erzeugen.
- **Datensicherung extern ungeprüft** (Roadmap V13). → Vor Etappe 6 und 7 (Datenänderungen) klären.
- **Bekannter Testfehler als Root:** `tests/deploy-installer.test.mjs:76`. Er maskiert keinen anderen Fehler, muss aber bei jeder Meldung erklärt werden.

---

## 8. Entscheidungen für Lars (höchstens 5)

1. **Logo und Slogan.**
   - Die Logo-Datei zeigt „NO COMPROMISES.“ (Plural). Die Website schreibt „No Compromise.“.
   - **Empfehlung:** Lars liefert das Logo mit „No Compromise. Only Results.“ als SVG oder transparentes PNG.
   - **Alternative:** Logo bleibt. Dann bleibt der Widerspruch zur Markenregel, und der Hellmodus zeigt weiter eine schwarze Kachel.
2. **Untere Handy-Leiste.**
   - **Empfehlung:** Start · Kalender · Aufträge · Postfach (E-Mail + Nachrichten mit Umschalter) · Mehr.
   - **Alternative A:** E-Mail und Nachrichten getrennt, Kalender bleibt unter „Mehr“ (2 Tipper).
   - **Alternative B:** 6 Plätze. Dann bleiben auf 390 px nur je 65 px Breite. Die Beschriftungen werden zu eng.
3. **Was zählt als „Heute“?**
   - **Empfehlung:** Auftragsschritte, E-Mails „Aktion nötig“, ungelesene WhatsApp- und Chat-Nachrichten, offene Zahlungen. Dann kann „Alles erledigt“ wieder stimmen.
   - **Alternative:** nur Aufträge in „Heute“. Dann muss „Alles erledigt“ umbenannt werden („Keine Auftragsschritte offen“).
4. **Übergabeprotokoll.**
   - **Empfehlung:** Schritt-Assistent. Keine Vorbelegung bei Zustand oder Verschmutzung. Vorschäden und Wertsachen einzeln bestätigen. Die Vorbelegung aus PR #99 nicht übernehmen.
   - **Alternative:** langes Formular behalten, nur „Alle abhaken“ einschränken. Schneller, aber Fehler bleiben leichter möglich.
5. **Welche Website-Schicht ist die Referenz?**
   - Die Website enthält mehrere Design-Schichten: Barlow/WG Display, Cormorant Garamond, Geist. Dazu 2 Chrome-Varianten: kühl `#f4f6fa → #8ca4bf` und warm `#f3f0e8/#bcb8b0`.
   - **Empfehlung:** warme Dark Edition (wie das Panel heute) plus neutraler Chrome-Verlauf `--chrome` nur für Titel und Zahlen.
   - **Alternative:** kühler blauer Chrome. Wirkt technischer, passt aber weniger zum warmen Weiß des Panels.

---

## 9. Gerüst für den Master-Prompt

### 9.1 Gliederung

1. **Ziel und Umfang:** genau eine Etappe aus Abschnitt 6 pro Lauf.
2. **Pflichtlektüre:** `AGENTS.md`, diese Datei, betroffene Dateien (mit Zeilen aus Abschnitt 3 und 4), offene PRs aus Abschnitt 7.
3. **Nicht verändern:** Liste aus Punkt 11, Serverlogik für Versionen, Trigger, Versand und Rechnungen.
4. **Arbeitsschritte:**
   1. Rote Tests schreiben.
   2. Kleinste Änderung.
   3. Tests grün.
   4. CI-Bilder anfordern.
5. **Abnahme:** die messbaren Kriterien der Etappe, wörtlich übernommen.
6. **Bericht:** implementiert, getestet, veröffentlicht und live geprüft **getrennt** (wie `AGENTS.md`).

### 9.2 Feste Regeln

1. **Keine Halluzinationen.** Jede Aussage mit Datei:Zeile, Testausgabe oder CI-Bild. Sonst „nicht verifiziert“.
2. **Kein Server lokal.** Browserprüfung nur über den GitHub-Runner (`npm run test:browser` im CI). Bilder aus dem Artefakt `panel-browser-evidence`.
3. **Keine echten Kundendaten.** Nur der Testbereich (`synthetic`). Keine Mails, Rechnungen oder Statusänderungen live.
4. **Kein Merge, kein Release** ohne Lars' wörtliches „Live gehen“. Merge auf `main` = automatische Veröffentlichung.
5. **Marke:** Slogan exakt „No Compromise. Only Results.“. Nur Lars' Logo-Dateien. Nichts nachzeichnen. Dunkel und Chrome veredeln, nicht ersetzen.
6. **Design-Tokens nur aus `public/tokens.css`.** Keine neuen Hex-Werte, kein neues `!important`, keine Schrift unter 12 px.
7. **Jede Bewegung** nur über `transform`/`opacity` und mit `prefers-reduced-motion`.
8. **Jede Liste** hat Laden-, Leer- und Fehlerzustand. Zähler zeigen vor dem Laden „…“, nie „0“.
9. **Keine neuen globalen `[data-*]`-Klick-Handler** ohne Bereichsgrenze.
10. **Kleinste Änderung, die das Problem löst.** Keine Nebenbaustellen. Konflikte mit offenen PRs vorher nennen.
11. **Prüfungen vor jedem Commit:** `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `node --check dist/server/index.js`. Der bekannte Root-Fehler in `tests/deploy-installer.test.mjs:76` wird benannt, nicht ignoriert.
12. **Skills:** `luxury-webdesign` → `web-design-guidelines` → `apple-design`/`emil-design-eng` → `mobile-native` (Rangfolge aus 2.6).

---

## Anhang: Screenshots (synthetisch, CI-Lauf 49689930781, Commit `748a220`)

| Datei | Zeigt |
| --- | --- |
| [start-390-dunkel.png](screenshots-2026-12-20/start-390-dunkel.png) | Glocke 1, „Heute offen 0“, „Alles erledigt“; Chips rechts abgeschnitten; 6 Kopfknöpfe |
| [start-1366-dunkel.png](screenshots-2026-12-20/start-1366-dunkel.png) | Desktop-Start mit viel Leerfläche, Logo-Kachel |
| [start-1366-hell.png](screenshots-2026-12-20/start-1366-hell.png) | Hellmodus: schwarze Logo-Kachel, blaue Mira- und Mikro-Knöpfe |
| [auftrag-390-dunkel.png](screenshots-2026-12-20/auftrag-390-dunkel.png) | Auftragsreiter in kleiner Schrift, Inhalt unter Anfrage und Chat |
| [auftrag-1440-dunkel.png](screenshots-2026-12-20/auftrag-1440-dunkel.png) | „Paket noch offen“ trotz angenommenem Angebot; uneinheitliche Einrückung |
| [menue-390-dunkel.png](screenshots-2026-12-20/menue-390-dunkel.png) | „Mehr“-Blatt; Kalender nur hier |
| [auftraege-390-dunkel.png](screenshots-2026-12-20/auftraege-390-dunkel.png) | Filter umbrechen sauber; Leerzustand |
| [email-390-dunkel.png](screenshots-2026-12-20/email-390-dunkel.png) | Smart-Reiter, Ungelesen-Punkt |
| [kalender-390-dunkel.png](screenshots-2026-12-20/kalender-390-dunkel.png) | „Zurück“ auf Hauptbereich, „+ Termin“ |
| [finanzen-1440-dunkel.png](screenshots-2026-12-20/finanzen-1440-dunkel.png) | Ruhige, gute Finanzübersicht (Vorbild für andere Bereiche) |
