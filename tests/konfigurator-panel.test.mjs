// Paketmodell des Konfigurators im Panel (Lars, 24.12.2026, 01:56 bis 02:12 Uhr): Umstellung, Startwerte, Entwurf → Freigabe → Fassung v5,
// Express, Empfehlungen, Hol/Bring, Garantie, Rechte, Vorschau. Alles über das echte Panel mit Datenbank im Speicher.
// Nur synthetische Daten, kein Server, keine Mails.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {publishedCatalog} from '../server/fassung-preise.mjs';
import {DATENKERN_MCP_TOOLS} from '../server/datenkern-mcp.mjs';
import {protect,setting} from '../src/worker.mjs';
import {createEntry,updateEntry,loadPublishedRelease} from '../src/datenkern.mjs';
import {checkPublicText,nenntDauer} from '../src/datenkern-inhalte.mjs';
import {PRICE_MODEL_V10} from '../src/price-engine-v10.mjs';
import * as modul from '../src/konfigurator-angebot.mjs';
import * as ui from '../src/datenkern-ui.mjs';

const {ANGEBOT_V10,empfehle,expressMoeglich,expressPreis,holBringMoeglich,validateAngebot}=modul;
const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
const fixture=name=>JSON.parse(readFileSync(new URL('./fixtures/datenkern-'+name+'.json',import.meta.url),'utf8'));
const V4=fixture('v4-2a4bcbe');

