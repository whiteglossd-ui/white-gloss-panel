// Bausteine des Konfigurators im Panel (Lars, 23.12.2026): Nachrüsten, Startwerte, Entwurf → Freigabe → Fassung v4, Rechte, Anfragen.
// Alles über das echte Panel mit Datenbank im Speicher. Nur synthetische Daten, kein Server, keine Mails.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {publishedCatalog} from '../server/fassung-preise.mjs';
import {fassungBody} from '../server/website-fassung.mjs';
import {DATENKERN_MCP_TOOLS} from '../server/datenkern-mcp.mjs';
import {protect,setting} from '../src/worker.mjs';
import {createEntry,updateEntry,loadPublishedRelease,seedKonfigurator,seedKonfiguratorTexte} from '../src/datenkern.mjs';
import {checkPublicText} from '../src/datenkern-inhalte.mjs';
import {nenntDauer} from '../src/datenkern-bausteine.mjs';
import {FRAGEN,fragenSeedRows} from '../src/konfigurator-fragen.mjs';
import {KONFIGURATOR_TEXTE_FRUEHER,konfiguratorTexteVorlage} from '../src/konfigurator-texte-vorlage.mjs';
import * as modul from '../src/konfigurator-bausteine.mjs';
import * as ui from '../src/datenkern-ui.mjs';
import {catalogIdFor,extras,konfiguratorName,konfiguratorOhneSumme} from '../src/catalog.mjs';
import {normalizeSource} from '../src/domain.mjs';
import {applyBausteinNames,inspectWebsiteSource} from '../src/website-intake.mjs';
import {assessmentSeed,normalizeAssessment} from '../src/assessment.mjs';
import {workshopPriceProposal} from '../src/workshop-pricing.mjs';

const {BAUSTEINE,rechne}=modul;
const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
const V2=JSON.parse(readFileSync(new URL('./fixtures/datenkern-v2-e6127f1.json',import.meta.url),'utf8'));

async function panel(t,{before}={}){
  const files=new Map(),db=new PanelDatabase(':memory:');t.after(()=>db.close());before?.(db);
  const env={DB:db,PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),PANEL_DATENKERN_ENABLED:'true',ASSETS:{fetch:async()=>new Response('asset')},
    BUCKET:{async put(key,value){files.set(key,Buffer.from(value));},async get(key){return files.has(key)?{body:new Uint8Array(files.get(key))}:null;},async delete(){}}};
  const app=await createApplication(env);
  await setting(env,'numberAudit',true);await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);await setting(env,'websiteBaseline',{maxId:0});
  const raw='c'.repeat(64);db.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),'owner@example.invalid',Date.now()+3600000,Date.now());
  const call=async(method,path,body)=>{
    const text=body===undefined||body instanceof FormData?body:JSON.stringify(body);
    const response=await app.fetch(new Request(origin+'/api/datenkern'+path,{method,headers:{origin,cookie:'__Host-wg-session='+raw,...(typeof text==='string'?{'content-type':'application/json'}:{})},body:text}));
    return {status:response.status,data:await response.json().catch(()=>null)};
  };
  const change=async(table,id,changes)=>{
    const row=(await call('GET','/eintraege/'+table)).data.find(item=>item.id===id);
    return call('PATCH','/eintraege/'+table+'/'+id,{version:row.version,changes});
  };
  const publish=async()=>{
    const {data:check}=await call('GET','/freigabe-pruefung');
    const result=await call('POST','/veroeffentlichen',{expectedRevision:check.basisFreigabe,pruefsumme:check.pruefsumme,note:'Test',bestaetigt:check.abweichungen.map(item=>item.code)});
    assert.equal(result.status,201,JSON.stringify(result.data));return check;
  };
  const website=async path=>app.fetch(new Request(origin+'/api/website/'+path,{headers:{authorization:'Bearer '+secret}}));
  const fassung=async v=>(await (await website('fassung?v='+v)).json()).live;
  const intake=async inquiry=>{const response=await app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({inquiry})}));return {status:response.status,data:await response.json()};};
  return {env,db,app,call,change,publish,website,fassung,intake};
}
const count=(db,sql)=>db.sql.prepare(sql).get().n;
const anfrage=(changes={})=>({id:1766318400000777,intake_version:1,test:true,request_kind:'konfigurator',customer_name:'Synthetische Anfrage',email:'test@example.invalid',phone:'07451 000000',vehicle:'Testmarke Modell',
  vehicle_make:'Testmarke',vehicle_model:'Modell',package_id:'bausteine',class_id:'mittelklasse',extra_ids:['innenreinigung','aussenwaesche','tierhaare','lederreparatur','folierung'],city_slug:'freudenstadt',note:'TEST · Konfigurator',
  total_cents:23900,pickup_cents:0,preferred_date:'',preferred_slot:'',address:'',review_email_consent:false,requested_services:[],pickup_requested:false,...changes});

