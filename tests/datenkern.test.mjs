// Datenkern Etappe 2A: Arbeitsstand und Freigaben, KI-Schutz, Protokoll-Wächter, Typprüfung, Orte.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {SCHEMA} from '../src/schema.mjs';
import {PRICE_MODEL_V10,quoteV10} from '../src/price-engine-v10.mjs';
import {loadReleaseCheck,DATENKERN_SCHEMA,DATENKERN_TABLES,FREE_PICKUP_PLACES,V10_LIVE_GATE,applyDatenkernSchema,seedDatenkern,loadDraftRelease,loadPublishedRelease,loadLiveRelease,
  publishRelease,rollbackRelease,listReleases,createEntry,updateEntry,reorderEntries,revertEntry,moveToTrash,restoreFromTrash,listTrash,listChanges,matchPickupPlace} from '../src/datenkern.mjs';
/** 2E-2K: Prüfsumme ist auch beim Direktaufruf Pflicht (wie der Dialog: frisch geladen). */
const pruefsumme=async(db,toRevision=null)=>(await loadReleaseCheck(db,{toRevision})).pruefsumme;

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const ki={actor:'ki-assistent',actorKind:'ki'};
const staff={actor:'mitarbeiter@example.invalid',actorKind:'mitarbeiter'};
const T=hour=>`2026-12-21T${String(hour).padStart(2,'0')}:00:00.000Z`;
async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}
const first=async(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const count=async(db,table)=>(await first(db,`SELECT COUNT(*) AS n FROM ${table}`)).n;
const price=async(db,id)=>(await first(db,'SELECT base_price_eur FROM dk_packages WHERE id=?',id)).base_price_eur;
const status=code=>error=>error.status===code;
const draftModel=async db=>(await loadDraftRelease(db)).priceModel;
const CONTROL=[
  [{package:'classic',vehicleClass:'kompakt'},169],
  [{package:'classic',vehicleClass:'kompakt',innen:'mittel'},229],
  [{package:'classic',vehicleClass:'kompakt',aussen:'mittel'},199],
  [{package:'signature',vehicleClass:'mittelklasse',innen:'mittel',aussen:'mittel',lack:'mittel'},469],
  [{package:'ceramic',vehicleClass:'kompakt'},599],
  [{package:'high_end',vehicleClass:'kompakt'},1199],
  [{package:'ceramic',vehicleClass:'van_transporter',lack:'stark'},null],
  [{package:'high_end',vehicleClass:'van_transporter',lack:'stark'},null],
  [{package:'classic',vehicleClass:'luxus'},null],
  [{package:'classic',vehicleClass:'oldtimer'},null]
];

test('Datenkern ist additiv, idempotent, eigene Datei und nicht im Live-Build (Build-Falle)',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await db.batch(SCHEMA.map(sql=>db.prepare(sql)));
  await applyDatenkernSchema(db);await applyDatenkernSchema(db);
  await seedDatenkern(db);const firstCounts=await Promise.all(Object.keys(DATENKERN_TABLES).map(table=>count(db,table)));
  await seedDatenkern(db);const secondCounts=await Promise.all(Object.keys(DATENKERN_TABLES).map(table=>count(db,table)));
  assert.deepEqual(secondCounts,firstCounts,'zweites Befüllen legt nichts doppelt an');
  for(const sql of DATENKERN_SCHEMA)assert.ok(!/\bDROP\b|\bALTER\b|\bDELETE\s+FROM\b/i.test(sql),'nur anlegen, nichts entfernen: '+sql.slice(0,60));
  for(const sql of SCHEMA)assert.ok(!sql.includes(' dk_'),'noch nicht ins Live-Schema eingebunden');
  assert.ok(!/^\s*import\s/m.test(readFileSync('src/schema.mjs','utf8')),'Build-Falle: scripts/build.mjs entfernt in schema.mjs keine import-Zeilen');
  // Ab 2E-4 kopiert der Build die Oberfläche nach dist/client (nur Browser), nie ins Server-Bündel.
  assert.deepEqual(readFileSync('scripts/build.mjs','utf8').split('\n').filter(line=>line.includes('datenkern')),['copyFileSync(\'src/datenkern-ui.mjs\',\'dist/client/datenkern-ui.mjs\');','copyFileSync(\'src/datenkern-ui.css\',\'dist/client/datenkern-ui.css\');'],'Datenkern ist nicht im Server-Bündel');
  if(existsSync('dist/server/index.js'))assert.ok(!readFileSync('dist/server/index.js','utf8').includes('dk_'),'gebautes Bündel enthält keinen Datenkern');
});

