// Paketmodell des Konfigurators im Panel (Lars, 24.12.2026, 01:56 bis 02:12 Uhr): Umstellung, Startwerte, Entwurf → Freigabe → Fassung v5 und v6,
// Express, Empfehlungen, Hol/Bring, Garantie, Rechte, Vorschau. Alles über das echte Panel mit Datenbank im Speicher.
// Nur synthetische Daten, kein Server, keine Mails.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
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
import {fahrzeugliste,mitFahrzeugliste} from '../src/fahrzeugliste.mjs';
import {erkenneFahrzeug} from '../src/fahrzeugerkennung.mjs';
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
/** Klassennamen von Lars, 24.12.2026, 17:11 Uhr. Sie stehen überall genau so. */
const KLASSEN=['Kompakt','SUV-Limousine','Van-Transporter'];
/** Antworten der Webseite, die den Klassennamen nennen. */
const WEBSEITE_FAQ=['web-kann-ich-meinen-preis-online-berechnen','web-sind-extras-und-abholung-im-paketpreis-enthalten','web-was-kostet-die-leasingaufbereitung','web-was-kostet-eine-autoaufbereitung','web-was-kostet-eine-keramikversiegelung'];
const NORMAL={ziel:'alltag',innen:'leicht',aussen:'leicht',lack:'leicht',tierhaare:'keine',geruch:'keine',dachhimmel:'keine'};

