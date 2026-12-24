---
name: wg-seo-ki-fakten
description: Öffentliche Fakten, SEO- und KI-Regeln von White-Gloss (was behauptet werden darf, Schema, FAQ, llms.txt). Nutze bei Texten, Metadaten, Schema, FAQ, Ortsseiten oder KI-Auffindbarkeit.
---

# SEO- und KI-Fakten

**Quelle:** `docs/panel-zentrale/faktenblatt.md`. Was dort fehlt, wird nicht behauptet.
Quellenhierarchie: Lars' Entscheidung > Faktenblatt > Live > Code > alte Dokumente > eigenes Wissen.

## Verboten

- Erfundene Preise, Zeiten, Bewertungen, Garantien, Kundendaten, Rechtsangaben.
- Garantiejahre, außer bei Ceramic High End: 3 Jahre auf die Schutzleistung mit jährlicher Kontrolle (Lars, 24.12.2026). Standzeit nur „bis zu 1 Jahr“ (Ceramic) und „3 bis 4 Jahre“ (High End). „Null Nachzahlung“ bei Leasing. Plural-Slogan.
- Leasing als eigenes Paket oder mit 349 €. Leasingrückgabe = Empfehlung für Signature. Hol- und Bringservice für Classic oder Express.
- Alte Fakten: 30/70 € Abholung, 60-km-Regel, Wochenendtermine, Centpreise.
- Bewertungszahl fest eintragen. Nur aus Live-Quelle.
- Externe Plattformen (Google-Profil, Ads, Verzeichnisse) als „geändert“ melden. Nur Änderungsbericht.

## Regeln

- Eine Suchabsicht pro Seite. Leistung + Ort in Titel und H1. Keine zwei Seiten auf dasselbe Keyword.
- Faktenblock und FAQ als lesbarer Text im HTML, nicht nur eingeklappt oder im Bild.
- Schema nur mit echten Werten (LocalBusiness, Service, Offer, FAQPage, BreadcrumbList).
- Schema, `llms.txt`, Sitemap später aus dem Panel-Datenkern erzeugen, nicht von Hand pflegen.
- Repositories sind öffentlich: keine internen Geschäftsdaten in Commits.

## Im Panel-Datenkern (Etappe 2B)

- SEO-Felder je Seite: Pfad, Titel, Beschreibung, Canonical, Schema-Typ, Fokus-Suchbegriff, llms-Zusammenfassung. Prüfung in `src/datenkern-inhalte.mjs`.
- Freitext prüft `checkPublicText`. Preise stehen nie im Text, nur im Preis-Datenkern.
- Webseite sagt live „nach Absprache auch am Wochenende“ (21.12.2026, O7). Widerspricht „keine Wochenendtermine“. Nicht übernehmen, Lars entscheidet.
