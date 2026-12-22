import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect,importWebsite} from '../src/worker.mjs';
import {deliverWebsiteReceipts} from '../server/website-receipts.mjs';

const origin='https://panel.example.invalid',secret='synthetic-hub-secret-with-at-least-32-characters';
const inquiry=(id=81,changes={})=>({id,intake_version:1,customer_name:'Synthetic request',phone:'',email:'request@example.invalid',vehicle:'Testmarke Modell',vehicle_make:'Testmarke',vehicle_model:'Modell',package_id:'rundum-service',class_id:'',extra_ids:[],city_slug:'',note:'Lackschaden prüfen. '+ 'ä'.repeat(1900),total_cents:0,pickup_cents:0,preferred_date:'2027-01-20',preferred_slot:'',address:'',review_email_consent:false,request_kind:'rundum-service',requested_services:['Smart Repair','Felgenreparatur'],pickup_requested:true,...changes});
async function fixture(t){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 const app=await createApplication(env);t.after(()=>env.DB.close());
 await setting(env,'numberAudit',true);await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);await setting(env,'websiteBaseline',{maxId:0});
 await setting(env,'resendKey',await protect(env,'synthetic-provider-key'));await setting(env,'emailVerified',true);await setting(env,'sendApproved',true);await setting(env,'sender','synthetic@example.invalid');
 const send=(data,authorization=secret)=>app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+authorization},body:JSON.stringify({inquiry:data})}));
 return {env,app,send};
}
test('server-only intake persists every Rundum field and one combined receipt across concurrent replays',async t=>{
 const {env,send}=await fixture(t),mails=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');mails.push({body:JSON.parse(options.body),key:options.headers['Idempotency-Key']});return Response.json({id:'synthetic-receipt'});});
 const [first,again]=await Promise.all([send(inquiry()),send(inquiry())]);
 assert.equal(first.status,200);assert.equal(again.status,200);const a=await first.json(),b=await again.json();assert.equal(a.saved,true);assert.equal(a.reference,b.reference);
 // Either caller may own delivery. The other returns its truthful snapshot
 // while that lease is active; final acceptance is verified below.
 assert.ok([a.emailStatus,b.emailStatus].every(status=>['unknown','accepted'].includes(status)));
 assert.ok([a.emailStatus,b.emailStatus].includes('accepted'));
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM customers').first()).n,1);
 const order=JSON.parse((await env.DB.prepare('SELECT data FROM orders').first()).data);
 assert.equal(order.source.requestKind,'rundum-service');assert.deepEqual(order.source.requestedServices,['Smart Repair','Felgenreparatur']);assert.equal(order.source.pickupRequested,true);assert.equal(order.source.vehicleMake,'Testmarke');assert.equal(order.source.note,inquiry().note);assert.equal(order.source.desiredDate,'2027-01-20');
 assert.equal(mails.length,1);assert.match(mails[0].body.text,/Anfrage/);assert.match(mails[0].body.text,/nicht.*(?:Auftrag|Termin)|keine.*(?:Auftrag|Termin)/i);assert.doesNotMatch(mails[0].body.text,/Passwort: /);assert.match(mails[0].body.text,/#setup=[a-f0-9]{64}/,'B-1: nur 24-Stunden-Einladungslink');assert.equal(mails[0].body.attachments,undefined);
 const conflict=await send(inquiry(81,{note:'Andere Anfrage'}));assert.equal(conflict.status,409);assert.equal(mails.length,1);
 assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'sent');
});
test('untrusted, malformed and browser-origin intake cannot create orders or expose customer access',async t=>{
 const {env,app,send}=await fixture(t);
 assert.equal((await send(inquiry(),'wrong-secret')).status,401);
 assert.equal((await app.fetch(new Request(origin+'/api/website/intake'))).status,405);
 assert.equal((await send(inquiry(81,{intake_version:0}))).status,400);
 assert.equal((await send(inquiry(81,{requested_services:['invented']}))).status,400);
 assert.equal((await send(inquiry(81,{email:'not-an-email'}))).status,400);
 assert.equal((await app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{origin,authorization:'Bearer '+secret,'content-type':'application/json'},body:JSON.stringify({inquiry:inquiry()})}))).status,403);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,0);
});
test('email outage preserves saved intake and retries the same encrypted payload and provider key safely',async t=>{
 const {env,send}=await fixture(t),attempts=[];let fail=true;
 t.mock.method(globalThis,'fetch',async(_url,options)=>{attempts.push({key:options.headers['Idempotency-Key'],body:options.body});if(fail)throw Error('synthetic network timeout');return Response.json({id:'synthetic-recovered'});});
 const response=await send(inquiry());assert.equal(response.status,200);const result=await response.json();assert.equal(result.saved,true);assert.equal(result.emailStatus,'unknown');
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 const stored=await env.DB.prepare('SELECT payload FROM website_receipts').first();assert.doesNotMatch(stored.payload,/#setup=/);
 fail=false;await deliverWebsiteReceipts(env,Date.now()+120000);
 assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
 assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'sent');
 await send(inquiry());assert.equal(attempts.length,2);
});
test('unknown provider outcomes cannot be retried after the safe idempotency window',async t=>{
 const {env,send}=await fixture(t);let count=0;
 t.mock.method(globalThis,'fetch',async()=>{count++;throw Error('synthetic outage');});
 await send(inquiry());await deliverWebsiteReceipts(env,Date.now()+24*3600000);
 assert.equal(count,1);assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'unknown');
});
test('fallback import queues only marked new requests and reuses receipt on a later immediate replay',async t=>{
 const {env,send}=await fixture(t),mails=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url==='https://white-gloss.de/api/hub')return Response.json({inquiries:[inquiry(),inquiry(82,{intake_version:undefined,email:'legacy@example.invalid'})]});
  mails.push(JSON.parse(options.body));return Response.json({id:'synthetic-receipt'});
 });
 assert.equal((await importWebsite(env)).created,2);await deliverWebsiteReceipts(env);assert.equal(mails.length,1);
 assert.equal((await send(inquiry())).status,200);assert.equal(mails.length,1);
});

