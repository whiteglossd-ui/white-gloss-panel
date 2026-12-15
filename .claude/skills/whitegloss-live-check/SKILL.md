---
name: whitegloss-live-check
description: Prüft white-gloss.de und panel.white-gloss.de live per HTTP-Abfrage auf Status, Fehler, Header und API-Antworten und gleicht sie mit dem Code ab.
---

# Live-Check White Gloss

## Ablauf
1. Pro URL ausführen (nur lesend, keine Formulare/POSTs, keine echten Anfragen):
   - `curl -sS -L -D - -o /tmp/body.html https://white-gloss.de`
   - `curl -sS -L -D - -o /tmp/body.html https://panel.white-gloss.de`
   (Body-Datei im Scratchpad statt `/tmp` ablegen, falls vorhanden.)
2. Auswerten: Statuscode, Redirect-Kette (`Location`), Header (`content-type`, `cache-control`, Security-Header), Titel/Meta/JSON-LD im HTML.
3. Mit Repo abgleichen: per `Grep` die gefundenen Texte/Routen in `src/` suchen, Dateipfad notieren.
4. Bericht: nur **verifizierte** Befunde, je mit URL + Dateipfad.

## Regeln
- Hinter Login (Panel) nicht spekulieren: nur melden, was ohne Login sichtbar ist (z. B. Weiterleitung auf Login = Status/`Location`).
- Nicht prüfbar → exakt `Nicht verifiziert`.
- Keine Zugangsdaten verwenden oder erfragen; `.env` nicht lesen.
- Blockiert der Proxy den Host, das kurz melden statt zu raten.
