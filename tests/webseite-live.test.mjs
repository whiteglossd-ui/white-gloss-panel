// Preise für die Webseite: Veröffentlichen im Panel, signierter Abruf durch die Webseite, Oberfläche.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {endziffernDeviations} from '../src/datenkern.mjs';
import {PRICE_MODEL_V10} from '../src/price-engine-v10.mjs';
import {mountWebseiteLive,webseiteLiveHTML} from '../dist/client/webseite-live.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
const LEDER={naht:15900,lenkrad:17900,farbe:18900};
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);await setting(env,'hubKey',await protect(env,secret));
  const login=async(raw,email)=>{await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookie=await login('c'.repeat(64),owner);
  const post=(path,data,headers={})=>app.fetch(new Request(origin+path,{method:'POST',headers:{cookie,origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)}));
  const read=async()=>(await app.fetch(new Request(origin+'/api/webseite-live',{headers:{cookie}}))).json();
  const pull=(headers={},method='GET')=>app.fetch(new Request(origin+'/api/website/live',{method,headers:{authorization:'Bearer '+secret,...headers}}));
  const live=async headers=>{
    const response=await pull(headers),raw=await response.text();assert.equal(response.status,200);
    assert.equal(response.headers.get('x-white-gloss-signatur'),createHmac('sha256',secret).update(raw).digest('hex'));
    return JSON.parse(raw);
  };
  return {env,app,login,post,read,pull,live};
}

test('ohne Veröffentlichung bekommt die Webseite nichts, auch wenn im Panel Preise geändert sind',async t=>{
  const f=await fixture(t);
  assert.equal((await f.post('/api/service-prices',{version:0,prices:{motor:15900}})).status,200);
  assert.deepEqual({...await f.live(),issuedAt:null},{protocol:'white-gloss-webseite/v1',issuedAt:null,live:null});
  const state=await f.read(),motor=state.preise.find(row=>row.key==='motor');
  assert.deepEqual([motor.online,motor.panel],[9900,15900],'Webseite zeigt weiter 99 €, das Panel 159 €');
  assert.equal(state.revision,0);
});

test('Ausgangsstand: heutige Panel-Preise gleichen den Preisen der Webseite',async t=>{
  const state=await (await fixture(t)).read();
  assert.deepEqual(state.preise.filter(row=>!row.nurWebseite&&row.online!==row.panel),[]);
  const soll={motor:99,glas:99,cabrio:179,lederRepair:139,stoffLoch:119,naht:159,lenkrad:179,farbe:189};
  assert.deepEqual(Object.fromEntries(state.preise.map(row=>[row.key,row.online/100])),soll);
});

test('Veröffentlichen, Rückmeldung der Webseite und frühere Preise wiederherstellen',async t=>{
  const f=await fixture(t);
  await f.post('/api/service-prices',{version:0,prices:{motor:15900,'leder-repair':14500}});
  const first=await f.post('/api/webseite-live',{action:'publish',revision:0,preisVersion:1,nurWebseite:{...LEDER,naht:16500}});
  assert.equal(first.status,200);assert.equal((await first.json()).revision,1);
  const answer=(await f.live({'x-white-gloss-revision':'0'})).live;
  assert.equal(answer.revision,1);assert.deepEqual([answer.preise.motor,answer.preise.lederRepair,answer.preise.naht,answer.preise.basis],[159,145,165,undefined]);
  assert.equal((await f.read()).webseite.revision,0);
  await f.live({'x-white-gloss-revision':'1'});
  assert.equal((await f.read()).webseite.revision,1,'das Panel weiß, was die Webseite zeigt');
  await f.post('/api/service-prices',{version:1,prices:{motor:17900}});
  assert.equal((await f.post('/api/webseite-live',{action:'publish',revision:1,preisVersion:2,nurWebseite:LEDER})).status,200);
  const back=await f.post('/api/webseite-live',{action:'restore',revision:2,aus:1});assert.equal(back.status,200);
  const state=await back.json();assert.deepEqual([state.revision,state.verlauf[0].ausRevision,state.verlauf.length],[3,1,3]);
  assert.equal((await f.live()).live.preise.motor,159);
  await assert.rejects(f.env.DB.prepare('DELETE FROM webseite_fassungen').run(),/nicht gelöscht/);
  await assert.rejects(f.env.DB.prepare("UPDATE webseite_fassungen SET inhalt='{}'").run(),/unveränderlich/);
});