test('normal booking and generic service inquiries retain complete long notes and use the same receipt path',async t=>{
 const {env,send}=await fixture(t),sent=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'synthetic-'+sent.length});});
 const normal=inquiry(91,{request_kind:'booking',package_id:'premium',note:'A'.repeat(2000)+'\nAbholung auf Anfrage – Preis nicht im gespeicherten Gesamtbetrag.',requested_services:[],total_cents:34900});
 const service=inquiry(92,{request_kind:'service-inquiry',package_id:'service-inquiry',email:'generic@example.invalid',note:'Anfrage zur Lackkorrektur\n'+'B'.repeat(2000),requested_services:[],pickup_requested:false});
 assert.equal((await send(normal)).status,200);assert.equal((await send(service)).status,200);
 const rows=(await env.DB.prepare('SELECT data FROM orders ORDER BY website_id').all()).results.map(row=>JSON.parse(row.data));assert.equal(rows[0].source.note,normal.note);assert.equal(rows[1].source.note,service.note);assert.equal(sent.length,2);
});
test('paginated recovery imports older pending rows beyond forty and respects historical email boundary',async t=>{
 const {env}=await fixture(t),cursors=[];await setting(env,'websiteBaseline',{maxId:1000});
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const data=JSON.parse(options.body);cursors.push(data.afterId);
  if(data.afterId===0)return Response.json({inquiries:Array.from({length:40},(_,i)=>inquiry(100+i)),nextAfterId:139});
  return Response.json({inquiries:[inquiry(140)]});
 });
 const result=await importWebsite(env);assert.equal(result.created,41);assert.deepEqual(cursors,[0,139]);assert.equal((await env.DB.prepare('SELECT count(*) n FROM website_receipts').first()).n,41);
});