test('B1 Oberfläche und Rechenmodul kennen dieselben Bereiche, Ziele, Angaben, Pflichtbausteine und Voreinstellungen',()=>{
  assert.deepEqual(ui.BAUSTEIN_BEREICHE,modul.BEREICHE.map(({key,titel})=>[key,titel]));
  assert.deepEqual(ui.BAUSTEIN_ZIELE,modul.ZIELE.map(({key,titel})=>[key,titel]));
  assert.deepEqual(ui.BAUSTEIN_ANGABEN.map(([feld,,stufen])=>[feld,stufen.map(([id])=>id)]),Object.entries(modul.ANGABEN).map(([feld,stufen])=>[feld,[...stufen]]));
  assert.deepEqual([...ui.BAUSTEIN_PFLICHT],[...modul.PFLICHT]);
  assert.deepEqual(ui.BAUSTEIN_PAKETE.map(([id])=>id),[...modul.PAKETE]);
});

test('B2 Nachrüsten von Version 2 (live vor dieser Änderung): Bausteine und Fragen kommen dazu, alte Zeilen und Freigaben bleiben gleich',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V2.statements)db.sql.exec(sql);}});
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,4);
  assert.equal(count(p.db,'SELECT count(*) n FROM dk_bausteine'),BAUSTEINE.length);
  const alt=new PanelDatabase(':memory:');
  try{
    for(const sql of V2.statements)alt.sql.exec(sql);
    const tables=alt.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'dk_*' AND name NOT IN ('dk_schema_version','dk_change_log')").all().map(row=>row.name);
    // Der Dachhimmel hat seit dem 23.12.2026 neue Stufenpreise (0/39/79). Lars hatte sie hier nie geändert.
    const getauscht=new Set([...KONFIGURATOR_TEXTE_FRUEHER.map(([,id])=>id),...['leicht','flecken','stark'].map(stufe=>'extra:dachhimmel:'+stufe)]);
    for(const table of tables){
      const now=new Map(p.db.sql.prepare(`SELECT rowid AS r,* FROM ${table}`).all().map(row=>[row.r,row]));
      for(const row of alt.sql.prepare(`SELECT rowid AS r,* FROM ${table}`).all())
        if(!getauscht.has(row.id))assert.deepEqual({...now.get(row.r)},{...row},table+' '+(row.id??row.r));
    }
  }finally{alt.close();}
  // Zweiter Start: nichts doppelt.
  const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');
  await createApplication(p.env);
  assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher);
});

test('B3 Startbestand: genau das Rechenmodul, keine Zeiten, alle Texte bestehen den Faktenwächter',async t=>{
  const p=await panel(t);await p.publish();
  const live=await p.fassung(4);
  assert.deepEqual(live.bausteine.map(({foto:_f,...item})=>item),BAUSTEINE.map(({foto:_f,...item})=>JSON.parse(JSON.stringify(item))));
  assert.ok(Object.values(live.priceModel.packages).every(item=>item.durations===null));
  assert.equal(live.inhalte.dauer,undefined);
  for(const item of live.bausteine)for(const text of [item.label,item.text,item.tipp,...item.details,...item.empfehlungen.map(regel=>regel.weil)]){
    assert.equal(nenntDauer(text),false,item.id+': '+text);assert.deepEqual(checkPublicText(text),[],item.id+': '+text);
  }
  for(const text of FRAGEN.flat())assert.equal(nenntDauer(text),false,text);
  const texte=new Set(live.texte.map(item=>item.key));
  for(const row of fragenSeedRows())assert.ok(texte.has(row.values.id.slice('konfigurator:'.length)),row.values.id);
  // Paketnamen haben im Ratgeber nichts verloren (Lars, 19:24 Uhr).
  assert.doesNotMatch(JSON.stringify([live.bausteine.map(({pakete:_p,regelPaket:_r,...item})=>item),live.texte.filter(item=>texte.has(item.key))]).replaceAll('felgen_ceramic',''),/Classic|Signature|Ceramic\b/);
});

