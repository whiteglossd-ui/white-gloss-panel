// Etappe 2E-2: Prüfsumme des gezeigten Stands. Veröffentlichen und Rückgängig binden genau die Werte, die der Dialog zeigt.
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T2.1–T2.8, Gegenproben G10–G13).
// Alles läuft über das echte Panel mit Schalter (App → Schalter → API), die Oberfläche in jsdom. V10-Gate bleibt zu.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createEntry,updateEntry,releaseDeviations,V10_LIVE_GATE} from '../src/datenkern.mjs';
import {createDatenkernClient,mountDatenkernUi} from '../src/datenkern-ui.mjs';

const origin='https://panel.example.invalid';
const lars={actor:'betreiber',actorKind:'betreiber'};
const staff={actor:'mitarbeiter:m1',actorKind:'mitarbeiter'};
// B-6 (Lars 22.12.2026): Mitarbeiter legen keine Entwürfe mehr an. Entwürfe nach dem Abruf kommen hier von der KI.
const ki={actor:'ki:mcp-test',actorKind:'ki'};
const sha256=text=>createHash('sha256').update(text).digest('hex');
/** Zeitpunkte nach dem Start (Startwerte tragen die Startzeit). */
const later=seconds=>new Date(Date.now()+seconds*1000).toISOString();

async function panel(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')},PANEL_DATENKERN_ENABLED:'true'};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);
  const raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),'owner@example.invalid',Date.now()+3600000,Date.now());
  const cookie='__Host-wg-session='+raw;
  /** Betreiber-Anfrage über das Panel. */
  async function call(method,path,body){
    const response=await app.fetch(new Request(origin+'/api/datenkern'+path,{method,headers:{origin,cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
    const text=await response.text();
    return {status:response.status,data:text?JSON.parse(text):null};
  }
  const db=env.DB;
  const count=table=>db.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const check=async(query='')=>{const result=await call('GET','/freigabe-pruefung'+query);assert.equal(result.status,200,JSON.stringify(result.data));return result.data;};
  /** Veröffentlichen wie der Dialog: frisch prüfen, jede Abweichung bestätigen, Prüfsumme mitsenden. */
  const publish=async(note=null)=>{const c=await check();return call('POST','/veroeffentlichen',{expectedRevision:c.basisFreigabe,pruefsumme:c.pruefsumme,note,bestaetigt:c.abweichungen.map(item=>item.code)});};
  return {env,app,db,cookie,call,count,check,publish};
}

test('T2.1 freigabe-pruefung: Prüfsumme über genau den Stand, Abweichungen aus demselben Stand, Entwürfe gehören nicht dazu',async t=>{
  const p=await panel(t);
  const first=await p.check();
  assert.deepEqual(Object.keys(first).sort(),['abweichungen','basisFreigabe','basisStand','pruefsumme','stand','wieWebseite']);
  assert.equal(first.pruefsumme,sha256(JSON.stringify(first.stand)));
  assert.equal(first.basisFreigabe,0);assert.equal(first.basisStand,null);
  assert.deepEqual(first.abweichungen,releaseDeviations(first.stand,null));
  await createEntry(p.db,{table:'dk_faq',values:{id:'entwurf-1',question:'Kommt dieser Entwurf in die Freigabe?',answer:'Nein, Entwürfe wirken nie.',shown_on:[]},...ki,now:later(1)});
  const again=await p.check();
  assert.equal(again.pruefsumme,first.pruefsumme,'Entwurf ändert die Prüfsumme nicht');
  assert.ok(!JSON.stringify(again.stand).includes('Kommt dieser Entwurf'),'Entwurf nicht im Stand');
  await updateEntry(p.db,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false,opens:'09:00',closes:'13:00'},...lars,now:later(2)});
  const open=await p.check();
  assert.notEqual(open.pruefsumme,first.pruefsumme,'aktive Änderung ändert die Prüfsumme');
  assert.deepEqual(open.abweichungen,releaseDeviations(open.stand,null));
  assert.ok(open.abweichungen.some(item=>item.code.startsWith('oeffnungszeiten')),'Samstag offen ist eine Abweichung');
  for(const [query,status] of [['?freigabe=0',400],['?freigabe=abc',400],['?freigabe=1.5',400],['?freigabe=',400],['?freigabe=1',404]])assert.equal((await p.call('GET','/freigabe-pruefung'+query)).status,status,query);
});

test('T2.1 Abweichungen stammen aus demselben Lesevorgang (Änderung während des Lesens)',async t=>{
  const {loadReleaseCheck}=await import('../src/datenkern.mjs');
  assert.equal(typeof loadReleaseCheck,'function','Engine-Funktion für die Freigabe-Prüfung');
  const p=await panel(t);
  // Ein zweites Gerät ändert den Samstag, nachdem die Öffnungszeiten für den Stand gelesen wurden.
  let changed=false;
  const db=new Proxy(p.db,{get(target,key){
    if(key!=='prepare')return typeof target[key]==='function'?target[key].bind(target):target[key];
    return sql=>{
      const statement=target.prepare(sql);
      if(!/FROM dk_opening_hours/.test(sql))return statement;
      return new Proxy(statement,{get(inner,name){
        if(name!=='all')return typeof inner[name]==='function'?inner[name].bind(inner):inner[name];
        return async(...args)=>{const result=await inner.all(...args);if(!changed){changed=true;await updateEntry(target,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false,opens:'09:00',closes:'13:00'},...lars,now:later(1)});}return result;};
      },});
    };
  }});
  const result=await loadReleaseCheck(db);
  assert.ok(changed,'Änderung lief während des Lesens');
  assert.deepEqual(result.abweichungen,releaseDeviations(result.stand,null),'Abweichungen passen zum gezeigten Stand');
  assert.equal(result.pruefsumme,sha256(JSON.stringify(result.stand)));
  // 2E-2K (vorher D91: veralteter Stand, Veröffentlichen 409): Die Prüfung liest bei einer Änderung neu und zeigt den aktuellen Stand.
  const now=await loadReleaseCheck(p.db);
  assert.equal(now.pruefsumme,result.pruefsumme,'neu gelesen: Prüfsumme = aktueller Stand');
  assert.equal(result.stand.content.openingHours.week.find(day=>day.day==='sa').closed,false,'Samstag aus dem neuen Stand');
});

