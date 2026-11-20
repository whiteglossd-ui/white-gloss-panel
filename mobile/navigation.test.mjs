import test from 'node:test';
import assert from 'node:assert/strict';
import {destination} from './navigation.mjs';
import {calculateDilution} from '../public/dilution.js';

const panelUrl = 'https://betrieb.example/';
const route = value => destination(value, panelUrl);

test('panel origin stays inside and external links use a system handler', () => {
  assert.equal(route(panelUrl + 'vor-ort'), 'panel');
  assert.equal(route('https://panel.white-gloss.de.example.org'), 'external');
  assert.equal(route('mailto:kontakt@example.org'), 'external');
  for (const url of ['http://panel.white-gloss.de','file:///test','javascript:void(0)','intent://test','bad','https://admin@panel.white-gloss.de']) {
    assert.equal(route(url), 'block');
  }
});

test('offline calculator uses the panel ratio including the concentrate part', () => {
  assert.deepEqual(calculateDilution({waterParts:'10', total:'1100', unit:'ml'}), {concentrateMl:100,waterMl:1000,totalMl:1100});
  assert.throws(() => calculateDilution({waterParts:'', total:'1',unit:'ml'}), RangeError);
});

test('two firms build with independent names, colors, modules, identifiers and navigation', async t => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const {createRequire} = await import('node:module');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'panel-profile-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  for (const file of ['app.config.js','app.json','company.cjs','icon.png','firmen']) {
    await fs.cp(new URL(file,import.meta.url),path.join(root,file),{recursive:true});
  }
  const local = createRequire(path.join(root,'test.cjs'));
  const base = local('./app.json').expo;
  const make = () => local('./app.config.js')({config:base});
  const oldKey = process.env.PANEL_FIRMA;
  delete process.env.PANEL_FIRMA;
  t.after(() => { if (oldKey !== undefined) process.env.PANEL_FIRMA = oldKey; });
  await fs.writeFile(path.join(root,'firmen','aktiv.json'), JSON.stringify('white-gloss'));
  const first = make();
  const profile = {...local('./firmen/white-gloss/profil.json'), name:'Testbetrieb',
    slug:'isolated-ci-fixture', panelUrl:'https://betrieb.example/', androidId:'de.example.fixture',
    iosId:'de.example.fixture', accent:'#112233', calculator:false};
  const folder = path.join(root,'firmen','isolated-ci-fixture');
  await fs.mkdir(folder);
  const write = async () => fs.writeFile(path.join(folder,'profil.json'),JSON.stringify(profile));
  await write();
  await fs.writeFile(path.join(root,'firmen','aktiv.json'),JSON.stringify('isolated-ci-fixture'));
  const second = make();
  assert.equal(second.name,profile.name);
  assert.equal(second.android.package,profile.androidId);
  assert.equal(second.ios.bundleIdentifier,profile.iosId);
  assert.equal(second.extra.company.calculator,false);
  assert.equal(second.extra.company.accent,profile.accent);
  assert.equal(destination(first.extra.company.panelUrl,second.extra.company.panelUrl),'external');
  profile.androidId = local('./firmen/white-gloss/profil.json').androidId;
  await write();
  assert.throws(make,/androidId/);
});
