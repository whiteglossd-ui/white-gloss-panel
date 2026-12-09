# White-Gloss Panel für Android · 0.5.0

Android-App für de.whitegloss.werkstatt.panelnext. Der Schnellzugriff „Benachrichtigungen“ registriert das angemeldete Betreibergerät. „Testmeldung jetzt“ fordert einen Versand vom Panel gezielt an dieses Gerät an. Die App zeigt den letzten verarbeiteten Push an. Nachrichten, Kalender und E-Mail verwenden getrennte Android-Kanäle.

## Build und Veröffentlichung

Der GitHub-PR-Check baut die Debugvariante mit synthetischen Firebase-Ressourcen. Für den Release die echte Firebase-Android-Konfiguration für diese Paket-ID in app/google-services.json bereitstellen. Auf dem Hostinger-VPS den Pfad zur geschützten Messaging-Dienstkontodatei in WG_FCM_CREDENTIALS_FILE für Panel und Hintergrundprozess setzen. Beide Komponenten benötigen dasselbe Firebase-Projekt.

Mit JDK 17 oder 21, Android SDK 35 und Gradle 8.9 von hier gradle :app:assembleRelease ausführen. Die APK im bestehenden Signierprozess signieren. Das Signaturzertifikat mit dem der produktiven Version 0.4.1 vergleichen und das Update auf dem Testgerät installieren. Der Releaseweg steht in ../docs/Android-Updates.md. Die Geräteabnahme umfasst die Testmeldung, einen Testauftrag und das Antippen der Benachrichtigung bei gesperrtem Display.
