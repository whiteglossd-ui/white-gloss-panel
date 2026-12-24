// Gemeinsamer Aufbau für die Prüfungen der KI-Zentrale. Nur erfundene Testdaten.
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {protect} from '../src/worker.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';

export const origin='https://panel.example.invalid',hubKey='website-testschluessel-0123456789abcdef';
const owner='owner@example.invalid',customer='kundin@example.invalid';
export const json=async response=>{const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
export async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(id,bytes,o){files.set(id,{body:new Uint8Array(bytes),httpMetadata:o?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async request=>new Response('asset:'+new URL(request.url).pathname)}};
  t.after(async()=>{await chatNotificationsSettled();await env.kiZentraleLaeuft;env.DB.close();});
  const app=await createApplication(env);
  const session=async email=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const get=(path,cookie)=>app.fetch(new Request(origin+path,{headers:cookie?{cookie}:{}}));
  const post=(path,cookie,data,extra={})=>app.fetch(new Request(origin+path,{method:'POST',headers:{origin,'Content-Type':'application/json',...(cookie?{cookie}:{}),...extra},body:JSON.stringify(data??{})}));
  const partner=async(permissions,email='partner@example.invalid')=>{
    const id=randomUUID(),raw=randomBytes(32).toString('hex');
    env.DB.sql.prepare('INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,1,?)').run(id,email,JSON.stringify(permissions));env.DB.sql.prepare('INSERT INTO team_sessions VALUES(?,?,1,?)').run(digest(raw),id,Date.now()+3600000);
    return {id,cookie:'__Host-wg-team='+raw};
  };
  return {env,app,origin,get,post,ok:json,partner,protect:value=>protect(env,value),owner:await session(owner),customer:await session(customer),stranger:await session('fremd@example.invalid')};
}
export async function auftrag(env,{email=customer,status='Preise prüfen',source={},extra={},synthetic=false,at=new Date().toISOString()}={}){
  const id=randomUUID(),wg='WG-'+id.slice(0,6),data={id,wg,status,synthetic,source:{id:'1',name:'Erika Muster',email,phone:'0170 1234567',vehicle:'VW Golf',vehicleMake:'VW',vehicleModel:'Golf',vehicleClass:'Kompakt',package:'White-Gloss Signature',extras:[],amountCents:37900,requestKind:'konfigurator',
    note:'Anfrage aus dem Preis-Konfigurator\nFahrzeug: VW Golf, Baujahr 2019, Kompakt\nZustand: Innenraum mittel, Lack leicht\nZiel: Mehr Glanz\nPreis laut Konfigurator: 379 €\nNachricht: Bitte ruft mich an 0170 1234567',raw:{package_id:'signature',class_id:'kompakt',extra_ids:[]},...source},payments:[],...extra};
  await env.DB.batch([env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,wg,status,JSON.stringify(data),at,'test','fixture',Number(synthetic)),
    env.DB.prepare('INSERT OR IGNORE INTO audit(order_id,version,at,actor,action,status) VALUES(?,1,?,?,?,?)').bind(id,at,'test','fixture',status)]);
  return data;
}
