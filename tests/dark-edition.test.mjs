import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
const app = read('app.js'), surface = read('surface.css');

test('the slash key jumps to the search but never while typing or in a dialog', () => {
  assert.match(app, /event\.key!=='\/'\|\|event\.ctrlKey\|\|event\.metaKey\|\|event\.altKey/);
  assert.match(app, /closest\?\.\('input,textarea,select,\[contenteditable="true"\],dialog\[open\]'\)/);
  assert.match(app, /search\.focus\(\);search\.select\(\)/);
});

test('losing and regaining the connection is reported without blocking input', () => {
  assert.match(app, /addEventListener\('offline',\(\)=>toast\(/);
  assert.match(app, /addEventListener\('online',\(\)=>toast\(/);
});

test('Mira summary no longer depends on an emoji', () => {
  for (const file of ['app.js', 'proactive-cards.js', 'mira-panel.js']) for (const emoji of ['✨', '🔊', '🎙']) assert.ok(!read(file).includes(emoji), file + emoji);
  assert.match(surface, /\.mira-overview summary>span::before/);
});

test('primary navigation items match the other menu entries on the desktop', () => {
  assert.match(surface, /@media \(min-width:761px\)\{\s*html\[data-area="operator"\] \.sidebar \.nav \.nav-primary-item\{[^}]*border:0/);
});

test('the overview card keeps inner spacing and the phone header stays compact', () => {
  assert.match(surface, /\.overview-shell \.action-center\{padding:20px 24px;border:1px solid var\(--line\)/);
  assert.ok(!surface.includes('[data-screen="overview"] .topbar'), 'the compact header is pinned by browser-tests/navigation.test.mjs');
});

test('the real logo replaces the WG text mark while the text stays for screen readers', async () => {
  const {existsSync, readFileSync: read2} = await import('node:fs');
  for (const file of ['wg-logo-auto.png', 'wg-logo-mark.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'])
    assert.equal(read2(new URL('../public/' + file, import.meta.url)).subarray(1, 4).toString(), 'PNG', file);
  assert.ok(existsSync(new URL('../public/wg-logo-mark.png', import.meta.url)));
  assert.match(surface, /\.brandmark\{font-size:0[^}]*wg-logo-mark\.png/);
  assert.match(surface, /\.sidebar \.brand \.brandmark\{[^}]*wg-logo-auto\.png/);
  assert.ok(read('sw.js').includes("'/wg-logo-mark.png'"), 'offline shell of the field app caches the logo');
});

test('hard-coded corner radii of the sub pages follow the three design tokens', () => {
  for (const file of ['kunde.css', 'bookkeeping.css', 'chat.css', 'communication.css', 'enterprise.css', 'business.css', 'style.css']) {
    const css = read(file);
    const loose = [...css.matchAll(/(?<![\w-])border-radius:\s*(\d+)px(?![^;}]*\s\d)/g)].map(m => Number(m[1])).filter(n => n > 0 && n < 900);
    assert.deepEqual(loose, [], `${file} still uses fixed radii`);
  }
});

test('E-Mail comes before Nachrichten in the menu, the dock leads with Postfach (2E-6), and the tab title counts mail too', () => {
  const nav = app.slice(app.indexOf('function primaryNavigation'), app.indexOf('function setMenuLayer') > 0 ? undefined : undefined);
  assert.ok(nav.indexOf('<strong>E-Mail</strong>') < nav.indexOf('<strong>Nachrichten</strong>'), 'menu order');
  const dock = app.slice(app.indexOf('function mobileNavigation'), app.indexOf('let menuOpener'));
  // 2E-6 (O13, Lars 20.12.2026) und Umbau zur App (Lars 23.12.2026): Die Leiste führt das Postfach; darin liegen E-Mail und Nachrichten mit einer gemeinsamen Zahl.
  assert.ok(dock.includes("['mailbox','mail','Postfach']") && !dock.includes("'Nachrichten'"), 'dock: Postfach direkt, Nachrichten darin');
  assert.match(dock, /id==='mailbox'\?'<span class="dock-count" data-post-count hidden><\/span>'/, 'dock: gemeinsame Zahl am Postfach');
  assert.match(dock, /<span>Mehr<\/span><\/button>/, 'dock: Mehr trägt keine Zahl');
  // Der Tab-Titel nennt die Summe aller Quellen aus dem gemeinsamen Zählerspeicher; E-Mail ist ein Teil davon.
  assert.match(app, /const \{values\}=panelCounts\.get\(\),total=values\?\.total;\s*document\.title=\(total\?/);
  assert.match(read('panel-counts.js'), /id:'mail'/);
});

test('Postfach öffnet zuerst alle E-Mails (nicht den Tab Aktion nötig)',()=>{
  const mailbox=read('mailbox.js');
  assert.match(mailbox,/ui\.smartStarted=true;ui\.section='mail';ui\.smart=null;ui\.folder='all'/);
});

test('Postfach-Tabs sitzen auf Desktop kompakt, damit „Alle E-Mails“ nicht abgeschnitten wird', () => {
  assert.match(surface, /@media \(min-width:761px\)\{\s*html\[data-area="operator"\] \.cc \.cc-smart \.cc-chip\{padding-inline:9px!important\}/);
});

test('Feinschliff 2: E-Mails stehen in der Glocke vorn, Kopf-Symbole haben Tooltips', () => {
  const notices = read('task-alarms.js'), mailbox = read('mailbox.js');
  const groups = read('panel-counts.js');
  assert.ok(groups.indexOf("id:'mail'") < groups.indexOf("id:'chat'"), 'E-Mails stehen vor den Nachrichten');
  assert.ok(notices.includes('COUNT_GROUPS'), 'Die Glocke zeigt dieselben Gruppen wie Heute');
  assert.match(mailbox, /placeholder="Suchen"/);
  for (const text of ['title="Tag/Nacht"', 'title="Neu anlegen"']) assert.ok(app.includes(text), text);
  assert.ok(notices.includes('title="Benachrichtigungen"'));
  assert.ok(read('mira-panel.js').includes('title="Mira-Chat"'));
});

test('Feinschliff 2: Abstände, Finanz-Buttons und Lupe auf sehr schmalen Handys sind im CSS verdrahtet', () => {
  for (const part of ['.workflow-quick-head{display:grid', '.order-evidence{margin-block-start:1.25rem}', '.finance-workspace .fz-header-actions .fz-subtle', '@media (max-width:360px)', ':not(:focus-within)']) assert.ok(surface.includes(part), part);
});

test('Übersicht-Radar und Geräte-Karte teilen Schrift und Abstände mit dem Rest', () => {
  for (const part of ['.cockpit-radar h2{font-family:var(--font-display)', '.cockpit-radar .cockpit-radar-row{font:inherit', '.device-center>summary{padding:0;min-height:44px']) assert.ok(surface.includes(part), part);
});

test('Auftrag: Änderungsvermerk und Kundenstamm-Zeile haben Abstand', () => {
  assert.match(surface, /\.change-summary\{margin-bottom:12px\}/);
  assert.match(surface, /\.record-links \.notice \.record-name\{margin-inline-end:10px\}/);
});

test('Buchhaltung: Statusanzeige sitzt mittig neben dem Aktualisieren-Knopf', () => {
  assert.match(surface, /\.books-controls>\.badge\{align-self:center/);
});
