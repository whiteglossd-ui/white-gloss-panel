// Etappe 2E-2K: Härtung aus der Gegenprüfung von 2E-2 (PR #111) und der Gemini-Gegenprüfung von 2E-1 (PR #110).
// H1 Prüfsumme auch in der Engine Pflicht · H2 Freigabe-Prüfung ohne gemischten Alt/Neu-Stand · H3 Preis-Abweichungen
// für Pakete, Extras, Aufschläge und Faktoren · H4 Umsortieren (Verhalten belegt) · H5 Migration löscht nur bekannte
// Objekte · H6 ehrliche Startmeldung und wiederholbare Startwerte. V10-Gate bleibt zu, Schalter bleibt im Betrieb aus.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {startDatenkern} from '../server/datenkern-schalter.mjs';
import {PRICE_MODEL_V10,priceDeviations} from '../src/price-engine-v10.mjs';
import {DATENKERN_TABLES,applyDatenkernSchema,seedDatenkern,datenkernSeedRows,publishRelease,rollbackRelease,loadReleaseCheck,
  updateEntry,createEntry,reorderEntries,moveToTrash,releaseDeviations,loadLiveRelease,V10_LIVE_GATE} from '../src/datenkern.mjs';
import {DATENKERN_SCHEMA_VERSION} from '../src/datenkern-migration.mjs';

const owner={actor:'betreiber@example.invalid',actorKind:'betreiber'};
const ki={actor:'ki-assistent',actorKind:'ki'};
const T=hour=>`2026-12-21T${String(hour).padStart(2,'0')}:00:00.000Z`;
const status=(code,pattern)=>error=>error.status===code&&(!pattern||pattern.test(error.message));
const ALTSTAND=JSON.parse(readFileSync(new URL('./fixtures/datenkern-altstand-2d.json',import.meta.url),'utf8'));

async function fixture(t){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);await seedDatenkern(db,{now:T(1)});
  return db;
}
const count=(db,table)=>db.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
const row=(db,table,id)=>db.sql.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
/** Prüfsumme wie der Dialog sie lädt (ohne Nummer: Arbeitsstand, mit Nummer: Ziel-Freigabe). */
const pruefsumme=async(db,toRevision=null)=>(await loadReleaseCheck(db,{toRevision})).pruefsumme;
/** Veröffentlichen wie der Dialog: frisch prüfen, jede Abweichung bestätigen. */
async function publish(db,now){
  const check=await loadReleaseCheck(db);
  return publishRelease(db,{...owner,expectedRevision:check.basisFreigabe,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.code),now});
}
const dkObjects=db=>db.sql.prepare("SELECT type,name,sql FROM sqlite_master WHERE name GLOB 'dk_*' ORDER BY type,name").all().map(item=>({...item}));
/** Gesamter Datenkern-Inhalt (alle Tabellen, Protokoll, Freigaben). */
const dump=db=>Object.fromEntries([...Object.keys(DATENKERN_TABLES),'dk_change_log','dk_releases'].filter(table=>db.sql.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(table)).map(table=>[table,db.sql.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all().map(item=>({...item}))]));

// ---------- H1: Prüfsumme auch in der Engine Pflicht ----------

test('H1 Engine: Veröffentlichen ohne oder mit ungültiger Prüfsumme → 422, nichts gespeichert',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(2)});
  const log=count(db,'dk_change_log');
  for(const expectedHash of [undefined,null,'','abc','A'.repeat(64),'a'.repeat(63),'a'.repeat(65),42,['a'.repeat(64)]])
    await assert.rejects(publishRelease(db,{...owner,expectedRevision:0,expectedHash,now:T(3)}),status(422,/Prüfsumme fehlt oder ist ungültig/),String(expectedHash));
  assert.equal(count(db,'dk_releases'),0,'keine Freigabe');
  assert.equal(count(db,'dk_change_log'),log,'kein Protokolleintrag');
  // Rolle vor Prüfsumme: KI bleibt 403, auch ohne Prüfsumme.
  await assert.rejects(publishRelease(db,{...ki,expectedRevision:0,now:T(3)}),status(403));
  assert.equal((await publishRelease(db,{...owner,expectedRevision:0,expectedHash:await pruefsumme(db),now:T(3)})).revision,1);
});

