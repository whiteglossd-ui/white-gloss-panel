# Firmen-Cloud

Private Ablage des Betreibers im Panel (Menü **Cloud**, früher „Dokumente“).
Kunden und Steuerberater haben keinen Zugriff.

## Aufbau

- **Feste Bereiche:** Belege, Rechnungen, Fotos, Versicherung, Automatische PDFs
  (Auftragsbestätigungen, Annahmeprotokolle, Rückgabeprotokolle).
- **Eigene Ordner** in jedem Bereich und im Hauptordner, bis 12 Ebenen tief.
- **Dateien:** Hochladen (mehrere, Drag & Drop am Desktop), Ansehen (PDF/Bilder),
  Herunterladen, Umbenennen, Verschieben, Löschen. Gleiche Namen werden wie bei
  Windows zu „Name (2).pdf“.
- **Papierkorb:** Gelöschtes bleibt 30 Tage, ganze Ordner mit Inhalt.
- **Alle Dokumente:** die bisherige zentrale Dokumentenliste als zweiter Tab.

## Automatische Einsortierung

Panel-Dokumente werden **nicht kopiert**. Die festen Bereiche zeigen sie direkt aus dem
zentralen Dokumentkatalog (`DOCUMENT_CATALOG_SQL`) und der automatischen
Dokumentzuordnung (`document_organization`):

| Bereich | Regel |
|---|---|
| Rechnungen | Art „Rechnung“ oder KI-Kategorie „Rechnung“ |
| Belege | Belegablage, Zahlungsbelege, KI-Kategorie Quittung/Zahlungsbeleg (ohne Rechnungen) |
| Fotos | Auftrags- und Firmenkunden-Fotos |
| Auftragsbestätigungen / Annahme- / Rückgabeprotokolle | jeweilige Auftrags-PDFs |

Diese Einträge sind schreibgeschützt. Sie gehören zum Auftrag bzw. zur Buchhaltung.
Eine in „Belege“ hochgeladene Datei ist **kein** Buchhaltungsbeleg; dafür bleibt die Belegablage.

## Suche

- SQLite-FTS5 (`cloud_search`) über Dateiname und Text. Läuft komplett auf dem Server.
- PDF-Text liest `pdf.js` (Legacy-Build, unter `dist/runtime/pdfjs/`) in einem eigenen
  Worker-Thread (`server/cloud-text-worker.mjs`, 192 MB Limit, 20 s Zeitlimit).
- Eigene Uploads werden sofort gelesen, Panel-PDFs alle 15 Minuten im Hintergrundlauf
  (max. 10 je Lauf). Gesperrte/anonymisierte Kundendaten verlieren ihren Suchtext wieder.
- **Fotos/Scans (JPG, PNG, WebP):** Texterkennung (OCR) mit Tesseract als WebAssembly,
  komplett offline. Engine + deutsche Sprachdaten liegen im Release (`dist/runtime/ocr/`),
  keine Installation auf dem VPS, kein externer Dienst.
  - Läuft **nur im Hintergrundlauf** (alle 15 Min), nie beim Hochladen. Bis dahin zeigt die
    Datei „Text wird gelesen“.
  - Gelesen werden eigene Uploads und Belegfotos/Rechnungsfotos aus dem Panel.
    Auftrags- und Fahrzeugfotos nicht (kein sinnvoller Text).
  - Grenzen: max. 25 Megapixel und 25 MB je Bild, 60 s je Bild, 8 Bilder bzw. 4 Minuten je Lauf.
    Größere Bilder bleiben nur über den Namen auffindbar.
  - Ein Versuch zählt schon beim Start. Nach 3 Fehlversuchen bleibt die Datei nur über den Namen auffindbar.
  - Speicher: ein 24-MP-Foto braucht bis ca. 360 MB. Darum hat der Hintergrunddienst
    `MemoryMax=1G` (das Panel selbst bleibt bei 512 MB und macht keine OCR).
- Nicht erkannt: Handschrift (unzuverlässig), HEIC/GIF, gescannte PDFs ohne Textebene
  (bräuchten Seiten-Rendering, noch nicht gebaut).

## KI-Suche

- Schalter in der Cloud, **Standard aus**. Nutzt die vorhandene KI-Verbindung
  (Einstellungen → KI-Prüfassistent, geprüft + freigegeben).
- **Nur die Suchfrage** geht an den Anbieter. Die KI liefert Suchwörter, gesucht wird lokal.
  Dokumentinhalte verlassen den Server nicht.

## Speicher

- Dateien liegen über `env.BUCKET` (heute `PrivateBucket` → `PANEL_DATA_DIR/uploads`).
  Ein S3-kompatibler Speicher braucht nur eine Klasse mit `put/get/stream/delete`.
- Upload max. **50 MB** je Datei (Caddy 56 MB, Node-Puffer 64 MB gesamt).
- Upload wird abgelehnt, wenn danach weniger als 2 GB bzw. 5 % frei wären.
- Die Cloud zeigt freien Serverplatz an und warnt ab 70 % Belegung.
- Cloud-Dateien sind im Backup enthalten (Hardlinks, kein doppelter Platz).