test('B4 Entwurf wirkt nie live: Preis, Text, Begründung und neuer Baustein erst nach dem Veröffentlichen, v2 und v3 bleiben gleich',async t=>{
  const p=await panel(t);await p.publish();
  const [v2,v3,v4]=[await p.fassung(2),await p.fassung(3),await p.fassung(4)];
  const weil='der Kunststoff innen wieder satt aussehen soll';
  assert.equal((await p.change('dk_bausteine','kunststoffpflege',{preis_eur:49,text:'Frischt matte Kunststoffteile innen auf.',bestaetigt:true,
    empfehlungen:[{ziele:['verkauf'],zustand:[],weil}]})).status,200);
  assert.equal((await p.call('POST','/eintraege/dk_bausteine',{values:{id:'cabrio-verdeck',label:'Cabrioverdeck pflegen',bereich:'aussen',preis_art:'eigen',preis_eur:179,ab:true,bestaetigt:true,
    text:'Reinigt und schützt das Stoffverdeck.',tipp:'Sinnvoll vor dem Winter.',sort_order:900}})).status,201);
  assert.deepEqual(await p.fassung(4),v4,'nur Entwurf');
  await p.publish();
  let neu=await p.fassung(4);
  const kunststoff=neu.bausteine.find(item=>item.id==='kunststoffpflege');
  assert.deepEqual([kunststoff.preisEur,kunststoff.status,kunststoff.text,kunststoff.empfehlungen[0].weil],[49,'bestaetigt','Frischt matte Kunststoffteile innen auf.',weil]);
  assert.ok(!neu.bausteine.some(item=>item.id==='cabrio-verdeck'),'Entwurf-Baustein bleibt draußen, auch wenn anderes veröffentlicht wird');
  assert.equal((await p.change('dk_bausteine','cabrio-verdeck',{status:'aktiv'})).status,200);
  await p.publish();neu=await p.fassung(4);
  assert.equal(neu.bausteine.find(item=>item.id==='cabrio-verdeck').preisEur,179);
  const stabil=live=>{const {revision:_r,payloadHash:_h,publishedAt:_p,...rest}=live;return rest;};
  assert.deepEqual(stabil(await p.fassung(2)),stabil(v2));assert.deepEqual(stabil(await p.fassung(3)),stabil(v3));
  // Rechnen mit der Fassung: Die 10 € mehr kommen genau an.
  const wahl={fahrzeug:'kompakt',bausteine:['innenreinigung','aussenwaesche','kunststoffpflege']};
  const summe=live=>rechne(wahl,live.priceModel,live.bausteine).totalEur;
  assert.equal(summe(neu)-summe(v4),10);
});