test('H1 Engine: Rückgängig ohne oder mit ungültiger Prüfsumme → 422, nichts gespeichert; richtige Prüfsumme → neue Freigabe',async t=>{
  const db=await fixture(t);
  await publish(db,T(2));
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(3)});
  await publish(db,T(4));
  for(const expectedHash of [undefined,null,'','xyz','F'.repeat(64)])
    await assert.rejects(rollbackRelease(db,{...owner,toRevision:1,expectedRevision:2,expectedHash,now:T(5)}),status(422,/Prüfsumme fehlt oder ist ungültig/),String(expectedHash));
  assert.equal(count(db,'dk_releases'),2);
  await assert.rejects(rollbackRelease(db,{...owner,toRevision:1,expectedRevision:2,expectedHash:await pruefsumme(db,2),now:T(5)}),status(409,/Ziel-Freigabe passt nicht/));
  assert.equal((await rollbackRelease(db,{...owner,toRevision:1,expectedRevision:2,expectedHash:await pruefsumme(db,1),now:T(5)})).revision,3);
});

// ---------- H2: Freigabe-Prüfung zeigt nie einen gemischten Alt/Neu-Stand ----------

/**
 * Datenbank-Hülle für Zwischenschritte: Nach dem Lesen der Tabelle `table` läuft `step` (ein zweites Gerät schreibt),
 * bevor die Prüfung weiterliest. Geschrieben wird immer über die echte Datenbank.
 */
function interleaved(db,table,step){
  let runs=0;
  const wrap=new Proxy(db,{get(target,key){
    if(key==='prepare')return sql=>{
      const statement=target.prepare(sql);
      if(sql!==`SELECT * FROM ${table} ORDER BY sort_order,id`)return statement;
      return {...statement,bind(...args){statement.bind(...args);return this;},async all(){const result=await statement.all();runs++;await step(runs);return result;}};
    };
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});
  return {db:wrap,runs:()=>runs};
}

test('H2 Zweites Gerät veröffentlicht während der Prüfung: Alt (Basis) und Neu stammen aus demselben Zeitpunkt',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(2)});
  const probe=interleaved(db,'dk_packages',async runs=>{if(runs===1)await publish(db,T(3));});
  const check=await loadReleaseCheck(probe.db);
  const fresh=await loadReleaseCheck(db);
  assert.equal(check.basisFreigabe,1,'Basis ist die Freigabe, die beim Abschluss der Prüfung gilt');
  assert.deepEqual(check.basisStand,fresh.basisStand);
  assert.equal(check.pruefsumme,fresh.pruefsumme);
  assert.deepEqual(check.abweichungen,releaseDeviations(check.stand,check.basisStand));
});

test('H2 Zweites Gerät ändert zwei Tabellen während der Prüfung: kein halb alter, halb neuer Stand',async t=>{
  const db=await fixture(t);
  await publish(db,T(2));
  const probe=interleaved(db,'dk_packages',async runs=>{
    if(runs!==1)return;
    await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(3)});
    await updateEntry(db,{table:'dk_price_rules',id:'extra:alcantara',version:1,changes:{amount_eur:109},...owner,now:T(4)});
  });
  const check=await loadReleaseCheck(probe.db);
  const fresh=await loadReleaseCheck(db);
  assert.equal(check.stand.priceModel.packages.classic.basePriceEur,179,'Paket aus demselben Stand wie das Extra');
  assert.equal(check.stand.priceModel.extras.alcantara.priceEur,109);
  assert.equal(check.pruefsumme,fresh.pruefsumme,'Prüfsumme = echter Stand');
  // Veröffentlichen mit genau dieser Prüfsumme klappt (kein falsches 409).
  assert.equal((await publishRelease(db,{...owner,expectedRevision:check.basisFreigabe,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.code),now:T(5)})).revision,2);
});

test('H2 Ändert sich der Stand bei jedem Lesen: einmal neu laden, dann 409, nichts Halbes',async t=>{
  const db=await fixture(t);
  let price=169;
  const probe=interleaved(db,'dk_packages',async runs=>{
    const current=row(db,'dk_packages','classic');
    price+=1;await updateEntry(db,{table:'dk_packages',id:'classic',version:current.version,changes:{base_price_eur:price},...owner,now:T(2+runs)});
  });
  await assert.rejects(loadReleaseCheck(probe.db),status(409,/ändert sich gerade/));
  assert.equal(probe.runs(),2,'genau ein zweiter Versuch');
});

