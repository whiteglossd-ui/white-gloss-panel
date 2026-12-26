// Versionierter Erklärungstext. Änderungen erfordern eine neue Dokumentversion und Unterschrift.
export const REMOTE_HANDOVER_VERSION = "2026-10-29.v1";
export function remoteHandoverText(kind) {
  return kind === "return"
    ? "Ich bevollmächtige die genannte Person, das in diesem Dokument bezeichnete Fahrzeug für mich von White Gloss entgegenzunehmen. Ich habe das Rückgabeprotokoll einschließlich Zustandsangaben, Fotos, offener Punkte und ausgeführter Leistungen geprüft und bestätige die dokumentierte Übergabe. Gesetzliche Rechte bleiben unberührt."
    : "Ich bevollmächtige die genannte Person, das in diesem Dokument bezeichnete Fahrzeug für mich an White Gloss zu übergeben. Ich habe das Annahmeprotokoll einschließlich Zustandsangaben, Fotos und dokumentierter Übergabedaten geprüft und bestätige die dokumentierte Übergabe. Gesetzliche Rechte bleiben unberührt.";
}
// Kontaktlos mit Unterschrift vorab im Kundenzugang: Der Kunde hat die Übergabe erlaubt, das Protokoll aber noch nicht gesehen. Genau das steht hier.
export const PRIOR_HANDOVER_VERSION = "2026-12-26.vorab1";
export function priorHandoverText(kind) {
  return kind === "return"
    ? "Der Kunde hat die kontaktlose Rückgabe und die Schlüsselregelung vorab in seinem Kundenzugang digital unterschrieben. White Gloss hat das Fahrzeug ohne den Kunden zurückgegeben und dieses Protokoll allein ausgefüllt. Der Kunde erhält das Protokoll und kann sein Fahrzeug danach in Ruhe prüfen. Seine Unterschrift vorab ist keine Abnahme der Arbeiten. Gesetzliche Rechte bleiben unberührt."
    : "Der Kunde hat die kontaktlose Übergabe und die Schlüsselregelung vorab in seinem Kundenzugang digital unterschrieben. White Gloss hat das Fahrzeug ohne den Kunden übernommen und dieses Protokoll allein ausgefüllt. Der Kunde erhält das Protokoll und kann es danach in Ruhe prüfen. Gesetzliche Rechte bleiben unberührt.";
}