test('Startwerte = Faktenblatt, nichts veröffentlicht, nichts live',async t=>{
  const db=await fixture(t);
  assert.equal(await count(db,'dk_packages'),4);
  assert.equal(await count(db,'dk_vehicle_classes'),6);
  assert.deepEqual((await db.prepare('SELECT name FROM dk_places ORDER BY sort_order').all()).results.map(row=>row.name),FREE_PICKUP_PLACES.map(([,name])=>name));
  const draft=await loadDraftRelease(db);
  assert.deepEqual(draft.priceModel,structuredClone(PRICE_MODEL_V10),'Arbeitsstand ergibt exakt das Preismodell V10');
  assert.equal(draft.pickup.minInteriorOrderEur,200);
  for(const [input,expected] of CONTROL)assert.equal(quoteV10(input,draft.priceModel).totalEur,expected,JSON.stringify(input));
  assert.deepEqual(await listReleases(db),[],'keine Freigabe');
  assert.equal(await loadPublishedRelease(db),null);
  assert.equal(await loadLiveRelease(db),null);
  assert.equal(V10_LIVE_GATE.open,true,'V10-Gate offen (Lars 22.12.2026), ohne Freigabe ist trotzdem nichts live');
});

test('Entwurf wirkt nicht live: nur Freigaben zählen, Rückgängig legt eine neue Freigabe an',async t=>{
  const db=await fixture(t);
  assert.equal((await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(2)})).revision,1);
  await updateEntry(db,{table:'dk_packages',id:'signature',version:1,changes:{base_price_eur:399},...owner,now:T(3)});
  const published=await loadPublishedRelease(db);
  assert.equal(quoteV10({package:'signature',vehicleClass:'kompakt'},published.priceModel).totalEur,379,'Entwurf 399 wirkt nicht');
  assert.equal(quoteV10({package:'signature',vehicleClass:'kompakt'},await draftModel(db)).totalEur,399,'Vorschau zeigt den Entwurf');
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:1,now:T(4)});
  assert.equal((await loadPublishedRelease(db)).priceModel.packages.signature.basePriceEur,399);
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:2,now:T(5)}),status(409),'nichts Neues zu veröffentlichen');
  await assert.rejects(publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:1,now:T(5)}),status(409),'veralteter Freigabe-Stand');
  const undo=await rollbackRelease(db,{...owner,toRevision:1,expectedHash:await pruefsumme(db,1),expectedRevision:2,now:T(6)});
  assert.equal(undo.revision,3);
  const back=await loadPublishedRelease(db);
  assert.equal(back.priceModel.packages.signature.basePriceEur,379);assert.equal(back.revertsTo,1);
  assert.equal(await price(db,'signature'),399,'Rückgängig ändert den Arbeitsstand nicht');
  assert.deepEqual((await listReleases(db)).map(row=>[row.revision,row.reverts_to]),[[3,1],[2,null],[1,null]]);
  assert.deepEqual((await listChanges(db,{entity:'dk_releases',entityId:'3'})).map(entry=>entry.action),['rueckgaengig']);
  // V10-Gate offen (Lars 22.12.2026): live ist genau die neueste Freigabe (3, Rückgängig auf 1), nie der Arbeitsstand (399).
  const live=await loadLiveRelease(db);
  assert.equal(live.revision,3);
  assert.equal(live.priceModel.packages.signature.basePriceEur,379,'Entwurf 399 wirkt nicht live');
  await assert.rejects(db.prepare('UPDATE dk_releases SET note=? WHERE revision=1').bind('x').run(),/unveränderlich/);
  await assert.rejects(db.prepare('DELETE FROM dk_releases').run(),/unveränderlich/);
});