test('H2 Rückgängig-Prüfung: Veröffentlichen während der Prüfung → Basis aktuell',async t=>{
  const db=await fixture(t);
  await publish(db,T(2));
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(3)});
  await publish(db,T(4));
  await updateEntry(db,{table:'dk_packages',id:'classic',version:2,changes:{base_price_eur:189},...owner,now:T(5)});
  let done=false;
  const wrap=new Proxy(db,{get(target,key){
    if(key==='prepare')return sql=>{
      const statement=target.prepare(sql);
      if(!sql.startsWith('SELECT * FROM dk_releases WHERE revision=coalesce'))return statement;
      return {...statement,bind(...args){statement.bind(...args);return this;},async first(){const result=await statement.first();if(!done){done=true;await publish(db,T(6));}return result;}};
    };
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});
  const check=await loadReleaseCheck(wrap,{toRevision:1});
  assert.equal(check.basisFreigabe,3);
  assert.deepEqual(check.basisStand,(await loadReleaseCheck(db,{toRevision:3})).stand);
});

// ---------- H3: Preis-Abweichungen ----------

const model=change=>{const copy=structuredClone(PRICE_MODEL_V10);change(copy);return copy;};
/** Kennungen sortiert (Reihenfolge der Meldungen ist nicht Teil der Regel). */
const codes=(changed,reference=PRICE_MODEL_V10)=>priceDeviations(changed,reference).map(item=>item.code).sort();

test('H3 Unverändert: keine Abweichung',()=>{
  assert.deepEqual(priceDeviations(structuredClone(PRICE_MODEL_V10)),[]);
});

test('H3 Entferntes Paket ist immer bestätigungspflichtig',()=>{
  const result=priceDeviations(model(m=>{delete m.packages.signature;}));
  assert.equal(result[0].code,'preis:signature');assert.ok(result.slice(1).every(item=>item.code.startsWith('preis:aufschlag:signature:')),'dazu nur seine eigenen Aufschläge');
  assert.match(result[0].text,/Signature.*entfernt/);
  assert.equal(result[0].area,'preise');
});

test('H3 Paket-Grundpreis: Regel aus 2K bleibt (über 20 % oder neu)',()=>{
  assert.deepEqual(codes(model(m=>{m.packages.classic.basePriceEur=199;})),[]);
  assert.deepEqual(codes(model(m=>{m.packages.classic.basePriceEur=209;})),['preis:classic']);
  assert.deepEqual(codes(model(m=>{m.packages.premium={...m.packages.classic,label:'Premium'};})),['preis:premium']);
});

test('H3 Extras mit Einzelpreis: über 20 % oder auf 0 → Häkchen; kleine Änderung ohne',()=>{
  assert.deepEqual(codes(model(m=>{m.extras.alcantara.priceEur=110;})),[],'+10 %');
  assert.deepEqual(codes(model(m=>{m.extras.alcantara.priceEur=80;})),[],'−20 %');
  assert.deepEqual(codes(model(m=>{m.extras.alcantara.priceEur=121;})),['preis:extra:alcantara'],'+21 %');
  assert.deepEqual(codes(model(m=>{m.extras.alcantara.priceEur=0;})),['preis:extra:alcantara'],'auf 0');
  const text=priceDeviations(model(m=>{m.extras.alcantara.priceEur=149;}))[0].text;
  assert.match(text,/Alcantara.*100 € → 149 €/);
});

test('H3 Extras mit Stufen: von 0 auf mehr als 0 und über 20 % → Häkchen je Stufe',()=>{
  assert.deepEqual(codes(model(m=>{m.extras.geruch.stages.leicht=10;})),['preis:extra:geruch:leicht'],'0 → 10 €');
  assert.deepEqual(codes(model(m=>{m.extras.geruch.stages.leicht=0;})),[],'0 bleibt 0');
  assert.deepEqual(codes(model(m=>{m.extras.tierhaare.stages.mittel=66;})),[],'+10 %');
  assert.deepEqual(codes(model(m=>{m.extras.tierhaare.stages.stark=129;m.extras.dachhimmel.stages.flecken=99;})),['preis:extra:dachhimmel:flecken','preis:extra:tierhaare:stark']);
  assert.match(priceDeviations(model(m=>{m.extras.geruch.stages.leicht=10;}))[0].text,/Geruch.*leicht.*0 € → 10 €/);
});