async function panel(t,{before}={}){
  const files=new Map(),db=new PanelDatabase(':memory:');t.after(()=>db.close());before?.(db);
  const env={DB:db,PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),PANEL_DATENKERN_ENABLED:'true',
    ASSETS:{fetch:async()=>new Response('asset')},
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
const kopie=value=>JSON.parse(JSON.stringify(value));
/** Stand vor der Umstellung. Die alte Freigabe kommt vor den Triggern dazu, Änderungen von Lars danach. */
const istTabelle=sql=>/^(?:CREATE TABLE|INSERT)/.test(sql);
const alter=({freigabe=false,danach=[]}={})=>({before:db=>{for(const sql of [...V4.statements.filter(istTabelle),...(freigabe?V4.freigabe:[]),...V4.statements.filter(sql=>!istTabelle(sql)),...danach])db.sql.exec(sql);}});
const NORMAL={ziel:'alltag',innen:'leicht',aussen:'leicht',lack:'leicht',tierhaare:'keine',geruch:'keine',dachhimmel:'keine'};

test('A1 Startwerte passen zum Preismodell, Oberfläche und Modul kennen dieselben Fragen und Antworten',()=>{
  assert.equal(validateAngebot(ANGEBOT_V10,PRICE_MODEL_V10),ANGEBOT_V10);
  assert.deepEqual(ui.BEDINGUNGEN.map(([feld,,werte])=>[feld,werte.map(([wert])=>wert)]),Object.entries(modul.ANGEBOT_FELDER).map(([feld,werte])=>[feld,[...werte]]));
  assert.deepEqual(ANGEBOT_V10.pakete.map(item=>item.id),['classic','signature','ceramic','high_end']);
  for(const extra of ANGEBOT_V10.extras)assert.equal(extra.titel,PRICE_MODEL_V10.extras[extra.id].label,'gleicher Name auf Karte und in der Preisbox');
  assert.deepEqual(ANGEBOT_V10.partner.map(item=>item.preisEur),[null,null,null,null,null],'keine erfundenen Partnerpreise');
  assert.match(ANGEBOT_V10.partner.find(item=>item.id==='scheinwerfer').text,/Meister|Partner/);
});

test('A2 Express: Preise je Größe, nur bei normalem Zustand, nie für Luxus und Oldtimer',()=>{
  const preise=klasse=>ANGEBOT_V10.express.map(item=>expressPreis(item,klasse));
  assert.deepEqual([preise('kompakt'),preise('mittelklasse'),preise('van_transporter')],[[39,49,79],[49,59,99],[59,69,119]]);
  assert.deepEqual(preise('luxus'),[null,null,null]);assert.deepEqual(preise('oldtimer'),[null,null,null]);
  assert.equal(expressMoeglich(NORMAL),true);
  for(const abweichung of [{innen:'mittel'},{innen:'stark'},{aussen:'mittel'},{lack:'stark'},{tierhaare:'leicht'},{geruch:'deutlich'},{dachhimmel:'flecken'},{innen:'katastrophal'}])
    assert.equal(expressMoeglich({...NORMAL,...abweichung}),false,JSON.stringify(abweichung));
});

test('A3 Empfehlungen: Leasingrückgabe und Verkauf führen zu Signature, Schutz zu Ceramic, „Rundum wie neu“ zu High End, sonst Classic',()=>{
  const paket=angaben=>empfehle(ANGEBOT_V10,{...NORMAL,...angaben})?.paket;
  assert.deepEqual(['alltag','lackglanz','schutz','wie_neu','leasing'].map(ziel=>paket({ziel})),['classic','signature','ceramic','high_end','signature']);
  assert.equal(empfehle(ANGEBOT_V10,{...NORMAL,ziel:'leasing'}).titel,'Empfehlung für deine Leasingrückgabe');
  assert.equal(paket({ziel:'verkauf',lack:'mittel'}),'signature');assert.equal(paket({ziel:'verkauf',innen:'stark'}),'signature');assert.equal(paket({ziel:'verkauf'}),'classic');
  assert.doesNotMatch(JSON.stringify(ANGEBOT_V10.empfehlungen),/null Nachzahlung|keine Nachzahlung|garantiert/i,'keine Null-Garantie');
});

test('A4 Hol- und Bringservice ab Signature, Classic und Express ohne',()=>{
  assert.deepEqual(['classic','signature','ceramic','high_end'].map(id=>holBringMoeglich(ANGEBOT_V10,id)),[false,true,true,true]);
  assert.match(ANGEBOT_V10.holBring.text,/Signature/);
});

test('A5 Prüfung des Angebots lehnt Unbekanntes und Cent-Beträge ab',()=>{
  const cases=[a=>{a.express[0].preise.kompakt=39.5;},a=>{delete a.express[0].preise.suv;},a=>{a.empfehlungen[0].paket='leasing';},a=>{a.empfehlungen[0].wenn={farbe:['rot']};},a=>{a.empfehlungen[0].wenn={ziel:['urlaub']};},
    a=>{a.holBring.pakete=['gold'];},a=>{a.pakete[0].enthalten='Text';},a=>{a.partner[0].preisEur=1.5;},a=>{a.begutachtung.oldtimerJahre=0;},a=>{a.rabatt=1;},a=>{a.pakete.push(kopie(a.pakete[0]));}];
  for(const change of cases){const angebot=kopie(ANGEBOT_V10);change(angebot);assert.throws(()=>validateAngebot(angebot,PRICE_MODEL_V10),String(change));}
});

test('B1 Umstellung von Version 4 (live am 24.12.2026): neues Paketmodell, Leasing inaktiv, Verweise auf Signature, zweiter Start ändert nichts',async t=>{
  const p=await panel(t,alter());
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,5);
  assert.deepEqual(p.db.sql.prepare("SELECT id,base_price_eur e,status FROM dk_packages ORDER BY sort_order,id").all().filter(row=>row.status==='aktiv').map(row=>[row.id,row.e]),[['classic',169],['signature',379],['ceramic',599],['high_end',1199]]);
  assert.equal(p.db.sql.prepare("SELECT status FROM dk_packages WHERE id='leasing'").get().status,'inaktiv','bleibt erhalten, ist aber nicht mehr aktiv');
  // Geringe Verschmutzung kostet nach dem Start nichts mehr (Lars, 24.12.2026, 08:52 Uhr), vorher 30 und 39 €.
  assert.deepEqual(['extra:tierhaare:leicht','extra:dachhimmel:leicht','extra:tierhaare:mittel','extra:dachhimmel:flecken'].map(id=>p.db.sql.prepare('SELECT amount_eur e FROM dk_price_rules WHERE id=?').get(id).e),[0,0,60,80]);
  for(const table of ['dk_services','dk_contents','dk_faq','dk_location_pages'])for(const row of p.db.sql.prepare('SELECT * FROM '+table).all())
    assert.doesNotMatch(JSON.stringify(row),/\{preis:leasing\}|\{p:l\}|"package_id":"leasing"/,table+' '+row.id);
  // Die früheren Bausteine bleiben als Daten liegen, nichts wird gelöscht.
  assert.ok(count(p.db,'SELECT count(*) n FROM dk_bausteine')>0);
  assert.throws(()=>p.db.sql.exec("UPDATE dk_express SET preis_suv=1,version=version+1,updated_at='2027-01-01T00:00:00.000Z',updated_by_kind='ki' WHERE id='aussen'"),/Betreiber/);
  await p.publish();
  assert.deepEqual((await p.fassung(5)).angebot,kopie(ANGEBOT_V10),'genau die Startwerte');
  assert.deepEqual((await p.fassung(5)).priceModel.packages,Object.fromEntries(Object.entries(kopie(PRICE_MODEL_V10.packages)).map(([id,item])=>[id,{...item,durations:null}])),'ohne Zeiten (Lars, 23.12.2026)');
  const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');
  await createApplication(p.env);
  assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher);
});

