# White-Gloss Panel für Android und iOS

Die App startet auf https://panel.white-gloss.de/ und verwendet den dortigen Login. Der native Mischrechner nutzt die Rechenfunktion aus dem Panel und funktioniert ohne Internet. Ein Wechsel zum Rechner hält das Panel im Speicher.

## Build

Aus dem geklonten Repository im Verzeichnis `mobile` arbeiten. Mit Node 22.23 oder neuer zuerst `npm install`, dann `npx expo install --check` ausführen. Die Plattformerzeugung erfolgt mit `npx expo prebuild`. Für Android wird das Android SDK benötigt, für iOS ein Mac mit Xcode und CocoaPods. Der PR-Prüflauf erzeugt ein Android-Testpaket und baut die iOS-Simulator-App.

Für einen Store-Build das Projekt im eigenen Expo-Konto verknüpfen und mit EAS CLI `eas build --profile production --platform all` ausführen. Die Kennung `de.whitegloss.panel` ist ein Projektvorschlag. Vor der ersten Reservierung mit vorhandenen Store-Einträgen abgleichen. Apple-Team, Zertifikate und Android-Uploadschlüssel über die eigenen Entwicklerkonten verwalten.

## Abnahme vor Einreichung

Auf iPhone und Android mit einem Testkonto den vollständigen Login, Sitzungswechsel und Logout, Kamera und Fotoauswahl, Unterschrift, Dokumentanzeige und -download sowie externe Anmeldedienste prüfen. Externe Links öffnen sich im Systembrowser, dessen Sitzung getrennt sein kann. Echte Kundenaktionen dürfen dabei nicht ausgelöst werden. Store-Beschreibung, Datenschutzangaben, Screenshots und Testzugang auf Basis des geprüften Funktionsumfangs ergänzen.