test('H3 Neue und entfernte Extras oder Stufen: mit Preis → Häkchen, 0 € neu → ohne',()=>{
  assert.deepEqual(codes(model(m=>{m.extras.wachs={label:'Wachs',priceEur:50};})),['preis:extra:wachs']);
  assert.deepEqual(codes(model(m=>{m.extras.gratis={label:'Gratis-Check',priceEur:0};})),[]);
  assert.deepEqual(codes(model(m=>{delete m.extras.lederpflege;})),['preis:extra:lederpflege']);
  assert.deepEqual(codes(model(m=>{m.extras.tierhaare.stages.extrem=150;})),['preis:extra:tierhaare:extrem']);
  assert.deepEqual(codes(model(m=>{delete m.extras.dachhimmel.stages.flecken;})),['preis:extra:dachhimmel:flecken']);
  assert.deepEqual(codes(model(m=>{delete m.extras.geruch.stages.leicht;})),['preis:extra:geruch:leicht'],'auch eine kostenlose Stufe entfällt nie still');
  // Wechsel Einzelpreis ↔ Stufen: jede Stufe und der alte Einzelpreis zählen einzeln.
  assert.deepEqual(codes(model(m=>{m.extras.alcantara={label:'Alcantara',stages:{leicht:99,stark:199}};})),['preis:extra:alcantara','preis:extra:alcantara:leicht','preis:extra:alcantara:stark']);
});

test('H3 Aufschläge: über 20 % oder auf 0 → Häkchen',()=>{
  assert.deepEqual(codes(model(m=>{m.surcharges.innen.mittel=70;})),[],'+17 %');
  assert.deepEqual(codes(model(m=>{m.surcharges.innen.mittel=80;})),['preis:aufschlag:innen:mittel'],'+33 %');
  assert.deepEqual(codes(model(m=>{m.surcharges.lack.stark=0;})),['preis:aufschlag:lack:stark']);
  assert.match(priceDeviations(model(m=>{m.surcharges.innen.mittel=80;}))[0].text,/Aufschlag innen mittel.*60 € → 80 €/);
});

test('H3 Größenfaktoren: über 20 %, Wechsel Preis ↔ nach Prüfung, neue und entfernte Klassen mit Faktor → Häkchen',()=>{
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.mittelklasse.factorPercent=140;})),[],'+12 %');
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.mittelklasse.factorPercent=160;})),['preis:faktor:mittelklasse'],'+28 %');
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.kompakt={...m.vehicleClasses.kompakt,factorPercent:null,priceMode:'inspection'};})),['preis:faktor:kompakt']);
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.luxus={...m.vehicleClasses.luxus,factorPercent:150,priceMode:'price'};})),['preis:faktor:luxus']);
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.bus={label:'Bus',factorPercent:180,priceMode:'price'};})),['preis:faktor:bus']);
  assert.deepEqual(codes(model(m=>{m.vehicleClasses.sonder={label:'Sonder',factorPercent:null,priceMode:'inspection'};})),[],'neu nach Prüfung: kein Preis');
  assert.deepEqual(codes(model(m=>{delete m.vehicleClasses.van_transporter;})),['preis:faktor:van_transporter']);
  assert.deepEqual(codes(model(m=>{delete m.vehicleClasses.oldtimer;})),[],'entfernt ohne Faktor');
  assert.match(priceDeviations(model(m=>{m.vehicleClasses.mittelklasse.factorPercent=160;}))[0].text,/SUV-Limousine.*125 % → 160 %/);
});

test('H3 Kennungen sind eindeutig und kurz genug für die Bestätigung',()=>{
  const changed=model(m=>{
    delete m.packages.high_end;m.packages.classic.basePriceEur=299;
    for(const extra of Object.values(m.extras)){if(extra.stages)for(const stage of Object.keys(extra.stages))extra.stages[stage]+=100;else extra.priceEur+=100;}
    for(const area of Object.values(m.surcharges))for(const stage of Object.keys(area))area[stage]+=100;
    m.vehicleClasses.mittelklasse.factorPercent=300;
  });
  const list=codes(changed);
  assert.ok(list.length>=20,String(list.length));
  assert.equal(new Set(list).size,list.length);
  assert.ok(list.every(code=>code.length<=120));
});

