# Anbindungen: einfach hinzufuegen, alles einstellen

Anbindungen verbinden die Firmen-App mit dem Panel und mit externen Zielen.
Jede Firma pflegt ihre Anbindungen in ihrer `profil.json`
(`mobile/firmen/<firma>/profil.json`, Feld `anbindungen`). Dafuer ist kein
App-Code noetig: Eintrag ergaenzen, pruefen, fertig.

## Die drei Arten

| Art | Wofuer | Wo oeffnet es sich |
|---|---|---|
| `buchung` | Gefuehrter Buchungsablauf aus einzeln einstellbaren Schritten | Schritte in der App, optionale Ziele im Panel oder Browser |
| `panel-seite` | Eine Seite des Firmenpanels in der App | WebView der App |
| `externer-link` | Telefon, E-Mail, Anfahrt und Co. | Systembrowser bzw. passende App |

## Beispiel: Buchungsablauf plus zwei Links

```json
"anbindungen": [
  {
    "id": "buchung",
    "titel": "Online-Buchung",
    "beschreibung": "Vom Wunsch bis zur Bestaetigung.",
    "art": "buchung",
    "schritte": [
      { "id": "leistung", "titel": "Leistung waehlen", "beschreibung": "Paket und Fahrzeug festlegen." },
      { "id": "termin", "titel": "Termin waehlen", "beschreibung": "Wunschtermin angeben.", "ziel": "/termine" },
      { "id": "daten", "titel": "Daten eingeben", "beschreibung": "Kontakt- und Fahrzeugdaten hinterlegen." },
      { "id": "bestaetigung", "titel": "Bestaetigung erhalten", "beschreibung": "Anfrage wird gespeichert, Antwort per E-Mail." }
    ]
  },
  { "id": "anruf", "titel": "Werkstatt anrufen", "beschreibung": "Direkter Draht bei Fragen.", "art": "externer-link", "ziel": "tel:+4930123456" },
  { "id": "termine", "titel": "Meine Termine", "beschreibung": "Gebuchte Termine im Panel ansehen.", "art": "panel-seite", "ziel": "/termine" }
]
```

## Alle Felder im Ueberblick

- `id`: Kleinbuchstaben, Zahlen, Bindestriche (z. B. `buchung`, `meine-termine`). Pro Firma einmalig, Schritt-Kennungen zusaetzlich pro Ablauf einmalig.
- `titel`, `beschreibung`: die angezeigten Texte. Beschreibung hoechstens 500 Zeichen.
- `art`: eine der drei Arten aus der Tabelle oben.
- `ziel`: bei `panel-seite` Pflicht, ein Pfad auf der Panel-Adresse wie `/termine` (kein `..`, kein Leerzeichen, kein Backslash). Bei `externer-link` Pflicht, `https:`, `tel:` oder `mailto:` ohne Zugangsdaten und ohne Leerzeichen (z. B. `tel:+4930123456`). Bei Buchungsschritten optional: ohne `ziel` ist der Schritt eine abhakbare Anleitung und funktioniert auch offline, mit `ziel` oeffnet er zusaetzlich die Panel-Seite (Pfad wie `/termine`) oder den externen Link.
- `schritte` (nur `buchung`): 1 bis 20 Schritte in genau der angezeigten Reihenfolge.

## Pruefen

1. Im Ordner `mobile`: `npm run firma -- <firma>` laeuft und lehnt ungueltige Profile mit deutscher Fehlermeldung ab.
2. `npm test` prueft Anbindungen, Navigation und Mischrechner.
3. App starten, unten auf „Anbindungen“ tippen: Buchungsschritte abhaken, Ziele oeffnen, zurueck zum Panel wechseln.

## Neue Art hinzufuegen (fuer die Entwicklung)

Eine vierte Anbindungsart braucht Code an vier Stellen: Art in `mobile/anbindungen/registry.mjs` (`ANBINDUNGS_ARTEN`) aufnehmen, Pruefung in `pruefeAnbindung` ergaenzen, Anzeige in `mobile/App.jsx` bauen, Validierung in `mobile/company.cjs` spiegeln und Tests in `mobile/anbindungen.test.mjs` erweitern.
