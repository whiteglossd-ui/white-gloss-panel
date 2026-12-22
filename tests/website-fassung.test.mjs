// Etappe 3: Die Webseite holt die veröffentlichte Fassung (server-zu-server, signiert).
// Etappe 4: Anfragen aus dem Konfigurator kommen als Testauftrag an: TEST-Nummer, keine Mails, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {FASSUNG_HEADER,FASSUNG_PROTOCOL,fassungBody,signFassung} from '../server/website-fassung.mjs';
import {PRICE_MODEL_V10} from '../src/price-engine-v10.mjs';

const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
async function fixture(t,extra={},{hub=true}={}){
  const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),
    ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null},...extra};
  const app=await createApplication(env);t.after(()=>env.DB.close());
  await setting(env,'numberAudit',true);
  if(hub){await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);await setting(env,'websiteBaseline',{maxId:0});}
  await setting(env,'resendKey',await protect(env,'synthetic-provider-key'));await setting(env,'emailVerified',true);await setting(env,'sendApproved',true);await setting(env,'sender','synthetic@example.invalid');
  const get=(headers={},method='GET')=>app.fetch(new Request(origin+'/api/website/fassung',{method,headers:{authorization:'Bearer '+secret,...headers}}));
  const intake=data=>app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({inquiry:data})}));
  return {env,app,get,intake};
}
const ON={PANEL_DATENKERN_ENABLED:'true'};

test('F1 Schalter aus: /api/website/fassung verhält sich wie ein unbekannter Pfad',async t=>{
  const {app,get}=await fixture(t);
  const unknown=await app.fetch(new Request(origin+'/api/website/gibt-es-nicht',{headers:{authorization:'Bearer '+secret}}));
  const response=await get();
  assert.equal(response.status,unknown.status);
  assert.equal(response.headers.get(FASSUNG_HEADER),null);
});

test('F2 Schalter an: nur Server mit Website-Schlüssel, nur GET, signiertes „live: keiner“ solange nichts veröffentlicht ist (Gate offen)',async t=>{
  const {get}=await fixture(t,ON);
  assert.equal((await get({origin})).status,403,'Browser mit Origin');
  assert.equal((await get({'sec-fetch-site':'same-origin'})).status,403,'Browser mit Fetch-Metadaten');
  assert.equal((await get({authorization:'Bearer falsch-falsch-falsch-falsch-falsch-falsch'})).status,401);
  assert.equal((await get({authorization:''})).status,401);
  assert.equal((await get({},'POST')).status,405);
  const response=await get();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const raw=await response.text(),signature=response.headers.get(FASSUNG_HEADER);
  assert.equal(signature,createHmac('sha256',secret).update(raw).digest('hex'),'HMAC-SHA-256 über den exakten Text');
  const body=JSON.parse(raw);
  assert.deepEqual(Object.keys(body).sort(),['gate','issuedAt','live','protocol']);
  assert.equal(body.protocol,FASSUNG_PROTOCOL);
  assert.deepEqual(body.gate,{open:true});
  assert.equal(body.live,null,'ohne Freigabe keine Live-Fassung');
  assert.equal(new Date(body.issuedAt).toISOString(),body.issuedAt);
});

test('F3 Schalter an, aber Website-Verbindung nicht eingerichtet: 503, keine Signatur',async t=>{
  const {get}=await fixture(t,ON,{hub:false});
  const response=await get();
  assert.equal(response.status,503);
  assert.equal(response.headers.get(FASSUNG_HEADER),null);
});

test('F4 Vertrag mit der Webseite: Live-Fassung hat genau die vereinbarten Felder (Gate offen, nur simuliert)',()=>{
  const release={revision:3,payloadHash:'a'.repeat(64),publishedAt:'2026-12-22T08:00:00.000Z',publishedBy:'owner',revertsTo:null,note:'',confirmed:[],
    priceModel:PRICE_MODEL_V10,pickup:{},content:{}};
  const raw=fassungBody({release,gateOpen:true,issuedAt:'2026-12-22T09:00:00.000Z'});
  const body=JSON.parse(raw);
  // Etappe 7: v2 trägt zusätzlich „karten“ (Erklärung und Foto je Preis-Eintrag), hier leer.
  assert.deepEqual(Object.keys(body.live).sort(),['faq','karten','payloadHash','priceModel','publishedAt','revision','texte']);
  assert.deepEqual(body.live.karten,[]);
  assert.equal(body.live.priceModel.packages.classic.basePriceEur,169);
  assert.equal(JSON.parse(fassungBody({release,gateOpen:false,issuedAt:'2026-12-22T09:00:00.000Z'})).live,null,'Gate zu schlägt jede Freigabe');
  assert.equal(signFassung(raw,secret),createHmac('sha256',secret).update(raw).digest('hex'));
  assert.throws(()=>signFassung(raw,'kurz'),/Schlüssel/);
});