test('existing password accounts receive the normal login link without credential mutation or duplicate customer',async t=>{
 const {env,send}=await fixture(t),sent=[];
 await env.DB.prepare('INSERT INTO auth_customer_credentials VALUES(?,?,?,?,?)').bind('request@example.invalid','synthetic-salt','synthetic-derived','existing-revision',1).run();
 t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'synthetic-existing-'+sent.length});});
 assert.equal((await send(inquiry())).status,200);assert.equal((await send(inquiry(82))).status,200);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM customers').first()).n,1);
 assert.equal((await env.DB.prepare('SELECT revision FROM auth_customer_credentials').first()).revision,'existing-revision');
 assert.equal(sent.length,2);for(const mail of sent){assert.match(mail.text,/https:\/\/panel.example.invalid\/auth\/customer/);assert.doesNotMatch(mail.text,/#setup=|Passwort: /);}
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_setup_links').first()).n,0);
});
test('provider rejection is saved separately and the authenticated operator can safely retry after correction',async t=>{
 const {env,app,send}=await fixture(t);let rejected=true,count=0;
 t.mock.method(globalThis,'fetch',async()=>{count++;return rejected?Response.json({error:'synthetic rejection'},{status:401}):Response.json({id:'synthetic-accepted'});});
 const first=await send(inquiry());assert.equal((await first.json()).emailStatus,'failed');assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 const job=await env.DB.prepare("SELECT id FROM jobs WHERE kind='website-receipt'").first(),retryBody=JSON.stringify({id:job.id});
 assert.equal((await app.fetch(new Request(origin+'/api/system/website-receipt/retry',{method:'POST',headers:{origin,'content-type':'application/json'},body:retryBody}))).status,401);
 const raw='a'.repeat(64),now=Date.now();await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'owner@example.invalid',now+86400000,now).run();
 rejected=false;const retried=await app.fetch(new Request(origin+'/api/system/website-receipt/retry',{method:'POST',headers:{origin,'content-type':'application/json',cookie:'__Host-wg-session='+raw},body:retryBody}));
 assert.equal(retried.status,200);assert.equal((await retried.json()).emailStatus,'accepted');assert.equal(count,2);
 const replay=await app.fetch(new Request(origin+'/api/system/website-receipt/retry',{method:'POST',headers:{origin,'content-type':'application/json',cookie:'__Host-wg-session='+raw},body:retryBody}));assert.equal(replay.status,409);assert.equal(count,2);
});

test('malformed successful provider replies remain unknown and retry only the identical provider request',async t=>{
 const {env,send}=await fixture(t),attempts=[];let malformed=true;
 t.mock.method(globalThis,'fetch',async(_url,options)=>{attempts.push({key:options.headers['Idempotency-Key'],body:options.body});return malformed?Response.json({status:'accepted-without-reference'}):Response.json({id:'synthetic-reconciled'});});
 const result=await (await send(inquiry())).json();assert.equal(result.saved,true);assert.equal(result.emailStatus,'unknown');
 let job=await env.DB.prepare("SELECT state,detail FROM jobs WHERE kind='website-receipt'").first();assert.equal(job.state,'unknown');assert.doesNotMatch(job.detail,/nicht angenommen/);
 malformed=false;await deliverWebsiteReceipts(env,Date.now()+120000);assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);job=await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first();assert.equal(job.state,'sent');
});

test('recipient reassignment during awaited receipt preparation cannot send to the stale email',async t=>{
 const {env,send}=await fixture(t);let sent=0,changed=false;
 t.mock.method(globalThis,'fetch',async()=>{sent++;return Response.json({id:'must-not-send'});});
 const originalPrepare=env.DB.prepare.bind(env.DB);
 t.mock.method(env.DB,'prepare',query=>{
  const statement=originalPrepare(query);
  if(query.startsWith('UPDATE website_receipts SET payload=')){
   const run=statement.run.bind(statement);
   const reassign=()=>{const row=env.DB.sql.prepare('SELECT id,data,version FROM orders').get(),order=JSON.parse(row.data);order.source.email='reassigned@example.invalid';env.DB.sql.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').run(JSON.stringify(order),row.id);changed=true;};
   statement.run=async()=>{const result=await run();reassign();return result;};
   // The payload is now stored inside the credential transaction (batch uses _run).
   const runInBatch=statement._run.bind(statement);statement._run=()=>{const result=runInBatch();reassign();return result;};
  }
  return statement;
 });
 const response=await send(inquiry());assert.equal(response.status,200);const result=await response.json();assert.equal(result.saved,true);assert.equal(result.emailStatus,'failed');assert.equal(changed,true);assert.equal(sent,0);
 assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'failed');assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
});