test('KI und Mitarbeiter nur Entwürfe: 403 in Code und Trigger, nie Freigabe',async t=>{
  const db=await fixture(t);
  for(const actor of [ki,staff]){
    await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:1},...actor}),status(403));
    await assert.rejects(moveToTrash(db,{table:'dk_no_price_rules',id:'van_transporter:ceramic:stark',version:1,...actor}),status(403));
    await assert.rejects(publishRelease(db,{...actor,expectedRevision:0}),status(403));
    await assert.rejects(createEntry(db,{table:'dk_packages',values:{id:'gold',label:'Gold',base_price_eur:1,lack_surcharge:false,status:'aktiv'},...actor}),status(403));
  }
  assert.equal(await price(db,'classic'),169,'Classic bleibt 169 €');
  assert.equal((await draftModel(db)).noPriceRules.length,2,'Kein-Preis-Regel bleibt wirksam');
  // B-2 (Lars 22.12.2026): Preise nur Lars, auch als Entwurf. Ein Entwurf des Betreibers wirkt trotzdem nie ohne Freigabe.
  await assert.rejects(createEntry(db,{table:'dk_packages',values:{id:'gold',label:'Gold',base_price_eur:499,lack_surcharge:true},...ki,now:T(2)}),status(403,/nur Lars/));
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:479},...ki,now:T(3)}),status(403,/nur Lars/));
  await createEntry(db,{table:'dk_packages',values:{id:'gold',label:'Gold',base_price_eur:499,lack_surcharge:true},...owner,now:T(2)});
  await updateEntry(db,{table:'dk_packages',id:'gold',version:1,changes:{base_price_eur:479},...owner,now:T(3)});
  assert.equal((await draftModel(db)).packages.gold.basePriceEur,479,'Entwurf in der Vorschau');
  assert.equal((await loadDraftRelease(db,{scope:'freigabe'})).priceModel.packages.gold,undefined,'nicht im freigabefähigen Stand');
  await publishRelease(db,{...owner,expectedHash:await pruefsumme(db),expectedRevision:0,now:T(4)});
  assert.equal((await loadPublishedRelease(db)).priceModel.packages.gold,undefined,'Entwurf nicht veröffentlicht');
  await assert.rejects(db.prepare(`UPDATE dk_packages SET base_price_eur=1,version=2,updated_at=?,updated_by='ki',updated_by_kind='ki' WHERE id='classic'`).bind(T(5)).run(),/Nur der Betreiber/);
  await assert.rejects(db.prepare(`INSERT INTO dk_packages(id,label,base_price_eur,lack_surcharge,status,updated_at,updated_by,updated_by_kind) VALUES('x','X',1,0,'aktiv',?,'ki','ki')`).bind(T(5)).run(),/nur Entwürfe/);
  await assert.rejects(db.prepare(`INSERT INTO dk_releases(revision,payload_json,payload_hash,based_on_log_id,published_at,published_by,published_by_kind) VALUES(2,'{}',?,0,?,'ki','ki')`).bind('a'.repeat(64),T(6)).run(),/nur der Betreiber/);
});

test('Protokoll fälschungsgeschützt: Direkt-SQL ohne neue Zeit und eingeschobene Zeilen scheitern',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_price_rules',id:'extra:polymer',version:1,changes:{amount_eur:35},...owner,now:T(2)});
  const log=await listChanges(db,{entity:'dk_price_rules',entityId:'extra:polymer'});
  assert.deepEqual(log.map(entry=>[entry.action,entry.entity_version,entry.actor,entry.at]),[['anlegen',1,'system:faktenblatt-v10',T(1)],['aendern',2,owner.actor,T(2)]]);
  assert.equal(JSON.parse(log[1].before_json).amount_eur,30);assert.equal(JSON.parse(log[1].after_json).amount_eur,35);
  await assert.rejects(db.prepare(`UPDATE dk_packages SET base_price_eur=1,version=version+1 WHERE id='classic'`).run(),/neue Zeit/,'alte Person und Zeit werden nicht übernommen');
  const insert='INSERT INTO dk_change_log(at,actor,actor_kind,entity,entity_id,entity_version,action,before_json,after_json) VALUES(?,?,?,?,?,?,?,?,?)';
  await assert.rejects(db.prepare(insert).bind(T(9),owner.actor,'betreiber','dk_packages','classic',2,'aendern',null,'{}').run(),/passt zu keiner echten Änderung/);
  const real=log[1];
  await assert.rejects(db.prepare(insert).bind(real.at,real.actor,real.actor_kind,real.entity,real.entity_id,real.entity_version,real.action,real.before_json,real.after_json).run(),/UNIQUE|passt zu keiner/,'Doppel einer echten Zeile');
  await assert.rejects(db.prepare('UPDATE dk_change_log SET actor=?').bind('x').run(),/unveränderlich/);
  await assert.rejects(db.prepare('DELETE FROM dk_change_log').run(),/unveränderlich/);
});

