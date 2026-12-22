# Etappe 5: Kundenweg – Einladung statt Passwort (Entwurf)

Stand 22.12.2026. **Entwurf, nicht gemergt, nichts live.** Gestapelt auf #118. Vorgabe: Lars' Regel „Kundenkonto erst nach E-Mail-Bestätigung per Einladungslink“, Spezifikation Antigravity (über Muse).

## Was sich ändert (nur mit Schalter `PANEL_DATENKERN_ENABLED`)

- Eingangsbestätigung legt **kein Passwort** mehr an und schickt keins.
- Neue Kunden: Einladungslink `…/auth/customer?returnTo=%2Fkunde%23<Auftrag>&step=link#setup=<Token>`.
  - 24 Stunden gültig, einmal nutzbar. Token nur im URL-Hash.
  - Gespeichert nur als SHA-256-Hash (`token_sealed` leer, keine entschlüsselbare Kopie).
  - Link und verschlüsselte Mail in derselben Transaktion.
  - GET/HEAD (Mail-Scanner, Vorschau) verbrauchen nichts. Bestätigen allein öffnet keine Kundendaten.
  - Konto entsteht erst mit dem Passwort-POST des Kunden (vorhandener Ablauf `customer-auth.mjs`).
- Bestandskunden: nur Login-Link, Konto unverändert.
- Schalter aus: genau wie heute (7-Zeichen-Passwort in der Mail).

## Warum so

- Einladungsablauf existiert im Panel seit vor dem 28.11.2026 (Hash im Link, 24 h, Ratenbegrenzung, Verbrauch erst beim Passwort). Wiederverwendet statt neu gebaut: weniger neue Sicherheitslogik.
- Hinter dem Schalter: Ein Merge ändert live nichts.

## Tests (zuerst rot, dann grün)

`tests/kundenweg-einladung.test.mjs`, synthetischer Testkunde, kein echter Versand:
- K5.1 Einladung statt Passwort, Hash-only, GET verbraucht nicht, Konto erst nach Passwort, Link danach nur Login, Mandantentrennung (nur eigene Anfrage, fremde 403), Bestandskunde nur Login-Link.
- K5.2 Ablauf nach 24 h, falscher Token 401.
- K5.3 Schalter aus unverändert.
- K5.4 Konfigurator-Testanfrage: Testauftrag (TEST-Nummer) als neue Anfrage „Preise prüfen“ im Testbereich (dort „Heute“), Wunschtag als Terminwunsch (`desiredDate`), kein Termin ohne Freigabe, keine Mail, kein Konto, keine echte Adresse (auch nicht in den Rohdaten). Kundenansicht (Betreiber-Vorschau) zeigt Konfiguration und Status nur dieses Testauftrags.

## Kundenweg Schritt für Schritt (Stand Draft)

| Schritt | Stand |
|---|---|
| Anfrage aus Konfigurator | nur Test (Webseite #126 sendet `test: true`) → Testauftrag im Testbereich (K5.4) |
| Heute | Testauftrag erscheint als neue Anfrage im Testbereich. Postfach (E-Mail) bleibt leer: Testanfragen schicken keine Mail. |
| Termin | Wunschtag Mo–Fr kommt als Terminwunsch an; Termin setzt nur der Betreiber, verbindlich erst mit Kundenunterschrift (Bestand) |
| Kundenkonto | nur über Einladungslink, kein Vorab-Passwort (K5.1–K5.3) |
| Kundenlogin | Konfiguration (Paket, Notiz mit Zustand und Richtwert) und Status im Kundenbereich (K5.1, K5.4) |
| Webseite | keine Änderung nötig: Konfigurator und Hinweis „Konto erst nach E-Mail-Bestätigung“ stehen in #126 |

## Offen (gesammelt)

| Punkt | Stand |
|---|---|
| Anti-Enumeration, Ratenbegrenzung | Bestand (`customer-auth.mjs`), nicht neu getestet |
| Konfigurator-Anfrage → Heute/Postfach | Konfigurator sendet weiter nur Testanfragen (Testbereich), solange V10 zu ist |
| Angebot/Termin verbindlich erst mit Kundenunterschrift, Übergabe-Assistent ohne Vorbelegung, Rechnung nach Übergabe + Inhaber-Freigabe, Bewertungsbitte (Einwilligung + Inhaber-Klick, max. 1), KI nur Entwürfe, kein Hard-Delete, Fotos ohne Kennzeichen/EXIF | nicht in diesem PR; Bestand im Panel von Muse zu prüfen |
| Anrede Sie/Du in der Mail | Text vorläufig „Sie“ wie bisher, final nach Lars |
| Einladung abgelaufen | Kunde fordert neuen Link über „Passwort vergessen?“ (Bestand) |
