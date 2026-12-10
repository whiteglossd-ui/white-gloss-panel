import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {protect,setting} from '../src/worker.mjs';
import {checkMailDelivery} from '../server/mail-delivery-status.mjs';
import {createApplication} from '../server/application.mjs';
import {readConnections,readEmailDeliveries,checkEmailDelivery} from '../server/mcp-delivery.mjs';
import {digest} from '../server/auth.mjs';

async function fixture(t){
 const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:{fetch:async()=>new Response('fixture')},BUCKET:{get:async()=>null}};
 t.after(()=>env.DB.close());await createApplication(env);await setting(env,'resendKey',await protect(env,'synthetic-read-key'));
 return env;
}
const recipient='customer@example.invalid',job={id:'synthetic-job',state:'sent',provider_id:'synthetic-provider-reference'};
const remote=(extra={})=>Response.json({id:job.provider_id,to:[recipient],last_event:'delivered',...extra});

test('delivery read rechecks its caller guard before the external GET and after asynchronous provider reads',async t=>{
 const env=await fixture(t);let calls=0,allowed=false;
 const guard=()=>{assert.ok(allowed,'record no longer visible');};
 t.mock.method(globalThis,'fetch',async()=>{calls++;allowed=false;return remote();});
 await assert.rejects(checkMailDelivery(env,job,recipient,{guard}),/record no longer visible/);assert.equal(calls,0);
 allowed=true;await assert.rejects(checkMailDelivery(env,job,recipient,{guard}),/record no longer visible/);assert.equal(calls,1);
});

async function seed(env,{id='one',wg='WG-000001',state='sent',restriction=null,synthetic=0,trash=false}={}){
 const source={email:recipient},data={source,...(restriction?{recordsRestriction:{status:restriction}}:{}),...(trash?{trash:{deletedAt:'2026-11-16T00:00:00Z'}}:{})};
 await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,wg,'Preise prüfen',JSON.stringify(data),'2026-11-16T00:00:00Z','fixture','fixture',synthetic).run();
 await env.DB.prepare('INSERT INTO jobs(id,order_id,kind,state,provider_id,created_at,updated_at,detail) VALUES(?,?,?,?,?,?,?,?)').bind('job-'+id,id,'website-receipt',state,job.provider_id,'2026-11-16T00:00:00Z','2026-11-16T00:00:00Z','PRIVATE status with Bearer secret').run();
 await env.DB.prepare('INSERT INTO website_receipts(order_id,job_id,recipient,payload,next_attempt_at,created_at) VALUES(?,?,?,?,?,?)').bind(id,'job-'+id,recipient,'PRIVATE sealed access token',Date.now(),Date.now()).run();
 return 'job-'+id;
}
const businessSnapshot=env=>JSON.stringify(['settings','orders','jobs','website_receipts','auth_customer_codes','auth_customer_setup_links','mailbox_accounts','mail_messages','mail_deliveries'].map(table=>[table,env.DB.sql.prepare('SELECT * FROM '+table).all()]));

test('stored connection diagnostics reveal readiness and unknown timestamps without secrets or provider calls',async t=>{
 const env=await fixture(t);t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected provider call');});
 for(const [key,value] of Object.entries({sender:'White Gloss <info@example.invalid>',emailVerified:true,emailCheckedAt:'2026-11-16T00:00:00Z',sendApproved:true,backgroundApproved:false,lastScheduledError:'PRIVATE Bearer othersecret',qontoKey:'PRIVATE financial secret'}))await setting(env,key,value);
 const before=businessSnapshot(env),result=await readConnections(env);
 assert.equal(result.email.firstReceiptConfigured,true);assert.equal(result.customerAccount.setupEmailConfigured,true);assert.equal(result.background.scheduledBusinessMailApproved,false);assert.equal(result.background.firstReceiptRequiresBackgroundApproval,false);
 assert.deepEqual(result.background.issues,['other']);assert.equal(result.email.checkedAt,'2026-11-16T00:00:00.000Z');assert.equal(result.website.checkedAt,null);assert.equal(result.background.lastAttemptFailed,true);assert.equal(result.email.senderDomain,'example.invalid');assert.equal(result.providerReadPerformed,false);
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|synthetic-read-key|othersecret|info@example|qontoKey|payload/);assert.equal(businessSnapshot(env),before);
 await setting(env,'resendKey','unreadable-private-key');const unreadable=await readConnections(env);assert.deepEqual(unreadable.email.credential,{configured:true,decryptable:false});assert.equal(unreadable.email.firstReceiptConfigured,false);
});

