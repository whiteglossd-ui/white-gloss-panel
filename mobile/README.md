# Firmen-App für Android und iOS

## Neue Firma einrichten

1. Unter `mobile/firmen` den Ordner `white-gloss` kopieren. Die Kopie nach der neuen Firma benennen, etwa `mein-betrieb`.
2. In deren `profil.json` den App-Namen, Expo-Projektnamen (`slug`), die HTTPS-Adresse des Firmenpanels, die beiden Store-Kennungen und die Berechtigungstexte eintragen. Eine bereits veröffentlichte App behält ihre Kennungen für Updates.
3. Das eigene App-Symbol als quadratische PNG-Datei mit 1024 Pixeln im neuen Ordner ablegen. `icon` auf `./icon.png` setzen. `accent`, `background` und `text` steuern die Farben der nativen Bedienelemente. `calculator` schaltet den Mischrechner ein oder aus.
4. Im Ordner `mobile` mit `npm run firma -- mein-betrieb` prüfen und auswählen. `npm run firma` zeigt die gespeicherten Profile. Die Auswahl in `firmen/aktiv.json` für den Build mit einchecken. Bei parallelen Builds kann der jeweilige Build-Prozess die Auswahl über `PANEL_FIRMA` setzen. Für EAS lokal und im Remote-Build dieselbe Auswahl verwenden.
5. Für EAS jede Firma mit ihrem eigenen Projekt verknüpfen und dessen UUID im Profil als `easProjectId` eintragen. Entwicklerkonten und Signaturschlüssel gehören zum jeweiligen Store-Projekt.

Die Panel-Adresse bestimmt, welches Backend die App öffnet. Logo und Farben innerhalb der Webseite, Leistungen, Dokumente, E-Mails, Benutzer und Kundendaten kommen aus dieser Panel-Installation. Für einen anderen Betrieb eine eigene entsprechend eingerichtete Installation oder einen mandantenfähigen Dienst bereitstellen. Das Auswählen eines App-Profils legt keine Datenbank oder Benutzer an.

## Anbindungen und Buchungsablauf

Anbindungen sind Einträge in der `anbindungen`-Liste der `profil.json`: der geführte Buchungsablauf (`buchung` mit einzeln einstellbaren Schritten), Panel-Seiten in der App (`panel-seite`) und externe Links (`externer-link`, etwa Telefon oder Anfahrt). Titel, Texte, Reihenfolge und Ziele stehen pro Firma im Profil. Neue Anbindung: Eintrag ergänzen, `npm run firma -- <firma>` und `npm test` laufen lassen. Die vollständige Anleitung mit allen Feldern steht in [`anbindungen/README.md`](anbindungen/README.md).

## Android-Test mit Testbetrieb

Zum Ausprobieren gibt es das Profil `testbetrieb` (`mobile/firmen/testbetrieb/profil.json`). Es zeigt auf dasselbe Webpanel, trägt aber eigene App-Kennungen (`de.whitegloss.panel.test`) und Testfarben — die Test-App lässt sich also parallel zur späteren Produktions-App installieren. Das Webpanel selbst bleibt unverändert; für alle Testläufe ein separates Testkonto mit Testdaten verwenden, niemals echte Kundenaktionen auslösen.

Schnelltest ohne Build (Expo Go): Im Ordner `mobile` `npm install` ausführen, dann `PANEL_FIRMA=testbetrieb npx expo start` starten und den QR-Code mit der Expo-Go-App auf dem Android-Gerät scannen.

Testpaket als APK: Mit `npm run firma -- testbetrieb` das Testprofil wählen, dann `eas build --profile preview --platform android` ausführen und die APK auf dem Gerät installieren. Danach mit `npm run firma -- white-gloss` wieder das Produktionsprofil wählen.

Testprotokoll für einen kompletten Durchlauf: Login mit Testkonto, Sitzungswechsel und Logout, Buchungsablauf Schritt für Schritt abhaken, alle weiteren Formulare ganz normal über die Menüleiste unten (Anbindungen → Panel-Start) erreichen und ausfüllen, Mischrechner im Flugmodus prüfen, Kamera und Fotoauswahl testen. Auffälligkeiten als Issue mit Schritt, Gerät und Screenshot festhalten — sie fließen in den Vollausbau zum CRM-System ein.

## Build

Aus dem geklonten Repository im Verzeichnis `mobile` arbeiten. Mit Node 22.23 oder neuer zuerst `npm install`, dann `npx expo install --check` ausführen. Die Plattformerzeugung erfolgt mit `npx expo prebuild`. Für Android wird das Android SDK benötigt, für iOS ein Mac mit Xcode und CocoaPods. Der PR-Prüflauf erzeugt ein Android-Testpaket und baut die iOS-Simulator-App.

Für einen Store-Build das Projekt im eigenen Expo-Konto verknüpfen und mit EAS CLI `eas build --profile production --platform all` ausführen. Die Kennungen des Firmenprofils verwenden. Vor der ersten Reservierung mit vorhandenen Store-Einträgen abgleichen. Apple-Team, Zertifikate und Android-Uploadschlüssel über die eigenen Entwicklerkonten verwalten.

## Abnahme vor Einreichung

Auf iPhone und Android mit einem Testkonto den vollständigen Login, Sitzungswechsel und Logout, Kamera und Fotoauswahl, Unterschrift, Dokumentanzeige und -download sowie externe Anmeldedienste prüfen. Externe Links öffnen sich im Systembrowser, dessen Sitzung getrennt sein kann. Echte Kundenaktionen dürfen dabei nicht ausgelöst werden. Store-Beschreibung, Datenschutzangaben, Screenshots und Testzugang auf Basis des geprüften Funktionsumfangs ergänzen.
