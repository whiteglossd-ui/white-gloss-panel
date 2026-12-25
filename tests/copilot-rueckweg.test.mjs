// Sicherung und Rückweg der KI-Zentrale in der Praxis: echte Sicherung, leerer Server, wiederhergestelltes Panel. Nur Testdaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from './ki-zentrale-hilfe.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {backupData} from '../server/backup.mjs';
import {createApplication} from '../server/application.mjs';

test('Sicherung enthält den Copiloten, das wiederhergestellte Panel baut denselben Router-Zugang neu auf',async t=>{
  const wurzel=mkdtempSync(join(tmpdir(),'wg-rueckweg-'));t.after(()=>rmSync(wurzel,{recursive:true,force:true}));
  const f=await fixture(t),alt=join(wurzel,'alt'),neu=join(wurzel,'neu'),schluessel='sk-or-testschluessel-0123456789';mkdirSync(alt);mkdirSync(neu);f.env.KI_ROUTER_DIR=join(alt,'ki-router');
  await f.ok(await f.post('/api/copilot/anbieter',f.owner,{anbieter:'openrouter',schluessel}));
  await f.ok(await f.post('/api/copilot/gedaechtnis/merken',f.owner,{projekt:'white-gloss',text:'Merksatz aus der Sicherung'}));
  await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Kosten zeigen'}));
  const vorher=await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner)),konfig=readFileSync(join(alt,'ki-router','config.json'),'utf8');assert.ok(konfig.includes(schluessel));
  f.env.DB.sql.prepare('VACUUM INTO ?').run(join(alt,'panel.sqlite'));
  const sicherung=await backupData(alt,join(wurzel,'backups')),roh=readFileSync(join(sicherung.path,'panel.sqlite'));
  assert.ok(!roh.includes(schluessel),'Anbieter-Schlüssel liegt nur verschlüsselt in der Datenbank');
  copyFileSync(join(sicherung.path,'panel.sqlite'),join(neu,'panel.sqlite'));
  const env={...f.env,DB:new PanelDatabase(join(neu,'panel.sqlite')),KI_ROUTER_DIR:join(neu,'ki-router')};t.after(()=>env.DB.close());
  const app=await createApplication(env),r=await app.fetch(new Request(f.origin+'/api/copilot/stand?projekt=white-gloss',{headers:{cookie:f.owner}})),nachher=await f.ok(r);
  assert.deepEqual(nachher.verlauf,vorher.verlauf);assert.deepEqual(nachher.gedaechtnis,vorher.gedaechtnis);assert.deepEqual(nachher.projekt,vorher.projekt);
  const {copilotStart}=await import('../server/copilot.mjs');await copilotStart(env);assert.equal(readFileSync(join(neu,'ki-router','config.json'),'utf8'),konfig,'Router bekommt dieselben Schlüssel, Modelle und Budgets');
});