test('calendar and WhatsApp readiness stays a secret-free read of stored configuration',async t=>{
 const env=await fixture(t);t.mock.method(globalThis,'fetch',async()=>{throw Error('No provider request allowed');});
 await setting(env,'calendarOAuth',true);await setting(env,'calendarReadApproved',false);await setting(env,'calendarRefreshToken',await protect(env,'PRIVATE refresh token'));
 await env.DB.prepare('INSERT INTO whatsapp_settings(id,phone_number_id,graph_version,access_token,app_secret,verify_token,verified_at,last_error,updated_at) VALUES(1,?,?,?,?,?,?,?,?)').bind('PRIVATE phone','v26.0',await protect(env,'PRIVATE access token'),'PRIVATE app secret','PRIVATE verify token','2026-11-16T00:00:00Z','PRIVATE error','2026-11-16T00:00:00Z').run();
 await env.DB.prepare('INSERT INTO whatsapp_document_sources(synthetic,phone_number_id,sender_phone,enabled,after_rowid,updated_at) VALUES(0,?,?,1,0,?)').bind('PRIVATE phone','PRIVATE sender','2026-11-16T00:00:00Z').run();
 const before=businessSnapshot(env),result=await readConnections(env);
 assert.equal(result.calendar.oauthConnected,true);assert.equal(result.calendar.additionalReadApproved,false);assert.deepEqual(result.calendar.refreshCredential,{configured:true,decryptable:true});assert.equal(result.calendar.additionalSources,0);
 assert.deepEqual(result.whatsapp.credential,{configured:true,decryptable:true});assert.equal(result.whatsapp.automaticReceiptSources,1);assert.equal(result.whatsapp.lastCheckFailed,true);assert.equal(result.whatsapp.reviewMode,false);assert.equal(result.whatsapp.storedVerifiedAt,'2026-11-16T00:00:00.000Z');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE|sender_phone|phone_number_id|app_secret|verify_token|refresh token/);assert.equal(businessSnapshot(env),before);
 await env.DB.prepare('DROP TABLE whatsapp_document_sources').run();await env.DB.prepare('DROP TABLE whatsapp_settings').run();await env.DB.prepare('DROP TABLE calendar_cached_events').run();await env.DB.prepare('DROP TABLE calendar_sources').run();
 const unavailable=await readConnections(env);assert.equal(unavailable.whatsapp.automaticReceiptSources,0);assert.equal(unavailable.calendar.additionalSources,0);assert.equal(unavailable.whatsapp.credential.configured,false);
});

test('delivery list and lookups share strict visibility including linked customer restrictions',async t=>{
 const env=await fixture(t);await seed(env);await seed(env,{id:'blocked',wg:'WG-000002',restriction:'blocked'});await seed(env,{id:'anonymous',wg:'WG-000003',restriction:'anonymized'});await seed(env,{id:'trash',wg:'WG-000004',trash:true});await seed(env,{id:'synthetic',wg:'WG-000005',synthetic:1});await seed(env,{id:'linked',wg:'WG-000006'});
 await env.DB.prepare('INSERT INTO customers(id,data,search,created_at,updated_at) VALUES(?,?,?,?,?)').bind('restricted',JSON.stringify({recordsRestriction:{status:'blocked'}}),'','2026-11-16','2026-11-16').run();await env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id,vehicle_id) VALUES(?,?,NULL)').bind('linked','restricted').run();
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return remote();});
 const before=businessSnapshot(env),list=await readEmailDeliveries(env,{limit:20,offset:0});assert.deepEqual(list.items.map(item=>item.jobId),['job-one']);assert.equal(list.items[0].providerAcceptanceRecorded,true);assert.equal(list.items[0].deliveryStatus,'not_checked');assert.equal(list.items[0].providerCheckAvailable,true);assert.doesNotMatch(JSON.stringify(list),/PRIVATE|synthetic-provider-reference|customer@example/);
 for(const id of ['blocked','anonymous','trash','synthetic','linked','missing']){const check=await checkEmailDelivery(env,'job-'+id);assert.equal(check.code,'not_found');assert.equal(check.providerRequestMade,false);}
 assert.equal(calls,0);assert.equal(businessSnapshot(env),before);
});

