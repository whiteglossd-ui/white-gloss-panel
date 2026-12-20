# Logo von White Gloss Detailing

**Quelle:** `White-Gloss-Logo-Auto-korrigiert-transparent.png`, 2258 × 1079 Pixel, PNG mit Transparenz, Slogan
„NO COMPROMISE. ONLY RESULTS.“ im Bild. Die Datei liegt unverändert hier. Sie wird nicht ausgeliefert (1,5 MB), sondern
ist nur die Quelle für alle anderen Dateien.

SHA-256: `474459a996ef1b5aba1d8eed7d5907275c6eda3867e7b07e01fd22cacdddfe48`

Die Datei kam in der Sitzung als `image.png` an, nicht unter dem Namen `White-Gloss-Logo-Auto-korrigiert-transparent.png`. Die Maße und
die Transparenz passen zur Beschreibung. Auf die Frage, ob genau diese Datei verwendet werden soll, antwortete Lars: „Kannst du das Logo nicht anpassen
wie du es brauchst“. Eine ausdrückliche Bestätigung des Dateinamens gibt es nicht. Ein Test (`tests/logo-asset.test.mjs`) prüft Hash, Größe und Transparenz.

## Abgeleitete Dateien

`python3 brand/make-assets.py` (Python 3 mit Pillow) erzeugt alle Varianten. Es wird nur beschnitten, skaliert (LANCZOS) und auf den
dunklen Grund `#08090d` (Token `--logo-ground`) gelegt. Nichts wird nachgezeichnet. Das Skript bricht ab, wenn das Original nicht zum Hash passt.

| Datei | Größe | Verwendung |
| --- | --- | --- |
| `public/wg-logo-auto.png` | 1000 × 478, transparent | Seitenleiste, Anmelde-, Fehler- und Chat-Seiten |
| `public/wg-logo-mark.png` | 192 × 192 | kleine Marke (Fahrzeug) in Kopfzeilen, Dokumenten, Chat-Avatar, Vor-Ort-App |
| `public/icon-192.png`, `icon-512.png` | 192, 512 | App-Symbol, Favicon, Manifeste |
| `public/icon-maskable-512.png` | 512 | maskierbares App-Symbol, Logo liegt in der Schutzzone (Kreis, 80 % Durchmesser) |
| `public/apple-touch-icon.png` | 180 | Startbildschirm auf iPhone und iPad |
| `assets/brand/logo-pdf.png` | 720 × 344, RGB | schwarzer Kopf der PDFs (Auftragsbestätigung, Protokolle) |

`public/wg-logo-auto.png` wurde schon im PR #101 aus demselben Original verkleinert und ist unverändert.

## Hinweise

- Die Schrift im Logo ist weiß bis silber. **Auf hellem Grund ist sie unsichtbar.** Deshalb liegt das Logo überall auf einer dunklen
  Fläche (Token `--logo-ground`), auch im Hellmodus. Für helle Flächen wird eine Hellmodus-Variante von Lars gebraucht.
- Das Original endet unten direkt an der Schrift des Slogans (die unterste Pixelzeile ist noch Schrift). Das wurde nicht verändert.
- Der Slogan lautet exakt „No Compromise. Only Results.“ (Singular).