test('A1 Startwerte passen zum Preismodell, Oberfläche und Modul kennen dieselben Fragen und Antworten',()=>{
  assert.equal(validateAngebot(ANGEBOT_V10,PRICE_MODEL_V10),ANGEBOT_V10);
  assert.deepEqual(ui.BEDINGUNGEN.map(([feld,,werte])=>[feld,werte.map(([wert])=>wert)]),Object.entries(modul.ANGEBOT_FELDER).map(([feld,werte])=>[feld,[...werte]]));
  assert.deepEqual(ANGEBOT_V10.pakete.map(item=>item.id),['classic','signature','ceramic','high_end']);
  for(const extra of ANGEBOT_V10.extras)assert.equal(extra.titel,PRICE_MODEL_V10.extras[extra.id].label,'gleicher Name auf Karte und in der Preisbox');
  assert.deepEqual(ANGEBOT_V10.partner.map(item=>item.preisEur),ANGEBOT_V10.partner.map(()=>null),'keine erfundenen Partnerpreise');
  assert.deepEqual(ANGEBOT_V10.partner.slice(0,2).map(item=>item.label),['Dellenentfernung','Hagelschaden']);
  const klassen=PRICE_MODEL_V10.vehicleClasses;assert.deepEqual(['kompakt','mittelklasse','van_transporter'].map(id=>klassen[id].label),KLASSEN,'Namen von Lars, 24.12.2026, 17:11 Uhr');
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
  assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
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
  assert.deepEqual((await p.fassung(7)).angebot,kopie(mitFahrzeugliste(ANGEBOT_V10)),'genau die Startwerte');
  const {fahrzeuge:_liste,...v5}=kopie(ANGEBOT_V10);delete v5.begutachtung.abEur;
  assert.deepEqual((await p.fassung(6)).angebot,{...v5,fahrzeuge:VAN},'v6 kennt keine Baujahre und keine Preisgrenze');assert.deepEqual((await p.fassung(5)).angebot,v5,'v5 kennt keine Fahrzeuge');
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

// Lars, 24.12.2026, 13:57 Uhr: Größe aus dem Fahrzeug ableiten, Klassenpreise und alles andere im Panel pflegbar (Vertrag v6).
const V5=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/datenkern-v5-0151171.json.gz',import.meta.url))).toString('utf8'));
const V6=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/datenkern-v6-952c2cc.json.gz',import.meta.url))).toString('utf8'));
/** Strenge Prüfung einer Webseite vor v6: unbekannte Felder und Antworten lehnt sie ab. */
/** Touran und Caddy zählen als Van (Lars, 24.12.2026, 17:06 Uhr). */
const VAN=[{id:'vw-caddy',marke:'Volkswagen',modell:'Caddy',aufbau:'van'},{id:'vw-touran',marke:'Volkswagen',modell:'Touran',aufbau:'van'}];
const nurV5=live=>{
  assert.equal(Object.hasOwn(live.angebot,'fahrzeuge'),false);
  for(const pkg of Object.values(live.priceModel.packages))assert.equal(Object.hasOwn(pkg,'classPricesEur'),false);
  assert.ok(live.angebot.empfehlungen.every(regel=>!regel.wenn.geruch?.includes('leicht')));
  assert.ok(live.texte.every(({key})=>!/^abschnitt:aufpreis:|^abschnitt:paketwahl:preis$|^option:material:(?:gemischt|weiss_nicht)$|^option:geruch:leicht$/.test(key)));
};
const matrix=async p=>(await p.call('GET','/konfigurator-vorschau')).data.uebersicht;
const MATRIX={
  kompakt:[[169,379,599,1199],[259,379,659,1199],[579,749,999,1199]],
  mittelklasse:[[209,469,749,1499],[299,469,809,1499],[619,839,1149,1499]],
  van_transporter:[[259,589,929,1859],[349,589,989,1859],[669,959,null,null]]
};

/** Neun Orte und die Google-Beschreibung von Baiersbronn kamen am 28.12.2026 dazu (Lars, 26.12.2026), alles andere bleibt. */
const NEUE_ORTE=new Set(['bad-rippoldsau-schapbach','baiersbronn','eutingen-im-gaeu','glatten','groembach','pfalzgrafenweiler','seewald','waldachtal','woernersberg']);
const ohneNeueOrte=(db,table)=>db.sql.prepare(`SELECT * FROM ${table} ORDER BY id`).all().filter(row=>!['dk_places','dk_location_pages'].includes(table)||!NEUE_ORTE.has(row.id))
  // Loßburg bekam am 28.12.2026 einen eigenen Google-Titel, damit die Seite nicht mit der Werkstattseite konkurriert.
  .map(row=>table==='dk_location_pages'&&row.id==='lossburg'?{...row,seo_title:row.seo_title.replace('Fahrzeugaufbereitung Loßburg ab {p:c}','Hol- und Bringservice Loßburg ab Signature kostenlos'),version:0,updated_at:0}:row);
test('D1 Umstellung von Version 5 (live seit 24.12.2026, 13:27 Uhr): Daten bleiben, Preise gleich, zweiter Start ändert nichts',async t=>{
  const lars=["UPDATE dk_packages SET base_price_eur=399,version=version+1,updated_at='2027-01-01T00:00:00.000Z',updated_by='betreiber',updated_by_kind='betreiber' WHERE id='signature'"];
  for(const [danach,signature] of [[[],379],[lars,399]]){
    const p=await panel(t,{before:db=>{for(const sql of [...V5.statements,...danach])db.sql.exec(sql);}});
    assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));
    assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
    assert.deepEqual(p.db.sql.prepare("SELECT id,base_price_eur e,klassenpreise k FROM dk_packages WHERE status='aktiv' ORDER BY sort_order").all().map(row=>[row.id,row.e,row.k]),[['classic',169,null],['signature',signature,null],['ceramic',599,null],['high_end',1199,null]]);
    assert.deepEqual(p.db.sql.prepare('SELECT id,marke,modell,aufbau FROM dk_fahrzeuge ORDER BY sort_order').all().map(row=>({...row})),fahrzeugliste().map(({id,marke,modell,aufbau})=>({id,marke,modell,aufbau})));
    const alt=new PanelDatabase(':memory:');t.after(()=>alt.close());for(const sql of [...V5.statements,...danach])alt.sql.exec(sql);
    assert.deepEqual(p.db.sql.prepare("SELECT * FROM dk_settings WHERE id<>'begutachtung_ab_eur' ORDER BY id").all(),alt.sql.prepare('SELECT * FROM dk_settings ORDER BY id').all(),'neu ist nur die Preisgrenze');
    for(const table of ['dk_price_rules','dk_places','dk_location_pages','dk_no_price_rules','dk_opening_hours','dk_express','dk_empfehlungen'])
      assert.deepEqual(ohneNeueOrte(p.db,table),ohneNeueOrte(alt,table),table+' unverändert');
    // Klassennamen, Partner und Fragen: nur die Namen und der neue Hagelschaden, nie ein Preis oder Faktor.
    const klassen=db=>db.sql.prepare('SELECT id,label,factor_percent f FROM dk_vehicle_classes ORDER BY sort_order').all().map(row=>[row.id,row.label,row.f]);
    assert.deepEqual(klassen(p.db).filter(([id])=>['kompakt','mittelklasse','van_transporter'].includes(id)).map(([,label])=>label),KLASSEN);
    assert.deepEqual(klassen(p.db).map(([id,,f])=>[id,f]),klassen(alt).map(([id,,f])=>[id,f]),'Faktoren unverändert');
    assert.deepEqual(p.db.sql.prepare('SELECT id,preis_eur e FROM dk_partner ORDER BY sort_order').all().map(row=>[row.id,row.e]),ANGEBOT_V10.partner.map(item=>[item.id,null]));
    const faq=db=>db.sql.prepare('SELECT * FROM dk_faq ORDER BY id').all(),faqAlt=faq(alt);
    assert.deepEqual(faq(p.db).filter((row,i)=>row.answer!==faqAlt[i].answer).map(row=>row.id),['konfigurator-kein-festpreis','konfigurator-keramik',...WEBSEITE_FAQ]);
    for(const [i,row] of faq(p.db).entries())assert.deepEqual({...row,answer:0,version:0,updated_at:0},{...faqAlt[i],answer:0,version:0,updated_at:0},row.id);
    // Zwei Google-Beschreibungen nennen seit PR 150 der Webseite „ab Signature“, drei Texte den Klassennamen „Kompakt“. Sonst bleibt jede Leistung, wie sie war.
    const leistungen=db=>db.sql.prepare('SELECT * FROM dk_services ORDER BY id').all(),neu=leistungen(p.db),geaendert=[];
    for(const [i,frueher] of leistungen(alt).entries()){
      const felder=Object.keys(frueher).filter(key=>frueher[key]!==neu[i][key]);if(!felder.length)continue;
      geaendert.push(frueher.id);assert.ok(felder.every(feld=>['seo_description','summary','body','updated_at','version'].includes(feld)),frueher.id+': '+felder);
      if(felder.includes('seo_description'))assert.match(neu[i].seo_description,/ab Signature/);
      for(const feld of ['summary','body'].filter(feld=>felder.includes(feld)))assert.equal(neu[i][feld],frueher[feld].replaceAll('Kompaktklasse ab','Kompakt ab').replaceAll('die Kompaktklasse','die Klasse Kompakt'),frueher.id);
    }
    assert.equal(neu.length,leistungen(alt).length);assert.deepEqual(geaendert,['fahrzeugaufbereitung','innenraumreinigung','keramikversiegelung','leasingrueckgabe']);
    const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');
    await createApplication(p.env);assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher);
  }
});

