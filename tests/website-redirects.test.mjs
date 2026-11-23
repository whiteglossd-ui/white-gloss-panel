import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const path=slug=>'/leistungen/'+slug;
const redirects=(...pairs)=>pairs.map(([source,target])=>({source:path(source),target:path(target)})).sort((a,b)=>a.source.localeCompare(b.source));
async function fixture(t){
 const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('fixture')}};
 const app=await createApplication(env),raw='c'.repeat(64);
 t.after(()=>env.DB.close());t.mock.method(globalThis,'fetch',async()=>assert.fail('A local redirect test must not call an external provider'));
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();
 const call=async(input)=>{
  const response=await app.fetch(new Request(origin+'/api/website-catalog',{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  const body=await response.json();assert.equal(response.status,200,body.error);return body;
 };
 const get=async(kind,id)=>(await call())[kind==='service'?'services':'pages'].find(item=>item.id===id);
 const prepare=async(kind,id,slug)=>{
  const item=await get(kind,id);
  return call(kind==='service'?{action:'publish',id,version:item.version,content:{...item.draft,slug}}:{action:'publish-page',id,version:item.version,slug,content:item.draft});
 };
 const create=async(kind,slug)=>{
  const made=await call(kind==='service'?{action:'create',content:{name:'Synthetic '+slug,slug,priceCents:10000}}:{action:'create-page',slug,content:{title:'Synthetic '+slug}});
  await prepare(kind,made.id,slug);return made.id;
 };
 const remove=async(kind,id,action)=>{
  const item=await get(kind,id);
  return call({action:action+(kind==='page'?'-page':''),id,version:item.version,confirm:kind==='service'?item.draft.name:item.draft.title});
 };
 return {env,call,create,prepare,remove};
}

for(const kind of ['service','page']){
 test(kind+' redirect chains resolve directly to the latest prepared slug',async t=>{
  const f=await fixture(t),id=await f.create(kind,'audit-alpha');
  await f.prepare(kind,id,'audit-beta');
  const result=await f.prepare(kind,id,'audit-gamma');
  assert.deepEqual(result.snapshot.redirects,redirects(['audit-alpha','audit-gamma'],['audit-beta','audit-gamma']));
 });
 for(const action of ['archive','delete']){
  test(kind+' '+action+' omits every redirect whose final target was removed',async t=>{
   const f=await fixture(t),id=await f.create(kind,'audit-alpha');
   await f.prepare(kind,id,'audit-beta');await f.prepare(kind,id,'audit-gamma');
   const other=await f.create(kind,'audit-unrelated');await f.prepare(kind,other,'audit-survivor');
   const result=await f.remove(kind,id,action);
   assert.deepEqual(result.snapshot.redirects,redirects(['audit-unrelated','audit-survivor']));
   assert.equal(result.catalog.redirects.some(item=>item.source===path('audit-alpha')),true,'Historical aliases remain available for later restoration');
  });
 }
 test(kind+' reusing a previous slug never redirects active content or creates a cycle',async t=>{
  const f=await fixture(t),id=await f.create(kind,'audit-alpha');
  await f.prepare(kind,id,'audit-beta');await f.prepare(kind,id,'audit-gamma');
  const returned=await f.prepare(kind,id,'audit-alpha');
  assert.deepEqual(returned.snapshot.redirects,redirects(['audit-beta','audit-alpha'],['audit-gamma','audit-alpha']));
  const archived=await f.remove(kind,id,'archive');
  assert.deepEqual(archived.snapshot.redirects,[],'A historical cycle with no active target is not sent');
 });
 test(kind+' old alias can become a distinct active item without hiding it',async t=>{
  const f=await fixture(t),id=await f.create(kind,'audit-alpha');
  await f.prepare(kind,id,'audit-beta');await f.prepare(kind,id,'audit-gamma');
  const reused=await f.create(kind,'audit-alpha');
  const result=await f.call({action:'publish-site'});
  assert.deepEqual(result.snapshot.redirects,redirects(['audit-beta','audit-gamma']));
  assert.equal(result.snapshot[kind==='service'?'services':'pages'].some(item=>item.id===reused),true);
 });
}
test('a service alias cannot shadow a prepared page in the shared URL namespace',async t=>{
 const f=await fixture(t),id=await f.create('service','audit-alpha');
 await f.prepare('service',id,'audit-beta');
 const page=await f.create('page','audit-alpha');
 assert.deepEqual((await f.call({action:'publish-site'})).snapshot.redirects,[]);
 const archived=await f.remove('page',page,'archive');
 assert.deepEqual(archived.snapshot.redirects,redirects(['audit-alpha','audit-beta']));
});