test('T2.2 Veröffentlichen mit passender Prüfsumme und Bestätigung: 201, payload_hash = gesendete Prüfsumme',async t=>{
  const p=await panel(t);
  const c=await p.check();
  const result=await p.call('POST','/veroeffentlichen',{expectedRevision:0,pruefsumme:c.pruefsumme,note:'Erste Freigabe',bestaetigt:c.abweichungen.map(item=>item.code)});
  assert.equal(result.status,201,JSON.stringify(result.data));
  assert.equal(result.data.revision,1);assert.equal(result.data.payloadHash,c.pruefsumme);
  const row=p.db.sql.prepare('SELECT payload_hash,payload_json FROM dk_releases WHERE revision=1').get();
  assert.equal(row.payload_hash,c.pruefsumme);
  assert.equal(row.payload_json,JSON.stringify(c.stand),'gespeichert ist genau der gezeigte Stand');
  const next=await p.check();
  assert.equal(next.basisFreigabe,1);assert.deepEqual(next.basisStand,c.stand);
});

test('T2.3 Zweites Gerät ändert einen aktiven Eintrag nach dem Abruf: 409, keine neue Freigabe',async t=>{
  const p=await panel(t);
  const c=await p.check();
  await updateEntry(p.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(1)});
  const log=p.count('dk_change_log');
  const result=await p.call('POST','/veroeffentlichen',{expectedRevision:0,pruefsumme:c.pruefsumme,note:null,bestaetigt:c.abweichungen.map(item=>item.code)});
  assert.equal(result.status,409);
  assert.equal(result.data.error,'Der Stand hat sich seit dem Öffnen geändert. Bitte neu prüfen.');
  assert.equal(p.count('dk_releases'),0);assert.equal(p.count('dk_change_log'),log,'nichts gespeichert');
  assert.equal((await p.publish()).status,201,'nach neuem Prüfen klappt es');
  assert.equal(JSON.parse(p.db.sql.prepare('SELECT payload_json FROM dk_releases').get().payload_json).priceModel.packages.classic.basePriceEur,159);
});