test('D2 Preisübersicht im Panel: alle Paketpreise genau wie freigegeben',async t=>{
  const p=await panel(t),uebersicht=await matrix(p);
  assert.deepEqual(uebersicht.pakete,ANGEBOT_V10.pakete.map(item=>item.titel));
  for(const [klasse,preise] of Object.entries(MATRIX))assert.deepEqual(uebersicht.klassen.find(item=>item.id===klasse).zeilen.map(zeile=>zeile.preise),preise,klasse);
  assert.deepEqual(uebersicht.klassen.map(item=>item.label),KLASSEN,'genau drei Klassen, ohne Online-Preis keine Zeile');
});

test('D3 Klassenpreis: gilt nur für diese Klasse und dieses Paket, Entwurf nie live, danach v6 und neue Aufträge gleich, v5 bleibt lesbar',async t=>{
  const p=await panel(t);await p.publish();
  assert.equal((await p.change('dk_packages','signature',{klassenpreise:{mittelklasse:489}})).status,200);
  assert.equal(Object.hasOwn((await p.fassung(6)).priceModel.packages.signature,'classPricesEur'),false,'nicht veröffentlicht');
  const zeile=(await matrix(p)).klassen.find(item=>item.id==='mittelklasse').zeilen[0].preise;assert.deepEqual(zeile,[209,489,749,1499]);
  assert.deepEqual((await matrix(p)).klassen.find(item=>item.id==='kompakt').zeilen.map(item=>item.preise),MATRIX.kompakt);
  assert.ok((await p.publish()).abweichungen.some(item=>item.code==='preis:klasse:signature:mittelklasse'),'Lars bestätigt den Klassenpreis einzeln');
  const live=await p.fassung(6);
  assert.deepEqual(live.priceModel.packages.signature.classPricesEur,{mittelklasse:489});validateAngebot(live.angebot,live.priceModel);
  nurV5(await p.fassung(5));for(const v of [2,3,4])for(const pkg of Object.values((await p.fassung(v)).priceModel.packages))assert.equal(Object.hasOwn(pkg,'classPricesEur'),false,'v'+v);
  const {prices,rules}=publishedCatalog(await loadPublishedRelease(p.db)),{catalogQuote}=await import('../src/catalog.mjs');
  const auftrag=(packageId,classId,extraIds=[])=>catalogQuote({packageId,classId,extraIds,delivery:'Kunde bringt'},prices,rules).totalCents/100;
  assert.deepEqual([auftrag('premium','suv'),auftrag('premium','kompakt'),auftrag('basis','suv'),auftrag('premium','transporter')],[489,379,209,589]);
  for(const falsch of [{mittelklasse:489.5},{luxus:900},{kompakt:300},{bus:300},{mittelklasse:9}])
    assert.ok((await p.change('dk_packages','signature',{klassenpreise:falsch})).status>=400,JSON.stringify(falsch));
  await p.change('dk_packages','signature',{klassenpreise:null});await p.publish();
  assert.equal(Object.hasOwn((await p.fassung(6)).priceModel.packages.signature,'classPricesEur'),false,'leer: wieder Grundpreis mal Größenfaktor');
});

