// Etappe 3 · Serverseitige Sperre: ein Protokoll lässt sich nur unterschreiben, wenn Pflichtpunkte bewusst gesetzt sind.
// Speichern ohne Unterschrift bleibt jederzeit möglich. Alle Daten sind synthetisch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import worker,{getOrder} from '../src/worker.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {REMOTE_HANDOVER_VERSION,remoteHandoverText} from '../src/handover.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t,extra={}){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,bytes,options){files.set(id,{body:new Uint8Array(bytes),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());await createApplication(env);
  const id=randomUUID(),initial={id,synthetic:false,status:'Termin verbindlich',source:{name:'TEST · Kundin',email:'customer@example.invalid',vehicle:'TEST · Fahrzeug'},offer:{totalCents:10000},...extra};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind(id,'WG-TEST-'+id,initial.status,JSON.stringify(initial),new Date().toISOString(),'test','fixture').run();
  const request=(path,data)=>worker.fetch(new Request(origin+'/api/'+path,{method:'POST',headers:{origin,'oai-authenticated-user-email':owner,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
  const prepare=async(protocol,kind='intake')=>{const current=await getOrder(env,id),response=await request('protocol/prepare',{id,version:current.version,kind,protocol});return {status:response.status,body:await response.json()};};
  const draftCount=async()=>(await env.DB.prepare('SELECT COUNT(*) n FROM protocol_drafts').first()).n;
  return {env,id,request,prepare,draftCount};
}
const ready={soilingInside:'2',soilingOutside:'3',checklist:{valuablesRemoved:true,damageKnown:true}};

for(const kind of ['intake','return'])test(`${kind}: ohne Verschmutzung und ohne einzelne Bestätigungen wird nichts zum Unterschreiben vorbereitet`,async t=>{
  const f=await fixture(t);
  const result=await f.prepare({plate:'TEST-1',mileage:'1000'},kind);
  assert.equal(result.status,400,JSON.stringify(result.body));
  for(const pattern of [/Verschmutzung innen/,/Verschmutzung außen/,/Wertsachen/,/Vorschäden/])assert.match(result.body.error,pattern);
  assert.equal(await f.draftCount(),0,'kein Entwurf in der Datenbank');
});

test('ein vollständig bestätigtes Protokoll wird vorbereitet',async t=>{
  const f=await fixture(t);
  const result=await f.prepare({plate:'TEST-1',...ready});
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal(await f.draftCount(),1);
});

test('nur eine der beiden Bestätigungen reicht nicht',async t=>{
  const f=await fixture(t);
  const missing=await f.prepare({...ready,checklist:{valuablesRemoved:true,damageKnown:false}});
  assert.equal(missing.status,400);assert.match(missing.body.error,/Vorschäden/);assert.doesNotMatch(missing.body.error,/Wertsachen/);
});

test('Kunde nicht vor Ort: Verschmutzung und Wertsachen Pflicht, Vorschäden-Besprechung nicht',async t=>{
  const f=await fixture(t);
  const absent={recipientName:'TEST · Übergabeperson',authorizationVersion:REMOTE_HANDOVER_VERSION,authorizationText:remoteHandoverText('intake'),customerAbsent:true};
  const missing=await f.prepare(absent);
  assert.equal(missing.status,400);assert.match(missing.body.error,/Verschmutzung innen/);assert.match(missing.body.error,/Wertsachen/);assert.doesNotMatch(missing.body.error,/Vorschäden/);
  const accepted=await f.prepare({...absent,soilingInside:'1',soilingOutside:'1',checklist:{valuablesRemoved:true}});
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));
});

test('Speichern ohne Unterschrift bleibt ohne Pflichtpunkte möglich',async t=>{
  const f=await fixture(t);const current=await getOrder(f.env,f.id);
  const response=await f.request('action',{id:f.id,version:current.version,action:'intake',input:{protocol:{plate:'TEST-1',mileage:'1000'}}});
  assert.equal(response.status,200,JSON.stringify(await response.json()));
});

test('ein Ersatzprotokoll für ein unterschriebenes Original braucht dieselben Pflichtpunkte',async t=>{
  const f=await fixture(t,{intake:{savedAt:'2026-11-01T10:00:00.000Z',customerSignature:'synthetic-signature',operatorSignature:'synthetic-operator',signedAt:'2026-11-01T10:00:00.000Z',plate:'TEST-1',photos:[]}});
  const replace=async protocol=>{const current=await getOrder(f.env,f.id),response=await f.request('action',{id:f.id,version:current.version,action:'replacement',input:{kind:'intake',protocol}});return {status:response.status,body:await response.json()};};
  const missing=await replace({plate:'TEST-1'});
  assert.equal(missing.status,400,JSON.stringify(missing.body));assert.match(missing.body.error,/Verschmutzung innen/);
  assert.equal((await getOrder(f.env,f.id)).pending?.intake,undefined,'kein offenes Ersatzdokument');
  const accepted=await replace({plate:'TEST-1',...ready});
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));assert.ok((await getOrder(f.env,f.id)).pending.intake);
});