test('veraltete Ansicht, krumme Beträge und leere Änderung werden abgelehnt',async t=>{
  const f=await fixture(t),body={action:'publish',revision:0,preisVersion:0,nurWebseite:LEDER};
  assert.equal((await f.post('/api/webseite-live',body)).status,409,'nichts geändert');
  await f.post('/api/service-prices',{version:0,prices:{motor:15950}});
  assert.equal((await f.post('/api/webseite-live',body)).status,409,'Preise seit dem Anzeigen geändert');
  const krumm=await f.post('/api/webseite-live',{...body,preisVersion:1});assert.equal(krumm.status,400);assert.match((await krumm.json()).error,/Motorraum.*ganze Euro/);
  await f.post('/api/service-prices',{version:1,prices:{motor:15900}});
  for(const nurWebseite of [undefined,{},{...LEDER,fremd:100},{...LEDER,naht:'15900'},{...LEDER,naht:0},{...LEDER,naht:-100}])
    assert.equal((await f.post('/api/webseite-live',{...body,preisVersion:2,nurWebseite})).status,400);
  assert.equal((await f.post('/api/webseite-live',{...body,preisVersion:2})).status,200);
  assert.equal((await f.post('/api/webseite-live',{...body,preisVersion:2,nurWebseite:{...LEDER,naht:16900}})).status,409,'anderes Gerät war schneller');
  assert.equal((await f.post('/api/webseite-live',{action:'restore',revision:1,aus:1})).status,400);
  assert.equal((await f.post('/api/webseite-live',{action:'loeschen',revision:1})).status,400);
  assert.equal((await f.read()).revision,1);
});

test('Preise, die während des Veröffentlichens gespeichert werden, gehen nicht veraltet online',async t=>{
  const f=await fixture(t);await f.post('/api/service-prices',{version:0,prices:{motor:15900}});
  const prepare=f.env.DB.prepare.bind(f.env.DB);
  f.env.DB.prepare=sql=>{if(sql.startsWith('INSERT INTO webseite_fassungen'))f.env.DB.sql.exec('UPDATE service_prices SET version=version+1 WHERE id=1');return prepare(sql);};
  assert.equal((await f.post('/api/webseite-live',{action:'publish',revision:0,preisVersion:1,nurWebseite:LEDER})).status,409);
  assert.equal((await f.live()).live,null);
});

test('nur der Betreiber veröffentlicht, nur der Webseiten-Server ruft ab',async t=>{
  const f=await fixture(t),body={action:'publish',revision:0,preisVersion:0,nurWebseite:{...LEDER,naht:16900}};
  assert.equal((await f.post('/api/webseite-live',body,{cookie:''})).status,401);
  assert.equal((await f.post('/api/webseite-live',body,{origin:'https://other.invalid'})).status,403);
  const customer=await f.login('d'.repeat(64),'customer@example.invalid');
  assert.equal((await f.post('/api/webseite-live',body,{cookie:customer})).status,403);
  assert.equal((await f.app.fetch(new Request(origin+'/api/webseite-live',{headers:{cookie:customer}}))).status,403);
  assert.equal((await f.pull({origin})).status,403);
  assert.equal((await f.pull({'sec-fetch-site':'same-origin'})).status,403);
  assert.equal((await f.pull({authorization:'Bearer '+'x'.repeat(48)})).status,401);
  assert.equal((await f.pull({authorization:''})).status,401);
  assert.equal((await f.pull({},'POST')).status,405);
  assert.equal((await f.read()).revision,0);
});

