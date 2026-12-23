# Etappenstand „Webseite vorne, Panel als Zentrale“

Gemeinsamer Stand für Claude, Codex und Muse. Neueste Einträge oben.

## Entscheidungen von Lars

| Datum | Entscheidung | Quelle |
| --- | --- | --- |
| 22.12.2026 | Lars: „Ja erledigen dann live … V10-Gate öffnen, Preise 169/379/899/349“. Panel-Stapel #104 bis #123 gemergt und veröffentlicht (`f1620d9`). Danach dieser Schritt: V10-Gate offen, Bereich „Webseite & Preise“ standardmäßig an (Notschalter `PANEL_DATENKERN_ENABLED=false`), alle Panel-Preise und die Abholregel wie auf der Webseite | Lars |
| 21.12.2026 | Webseite = Verkaufstheke, Panel = Zentrale und einzige Datenquelle | Master-Prompt „Panel-Zentrale“ |
| 21.12.2026 | Preise V10 (siehe [Faktenblatt](faktenblatt.md)) | Master-Prompt |
| 21.12.2026 | Änderungen nur über Entwurf → Vorschau → Veröffentlichen | Master-Prompt |
| 21.12.2026 | Alter Webseiten-Bearbeitungsbereich erst nach Gleichwertigkeit + Export entfernen, eigener PR | Master-Prompt |
| 21.12.2026 | Nur Draft-PRs. Livegang erst nach „Live gehen“ | Master-Prompt |
| 21.12.2026 | Panel-Design: warme Dark Edition, Chrome neutral, Handy-Leiste Start · Kalender · Aufträge · Postfach · Mehr | Master-Prompt |
| 21.12.2026 | Kleinwagen-Faktor 1,00 | Antwort F2 |
| 21.12.2026 | Geruch 3 Stufen: leicht 0 €, deutlich 50 €, stark 99 € | Antwort F3 |
| 21.12.2026 | Dachhimmel-Zuordnung legt Claude fest, Preise im Panel änderbar | Antwort F4 |
| 21.12.2026 | Mindestwert 200 € gilt für kostenlose Abholung | Antwort F5 |
| 21.12.2026 | Innenreinigung einzeln entfällt vorerst; Preis nur nach Zustand und Wunsch | Antwort F6 |
| 21.12.2026 | Chrome-Schrift: Live-Stand gilt (aus) | Antwort F9 |
| 21.12.2026 | PR #123 bleibt bei 149/349 €, bis V10 als Ganzes live geht | Antwort F1 A (über Muse) |
| 21.12.2026 | Leasing-Paket „ab 349 €“ bleibt, technisch von Signature entkoppelt, später im Panel bearbeitbar | Antwort F7 (über Muse) |
| 21.12.2026 | Polymer +30 € nur Classic und Signature; Schutzwechsel = nur Differenz; Beträge im Panel änderbar | Antwort F8 (über Muse) |
| 21.12.2026 | Plan-Dateien nachgereicht, eingearbeitet (nicht ins öffentliche Repo kopiert) | F10 (über Muse) |
| 21.12.2026 | Logo-PNG aus Panel-PR #102 verbindlich; geprüft: Singular, transparent | Antwort F11 (über Muse) |
| 21.12.2026 | Studio-Bestand nur exportieren und sichern, nichts ändern | Antwort F12 (über Muse) |
| 21.12.2026 | Hosting-Audit nur lesend, keine Serveränderung, keine Kosten | über Muse |
| 21.12.2026 | Etappe 1 freigegeben: Fundament ohne Sichtwirkung, Draft-PR, kein Merge | über Muse |
| 21.12.2026 | QA PR #104: Öffnungszeiten ohne „außerhalb“, 149/349 € bis V10-Livegang, Entwurf wirkt nie live | QA Muse |
| 21.12.2026 | Gegenprüfung bestätigt: KI nur Entwürfe, Veröffentlichen nur Betreiber, Protokoll fälschungsgeschützt | Antigravity über Muse |
| 21.12.2026 | Etappe 2A autonom als Draft; danach 2B–2E je Draft mit Gegenprüfung. Kleine Entscheidungen selbst dokumentieren, Lars nur Gate | über Muse |
| 21.12.2026 | Rollen: Claude baut, Antigravity prüft gegen, Grok Build parallele Teilaufgaben, Muse steuert. Nie zwei Bauer an denselben Dateien | über Muse |
| 21.12.2026 | D1–D10 (2A) akzeptiert. Etappe 2B als eigener Draft-PR, gestapelt auf #104. Befunde der Gegenprüfung 2A kommen als Korrektur in denselben Stapel | Muse |
| 21.12.2026 | Etappe 2C (API, MCP, Rechte) als eigener Draft-PR, gestapelt auf #105, erst nach grüner CI von #105. KI und Mitarbeiter nur Entwürfe; Veröffentlichen, Löschen und Kundendaten nur mit Lars' Freigabe. Danach Befunde der Antigravity-Gegenprüfung 2A/2B/124 als Korrektur in den Stapel | Muse |
| 21.12.2026 | Etappe 2D (Oberfläche „Webseite & Preise“) als eigener Draft-PR, gestapelt auf #106, erst nach grüner Browser-CI von #106. Noch nicht verdrahten (2E), keine Kundendaten, V10-Gate zu. KI-Schreiben bleibt aus (O12), nur JPEG/PNG (D41) | Muse |
| 21.12.2026 | QA + Gegenprüfung #104–#107 und #124 (Muse statt Antigravity): Kernschutz hält. 7 Befunde als eigene Korrektur-Etappe, Draft gestapelt auf #107, Tests zuerst mit den Gegenproben. 2E noch nicht, Handy-Leiste (O13) nicht anfassen | Muse |
| 21.12.2026 | QA #108 (2K): CI grün, D55–D63 akzeptiert, Befunde 1–7 korrigiert. 2E zuerst nur als Plan (eigener Draft auf #108, keine Verdrahtung) | Muse |
| 21.12.2026 | QA #109 (2E-Plan): abgenommen, D64–D73 akzeptiert. 2E-1 als eigener Draft auf #109: dunkel hinter `PANEL_DATENKERN_ENABLED`, Tests zuerst mit Gegenproben, Rückweg belegen | Muse |
| 21.12.2026 | QA #111 (2E-2): abgenommen, unabhängig gegengeprüft (kein kritischer oder hoher Umgehungsweg). Zuerst 2E-2K als eigener Draft auf #111: Prüfsumme auch in der Engine Pflicht, Freigabe-Prüfung ohne gemischten Stand, Preis-Abweichungen für Extras/Aufschläge/Faktoren, Umsortieren nur bei sicherer kanonischer Reihenfolge. Dazu aus der Gemini-Gegenprüfung #110: Migration löscht nur bekannte Objekte, ehrliche Startmeldung, Startwerte wiederholbar. Erst nach grüner CI 2E-3 auf 2E-2K (Plan §2) | Muse |
| 21.12.2026 | QA #113 (2E-3): abgenommen, sobald auch `browser` grün ist (eingetreten), D102–D110 akzeptiert. 2E-4 (eigene Seite `/webseite-preise`) und danach 2E-5 (Mitarbeiter) je eigener Draft, gestapelt, Tests zuerst mit Gegenproben. Nach 2E-5 stoppen und auf Muse warten | Muse |
| 21.12.2026 | CI von #114 (2E-4) grün, damit 2E-5 (Mitarbeiter) als eigener Draft auf #114. Schalter aus, kein Menüpunkt und keine Handy-Leisten-Änderung (2E-6/O13 = Lars-Gate), V10-Gate zu. Nach 2E-5 Stopp für die Muse-Abnahme | Muse |
| 21.12.2026 | #115 (2E-5) abgenommen, CI grün (Head `1e467d3`). 2E-5K als eigener Draft auf #115: drei niedrige Punkte aus der Gemini-Gegenprüfung (Pfad-Normalisierung, Recht beim Wiedereinschalten, HEAD 405), keine neuen Funktionen. Danach Stopp: 2E-6 (Menüpunkt/Handy-Leiste) ist Lars-Gate mit O13 | Muse |
| 21.12.2026 | 23:10 Lars gibt 2E-6 als Entwurf frei: „Ja, Menüpunkt und Handy-Leiste als Entwurf bauen, nichts live schalten“. Eigener Draft auf #116 (CI grün): Menüpunkt „Webseite & Preise“ nur für den Betreiber und nur mit Schalter, Handy-Leiste nach O13 (Lars 20.12.2026: Start · Kalender · Aufträge · Postfach · Mehr), `canRefreshScreen` mit `role="dialog"`. Schalter aus, V10-Gate zu. Danach Stopp: Etappe 3 erst nach Lars' Entscheidung zu #123/#124 und O11 | Lars / Muse |
| 21.12.2026 | Lars (über Muse): „Tempo, sichtbares Ergebnis“. Etappe 3 (Webseite liest Fassung) und Etappe 4 (Preis-Konfigurator) gebündelt bis zur klickbaren Vorschau, je Repo ein Draft-PR, offene Punkte gesammelt am Ende. Panel-Draft auf #117, Webseite #126 `[Sandbox]` auf #124. Schalter aus, V10-Gate zu, nichts live. |
| 21.12.2026 | 2E-1 fertig. 2E-2 als eigener Draft auf #110: Veröffentlichen-Flow im Panel verdrahten, dunkel hinter `PANEL_DATENKERN_ENABLED` (Standard aus). V10-Gate zu (live 149/349/899 €), Entwurf wirkt nie live, Veröffentlichen nur mit Alt→Neu-Dialog und Prüfsumme, Papierkorb statt Löschen, keine Kundendaten an externe KI, keine Serveränderung. O13 und O1/O2/O7–O12/D41 nicht anfassen | Muse |

