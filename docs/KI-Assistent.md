# KI-Assistent (Sprache und Text)

Schwebender Knopf **„KI-Assistent“** unten rechts im Betreiber-Panel (Handy: über der unteren Leiste).

## Was er kann

- **Interne Aufgabe vorbereiten:** „Aufgabe: morgen Material bestellen“ oder „Trag mir für Freitag eine Aufgabe ein: Stühle reinigen“. Erst „Geprüft speichern“ legt sie an. Eine datierte Aufgabe erscheint im Tagesplaner; ohne ausdrücklich gewählte Erinnerung gibt es keine Benachrichtigung.
- **Angebotsvorschau öffnen:** „Angebotsentwurf“ übernimmt die aktuell geöffnete Anfrage oder zeigt passende offene Preisprüfungen. Mit „Angebotsentwurf für WG-000321“ lässt sich gezielt suchen. Die Vorschau zeigt nur vorhandene Positionen und Preisgrundlagen; fehlende Preise bleiben offen. „Preisprüfung öffnen“ wechselt zum bestehenden Formular. Nichts wird automatisch gespeichert, freigegeben oder verschickt.
- Die beiden Befehle und die Schnellwahl funktionieren als Texteingabe auch ohne KI-Schlüssel. Für das Diktat gelten weiterhin die gewählten Spracheinstellungen.

- **Nachrichten an Kunden vorbereiten:** WhatsApp, E-Mail oder Portal-Chat.
  Beispiel: „Schreib Frau Müller per WhatsApp, ich hole das Auto um 9 Uhr ab.“
- **Kunde oder Auftrag öffnen:** „Öffne Müller“.
- **Bereich öffnen:** „Zeig den Kalender“, „Belege“, „Einstellungen“.
- **Antwort vorlesen** (Schalter im Fenster, Sprachausgabe des Geräts, kostenlos).

## Sicherheitsregeln

- Der Assistent **sendet nie selbst**. Er zeigt eine bearbeitbare Entwurfskarte.
  Gesendet wird erst mit „Per … an … senden“, über die bestehenden Versandwege
  (`/api/whatsapp/reply`, `/api/mailbox/send`, `/api/chats/t/:id/message`) mit
  deren Prüfungen (24-Stunden-Regel bei WhatsApp, Versand-ID gegen Doppelversand).
- Passen mehrere Kunden, muss der richtige ausgewählt werden.
- An den KI-Anbieter geht **nur der Befehl** (plus aktuelles Datum). Kunden werden
  lokal im Panel gesucht (Kundenkartei, Aufträge, WhatsApp-Verläufe).
- Voraussetzung: KI-Verbindung mit Datenfreigabe in den Einstellungen.

## Spracheingabe

1. **Mistral Voxtral** (empfohlen): Einstellungen → „KI-Assistent · Spracherkennung“.
   Mistral-Schlüssel eintragen, Freigabe ankreuzen, „Verbindung prüfen“.
   Die Prüfung liest die Modellliste von Mistral und nennt verfügbare Voxtral-Modelle,
   falls das eingetragene Modell nicht existiert. Kosten laut Mistral ca. 0,003–0,0035 $ pro Minute.
   Aufnahme max. 60 s / 10 MB. Nur die Aufnahme des Befehls wird übertragen.
2. **Ersatz:** Browser-Diktat (Web Speech API), falls Mistral nicht eingerichtet ist
   oder fehlschlägt. Auf Android läuft es über Google, auf iPhone ist es in der
   Home-Bildschirm-App nicht immer verfügbar.
3. **Immer möglich:** Mikrofon der Handy-Tastatur im Textfeld.

Nur die Panel-Seite `/` darf das Mikrofon anfragen (`Permissions-Policy: microphone=(self)`).
Kundenseiten bleiben gesperrt.

## Technik

- Server: `server/ki-assistent.mjs` (`/api/ki-assistent`, `/plan`, `/transcribe`, `/voice-settings`, `/voice-check`).
- Oberfläche: `public/ki-assistent.js`, `public/ki-assistent.css`.
- Tabelle `ki_voice_settings` (Schlüssel verschlüsselt wie die übrigen Zugangsdaten).
- Tests: `tests/ki-assistent.test.mjs`, `tests/ki-assistent-ui.test.mjs`.