test('D4 Fahrzeugliste: Entwurf nie live, doppelte und falsche Einträge abgelehnt, v7 ganz, v6 nur Abweichungen, v5 ohne Fahrzeuge',async t=>{
  const p=await panel(t);await p.publish();
  const neu=(id,marke,modell,aufbau,mehr={},status='aktiv')=>p.call('POST','/eintraege/dk_fahrzeuge',{values:{id,marke,modell,aufbau,status,...mehr}});
  assert.deepEqual((await p.fassung(7)).angebot.fahrzeuge,kopie(fahrzeugliste()),'genau die Startliste');
  assert.equal((await neu('vw-testbus','VW','Testbus','van')).status,201);assert.equal((await neu('opel-testauto','Opel','Testauto','van',{},'entwurf')).status,201);
  assert.deepEqual((await p.fassung(6)).angebot.fahrzeuge,VAN,'nicht veröffentlicht');
  // Den Golf gibt es schon. Ein zweiter Eintrag geht nur für andere Baujahre, sonst wäre die Größe nicht eindeutig.
  for(const [id,marke,modell,aufbau,mehr] of [['a','vw','tou-ran','suv'],['b','VW','Neuwagen','boot'],['c','','Golf','kompakt'],['d','VW','–','kompakt'],['e','V'.repeat(61),'Golf','kompakt'],['f','VW','Golf','suv'],
    ['g','VW','Neuwagen','suv',{baujahr_von:2020,baujahr_bis:2010}],['h','VW','Neuwagen','suv',{wert_eur:-1}],['i','VW','Neuwagen','suv',{baujahr_von:20}],['j','VW','Neuwagen','suv',{weitere_namen:['']}]])
    assert.ok((await neu(id,marke,modell,aufbau,mehr)).status>=400,id);
  await p.publish();
  assert.deepEqual((await p.fassung(6)).angebot.fahrzeuge.sort((a,b)=>a.id<b.id?-1:1),[VAN[0],{id:'vw-testbus',marke:'Volkswagen',modell:'Testbus',aufbau:'van'},VAN[1]],'der Entwurf fehlt');
  assert.equal((await p.fassung(7)).angebot.fahrzeuge.length,fahrzeugliste().length+1);
  nurV5(await p.fassung(5));
  for(const actorKind of ['ki','mitarbeiter'])
    await assert.rejects(createEntry(p.db,{table:'dk_fahrzeuge',values:{id:'x',marke:'VW',modell:'Neuwagen',aufbau:'kompakt'},actor:actorKind+':test',actorKind}),actorKind);
  for(const name of ['datenkern_entwurf_anlegen','datenkern_entwurf_aendern'])assert.ok(!DATENKERN_MCP_TOOLS.find(tool=>tool.name===name).inputSchema.properties.tabelle.enum.includes('dk_fahrzeuge'),name);
});