test('a crash between saved intake and receipt queue is recovered once without another order',async t=>{
 const {env,send}=await fixture(t);let blocked=true,sent=0;
 t.mock.method(globalThis,'fetch',async()=>{sent++;return Response.json({id:'synthetic-gap-recovery'});});
 const originalPrepare=env.DB.prepare.bind(env.DB);
 t.mock.method(env.DB,'prepare',query=>{
  const statement=originalPrepare(query);
  if(query.startsWith('INSERT OR IGNORE INTO website_receipts(')){const run=statement._run;statement._run=()=>{if(blocked)throw Error('synthetic queue storage interruption');return run();};}
  return statement;
 });
 const result=await (await send(inquiry())).json();assert.equal(result.saved,true);assert.equal(result.emailStatus,'failed');assert.equal(sent,0);assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 blocked=false;await deliverWebsiteReceipts(env);await deliverWebsiteReceipts(env);assert.equal(sent,1);assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);assert.equal((await env.DB.prepare('SELECT count(*) n FROM website_receipts').first()).n,1);
});

test('restricted retained requests cannot starve later eligible receipt recovery',async t=>{
 const {env}=await fixture(t);let sent=0;
 const {createOrder}=await import('../src/worker.mjs'),{normalizeSource}=await import('../src/domain.mjs');
 for(let id=1;id<=40;id++)await createOrder(env,normalizeSource(inquiry(id)),false,{prepare:order=>({...order,recordsRestriction:{status:'blocked'}})});
 const active=await createOrder(env,normalizeSource(inquiry(41)));
 t.mock.method(globalThis,'fetch',async()=>{sent++;return Response.json({id:'synthetic-active-recovered'});});
 await deliverWebsiteReceipts(env);assert.equal(sent,1);assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,41);assert.equal((await env.DB.prepare('SELECT count(*) n FROM website_receipts').first()).n,1);assert.equal((await env.DB.prepare('SELECT order_id FROM website_receipts').first()).order_id,active.id);
});

test('a concurrent replay reports pending provider work honestly without sending another receipt',{timeout:5000},async t=>{
 const {env,send}=await fixture(t),mails=[];
 let providerStarted,releaseProvider;
 const started=new Promise(resolve=>{providerStarted=resolve;}),held=new Promise(resolve=>{releaseProvider=resolve;});
 // Release even after an assertion fails, so the original request cannot leak
 // work into the next test or outlive the isolated database.
 t.after(()=>releaseProvider());
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  mails.push({body:options.body,key:options.headers['Idempotency-Key']});providerStarted();await held;
  return Response.json({id:'synthetic-held-receipt'});
 });
 const original=send(inquiry());await started;
 const replay=await send(inquiry()),pending=await replay.json();
 assert.equal(replay.status,200);assert.equal(pending.saved,true);assert.equal(pending.emailStatus,'unknown');
 assert.equal(mails.length,1);assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,1);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM customers').first()).n,1);
 assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'pending');
 releaseProvider();const result=await (await original).json();
 assert.equal(result.saved,true);assert.equal(result.reference,pending.reference);assert.equal(result.emailStatus,'accepted');
 assert.equal(mails.length,1);assert.equal((await env.DB.prepare("SELECT state FROM jobs WHERE kind='website-receipt'").first()).state,'sent');
 const completed=await (await send(inquiry())).json();assert.equal(completed.emailStatus,'accepted');assert.equal(mails.length,1);
});

