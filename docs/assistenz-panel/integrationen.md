# Offizielle Integrationswege und Grenzen

Geprüft am 16.11.2026. Diese Recherche belegt verfügbare Anbieterwege, nicht vorhandene White-Gloss-Zugänge oder eine erfolgreiche Live-Verbindung.

## ChatGPT ohne API-Schlüssel

OpenAI unterstützt inzwischen die Nutzung eines ChatGPT-Tarifs in teilnehmenden Apps. Für die Website-Integration beschreibt OpenAI einen begrenzten Partnerzugang mit registrierter Client-ID und festen Callback-URLs. Für das gehostete Panel ist eine solche Registrierung nicht nachgewiesen. Das ist der konkrete fehlende Zugang; ein normales ChatGPT-Abo allein stellt keine beliebige Web-App-Schnittstelle bereit.

Die Open-Source-/lokale Variante verwendet einen eigenen Token-Sharing-Ablauf und verweist gehostete Anwendungen auf den Partnerweg. Das öffentlich sichtbare Repository macht den Produktionsserver nicht zu einer lokalen Desktopanwendung. Vorhandene MCP-Verbindung: ChatGPT liest Paneldaten; daraus folgt kein ChatGPT-Inferenzzugang für das Panel.

Nach Zulassung: eigener OIDC-/PKCE-Adapter, exakte erlaubte Callback-URL, explizite Tarifnutzungsberechtigung, geschützte Tokens, Refresh/Widerruf, begrenzter Kontext, prüfbare Vorschläge. Bis dahin werden lokale Antwortvorlagen und Eingabeparser klar als lokale Funktionen bezeichnet. Keine Wiederverwendung von ChatGPT-Cookies, Sitzungstokens oder Codex-Zugangsdaten.

Quellen: [ChatGPT-Tarif in anderen Apps](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites), [Website-Integration](https://developers.openai.com/siwc/website), [OSS und lokale Anwendungen](https://developers.openai.com/siwc/token-sharing-open-source).

## Gboard und Erinnerungen

Gboard kann die normalen Panel-Textfelder befüllen. Die Verarbeitung der Sprache liegt bei Tastatur und Gerät, nicht bei der Web-App. Google dokumentiert lokale Verarbeitung für bestimmte erweiterte Diktatfunktionen auf Pixel 6 und neuer, mit Ausnahmen. Keine pauschale lokale/offline Zusage für jedes Handy.

Ein Web-App-Reminder besteht aus gespeicherter Fälligkeit, Betreiber-Push und einem Ton in der geöffneten App. Bei Offlinezustand, beendetem Browser oder Betriebssystembeschränkungen ist kein exakt pünktlicher Systemwecker gewährleistet. Der vorhandene Wartungslauf prüft alle 15 Minuten plus kleine Verzögerung; ein Backendstatus „angenommen“ bedeutet nicht „auf dem Handy angezeigt“.

Quellen: [Gboard-Diktat](https://support.google.com/gboard/answer/11197787?hl=en-GG), [W3C Push API](https://w3c.github.io/push-api/).

## Mehrere Kalender und FamilyWall

Google-Familienkalender und FamilyWall sind getrennte Produkte. Google-Kalender können mit den tatsächlich gewährten Leserechten eingebunden werden. Lesender Import wird vom bisherigen schreibenden Geschäftskalenderweg getrennt. Für die Kalenderliste und fremde/geteilte Ereignisse können zusätzliche OAuth-Leserechte und eine erneute Anmeldung nötig sein.

Google-Synchronisierung benötigt vollständige Pagination, einen eigenen Synchronisationsstand pro Quelle und kontrollierten Neuabgleich bei ungültigem Sync-Token. Externe Quellen bekommen Namen, Farbe und Zeitstempel; ihre Ereignisse verändern keine Kundenaufträge.

FamilyWall dokumentiert einen iCal-Link zur Anzeige seiner Termine in Google. Google-Kalender innerhalb FamilyWall zu übernehmen ist eine Premiumfunktion. Eine belastbare öffentliche FamilyWall-Schreib-API wurde nicht gefunden. Praktischer Weg: tatsächlichen FamilyWall-Link privat in Google abonnieren und diesen Kalender im Panel auswählen. Aktualisierungstakt und Richtung werden durch diese Anbieter bestimmt; keine Echtzeit-/Zweiwegegarantie.

Quellen: [Google-Familienkalender](https://support.google.com/calendar/answer/7157782?hl=en), [OAuth-Scopes](https://developers.google.com/workspace/calendar/api/auth), [Inkrementelle Synchronisation](https://developers.google.com/workspace/calendar/api/guides/sync), [FamilyWall in Google](https://support.familywall.com/en/support/solutions/articles/47001239518-display-familywall-events-in-google-calendar), [Google in FamilyWall](https://support.familywall.com/en/support/solutions/articles/47001239551-add-google-calendars-in-familywall-premium-).

## WhatsApp-Belege

Der automatische Weg erfordert eine eingerichtete WhatsApp Business Platform mit signierten Webhooks und passendem Medienzugriff. Wiederholte Webhooks müssen denselben Import wiederverwenden. Eingehende Dateien bleiben zunächst intern und ungeprüft; keine automatische Buchung oder Kanzleifreigabe. Automatik gilt nur für ausdrücklich ausgewählte Belegquellen, nicht für beliebige Kundenfotos.

Die Schnittstelle erlaubt keinen allgemeinen Zugriff auf persönliche WhatsApp-Chats. Business-App-Coexistence und begrenzte Historienübernahme verlangen geeignetes Onboarding. Als separater späterer Geräteweg kann eine installierte PWA ausdrücklich geteilte Dateien empfangen; das ist eine bewusste Übergabe und kein heimlicher Hintergrundimport. Dafür sind sicherer Upload, Sitzungsprüfung und ein Datenschutzkonzept ohne unverschlüsselte Offline-Dateipufferung nötig.

Quellen: [WhatsApp-Webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview/), [Business-App-Onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/), [Web Share Target](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target). Meta-Medien-Detailseiten waren bei der Recherche mit HTTP 429 begrenzt; zusätzliche Parameter oder Dateigrenzen werden daraus nicht behauptet. Die Implementierung muss die vorhandenen geprüften Download- und Dateigrenzen erhalten.
