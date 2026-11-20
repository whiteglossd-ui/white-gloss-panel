const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, 'firmen');
const keyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
  return {...profile, icon: './' + path.relative(__dirname, icon).split(path.sep).join('/'), panelUrl:url.href};
}
module.exports = {loadCompany};