test('D4a Preisgrenze: Neupreis und Grenze stellt Lars ein, Baujahre trennen Modelle, eine Webseite vor v7 bekommt „Begutachtung“',async t=>{
  const p=await panel(t),liste=async v=>(await p.fassung(v)).angebot;
  const auto=async(marke,modell,baujahr)=>{const angebot=await liste(7);return erkenneFahrzeug(angebot.fahrzeuge,marke,modell,{baujahr,abEur:angebot.begutachtung.abEur});};
  await p.publish();
  assert.equal((await liste(7)).begutachtung.abEur,100000,'Lars, 25.12.2026, 19:24 Uhr');assert.equal(Object.hasOwn((await liste(6)).begutachtung,'abEur'),false);
  assert.deepEqual([(await auto('Volkswagen','Golf GTI',2021)).aufbau,(await auto('Porsche','911',2021)).art,(await auto('Porsche','718 Cayman',2021)).art,(await auto('Audi','RS6',2021)).art],['kompakt','begutachtung','erkannt','begutachtung']);
  // Neupreis am Golf über der Grenze: Begutachtung. Grenze höher: wieder normaler Preis.
  assert.equal((await p.change('dk_fahrzeuge','volkswagen-golf',{wert_eur:120000})).status,200);assert.equal((await auto('VW','Golf',2021)).art,'erkannt','nicht veröffentlicht');
  await p.publish();assert.equal((await auto('VW','Golf',2021)).art,'begutachtung');
  assert.equal((await liste(6)).fahrzeuge.find(item=>item.id==='volkswagen-golf').aufbau,'begutachtung');
  assert.equal((await p.change('dk_settings','begutachtung_ab_eur',{value:150000})).status,200);await p.publish();
  assert.equal((await auto('VW','Golf',2021)).aufbau,'kompakt');assert.equal((await auto('Porsche','911',2021)).art,'begutachtung','feste Vorgabe hängt nicht an der Grenze');
  assert.equal((await liste(6)).fahrzeuge.find(item=>item.id==='volkswagen-golf').aufbau,'kompakt');
  for(const value of [0,99.5,'viel',null])assert.ok((await p.change('dk_settings','begutachtung_ab_eur',{value})).status>=400,String(value));
  // Eine Webseite mit Vertrag v6 prüft streng: nur alte Felder, höchstens 300 Autos.
  const alt=await liste(6);assert.ok(alt.fahrzeuge.length<=300);for(const item of alt.fahrzeuge)assert.deepEqual(Object.keys(item),['id','marke','modell','aufbau']);
  validateAngebot(await liste(7),PRICE_MODEL_V10);validateAngebot(alt,PRICE_MODEL_V10);
});

