# Android-Updatekanal

Die manuell installierte App **White-Gloss Panel Test** fragt `https://panel.white-gloss.de/android/version.json` ohne Anmeldung ab. Der Kanal gilt für das Android-Paket `de.whitegloss.werkstatt.panelnext`. Die ursprüngliche Vollbild-APK mit anderer Paket-ID wird nicht ersetzt.

Die öffentliche JSON-Antwort zeigt ausschließlich auf das signierte Installationspaket der aktiven Version. Der Kanal fügt vor der Panel-Anmeldung nur die beiden in `server/android-release.mjs` exakt festgelegten Pfade hinzu. Login, Sitzungen und Kundendateien bleiben unverändert. Änderungen am Web-Panel werden weiter unabhängig vom APK-Update beim Öffnen geladen.

Für eine neue Version zuerst dieselbe Paket-ID, einen höheren `versionCode` und die Signaturkontinuität mit der bisherigen APK prüfen. Nur die fertige signierte APK unter dem versionsbezogenen Namen in `public/` aufnehmen. Danach den Versionscode und den Dateinamen in `server/android-release.mjs` sowie die Prüfdaten in `tests/android-release.test.mjs` aktualisieren. Keystore und Passwörter bleiben außerhalb des Projekts.

Der reguläre Panel-Release veröffentlicht Manifest und APK im selben Paket. Anschließend beide Pfade ohne Cookie abrufen, den MIME-Typ, die Dateiprüfsumme und den aktiven Commit kontrollieren. Die App meldet eine höhere APK-Version. Der Nutzer öffnet den Download und bestätigt die Installation auf Android.
