// Datenkern Etappe 1: additives Datenmodell, Papierkorb, Änderungsprotokoll, Preismodell aus Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {SCHEMA} from '../src/schema.mjs';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {DATENKERN_SCHEMA,DATENKERN_TABLES,FREE_PICKUP_PLACES,applyDatenkernSchema,seedDatenkern,loadPriceModel,updateEntry,moveToTrash,restoreFromTrash,listTrash,listChanges} from '../src/datenkern.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:'2026-12-21T01:00:00.000Z'});
  return db;
}
const first=async(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const count=async(db,table)=>(await first(db,`SELECT COUNT(*) AS n FROM ${table}`)).n;
const CONTROL=[
  [{package:'classic',vehicleClass:'kompakt'},169],
  [{package:'classic',vehicleClass:'kompakt',innen:'mittel'},229],
  [{package:'classic',vehicleClass:'kompakt',aussen:'mittel'},199],
  [{package:'signature',vehicleClass:'mittelklasse',innen:'mittel',aussen:'mittel',lack:'mittel'},649],
  [{package:'ceramic',vehicleClass:'kompakt'},899],
  [{package:'ceramic',vehicleClass:'van_transporter',lack:'stark'},null],
  [{package:'leasing',vehicleClass:'kompakt',innen:'mittel',aussen:'mittel'},439],
  [{package:'classic',vehicleClass:'luxus'},null],
  [{package:'classic',vehicleClass:'oldtimer'},null]
];

test('Datenkern ist additiv, idempotent und verträgt sich mit dem bestehenden Panel-Schema',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await db.batch(SCHEMA.map(sql=>db.prepare(sql)));
  await applyDatenkernSchema(db);await applyDatenkernSchema(db);
  await seedDatenkern(db);const firstCounts=await Promise.all(Object.keys(DATENKERN_TABLES).map(table=>count(db,table)));
  await seedDatenkern(db);const secondCounts=await Promise.all(Object.keys(DATENKERN_TABLES).map(table=>count(db,table)));
  assert.deepEqual(secondCounts,firstCounts,'zweites Befüllen legt nichts doppelt an');
  for(const sql of DATENKERN_SCHEMA)assert.ok(!/\bDROP\b|\bALTER\b|\bDELETE\s+FROM\b/i.test(sql),'nur anlegen, nichts entfernen: '+sql.slice(0,60));
  for(const sql of SCHEMA)assert.ok(!sql.includes(' dk_'),'Etappe 1: noch nicht ins Live-Schema eingebunden');
  assert.ok(Object.keys(DATENKERN_TABLES).every(table=>table.startsWith('dk_')));
});

test('Startwerte entsprechen dem Faktenblatt und sind Entwurf',async t=>{
  const db=await fixture(t);
  assert.equal(await count(db,'dk_packages'),4);
  assert.equal(await count(db,'dk_vehicle_classes'),6);
  assert.equal((await first(db,`SELECT COUNT(*) AS n FROM dk_places WHERE pickup_mode='kostenlos'`)).n,9);
  assert.deepEqual((await db.prepare('SELECT name FROM dk_places ORDER BY sort_order').all()).results.map(row=>row.name),FREE_PICKUP_PLACES.map(([,name])=>name));
  assert.equal(JSON.parse((await first(db,`SELECT value FROM dk_settings WHERE id='abholung_mindestwert_innen_eur'`)).value),200);
  assert.equal((await first(db,`SELECT COUNT(*) AS n FROM (SELECT status FROM dk_packages UNION ALL SELECT status FROM dk_price_rules UNION ALL SELECT status FROM dk_places) WHERE status!='entwurf'`)).n,0,'nichts veröffentlicht');
  const model=await loadPriceModel(db);
  assert.deepEqual(model,structuredClone(PRICE_MODEL_V10),'Datenkern ergibt exakt das Preismodell V10');
  for(const [input,expected] of CONTROL)assert.equal(quoteV10(input,model).totalEur,expected,JSON.stringify(input));
});

test('Leasing ist ein eigener Datensatz: Signature-Änderung zieht Leasing nicht mit',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'signature',version:1,changes:{base_price_eur:399},...owner});
  const model=await loadPriceModel(db);
  assert.equal(quoteV10({package:'signature',vehicleClass:'kompakt'},model).totalEur,399);
  assert.equal(quoteV10({package:'leasing',vehicleClass:'kompakt'},model).totalEur,349);
  assert.equal(quoteV10({package:'leasing',vehicleClass:'kompakt',innen:'mittel',aussen:'mittel'},model).totalEur,439);
  await seedDatenkern(db);
  assert.equal((await first(db,`SELECT base_price_eur FROM dk_packages WHERE id='signature'`)).base_price_eur,399,'Startwerte überschreiben keine Panel-Änderung');
});

