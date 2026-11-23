/**
 * Exercise both repositories' real sender/receiver and databases in process.
 * Usage: node scripts/test-website-catalog-bridge.mjs /absolute/path/to/website
 * Requires installed dependencies in both checkouts and Node >=24.
 * No listener, external request, production database or real credential is used.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';

const websiteDir=process.argv[2]||process.env.WEBSITE_SOURCE_DIR;
if(!websiteDir)throw Error('Pass the website checkout directory as the first argument or WEBSITE_SOURCE_DIR.');
const websiteRoot=resolve(websiteDir);
const websiteRequire=createRequire(pathToFileURL(resolve(websiteRoot,'package.json')));
const {PGlite}=await import(pathToFileURL(websiteRequire.resolve('@electric-sql/pglite')));
const {receivePanelCatalog,readPanelCatalogStatus,storePanelCatalog}=await import(pathToFileURL(resolve(websiteRoot,'src/lib/panel-catalog.server.ts')));
const pg=new PGlite({parsers:{20:Number}});
const origin='https://panel.example.invalid';
const owner='bridge@example.invalid';
const secret='synthetic-bridge-secret-at-least-32-characters';
const endpoint='https://white-gloss.de/api/panel-catalog';
const session='d'.repeat(64);
const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('synthetic shell')}};
const originalFetch=globalThis.fetch;
const calls=[];
let loseResponse=false,badReadback=false,enabled=true;
let passed=0;
const verified=label=>{passed++;console.log(`PASS ${label}`);};
function wrap(database,transaction){
 const sql=async(parts,...args)=>(await database.query(parts.reduce((text,part,index)=>text+(index?`$${index}`:'')+part,''),args)).rows;
 sql.query=async(text,args=[])=>(await database.query(text,args)).rows;
 sql.transaction=transaction??(work=>work(sql));
 return sql;
}
const sql=wrap(pg,work=>pg.transaction(tx=>work(wrap(tx))));

// Keep native Fetch's real transport preparation, including its own headers.
// The dispatcher handles the request before any socket can be opened.
const bridgeDispatcher={
 dispatch(options,handler){
  let aborted=false;
  handler.onConnect(reason=>{aborted=true;handler.onError(reason??Error('Synthetic transport aborted'));});
  (async()=>{
   const headers=Array.isArray(options.headers)?Array.from({length:options.headers.length/2},(_,index)=>[options.headers[index*2],options.headers[index*2+1]]):options.headers;
   const chunks=[];
   if(options.body){
    if(typeof options.body==='string'||options.body instanceof Uint8Array)chunks.push(Buffer.from(options.body));
    else for await(const chunk of options.body)chunks.push(Buffer.from(chunk));
   }
   const raw=chunks.length?Buffer.concat(chunks):undefined;
   const request=new Request(String(options.origin)+options.path,{method:options.method,headers,body:raw});
   assert.equal(request.url,endpoint,'Unexpected external request is forbidden in this test');
   assert.equal(request.headers.get('sec-fetch-mode'),'cors','The bridge must exercise native Fetch transport headers');
   const body=request.method==='POST'?await request.clone().text():null;
   let response=await receivePanelCatalog(request,{enabled,secret,persistent:true},{read:()=>readPanelCatalogStatus(sql),store:raw=>storePanelCatalog(sql,raw)});
   calls.push({method:request.method,body,status:response.status});
   if(body&&loseResponse){loseResponse=false;throw Error('Synthetic response loss after receiver persistence');}
   if(request.method==='GET'&&badReadback&&response.ok)response=Response.json({...await response.json(),hash:'0'.repeat(64)});
   const bytes=Buffer.from(await response.arrayBuffer());
   if(aborted)return;
   handler.onHeaders(response.status,[...response.headers].flat(),()=>{},response.statusText);
   handler.onData(bytes);
   handler.onComplete([]);
  })().catch(error=>{if(!aborted)handler.onError(error);});
  return true;
 }
};

try{
 assert.equal(await readFile(new URL('../src/catalog-reference.mjs',import.meta.url),'utf8'),await readFile(resolve(websiteRoot,'src/lib/catalog-reference.mjs'),'utf8'),'Both repositories must use the same reference contract');
 await pg.exec(await readFile(resolve(websiteRoot,'migrations/0027_panel_catalog.sql'),'utf8'));
 const app=await createApplication(env);
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(session),owner,Date.now()+600000,Date.now()).run();
 await setting(env,'hubKey',await protect(env,secret));
 await setting(env,'hubVerified',true);
 globalThis.fetch=(input,init={})=>originalFetch(input,{...init,dispatcher:bridgeDispatcher});
 const call=async(input)=>{
  const response=await app.fetch(new Request(origin+'/api/website-catalog',{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+session,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  const body=await response.json();
  return {status:response.status,body};
 };
 const current=async()=>{
  const result=await call();assert.equal(result.status,200);return result.body;
 };
 const serviceOf=catalog=>catalog.services.find(item=>item.catalogId==='basis');
 const publish=async(summary)=>{
  const service=serviceOf(await current());
  const result=await call({action:'publish',id:service.id,version:service.version,content:{...service.draft,summary,internalPriceCents:424242}});
  assert.equal(result.status,200);return result.body;
 };
 const receivedCount=async()=>Number((await sql.query('select count(*) as count from panel_catalog_snapshots'))[0].count);
 const assertDelivered=async(result)=>{
  assert.equal(result.push.pushed,true,JSON.stringify({message:result.message,push:result.push,lastStatus:calls.at(-1)?.status}));
  assert.equal(result.publication.state,'delivered');
  assert.equal(result.publication.active,false);
  const remote=await readPanelCatalogStatus(sql);
  assert.equal(remote.revision,result.publication.revision);
  assert.equal(remote.hash,result.publication.hash);
 };

 let catalog=await current();
 assert.equal(catalog.publication.state,'unpublished');
 assert.equal(await receivedCount(),0);
 const settingsBefore=catalog.settings.published;
 await call({action:'save-settings',version:catalog.settings.version,content:{...catalog.settings.draft,description:'Synthetic draft only'}});
 const preview=await call({action:'preview',kind:'settings',id:'settings'});
 assert.equal(preview.body.snapshot.settings.description,'Synthetic draft only');
 const first=await publish('Synthetic prepared service');
 await assertDelivered(first);
 const firstRaw=calls.find(item=>item.method==='POST').body;
 assert.deepEqual(JSON.parse(firstRaw).settings,settingsBefore);
 assert.equal(firstRaw.includes('internalPriceCents'),false);
 assert.equal(firstRaw.includes('424242'),false);
 assert.deepEqual(calls.map(item=>item.method),['POST','GET']);
 verified('Actual Panel baseline is accepted and persisted by the Website; draft settings/private prices stay excluded');

 loseResponse=true;
 const lost=await publish('Prepared version whose response is lost');
 assert.equal(lost.publication.state,'failed');
 const lostRaw=calls.at(-1).body;
 const countBeforeRetry=await receivedCount();
 catalog=await current();
 const service=serviceOf(catalog);
 await call({action:'save-draft',id:service.id,version:service.version,content:{...service.draft,summary:'Newer unsent draft'}});
 const retry=await call({action:'retry-publish',revision:lost.publication.revision});
 assert.equal(retry.status,200);await assertDelivered(retry.body);
 assert.equal(calls.filter(item=>item.method==='POST').at(-1).body,lostRaw);
 assert.equal(calls.filter(item=>item.method==='POST').at(-1).status,200);
 assert.equal(await receivedCount(),countBeforeRetry);
 assert.equal((await call({action:'retry-publish',revision:first.publication.revision})).status,409);
 verified('Response loss retries identical bytes without another receiver revision; stale retry is rejected');

 badReadback=true;
 const corrupt=await call({action:'publish-site'});
 assert.equal(corrupt.status,200);assert.equal(corrupt.body.publication.state,'failed');
 assert.equal(corrupt.body.push.pushed,false);
 badReadback=false;
 const corrected=await call({action:'retry-publish',revision:corrupt.body.publication.revision});
 await assertDelivered(corrected.body);
 enabled=false;
 const disabled=await call({action:'publish-site'});
 assert.equal(disabled.body.publication.state,'failed');
 assert.equal(calls.at(-1).status,503);
 enabled=true;
 await assertDelivered((await call({action:'retry-publish',revision:disabled.body.publication.revision})).body);
 verified('Wrong readback and disabled receiver never become successful publication indicators');

 const created=await call({action:'create',content:{name:'Synthetic special service',slug:'synthetic-special',kind:'custom',priceCents:12000,description:'Synthetic service description',summary:'Synthetic service',seoTitle:'Synthetic service',metaDescription:'Synthetic service description',landingSlug:''}});
 assert.equal(created.status,200);
 let custom=created.body.catalog.services.find(item=>item.id===created.body.id);
 await assertDelivered((await call({action:'publish',id:custom.id,version:custom.version,content:custom.draft})).body);
 custom=(await current()).services.find(item=>item.id===custom.id);
 await assertDelivered((await call({action:'publish',id:custom.id,version:custom.version,content:{...custom.draft,slug:'synthetic-special-renamed'}})).body);
 custom=(await current()).services.find(item=>item.id===custom.id);
 const deleted=await call({action:'delete',id:custom.id,version:custom.version,confirm:custom.draft.name});
 assert.equal(deleted.status,200);await assertDelivered(deleted.body);
 const latestRaw=(await sql.query('select body from panel_catalog_snapshots order by revision desc limit 1'))[0].body;
 assert.equal(JSON.parse(latestRaw).services.some(item=>item.id===custom.id),false);
 verified('Publishing, renaming and deleting a custom service produces a valid new receiver version');

 catalog=await current();
 const references=await call({action:'publish-settings',version:catalog.settings.version,content:{...catalog.settings.draft,logo:'/images/BMW M3.jpg',profileImage:'https://images.example.invalid/car.jpg?key=folder%2Fimage.jpg'}});
 assert.equal(references.status,200);await assertDelivered(references.body);
 const receivedSettings=JSON.parse(calls.filter(item=>item.method==='POST').at(-1).body).settings;
 assert.equal(receivedSettings.logo,'/images/BMW%20M3.jpg');
 assert.equal(receivedSettings.profileImage,'https://images.example.invalid/car.jpg?key=folder%2Fimage.jpg');
 catalog=await current();
 const beforeInvalidPosts=calls.filter(item=>item.method==='POST').length;
 const invalid=await call({action:'publish-settings',version:catalog.settings.version,content:{...catalog.settings.draft,logo:'https://user:password@images.example.invalid/car.jpg'}});
 assert.equal(invalid.status,400);
 assert.match(invalid.body.error,/Logo/);
 const afterInvalid=await current();
 assert.equal(afterInvalid.revision,catalog.revision);
 assert.deepEqual(afterInvalid.settings,catalog.settings);
 assert.equal(calls.filter(item=>item.method==='POST').length,beforeInvalidPosts);
 verified('Ordinary media filenames and escaped query parameters transfer; unsafe references fail before revision/content changes');

 // These values were accepted by the previous editor. Backend regressions also
 // generate their legacy fixture through that actual baseline implementation.
 catalog=await current();
 const repairIds=['basis','premium'].map(id=>catalog.services.find(item=>item.catalogId===id).id);
 for(const id of repairIds)await env.DB.prepare("UPDATE website_services SET published=json_set(published,'$.previewImage',?) WHERE id=?").bind('https://legacy:synthetic@images.example.invalid/old.jpg',id).run();
 catalog=await current();
 assert.equal(catalog.preparation.blocked,true);
 assert.equal(catalog.preparation.issues.length,2);
 for(const id of repairIds){
  const entry=(await current()).services.find(item=>item.id===id);
  assert.equal((await call({action:'save-draft',id,version:entry.version,content:{...entry.draft,previewImage:'/images/repaired-'+entry.catalogId+'.jpg'}})).status,200);
 }
 const unrelated=(await current()).services.find(item=>item.status==='active'&&!repairIds.includes(item.id));
 const unchangedSummary=unrelated.published.summary;
 assert.equal((await call({action:'save-draft',id:unrelated.id,version:unrelated.version,content:{...unrelated.draft,summary:'Unrelated draft must remain private'}})).status,200);
 const beforeRepair=await current(),postsBeforeRepair=calls.filter(item=>item.method==='POST').length;
 const storedBeforeRepair=await receivedCount();
 let entry=beforeRepair.services.find(item=>item.id===repairIds[0]);
 const partial=await call({action:'publish',id:entry.id,version:entry.version,content:entry.draft});
 assert.equal(partial.status,200);assert.equal(partial.body.preparation.blocked,true);
 assert.equal(partial.body.catalog.revision,beforeRepair.revision);
 assert.equal(calls.filter(item=>item.method==='POST').length,postsBeforeRepair);
 assert.equal(await receivedCount(),storedBeforeRepair);
 entry=(await current()).services.find(item=>item.id===repairIds[1]);
 const repaired=await call({action:'publish',id:entry.id,version:entry.version,content:entry.draft});
 assert.equal(repaired.status,200);await assertDelivered(repaired.body);
 assert.equal(repaired.body.catalog.preparation.blocked,false);
 assert.equal(repaired.body.publication.revision,beforeRepair.revision+1);
 assert.equal(await receivedCount(),storedBeforeRepair+1);
 const repairedSnapshot=JSON.parse(calls.filter(item=>item.method==='POST').at(-1).body);
 for(const id of repairIds)assert.match(repairedSnapshot.services.find(item=>item.id===id).previewImage,/^\/images\/repaired-/);
 assert.equal(repairedSnapshot.services.find(item=>item.id===unrelated.id).summary,unchangedSummary);
 verified('Two incompatible legacy entries can be repaired explicitly into one valid transfer without including unrelated drafts');

 console.log(`Verified ${passed} cross-repository integration groups; no server or external request used.`);
}finally{
 globalThis.fetch=originalFetch;
 env.DB.close();
 await pg.close();
}