test('H3 Veröffentlichen: starke Extra-Änderung nur mit Häkchen, kleine ohne; KI legt keine Preis-Entwürfe an (B-2)',async t=>{
  const db=await fixture(t);
  await updateEntry(db,{table:'dk_price_rules',id:'extra:alcantara',version:1,changes:{amount_eur:200},...owner,now:T(2)});
  let hash=await pruefsumme(db);
  await assert.rejects(publishRelease(db,{...owner,expectedRevision:0,expectedHash:hash,now:T(3)}),status(409,/Bestätigung fehlt.*Alcantara/));
  assert.equal((await publishRelease(db,{...owner,expectedRevision:0,expectedHash:hash,confirmed:['preis:extra:alcantara'],now:T(3)})).revision,1);
  await updateEntry(db,{table:'dk_price_rules',id:'extra:alcantara',version:2,changes:{amount_eur:210},...owner,now:T(4)});
  hash=await pruefsumme(db);
  assert.equal((await publishRelease(db,{...owner,expectedRevision:1,expectedHash:hash,now:T(5)})).revision,2,'+5 % ohne Häkchen');
  // B-2 (Lars 22.12.2026): Preise nur Lars, auch als Entwurf.
  await assert.rejects(createEntry(db,{table:'dk_price_rules',values:{kind:'extra',rule_key:'wachs',only_for:null,included_in:null,rule_kind:'extra',id:'ki-wachs',stage:'',label:'Wachs',amount_eur:500,from_price:false,status:'entwurf'},...ki,now:T(6)}),status(403,/nur Lars/));
  assert.equal(V10_LIVE_GATE.open,true);
});

// ---------- H4: Umsortieren ----------

test('H4 Umsortieren ändert die Reihenfolge auf der Webseite: neue Prüfsumme, alte Prüfsumme → 409 (gewollt)',async t=>{
  const db=await fixture(t);
  const before=await loadReleaseCheck(db);
  assert.deepEqual(Object.keys(before.stand.priceModel.packages),['classic','signature','ceramic','high_end']);
  const versions=Object.fromEntries(db.sql.prepare('SELECT id,version FROM dk_packages').all().map(item=>[item.id,item.version]));
  await reorderEntries(db,{table:'dk_packages',order:['signature','classic','ceramic','high_end'].map(id=>({id,version:versions[id]})),...owner,now:T(2)});
  const after=await loadReleaseCheck(db);
  assert.deepEqual(Object.keys(after.stand.priceModel.packages),['signature','classic','ceramic','high_end'],'Reihenfolge = Anzeige-Reihenfolge');
  assert.notEqual(after.pruefsumme,before.pruefsumme);
  await assert.rejects(publishRelease(db,{...owner,expectedRevision:0,expectedHash:before.pruefsumme,now:T(3)}),status(409,/seit dem Öffnen geändert/));
  assert.equal(count(db,'dk_releases'),0);
});

// ---------- H5: Migration löscht nur bekannte Schema-Objekte ----------

const FOREIGN=[
  ['Trigger','dk_fremd_trigger','CREATE TRIGGER dk_fremd_trigger AFTER INSERT ON dk_faq BEGIN SELECT 1; END'],
  ['Sicht','dk_fremd_sicht','CREATE VIEW dk_fremd_sicht AS SELECT id FROM dk_faq'],
  ['Index','dk_fremd_index','CREATE INDEX dk_fremd_index ON dk_faq(question)']
];
for(const [kind,name,sql] of FOREIGN){
  test(`H5 Altstand mit fremdem ${kind} „${name}“: nichts gelöscht, Datenkern startet nicht (klare Meldung), nichts geändert`,async t=>{
    const db=new PanelDatabase(':memory:');t.after(()=>db.close());
    for(const statement of ALTSTAND.statements)db.sql.exec(statement);
    db.sql.exec(sql);
    const before=dkObjects(db),data=dump(db);
    const result=await startDatenkern({DB:db,PANEL_DATENKERN_ENABLED:'true'});
    assert.equal(result.state,'fehler');
    assert.match(result.reason,new RegExp(`${kind} ${name}`));
    assert.match(result.reason,/unbekannt/i);
    assert.match(result.reason,/nicht gelöscht|nichts geändert/i);
    assert.deepEqual(dkObjects(db),before,'kein Objekt gelöscht oder angelegt');
    assert.deepEqual(dump(db),data,'Daten unverändert');
  });
}