test('B2 Umstellung: Was Lars selbst geändert hat, bleibt',async t=>{
  const lars=(table,id,set)=>`UPDATE ${table} SET ${set},version=version+1,updated_at='2026-12-24T00:55:00.000Z',updated_by='betreiber',updated_by_kind='betreiber' WHERE id='${id}'`;
  const p=await panel(t,alter({danach:[lars('dk_packages','signature','base_price_eur=399'),lars('dk_price_rules','extra:tierhaare:mittel','amount_eur=70'),lars('dk_contents','konfigurator:ziel:schutz',"body='Mein eigener Satz zum Schutz.'")]}));
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  const get=(table,id)=>p.db.sql.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
  assert.equal(get('dk_packages','signature').base_price_eur,399);assert.equal(get('dk_packages','ceramic').base_price_eur,599);
  assert.equal(get('dk_price_rules','extra:tierhaare:mittel').amount_eur,70);
  assert.equal(get('dk_contents','konfigurator:ziel:schutz').body,'Mein eigener Satz zum Schutz.');
  assert.equal(p.db.sql.prepare("SELECT count(*) n FROM dk_change_log WHERE actor_kind='betreiber' AND at>'2026-12-24T00:56:00.000Z'").get().n,0,'die Umstellung läuft als System');
});

test('B3 Freigabe des alten Stands bleibt gültig: v5 meldet „angebot: null“, die Webseite nimmt ihre eingebauten Werte',async t=>{
  const p=await panel(t,alter({freigabe:true}));
  assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
  const live=await p.fassung(5);
  assert.equal(live.revision,1);assert.equal(live.angebot,null);
  assert.equal((await p.fassung(3)).priceModel.packages.leasing.basePriceEur,349,'eine alte Freigabe ändert sich nie von selbst');
  await p.publish();
  assert.deepEqual((await p.fassung(5)).angebot.pakete.map(item=>item.id),['classic','signature','ceramic','high_end']);
  assert.equal((await loadPublishedRelease(p.db)).revision,2);
});

test('B4 Die heutige Webseite (v2 bis v4) bekommt weiter ein Paket „leasing“, zum Preis von Signature',async t=>{
  const p=await panel(t);await p.publish();
  for(const v of [2,3,4]){
    const {packages}=(await p.fassung(v)).priceModel;
    assert.equal(packages.leasing.basePriceEur,packages.signature.basePriceEur,'v'+v);
  }
  assert.equal(Object.hasOwn((await p.fassung(5)).priceModel.packages,'leasing'),false);
});

