import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {publicWebsiteSnapshot} from '../src/website-catalog.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',secret='synthetic-catalog-key-at-least-32-characters';
const endpoint='https://white-gloss.de/api/panel-catalog',protocol='white-gloss-catalog/v1';
const sha=value=>createHash('sha256').update(value).digest('hex');
async function fixture(t){
 const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('fixture')}};
 const app=await createApplication(env),raw='c'.repeat(64),calls=[];
 t.after(()=>env.DB.close());
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();
 await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);
 let remote=null,behavior='ok',gate=null;
 t.mock.method(globalThis,'fetch',async(url,options={})=>{
  assert.equal(url,endpoint);assert.equal(options.headers.Authorization,'Bearer '+secret);
  calls.push({method:options.method??'GET',body:options.body??null});
  if(options.method==='POST'){
   assert.equal(options.headers['X-White-Gloss-Snapshot'],createHmac('sha256',secret).update(options.body).digest('hex'));
   const snapshot=JSON.parse(options.body);
   remote={ok:true,protocol,ready:true,status:'ready',revision:snapshot.revision,hash:sha(options.body),publishedAt:snapshot.publishedAt,active:false};
   if(gate)await gate;
   if(behavior==='lost-response')throw Error('synthetic response lost after receiver saved');
   if(behavior==='404')return new Response('missing',{status:404});
   if(behavior==='html')return new Response('<html>not a receipt</html>',{headers:{'Content-Type':'text/html'}});
   if(behavior==='wrong-post-hash')return Response.json({...remote,hash:'0'.repeat(64)});
   if(behavior==='wrong-post-revision')return Response.json({...remote,revision:remote.revision+1});
   if(behavior==='wrong-protocol')return Response.json({...remote,protocol:'unrelated/v1'});
   if(behavior==='unexpected-active')return Response.json({...remote,active:true});
  }
  const stage=options.method==='POST'?'post':'get';
  if(behavior===stage+'-missing-ready'){const receipt={...remote};delete receipt.ready;return Response.json(receipt);}
  if(behavior===stage+'-not-ready')return Response.json({...remote,ready:false});
  if(behavior===stage+'-wrong-status')return Response.json({...remote,status:'disabled'});
  if(behavior==='wrong-readback'&&options.method!=='POST')return Response.json({...remote,revision:remote.revision+1});
  return Response.json(remote);
 });
 const call=async(input,path='website-catalog')=>{
  const response=await app.fetch(new Request(origin+'/api/'+path,{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  return {status:response.status,body:await response.json()};
 };
 const publish=async()=>{
  const catalog=(await call()).body,service=catalog.services.find(item=>item.catalogId==='basis');
  return call({action:'publish',id:service.id,version:service.version,content:{...service.draft,summary:'Prepared synthetic service',internalPriceCents:424242}});
 };
 return {env,call,publish,calls,setBehavior:value=>{behavior=value;},hold:promise=>{gate=promise;}};
}
test('catalog starts without a claimed publication or receiver request',async t=>{
 const f=await fixture(t),catalog=(await f.call()).body;
 assert.deepEqual(catalog.publication,{revision:0,hash:null,state:'unpublished',active:false,detail:'Noch keine Fassung zur Übertragung vorbereitet.',attemptedAt:null});
 assert.equal(f.calls.length,0);
 assert.equal((await f.call({action:'retry-publish',revision:0})).status,409);
});
test('publication validates a signed transfer and readback but never claims public activation',async t=>{
 const f=await fixture(t),result=await f.publish();
 assert.equal(result.status,200);assert.equal(result.body.push.pushed,true);
 assert.equal(result.body.publication.state,'delivered');assert.equal(result.body.publication.active,false);
 assert.match(result.body.message,/noch nicht.*aktiviert/i);assert.doesNotMatch(result.body.message,/Leistung veröffentlicht/);
 assert.deepEqual(f.calls.map(call=>call.method),['POST','GET']);
 const raw=f.calls[0].body,snapshot=JSON.parse(raw);
 assert.equal(result.body.publication.hash,sha(raw));assert.equal(snapshot.preview,false);
 assert.equal(raw.includes('internalPriceCents'),false);assert.equal(raw.includes('424242'),false);
 assert.deepEqual(await publicWebsiteSnapshot(f.env),snapshot);
 const stored=await f.env.DB.prepare('SELECT payload,snapshot_hash,published_at FROM website_publications WHERE revision=?').bind(snapshot.revision).first();
 assert.equal(stored.payload,raw);assert.equal(stored.snapshot_hash,sha(raw));assert.equal(stored.published_at,snapshot.publishedAt);
});
test('malformed success receipts and mismatched public readback remain failed transfers',async t=>{
 for(const behavior of ['404','html','wrong-post-hash','wrong-post-revision','wrong-protocol','unexpected-active','wrong-readback','post-missing-ready','post-not-ready','post-wrong-status','get-missing-ready','get-not-ready','get-wrong-status']){
  await t.test(behavior,async t=>{
   const f=await fixture(t);f.setBehavior(behavior);const result=await f.publish();
   assert.equal(result.status,200);assert.equal(result.body.push.pushed,false);
   assert.equal(result.body.publication.state,'failed');assert.equal(result.body.publication.active,false);
   assert.equal((await f.call()).body.publication.state,'failed');
   assert.doesNotMatch(result.body.message,/Leistung veröffentlicht|Fassung übernommen/);
  });
 }
});
test('retry after lost response preserves exact body, revision and publication time across later edits',async t=>{
 const f=await fixture(t);f.setBehavior('lost-response');const first=await f.publish();
 const publication=first.body.publication,raw=f.calls[0].body;
 let catalog=(await f.call()).body,service=catalog.services.find(item=>item.catalogId==='basis');
 await f.call({action:'save-draft',id:service.id,version:service.version,content:{...service.draft,summary:'This draft must not leak into retry'}});
 await f.call({version:0,prices:{ozon:8900}},'service-prices');
 f.setBehavior('ok');const retried=await f.call({action:'retry-publish',revision:publication.revision});
 assert.equal(retried.status,200);assert.equal(retried.body.publication.state,'delivered');
 assert.equal(retried.body.publication.revision,publication.revision);assert.equal(retried.body.publication.hash,publication.hash);
 assert.equal(f.calls.filter(call=>call.method==='POST').length,2);
 assert.equal(f.calls.filter(call=>call.method==='POST')[1].body,raw);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM website_publications').first()).n,1);
 assert.deepEqual(await publicWebsiteSnapshot(f.env),JSON.parse(raw));
});
test('an old device cannot retry a superseded publication and delivered retry does not send twice',async t=>{
 const f=await fixture(t),first=await f.publish(),second=await f.call({action:'publish-site'});
 const before=f.calls.length;
 assert.equal((await f.call({action:'retry-publish',revision:first.body.publication.revision})).status,409);
 const replay=await f.call({action:'retry-publish',revision:second.body.publication.revision});
 assert.equal(replay.status,200);assert.equal(replay.body.publication.state,'delivered');assert.equal(f.calls.length,before);
});
test('concurrent retry reports pending work while one immutable delivery is in progress',async t=>{
 const f=await fixture(t);f.setBehavior('404');const failed=await f.publish(),revision=failed.body.publication.revision;
 f.setBehavior('ok');let release;const hold=new Promise(resolve=>{release=resolve;});t.after(()=>release());f.hold(hold);
 const first=f.call({action:'retry-publish',revision});
 try{
  for(let attempts=0;attempts<200&&f.calls.filter(call=>call.method==='POST').length<2;attempts++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(f.calls.filter(call=>call.method==='POST').length,2);
  const during=await f.call({action:'retry-publish',revision});
  assert.equal(during.status,200);assert.equal(during.body.publication.state,'pending');
  assert.equal(f.calls.filter(call=>call.method==='POST').length,2);
 }finally{release();await first;}
 assert.equal((await first).body.publication.state,'delivered');
});
test('outbox storage failure rolls back the prepared content and the catalog revision together',async t=>{
 const f=await fixture(t),before=(await f.call()).body,service=before.services.find(item=>item.catalogId==='basis');
 const prepare=f.env.DB.prepare.bind(f.env.DB);
 t.mock.method(f.env.DB,'prepare',query=>{
  const statement=prepare(query);
  if(query.startsWith('INSERT INTO website_publications'))statement._run=()=>{throw Error('synthetic outbox storage failure');};
  return statement;
 });
 const failed=await f.call({action:'publish',id:service.id,version:service.version,content:{...service.draft,summary:'Should roll back'}});
 assert.equal(failed.status,500);const after=(await f.call()).body;
 assert.equal(after.revision,before.revision);assert.deepEqual(after.services.find(item=>item.id===service.id),service);
 assert.equal(f.calls.length,0);
});
test('stored snapshot bytes, identity, timestamp and digest cannot be rewritten',async t=>{
 const f=await fixture(t),result=await f.publish(),revision=result.body.publication.revision;
 for(const [column,value] of [['payload','{}'],['request_id','replacement'],['published_at','2099-01-01T00:00:00.000Z'],['snapshot_hash','0'.repeat(64)]]){
  assert.throws(()=>f.env.DB.sql.prepare(`UPDATE website_publications SET ${column}=? WHERE revision=?`).run(value,revision),/unveränderlich/);
 }
 assert.equal((await f.call()).body.publication.hash,sha(f.calls[0].body));
});
test('a crash before hash persistence leaves a pending snapshot that retry sends byte for byte',async t=>{
 const f=await fixture(t),prepare=f.env.DB.prepare.bind(f.env.DB);let crash=true;
 t.mock.method(f.env.DB,'prepare',query=>{
  const statement=prepare(query);
  if(query.startsWith('UPDATE website_publications SET snapshot_hash=')){
   const run=statement.run.bind(statement);
   statement.run=async()=>{if(crash){crash=false;throw Error('synthetic crash before hash storage');}return run();};
  }
  return statement;
 });
 const first=await f.publish();assert.equal(first.status,500);assert.equal(f.calls.length,0);
 const frozen=await f.env.DB.prepare('SELECT revision,payload,snapshot_hash,state FROM website_publications').first();
 assert.equal(frozen.snapshot_hash,null);assert.equal(frozen.state,'pending');
 const current=(await f.call()).body.publication;
 assert.equal(current.revision,frozen.revision);assert.equal(current.hash,null);assert.equal(current.state,'pending');
 const retried=await f.call({action:'retry-publish',revision:frozen.revision});
 assert.equal(retried.status,200);assert.equal(retried.body.publication.state,'delivered');
 assert.equal(retried.body.publication.revision,frozen.revision);assert.equal(retried.body.publication.hash,sha(frozen.payload));
 assert.equal(f.calls[0].body,frozen.payload);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM website_publications').first()).n,1);
});