test('H5 Altstand ohne fremde Objekte wird weiter nachgerüstet (bekannte Objekte neu angelegt)',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  for(const statement of ALTSTAND.statements)db.sql.exec(statement);
  const result=await startDatenkern({DB:db,PANEL_DATENKERN_ENABLED:'true'});
  assert.equal(result.state,'an',JSON.stringify(result));
  assert.equal(db.sql.prepare('SELECT version FROM dk_schema_version').get().version,DATENKERN_SCHEMA_VERSION);
});

// ---------- H6: ehrliche Startmeldung, wiederholbare Startwerte ----------

/** Hülle um die echte Datenbank: Der n-te Schreib-Stapel (batch) schlägt fehl. */
function failingBatch(db,failOn){
  let batches=0;
  return new Proxy(db,{get(target,key){
    if(key==='batch')return statements=>{batches++;if(batches===failOn)return Promise.reject(new Error('Testfehler im Stapel '+batches));return target.batch(statements);};
    const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
  }});
}

test('H6 Fehler in der Migration: „nichts geändert“ stimmt (kein dk_-Objekt angelegt)',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  const result=await startDatenkern({DB:failingBatch(db,1),PANEL_DATENKERN_ENABLED:'true'});
  assert.equal(result.state,'fehler');
  assert.match(result.reason,/nichts geändert/i);
  assert.deepEqual(dkObjects(db),[]);
});

test('H6 Fehler bei den Startwerten nach der Migration: Meldung sagt ehrlich, dass das Schema angelegt ist',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  const result=await startDatenkern({DB:failingBatch(db,2),PANEL_DATENKERN_ENABLED:'true'});
  assert.equal(result.state,'fehler');
  assert.doesNotMatch(result.reason,/nichts geändert/i);
  assert.match(result.reason,/Startwerte/);
  assert.match(result.reason,/Schema.*(angelegt|nachgerüstet)/);
  assert.equal(db.sql.prepare('SELECT version FROM dk_schema_version').get().version,DATENKERN_SCHEMA_VERSION,'Schema ist wirklich angelegt');
  assert.equal(count(db,'dk_packages'),0,'Startwerte nicht halb angelegt');
});

test('H6 Startwerte zweimal anlegen = gleicher Stand (auch nach Änderungen und Papierkorb)',async t=>{
  const db=await fixture(t);
  const first=dump(db);
  await seedDatenkern(db,{now:T(2)});
  assert.deepEqual(dump(db),first,'zweimal = einmal');
  await updateEntry(db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:179},...owner,now:T(3)});
  await moveToTrash(db,{table:'dk_places',id:db.sql.prepare('SELECT id FROM dk_places ORDER BY id LIMIT 1').get().id,version:1,...owner,now:T(4)});
  assert.equal(count(db,'dk_trash'),1);
  const changed=dump(db);
  await seedDatenkern(db,{now:T(5)});
  assert.deepEqual(dump(db),changed,'Änderungen von Lars bleiben, nichts doppelt');
});