test('B5 Entwurf wirkt nie live: alle neuen Angaben erst nach dem Veröffentlichen, danach alle zusammen',async t=>{
  const p=await panel(t);await p.publish();const vorher=await p.fassung(5);
  const garantie='4 Jahre Garantie auf die Schutzleistung der Keramik, mit jährlicher Kontrolle bei White-Gloss.';
  for(const [table,id,changes] of [
    ['dk_packages','high_end',{garantie,standzeit:'Standzeit: 4 Jahre',enthalten:['Alles aus Ceramic','Innenraum rundum']}],
    ['dk_packages','classic',{im_konfigurator:true,sort_order:5}],
    ['dk_express','komplett',{preis_kompakt:89}],
    ['dk_partner','dellen',{preis_eur:99}],
    ['dk_partner','folierung',{status:'inaktiv'}],
    ['dk_empfehlungen','leasing',{label:'Für deine Rückgabe',paket:'ceramic'}],
    ['dk_settings','hol_bring_pakete',{value:['ceramic','high_end']}],
    ['dk_settings','oldtimer_jahre',{value:25}],
    ['dk_settings','upgrade_bis_eur',{value:150}],
    ['dk_settings','luxus_marken',{value:['ferrari']}],
    ['dk_settings','extra_buendel',{value:[{...kopie(PRICE_MODEL_V10.bundles[0]),maxEur:170}]}],
    ['dk_contents','konfigurator:abschnitt:paketwahl:titel',{body:'Deine Pakete für dein Auto'}],
    ['dk_contents','konfigurator:ziel:leasing',{title:'Auto geht zurück'}]
  ]){const result=await p.change(table,id,changes);assert.equal(result.status,200,table+' '+id+' '+JSON.stringify(result.data));}
  assert.deepEqual(await p.fassung(5),vorher,'nur Entwurf');
  await p.publish();
  const live=await p.fassung(5),a=live.angebot,finde=(list,id)=>list.find(item=>item.id===id);
  assert.equal(finde(a.pakete,'high_end').garantie,garantie);assert.deepEqual(finde(a.pakete,'high_end').enthalten,['Alles aus Ceramic','Innenraum rundum']);
  assert.equal(finde(a.express,'komplett').preise.kompakt,89);assert.equal(finde(a.partner,'dellen').preisEur,99);assert.equal(finde(a.partner,'folierung'),undefined);
  assert.deepEqual([finde(a.empfehlungen,'leasing').paket,finde(a.empfehlungen,'leasing').titel],['ceramic','Für deine Rückgabe']);
  assert.deepEqual([a.holBring.pakete,a.begutachtung,a.upgradeBisEur],[['ceramic','high_end'],{luxusMarken:['ferrari'],oldtimerJahre:25},150]);
  assert.equal(finde(a.ziele,'leasing').titel,'Auto geht zurück');
  assert.equal(live.priceModel.bundles[0].maxEur,170);
  assert.equal(live.texte.find(item=>item.key==='abschnitt:paketwahl:titel').text,'Deine Pakete für dein Auto');
  // Dieselben Regeln gelten für neue Angebote im Panel.
  assert.deepEqual(publishedCatalog(await loadPublishedRelease(p.db)).rules.holBring,['keramik','highend']);
  // Rückgängig stellt den früheren Stand als neue Fassung wieder her.
  const {data:check}=await p.call('GET','/freigabe-pruefung?freigabe=1');
  const zurueck=await p.call('POST','/rueckgaengig',{toRevision:1,expectedRevision:2,pruefsumme:check.pruefsumme,note:'zurück',bestaetigt:check.abweichungen.map(item=>item.code)});
  assert.equal(zurueck.status,201,JSON.stringify(zurueck.data));
  assert.deepEqual((await p.fassung(5)).angebot,vorher.angebot);
});

