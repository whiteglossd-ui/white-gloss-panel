import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {readServicePrices} from '../src/worker.mjs';
import {catalogQuote,normalizeServicePrices} from '../src/catalog.mjs';
import {availableExtras} from '../server/portal.mjs';
const origin='https://panel.example.invalid',owner='owner@example.invalid';
const selection={packageId:'basis',classId:'suv',extraIds:['ozon'],delivery:'Kunde bringt'};
async function setup(t){const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('shell')}};t.after(()=>env.DB.close());const app=await createApplication(env);const raw='c'.repeat(64);await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();const cookie='__Host-wg-session='+raw;const post=(data,headers={})=>app.fetch(new Request(origin+'/api/service-prices',{method:'POST',headers:{cookie,origin,'Content-Type':'application/json',...headers},body:JSON.stringify(data)}));return {env,app,cookie,post};}
test('owner saves durable defaults, logs versions, rejects stale devices and preserves orders',async t=>{
 const {env,app,cookie,post}=await setup(t);
 const created=await app.fetch(new Request(origin+'/api/create',{method:'POST',headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify({synthetic:true,source:{name:'Synthetischer Test'},selection})}));assert.equal(created.status,200);const order=await created.json();
 const before=await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(order.id).first();
 const saved=await post({version:0,prices:{basis:19900,ozon:8900}});assert.equal(saved.status,200);assert.equal((await saved.json()).version,1);
 assert.deepEqual((await readServicePrices(env)).prices,{basis:19900,ozon:8900});
 assert.equal((await post({version:0,prices:{basis:1}})).status,409);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM service_price_history').first()).n,1);
 assert.deepEqual(await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(order.id).first(),before);
 const state=await app.fetch(new Request(origin+'/api/state',{headers:{cookie}}));assert.equal((await state.json()).servicePrices.prices.ozon,8900);
 const next=await app.fetch(new Request(origin+'/api/create',{method:'POST',headers:{cookie,origin,'Content-Type':'application/json'},body:JSON.stringify({synthetic:true,source:{name:'Synthetischer Test'},selection:{...selection,prices:{basis:1}}})}));assert.equal(next.status,200);assert.equal((await next.json()).source.amountCents,33900,'199 × 1,25 + 89 = 337,75 → 339');
 assert.equal((await post({version:1,prices:{}})).status,200);assert.deepEqual((await readServicePrices(env)).prices,{});
});
test('price writes require owner session and same origin; invalid values never save',async t=>{
 const {env,post}=await setup(t);const input={version:0,prices:{ozon:8900}};
 assert.equal((await post(input,{cookie:''})).status,401);assert.equal((await post(input,{origin:'https://other.invalid'})).status,403);
 for(const prices of [{ozon:-1},{ozon:1.5},{ozon:'8900'},{ozon:10000001},{unknown:1},{scheinwerfer:1},[]])assert.equal((await post({version:0,prices})).status,400);
 await env.DB.prepare('UPDATE auth_sessions SET email=?').bind('customer@example.invalid').run();assert.equal((await post(input)).status,403);assert.equal((await readServicePrices(env)).version,0);
});
test('custom defaults respect vehicle factors, included extras and customer portal estimates',()=>{
 assert.equal(catalogQuote(selection,{basis:19900,ozon:8900}).totalCents,33900);
 const q=catalogQuote({...selection,packageId:'highend',extraIds:['glas','leder']},{glas:50000,leder:50000});assert.equal(q.extrasCents,0);
 const list=availableExtras({status:'Preise prüfen',source:{classId:'suv',packageId:'basis'}},new Set(),{ozon:8900});
 // Use a status supported for customer extras (see portal's own state policy).
 const active=availableExtras({status:'Termin verbindlich',source:{classId:'suv',packageId:'basis'}},new Set(),{ozon:8900});assert.equal(active.find(e=>e.id==='ozon')?.priceCents,8900,'Extras ohne Größenfaktor');
 assert.ok(Array.isArray(list));assert.throws(()=>normalizeServicePrices(null));
});

test('retired ceramic layers cannot be newly selected or repriced',()=>{
 assert.throws(()=>catalogQuote({...selection,extraIds:['keramik-ultra']}),/nicht buchbar/);
 assert.throws(()=>normalizeServicePrices({'keramik-ultra':50000}),/nicht buchbar/);
 const active=availableExtras({status:'Termin verbindlich',source:{classId:'kompakt',packageId:'basis'}});
 assert.equal(active.some(e=>e.id==='keramik-ultra'),false);
});