const zeilen=[{key:'motor',name:'Motorraumreinigung',online:9900,panel:15900,nurWebseite:false},{key:'naht',name:'Riss oder offene Naht',online:15900,panel:null,nurWebseite:true}];
const stand={revision:0,publishedAt:null,preisVersion:1,preise:zeilen,verlauf:[],webseite:null};
test('Oberfläche: zeigt alt und neu, veröffentlicht auf Klick und meldet Fehler',async t=>{
  const dom=new JSDOM('<section id="r"></section>'),root=dom.window.document.querySelector('#r');t.after(()=>dom.window.close());
  const calls=[],toasts=[];let fails=true;
  const done={...stand,revision:1,publishedAt:'2026-12-22T21:00:00.000Z',preise:zeilen.map(row=>({...row,online:row.nurWebseite?16900:15900})),verlauf:[{revision:1,publishedAt:'2026-12-22T21:00:00.000Z',ausRevision:null,preise:{motor:15900,naht:16900}}],webseite:{revision:1,seenAt:'2026-12-22T21:01:00.000Z'}};
  const api=async(path,body)=>{assert.equal(path,'webseite-live');if(!body)return stand;calls.push(body);if(fails){fails=false;throw Error('Inzwischen wurde veröffentlicht.');}return done;};
  await mountWebseiteLive(root,{api,toast:text=>toasts.push(text),wait:async()=>{}});
  assert.match(root.textContent.replace(/\s+/g,' '),/1 Preis wird auf der Webseite geändert ?Motorraumreinigung ?bisher 99 € neu 159 €/);
  const field=root.querySelector('[data-nur-webseite="naht"]');field.value='169';field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  assert.match(root.textContent,/2 Preise werden/);
  const click=async()=>{root.querySelector('[data-webseite-veroeffentlichen]').click();await new Promise(resolve=>setTimeout(resolve));};
  await click();assert.match(root.querySelector('[role="alert"]').textContent,/Inzwischen/);assert.match(root.textContent,/2 Preise werden/,'Eingabe bleibt nach einem Fehler erhalten');
  await click();assert.deepEqual(calls[1],{revision:0,action:'publish',preisVersion:1,nurWebseite:{naht:16900}});
  assert.equal(toasts.length,1);assert.match(root.textContent,/Die Webseite zeigt die zuletzt veröffentlichten Preise/);
  assert.equal(root.querySelector('[data-webseite-veroeffentlichen]').disabled,true);
});

test('Oberfläche: krumme Preise sperren den Knopf, Namen werden sicher ausgegeben, Testbereich nur lesend',()=>{
  const html=webseiteLiveHTML({...stand,preise:[{...zeilen[0],name:'<b>x</b>',panel:15950},zeilen[1]]});
  assert.match(html,/nur ganze Euro möglich/);assert.doesNotMatch(html,/<b>x/);assert.match(html,/data-webseite-veroeffentlichen disabled/);
  assert.match(webseiteLiveHTML(stand,{synthetic:true}),/data-webseite-veroeffentlichen disabled/);
  assert.doesNotMatch(webseiteLiveHTML(stand),/data-webseite-veroeffentlichen disabled/);
});

test('Paketpreis ohne Endziffer 9: Hinweis vor dem Veröffentlichen, weil Seite und Konfigurator sonst verschieden sind',()=>{
  assert.deepEqual(endziffernDeviations(PRICE_MODEL_V10),[]);
  const model=structuredClone(PRICE_MODEL_V10);model.packages.classic.basePriceEur=175;
  const [hinweis,...rest]=endziffernDeviations(model);
  assert.deepEqual(rest,[]);assert.equal(hinweis.code,'endziffer:classic');assert.match(hinweis.text,/nennt 175 €.*179 €/);
});