test('B5 Abgelehnt und nicht gespeichert: Zeitangaben, erfundene Regeln, Pflichtbaustein im Papierkorb, Preis bei Partnerleistung',async t=>{
  const p=await panel(t),vorher=JSON.stringify(p.db.sql.prepare('SELECT * FROM dk_bausteine ORDER BY id').all());
  for(const [id,changes] of [['polymer',{text:'Fertig in zwei Stunden, danach glänzt der Lack.'}],['polymer',{tipp:'Dauert 45 Minuten.'}],['polymer',{empfehlungen:[{ziele:['gibtsnicht'],zustand:[],weil:'es dir gefällt'}]}],
    ['polymer',{empfehlungen:[{ziele:['alltag'],zustand:[],weil:'es nur 30 Minuten dauert'}]}],['polymer',{preis_eur:0}],['polymer',{preis_eur:19.5}],['folierung',{preis_eur:100}],['polymer',{details:['Hält 5 Jahre']}]]){
    const result=await p.change('dk_bausteine',id,changes);assert.ok(result.status>=400&&result.status<500,id+' '+JSON.stringify(changes)+' → '+result.status);assert.ok(result.data.error&&!/erwartet/.test(result.data.error),'fachliche Begründung: '+result.data.error);
  }
  for(const id of modul.PFLICHT){
    const row=p.db.sql.prepare('SELECT version FROM dk_bausteine WHERE id=?').get(id);
    assert.ok((await p.call('POST',`/eintraege/dk_bausteine/${id}/papierkorb`,{version:row.version})).status>=400,id);
  }
  assert.equal(JSON.stringify(p.db.sql.prepare('SELECT * FROM dk_bausteine ORDER BY id').all()),vorher);
});

test('B6 Nur Lars: KI und Team ändern keine Bausteine, die KI-Werkzeuge bieten die Tabelle nur zum Lesen an',async t=>{
  const p=await panel(t),vorher=JSON.stringify(p.db.sql.prepare('SELECT * FROM dk_bausteine ORDER BY id').all());
  for(const actorKind of ['ki','mitarbeiter']){
    await assert.rejects(updateEntry(p.db,{table:'dk_bausteine',id:'polymer',version:1,changes:{preis_eur:1},actor:actorKind+':test',actorKind}),actorKind);
    await assert.rejects(createEntry(p.db,{table:'dk_bausteine',values:{id:'neu',label:'Neu',bereich:'extra',preis_art:'eigen',preis_eur:9,text:'Ein neuer Baustein.',tipp:'Nur ein Test.'},actor:actorKind+':test',actorKind}),actorKind);
  }
  assert.equal(JSON.stringify(p.db.sql.prepare('SELECT * FROM dk_bausteine ORDER BY id').all()),vorher);
  const tabellen=name=>DATENKERN_MCP_TOOLS.find(tool=>tool.name===name).inputSchema.properties.tabelle.enum;
  assert.ok(tabellen('datenkern_eintraege').includes('dk_bausteine'));
  for(const name of ['datenkern_entwurf_anlegen','datenkern_entwurf_aendern'])assert.ok(!tabellen(name).includes('dk_bausteine'),name);
});

test('B7 Alte Freigabe ohne Bausteine: v4 meldet „bausteine: null“, die Webseite nimmt ihre eingebauten',()=>{
  const release={revision:1,payloadHash:'a'.repeat(64),publishedAt:'2026-12-23T08:00:00.000Z',priceModel:{packages:{}},pickup:{},content:{}};
  assert.equal(JSON.parse(fassungBody({release,gateOpen:true,issuedAt:'2026-12-23T09:00:00.000Z',inhalte:{},v4:true})).live.bausteine,null);
  assert.equal(JSON.parse(fassungBody({release,gateOpen:false,issuedAt:'2026-12-23T09:00:00.000Z',inhalte:{},v4:true})).live,null);
});

test('B8 Foto am Baustein: erst nach dem Veröffentlichen abrufbar, mit richtiger Prüfsumme',async t=>{
  const p=await panel(t);await p.publish();
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  const bytes=Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),
    segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),Buffer.from([0x12,0x44,0xFF,0xD9])]);
  const form=new FormData();for(const [key,value] of [['datei',new File([bytes],'motor.jpg',{type:'image/jpeg'})],['kennung','motor-neu'],['dateiname','motor.jpg'],['alt_text','Motorraum nach der Reinigung'],['herkunft','eigen']])form.set(key,value);
  assert.equal((await p.call('POST','/medien',form)).status,201);
  assert.equal((await p.change('dk_media','motor-neu',{status:'aktiv'})).status,200);
  assert.equal((await p.change('dk_bausteine','motorraum',{media_ids:['motor-neu']})).status,200);
  const sha=p.db.sql.prepare("SELECT sha256 FROM dk_media WHERE id='motor-neu'").get().sha256;
  assert.equal((await p.website('medien/'+sha)).status,404,'Entwurf');
  await p.publish();
  const foto=(await p.fassung(4)).bausteine.find(item=>item.id==='motorraum').foto;
  assert.equal(foto.sha256,sha);assert.equal(foto.alt,'Motorraum nach der Reinigung');
  const response=await p.website('medien/'+sha);assert.equal(response.status,200);
  assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),sha);
});

