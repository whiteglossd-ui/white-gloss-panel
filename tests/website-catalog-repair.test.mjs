import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';

// Captured through the unmodified fb36e5f catalog API, not fabricated invalid
// schema rows. That API accepted credentials and escaped path separators.
const legacy=JSON.parse(readFileSync(new URL('./fixtures/website-catalog-legacy.json',import.meta.url),'utf8'));
const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t,{services=legacy.services,page=false,settings=false,previousPublication=false}={}){
 const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('fixture')}};
 const app=await createApplication(env),raw='c'.repeat(64),calls=[];
 t.after(()=>env.DB.close());
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();
 await setting(env,'hubKey',await protect(env,'synthetic-legacy-repair-secret-at-least-32'));await setting(env,'hubVerified',true);
 let receipt;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.equal(url,'https://white-gloss.de/api/panel-catalog');calls.push({method:options.method??'GET',body:options.body??null});
  if(options.method==='POST'){
   const snapshot=JSON.parse(options.body);
   receipt={ok:true,protocol:'white-gloss-catalog/v1',ready:true,status:'ready',revision:snapshot.revision,hash:createHash('sha256').update(options.body).digest('hex'),publishedAt:snapshot.publishedAt,active:false};
  }
  return Response.json(receipt);
 });
 const call=async input=>{
  const response=await app.fetch(new Request(origin+'/api/website-catalog',{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  return {status:response.status,body:await response.json()};
 };
 await call();
 if(previousPublication){assert.equal((await call({action:'publish-site'})).status,200);calls.length=0;}
 for(const row of services)await env.DB.prepare('INSERT INTO website_services(id,catalog_id,slug,version,status,sort_order,draft,published,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(row.id,row.catalog_id,row.slug,row.version,row.status,row.sort_order,row.draft,row.published,row.updated_at,row.published_at).run();
 if(page){const row=legacy.page;await env.DB.prepare('INSERT INTO website_pages(id,service_id,slug,version,status,draft,published,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(row.id,row.service_id,row.slug,row.version,row.status,row.draft,row.published,row.updated_at,row.published_at).run();}
 if(settings){const row=legacy.settings;await env.DB.prepare('UPDATE website_settings SET version=?,draft=?,published=?,updated_at=?,published_at=? WHERE id=1').bind(row.version,row.draft,row.published,row.updated_at,row.published_at).run();}
 return {env,call,calls};
}
function service(catalog,index){return catalog.services.find(item=>item.id===legacy.services[index].id);}
async function assertNoPublication(f,revision){
 assert.equal((await f.env.DB.prepare('SELECT revision FROM website_catalog_meta WHERE id=1').first()).revision,revision);
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,0);
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publish_log').first()).n,0);
 assert.equal(f.calls.length,0);
}
test('two entries accepted by the old API can be repaired separately without publishing unrelated drafts',async t=>{
 const f=await fixture(t),initial=(await f.call()).body;
 assert.equal(legacy.provenance.sourceCommit,'fb36e5fa1a4c5e237585a11ca642f7f48a7f326b');
 assert.equal(initial.preparation.blocked,true);assert.equal(initial.preparation.issues.length,2);
 for(const issue of initial.preparation.issues){assert.equal(issue.kind,'service');assert.ok(issue.id);assert.match(issue.name,/Synthetic legacy/);assert.match(issue.message,/Vorschaubild/);}
 const a=service(initial,0),b=service(initial,1),unrelated=initial.services.find(item=>item.catalogId==='basis');
 for(const [row,previewImage,summary] of [[a,'/images/fixed a.jpg','Explicit correction A'],[b,'/images/fixed b.jpg','Explicit correction B'],[unrelated,unrelated.draft.previewImage,'Unrelated draft remains private']]){
  assert.equal((await f.call({action:'save-draft',id:row.id,version:row.version,content:{...row.draft,previewImage,summary}})).status,200);
 }
 let catalog=(await f.call()).body;
 const failedSite=await f.call({action:'publish-site'});assert.equal(failedSite.status,400);assert.deepEqual((await f.call()).body,catalog);
 const readyA=service(catalog,0),first=await f.call({action:'publish',id:readyA.id,version:readyA.version,content:readyA.draft});
 assert.equal(first.status,200);assert.equal(first.body.preparation.blocked,true);assert.equal(first.body.publication,undefined);
 assert.match(first.body.message,/blockiert|nicht übertragen/i);
 assert.deepEqual(first.body.preparation.issues.map(issue=>issue.id),[b.id]);
 assert.equal(service(first.body.catalog,0).published.summary,'Explicit correction A');await assertNoPublication(f,initial.revision);
 catalog=first.body.catalog;const readyB=service(catalog,1);
 const second=await f.call({action:'publish',id:readyB.id,version:readyB.version,content:readyB.draft});
 assert.equal(second.status,200);assert.deepEqual(second.body.catalog.preparation,{blocked:false,pending:false,issues:[]});
 assert.equal(second.body.publication.state,'delivered');assert.equal(second.body.publication.revision,initial.revision+1);
 assert.equal(second.body.snapshot.services.find(item=>item.id===a.id).previewImage,'/images/fixed%20a.jpg');
 assert.equal(second.body.snapshot.services.find(item=>item.id===b.id).summary,'Explicit correction B');
 assert.equal(second.body.snapshot.services.find(item=>item.id===unrelated.id).summary,unrelated.published.summary);
 assert.equal(second.body.catalog.services.find(item=>item.id===unrelated.id).draft.summary,'Unrelated draft remains private');
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,1);
 assert.deepEqual(f.calls.map(call=>call.method),['POST','GET']);
});
test('archive and delete can remove legacy blockers one at a time without a deadlock',async t=>{
 for(const actions of [['archive','delete'],['delete','archive']])await t.test(actions.join(' then '),async t=>{
  const f=await fixture(t),initial=(await f.call()).body,a=service(initial,0),b=service(initial,1);
  const first=await f.call({action:actions[0],id:a.id,version:a.version,confirm:a.draft.name});
  assert.equal(first.status,200);assert.equal(first.body.preparation.blocked,true);
  assert.equal(service(first.body.catalog,0).status,actions[0]==='delete'?'deleted':'archived');
  assert.deepEqual(first.body.preparation.issues.map(issue=>issue.id),[b.id]);await assertNoPublication(f,initial.revision);
  const second=await f.call({action:actions[1],id:b.id,version:b.version,confirm:b.draft.name});
  assert.equal(second.status,200);assert.equal(second.body.catalog.preparation.blocked,false);
  assert.equal(second.body.snapshot.services.some(item=>item.id===a.id||item.id===b.id),false);
  assert.equal(second.body.snapshot.revision,initial.revision+1);assert.deepEqual(f.calls.map(call=>call.method),['POST','GET']);
 });
});
test('page and settings corrections report the remaining entries and unblock a later explicit transfer',async t=>{
 for(const kind of ['page','settings'])await t.test(kind,async t=>{
  const f=await fixture(t,{services:[legacy.services[0]],page:kind==='page',settings:kind==='settings'}),initial=(await f.call()).body,a=service(initial,0);
  assert.deepEqual(new Set(initial.preparation.issues.map(issue=>issue.kind)),new Set(['service',kind]));
  const page=initial.pages.find(item=>item.id===legacy.page.id),settings=initial.settings;
  const input=kind==='page'?{action:'publish-page',id:page.id,version:page.version,slug:page.slug,content:{...page.draft,images:[{src:'/images/fixed-page.jpg',alt:'Synthetic fixed page'}]}}:
   {action:'publish-settings',version:settings.version,content:{...settings.draft,logo:'/images/fixed-logo.jpg'}};
  const first=await f.call(input);assert.equal(first.status,200);assert.equal(first.body.preparation.blocked,true);
  assert.deepEqual(first.body.preparation.issues.map(issue=>issue.id),[a.id]);await assertNoPublication(f,initial.revision);
  const second=await f.call({action:'archive',id:a.id,version:a.version});
  assert.equal(second.status,200);assert.equal(second.body.catalog.preparation.blocked,false);
  if(kind==='page')assert.equal(second.body.snapshot.pages.find(item=>item.id===page.id).images[0].src,'/images/fixed-page.jpg');
  else assert.equal(second.body.snapshot.settings.logo,'/images/fixed-logo.jpg');
  assert.equal(second.body.snapshot.revision,initial.revision+1);
 });
});
test('a legacy page can be archived or deleted locally while a service still blocks transfer',async t=>{
 for(const action of ['archive-page','delete-page'])await t.test(action,async t=>{
  const f=await fixture(t,{services:[legacy.services[0]],page:true}),initial=(await f.call()).body,a=service(initial,0),page=initial.pages.find(item=>item.id===legacy.page.id);
  const first=await f.call({action,id:page.id,version:page.version,confirm:page.draft.title});
  assert.equal(first.status,200);assert.equal(first.body.preparation.blocked,true);assert.equal(first.body.preparation.pending,true);
  assert.deepEqual(first.body.preparation.issues.map(issue=>issue.id),[a.id]);await assertNoPublication(f,initial.revision);
  const second=await f.call({action:'archive',id:a.id,version:a.version});
  assert.equal(second.status,200);assert.equal(second.body.catalog.preparation.pending,false);
  assert.equal(second.body.snapshot.pages.some(item=>item.id===page.id),false);assert.equal(second.body.snapshot.revision,initial.revision+1);
 });
});
test('new invalid values are still rejected without preparing anything during legacy repair',async t=>{
 const f=await fixture(t),initial=(await f.call()).body,a=service(initial,0);
 const invalid=await f.call({action:'publish',id:a.id,version:a.version,content:{...a.draft,previewImage:'//media.example.invalid/new.jpg'}});
 assert.equal(invalid.status,400);assert.deepEqual((await f.call()).body,initial);await assertNoPublication(f,initial.revision);
});
test('outbox failure during the final repair rolls back that correction and preserves earlier local preparation',async t=>{
 const f=await fixture(t),initial=(await f.call()).body,a=service(initial,0);
 const first=await f.call({action:'publish',id:a.id,version:a.version,content:{...a.draft,previewImage:'/images/fixed-a.jpg'}});
 assert.equal(first.status,200);assert.equal(first.body.preparation.blocked,true);
 const before=(await f.call()).body,b=service(before,1),prepare=f.env.DB.prepare.bind(f.env.DB);
 t.mock.method(f.env.DB,'prepare',query=>{
  const statement=prepare(query);
  if(query.startsWith('INSERT INTO website_publications'))statement._run=()=>{throw Error('synthetic final repair outbox failure');};
  return statement;
 });
 const failed=await f.call({action:'publish',id:b.id,version:b.version,content:{...b.draft,previewImage:'/images/fixed-b.jpg'}});
 assert.equal(failed.status,500);assert.deepEqual((await f.call()).body,before);await assertNoPublication(f,initial.revision);
});
test('concurrent local corrections retain a durable pending marker until one explicit whole-catalog transfer',async t=>{
 const f=await fixture(t,{previousPublication:true}),initial=(await f.call()).body,a=service(initial,0),b=service(initial,1);
 const previous=await f.env.DB.prepare('SELECT payload FROM website_publications WHERE revision=?').bind(initial.revision).first();
 const batch=f.env.DB.batch.bind(f.env.DB);let arrivals=0,release;
 const bothReady=new Promise(resolve=>{release=resolve;});t.after(()=>release());
 t.mock.method(f.env.DB,'batch',async statements=>{
  // Both calls have inspected the other's old invalid entry before either
  // transaction commits. This reproduces two independently open devices.
  if(++arrivals===2)release();
  await bothReady;return batch(statements);
 });
 const replies=await Promise.all([a,b].map((row,index)=>f.call({action:'publish',id:row.id,version:row.version,content:{...row.draft,previewImage:'/images/repaired-'+index+'.jpg'}})));
 for(const reply of replies){assert.equal(reply.status,200);assert.equal(reply.body.preparation.blocked,true);assert.equal(reply.body.preparation.pending,true);assert.equal(reply.body.publication,undefined);assert.match(reply.body.message,/nicht übertragen/);}
 const reloaded=(await f.call()).body;
 assert.deepEqual(reloaded.preparation,{blocked:false,pending:true,issues:[]});
 assert.deepEqual(reloaded.publication,initial.publication);assert.equal(reloaded.revision,initial.revision);assert.equal(f.calls.length,0);
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,1);
 assert.equal((await f.env.DB.prepare('SELECT payload FROM website_publications WHERE revision=?').bind(initial.revision).first()).payload,previous.payload);
 const sent=await f.call({action:'publish-site'});
 assert.equal(sent.status,200);assert.deepEqual(sent.body.catalog.preparation,{blocked:false,pending:false,issues:[]});
 assert.equal(sent.body.publication.revision,initial.revision+1);assert.equal(sent.body.publication.state,'delivered');
 assert.deepEqual(f.calls.map(call=>call.method),['POST','GET']);
 for(const [index,row] of [a,b].entries())assert.equal(sent.body.snapshot.services.find(item=>item.id===row.id).previewImage,'/images/repaired-'+index+'.jpg');
});