test('H6 Neue Startwerte in einer späteren Fassung kollidieren mit einem eigenen Eintrag: Start bricht nicht ab, eigener Eintrag bleibt',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernSchema(db);
  const seed=datenkernSeedRows().find(item=>item.values.id==='extra:alcantara');
  const values={...seed.values,id:'eigen-alcantara',amount_eur:111,status:'aktiv',updated_at:T(1),updated_by:owner.actor,updated_by_kind:'betreiber'};
  const columns=Object.keys(values);
  db.sql.prepare(`INSERT INTO dk_price_rules(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).run(...columns.map(column=>values[column]));
  await seedDatenkern(db,{now:T(2)});
  assert.equal(row(db,'dk_price_rules','eigen-alcantara').amount_eur,111);
  assert.equal(row(db,'dk_price_rules','extra:alcantara'),undefined,'Startwert übersprungen, eigener Eintrag gewinnt');
  assert.ok(count(db,'dk_packages')>0,'übrige Startwerte angelegt');
});

// ---------- Feste Bausteine der Webseite (Codex-Befund zu Webseite PR #128) ----------

test('Webseite braucht feste Pakete, Klassen und Stufen: Entfernen wird beim Speichern mit klarem Grund abgelehnt',async t=>{
  const db=await fixture(t);
  const fixed=[
    ['dk_packages','high_end',/Die Webseite braucht: Paket „Ceramic High End“\./],
    ['dk_vehicle_classes','kleinwagen',/Fahrzeugklasse „Kleinwagen[^“]*“/],
    ['dk_vehicle_classes','oldtimer',/Fahrzeugklasse „Oldtimer[^“]*“/],
    ['dk_price_rules','extra:geruch:stark',/„Geruch[^“]*“ Stufe stark/],
    ['dk_price_rules','extra:dachhimmel:standard',/„Dachhimmel[^“]*“ Stufe standard/]
  ];
  let hour=2;
  for(const [table,id,reason] of fixed){
    await assert.rejects(moveToTrash(db,{table,id,version:1,...owner,now:T(hour)}),status(422,reason),id+' in den Papierkorb');
    await assert.rejects(updateEntry(db,{table,id,version:1,changes:{status:'entwurf'},...owner,now:T(hour)}),status(422,reason),id+' auf Entwurf');
    const {deleted_at,status:state,version}=row(db,table,id);
    assert.deepEqual([deleted_at,state,version],[null,'aktiv',1],id+' unverändert');
  }
  const extra=(id,stage)=>({id,kind:'extra',rule_key:'kindersitz',rule_kind:'extra',stage,label:'Kindersitz',amount_eur:29,only_for:null,included_in:null,from_price:false,status:'aktiv'});
  await assert.rejects(createEntry(db,{table:'dk_price_rules',values:extra('extra:kindersitz:leicht','leicht'),...owner,now:T(hour)}),status(422,/Neues Extra „Kindersitz“ braucht einen festen Preis/),'neues Extra mit Stufen');
  await createEntry(db,{table:'dk_price_rules',values:extra('extra:kindersitz',''),...owner,now:T(hour)});
  // Preis ändern geht, Extras ohne feste Frage dürfen weg, neue Pakete dürfen dazu.
  await updateEntry(db,{table:'dk_packages',id:'high_end',version:1,changes:{base_price_eur:1249},...owner,now:T(++hour)});
  await moveToTrash(db,{table:'dk_price_rules',id:'extra:felgen_ceramic',version:1,...owner,now:T(++hour)});
  const {revision}=await publish(db,T(++hour));
  assert.equal(revision,1);
});

test('Eine Freigabe ohne festes Paket gilt nie: nicht live, kein Rückgängig dorthin',async t=>{
  const db=await fixture(t);
  await publish(db,T(2));
  const old=JSON.parse(db.sql.prepare('SELECT payload_json FROM dk_releases WHERE revision=1').get().payload_json);
  delete old.priceModel.packages.signature;
  const text=JSON.stringify(old),hash=createHash('sha256').update(text).digest('hex');
  const columns=db.sql.prepare('PRAGMA table_info(dk_releases)').all().map(item=>item.name);
  const base={...db.sql.prepare('SELECT * FROM dk_releases WHERE revision=1').get(),revision:2,payload_json:text,payload_hash:hash,published_at:T(3),based_on_log_id:db.sql.prepare('SELECT max(id) AS n FROM dk_change_log').get().n};
  db.sql.prepare(`INSERT INTO dk_releases(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).run(...columns.map(name=>base[name]));
  await assert.rejects(loadLiveRelease(db),status(500,/Freigabe 2 ist ungültig: .*Paket „signature/i));
  await assert.rejects(rollbackRelease(db,{...owner,toRevision:2,expectedRevision:2,expectedHash:hash,now:T(4)}),status(422,/Paket „signature/i));
  const check=await loadReleaseCheck(db,{toRevision:1});
  await rollbackRelease(db,{...owner,toRevision:1,expectedRevision:2,expectedHash:check.pruefsumme,confirmed:check.abweichungen.map(item=>item.code),now:T(5)});
  assert.equal((await loadLiveRelease(db)).revision,3,'gültiger Stand wieder live');
});