test('B9 Alte Startentwürfe mit Paketnamen werden ersetzt, angefasste nie',async t=>{
  const p=await panel(t),now=new Date(Date.now()+60000).toISOString(),spaeter=new Date(Date.now()+120000).toISOString();
  const vorlage=JSON.stringify(konfiguratorTexteVorlage().filter(row=>row.values.kind!=='seite'));
  assert.doesNotMatch(vorlage,/Classic|Signature|Ceramic|\{preis:/);
  const alt=KONFIGURATOR_TEXTE_FRUEHER.find(([,id])=>id==='konfigurator-preise')[2];
  // Lars hat genau diesen alten Text selbst gespeichert: Er bleibt.
  await updateEntry(p.db,{table:'dk_faq',id:'konfigurator-preise',version:1,changes:{answer:alt},actor:'owner',actorKind:'betreiber',now});
  await seedKonfiguratorTexte(p.db,{now:spaeter});
  assert.equal(p.db.sql.prepare("SELECT answer FROM dk_faq WHERE id='konfigurator-preise'").get().answer,alt);
  const q=await panel(t,{before:db=>{for(const sql of V2.statements)db.sql.exec(sql);}});
  for(const [table,id,text] of KONFIGURATOR_TEXTE_FRUEHER){
    const row=q.db.sql.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    assert.equal(row.status,'entwurf',id);assert.notEqual(row.answer??row.body,text,id);assert.equal(row.version,2,id);
  }
});

test('B10 Namen und Zuordnung im Panel: jeder Baustein hat einen lesbaren Namen, Reparaturen und Partner zählen nie zur Summe',()=>{
  assert.equal(konfiguratorName('packages','bausteine'),'Eigene Zusammenstellung');
  const ausV10=new Set(['tierhaare','geruch','dachhimmel','lederpflege','alcantara','felgen_ceramic','politur_dreistufig','polymer']);
  for(const item of BAUSTEINE){assert.notEqual(konfiguratorName('extras',item.id),item.id);if(!ausV10.has(item.id))assert.equal(konfiguratorName('extras',item.id),item.label);}
  assert.deepEqual([...konfiguratorOhneSumme].sort(),BAUSTEINE.filter(item=>['reparatur','partner'].includes(item.bereich)).map(item=>item.id).sort());
  for(const [id,ziel] of [['motorraum','motor'],['glas','glas'],['lederreparatur','leder-repair'],['textilreparatur','stoff-loch']]){
    assert.equal(catalogIdFor('extras',id),ziel);
    assert.equal(extras.find(item=>item.id===ziel).priceCents,BAUSTEINE.find(item=>item.id===id).preisEur*100,id+': gleicher Startpreis wie im Panel');
  }
});

test('B11 Anfrage ohne Paket: Summe bleibt, Reparatur und Partner stehen ausdrücklich nicht in der Summe',()=>{
  const source=normalizeSource(anfrage());
  assert.equal(source.package,'Eigene Zusammenstellung');
  assert.deepEqual(source.extras,['Innenreinigung','Außen normal','Tierhaare','Leder reparieren','Autofolierung']);
  assert.deepEqual(source.offeneExtras,['Leder reparieren','Autofolierung']);
  const seed=normalizeAssessment({...assessmentSeed(source),pricesReviewed:true});
  assert.equal(seed.totalCents,23900);assert.equal(seed.lines[0].title,'Eigene Zusammenstellung');
  const text=Object.fromEntries(seed.lines.map(line=>[line.title,line.description]));
  assert.match(text.Tierhaare,/Im Gesamtpreis/);assert.match(text['Leder reparieren'],/Nicht in der Summe/);assert.match(text.Autofolierung,/Nicht in der Summe/);
  const vorschlag=workshopPriceProposal(source,{prices:{}});
  assert.equal(vorschlag.knownSubtotalCents,23900);assert.equal(vorschlag.totalCents,null,'erst nach Prüfung vollständig');
  assert.deepEqual(vorschlag.lines.filter(line=>line.amountCents===null).map(line=>line.title),['Leder reparieren','Autofolierung']);
  assert.equal(workshopPriceProposal(normalizeSource(anfrage({extra_ids:['innenreinigung']})),{prices:{}}).totalCents,23900);
  // Luxus: kein erfundener Preis und auch kein „im Gesamtpreis enthalten“.
  const luxus=normalizeSource(anfrage({class_id:'luxus',total_cents:0,extra_ids:['innenreinigung','keramik']}));
  assert.ok(assessmentSeed(luxus).lines.every(line=>line.amountCents===0&&/Prüfung/.test(line.description)));
  // Bisherige Anfragen mit Paket bleiben genau wie sie waren.
  assert.equal('offeneExtras' in normalizeSource(anfrage({package_id:'signature',extra_ids:['tierhaare']})),false);
});

test('B12 Anfrage über die echte Schnittstelle: Namen aus der Freigabe, auch für einen im Panel angelegten Baustein',async t=>{
  const p=await panel(t);
  t.mock.method(globalThis,'fetch',async()=>{throw Error('kein Netz im Test');});
  assert.equal((await p.call('POST','/eintraege/dk_bausteine',{values:{id:'kunstleder-flicken',label:'Kunstleder flicken',bereich:'reparatur',preis_art:'eigen',preis_eur:89,ab:true,richtwert:true,bestaetigt:true,
    text:'Kleine Löcher im Kunstleder nach Prüfung.',tipp:'Ein Foto hilft bei der Einschätzung.',sort_order:910}})).status,201);
  assert.equal((await p.change('dk_bausteine','kunstleder-flicken',{status:'aktiv'})).status,200);
  assert.equal((await p.change('dk_bausteine','aussenwaesche',{label:'Handwäsche außen'})).status,200);
  await p.publish();
  const inquiry=anfrage({extra_ids:['innenreinigung','aussenwaesche','kunstleder-flicken']});
  const first=await p.intake(inquiry);assert.equal(first.status,200,JSON.stringify(first.data));
  assert.equal((await p.intake(inquiry)).data.reference,first.data.reference,'Wiederholung bleibt derselbe Auftrag');
  const {source}=JSON.parse(p.db.sql.prepare('SELECT data FROM orders').get().data);
  assert.deepEqual(source.extras,['Innenreinigung','Handwäsche außen','Kunstleder flicken']);assert.deepEqual(source.offeneExtras,['Kunstleder flicken']);
  // Ohne Freigabe oder bei alten Paketanfragen ändert sich nichts.
  const alt=inspectWebsiteSource(anfrage({package_id:'classic'}));
  assert.equal(applyBausteinNames(alt,{tierhaare:{label:'X',offen:true}}),alt);assert.equal(applyBausteinNames(alt,undefined),alt);
});

test('B13 Ein Preis für alles: Motorraum, Scheiben und Reparaturen aus der Freigabe gelten auch für neue Angebote',async t=>{
  const p=await panel(t);
  assert.equal((await p.change('dk_bausteine','motorraum',{preis_eur:119})).status,200);
  await p.publish();
  const release=await loadPublishedRelease(p.db),catalog=publishedCatalog(release);
  assert.deepEqual([catalog.prices.motor,catalog.prices.glas,catalog.prices['leder-repair'],catalog.prices['stoff-loch']],[11900,9900,13900,11900]);
  assert.deepEqual(catalog.namen.dellen,{label:'Dellen entfernen',offen:true});
  assert.ok(release.bausteine.length===BAUSTEINE.length);
  assert.equal((await seedKonfigurator(p.db)).angelegt,0,'Startwerte überschreiben nie');
});

const V3=JSON.parse(readFileSync(new URL('./fixtures/datenkern-v3-e90d343.json',import.meta.url),'utf8'));
const alleBausteine=db=>new Map(db.sql.prepare('SELECT * FROM dk_bausteine').all().map(row=>[row.id,{...row}]));

test('B14 Umstellung von Version 3 (live am 23.12.2026): neue Bausteine und Preise, Weggefallenes im Papierkorb, zweiter Start ändert nichts',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V3.statements)db.sql.exec(sql);}});
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,4);
  const rows=alleBausteine(p.db);
  assert.deepEqual([...rows.values()].filter(row=>row.deleted_at).map(row=>row.id).sort(),['felgen_tief','lackreinigung','politur_dreistufig','wachs']);
  assert.deepEqual([rows.get('keramik_1').preis_eur,rows.get('keramik').preis_eur,rows.get('aussenwaesche').preis_eur,rows.get('lederpflege').nur_material],[649,899,39,'["leder"]']);
  assert.deepEqual(p.db.sql.prepare("SELECT stage,amount_eur FROM dk_price_rules WHERE rule_key='dachhimmel' ORDER BY amount_eur").all().map(row=>[row.stage,row.amount_eur]),[['leicht',0],['flecken',39],['stark',79]]);
  // Das Protokoll nennt das System, nie Lars. Der Wächter steht danach wieder.
  assert.equal(count(p.db,"SELECT count(*) n FROM dk_change_log WHERE entity_version>1 AND actor_kind<>'system'"),0);
  assert.throws(()=>p.db.sql.exec("UPDATE dk_bausteine SET preis_eur=1,version=version+1,updated_at='2027-01-01T00:00:00.000Z',updated_by_kind='system' WHERE id='keramik'"),/Nur der Betreiber/);
  await p.publish();
  assert.deepEqual((await p.fassung(4)).bausteine.map(({foto:_f,...item})=>item),BAUSTEINE.map(({foto:_f,...item})=>JSON.parse(JSON.stringify(item))),'genau das Rechenmodul');
  const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');
  await createApplication(p.env);
  assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher);
});