test('D4b Umstellung von Version 6 (live seit 24.12.2026): ganze Liste dazu, was Lars ändert, abschaltet oder selbst angelegt hat, bleibt',async t=>{
  const lars="',version=version+1,updated_at='2027-01-01T00:00:00.000Z',updated_by='betreiber',updated_by_kind='betreiber' WHERE id=";
  const eigene=["UPDATE dk_fahrzeuge SET aufbau='mittelklasse"+lars+"'vw-touran'","UPDATE dk_fahrzeuge SET status='inaktiv"+lars+"'vw-caddy'",
    "INSERT INTO dk_fahrzeuge(id,marke,modell,aufbau,status,sort_order,version,updated_at,updated_by,updated_by_kind) VALUES('opel-corsa-von-lars','opel','corsa','mittelklasse','aktiv',90,1,'2027-01-01T00:00:00.000Z','betreiber','betreiber')"];
  for(const danach of [[],eigene]){
    const p=await panel(t,{before:db=>{for(const sql of [...V6.statements,...danach])db.sql.exec(sql);}});
    assert.equal(p.env.datenkernStatus.state,'an',JSON.stringify(p.env.datenkernStatus));assert.equal(p.db.sql.prepare('SELECT version FROM dk_schema_version').get().version,7);
    const zeile=id=>p.db.sql.prepare('SELECT marke,aufbau,status,baujahr_von von FROM dk_fahrzeuge WHERE id=?').get(id);
    const anzahl=count(p.db,'SELECT count(*) n FROM dk_fahrzeuge');
    if(danach.length){
      assert.deepEqual([zeile('vw-touran').aufbau,zeile('vw-caddy').status,zeile('opel-corsa')],['mittelklasse','inaktiv',undefined]);assert.equal(anzahl,fahrzeugliste().length,'sein Corsa statt unserem');
    }else{assert.deepEqual({...zeile('vw-touran')},{marke:'Volkswagen',aufbau:'van',status:'aktiv',von:2003});assert.equal(anzahl,fahrzeugliste().length);}
    const alt=new PanelDatabase(':memory:');t.after(()=>alt.close());for(const sql of [...V6.statements,...danach])alt.sql.exec(sql);
    for(const table of ['dk_packages','dk_price_rules','dk_places','dk_location_pages','dk_vehicle_classes','dk_no_price_rules','dk_opening_hours','dk_express','dk_empfehlungen','dk_partner'])
      assert.deepEqual(ohneNeueOrte(p.db,table),ohneNeueOrte(alt,table),table+' unverändert');
    // Seit dem 27.12.2026 holt White-Gloss in 18 statt neun Orten kostenlos ab. Sonst bleibt jede Leistung, wie sie war.
    const leistungen=db=>db.sql.prepare('SELECT * FROM dk_services ORDER BY id').all().map(row=>({...row,seo_description:row.seo_description?.replace('in 9 Orten','in 18 Orten'),...(row.id==='leasingrueckgabe'?{version:0,updated_at:0}:{})}));
    assert.deepEqual(leistungen(p.db),leistungen(alt),'dk_services unverändert');
    const vorher=count(p.db,'SELECT count(*) n FROM dk_change_log');await createApplication(p.env);assert.equal(count(p.db,'SELECT count(*) n FROM dk_change_log'),vorher,'zweiter Start ändert nichts');
    await p.publish();validateAngebot((await p.fassung(7)).angebot,PRICE_MODEL_V10);
  }
});

test('D4c Veröffentlichen zeigt nur echte Änderungen und nicht über tausend neue Autos',async t=>{
  const p=await panel(t),pruefung=async()=>{const {data}=await p.call('GET','/freigabe-pruefung');return ui.releaseDiff(data.basisStand,data.stand,data.wieWebseite).filter(item=>/Fahrzeug/.test(JSON.stringify(item)));};
  const texte=value=>JSON.stringify(value);
  assert.doesNotMatch(texte(await pruefung()),/Golf|Corsa/);
  await p.change('dk_fahrzeuge','volkswagen-golf',{aufbau:'van'});assert.match(texte(await pruefung()),/Golf/);assert.doesNotMatch(texte(await pruefung()),/Corsa/);
});

test('D5 Geruch „leicht“ kostet nichts, kann empfohlen werden und bricht die Webseite vor v6 nicht',async t=>{
  const p=await panel(t);
  const karten=(await p.call('GET','/konfigurator-vorschau?geruch=leicht')).data.pakete;assert.deepEqual(karten.map(item=>[item.preisEur,item.zeilen.length]),[[169,1],[379,1],[599,1],[1199,1]]);
  const neu=(id,geruch)=>p.call('POST','/eintraege/dk_empfehlungen',{values:{id,label:'Test '+id,paket:'signature',bedingungen:{geruch},text:'Signature passt zu deinem Auto.',status:'aktiv'}});
  assert.equal((await neu('nur-leicht',['leicht'])).status,201);assert.equal((await neu('leicht-stark',['leicht','stark'])).status,201);
  await p.publish();
  const ids=async v=>(await p.fassung(v)).angebot.empfehlungen;
  assert.ok((await ids(6)).some(item=>item.id==='nur-leicht'));assert.equal((await ids(5)).some(item=>item.id==='nur-leicht'),false);
  assert.deepEqual((await ids(5)).find(item=>item.id==='leicht-stark').wenn,{geruch:['stark']});nurV5(await p.fassung(5));
  const texte=(await p.fassung(6)).texte.map(item=>item.key);
  for(const key of ['abschnitt:aufpreis:titel','abschnitt:aufpreis:text','abschnitt:paketwahl:preis','option:material:gemischt','option:material:weiss_nicht','option:geruch:leicht'])assert.ok(texte.includes(key),key);
});