test('T2.4 KI legt nach dem Abruf einen Entwurf an: Veröffentlichen klappt, Entwurf ist nicht in der Freigabe',async t=>{
  const p=await panel(t);
  const c=await p.check();
  await createEntry(p.db,{table:'dk_faq',values:{id:'nachher',question:'Wird dieser Entwurf veröffentlicht?',answer:'Nein. Entwürfe wirken nie live.',shown_on:[]},...ki,now:later(1)});
  // B-2: Preis-Entwürfe nur Lars. Der Mitarbeiter bekommt 403, nichts wird gespeichert.
  await assert.rejects(createEntry(p.db,{table:'dk_packages',values:{id:'neu',label:'Entwurfspaket',base_price_eur:999,lack_surcharge:false,listed_as_from:false,durations:{leicht:'1 Tag',mittel:'2 Tage',stark:'nach Prüfung'},sort_order:9},...staff,now:later(2)}),/nur Lars/);
  assert.equal(p.db.sql.prepare("SELECT COUNT(*) n FROM dk_packages WHERE id='neu'").get().n,0);
  const result=await p.call('POST','/veroeffentlichen',{expectedRevision:0,pruefsumme:c.pruefsumme,note:null,bestaetigt:c.abweichungen.map(item=>item.code)});
  assert.equal(result.status,201,JSON.stringify(result.data));
  const payload=p.db.sql.prepare('SELECT payload_json FROM dk_releases').get().payload_json;
  assert.ok(!payload.includes('Wird dieser Entwurf')&&!payload.includes('Entwurfspaket')&&!payload.includes(':999,'),'Entwürfe nicht in der Freigabe');
});

test('T2.5 Prüfsumme fehlt oder ist kein 64-stelliger Hex-Wert: 422, nichts gespeichert',async t=>{
  const p=await panel(t);
  const c=await p.check();
  const base={expectedRevision:0,note:null,bestaetigt:c.abweichungen.map(item=>item.code)};
  for(const pruefsumme of [undefined,null,'','abc',c.pruefsumme.toUpperCase(),c.pruefsumme+'0',c.pruefsumme.slice(1),123,[c.pruefsumme]]){
    const result=await p.call('POST','/veroeffentlichen',{...base,...(pruefsumme===undefined?{}:{pruefsumme})});
    assert.equal(result.status,422,JSON.stringify(pruefsumme));
    assert.match(result.data.error,/Prüfsumme/);
  }
  assert.equal(p.count('dk_releases'),0);
});

test('T2.6 Rückgängig: Ziel-Prüfsumme muss zur Ziel-Freigabe passen (sonst 409, fehlt 422); Alt→Neu aus freigabe-pruefung',async t=>{
  const p=await panel(t);
  assert.equal((await p.publish('Eins')).status,201);
  await updateEntry(p.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(1)});
  assert.equal((await p.publish('Zwei')).status,201);
  const [one,two]=[1,2].map(revision=>p.db.sql.prepare('SELECT payload_hash FROM dk_releases WHERE revision=?').get(revision).payload_hash);
  const target=await p.check('?freigabe=1');
  assert.equal(target.pruefsumme,one);assert.equal(target.basisFreigabe,2);
  assert.equal(target.stand.priceModel.packages.classic.basePriceEur,169);
  assert.equal(target.basisStand.priceModel.packages.classic.basePriceEur,159,'Alt (aktuelle Freigabe) und Neu (Ziel) aus einem Abruf');
  const log=p.count('dk_change_log');
  const wrong=await p.call('POST','/rueckgaengig',{toRevision:1,expectedRevision:2,pruefsumme:two,note:null,bestaetigt:target.abweichungen.map(item=>item.code)});
  assert.equal(wrong.status,409);assert.match(wrong.data.error,/Ziel-Freigabe passt nicht/);
  assert.equal((await p.call('POST','/rueckgaengig',{toRevision:1,expectedRevision:2,note:null,bestaetigt:[]})).status,422,'ohne Prüfsumme');
  assert.equal(p.count('dk_releases'),2);assert.equal(p.count('dk_change_log'),log,'nichts gespeichert');
  const ok=await p.call('POST','/rueckgaengig',{toRevision:1,expectedRevision:2,pruefsumme:one,note:'Zurück auf 1',bestaetigt:target.abweichungen.map(item=>item.code)});
  assert.equal(ok.status,201,JSON.stringify(ok.data));assert.equal(ok.data.revision,3);
});