test('B6 Startangaben nennen keine Arbeitszeiten und bestehen den Faktenwächter; Garantie und Standzeit stehen nur in ihren Feldern',()=>{
  const texte=[...ANGEBOT_V10.pakete.flatMap(item=>[item.titel,item.text,...item.enthalten]),...ANGEBOT_V10.extras.flatMap(item=>[item.titel,item.text]),...ANGEBOT_V10.express.flatMap(item=>[item.label,item.text]),
    ...ANGEBOT_V10.partner.flatMap(item=>[item.label,item.text]),...ANGEBOT_V10.ziele.flatMap(item=>[item.titel,item.text]),...ANGEBOT_V10.empfehlungen.flatMap(item=>[item.titel,item.text]),ANGEBOT_V10.holBring.text].filter(Boolean);
  for(const text of texte){assert.equal(nenntDauer(text),false,text);assert.deepEqual(checkPublicText(text),[],text);}
  assert.deepEqual(ANGEBOT_V10.pakete.filter(item=>item.garantie).map(item=>item.id),['high_end']);
  assert.match(ANGEBOT_V10.pakete.find(item=>item.id==='ceramic').standzeit,/bis zu 1 Jahr/);assert.match(ANGEBOT_V10.pakete.find(item=>item.id==='high_end').standzeit,/3 bis 4 Jahre/);
});

test('B7 Faktenwächter: Garantie nur im Wortlaut der gepflegten Angaben, sonst überall abgelehnt',async t=>{
  const p=await panel(t),{garantie}=ANGEBOT_V10.pakete.find(item=>item.id==='high_end');
  const pruefe=async text=>(await p.call('POST','/text-pruefen',{text})).data.problems;
  assert.deepEqual(await pruefe('Bei High End gilt: '+garantie),[]);
  assert.ok((await pruefe('Wir geben 10 Jahre Garantie auf den Lack.')).length>0);
  assert.ok((await pruefe('Hält garantiert 5 Jahre.')).length>0);
  // Ein aktiver Text mit erfundener Garantie kommt nicht in eine Freigabe.
  const antwort=await p.change('dk_contents','konfigurator:abschnitt:paketwahl:text',{body:'Mit 10 Jahren Garantie auf alles.'});
  const pruefung=await p.call('GET','/freigabe-pruefung');
  assert.ok(antwort.status>=400||pruefung.status>=400,'abgelehnt: '+antwort.status+' '+pruefung.status);
});

test('B8 Abgelehnt und nicht gespeichert: Cent, Zeitangaben, unbekannte Pakete und Bedingungen',async t=>{
  const p=await panel(t),stand=()=>['dk_packages','dk_express','dk_partner','dk_empfehlungen','dk_settings'].map(table=>JSON.stringify(p.db.sql.prepare('SELECT * FROM '+table+' ORDER BY id').all())),vorher=stand();
  for(const [table,id,changes] of [['dk_express','aussen',{preis_kompakt:39.5}],['dk_express','aussen',{preis_kompakt:-1}],['dk_partner','dellen',{preis_eur:49.99}],['dk_empfehlungen','leasing',{paket:'gold'}],['dk_empfehlungen','leasing',{bedingungen:{farbe:['rot']}}],
    ['dk_empfehlungen','leasing',{text:'Fertig in zwei Stunden.'}],['dk_packages','classic',{enthalten:['Dauert 45 Minuten']}],['dk_settings','hol_bring_pakete',{value:['gold']}],['dk_settings','upgrade_bis_eur',{value:9.5}]]){
    const result=await p.change(table,id,changes);assert.ok(result.status>=400&&result.status<500,table+' '+JSON.stringify(changes)+' → '+result.status);
  }
  assert.deepEqual(stand(),vorher);
});