test('D6 Freigabe von vor v6 bleibt gültig und trägt eine leere Fahrzeugliste',async t=>{
  const {angebotV5,fassungBody}=await import('../server/website-fassung.mjs'),{fahrzeuge:_ohne,...alt}=kopie(ANGEBOT_V10);
  delete alt.begutachtung.abEur;assert.equal(validateAngebot(alt,PRICE_MODEL_V10),alt);assert.deepEqual(angebotV5(alt),alt);
  const release={revision:1,payloadHash:'0'.repeat(64),publishedAt:'2026-12-24T12:00:00.000Z',priceModel:kopie(PRICE_MODEL_V10),angebot:alt,content:{contents:[],media:[],faq:[]}};
  for(const version of [6,7])assert.deepEqual(JSON.parse(fassungBody({release,gateOpen:true,issuedAt:'',inhalte:{},version})).live.angebot.fahrzeuge,[]);
});

test('D7 Oberfläche kennt dieselben Größen wie das Rechenmodul',()=>{
  assert.deepEqual(ui.AUFBAUTEN.map(([id])=>id),[...modul.FAHRZEUG_AUFBAUTEN]);
  assert.deepEqual([ui.fahrzeugId('VW','T-Roc'),ui.fahrzeugId('Škoda','Octavia'),ui.fahrzeugId('Citroën','C3')],['vw-t-roc','skoda-octavia','citroen-c3']);
});

test('D8 Veröffentlichen bringt keinen alten Wortlaut zurück: gleiche Skala, kein doppelter Satz, Erklärung ohne Größenfrage',async t=>{
  const p=await panel(t);await p.publish();
  const texte=Object.fromEntries((await p.fassung(6)).texte.map(({key,text})=>[key,text]));
  const satz='Der Preis auf jeder Karte ist dein Preis für genau dieses Auto.';
  assert.equal(texte['abschnitt:paketwahl:preis'],satz);assert.ok(!texte['abschnitt:paketwahl:text'].includes(satz),'die Webseite hängt den Satz selbst an');
  assert.deepEqual(['option:sitze:mittel','option:dachhimmel:leicht','option:aussen:mittel','option:geruch:keine'].map(key=>texte[key]),[
    'Einzelne Flecken, zum Beispiel Kaffee auf dem Beifahrersitz.','Leichter Grauschleier, noch keine Flecken.','Insekten, Baumharz oder festsitzender Schmutz, der nach der Wäsche bleibt.','Im Auto riecht es neutral.']);
  const absaetze=texte['abschnitt:preisrechner:text'].split('\n');assert.equal(absaetze.length,5);assert.match(absaetze[0],/An Marke und Modell erkennen wir die Größe/);
  assert.doesNotMatch(JSON.stringify(texte),/Baujahr und Größe|Rückruf|rufen dich zurück|hartnäckiger Schmutz/);
  const titel=id=>p.db.sql.prepare('SELECT title FROM dk_contents WHERE id=?').get('konfigurator:option:'+id).title;
  assert.deepEqual(['tierhaare:leicht','tierhaare:mittel','tierhaare:stark','geruch:deutlich','dachhimmel:flecken'].map(titel),['Tierhaare: Leicht','Tierhaare: Mittel','Tierhaare: Stark','Geruch: Mittel','Dachhimmel: Mittel']);
});

