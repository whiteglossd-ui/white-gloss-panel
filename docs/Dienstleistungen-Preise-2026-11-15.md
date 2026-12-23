# Dienstleistungen und Preise – 15.11.2026

**Nachtrag 22.12.2026 (V10):** Die Preise in diesem Bericht sind der Stand vom 15.11.2026. Seit dem V10-Livegang gilt im Panel diese
Reihenfolge: eigener Preis unter „Dienstleistungen“, dann die veröffentlichte Fassung aus „Webseite & Preise“, dann der eingebaute Katalog
(169 / 379 / 899 €). Eine Veröffentlichung gilt also sofort auch für neue Angebote und Aufträge. Ein eigener Preis gilt nur im Panel,
die Seite „Dienstleistungen“ zeigt dann beide Preise. Technik: `server/fassung-preise.mjs`, Tests: `tests/fassung-preise.test.mjs`.

## Ergebnis

Die Websitepreise sind im Panel als Basis hinterlegt. Der neue Menüpunkt
**Betrieb & Einstellungen → Dienstleistungen** erlaubt dauerhafte Änderungen
an den Panel-Standardpreisen, einzeln zurücksetzbar auf die Websitebasis.
Alle Beträge sind Brutto-Einstiegspreise für Kompaktfahrzeuge. Der bestehende
Fahrzeugfaktor 1 / 1,25 / 1,55 bleibt erhalten.

- Classic 149 €, Signature 349 €, Ceramic 899 €.
- Neue Auswahl im Preisrechner, manuelle Anlage, Vor-Ort-App, neue
  Auftragspositionen und neue Kundenportal-Zusatzanfragen verwenden Panelpreise.
- Gespeicherte Quellen, bestehende Aufträge, Angebote, Unterschriften und
  Rechnungen werden durch eine Katalogänderung nicht umgeschrieben.
- Individuelle Auftragspreise bleiben im bestehenden Preiseditor bearbeitbar.
- Die Website wird nicht automatisch überschrieben. Der angezeigte Websitepreis
  ist ein geprüfter Basisstand, kein laufender CMS-Abgleich.
- Änderungen sind versioniert; konkurrierende Speicherung wird abgewiesen.
  Das Preisprotokoll wird in derselben SQLite-Änderung gespeichert.
- Keine Kundennachricht und keine Anbieteraktion wird durch Speichern ausgelöst.
- Im Testbereich ist die globale Preisverwaltung nur lesbar.
- Scheinwerferaufbereitung bleibt nicht buchbar.

## Quellen und Abgleich

Website: https://white-gloss.de/preise, gelesen 15.11.2026.
Quellstand Website `38996d2ba9adfd54bde1dd22949b60c7afb9d0fd`,
`src/data/site.ts`. Panel-Basis `92b6180e9b2f0e1935e803190613c85418408279`.
Alle drei Paketpreise und die 12 buchbaren Zusatzpreise stimmen überein.

Öffentliche Preisangaben sind Angebots-Einstiegspreise, keine Belege für
identische Arbeit oder tatsächliche Abschlusskosten. Materialverbrauch,
Arbeitszeiten und Zielstundensatz von White-Gloss sind nicht belegt.
Daher keine automatische Preissenkung allein wegen einzelner Konkurrenzpreise.

| Zusatzleistung | White-Gloss ab | Vergleich / Entscheidung |
|---|---:|---|
| Felgenreinigung und Versiegelung | 119 € | Autohaus Stieber ab 79 €, Demontage dort nicht beschrieben. Bei White-Gloss inklusive Demontage. Beibehalten. |
| Ozon | 99 € | DShine Preisliste 79 €, Leistungsabschnitt 89 €; Stieber 79 €. Eigener Preis liegt darüber, aber kein belastbarer Grund zur Senkung ohne Aufwandsvergleich. |
| Motorraumreinigung | 99 € | Stieber ab 89 €. Beibehalten. |
| Lederpflege | 149 € | Carwellness FDS 120 € für bis zu fünf Sitze; DShine Preisliste 129 €. White-Gloss umfasst alle Lederflächen. Beibehalten. |
| Alcantarareinigung | 99 € | Kein ausreichend vergleichbarer Einzelpreis in den geprüften Quellen. Beibehalten. |
| Dachhimmelreinigung | 139 € | Kein ausreichend vergleichbarer Einzelpreis. Beibehalten. |
| Scheibenversiegelung | 99 € | Stieber Scheibenpolitur und Versiegelung ab 99 €. Beibehalten. |
| Zusätzliche Keramikschichten | 699 € | Nicht mit vollständiger Neuversiegelung gleichsetzen. Schichtzahl, Produkt, Vorarbeit und Arbeitszeit vor einer Preisänderung festlegen. Vorerst beibehalten. |
| Cabrioverdeckpflege | 179 € | Stieber ab 129 €. Carwellness nennt 45 € auf einer älteren Außenseite; nicht als aktuellen Vollleistungsvergleich übernehmen. Aufwand und Material prüfen; beibehalten. |
| Tierhaarentfernung | 99 € | Carwellness und Autocenter Herrenberg kalkulieren nach Aufwand, kein passender Festpreis. Beibehalten. |
| Lederreparatur | 139 € | Umfang und Schadstelle entscheidend; kein passender Vergleich. Beibehalten. |
| Textilreparatur | 119 € | Umfang und Schadstelle entscheidend; kein passender Vergleich. Beibehalten. |

Quellen:
- https://dshinedetailing.de/ – regional Horb/Umgebung; widersprüchliche
  Preise zwischen Leistungsabschnitten und Preisliste ausdrücklich berücksichtigt.
- https://carwellness-fds.de/innenreinigung.html – Freudenstadt, Lederpflege.
- https://carwellness-fds.de/aussenreinigung.html – ältere Preisansicht,
  keine ausreichend aktuelle Grundlage für eine Verdeck-Preissenkung.
- https://www.autohaus-stieber.de/fahrzeugaufbereitung.php – Stuttgart,
  ergänzender regional erweiterter Vergleich, keine direkte Horber Konkurrenz.
- https://autocenter-herrenberg.de/fahrzeugpflege/ – Herrenberg,
  individuelle Aufpreise nach Zustand; kein vergleichbarer Zusatzpreiskatalog.

## Prüfungen

Gezielte API-Tests: Betreiberrechte, Ursprungsprüfung, Preisvalidierung,
Versionskonflikt, Auditprotokoll, unveränderte Bestandsaufträge, serverseitige
Berechnung, Fahrzeugfaktoren, enthaltene Extras, Kundenportalpreis.
Neue Browserprüfung in Chromium, Firefox und WebKit auf GitHub: mobile
Preiseingabe, Speichern, Neuladen, Preisrechner, Rücksetzen und Überlaufprüfung.
Screenshots werden als `panel-browser-evidence` im jeweiligen CI-Lauf abgelegt.
Der tatsächliche CI-/Veröffentlichungsstatus steht im PR; diese Beschreibung
behauptet keinen bereits erfolgreichen Live-Release.

## Ergänzung auf Betreiberwunsch

Die Zusatzleistung „Zusätzliche Keramikschichten“ wird aus allen aktiven Auswahllisten entfernt. Historische Datensätze behalten ihre Zuordnung. Das Hauptpaket Ceramic bleibt erhalten. Katalog und unverbindliche Preisvorschauen zeigen Ab-Preise; vereinbarte Angebote und Rechnungen behalten feste Beträge.