test('B9 Nur Lars: KI und Team ändern Pakete, Express, Partner, Empfehlungen und Regeln nicht, auch nicht als Entwurf',async t=>{
  const p=await panel(t);
  const tabellen=name=>DATENKERN_MCP_TOOLS.find(tool=>tool.name===name).inputSchema.properties.tabelle.enum;
  for(const [table,id,changes,values] of [['dk_packages','high_end',{garantie:null}],['dk_express','aussen',{preis_kompakt:9},{id:'neu',label:'Neu',preis_kompakt:9,preis_suv:9,preis_transporter:9}],['dk_partner','dellen',{preis_eur:9},{id:'neu',label:'Neu'}],
    ['dk_empfehlungen','leasing',{paket:'high_end'},{id:'neu',label:'Neu',paket:'classic',bedingungen:{},text:'Neu.'}],['dk_settings','upgrade_bis_eur',{value:0}]]){
    const vorher=JSON.stringify(p.db.sql.prepare('SELECT * FROM '+table+' ORDER BY id').all());
    for(const actorKind of ['ki','mitarbeiter']){
      await assert.rejects(updateEntry(p.db,{table,id,version:p.db.sql.prepare(`SELECT version FROM ${table} WHERE id=?`).get(id).version,changes,actor:actorKind+':test',actorKind}),actorKind+' '+table);
      if(values)await assert.rejects(createEntry(p.db,{table,values,actor:actorKind+':test',actorKind}),actorKind+' '+table);
    }
    assert.equal(JSON.stringify(p.db.sql.prepare('SELECT * FROM '+table+' ORDER BY id').all()),vorher);
    if(values)for(const name of ['datenkern_entwurf_anlegen','datenkern_entwurf_aendern'])assert.ok(!tabellen(name).includes(table),name+' '+table);
  }
});

test('B10 Warnung vor dem Veröffentlichen: kleineres Paket teurer als das nächste, Endpreis nicht auf 9, Zusatz kein runder Zehner',async t=>{
  const p=await panel(t),codes=async()=>(await p.call('GET','/freigabe-pruefung')).data.abweichungen.map(item=>item.code);
  assert.deepEqual(await codes(),[],'die Startwerte sind sauber');
  await p.change('dk_packages','signature',{base_price_eur:629});await p.change('dk_express','innen',{preis_suv:60});await p.change('dk_price_rules','extra:tierhaare:mittel',{amount_eur:65});
  const liste=await codes();
  for(const code of ['reihenfolge:signature:ceramic','endziffer:express:innen','zehner:extra:tierhaare'])assert.ok(liste.includes(code),code+' in '+liste);
  const {data:check}=await p.call('GET','/freigabe-pruefung');
  assert.ok((await p.call('POST','/veroeffentlichen',{expectedRevision:check.basisFreigabe,pruefsumme:check.pruefsumme,note:'',bestaetigt:[]})).status>=400,'ohne Bestätigung keine Veröffentlichung');
});