test('B15 Umstellung: Was Lars geändert hat, bleibt; passt das Ergebnis nicht, ändert sich nichts',async t=>{
  const lars=(db,table,id,set)=>db.sql.exec(`UPDATE ${table} SET ${set},version=version+1,updated_at='2026-12-23T19:59:59.000Z',updated_by='betreiber',updated_by_kind='betreiber' WHERE id='${id}'`);
  const alt=sql=>sql.replaceAll(/2026-12-23T\d\d:\d\d:\d\d\.\d{3}Z/g,'2026-12-23T19:09:00.000Z');
  const p=await panel(t,{before:db=>{
    for(const sql of V3.statements)db.sql.exec(alt(sql));
    lars(db,'dk_bausteine','motorraum',"tipp='Gut vor dem Verkauf.'");lars(db,'dk_bausteine','innen_intensiv',"preis_eur=88,bestaetigt=1");lars(db,'dk_price_rules','extra:dachhimmel:stark','amount_eur=149');
    lars(db,'dk_contents','konfigurator:ziel:schutz',"body='Mein eigener Satz zum Schutz.'");
  }});
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  const rows=alleBausteine(p.db);
  assert.equal(rows.get('motorraum').tipp,'Gut vor dem Verkauf.');
  assert.deepEqual([rows.get('innen_intensiv').preis_eur,rows.get('innen_intensiv').bestaetigt],[88,1]);
  assert.equal(p.db.sql.prepare("SELECT amount_eur FROM dk_price_rules WHERE id='extra:dachhimmel:stark'").get().amount_eur,149);
  assert.equal(p.db.sql.prepare("SELECT body FROM dk_contents WHERE id='konfigurator:ziel:schutz'").get().body,'Mein eigener Satz zum Schutz.');
  assert.equal(rows.get('keramik_1').preis_eur,649);
  // Ein eigener Baustein von Lars braucht „Wachs“: Die Umstellung würde ihn kaputt machen, also bleibt alles stehen.
  const q=await panel(t,{before:db=>{
    for(const sql of V3.statements)db.sql.exec(alt(sql));
    db.sql.exec("INSERT INTO dk_bausteine(id,label,bereich,preis_art,preis_eur,braucht,text,tipp,status,updated_at,updated_by,updated_by_kind) VALUES('glanz-paste','Glanzpaste','schutz','eigen',29,'[\"wachs\"]','Mehr Glanz nach dem Wachs.','Nur mit Wachs sinnvoll.','aktiv','2026-12-23T19:30:00.000Z','betreiber','betreiber')");
  }});
  assert.equal(q.env.datenkernStatus.state,'an');
  const bleibt=alleBausteine(q.db);
  assert.equal(bleibt.has('keramik_1'),false);assert.equal(bleibt.get('wachs').deleted_at,null);assert.equal(bleibt.get('keramik').version,1);
});