// B-1 (Lars 22.12.2026): kein Passwort per Mail. Der Einladungslink und seine Mail werden gemeinsam gespeichert.
test('the invite link and its mail are stored together, so a failed save never loses the link (B-1)',async t=>{
 const {env,send}=await fixture(t),sent=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{sent.push(JSON.parse(options.body));return Response.json({id:'synthetic-atomic-'+sent.length});});
 const prepare=env.DB.prepare.bind(env.DB);let block=true;
 env.DB.prepare=query=>{const statement=prepare(query);if(block&&query.startsWith('UPDATE website_receipts SET payload=?')){statement._run=()=>{block=false;throw Error('synthetic payload write failure');};}return statement;};
 assert.equal((await send(inquiry())).status,200);assert.equal(sent.length,0);
 assert.equal((await prepare('SELECT count(*) n FROM auth_customer_setup_links').first()).n,0,'no link without its stored mail');
 assert.equal((await prepare('SELECT count(*) n FROM auth_customer_credentials').first()).n,0,'never an account in advance');
 env.DB.prepare=prepare;await deliverWebsiteReceipts(env,Date.now()+120000);
 assert.equal(sent.length,1);assert.doesNotMatch(sent[0].text,/Passwort: /);
 const link=/https:\/\/\S+#setup=([a-f0-9]{64})/.exec(sent[0].text);assert.ok(link,'retry still carries the invite link');
 assert.equal((await prepare('SELECT count(*) n FROM auth_customer_credentials').first()).n,0,'the account appears only when the customer sets a password');
 const {customerAuth}=await import('../server/customer-auth.mjs');
 const grant=await customerAuth(env,new Request(origin+'/auth/customer/link',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({token:link[1]})}));
 assert.equal(grant.status,200);
});

test('incremental website poll recovers a preflight row and performs no writes while idle',async t=>{
  const {env}=await fixture(t),cursors=[];
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    const data=JSON.parse(options.body);cursors.push(data.afterId);
    return Response.json({inquiries:data.afterId<81?[inquiry(81)]:[]});
  });
  await importWebsite(env,{preflight:true});
  assert.equal((await importWebsite(env,{recentOnly:true})).created,1);
  const runs=await env.DB.prepare('SELECT count(*) AS n FROM website_import_runs').first();
  assert.equal((await importWebsite(env,{recentOnly:true})).created,0);
  assert.deepEqual(await env.DB.prepare('SELECT count(*) AS n FROM website_import_runs').first(),runs);
  assert.equal(cursors.at(-1),81);
});

test('Betreiber erhält die vollständige Anfrage separat mit sicherem Wiederholungsversuch',async t=>{
  const {env,send}=await fixture(t);
  const {deliverInquiryNotifications,inquiryRecipient}=await import('../server/inquiry-notification.mjs');
  assert.equal(inquiryRecipient({},'https://panel.white-gloss.de'),'anfrage@white-gloss.de');
  const recipient='disposition@example.invalid',calls=[];
  await setting(env,'inquiryRecipient',recipient);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/api/hub'))return Response.json({photos:[{mime:'image/jpeg'}]});
    const body=JSON.parse(options.body),key=options.headers['Idempotency-Key'];
    calls.push({body,key});
    if(body.to.includes(recipient)&&calls.filter(c=>c.body.to.includes(recipient)).length===1)return new Response('',{status:503});
    return Response.json({id:'synthetic-mail'});
  });
  const input=inquiry(671,{preferred_slot:'09:00 – 11:00'});
  const response=await send(input);assert.equal(response.status,200);
  assert.equal((await response.json()).emailStatus,'accepted');
  const job=await env.DB.prepare("SELECT * FROM jobs WHERE kind='inquiry-owner'").first();
  assert.equal(job.state,'unknown');assert.ok(job.detail.includes(recipient));
  await deliverInquiryNotifications(env,job.order_id,Date.now()+65000);
  await send(input);
  const owner=calls.filter(c=>c.body.to.includes(recipient));
  assert.equal(owner.length,2);assert.deepEqual(owner[0],owner[1]);
  assert.match(owner[0].body.subject,/Neue Anfrage WG-\d+ – Synthetic request/);
  assert.ok(!owner[0].body.text.includes('09:00'));
  for(const field of [input.note,'20.01.2027','Buchungsfotos: 1',origin+'/#auftrag='+job.order_id])assert.ok(owner[0].body.text.includes(field),field);
  assert.equal((await env.DB.prepare('SELECT state FROM jobs WHERE id=?').bind(job.id).first()).state,'sent');
});