test('C1 Konfigurator-Vorschau: Karten, Preise und Empfehlung aus dem Arbeitsstand, live ändert sich nichts',async t=>{
  const p=await panel(t),sehen=async query=>(await p.call('GET','/konfigurator-vorschau?'+new URLSearchParams(query))).data;
  let v=await sehen({ziel:'leasing'});
  assert.equal(v.ueberschrift,'Deine Pakete werden anhand deines Zustandes berechnet');
  assert.match(v.erklaerung,/Der Preis auf jeder Karte ist dein Preis für genau dieses Auto\./);
  assert.deepEqual(v.pakete.map(item=>[item.id,item.preisEur,item.holBring,item.empfohlen?.titel??null]),[['classic',169,false,null],['signature',379,true,'Empfehlung für deine Leasingrückgabe'],['ceramic',599,true,null],['high_end',1199,true,null]]);
  assert.deepEqual([v.express.moeglich,v.express.karten.map(item=>item.preisEur)],[true,[39,49,79]]);
  const stark={innen:'stark',aussen:'stark',lack:'stark',tierhaare:'stark',geruch:'stark',dachhimmel:'stark'};
  v=await sehen(stark);
  assert.deepEqual(v.pakete.map(item=>item.preisEur),[579,749,999,1199]);assert.ok(v.pakete.every(item=>item.richtwert));
  assert.deepEqual([v.express.moeglich,v.express.karten],[false,[]]);assert.match(v.express.text,/Classic|Signature/);
  assert.deepEqual((await sehen({...stark,klasse:'van_transporter'})).pakete.map(item=>item.preisEur),[669,959,null,null]);
  for(const query of [{klasse:'oldtimer'},{klasse:'luxus'},{innen:'katastrophal'},{lack:'katastrophal'}])assert.ok((await sehen(query)).pakete.every(item=>item.preisEur===null),JSON.stringify(query));
  assert.deepEqual((await sehen({lack:'unsicher'})).pakete.map(item=>item.preisEur),[169,379,599,1199],'„unsicher“ kostet nichts extra');
  // Geringe Verschmutzung steht auf keiner Karte, ab dem mittleren Grad mit Betrag. Im Panel einstellbar.
  const zeilen=async query=>(await sehen(query)).pakete.map(item=>item.zeilen.slice(1).map(zeile=>zeile.label+' '+zeile.eur));
  assert.deepEqual(await zeilen({tierhaare:'leicht',dachhimmel:'leicht'}),[[],[],[],[]]);
  assert.deepEqual((await zeilen({tierhaare:'mittel'}))[0],['Tierhaare mittel 60']);
  assert.equal((await p.change('dk_price_rules','extra:tierhaare:leicht',{amount_eur:30})).status,200);
  assert.deepEqual((await zeilen({tierhaare:'leicht'}))[0],['Tierhaare leicht 30']);
  await p.change('dk_packages','classic',{base_price_eur:179});
  assert.equal((await sehen({})).pakete[0].preisEur,179);assert.equal((await p.fassung(5)),null,'nichts veröffentlicht');
  assert.equal((await p.call('GET','/konfigurator-vorschau?innen=quatsch')).status,400);assert.equal((await p.call('GET','/konfigurator-vorschau?klasse=bus')).status,400);assert.equal((await p.call('GET','/konfigurator-vorschau?stand=live')).status,400);
});

test('C2 Foto je Karte: Express-Foto erst nach dem Veröffentlichen abrufbar, mit richtiger Prüfsumme',async t=>{
  const p=await panel(t);await p.publish();
  const segment=(marker,payload)=>Buffer.concat([Buffer.from([0xFF,marker,(payload.length+2)>>8,(payload.length+2)&255]),payload]);
  const bytes=Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE0,Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0','latin1')),segment(0xC0,Buffer.from([8,0,48,0,64,3,1,0x22,0,2,0x11,1,3,0x11,1])),
    segment(0xDA,Buffer.from([3,1,0,2,0x11,3,0x11,0,0x3F,0])),Buffer.from([0x12,0x44,0xFF,0xD9])]);
  const form=new FormData();for(const [key,value] of [['datei',new File([bytes],'express.jpg',{type:'image/jpeg'})],['kennung','express-neu'],['dateiname','express.jpg'],['alt_text','Auto nach der Außenwäsche'],['herkunft','eigen']])form.set(key,value);
  assert.equal((await p.call('POST','/medien',form)).status,201);
  assert.equal((await p.change('dk_media','express-neu',{status:'aktiv'})).status,200);
  const id='preistext:express:aussen',da=(await p.call('GET','/eintraege/dk_contents')).data.some(row=>row.id===id);
  const antwort=da?await p.change('dk_contents',id,{media_ids:['express-neu']}):await p.call('POST','/eintraege/dk_contents',{values:{id,kind:'baustein',title:'Außen waschen',body:'Handwäsche außen.',media_ids:['express-neu'],status:'aktiv'}});
  assert.ok(antwort.status<300,JSON.stringify(antwort.data));
  const sha=p.db.sql.prepare("SELECT sha256 FROM dk_media WHERE id='express-neu'").get().sha256;
  assert.equal((await p.website('medien/'+sha)).status,404,'Entwurf');
  await p.publish();
  assert.match(JSON.stringify((await p.fassung(5)).karten),new RegExp('express:aussen[\\s\\S]*'+sha+'|'+sha+'[\\s\\S]*express:aussen'));
  const response=await p.website('medien/'+sha);assert.equal(response.status,200);
  assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),sha);
});