test('delivery live check is bound to the immutable recipient and only returns safe evidence without writes',async t=>{
 const env=await fixture(t),id=await seed(env);await env.DB.prepare("UPDATE orders SET version=version+1,data=json_set(data,'$.source.email','changed@example.invalid') WHERE id='one'").run();
 const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({url,options});return remote({subject:'PRIVATE subject',text:'PRIVATE setup token'});});
 const before=businessSnapshot(env),result=await checkEmailDelivery(env,id);
 assert.equal(result.ok,true);assert.equal(result.code,'checked');assert.equal(result.providerStatus,'delivered');assert.equal(result.providerRequestMade,true);assert.equal(result.source,'live-provider-read');assert.match(result.detail,/Mailserver angenommen/);assert.match(result.detail,/Spamordner/);assert.doesNotMatch(JSON.stringify(result),/PRIVATE|customer@example|changed@example|synthetic-read-key|synthetic-provider-reference/);
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.resend.com/emails/'+job.provider_id);assert.equal(calls[0].options.method,'GET');assert.equal(calls[0].options.redirect,'manual');assert.equal(calls[0].options.body,undefined);assert.equal(businessSnapshot(env),before);
});

test('changed or blocked records during a provider read cannot disclose results or enable a retry',async t=>{
 const env=await fixture(t),id=await seed(env);let mode='block';
 t.mock.method(globalThis,'fetch',async()=>{if(mode==='block')await env.DB.prepare("UPDATE orders SET version=version+1,data=json_set(data,'$.recordsRestriction.status','blocked') WHERE id='one'").run();else await env.DB.prepare("UPDATE jobs SET provider_id='other-reference' WHERE id=?").bind(id).run();return remote();});
 const blocked=await checkEmailDelivery(env,id);assert.equal(blocked.code,'record_changed');assert.equal(blocked.providerStatus,undefined);assert.equal(blocked.providerRequestMade,true);
 await env.DB.prepare("UPDATE orders SET version=version+1,data=json_remove(data,'$.recordsRestriction') WHERE id='one'").run();mode='reference';const changed=await checkEmailDelivery(env,id);assert.equal(changed.code,'record_changed');assert.equal(changed.providerStatus,undefined);assert.equal((await env.DB.prepare('SELECT state FROM jobs WHERE id=?').bind(id).first()).state,'sent');
});

test('preflight and provider failures preserve stored state and accurately describe whether a GET was attempted',async t=>{
 const env=await fixture(t),id=await seed(env);let count=0,mode='forbidden';
 t.mock.method(globalThis,'fetch',async()=>{count++;if(mode==='timeout')throw Object.assign(Error('PRIVATE secret'),{name:'TimeoutError'});if(mode==='invalid')return new Response('PRIVATE malformed JSON');if(mode==='mismatch')return remote({id:'foreign-id'});if(mode==='unknown')return remote({last_event:'PRIVATE_EVENT'});return new Response('PRIVATE provider details',{status:403});});
 await setting(env,'resendKey','');const missing=await checkEmailDelivery(env,id);assert.equal(missing.code,'credential_missing');assert.equal(missing.providerRequestMade,false);assert.equal(missing.source,'stored-panel-state');
 await setting(env,'resendKey','PRIVATE malformed cipher');assert.equal((await checkEmailDelivery(env,id)).code,'credential_unreadable');assert.equal(count,0);
 await setting(env,'resendKey',await protect(env,'synthetic-read-key'));
 const before=businessSnapshot(env);for(const [value,code] of [['forbidden','provider_read_forbidden'],['timeout','provider_timeout'],['invalid','invalid_provider_response'],['mismatch','provider_mismatch']]){mode=value;const result=await checkEmailDelivery(env,id);assert.equal(result.code,code);assert.equal(result.providerRequestMade,true);assert.doesNotMatch(JSON.stringify(result),/PRIVATE|synthetic-read-key/);}
 mode='unknown';const unknown=await checkEmailDelivery(env,id);assert.equal(unknown.ok,true);assert.equal(unknown.providerStatus,'unknown');assert.doesNotMatch(JSON.stringify(unknown),/PRIVATE_EVENT/);assert.equal(businessSnapshot(env),before);
});

test('provider read errors use safe typed codes without raw provider bodies or credentials',async t=>{
 const env=await fixture(t);let status=403;t.mock.method(globalThis,'fetch',async()=>new Response('PRIVATE Bearer synthetic-read-key',{status}));
 for(const [value,code] of [[401,'provider_read_forbidden'],[403,'provider_read_forbidden'],[404,'provider_not_found'],[429,'provider_rate_limited'],[500,'provider_unavailable']]){
  status=value;await assert.rejects(checkMailDelivery(env,job,recipient),error=>{assert.equal(error.code,code);assert.doesNotMatch(error.message,/PRIVATE|synthetic-read-key/);return true;});
 }
});