test('D9 Live-Stand von 13:27 Uhr zieht die neuen Texte nach, eigener Text von Lars bleibt',async t=>{
  const lars="UPDATE dk_contents SET body='Mein eigener Satz zum Lack.',version=version+1,updated_at='2027-01-01T00:00:00.000Z',updated_by='betreiber',updated_by_kind='betreiber' WHERE id='konfigurator:frage:lack'";
  const p=await panel(t,{before:db=>{for(const sql of [...V5.statements,lars])db.sql.exec(sql);}});await p.publish();
  const live=await p.fassung(6),texte=Object.fromEntries(live.texte.map(({key,text})=>[key,text]));
  assert.equal(texte['frage:lack'],'Mein eigener Satz zum Lack.');assert.equal(texte['option:aussen:mittel'],'Insekten, Baumharz oder festsitzender Schmutz, der nach der Wäsche bleibt.');
  const seiten=live.inhalte.seiten;
  assert.deepEqual(seiten.filter(item=>item.geaendert),[],'nichts gilt als bearbeitet');
  for(const path of ['/pakete/classic','/pakete/signature','/pakete/ceramic','/pakete/high-end'])assert.match(seiten.find(item=>item.seo.path===path)?.seo.description??'',/inkl\. MwSt\. \(Kompakt\)/,path);
});

test('D10 Zielkarten: Wortlaut von Lars, sofort auch in einer älteren Freigabe, eigene Sätze bleiben und alles ist im Panel pflegbar',async t=>{
  const {ZIELE_FRUEHER,zieleAufHeutigenStand}=await import('../server/website-fassung.mjs');
  const wortlaut={
    alltag:'Ein gepflegtes Auto, in dem du dich wieder wohlfühlst. Innen und außen gründlich gereinigt.',
    lackglanz:'Tiefer Glanz, spürbar glatter Lack und ein Innenraum wie frisch übergeben. Politur und Wachsschutz für den besonderen Auftritt.',
    schutz:'Glanz, der bleibt. Lack poliert, versiegelt und vor Alltag, Wetter und Schmutz geschützt.',
    wie_neu:'Unser Rundum-Erlebnis: Keramik, Innenraum, Räder und Glas in Perfektion. Für alle, die keine Kompromisse wollen.',
    verkauf:'Zeig dein Auto von seiner besten Seite. Gepflegt, glänzend und bereit, Käufer zu überzeugen.'
  };
  const text=Object.fromEntries(ANGEBOT_V10.ziele.map(item=>[item.id,item.text]));
  for(const [id,satz] of Object.entries(wortlaut)){assert.equal(text[id],satz);assert.deepEqual(checkPublicText(satz),[],id);}
  assert.doesNotMatch(text.leasing,/garantier|keine Nachzahlung|null Nachzahlung/i);
  // Freigabe von vor dem 26.12.2026: unveränderte Sätze gelten sofort neu, ein eigener Satz von Lars bleibt.
  const alt=kopie(ANGEBOT_V10);
  for(const item of alt.ziele)if(ZIELE_FRUEHER[item.id])item.text=ZIELE_FRUEHER[item.id][0];
  alt.ziele.find(item=>item.id==='verkauf').text='Mein eigener Satz.';
  const neu=Object.fromEntries(zieleAufHeutigenStand(alt).ziele.map(item=>[item.id,item.text]));
  assert.deepEqual(neu,{...text,verkauf:'Mein eigener Satz.'});assert.equal(zieleAufHeutigenStand(null),null);
  // Bestehendes Panel: Der Arbeitsstand zieht nach, Lars ändert Titel und Satz im Panel, live erst nach dem Veröffentlichen.
  const p=await panel(t,{before:db=>{for(const sql of V5.statements)db.sql.exec(sql);}});
  assert.equal(p.db.sql.prepare("SELECT body FROM dk_contents WHERE id='konfigurator:ziel:wie_neu'").get().body,wortlaut.wie_neu);
  await p.publish();
  assert.equal((await p.change('dk_contents','konfigurator:ziel:lackglanz',{title:'Traumglanz',body:'Glanz, den man fühlt.'})).status,200);
  const ziel=async()=>(await p.fassung(7)).angebot.ziele.find(item=>item.id==='lackglanz');
  assert.deepEqual(await ziel(),{id:'lackglanz',titel:'Mehr Glanz',text:wortlaut.lackglanz});
  await p.publish();assert.deepEqual(await ziel(),{id:'lackglanz',titel:'Traumglanz',text:'Glanz, den man fühlt.'});
});
