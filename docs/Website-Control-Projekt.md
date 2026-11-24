# Website-Control – Projekt und erste Umsetzung

Stand: 23.11.2026. Betreiberauftrag: Nach dem Verbindungs- und CMS-Audit das Projekt starten.

## Ziel

Ein zentraler Bereich Website im White-Gloss-Panel für Seiten, Texte, Bilder,
Videos, Leistungen, Preise, Standorte, globale Angaben, SEO, Vorschau und
Veröffentlichungen. Die vorhandene Gestaltung wird über passende Vorlagen
beibehalten. Die Website soll eine dauerhaft gespeicherte, geprüfte Fassung
ausliefern und nicht für jeden Seitenaufruf vom Panel abhängen.

## Arbeitspaket 1: Verbindungsgrundlage und Veröffentlichungsfehler

Das erste Paket repariert den Katalogvertrag und die bestätigten Fehler,
ohne den bisherigen öffentlichen Inhaltsbestand durch die unvollständigen
Panel-Ausgangsentwürfe zu ersetzen.

Umfang:

- Einstellungen-Vorschau verwendet den tatsächlichen Entwurf.
- Wiederherstellen schreibt einen Entwurf und erhält die veröffentlichte Fassung.
- Entfernen eines vorbereiteten Eintrags erzeugt eine nachvollziehbare neue Fassung.
- Jede Katalogrevision erhält eine unveränderliche Nutzlast und Prüfsumme.
- Wiederholen überträgt exakt dieselbe Revision, denselben Zeitpunkt und dieselben Bytes.
- Der Website-Empfänger prüft Berechtigung, Signatur, Grenzen, Schema und Revision.
- Erfolgreiche Übernahme erfordert eine passende Antwort und anschließenden Statusabruf.
- Das Panel unterscheidet gespeichert, ausstehend, fehlgeschlagen und übertragen.
- Die neue Website-Gegenstelle speichert in diesem Paket ausschließlich eine
  vorbereitete Fassung. Der öffentliche Renderer liest sie noch nicht.
- Der Status active ist deshalb ausdrücklich false. Die Oberfläche darf eine
  bestätigte Übertragung nicht als online sichtbare Inhaltsänderung darstellen.

## Vertrag zwischen Panel und Website

Ziel: https://white-gloss.de/api/panel-catalog

POST überträgt den exakten JSON-Körper des bestehenden Katalog-Snapshots.
Der vorhandene Hub-Schlüssel bleibt serverseitig. Authorization ist Bearer,
X-White-Gloss-Snapshot ist die HMAC-SHA256-Signatur über die exakten JSON-Bytes.

Eine erfolgreiche Antwort enthält:

- ok: true
- protocol: white-gloss-catalog/v1
- revision: unveränderte Ganzzahl der gesendeten Fassung
- hash: SHA-256 des exakten JSON-Körpers
- active: false
- publishedAt: Zeitpunkt der gespeicherten Fassung

GET liefert den Status der gespeicherten Fassung mit denselben
Identitätsfeldern. Ohne Fassung sind revision und hash null.
Deaktiviert, nicht eingerichtet oder nicht bereit ist kein erfolgreicher
Übernahmenachweis. Beide Richtungen verwenden no-store.

Der Sender akzeptiert ausschließlich den erwarteten Inhalt, nicht lediglich
HTTP 200. Redirects, HTML, fehlende oder falsche Revisions-/Hashangaben und ein
unerwarteter Aktivierungsstatus sind Fehler. Nach erfolgreichem POST wird
derselbe Stand per GET geprüft.

Die gleiche Revision mit den gleichen Bytes ist idempotent. Eine ältere
Revision oder dieselbe Revision mit anderem Inhalt wird abgelehnt.
Prüfung und Speicherung auf der Website erfolgen atomar.

## Panel-Schnittstelle für die Oberfläche

catalog.publication enthält:

- revision: number
- hash: string oder null
- state: unpublished, pending, failed oder delivered
- active: false
- detail: verständliche Beschreibung
- attemptedAt: ISO-Zeitpunkt oder null

retry-publish erhält die angezeigte revision. Eine inzwischen neuere
Fassung führt zu einem Konflikt statt zu einem stillen Versand anderer Inhalte.
catalog.publish bleibt für vorhandene Leser kompatibel.

Bei mehreren übernommenen Altbeständen mit inzwischen ungültigen Feldern
benennt catalog.preparation die verbleibenden Hindernisse. Eine gültige,
ausdrücklich angeforderte Einzelkorrektur oder Entfernung kann zunächst nur
lokal vorbereitet werden. Solange andere Altfehler verbleiben, entstehen
dabei keine neue Katalogrevision, keine Versandfassung und kein Transfer.
Die Oberfläche sagt ausdrücklich, dass die Übertragung blockiert ist.
Ein atomar gespeicherter preparation.pending-Merker kennzeichnet außerdem
lokal vorbereitete Änderungen ohne neue Versandfassung. Das gilt auch,
wenn zwei Geräte parallel die jeweils letzten Altfehler korrigieren.
Nach Neuladen heißt dieser Zustand „Änderungen vorbereitet“; eine ältere
Empfangsbestätigung ist ausdrücklich nur der bisherige Übertragungsstand.

