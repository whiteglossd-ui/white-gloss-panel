# Claude-Zugang und Startbildschirm-Widget

Stand: 17.12.2026. Ergänzt [WG-MCP-001](WG-MCP-001.md). Nur lesend, standardmäßig aus.

## Umfang

- Zweiter fest registrierter OAuth-Client „Claude“ neben der bestehenden ChatGPT-Verbindung.
  Die Rücksprungadresse ist im Code fest: `https://claude.ai/api/mcp/auth_callback`.
- Werkzeug `panel_widget`, ohne Eingaben, **nur für den Claude-Client** sichtbar und aufrufbar:

| Bereich | Inhalt |
| --- | --- |
| `appointments` | Bestätigte Termine vom Monatsersten bis 45 Tage voraus, höchstens 60; kommende zuerst behalten |
| `orders` | Zahl und Status laufender Aufträge, die 20 zuletzt geänderten mit nächstem Schritt |
| `mail` | Zahl ungelesener E-Mails im Posteingang, die 8 neuesten mit Absender und Betreff, ohne Text |
| `whatsapp` | Zahl ungelesener Nachrichten, 8 Unterhaltungen mit Name und Textanfang (140 Zeichen), ohne Telefonnummer |
| `news` | Bis zu 8 Schlagzeilen aus einem RSS-/Atom-Feed, sofern eingerichtet |

**Erweiterter Datenumfang:** E-Mails und WhatsApp-Nachrichten erscheinen hier auch ohne Auftrag.
Die Zustimmungsseite nennt das. ChatGPT erhält diese Daten weiterhin nicht. Ausgeschlossen bleiben Testdaten,
Papierkorb sowie gesperrte und anonymisierte Kunden. Die Zahlen können deshalb kleiner sein als im Panel.
Die Abfrage setzt keine Lesemarkierung und versendet nichts.

## Einrichten nach dem Release

1. In `/etc/white-gloss-panel/environment` ergänzen:
   - `PANEL_MCP_CLAUDE_CLIENT_ID`: frei gewählte Kennung, 16 bis 128 Zeichen aus `A-Z a-z 0-9 . _ -`,
     verschieden von `PANEL_MCP_CLIENT_ID`. Sie ist kein Passwort; Zugriff entsteht erst durch die Betreiberzustimmung.
   - `PANEL_WIDGET_NEWS_URL` (optional): endgültige HTTPS-Adresse eines RSS- oder Atom-Feeds. Weiterleitungen werden abgelehnt.
   - Vorhandene Werte, auch die der ChatGPT-Verbindung, unverändert lassen. `PANEL_MCP_ENABLED` muss `true` sein.
2. Dienst neu starten: `systemctl restart white-gloss-panel.service`.
3. In Claude einen eigenen Connector anlegen: Name `White-Gloss Panel`, Adresse `https://panel.white-gloss.de/mcp`,
   Anmeldung OAuth mit eigenem Client, Client-ID aus Schritt 1, kein Client-Secret.
4. Im Panel als Betreiber angemeldet sein und „Lesezugriff erlauben“ wählen.

Die Freigabe endet nach 30 Tagen, danach in Claude neu verbinden.

## Abschalten

`PANEL_MCP_CLAUDE_CLIENT_ID` entfernen und den Dienst neu starten. Bestehende Claude-Tokens sind dann sofort ungültig,
ChatGPT bleibt verbunden.

## Belegstand

Automatische Tests mit künstlichen Daten: `tests/mcp-widget.test.mjs`. Noch offen: Release, Servereintrag,
echte Anmeldung aus Claude und Abruf mit echten Daten.