test('2E-2 Gate offen und Webseite: Freigabe wirkt live nur über den Abruf der Webseite, kein Weg nach außen',async t=>{
  const p=await panel(t);
  // V10-Gate offen (Lars 22.12.2026). Der Text nennt die eingebauten V10-Preise, die ohne Freigabe gelten.
  assert.equal(V10_LIVE_GATE.open,true);
  for(const price of ['Classic 169 €','Signature 379 €','Ceramic 599 €','High End 1.199 €'])assert.ok(V10_LIVE_GATE.reason.includes(price),'Gate-Text nennt ohne Freigabe '+price);
  const calls=[];
  t.mock.method(globalThis,'fetch',async(...args)=>{calls.push(String(args[0]));throw Error('kein Netz im Test');});
  const websiteBefore=p.count('website_publications');
  await updateEntry(p.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(1)});
  assert.equal((await p.publish('Preis geändert')).status,201);
  const live=await p.call('GET','/live');
  assert.equal(live.status,200);assert.equal(live.data.gate.open,true);
  assert.equal(live.data.live.priceModel.packages.classic.basePriceEur,159,'live ist genau die Freigabe');
  assert.deepEqual(calls,[],'Veröffentlichen ruft nichts außerhalb des Panels auf');
  assert.equal(p.count('website_publications'),websiteBefore,'Webseiten-Veröffentlichung unberührt');
});

test('2E-2 Papierkorb statt Löschen über das Panel: DELETE 405, Papierkorb behält die Zeile, Stand ohne den Eintrag',async t=>{
  const p=await panel(t);
  const created=await p.call('POST','/eintraege/dk_faq',{values:{id:'weg',question:'Was passiert beim Papierkorb?',answer:'Der Eintrag bleibt erhalten und ist wiederherstellbar.',shown_on:[],status:'aktiv'}});
  assert.equal(created.status,201,JSON.stringify(created.data));
  assert.ok(JSON.stringify((await p.check()).stand).includes('Was passiert beim Papierkorb?'));
  const removed=await p.call('DELETE','/eintraege/dk_faq/weg');
  assert.equal(removed.status,405);assert.match(removed.data.error,/Papierkorb/);
  const version=p.db.sql.prepare("SELECT version FROM dk_faq WHERE id='weg'").get().version;
  assert.equal((await p.call('POST','/eintraege/dk_faq/weg/papierkorb',{version})).status,200);
  const row=p.db.sql.prepare("SELECT deleted_at FROM dk_faq WHERE id='weg'").get();
  assert.ok(row&&row.deleted_at,'Zeile bleibt, nur markiert');
  assert.ok(!JSON.stringify((await p.check()).stand).includes('Was passiert beim Papierkorb?'),'nicht im Stand');
  assert.ok(JSON.stringify((await p.call('GET','/papierkorb')).data).includes('weg'));
});

// ---------- Oberfläche (jsdom) über das echte Panel ----------
async function ui(t){
  const p=await panel(t);
  /** @type {{method:string,path:string,body:any}[]} */ const requests=[];
  const fetchImpl=async(url,init={})=>{
    const path=String(url);
    requests.push({method:init.method??'GET',path,body:typeof init.body==='string'?JSON.parse(init.body):null});
    return p.app.fetch(new Request(origin+path,{...init,headers:{...init.headers,cookie:p.cookie,origin}}));
  };
  const dom=new JSDOM('<!doctype html><html lang="de"><body><div id="root"></div></body></html>');
  const root=dom.window.document.getElementById('root');
  const view=mountDatenkernUi(root,{client:createDatenkernClient(fetchImpl),role:'betreiber'});
  t.after(()=>view.destroy());
  await view.idle();
  const $=selector=>root.querySelector(selector);
  const click=async target=>{const node=typeof target==='string'?$(target):target;assert.ok(node,'Element fehlt: '+target);node.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true,cancelable:true}));await view.idle();};
  const flat=node=>node.textContent.replace(/\s+/g,' ');
  return {...p,requests,root,view,$,click,flat};
}

test('T2.7 Dialog lädt beim Öffnen frisch, zeigt Alt→Neu daraus und sendet genau diese Prüfsumme (nicht den alten state.ready)',async t=>{
  const f=await ui(t);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  assert.equal(f.count('dk_releases'),1);
  // Zweites Gerät ändert den Preis, die Übersicht hier wird NICHT neu geladen (state.ready ist veraltet).
  await updateEntry(f.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(1)});
  const before=f.requests.length;
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  const opened=f.requests.slice(before);
  assert.ok(opened.some(request=>request.method==='GET'&&request.path==='/api/datenkern/freigabe-pruefung'),'frischer Abruf beim Öffnen');
  const dialog=f.$('[data-dialog]');
  assert.equal(dialog.hidden,false);
  const classic=dialog.querySelector('[data-diff-item="Pakete:classic"]');
  assert.ok(classic,'Änderung des zweiten Geräts ist im Dialog sichtbar');
  assert.match(f.flat(classic),/Grundpreis \(€\): 169 € → 159 €/);
  const expected=(await f.check()).pruefsumme;
  await f.click(dialog.querySelector('[data-action="veroeffentlichen"]'));
  const sent=f.requests.filter(request=>request.path==='/api/datenkern/veroeffentlichen').at(-1);
  assert.equal(sent.body.pruefsumme,expected,'gesendet wird die Prüfsumme des gezeigten Stands');
  assert.equal(sent.body.expectedRevision,1);
  assert.ok(!('rolle' in sent.body)&&!('role' in sent.body));
  assert.equal(f.count('dk_releases'),2);
  assert.equal(f.db.sql.prepare('SELECT payload_hash FROM dk_releases WHERE revision=2').get().payload_hash,expected);
});