// Gleicher Aufbau, wie ihn die Webseite (src/lib/konfigurator.model.ts, pruefeAnfrage) für „SUV Signature mittel“ sendet.
const konfigurator=(changes={})=>({id:1766318400000123,intake_version:1,test:true,request_kind:'konfigurator',customer_name:'Synthetische Anfrage',email:'test@example.invalid',
  phone:'07451 000000',vehicle:'Testmarke Modell',vehicle_make:'Testmarke',vehicle_model:'Modell',package_id:'signature',class_id:'mittelklasse',extra_ids:[],city_slug:'freudenstadt',
  note:'TEST · Konfigurator (Vorschau, kein echter Auftrag)\nZustand: innen mittel, außen mittel, Lack mittel\nPreis laut Konfigurator: 649 €, Dauer ca. 7–8 Std.',
  total_cents:64900,pickup_cents:0,preferred_date:'',preferred_slot:'',address:'',review_email_consent:false,requested_services:[],pickup_requested:true,...changes});

test('K1 Konfigurator-Testanfrage: Testauftrag mit TEST-Nummer, keine Mails, keine echten Kontaktdaten, wiederholbar',async t=>{
  const {env,intake}=await fixture(t);
  const mails=[];t.mock.method(globalThis,'fetch',async(url,options)=>{mails.push({url,options});return Response.json({id:'x'});});
  const first=await intake(konfigurator());
  assert.equal(first.status,200);
  const a=await first.json();
  assert.equal(a.saved,true);assert.equal(a.test,true);assert.equal(a.emailStatus,'not_configured');
  assert.match(a.reference,/^TEST-[0-9a-f]{8}$/);
  const again=await (await intake(konfigurator())).json();
  assert.equal(again.reference,a.reference,'gleiche Anfrage erneut: derselbe Testauftrag');
  assert.equal((await intake(konfigurator({note:'Andere Angaben'}))).status,409);
  assert.equal(mails.length,0,'keine Mail an Betreiber oder Kunde');
  const rows=(await env.DB.prepare('SELECT wg,synthetic,website_id,data FROM orders').all()).results;
  assert.equal(rows.length,1);
  assert.equal(rows[0].synthetic,1);assert.equal(rows[0].website_id,null,'echte Website-Nummern bleiben frei');
  const order=JSON.parse(rows[0].data);
  assert.match(order.source.name,/^TEST · /);
  assert.equal(order.source.email,'test-1766318400000123@example.invalid','eigene synthetische Adresse je Testanfrage');
  assert.equal(order.source.phone,'');
  assert.ok(!JSON.stringify(order).includes('test@example.invalid')&&!JSON.stringify(order).includes('07451 000000'),'auch die Rohdaten ohne echte Kontaktdaten');
  assert.match(order.source.note,/TEST · Konfigurator/);
  assert.equal(order.source.requestKind,'konfigurator');
  assert.equal(order.source.amountCents,64900);
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM jobs WHERE kind IN ('inquiry-owner','website-receipt')").first()).n,0);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM website_inbox').first()).n,0,'Testanfragen stehen nicht im Website-Postfach');
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM customers WHERE synthetic=0').first()).n,0,'kein echter Kunde, kein Kundenkonto');
});

test('K2 Testmarker nur zusammen: „konfigurator“ ohne test und test ohne „konfigurator“ werden abgelehnt',async t=>{
  const {env,intake}=await fixture(t);
  t.mock.method(globalThis,'fetch',async()=>Response.json({id:'x'}));
  const {test:_omit,...withoutTest}=konfigurator();
  for(const data of [withoutTest,konfigurator({test:false}),konfigurator({request_kind:'booking'}),konfigurator({test:'true'})]){
    const response=await intake(data);
    assert.ok(response.status>=400&&response.status<500,JSON.stringify(data).slice(0,80)+' → '+response.status);
  }
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,0);
});