## Etappen

Nummerierung gilt nur für dieses Vorhaben. Nicht verwechseln mit „Panel-Optimierung Etappe 0–9“ (`docs/panel-optimierung/`, PR #100–#103).

| Etappe | Stand | PR | Datum |
| --- | --- | --- | --- |
| 0 Audit und Bauplan | **fertig**, Entscheidungen F1–F12 eingetragen, Audits im Nachtrag (Bericht Abschnitt 13) | #104 (Draft) | 21.12.2026 |
| 1 Fundament (Preis-Engine V10, Datenmodell, Skills, Design-Datei) | **fertig, wartet auf Prüfung** ([Abnahmebericht](2026-12-21-etappe-1-abnahme.md)). Datenkern noch nicht live eingebunden. | #104 (Draft, gleicher Branch) | 21.12.2026 |
| 2A Datenkern härten (Entwurf/Freigabe, KI-Schutz, Protokoll, Orte) | **fertig, wartet auf Gegenprüfung** ([Abnahmebericht 2A](2026-12-21-etappe-2a-abnahme.md)). V10-Gate zu. | #104 (Draft, gleicher Branch) | 21.12.2026 |
| 2B Entitäten, Fotos, SEO (Leistungen, Inhalte, FAQ, Öffnungszeiten, Ortsseiten, Mediathek) | **fertig, wartet auf Gegenprüfung** ([Abnahmebericht 2B](2026-12-21-etappe-2b-abnahme.md)). Keine Live-Wirkung, V10-Gate zu. | eigener Draft-PR, Basis #104 (Branch `claude/etappe-2b-entitaeten-fotos-seo`) | 21.12.2026 |
| 2C API, MCP, Rechte | **fertig, wartet auf Gegenprüfung** ([Abnahmebericht 2C](2026-12-21-etappe-2c-abnahme.md)). Module noch nicht verdrahtet (2E), MCP-Schreiben nur nach O12. | eigener Draft-PR, Basis #105 (Branch `claude/etappe-2c-api-mcp-rechte`) | 21.12.2026 |
| 2D Oberfläche „Webseite & Preise“ | **fertig, wartet auf Gegenprüfung** ([Abnahmebericht 2D](2026-12-21-etappe-2d-abnahme.md)). Nicht verdrahtet (2E). Handy-Leiste unverändert (O13). | #107 (Draft), Basis #106 (Branch `claude/etappe-2d-oberflaeche`) | 21.12.2026 |
| 2K Korrekturen aus QA Muse (Öffnungszeiten, Faktenwächter, Paketpreis, Abholort, Wertediff, Bildparser, Fotos) | **abgenommen (Muse)** ([Abnahmebericht 2K](2026-12-21-korrektur-abnahme.md)). Nicht verdrahtet (2E). | #108 (Draft, Basis #107, Branch `claude/etappe-2k-korrekturen`) | 21.12.2026 |
| 2E Verdrahtung | **Plan abgenommen (Muse)** ([Verdrahtungsplan](2026-12-21-etappe-2e-plan.md), [Testspezifikation](2026-12-21-etappe-2e-testspezifikation.md)). Schritte 2E-1 bis 2E-6. | #109 (Draft, Basis #108, Branch `claude/etappe-2e-plan`) | 21.12.2026 |
| 2E-1 Schalter, Schema, Route (Betreiber) | **fertig (Muse)**, CI grün ([Abnahmebericht 2E-1](2026-12-21-etappe-2e-1-abnahme.md)). Dunkel hinter `PANEL_DATENKERN_ENABLED` (Schalter nicht gesetzt). V10-Gate zu. D74–D84. | #110 (Draft, Basis #109, Branch `claude/etappe-2e-1-schalter`) | 21.12.2026 |
| 2E-2 Prüfsumme (Veröffentlichen-Flow) | **abgenommen (Muse)**, CI grün ([Abnahmebericht 2E-2](2026-12-21-etappe-2e-2-abnahme.md)). Veröffentlichen und Rückgängig nur mit Alt→Neu-Dialog und Prüfsumme. Dunkel hinter dem Schalter. V10-Gate zu. D85–D93 (D87 und D91 ersetzt durch D94 und D95). | #111 (Draft, Basis #110, Branch `claude/etappe-2e-2-pruefsumme`) | 21.12.2026 |
| 2E-2K Härtung aus den Gegenprüfungen | **fertig, wartet auf Muse**, CI grün ([Abnahmebericht 2E-2K](2026-12-21-etappe-2e-2k-abnahme.md)). Prüfsumme in der Engine Pflicht, stabile Freigabe-Prüfung, Preis-Abweichungen für Extras/Aufschläge/Faktoren, Migration nur bekannte Objekte, ehrliche Startmeldung. Dunkel hinter dem Schalter. V10-Gate zu. D94–D101. | #112 (Draft, Basis #111, Branch `claude/etappe-2e-2k-haertung`) | 21.12.2026 |
| 2E-3 Bildablage, Sicherung, Ratenbegrenzung | **abgenommen (Muse)**, CI grün ([Abnahmebericht 2E-3](2026-12-21-etappe-2e-3-abnahme.md)). Bilder im privaten Speicher unter eigener Datei-ID, Zuordnung in `dk_media_files` (Schema-Version 2), Sicherung erweitert, Upload-Grenze 26 MB, Grenzen je Stunde. Dunkel hinter dem Schalter. V10-Gate zu. D102–D110. | #113 (Draft, Basis #112, Branch `claude/etappe-2e-3-ablage`) | 21.12.2026 |
| 2E-4 Oberfläche ausliefern (eigene Seite) | **fertig, wartet auf Muse**, CI grün ([Abnahmebericht 2E-4](2026-12-21-etappe-2e-4-abnahme.md)). Eigene Seite `/webseite-preise` nur für den Betreiber, Schalter aus → 404, Kunde → 404. Rolle vom Server, kein Inline-Skript, kein Inline-Stil. Kein Menüpunkt, Handy-Leiste und `public/app.js` unverändert. V10-Gate zu. D111–D118. | #114 (Draft, Basis #113, Branch `claude/etappe-2e-4-oberflaeche`) | 21.12.2026 |
| 2E-5 Mitarbeiter | **abgenommen (Muse)**, CI grün ([Abnahmebericht 2E-5](2026-12-21-etappe-2e-5-abnahme.md)). Recht `datenkern.entwurf` in den Einstellungen (nur mit Schalter an, nie mit Werkstatt), Weg `/api/team-work/datenkern/*` mit `teamAuth`, Einstieg nur auf `/mitarbeiter`. Mitarbeiter legen nur Entwürfe an. Kein Menüpunkt, Handy-Leiste unverändert. D119–D130. | Draft auf #114 (Branch `claude/etappe-2e-5-mitarbeiter`) | 21.12.2026 |
| 2E-5K Härtung aus der Gegenprüfung #115 | **fertig, wartet auf Muse** ([Abnahmebericht 2E-5K](2026-12-21-etappe-2e-5k-abnahme.md)). Eine Pfad-Prüfung vor jeder Dekodierung für Lars- und Mitarbeiter-Weg, Recht beim Wiedereinschalten getestet, dokumentiert und im Dienstprotokoll gezählt, HEAD auf `/webseite-preise` und Dateien 405. D131–D136. | Draft auf #115 (Branch `claude/etappe-2e-5k-haertung`) | 21.12.2026 |
| 2E-6 Menüpunkt und Handy-Leiste (O13) | **fertig, wartet auf Muse**, CI grün ([Bilder](bilder-2e6/README.md), [Abnahmebericht 2E-6](2026-12-21-etappe-2e-6-abnahme.md)). „Webseite & Preise“ unter BETRIEB bzw. „Mehr“ nur mit Schalter, Handy-Leiste Start · Kalender · Aufträge · Postfach · Mehr (ohne Schalter, D144), Neuzeichnen-Sperre für `role="dialog"` und Eingaben im Bereich. D137–D146. | eigener Draft-PR, Basis #116 (Branch `claude/etappe-2e-6-menue`) | 21.12.2026 |
| 3 Webseite liest Fassung, neuer Konfigurator | **Entwurf fertig (3+4), wartet auf CI und Muse** ([Abnahmebericht 3+4](2026-12-21-etappe-3-4-abnahme.md)). Signierte Fassung `/api/website/fassung` (nur mit Schalter, Gate zu = `live: null`), Lesekopie auf der Webseite, `/konfigurator` als Vorschau im Prüfserver, Testanfragen im Testbereich. 3E–3H, dauerhafte Lesekopie und geschützte SEO-Dateien offen. | Panel-Draft, Webseite #126 | D147–D162 |
| 4 Inhalte und Fotos | offen | – | – |
| Livegang V10 | **freigegeben (Lars, 22.12.2026).** Gate offen, Bereich an, Panel-Katalog auf V10. Veröffentlichte Preise, Größenfaktoren und Abholorte gelten auch für neue Angebote und Aufträge im Panel; ein eigener Preis unter „Dienstleistungen“ geht vor. Höchstbetrag-Regel, „enthalten in“ und die gemeinsame Klasse Kleinwagen/Kompakt sind im Panel fest: Weicht eine Fassung davon ab, steht dort ein Hinweis. Beleg für live ist nur die Logzeile des Release-Jobs. | #125 | 22.12.2026 |
| 5 Kundenweg | **Einladung statt Passwort** ([Bericht 5](2026-12-22-etappe-5-kundenweg.md)), live seit dem Hotfix B-1 (#124). Weitere Schritte des Kundenwegs offen. | #119, #124 | 22.12.2026 |
| 6 KI-Zugriff | offen | – | – |
| 7 SEO und Messung | offen | – | – |
| 8 Design-System überall | offen | – | – |
| 9 Altbereich entfernen | offen | – | – |

## Offene Punkte

Siehe [Faktenblatt Abschnitt 6](faktenblatt.md#6-offene-punkte) (O1–O13), Entscheidungen D1–D10 im [Abnahmebericht 2A](2026-12-21-etappe-2a-abnahme.md#5-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen),
D11–D24 im [Abnahmebericht 2B](2026-12-21-etappe-2b-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D25–D41 im [Abnahmebericht 2C](2026-12-21-etappe-2c-abnahme.md#8-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D42–D54 im [Abnahmebericht 2D](2026-12-21-etappe-2d-abnahme.md#7-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D55–D63 im [Abnahmebericht 2K](2026-12-21-korrektur-abnahme.md#4-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D64–D73 im [Verdrahtungsplan 2E](2026-12-21-etappe-2e-plan.md#9-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D74–D84 im [Abnahmebericht 2E-1](2026-12-21-etappe-2e-1-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D85–D93 im [Abnahmebericht 2E-2](2026-12-21-etappe-2e-2-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D94–D101 im [Abnahmebericht 2E-2K](2026-12-21-etappe-2e-2k-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D102–D110 im [Abnahmebericht 2E-3](2026-12-21-etappe-2e-3-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D111–D118 im [Abnahmebericht 2E-4](2026-12-21-etappe-2e-4-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D119–D130 im [Abnahmebericht 2E-5](2026-12-21-etappe-2e-5-abnahme.md#7-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D131–D136 im [Abnahmebericht 2E-5K](2026-12-21-etappe-2e-5k-abnahme.md#6-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
D137–D146 im [Abnahmebericht 2E-6](2026-12-21-etappe-2e-6-abnahme.md#7-kleine-entscheidungen-selbst-getroffen-bitte-bei-bedarf-widersprechen)
und D147–D162 im [Abnahmebericht 3+4](2026-12-21-etappe-3-4-abnahme.md#7-kleine-entscheidungen-d147d162).
Lars-Gates mit Empfehlung je Punkt: [Plan 7.3](2026-12-21-etappe-2e-plan.md#73-lars-gates-mit-empfehlung).
QA-Befunde 1–7 (Muse) zu #104–#107: in 2K korrigiert. D16 (2B) ist durch D55 ersetzt. D87 und D91 (2E-2) sind durch D94 und D95 ersetzt.
Außerdem: Studio-Datenbank-Export braucht Serverzugang ([Bericht 13.4](2026-12-21-etappe-0-bericht.md#134-studio-export-f12)).

## Nicht anfassen ohne Lars

- Webseiten-PR #123 (QR-Visitenkarte, Logo, Zweitlinks)
- Panel-PRs #102 (Logo-Original) und #103 (Etappe 3 Ablauf)
- Panel-Stand nach PR #100/#101 (Zähler, Website-Reiter, Papierkorb, Logo)