test('Ungültige Werte: Typprüfung, Datenbank-CHECK und Probe-Laden schützen alle Preise',async t=>{
  const db=await fixture(t);
  const logBefore=await count(db,'dk_change_log');
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'signature',version:1,changes:{base_price_eur:379.5},...owner}),status(422));
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'signature',version:1,changes:{base_price_eur:'379'},...owner}),status(422));
  await assert.rejects(updateEntry(db,{table:'dk_vehicle_classes',id:'kompakt',version:1,changes:{factor_percent:400},...owner}),status(422),'Faktor-Grenze');
  for(const value of ['379.5','abc',379.5,-1])
    await assert.rejects(db.prepare(`UPDATE dk_packages SET base_price_eur=?,version=2,updated_at=?,updated_by='x',updated_by_kind='betreiber' WHERE id='signature'`).bind(value,T(3)).run(),/CHECK/,'Direkt-SQL '+value);
  await assert.rejects(moveToTrash(db,{table:'dk_packages',id:'ceramic',version:1,...owner}),status(422),'Ceramic hat noch Verweise');
  await assert.rejects(createEntry(db,{table:'dk_price_rules',values:{id:'extra:x',kind:'extra',rule_key:'x',label:'X',amount_eur:10,only_for:['gold']},...owner}),status(422),'Verweis auf unbekanntes Paket');
  await assert.rejects(createEntry(db,{table:'dk_price_rules',values:{id:'aufschlag:dach:mittel',kind:'aufschlag',rule_key:'dach',stage:'mittel',label:'Dach',amount_eur:10,rule_kind:'aufschlag',status:'aktiv'},...owner}),status(422),'unbekannte Aufschlag-Art');
  await assert.rejects(createEntry(db,{table:'dk_price_rules',values:{id:'extra:tierhaare:extrem',kind:'extra',rule_key:'tierhaare',stage:'extrem',label:'Tierhaare',amount_eur:10,guide_value:true,only_for:['classic']},...owner}),status(422),'Stufe mit abweichenden Angaben');
  await assert.rejects(createEntry(db,{table:'dk_no_price_rules',values:{id:'bus:classic:stark',vehicle_class_id:'bus',package_id:'classic',condition_stage:'stark'},...owner}),status(422));
  await assert.rejects(createEntry(db,{table:'dk_settings',values:{id:'rabatt',label:'Rabatt',value:10},...owner}),/Unbekannte Einstellung/);
  assert.equal(await count(db,'dk_change_log'),logBefore,'nichts geschrieben');
  assert.equal(await price(db,'signature'),379);
  assert.deepEqual(await draftModel(db),structuredClone(PRICE_MODEL_V10),'Preise laden weiter');
});

test('Anlegen, Status, Reihenfolge und Rückgängig je Eintrag mit Version und Protokoll',async t=>{
  const db=await fixture(t);
  assert.equal(await createEntry(db,{table:'dk_packages',values:{id:'gold',label:'Gold',base_price_eur:499,lack_surcharge:true,durations:{leicht:'ca. 1 Tag'}},...owner,now:T(2)}),1);
  await assert.rejects(createEntry(db,{table:'dk_packages',values:{id:'gold',label:'Gold 2',base_price_eur:1,lack_surcharge:false},...owner}),status(409));
  await assert.rejects(createEntry(db,{table:'dk_packages',values:{id:'Gold!',label:'X',base_price_eur:1,lack_surcharge:false},...owner}),/Kennung/);
  assert.equal((await loadDraftRelease(db,{scope:'freigabe'})).priceModel.packages.gold,undefined,'neu = Entwurf');
  assert.equal(await updateEntry(db,{table:'dk_packages',id:'gold',version:1,changes:{status:'aktiv',sort_order:5},...owner,now:T(3)}),2);
  assert.equal((await loadDraftRelease(db,{scope:'freigabe'})).priceModel.packages.gold.basePriceEur,499);
  assert.deepEqual((await listChanges(db,{entity:'dk_packages',entityId:'gold'})).map(entry=>[entry.action,entry.entity_version]),[['anlegen',1],['aendern',2]]);
  const versions=await reorderEntries(db,{table:'dk_packages',order:[{id:'high_end',version:1},{id:'classic',version:1}],...owner,now:T(4)});
  assert.deepEqual(versions,{high_end:2,classic:2});
  assert.deepEqual((await db.prepare(`SELECT id,sort_order FROM dk_packages WHERE id IN ('high_end','classic') ORDER BY sort_order`).all()).results.map(row=>[row.id,row.sort_order]),[['high_end',10],['classic',20]]);
  await assert.rejects(reorderEntries(db,{table:'dk_packages',order:[{id:'signature',version:1},{id:'classic',version:1}],...owner,now:T(5)}),status(409));
  assert.equal((await first(db,`SELECT version FROM dk_packages WHERE id='signature'`)).version,1,'nichts halb geändert');
  await updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:199},...owner,now:T(6)});
  assert.equal(await revertEntry(db,{table:'dk_packages',id:'classic',version:3,toVersion:2,...owner,now:T(7)}),4);
  assert.equal(await price(db,'classic'),169);
  await assert.rejects(revertEntry(db,{table:'dk_packages',id:'classic',version:4,toVersion:2,...owner}),status(409),'Stand ist schon aktuell');
  await assert.rejects(revertEntry(db,{table:'dk_packages',id:'classic',version:4,toVersion:1,...ki}),status(403));
});