Sobald die nächste ausdrücklich angeforderte Übernahme den letzten Fehler
beseitigt, wird der vollständige gültige Stand atomar zur Übertragung
gespeichert. Andere gespeicherte Entwürfe werden dabei nicht mit übernommen.
Ungültige neue Eingaben werden weiterhin vor jeder Inhaltsänderung abgewiesen.
Der allgemeine Übertragungsbutton führt bei einem ungültigen Bestand keine
Änderung aus.

## Weitere Arbeitspakete

### 2. Vollständiger Inhaltsbestand und öffentliche Leser

Vorhandene Live-Studio-Inhalte, Entwürfe, Medienbeziehungen und feste Website-
Inhalte inventarisieren, sichern und vollständig zuordnen. Anschließend alle
öffentlichen Darstellungen und die serverseitige Preisberechnung gemeinsam
an eine geprüfte veröffentlichte Fassung anschließen.

Erst nach seitenweisem Inhaltsvergleich wird eine vorbereitete Fassung zur
öffentlichen Quelle. Bestehende Angebote und Rechnungen behalten ihre Werte.

### 3. Seiteneditor und Mediathek

Seitenbaum, Abschnittsfelder, Bild- und Videotausch, Bildfokus, Alt-Texte,
Verwendungsnachweis, globale Angaben und Standortseiten. Vorhandene geprüfte
Studio-Funktionen wiederverwenden. Private Kundenfotos nur nach eigener
Website-Freigabe übernehmen.

### 4. Echte Vorschau und Veröffentlichungsablauf

Derselbe Renderer für Entwurf und öffentliche Seite. Handy, Tablet und
Computer prüfen; Änderungsvergleich, klarer Live-Nachweis und sichere
Wiederherstellung. Für Einbettung eine gezielt geschützte Vorschau verwenden;
die bestehende globale Frame-Sperre nicht pauschal entfernen.

### 5. Verbindungen und Abnahme

Status getrennt für Website, Anfrage-Intake, Hub, CMS, Medien, E-Mail,
Kalender und WhatsApp. Konfiguration, frische Prüfung, Anbieterannahme und
Zustellung unterscheiden. Echtgeräteprüfung für iOS und Android sowie
Chromium, Firefox und WebKit ergänzen.

## Prüfung und Rollout

Keine lokalen Website-Server. Zulässig sind Builds, Typprüfung, Lint,
Inprozess- und Datenbanktests mit synthetischen Daten. Isolierte
Browserprüfungen laufen im vorhandenen GitHub-Linux-CI-Weg.

Keine produktiven Kundenaktionen oder Nachrichten. Kein automatischer
Import bestehender Live-Inhalte im ersten Paket.

Die Website benötigt eine neue additive Datenbankmigration. Der bisherige
Release-Helfer migriert ausdrücklich nicht selbst. Vor einer Aktivierung
müssen Migration und aktuelle Datenbank geprüft sowie die Migration über
den vorhandenen gesonderten Weg angewendet sein. Die allgemeine
Schema-/Migrationsprüfung bleibt unverändert.

Website und Panel werden ausschließlich in den Repositories von
whiteglossd-ui entwickelt. Quelländerung, Prüfungen, Freigabe, Deployment
und Liveprüfung werden getrennt dokumentiert.

## Abnahme des ersten Pakets

- Drei im Audit belegte Fehler sind durch Regressionstests abgesichert.
- Gleiche Veröffentlichung ist bei Antwortverlust beliebig wiederholbar.
- Falsche Website-Bestätigung wird nie als erfolgreiche Übertragung angezeigt.
- Sender und echter Empfänger bestehen einen gemeinsamen Inprozesstest.
- Übertragung schaltet keine bisherigen öffentlichen Texte, Bilder oder Preise um.
- Eine fehlgeschlagene Übertragung ist verständlich und kann gezielt erneut versucht werden.
- Bestehende Anfrage-, Kundenkonto-, Preis- und Dokumentfunktionen bleiben geprüft.

## Gemeinsamer Vertragstest

Nach Installation der vorhandenen Abhängigkeiten in beiden Repositories:

```sh
node scripts/test-website-catalog-bridge.mjs /absoluter/pfad/zur/website
```

Der Test benötigt Node 24. Er verbindet den tatsächlichen Panel-Sender samt
SQLite-Datenbank mit dem tatsächlichen Website-Empfänger und dessen PostgreSQL-
Migration in PGlite. Alle Daten und Zugangsschlüssel sind synthetisch. Der
Native Fetch erzeugt dabei die echten Transportheader. Ein Dispatcher gibt
die Anfrage vor jedem Netzwerkzugriff ausschließlich innerhalb des Prozesses
an den Empfänger weiter; ein Server oder eine Socketverbindung wird nicht
gestartet.

Geprüft werden der bestehende Panel-Ausgangsbestand, der Ausschluss von
Entwürfen und internen Preisen, Antwortverlust mit identischer Wiederholung,
abweichende Rücklesebestätigung, deaktivierter Empfänger sowie das Anlegen,
Umbenennen und Löschen einer Leistung einschließlich ihrer Weiterleitungen.
Die gemeinsamen Referenzregeln werden byteidentisch geprüft. Bilddateinamen
mit Leerzeichen und sichere Queryparameter werden übertragen; unsichere
Referenzen werden vor Inhaltsänderung und neuer Revision abgewiesen.
Zwei gleichzeitig inkompatible Altbestände werden schrittweise ausdrücklich
korrigiert und anschließend als eine gültige Fassung übertragen; ein weiterer
gespeicherter Entwurf bleibt dabei unveröffentlicht.
