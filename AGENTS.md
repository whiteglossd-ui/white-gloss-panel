# White Gloss Panel

## Betreiberregel

Lokales Hosting dieser White-Gloss-App ist auf dem Rechner des Betreibers
ausdrücklich verboten. Keine Dev-, Preview-, QA-, Produktions-, statischen,
Docker-, WSL- oder Tunnel-Server starten. Die Sperre nicht umgehen oder abschwächen.
Dateibearbeitung, Builds, Lint, Typprüfung und Tests ohne Website-Server sind
erlaubt. Vorhandene isolierte Linux-GitHub-Prüfungen dürfen dort laufen.

## Betrieb und Veröffentlichung

Das produktive Panel läuft auf dem Hostinger-VPS unter
`https://panel.white-gloss.de`. Die eigenständige Node-Laufzeit und der
historische Sites-Worker gehören zu diesem Repository.

Verwende für `whiteglossd-ui/white-gloss-panel` den separaten Releaseweg
aus [Hostinger-Umzug](docs/Hostinger-Umzug.md). Der Website-Deployment-Helfer
gehört zu `white-gloss.de`. Das Panel hat einen eigenen Dienst sowie eigene
Release- und Datenpfade. Prüfe vor der Veröffentlichung den aktuellen Hauptbranch
und aktiven Panelstand.

Der Job `Hostinger panel release` veröffentlicht einen Push auf `main` nach
erfolgreichen Code- und Browserprüfungen. Ein Merge auf `main` löst damit die
Veröffentlichung aus. Der Betreiberauftrag vom 03.11.2026 erlaubt, beauftragte
Aufgaben aus [Roadmap](docs/Roadmap.md) nach erfolgreicher Prüfung so zu veröffentlichen.
Prüfe danach den Releasejob und den aktiven Commit. Die Rollen sind Betreiber, Mitarbeiter, Kunde und Steuerberater. Der Betreiber
vergibt Mitarbeiterrechte in den zentralen Einstellungen. Andere
Serveränderungen, echte Kundenaktionen und Anbieteraktionen bleiben an eine
ausdrückliche Freigabe gebunden.

Zugangsschlüssel, OAuth-Geheimnisse, Kundendaten, Datenbankdateien, Fotos,
Unterschriften, Backups und Umgebungsdateien nicht committen oder in Ausgaben
offenlegen. Laufzeitgeheimnisse bleiben außerhalb des Repositorys.

Echte Kundenmails, Rechnungen, Zahlungen, Kundenannahmen und Kundenuploads nur
innerhalb einer ausdrücklich dafür erteilten Betreiberfreigabe auslösen.
Anbieterzugänge ausschließlich mit dem tatsächlich vorhandenen Umfang nutzen.

Implementiert, getestet, veröffentlicht und live geprüft getrennt berichten.
Ein grüner Prüfjob ist kein Beleg für einen Release. Beleg ist nur ein
erfolgreicher Job `Hostinger panel release` mit der Logzeile
„Hostinger-Panel veröffentlicht und über HTTPS geprüft: <Commit>“.

## Cloud Agent

Dieselben Prüfungen wie im README unter „Prüfungen ohne lokalen Website-Server“ ausführen. Node.js 22.23.2 wird von der Entwicklungsumgebung bereitgestellt. `npm run test:browser` bleibt dem echten Linux-GitHub-Runner vorbehalten.