test('Änderungsprotokoll schreibt jede Änderung mit vorher/nachher und ist unveränderlich',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_price_rules',id:'extra:polymer',version:1,changes:{amount_eur:35},...owner,now:'2026-12-21T02:00:00.000Z'});
  const log=await listChanges(db,{entity:'dk_price_rules',entityId:'extra:polymer'});
  assert.deepEqual(log.map(entry=>entry.action),['anlegen','aendern']);
  const change=log[1];
  assert.equal(change.actor,owner.actor);assert.equal(change.actor_kind,'betreiber');assert.equal(change.at,'2026-12-21T02:00:00.000Z');
  assert.equal(JSON.parse(change.before_json).amount_eur,30);assert.equal(JSON.parse(change.after_json).amount_eur,35);
  assert.equal(log[0].actor,'system:faktenblatt-v10');
  await assert.rejects(db.prepare('UPDATE dk_change_log SET actor=?').bind('x').run(),/unveränderlich/);
  await assert.rejects(db.prepare('DELETE FROM dk_change_log').run(),/unveränderlich/);
});

test('Veraltete Version und unerlaubte Felder werden abgelehnt',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner});
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...owner}),error=>error.status===409);
  assert.equal((await first(db,`SELECT base_price_eur FROM dk_packages WHERE id='classic'`)).base_price_eur,179,'kein stilles Überschreiben');
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{id:'gold'},...owner}),/nicht änderbar/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{version:9},...owner}),/nicht änderbar/);
  await assert.rejects(updateEntry(db,{table:'orders',id:'x',version:1,changes:{status:'x'},...owner}),/Unbekannte Datenkern-Tabelle/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:189},actor:'',actorKind:'betreiber'}),/Wer ändert/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:-5},...owner}),/CHECK/);
});

test('Papierkorb: nichts wird gelöscht, alles lässt sich zurückholen',async t=>{
  const db=await fixture(t);
  await moveToTrash(db,{table:'dk_price_rules',id:'extra:polymer',version:1,...owner});
  const trash=await listTrash(db);
  assert.deepEqual(trash.map(entry=>[entry.entity,entry.id,entry.label,entry.deleted_by]),[['dk_price_rules','extra:polymer','Polymer-Upgrade',owner.actor]]);
  const without=await loadPriceModel(db);
  assert.throws(()=>quoteV10({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},without),/Unbekanntes Extra/,'Papierkorb-Einträge rechnen nicht mit');
  await assert.rejects(updateEntry(db,{table:'dk_price_rules',id:'extra:polymer',version:2,changes:{amount_eur:40},...owner}),error=>error.status===409,'im Papierkorb nicht bearbeitbar');
  await restoreFromTrash(db,{table:'dk_price_rules',id:'extra:polymer',version:2,...owner});
  assert.deepEqual(await listTrash(db),[]);
  assert.equal(quoteV10({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},await loadPriceModel(db)).totalEur,199);
  assert.deepEqual((await listChanges(db,{entity:'dk_price_rules',entityId:'extra:polymer'})).map(entry=>entry.action),['anlegen','papierkorb','wiederherstellen']);
  for(const table of Object.keys(DATENKERN_TABLES))await assert.rejects(db.prepare(`DELETE FROM ${table}`).run(),/nicht gelöscht/,table);
  await assert.rejects(db.prepare(`UPDATE dk_places SET id='neu',version=version+1 WHERE id='lossburg'`).run(),/unveränderlich/);
});

test('Ortsliste und Abholregel kommen aus Daten, nicht aus der alten km-Staffel',async t=>{
  const db=await fixture(t);
  const places=(await db.prepare(`SELECT id,pickup_mode FROM dk_places WHERE deleted_at IS NULL`).all()).results;
  assert.ok(places.every(place=>place.pickup_mode==='kostenlos'));
  for(const id of ['sulz-am-neckar','voehringen','schopfloch'])assert.ok(places.some(place=>place.id===id),id+' ist kostenlos (nicht 30 €)');
  assert.equal(JSON.parse((await first(db,`SELECT value FROM dk_settings WHERE id='abholung_sonst'`)).value),'nach_pruefung');
});
