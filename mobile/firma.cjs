const fs = require('node:fs');
const path = require('node:path');
const {loadCompany} = require('./company.cjs');
const folder = path.join(__dirname, 'firmen');
const [key] = process.argv.slice(2);
if (!key) {
  const active = JSON.parse(fs.readFileSync(path.join(folder, 'aktiv.json'), 'utf8'));
  for (const entry of fs.readdirSync(folder, {withFileTypes:true})) {
    if (entry.isDirectory()) console.log(entry.name + (entry.name === active ? ' (aktiv)' : ''));
  }
} else {
  const company = loadCompany(key);
  const temporary = path.join(folder, '.aktiv-' + process.pid);
  fs.writeFileSync(temporary, JSON.stringify(key) + '\n', {flag:'wx'});
  fs.renameSync(temporary, path.join(folder, 'aktiv.json'));
  console.log(company.name + ' · ' + company.panelUrl);
}