test('T2.8 Dialog bei 409: Meldung sichtbar, Dialog lädt neu, nichts gilt als bestätigt',async t=>{
  const f=await ui(t);
  await updateEntry(f.db,{table:'dk_opening_hours',id:'sa',version:1,changes:{closed:false,opens:'09:00',closes:'13:00'},...lars,now:later(1)});
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  let dialog=f.$('[data-dialog]');
  const box=dialog.querySelector('input[name="bestaetigung"]');
  assert.ok(box,'Abweichung Samstag einzeln zu bestätigen');
  box.checked=true;box.dispatchEvent(new f.root.ownerDocument.defaultView.Event('change',{bubbles:true}));
  // Während der Dialog offen ist, ändert ein zweites Gerät den Preis.
  await updateEntry(f.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(2)});
  await f.click(dialog.querySelector('[data-action="veroeffentlichen"]'));
  dialog=f.$('[data-dialog]');
  assert.equal(dialog.hidden,false,'Dialog bleibt offen');
  assert.match(f.flat(dialog.querySelector('[role="alert"]')),/seit dem Öffnen geändert/);
  assert.match(f.flat(dialog.querySelector('[data-diff-item="Pakete:classic"]')),/Grundpreis \(€\): — → 159/,'Dialog zeigt den neuen Stand (noch keine Freigabe: alles neu)');
  const boxes=[...dialog.querySelectorAll('input[name="bestaetigung"]')];
  assert.ok(boxes.length>0&&boxes.every(item=>!item.checked),'Bestätigung muss neu gesetzt werden');
  assert.equal(dialog.querySelector('[data-action="veroeffentlichen"]').disabled,true);
  assert.equal(f.count('dk_releases'),0,'nichts veröffentlicht');
  assert.ok(!/Freigabe 1 gespeichert/.test(f.flat(f.root)));
  for(const item of boxes){item.checked=true;item.dispatchEvent(new f.root.ownerDocument.defaultView.Event('change',{bubbles:true}));}
  await f.click(dialog.querySelector('[data-action="veroeffentlichen"]'));
  assert.equal(f.count('dk_releases'),1,'nach neuer Bestätigung klappt es');
  assert.equal(JSON.parse(f.db.sql.prepare('SELECT payload_json FROM dk_releases').get().payload_json).priceModel.packages.classic.basePriceEur,159);
});

test('2E-2 Rückgängig-Dialog: Alt→Neu je Eintrag, sendet die Prüfsumme der Ziel-Freigabe',async t=>{
  const f=await ui(t);
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  await updateEntry(f.db,{table:'dk_packages',id:'classic',version:1,changes:{base_price_eur:159},...lars,now:later(1)});
  await f.click('[data-action="veroeffentlichen-vorbereiten"]');
  await f.click(f.$('[data-dialog] [data-action="veroeffentlichen"]'));
  assert.equal(f.count('dk_releases'),2);
  await f.click('[data-action="rueckgaengig-vorbereiten"][data-revision="1"]');
  const dialog=f.$('[data-dialog]');
  assert.ok(f.requests.some(request=>request.path==='/api/datenkern/freigabe-pruefung?freigabe=1'),'frischer Abruf der Ziel-Freigabe');
  assert.match(f.flat(dialog.querySelector('[data-diff-item="Pakete:classic"]')),/Grundpreis \(€\): 159 € → 169 €/);
  await f.click(dialog.querySelector('[data-action="rueckgaengig"]'));
  const sent=f.requests.filter(request=>request.path==='/api/datenkern/rueckgaengig').at(-1);
  assert.equal(sent.body.pruefsumme,f.db.sql.prepare('SELECT payload_hash FROM dk_releases WHERE revision=1').get().payload_hash);
  assert.equal(f.count('dk_releases'),3);
});
