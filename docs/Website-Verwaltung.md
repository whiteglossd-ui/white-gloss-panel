# Website-Verwaltung im Panel

Stand: 18. November 2026, Europe/Berlin. Implementiert und mit den genannten Tests geprüft. Nicht veröffentlicht, nicht auf IONOS oder Hostinger ausgerollt, nicht live geprüft.

## Was das Panel jetzt führt

Unter Betrieb & Einstellungen gibt es den Bereich Website. Derselbe Bereich hängt auch unter Dienstleistungen. Nur der Betreiber mit der bestehenden Sitzung und der vorhandenen Inhabersperre kommt hinein.

Leistungen, Seiten, Kontakt, Visitenkarte und SEO werden als Entwurf gespeichert. Veröffentlichen schreibt eine neue Fassung und schickt sie an `https://white-gloss.de/api/panel-catalog`, sofern der Hub-Zugang geprüft ist. Schlägt der Versand fehl, bleibt die Fassung im Panel und die Website behält ihre letzte gute Lesekopie. Ein Entwurf ändert die öffentliche Website nicht.

Die schnelle Preisliste unter Dienstleistungen speichert weiter sofort die Panel-Preise für neue Angebote und Aufträge. Seit V10 (22.12.2026) pflegst du die Preise der öffentlichen Website unter „Webseite & Preise“: Der Preis-Konfigurator folgt sofort, die übrigen Seiten mit dem nächsten Website-Update. Texte im Bereich Website speichern, veröffentlichen oder wiederherstellen ändert keinen Preis. Bestehende Aufträge, Angebote und Rechnungen werden nicht umgeschrieben.

## Daten

Neue Tabellen neben `service_prices` in `src/schema.mjs`: `website_services`, `website_service_revisions`, `website_pages`, `website_page_revisions`, `website_settings`, `website_settings_revisions`, `website_redirects`, `website_publish_log`. Der interne Preis bleibt in der Entwurfsfassung und fehlt in der öffentlichen Ausgabe.

Die erste Befüllung kopiert den eingefrorenen Katalog aus `src/catalog.mjs` und die öffentlichen Seitenangaben aus `src/website-baseline.mjs`. Die Live-Tabellen `cms_items`, `cms_revisions` und `cms_media` waren von hier aus nicht erreichbar und sind nicht exportiert. Der lesbare Ausgangsstand liegt in `docs/website-baseline.json`.

## Veröffentlichung

Das Panel signiert den JSON-Körper mit dem vorhandenen Hub-Geheimnis und sendet ihn mit `Authorization: Bearer` und `X-White-Gloss-Snapshot`. Die Website speichert genau eine Zeile. Eine ältere Fassung wird abgelehnt. Öffentliche Preise, Formulare und JSON-LD lesen diese Zeile. Fehlt sie, gilt `src/data/site.ts`.

Landingpages bleiben unter `/leistungen/:slug` und `/leistungen/:slug/:city`. Ein geänderter Slug bekommt eine Weiterleitung vom alten Pfad, auch für die Ortsseite. `/visitenkarte.html` bleibt ohne Pflicht-JavaScript. Ohne veröffentlichte Fassung bleibt die bisherige statische Karte.

## Übernommene Verwaltung

Website Studio, Website-Einstellungen, Dienstleistungen und die Visitenkarte werden im Panel bearbeitet. `/admin` dieser Bereiche auf der Website leitet auf `https://panel.white-gloss.de/#website`.

Bitrix24 ist aus dem Buchungsweg, den Verwaltungsseiten und den zugehörigen Skripten der Website entfernt. Zoho, Odoo, ERPNext und RO App sind nicht entfernt. Der Formularweg bleibt der vorhandene Panel-Intake.

## Geänderte Dateien im Panel

`src/schema.mjs`, `src/website-baseline.mjs`, `src/website-catalog.mjs`, `src/worker.mjs`, `scripts/build.mjs`, `scripts/export-website-baseline.mjs`, `public/app.js`, `public/website.js`, `public/services.js`, `public/style.css`, `tests/website-catalog.test.mjs`, `docs/website-baseline.json`.

Die Website-Änderungen liegen in einem eigenen Zweig von `glanz-buchung-meister`. Dieses Panel wird damit nicht über die Hauptwebsite ausgerollt.

## Tests

Im Panel: `node --test tests/website-catalog.test.mjs tests/service-prices.test.mjs` und ESLint der geänderten Dateien. Auf der Website: `tsc --noEmit` sowie die Katalog-, Karten-, Buchungs- und Panel-Modus-Tests. Kein lokaler Website-Server. Desktop, Tablet und Smartphone der öffentlichen Seiten sind hier nicht als Live-Stand geprüft.

## Offen

Die Live-CMS-Tabellen sind nicht in die erste Befüllung kopiert. Redaktionelle Preise in Ratgebertexten bleiben beim bisherigen Wortlaut, bis die zugehörige Seite veröffentlicht wird. Zoho, Odoo, ERPNext und RO App bleiben, bis ein eigener Prüflauf den Buchungsweg ohne sie bestätigt. Eine Live-Veröffentlichung hat nicht stattgefunden.
