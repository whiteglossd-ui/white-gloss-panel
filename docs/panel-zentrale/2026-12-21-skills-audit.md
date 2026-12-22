# Skills-, Plugin- und Connector-Audit (21.12.2026)

Auftrag (über Muse): bestes Setup, nur fehlende offizielle und nötige Plugins, nichts doppelt, nichts entfernen ohne Bericht, keine Kosten, keine Kundendaten. `wg-*` bleiben Kern.

**Token-Last = Schätzung:** Zeichen ÷ 3,5 aus den Beschreibungen, die jede Sitzung lädt. Kein Messwerkzeug für Claude-Tokens im Container. Connector-Anleitungen: geschätzt aus dem sichtbaren Umfang, **nicht gemessen**.

## 1. Vorhanden (Dauerlast je Sitzung)

| Quelle | Inhalt | ≈ Token | Urteil |
| --- | --- | --- | --- |
| Plugin superpowers 7.1.0 | 15 Skills (Planen, TDD, Debugging, Review) | 520 + ~900 Start-Hook | **behalten** |
| Plugin caveman 5.1.0 | Kurzmodus, Commit, Review, Agenten | 1.120 + ~1.340 Start-Hook + ~70 je Nachricht | **behalten** (Lars-Vorgabe) |
| Plugin hostinger 1.3.0 | Hosting-/VPS-Skills | 240 | **behalten** |
| Plugins token-sparen, codex-review, slop-stopper, task-observer, napkin-math, claude-memory | je 1–3 Skills | zusammen ~300 | behalten (klein) |
| Plugin databricks 0.2.73 | 41 Skills für Databricks | **1.460** + Start-Hinweis | **irrelevant**, Abschalten empfohlen |
| Plugin founder 2.5.1 | 14 Start-up-Skills (Pitch, Fundraising) | 460 | **irrelevant**, Abschalten empfohlen |
| Eingebaut | `/code-review`, `/security-review`, `/simplify` | – | **Code Review vorhanden** |
| Projekt-Skills Panel | 24 (u. a. 4 × `wg-*`) | 780 | behalten |
| Projekt-Skills Webseite | 26 | 830 | behalten, Dubletten siehe 4 |
| Connectors mit Anleitung | Adobe, Hostinger, Parallel Search, Artifacts, Docs, Gmail, Perplexity, ChEMBL, Clinical Trials, bioRxiv, PubMed | ~5.000 (geschätzt) | siehe 4 |
| GitHub | `gh` CLI (in der Cloud nur `gh api`) | – | **vorhanden** |
| Browser | Chromium + Playwright im Cloud-Container vorinstalliert | – | vorhanden (nur Cloud) |

**Summe vorher ≈ 13.000 Token je Sitzung** (Skill-Listen ~5.700, Start-Hooks ~2.300, Connector-Anleitungen ~5.000).

## 2. Zur Installation angeboten (offiziell, fehlt)

Installation läuft über die Plugin-Karte in der Claude-App (Lars klickt). Claude installiert nichts still.

| Plugin | Herausgeber | Warum | Kosten | ≈ Token |
| --- | --- | --- | --- | --- |
| context7 | Upstash (Anthropic-Verzeichnis) | Aktuelle Doku für React, Vite, TanStack, Node statt Gedächtnis. Weniger Halluzination. | Free-Plan 0 $, 1.000 Abrufe/Monat, danach Sperre bis Monatsende, **keine automatische Abrechnung** (context7.com/docs/plans-pricing, 21.12.2026) | Werkzeuge nur bei Bedarf geladen, ~50 |
| playwright | Microsoft (Anthropic-Verzeichnis) | Live-Prüfung white-gloss.de und Panel mit Screenshots 390/1366 px, auch auf Lars' Windows-Rechner. Nur öffentliche Seiten, keine echten Anfragen. | keine | ~50 |
| typescript-lsp | Anthropic | Sprungziele und Typfehler direkt im Webseiten-Repo (TypeScript). | keine | Nicht verifiziert, klein |

**Hinweis typescript-lsp:** braucht das Programm `typescript-language-server`. Lokal (Windows): `npm i -g typescript-language-server typescript`. In der Cloud fehlt es; Einrichtung nur mit Lars' Freigabe für das Setup-Skript.

**Summe nachher ≈ 13.200 Token** ohne Aufräumen. Mit den Empfehlungen aus Abschnitt 4 **≈ 9.800 Token** (−3.400).

## 3. Abgelehnt

| Kandidat | Grund |
| --- | --- |
| code-review (Plugin) | Doppelt: eingebautes `/code-review` ist da, dazu `caveman-review` und `codex-review`. |
| github (MCP) | Doppelt zu `gh`. Braucht Zugangsschlüssel mit Schreibrechten auf öffentliche Repos. In der Cloud wirkt ohnehin nur `gh api`. |
| Chrome DevTools | Nicht im Katalog. Deckt dasselbe wie Playwright. Ein Browser-Werkzeug reicht. |
| frontend-design | Doppelt zu `luxury-webdesign` und `wg-design-system`. Bringt eigene Stilrichtung, die gegen die live gemessenen Tokens arbeitet. Nur auf ausdrücklichen Wunsch und nur innerhalb `wg-design-system`. |
| Community-Review-Plugins (review-council, finecomb, „Code Review“ von Dritten) | Nicht offiziell. |

## 4. Empfehlungen an Lars (nichts entfernt)

| Was | Wo | Ersparnis |
| --- | --- | --- |
| Plugin **databricks** abschalten | claude.ai → Einstellungen → Plugins | ~1.500 Token |
| Plugin **founder** abschalten | claude.ai → Einstellungen → Plugins | ~460 Token |
| Connectors **ChEMBL, Clinical Trials, bioRxiv, PubMed** trennen | claude.ai → Einstellungen → Connectors | ~1.300 Token (geschätzt) |
| Connector **Gmail**: für Code-Sitzungen trennen | claude.ai → Einstellungen → Connectors | Schutz: Zugriff auf Kundenmails. Claude hat ihn **nicht** genutzt. |
| Dubletten im Webseiten-Repo: `caveman`, `caveman-commit`, `caveman-help`, `caveman-review`, `token-sparen` liegen auch als Plugin vor | eigener PR nach Freigabe | ~200 Token |
| Adobe-Connector (große Anleitung) nur behalten, wenn Flyer/Grafik geplant | claude.ai → Connectors | Nicht verifiziert |

## 5. Kern bleibt

`wg-preissystem-v10`, `wg-design-system`, `wg-seo-ki-fakten`, `wg-panel-datenkern` (je `.claude` und `.agents`), `whitegloss-live-check`, `luxury-webdesign`, `multi-ai-check`, `onpage-optimierung`.
