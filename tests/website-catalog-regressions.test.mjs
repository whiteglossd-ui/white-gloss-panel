// Regression contracts for the website catalog.
// All data is synthetic, SQLite is in memory, and HTTP is intercepted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createHash} from 'node:crypto';
import {setting,protect} from '../src/worker.mjs';
const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t){
 const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('fixture')}};
 const app=await createApplication(env),raw='c'.repeat(64),snapshots=[];
 t.after(()=>env.DB.close());
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();
 await setting(env,'hubKey',await protect(env,'synthetic-audit-key-with-at-least-32-chars'));
 await setting(env,'hubVerified',true);
 let stored;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.equal(url,'https://white-gloss.de/api/panel-catalog');
  if(options.method==='POST'){const snapshot=JSON.parse(options.body);snapshots.push(snapshot);stored={ok:true,protocol:'white-gloss-catalog/v1',ready:true,status:'ready',revision:snapshot.revision,hash:createHash('sha256').update(options.body).digest('hex'),publishedAt:snapshot.publishedAt,active:false};}
  return Response.json(stored);
 });
 const call=async(input)=>{
  const response=await app.fetch(new Request(origin+'/api/website-catalog',{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  assert.equal(response.status,200);return response.json();
 };
 return {call,snapshots};
}
test('settings preview must contain the saved draft requested by the real UI',async t=>{
 const {call}=await fixture(t),catalog=await call();
 await call({action:'save-settings',version:catalog.settings.version,content:{...catalog.settings.draft,description:'SYNTHETIC DRAFT DESCRIPTION'}});
 const preview=await call({action:'preview',kind:'settings',id:'settings'});
 assert.equal(preview.snapshot.settings.description,'SYNTHETIC DRAFT DESCRIPTION');
});
test('restoring a service draft must preserve its published visibility on the next release',async t=>{
 const {call}=await fixture(t);
 let catalog=await call(),service=catalog.services.find(item=>item.catalogId==='basis');
 await call({action:'publish',id:service.id,version:service.version,content:service.draft});
 catalog=await call();service=catalog.services.find(item=>item.id===service.id);
 const history=await call({action:'history',kind:'service',id:service.id});
 await call({action:'restore',id:service.id,version:service.version,revisionId:history.revisions.find(item=>item.kind==='baseline').id});
 const released=await call({action:'publish-site'});
 assert.ok(released.snapshot.services.some(item=>item.id===service.id),'Published service unexpectedly disappeared after draft restore');
});
test('deleting a published custom service must push a new revision before claiming website removal',async t=>{
 const {call,snapshots}=await fixture(t);
 const made=await call({action:'create',content:{name:'Synthetic Audit Service',priceCents:10000,slug:'synthetic-audit-service'}});
 let catalog=await call(),service=catalog.services.find(item=>item.id===made.id);
 await call({action:'publish',id:service.id,version:service.version,content:service.draft});
 catalog=await call();service=catalog.services.find(item=>item.id===service.id);
 const beforeCount=snapshots.length,beforeRevision=catalog.revision;
 const deleted=await call({action:'delete',id:service.id,version:service.version,confirm:service.draft.name});
 assert.equal(snapshots.length,beforeCount+1,'Deletion did not reach the website receiver');
 assert.ok(deleted.catalog.revision>beforeRevision);
 assert.equal(snapshots.at(-1).services.some(item=>item.id===service.id),false);
});
test('restoring a page draft preserves the prepared page body and visibility',async t=>{
 const {call}=await fixture(t);
 let catalog=await call(),page=catalog.pages.find(item=>item.slug==='lackkorrektur');
 await call({action:'publish-page',id:page.id,version:page.version,slug:page.slug,serviceId:page.serviceId,content:{...page.draft,body:'Prepared page body'}});
 catalog=await call();page=catalog.pages.find(item=>item.id===page.id);
 const history=await call({action:'history',kind:'page',id:page.id});
 await call({action:'restore-page',id:page.id,version:page.version,revisionId:history.revisions.find(item=>item.kind==='baseline').id});
 const released=await call({action:'publish-site'}),publishedPage=released.snapshot.pages.find(item=>item.id===page.id);
 assert.equal(publishedPage?.body,'Prepared page body');
 assert.equal(released.catalog.pages.find(item=>item.id===page.id).status,'active');
});
test('deleting a prepared page creates a new snapshot and records its removal',async t=>{
 const {call,snapshots}=await fixture(t);
 const made=await call({action:'create-page',slug:'synthetic-page',content:{title:'Synthetic Page'}});
 let catalog=await call(),page=catalog.pages.find(item=>item.id===made.id);
 await call({action:'publish-page',id:page.id,version:page.version,slug:page.slug,content:page.draft});
 catalog=await call();page=catalog.pages.find(item=>item.id===page.id);
 const previous=catalog.revision,count=snapshots.length;
 const removed=await call({action:'delete-page',id:page.id,version:page.version,confirm:page.draft.title});
 assert.equal(removed.catalog.revision,previous+1);assert.equal(snapshots.length,count+1);
 assert.equal(snapshots.at(-1).pages.some(item=>item.id===page.id),false);
 assert.equal(removed.publication.active,false);
 assert.match(removed.message,/noch nicht.*aktiviert/);
 const history=await call({action:'history',kind:'page',id:page.id});
 assert.equal(history.revisions[0].kind,'deleted');
});