test('B17 Neuer eingebauter Stand nach der Umstellung: Nur was zuletzt das System gesetzt hat, zieht nach, Lars bleibt',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V3.statements)db.sql.exec(sql);}});
  const guard=p.db.sql.prepare("SELECT sql FROM sqlite_master WHERE name='dk_bausteine_update_guard'").get().sql;
  const setze=(kind,at,id,set)=>p.db.sql.exec(`UPDATE dk_bausteine SET ${set},version=version+1,updated_at='${at}',updated_by='${kind==='system'?'system:faktenblatt-v10':'betreiber'}',updated_by_kind='${kind}' WHERE id='${id}'`);
  // Stand vom 23.12.2026, 21:48 Uhr nachstellen: Innenraum nur in der 899er-Keramik.
  p.db.sql.exec('DROP TRIGGER dk_bausteine_update_guard');
  setze('system','2027-01-01T00:00:00.000Z','innenreinigung',`enthalten_in='["keramik"]'`);
  setze('system','2027-01-01T00:00:00.000Z','innen_intensiv',`enthalten_in='["keramik"]',pakete='["signature","ceramic"]'`);
  setze('system','2027-01-01T00:00:00.000Z','keramik_1',`braucht='["aussen_intensiv"]'`);
  p.db.sql.exec(guard);
  // Danach ändert Lars selbst: Preis und Abhängigkeit von „Intensiv“, ein weggefallener Baustein kommt zurück.
  setze('betreiber','2027-01-01T00:01:00.000Z','innen_intensiv',"preis_eur=88,enthalten_in='[]'");
  setze('betreiber','2027-01-01T00:02:00.000Z','innen_intensiv',`enthalten_in='["keramik"]'`);
  setze('betreiber','2027-01-01T00:01:00.000Z','wachs','deleted_at=NULL,deleted_by=NULL');
  await createApplication(p.env);
  const rows=alleBausteine(p.db),soll=new Map(BAUSTEINE.map(item=>[item.id,item]));
  assert.deepEqual(JSON.parse(rows.get('innenreinigung').enthalten_in),[...soll.get('innenreinigung').enthaltenIn]);
  assert.deepEqual(JSON.parse(rows.get('keramik_1').braucht),[...soll.get('keramik_1').braucht]);
  assert.deepEqual([rows.get('innen_intensiv').preis_eur,rows.get('innen_intensiv').enthalten_in,rows.get('innen_intensiv').pakete],[88,'["keramik"]','["signature"]']);
  assert.equal(rows.get('wachs').deleted_at,null,'von Lars zurückgeholt');
  const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');
  await createApplication(p.env);
  assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher,'zweiter Start ändert nichts');
});

test('B16 Früherer Stand aus dem Protokoll: Die Spalte „nur bei Sitzbezug“ fehlt dort und bekommt ihren Standard',async t=>{
  const p=await panel(t,{before:db=>{for(const sql of V3.statements)db.sql.exec(sql);}});
  const row=alleBausteine(p.db).get('lederpflege');
  assert.equal(row.version,2);
  const result=await p.call('POST','/eintraege/dk_bausteine/lederpflege/zuruecksetzen',{version:2,toVersion:1});
  assert.equal(result.status,200,JSON.stringify(result.data));
  assert.equal(alleBausteine(p.db).get('lederpflege').nur_material,'[]');
});