test('mailbox configuration exposes only credential state and stored dates, never account or error contents',async t=>{
 const env=await fixture(t),sealed=await protect(env,'PRIVATE mailbox password');
 await env.DB.prepare('INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,sync_approved,imap_verified_at,smtp_verified_at,last_sync_at,last_sync_error,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(1,'private@example.invalid','PRIVATE Name','imap.private.invalid',993,1,'smtp.private.invalid',587,0,'PRIVATE username',sealed,1,'2026-11-16T00:00:00Z',null,'PRIVATE invalid timestamp','PRIVATE connection detail','2026-11-16T00:00:00Z').run();
 const before=businessSnapshot(env),data=await readConnections(env);assert.equal(data.mailboxes.length,1);const box=data.mailboxes[0];assert.deepEqual(box.password,{configured:true,decryptable:true});assert.equal(box.imapTls,'implicit');assert.equal(box.smtpTls,'starttls-required');assert.equal(box.syncApproved,true);assert.equal(box.lastSyncFailed,true);assert.equal(box.lastSyncAt,null);assert.equal(box.smtpVerifiedAt,null);assert.doesNotMatch(JSON.stringify(data),/PRIVATE|private@example|private.invalid/);assert.ok(!JSON.stringify(data).includes(sealed));assert.equal(businessSnapshot(env),before);
});

test('an unavailable mailbox schema is explicit and does not prevent other connection diagnostics',async t=>{
 const env=await fixture(t);env.DB.sql.exec('DROP TABLE mailbox_accounts');const changes=env.DB.sql.prepare('SELECT total_changes() n').get().n;
 const result=await readConnections(env);assert.equal(result.mailboxCoverage.available,false);assert.deepEqual(result.mailboxes,[]);assert.equal(result.email.credential.configured,true);assert.equal(env.DB.sql.prepare('SELECT total_changes() n').get().n,changes);assert.equal(env.DB.sql.prepare("SELECT 1 FROM sqlite_master WHERE name='mailbox_accounts'").get(),undefined);
});

test('mailjob pages have deterministic continuation, filter by WG and never include non-mail work',async t=>{
 const env=await fixture(t);await seed(env,{id:'a'});await seed(env,{id:'b',wg:'WG-000002',state:'queued'});await seed(env,{id:'c',wg:'WG-000003',state:'unknown'});
 await env.DB.prepare('INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at) VALUES(?,?,?,?,?,?)').bind('calendar','a','calendar','pending','2026-11-16T00:00:00Z','2026-11-16T00:00:00Z').run();
 const seen=[];let offset=0;do{const page=await readEmailDeliveries(env,{limit:1,offset});assert.equal(page.items.length,1);seen.push(page.items[0].jobId);offset=page.nextOffset;}while(offset!==null);assert.deepEqual(seen,['job-a','job-b','job-c']);
 const filtered=await readEmailDeliveries(env,{wg:'WG-000002'});assert.equal(filtered.items.length,1);assert.equal(filtered.items[0].providerCheckAvailable,false);assert.equal(filtered.items[0].providerAcceptanceRecorded,false);assert.equal(filtered.coverage,'order-mail-jobs');
});

test('visibility changes before dispatch or while parsing the provider body suppress the result',async t=>{
 const env=await fixture(t),id=await seed(env);let calls=0;
 const block=()=>env.DB.sql.prepare("UPDATE orders SET version=version+1,data=json_set(data,'$.recordsRestriction.status','blocked') WHERE id='one'").run();
 t.mock.method(globalThis,'fetch',async()=>{calls++;const response=remote(),read=response.json.bind(response);response.json=async()=>{const body=await read();block();return body;};return response;});
 const pending=checkEmailDelivery(env,id);block();const beforeRequest=await pending;assert.equal(beforeRequest.code,'record_changed');assert.equal(beforeRequest.providerRequestMade,false);assert.equal(calls,0);
 await env.DB.prepare("UPDATE orders SET version=version+1,data=json_remove(data,'$.recordsRestriction') WHERE id='one'").run();
 const duringBody=await checkEmailDelivery(env,id);assert.equal(duringBody.code,'record_changed');assert.equal(duringBody.providerStatus,undefined);assert.equal(duringBody.providerRequestMade,true);assert.equal(calls,1);
});
