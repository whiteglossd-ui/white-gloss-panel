const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, 'firmen');
const keyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Dieselben Regeln wie in mobile/anbindungen/registry.mjs (Build-Pruefung in
// CJS, Laufzeit-Pruefung in ESM). Bei Aenderungen beide Stellen pflegen.
function zielOk(ziel, extern) {
  if (typeof ziel !== 'string' || !ziel || ziel.length > 300) return false;
  if (ziel.startsWith('/')) {
    if (!/^\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*$/.test(ziel)) return false;
    if (ziel.includes('..') || ziel.includes('\\') || /\s/.test(ziel)) return false;
    return true;
  }
  if (!extern) return false;
  if (/\s/.test(ziel)) return false;
  if (!/^(https:|tel:|mailto:)/.test(ziel)) return false;
  try {
    const adresse = new URL(ziel);
    if (adresse.username || adresse.password) return false;
    if (adresse.protocol === 'https:' && !adresse.hostname.includes('.')) return false;
    return true;
  } catch {
    return false;
  }
}

function loadCompany(key = process.env.PANEL_FIRMA ?? JSON.parse(fs.readFileSync(path.join(root, 'aktiv.json'), 'utf8'))) {
  if (typeof key !== 'string' || !keyPattern.test(key)) throw Error('Ungültiges Firmenkürzel.');
  const folder = path.join(root, key);
  const profile = JSON.parse(fs.readFileSync(path.join(folder, 'profil.json'), 'utf8'));
  for (const field of ['name', 'cameraText', 'photoText', 'microphoneText']) {
    if (typeof profile[field] !== 'string' || !profile[field].trim()) throw Error('Fehlende Angabe: ' + field);
  }
  if (!keyPattern.test(profile.slug || '')) throw Error('Ungültiger Projektname.');
  for (const field of ['iosId','androidId']) {
    if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/.test(profile[field] || '')) throw Error('Ungültige App-Kennung: ' + field);
  }
  const url = new URL(profile.panelUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error('Eine HTTPS-Panel-Adresse ohne Zugangsdaten, Parameter oder Sprungziel angeben.');
  if (typeof profile.calculator !== 'boolean') throw Error('Mischrechner muss ein- oder ausgeschaltet sein.');
  for (const field of ['accent','text','background']) {
    if (!/^#[0-9a-f]{6}$/i.test(profile[field] || '')) throw Error('Ungültige Farbe: ' + field);
  }
  const anbindungen = profile.anbindungen === undefined ? [] : profile.anbindungen;
  if (!Array.isArray(anbindungen) || anbindungen.length > 20) throw Error('Anbindungen müssen eine Liste mit höchstens 20 Einträgen sein.');
  const anbindungsIds = new Set();
  for (const eintrag of anbindungen) {
    if (!eintrag || typeof eintrag !== 'object' || Array.isArray(eintrag)) throw Error('Ungültige Anbindung.');
    for (const field of ['id', 'titel', 'beschreibung', 'art']) {
      if (typeof eintrag[field] !== 'string' || !eintrag[field].trim() || eintrag[field].length > 500) throw Error('Anbindung: ' + field + ' fehlt.');
    }
    if (!keyPattern.test(eintrag.id)) throw Error('Ungültige Anbindungskennung: ' + eintrag.id);
    if (anbindungsIds.has(eintrag.id)) throw Error('Anbindung doppelt: ' + eintrag.id);
    anbindungsIds.add(eintrag.id);
    if (!['buchung', 'panel-seite', 'externer-link'].includes(eintrag.art)) throw Error('Unbekannte Anbindungsart: ' + eintrag.art);
    if (eintrag.art === 'buchung') {
      if (!Array.isArray(eintrag.schritte) || eintrag.schritte.length === 0 || eintrag.schritte.length > 20) throw Error('Buchungsablauf braucht 1 bis 20 Schritte.');
      const schrittIds = new Set();
      for (const schritt of eintrag.schritte) {
        if (!schritt || typeof schritt !== 'object' || Array.isArray(schritt)) throw Error('Ungültiger Buchungsschritt.');
        for (const field of ['id', 'titel']) {
          if (typeof schritt[field] !== 'string' || !schritt[field].trim() || schritt[field].length > 120) throw Error('Buchungsschritt: ' + field + ' fehlt.');
        }
        if (!keyPattern.test(schritt.id)) throw Error('Ungültige Schrittkennung: ' + schritt.id);
        if (schrittIds.has(schritt.id)) throw Error('Buchungsschritt doppelt: ' + schritt.id);
        schrittIds.add(schritt.id);
        if (schritt.beschreibung !== undefined && (typeof schritt.beschreibung !== 'string' || !schritt.beschreibung.trim() || schritt.beschreibung.length > 500)) throw Error('Buchungsschritt: ungültige Beschreibung.');
        if (schritt.ziel !== undefined && !zielOk(schritt.ziel, true)) throw Error('Buchungsschritt: unsicheres Ziel.');
      }
    } else if (eintrag.art === 'panel-seite') {
      if (!zielOk(eintrag.ziel, false)) throw Error('Anbindung: Ziel muss ein Panel-Pfad wie /termine sein.');
    } else if (typeof eintrag.ziel !== 'string' || eintrag.ziel.startsWith('/') || !zielOk(eintrag.ziel, true)) {
      throw Error('Anbindung: Ziel muss https, tel oder mailto ohne Zugangsdaten sein.');
    }
  }
  const icon = path.resolve(folder, profile.icon);
  if (!icon.startsWith(__dirname + path.sep)) throw Error('App-Symbol außerhalb des Projekts.');
  const png = fs.readFileSync(icon);
  if (!png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) || png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1024) throw Error('App-Symbol als PNG mit 1024 × 1024 Pixeln speichern.');
  for (const other of fs.readdirSync(root, {withFileTypes:true})) {
    if (!other.isDirectory() || other.name === key) continue;
    const otherProfile = JSON.parse(fs.readFileSync(path.join(root, other.name, 'profil.json'), 'utf8'));
    for (const field of ['iosId','androidId','slug']) {
      if (otherProfile[field] === profile[field]) throw Error(field + ' bereits bei ' + other.name + ' vergeben.');
    }
  }
  return {...profile, anbindungen, icon: './' + path.relative(__dirname, icon).split(path.sep).join('/'), panelUrl:url.href};
}
module.exports = {loadCompany};
