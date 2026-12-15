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
  for (const file of ['app.js', 'proactive-cards.js']) assert.ok(!read(file).includes('✨'), file);
  assert.match(surface, /\.mira-overview summary>span::before/);
});

test('primary navigation items match the other menu entries on the desktop', () => {
  assert.match(surface, /@media \(min-width:761px\)\{\s*html\[data-area="operator"\] \.sidebar \.nav \.nav-primary-item\{[^}]*border:0/);
});

test('the overview card keeps inner spacing and the phone header stays compact', () => {
  assert.match(surface, /\.overview-shell \.action-center\{padding:20px 24px;border:1px solid var\(--line\)/);
  assert.ok(!surface.includes('[data-screen="overview"] .topbar'), 'the compact header is pinned by browser-tests/navigation.test.mjs');
});