test('Geschützte Kein-Preis-Regel: erst Schutz aufheben (eigener Schritt), dann Papierkorb',async t=>{
  const db=await fixture(t);
  const id='van_transporter:ceramic:stark';
  await assert.rejects(moveToTrash(db,{table:'dk_no_price_rules',id,version:1,...owner}),/Geschützte/);
  await assert.rejects(updateEntry(db,{table:'dk_no_price_rules',id,version:1,changes:{status:'inaktiv'},...owner}),/Geschützte/);
  await assert.rejects(updateEntry(db,{table:'dk_no_price_rules',id,version:1,changes:{protected:false,condition_stage:'mittel'},...owner}),/Geschützte/);
  await assert.rejects(db.prepare(`UPDATE dk_no_price_rules SET deleted_at=?,deleted_by='x',version=2,updated_at=?,updated_by='x',updated_by_kind='betreiber' WHERE id=?`).bind(T(3),T(3),id).run(),/Geschützte/,'auch per Direkt-SQL');
  await updateEntry(db,{table:'dk_no_price_rules',id,version:1,changes:{protected:false},...owner,now:T(4)});
  await moveToTrash(db,{table:'dk_no_price_rules',id,version:2,...owner,now:T(5)});
  assert.equal((await draftModel(db)).noPriceRules.length,1);
  assert.deepEqual((await listChanges(db,{entity:'dk_no_price_rules',entityId:id})).map(entry=>entry.action),['anlegen','aendern','papierkorb']);
});

test('Papierkorb: nichts wird gelöscht, alles lässt sich zurückholen',async t=>{
  const db=await fixture(t);
  await moveToTrash(db,{table:'dk_price_rules',id:'extra:polymer',version:1,...owner,now:T(2)});
  assert.deepEqual((await listTrash(db)).map(entry=>[entry.entity,entry.id,entry.label,entry.deleted_by]),[['dk_price_rules','extra:polymer','Polymer-Upgrade',owner.actor]]);
  const without=await draftModel(db);
  assert.throws(()=>quoteV10({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},without),/Unbekanntes Extra/,'Papierkorb-Einträge rechnen nicht mit');
  await assert.rejects(updateEntry(db,{table:'dk_price_rules',id:'extra:polymer',version:2,changes:{amount_eur:40},...owner}),status(409),'im Papierkorb nicht bearbeitbar');
  await restoreFromTrash(db,{table:'dk_price_rules',id:'extra:polymer',version:2,...owner,now:T(3)});
  assert.deepEqual(await listTrash(db),[]);
  assert.equal(quoteV10({package:'classic',vehicleClass:'kompakt',extras:{polymer:true}},await draftModel(db)).totalEur,199);
  // Leere Tabellen (Inhalte ohne Startwerte) lösen keinen Trigger aus; Löschsperre dort prüft tests/datenkern-inhalte.test.mjs.
  for(const table of Object.keys(DATENKERN_TABLES))if(await count(db,table)>0)await assert.rejects(db.prepare(`DELETE FROM ${table}`).run(),/nicht gelöscht/,table);
  await assert.rejects(db.prepare(`UPDATE dk_places SET id='neu',version=version+1,updated_at=? WHERE id='lossburg'`).bind(T(4)).run(),/unveränderlich/);
});

