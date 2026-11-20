// Anbindungen der Firmen-App: einfach erweiterbar, pro Firma einstellbar.
//
// Eine Anbindung ist ein Eintrag in der `anbindungen`-Liste des Firmenprofils
// (`mobile/firmen/<firma>/profil.json`). Es gibt drei Arten:
//
// - `buchung`: gefuehrter Buchungsablauf aus einzeln einstellbaren Schritten.
//   Jeder Schritt hat Titel, Erklaerung und optional ein `ziel` (Panel-Seite
//   oder externer Link). Ohne `ziel` dient der Schritt als abhakbare Anleitung
//   und funktioniert auch offline.
// - `panel-seite`: oeffnet eine Seite des Firmenpanels in der App (WebView).
//   Das `ziel` ist ein Pfad auf der Panel-Adresse, z. B. `/termine`.
// - `externer-link`: oeffnet einen Link im Systembrowser bzw. in der
//   passenden App (Telefon, E-Mail, Anfahrt). Erlaubt sind `https:`,
//   `tel:` und `mailto:` ohne Zugangsdaten und ohne Leerzeichen.
//
// Neue Anbindung hinzufuegen: Eintrag in die `profil.json` der Firma schreiben,
// `npm run firma -- <firma>` und `npm test` laufen lassen, fertig. Die
// ausfuehrliche Anleitung steht in `mobile/anbindungen/README.md`.

export const ANBINDUNGS_ARTEN = ['buchung', 'panel-seite', 'externer-link'];

const KENNUNG_MUSTER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_TEXT = 500;
const MAX_ZIEL = 300;

function textFeld(eintrag, feld, max = MAX_TEXT) {
  const wert = eintrag[feld];
  if (typeof wert !== 'string' || !wert.trim() || wert.length > max) {
    throw new Error(`Anbindung: ${feld} fehlt oder ist zu lang.`);
  }
  return wert.trim();
}

// Prueft ein Ziel. Panel-Seiten sind Pfade auf der eigenen Panel-Adresse
// (z. B. `/termine`), externe Ziele brauchen https/tel/mailto.
export function zielErlaubt(ziel, { extern = false } = {}) {
  if (typeof ziel !== 'string' || !ziel || ziel.length > MAX_ZIEL) return false;
  if (ziel.startsWith('/')) {
    if (!/^\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*$/.test(ziel)) return false;
    if (ziel.includes('..') || ziel.includes('\\') || /\s/.test(ziel)) return false;
    return true;
  }
  if (!extern) return false;
  if (/\s/.test(ziel)) return false;
  if (!/^(https:|tel:|mailto:)/.test(ziel)) return false;
  try {
    const url = new URL(ziel);
    if (url.username || url.password) return false;
    if (url.protocol === 'https:' && !url.hostname.includes('.')) return false;
    return true;
  } catch {
    return false;
  }
}

function pruefeSchritt(schritt, benutzt) {
  if (!schritt || typeof schritt !== 'object' || Array.isArray(schritt)) {
    throw new Error('Buchungsablauf: Schritt fehlt.');
  }
  const id = textFeld(schritt, 'id', 60);
  if (!KENNUNG_MUSTER.test(id)) throw new Error(`Buchungsablauf: ungueltige Schritt-Kennung ${id}.`);
  if (benutzt.has(id)) throw new Error(`Buchungsablauf: Schritt ${id} ist doppelt.`);
  benutzt.add(id);
  const normalisiert = { id, titel: textFeld(schritt, 'titel', 120), beschreibung: '' };
  if (schritt.beschreibung !== undefined) normalisiert.beschreibung = textFeld(schritt, 'beschreibung');
  if (schritt.ziel !== undefined) {
    if (!zielErlaubt(schritt.ziel, { extern: true })) {
      throw new Error(`Buchungsablauf: unsicheres Schritt-Ziel bei ${id}.`);
    }
    normalisiert.ziel = schritt.ziel;
  }
  return normalisiert;
}

// Prueft einen einzelnen Anbindungs-Eintrag und gibt die bereinigte Fassung
// zurueck. Wirft einen deutschsprachigen Fehler bei ungueltigen Angaben.
export function pruefeAnbindung(eintrag) {
  if (!eintrag || typeof eintrag !== 'object' || Array.isArray(eintrag)) {
    throw new Error('Anbindung: Eintrag fehlt.');
  }
  const id = textFeld(eintrag, 'id', 60);
  if (!KENNUNG_MUSTER.test(id)) throw new Error(`Anbindung: ungueltige Kennung ${id}.`);
  const art = textFeld(eintrag, 'art', 20);
  if (!ANBINDUNGS_ARTEN.includes(art)) throw new Error(`Anbindung ${id}: unbekannte Art ${art}.`);
  const normalisiert = {
    id,
    titel: textFeld(eintrag, 'titel', 120),
    beschreibung: textFeld(eintrag, 'beschreibung'),
    art,
  };
  if (art === 'buchung') {
    if (!Array.isArray(eintrag.schritte) || eintrag.schritte.length === 0 || eintrag.schritte.length > 20) {
      throw new Error(`Anbindung ${id}: Buchungsablauf braucht 1 bis 20 Schritte.`);
    }
    const benutzt = new Set();
    normalisiert.schritte = eintrag.schritte.map(schritt => pruefeSchritt(schritt, benutzt));
  } else if (art === 'panel-seite') {
    if (!zielErlaubt(eintrag.ziel)) {
      throw new Error(`Anbindung ${id}: Ziel muss ein Panel-Pfad wie /termine sein.`);
    }
    normalisiert.ziel = eintrag.ziel;
  } else if (typeof eintrag.ziel !== 'string' || eintrag.ziel.startsWith('/') || !zielErlaubt(eintrag.ziel, { extern: true })) {
    throw new Error(`Anbindung ${id}: Ziel muss https, tel oder mailto ohne Zugangsdaten sein.`);
  } else {
    normalisiert.ziel = eintrag.ziel;
  }
  return normalisiert;
}

// Liest die Anbindungen aus der Firmenkonfiguration (Expo-`extra.company`).
// Profile wurden schon beim Build geprueft; hier wird defensiv gearbeitet,
// damit ein einzelner falscher Eintrag nicht die ganze App lahmlegt.
export function ladeAnbindungen(company) {
  const liste = company?.anbindungen;
  if (liste === undefined) return [];
  if (!Array.isArray(liste)) throw new Error('Anbindungen muessen eine Liste sein.');
  const ids = new Set();
  return liste.map(eintrag => {
    const ok = pruefeAnbindung(eintrag);
    if (ids.has(ok.id)) throw new Error(`Anbindung doppelt: ${ok.id}.`);
    ids.add(ok.id);
    return ok;
  });
}

// Baut aus Panel-Adresse und relativem Ziel die volle Adresse.
export function panelAdresse(panelUrl, ziel) {
  return new URL(ziel, panelUrl).href;
}