test('Abhol-Erkennung: PLZ, Schreibweisen und Teilorte, im Zweifel nach Prüfung',async t=>{
  const db=await fixture(t);
  const {pickup}=await loadDraftRelease(db);
  const match=(ort,plz)=>matchPickupPlace(pickup,{ort,plz});
  for(const [ort,plz,placeId] of [['Horb a. N.','72160','horb-am-neckar'],['horb am neckar',undefined,'horb-am-neckar'],['Sulz a.N.','72172','sulz-am-neckar'],
    ['Lossburg','72290','lossburg'],['LOSSBURG',undefined,'lossburg'],['Vohringen','72189','voehringen'],['Freudenstadt-Kniebis','72250','freudenstadt'],
    ['Glatt','72172','sulz-am-neckar'],['Schopfloch Kr. Freudenstadt','72296','schopfloch'],['Alpirsbach','72275','alpirsbach'],['Glatten','72293','glatten'],['Eutingen im Gäu','72184','eutingen-im-gaeu'],['Baiersbronn','72270','baiersbronn']])
    assert.deepEqual(match(ort,plz),{mode:'kostenlos',reason:'ort',placeId},ort);
  assert.deepEqual(match('Loßburg-Wittendorf','72290'),{mode:'nach_pruefung',reason:'teilort_offen',placeId:'lossburg'},'Teilort ohne Zusage (O9)');
  assert.deepEqual(match('Horb-Betra'),{mode:'nach_pruefung',reason:'teilort_offen',placeId:'horb-am-neckar'});
  assert.deepEqual(match('Freudenstadt Dietersweiler'),{mode:'nach_pruefung',reason:'teilort_unbekannt',placeId:'freudenstadt'});
  assert.deepEqual(match('Freudenstadt','77776'),{mode:'nach_pruefung',reason:'plz_passt_nicht',placeId:'freudenstadt'});
  assert.deepEqual(match('','72290'),{mode:'nach_pruefung',reason:'nur_plz',placeId:null},'PLZ allein reicht nie');
  assert.deepEqual(match('Nagold','72202'),{mode:'nach_pruefung',reason:'unbekannt',placeId:null});
  assert.deepEqual(match('Zuflucht','72250'),{mode:'nach_pruefung',reason:'unbekannt',placeId:null});
  assert.throws(()=>match('Horb','7216'),/fünfstellig/);
  await assert.rejects(createEntry(db,{table:'dk_places',values:{id:'nagold',name:'Nagold',pickup_mode:'nach_pruefung',aliases:['Horb'],status:'aktiv'},...owner}),/gehört schon zu horb-am-neckar/);
  await assert.rejects(updateEntry(db,{table:'dk_places',id:'lossburg',version:1,changes:{postal_codes:['7229']},...owner}),status(422));
});

test('Leasingrückgabe hat kein eigenes Paket: Es gilt Signature, auch nach einer Preisänderung (Lars, 24.12.2026)',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'signature',version:1,changes:{base_price_eur:399},...owner});
  const model=await draftModel(db);
  assert.equal(quoteV10({package:'signature',vehicleClass:'kompakt'},model).totalEur,399);
  assert.equal(model.packages.leasing,undefined);
  await seedDatenkern(db);
  assert.equal(await price(db,'signature'),399,'Startwerte überschreiben keine Panel-Änderung');
});

test('Veraltete Version und unerlaubte Felder werden abgelehnt',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner});
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...owner}),status(409));
  assert.equal(await price(db,'classic'),179,'kein stilles Überschreiben');
  for(const changes of [{id:'gold'},{version:9},{updated_by:'x'},{deleted_at:null}])
    await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes,...owner}),/nicht änderbar/);
  await assert.rejects(updateEntry(db,{table:'orders',id:'x',version:1,changes:{status:'x'},...owner}),/Unbekannte Datenkern-Tabelle/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:189},actor:'',actorKind:'betreiber'}),/Wer ändert/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{status:'live'},...owner}),/Unbekannter Status/);
  await assert.rejects(updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:-5},...owner}),status(422));
});
