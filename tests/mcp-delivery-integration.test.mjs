// Real application, persisted OAuth grants and SQLite. No HTTP server or real provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {fixture as oauthFixture,origin,verifier} from './mcp-fixture.mjs';

const secret='synthetic-resend-secret-never-export';
const privateRecipient='private-delivery-recipient@example.invalid';
const markers=[secret,privateRecipient,'PRIVATE-MAIL-BODY','PRIVATE-STORED-DETAIL','PRIVATE-SETUP-TOKEN','PRIVATE-ERROR-TEXT','PRIVATE-OTHER-SETTING'];
const assertRedacted=value=>{const raw=JSON.stringify(value);for(const marker of markers)assert.ok(!raw.includes(marker),'diagnostics must not expose private fixture values');};

async function fixture(t){
 const base=await oauthFixture(t),{env}=base;
 Object.assign(env,{BUCKET:{get:async()=>{throw Error('Diagnostic must not read customer files');}},ASSETS:{fetch:async()=>new Response('asset')}});
 const app=await createApplication(env),ownerSession=randomBytes(32).toString('hex');
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(ownerSession),'owner@example.test',Date.now()+3600000,Date.now()).run();
 const oauth=async(path,body)=>app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{cookie:'__Host-wg-session='+ownerSession,...(body?{origin,'content-type':'application/x-www-form-urlencoded'}:{})},...(body?{body:new URLSearchParams(body)}:{})}));
 const consentPage=await oauth('/auth/mcp/authorize?'+new URLSearchParams(base.params));assert.equal(consentPage.status,200);
 const consentHTML=await consentPage.text(),consent=/name="consent" value="([^"]+)"/.exec(consentHTML)?.[1];assert.ok(consent);
 assert.match(consentHTML,/Verbindungsstatus ohne Zugangsdaten/);assert.match(consentHTML,/Keine Änderungen oder Nachrichtenversände/);
 const permitted=await oauth('/auth/mcp/authorize',{consent,decision:'allow'});assert.equal(permitted.status,303);
 const code=new URL(permitted.headers.get('location')).searchParams.get('code');
 const issued=await oauth('/auth/mcp/token',{grant_type:'authorization_code',client_id:base.params.client_id,redirect_uri:base.params.redirect_uri,resource:origin+'/mcp',code,code_verifier:verifier});assert.equal(issued.status,200);
 const token=await issued.json();assert.equal(token.scope,'panel:read');
 const rpc=(method,params={},headers={})=>app.fetch(new Request(origin+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token.access_token,accept:'application/json, text/event-stream','content-type':'application/json',...headers},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));
 const call=async(name,args={})=>{const response=await rpc('tools/call',{name,arguments:args});assert.equal(response.status,200);const result=await response.json();assert.equal(result.result?.isError,false,'authenticated diagnostic must return a structured result');return result.result.structuredContent;};
 const tables=env.DB.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'mcp_%' ORDER BY name").all().map(row=>row.name);
 const snapshot=()=>JSON.stringify(tables.map(name=>[name,env.DB.sql.prepare('SELECT * FROM "'+name+'"').all()]));
 const calls=[],logs=[],state={provider:async()=>{throw Error('Unexpected provider request');}};
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.ok(String(url).startsWith('https://api.resend.com/emails/'));assert.equal(options?.method,'GET');assert.equal(options.redirect,'manual');assert.equal(options.body,undefined);assert.ok(options.signal instanceof AbortSignal);assert.ok(options.headers.Authorization==='Bearer '+secret,'only the stored provider key authenticates the fixed GET');calls.push({url:String(url),method:options.method});return state.provider(url,options);});
 t.mock.method(console,'error',(...parts)=>logs.push(parts.join(' ')));
 t.mock.method(console,'warn',(...parts)=>logs.push(parts.join(' ')));
 const configure=async()=>{for(const [key,value] of Object.entries({resendKey:await protect(env,secret),hubKey:await protect(env,'synthetic-hub-secret-never-export'),sender:'White Gloss <service@example.invalid>',emailVerified:true,emailCheckedAt:'2026-11-16T01:00:00.000Z',sendApproved:true,hubVerified:true,backgroundApproved:false,lastScheduledAt:'2026-11-16T01:15:00.000Z',lastScheduledError:'PRIVATE-ERROR-TEXT',privateOtherSetting:'PRIVATE-OTHER-SETTING'}))await setting(env,key,value);};
 const seed=async(index,{restriction,synthetic=0,trash=false,state='sent',providerId='synthetic-provider-'+index}={})=>{
  const id=randomUUID(),jobId='website-receipt-'+id,wg='WG-'+String(index).padStart(6,'0'),at='2026-11-16T00:00:00.000Z';
  const data={id,source:{name:'Synthetic receipt owner',email:privateRecipient},status:'Preise prüfen',...(restriction?{recordsRestriction:{status:restriction}}:{}),...(trash?{trash:{deletedAt:at}}:{})};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,wg,data.status,JSON.stringify(data),at,'test','Synthetic diagnostic fixture',synthetic).run();
  await env.DB.prepare('INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at,provider_id,detail) VALUES(?,?,?,?,?,?,?,?)').bind(jobId,id,'website-receipt',state,at,at,providerId,'PRIVATE-STORED-DETAIL').run();
  await env.DB.prepare('INSERT INTO website_receipts(order_id,job_id,recipient,payload,next_attempt_at,created_at) VALUES(?,?,?,?,?,?)').bind(id,jobId,privateRecipient,'PRIVATE-SETUP-TOKEN',Date.now(),Date.now()).run();
  return {id,wg,jobId,providerId};
 };
 return {env,app,rpc,call,token,ownerSession,snapshot,calls,logs,state,configure,seed};
}

test('real OAuth MCP exposes read diagnostics while preserving profile, business data and existing dashboard',async t=>{
 const f=await fixture(t);await f.configure();
 const tools=(await (await f.rpc('tools/list')).json()).result.tools;
 // Seit 23.12.2026 liest auch diese Verbindung die Inhalte der Webseite mit, Entwürfe bekommt sie nicht.
 assert.equal(tools.length,23);assert.deepEqual(tools.slice(20).map(tool=>tool.name),['datenkern_vorschau','datenkern_eintraege','datenkern_text_pruefen']);for(const tool of tools){assert.equal(tool.annotations.readOnlyHint,true);assert.equal(tool.annotations.destructiveHint,false);assert.deepEqual(tool.securitySchemes,[{type:'oauth2',scopes:['panel:read']}]);}
 assert.deepEqual(tools.filter(tool=>tool.annotations.openWorldHint).map(tool=>tool.name),['panel_email_delivery_check']);
 const pilot=tools.find(tool=>tool.name==='panel_dot_handoff_pilot');
 assert.deepEqual(pilot.inputSchema.required,['token']);
 assert.deepEqual(Object.keys(pilot.inputSchema.properties),['token']);
 const before=f.snapshot(),connections=await f.call('panel_connections'),dashboard=await f.call('panel_dashboard');
 assert.equal(connections.source,'stored-panel-configuration');assert.equal(connections.mode,'read-only');
 for(const section of ['website','email','customerAccount','background','mailboxes'])assert.ok(Object.hasOwn(connections,section));
 assert.equal(connections.email.firstReceiptConfigured,true);assert.equal(connections.customerAccount.setupEmailConfigured,true);assert.equal(connections.background.firstReceiptRequiresBackgroundApproval,false);assert.equal(connections.background.scheduledBusinessMailApproved,false);
 assert.equal(connections.email.checkedAt,'2026-11-16T01:00:00.000Z');assert.equal(connections.providerReadPerformed,false);
 const withoutTime=({retrievedAt,...value})=>value;assert.deepEqual(withoutTime(dashboard.connections),withoutTime(connections));
 assert.deepEqual(dashboard.documentOrganization,{enabled:false,contents:false,providerState:'unconfigured',lastRun:null});
 assertRedacted(connections);assertRedacted(dashboard.connections);assert.equal(f.calls.length,0);assert.equal(f.snapshot(),before);
 const profile=await f.call('panel_profile');assert.deepEqual(Object.keys(profile).sort(),['mode','name','role','scope','subject','version']);assert.equal(profile.role,'owner');
 for(const args of [{},{jobId:''},{jobId:'x'.repeat(257)},{jobId:'existing',providerId:'arbitrary'},{jobId:'existing',url:'https://example.invalid'},{jobId:'existing',recipient:privateRecipient}])assert.equal((await (await f.rpc('tools/call',{name:'panel_email_delivery_check',arguments:args})).json()).error.code,-32602);
 const noTicket=await (await f.rpc('tools/call',{name:'panel_dot_handoff_pilot',arguments:{token:'0'.repeat(32)}})).json();
 assert.equal(noTicket.result.isError,true);assert.match(noTicket.result.content[0].text,/nicht verfügbar/);
 assert.equal(f.snapshot(),before);assert.equal(f.calls.length,0);
 assertRedacted(f.logs);
});

test('mailjob pages expose only visible stored metadata and bind pagination to the selected tool and filter',async t=>{
 const f=await fixture(t);await f.configure();const visible=[];
 for(let index=1;index<=3;index++)visible.push(await f.seed(index));
 for(const [index,options] of [[4,{restriction:'blocked'}],[5,{restriction:'anonymized'}],[6,{synthetic:1}],[7,{trash:true}]])await f.seed(index,options);
 const linked=await f.seed(8),indirect=await f.seed(9),sibling=await f.seed(10,{restriction:'blocked'}),at='2026-11-16';
 for(const [id,restriction] of [['blocked-customer','blocked'],['shared-customer',null]])await f.env.DB.prepare('INSERT INTO customers(id,data,search,created_at,updated_at) VALUES(?,?,?,?,?)').bind(id,JSON.stringify({name:'Private customer',...(restriction?{recordsRestriction:{status:restriction}}:{})}),'private',at,at).run();
 for(const [order,customer] of [[linked,'blocked-customer'],[indirect,'shared-customer'],[sibling,'shared-customer']])await f.env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id) VALUES(?,?)').bind(order.id,customer).run();
 const before=f.snapshot(),all=await f.call('panel_email_deliveries');assert.deepEqual(all.items.map(item=>item.jobId).sort(),visible.map(item=>item.jobId).sort());
 for(const item of all.items){assert.equal(item.providerAcceptanceRecorded,true);assert.equal(item.deliveryStatus,'not_checked');assert.equal(item.providerReferenceAvailable,true);assert.equal(item.providerCheckAvailable,true);assert.ok(!Object.hasOwn(item,'providerId'));}
 const first=await f.call('panel_email_deliveries',{limit:1}),second=await f.call('panel_email_deliveries',{limit:1,cursor:first.nextCursor});assert.notEqual(first.items[0].jobId,second.items[0].jobId);assert.equal(first.pagination.snapshot,false);
 const wrongFilter=await (await f.rpc('tools/call',{name:'panel_email_deliveries',arguments:{limit:1,wg:visible[0].wg,cursor:first.nextCursor}})).json();assert.equal(wrongFilter.result.isError,true);assert.match(wrongFilter.result.content[0].text,/invalid_cursor/);
 assert.equal((await f.call('panel_email_deliveries',{wg:visible[0].wg})).items[0].jobId,visible[0].jobId);
 assert.equal((await f.call('panel_email_deliveries',{wg:linked.wg})).items.length,0);
 for(const row of [linked,indirect]){const denied=await f.call('panel_email_delivery_check',{jobId:row.jobId});assert.equal(denied.code,'not_found');assert.equal(denied.providerRequestMade,false);}
 assertRedacted(all);assert.equal(f.calls.length,0);assert.equal(f.snapshot(),before);
});

test('one visible stored receipt performs exactly one bound provider GET without changing delivery or customer state',async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1);
 f.state.provider=async()=>Response.json({id:receipt.providerId,to:[privateRecipient],last_event:'delivered',html:'PRIVATE-MAIL-BODY',text:'PRIVATE-MAIL-BODY',setup:'PRIVATE-SETUP-TOKEN'});
 const before=f.snapshot(),result=await f.call('panel_email_delivery_check',{jobId:receipt.jobId});
 assert.equal(result.ok,true);assert.equal(result.code,'checked');assert.equal(result.providerStatus,'delivered');assert.equal(result.providerRequestMade,true);assert.equal(result.source,'live-provider-read');assert.match(result.detail,/Mailserver/);assert.match(result.detail,/Spamordner/);
 assert.deepEqual(f.calls,[{url:'https://api.resend.com/emails/'+encodeURIComponent(receipt.providerId),method:'GET'}]);assertRedacted(result);assertRedacted(f.logs);assert.equal(f.snapshot(),before);
 f.state.provider=async()=>Response.json({id:receipt.providerId,to:[privateRecipient,'other@example.invalid'],cc:['third@example.invalid'],last_event:'delivered'});
 const multiple=await f.call('panel_email_delivery_check',{jobId:receipt.jobId});assert.equal(multiple.code,'checked');assert.match(multiple.detail,/mehrere Empfänger/);assert.match(multiple.detail,/nicht.*jeden Einzelnen/);assert.ok(!JSON.stringify(multiple).includes('other@example.invalid'));
 f.state.provider=async()=>Response.json({id:receipt.providerId,to:[privateRecipient],last_event:'provider-new-event'});
 const unknown=await f.call('panel_email_delivery_check',{jobId:receipt.jobId});assert.equal(unknown.code,'checked');assert.equal(unknown.providerStatus,'unknown');assert.match(unknown.detail,/keinen eindeutigen Zustellstatus/);assert.equal(f.snapshot(),before);
});

test('provider permission, rate, reference, availability and payload failures stay explicit and redacted',async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1);
 const cases=[
  ['provider_read_forbidden',()=>new Response('PRIVATE-ERROR-TEXT',{status:401})],
  ['provider_read_forbidden',()=>new Response('PRIVATE-ERROR-TEXT',{status:403})],
  ['provider_not_found',()=>new Response('PRIVATE-ERROR-TEXT',{status:404})],
  ['provider_rate_limited',()=>new Response('PRIVATE-ERROR-TEXT',{status:429})],
  ['provider_unavailable',()=>new Response('PRIVATE-ERROR-TEXT',{status:503})],
  ['provider_timeout',()=>{throw new DOMException('PRIVATE-ERROR-TEXT','TimeoutError');}],
  ['invalid_provider_response',()=>new Response('PRIVATE-ERROR-TEXT',{status:200})],
  ['provider_mismatch',()=>Response.json({id:'different-provider',to:[privateRecipient],last_event:'delivered'})],
  ['provider_mismatch',()=>Response.json({id:receipt.providerId,to:['other@example.invalid'],last_event:'delivered'})]
 ];
 for(const [code,provider] of cases){f.state.provider=provider;const before=f.snapshot(),count=f.calls.length,result=await f.call('panel_email_delivery_check',{jobId:receipt.jobId});assert.equal(result.ok,false);assert.equal(result.code,code);assert.equal(result.providerRequestMade,true);assert.equal(f.calls.length,count+1);assertRedacted(result);assertRedacted(f.logs);assert.equal(f.snapshot(),before);}
});

test('missing references, unusable credentials and restricted orders stop before any provider request',async t=>{
 const f=await fixture(t),receipt=await f.seed(1),withoutReference=await f.seed(2,{providerId:null}),queued=await f.seed(3,{state:'queued'});
 const hidden=[];for(const [index,options] of [[4,{restriction:'blocked'}],[5,{restriction:'anonymized'}],[6,{synthetic:1}],[7,{trash:true}]])hidden.push(await f.seed(index,options));
 const cases=[[receipt.jobId,'credential_missing'],[withoutReference.jobId,'no_provider_reference'],[queued.jobId,'not_checkable'],['unknown-job','not_found'],...hidden.map(row=>[row.jobId,'not_found'])];
 for(const [jobId,code] of cases){const before=f.snapshot(),result=await f.call('panel_email_delivery_check',{jobId});assert.equal(result.code,code);assert.equal(result.ok,false);assert.equal(result.providerRequestMade,false);assertRedacted(result);assert.equal(f.snapshot(),before);}
 await setting(f.env,'resendKey','PRIVATE-ERROR-TEXT');const before=f.snapshot(),corrupt=await f.call('panel_email_delivery_check',{jobId:receipt.jobId});assert.equal(corrupt.code,'credential_unreadable');assert.equal(corrupt.providerRequestMade,false);assertRedacted(corrupt);assert.equal(f.snapshot(),before);assert.equal(f.calls.length,0);
});

test('a record restricted during the provider read cannot release the provider result',async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1);let release,entered;
 const requested=new Promise(resolve=>{entered=resolve;});f.state.provider=async()=>{entered();return new Promise(resolve=>{release=resolve;});};
 const pending=f.call('panel_email_delivery_check',{jobId:receipt.jobId});await requested;
 const row=f.env.DB.sql.prepare('SELECT data FROM orders WHERE id=?').get(receipt.id);f.env.DB.sql.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').run(JSON.stringify({...JSON.parse(row.data),recordsRestriction:{status:'blocked'}}),receipt.id);
 const before=f.snapshot();release(Response.json({id:receipt.providerId,to:[privateRecipient],last_event:'delivered',html:'PRIVATE-MAIL-BODY'}));
 const result=await pending;assert.equal(result.ok,false);assert.equal(result.code,'record_changed');assert.ok(!Object.hasOwn(result,'providerStatus'));assertRedacted(result);assert.equal(f.snapshot(),before);
});

test('a linked customer restricted during the provider read prevents an external export',async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1),customer='linked-diagnostic-customer';
 await f.env.DB.prepare('INSERT INTO customers(id,data,search,created_at,updated_at) VALUES(?,?,?,?,?)').bind(customer,'{"name":"Fixture"}','fixture','2026-11-16','2026-11-16').run();await f.env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id) VALUES(?,?)').bind(receipt.id,customer).run();
 let release,entered;const requested=new Promise(resolve=>{entered=resolve;});f.state.provider=async()=>{entered();return new Promise(resolve=>{release=resolve;});};
 const pending=f.call('panel_email_delivery_check',{jobId:receipt.jobId});await requested;
 f.env.DB.sql.prepare('UPDATE customers SET data=?,version=version+1 WHERE id=?').run('{"recordsRestriction":{"status":"anonymized"}}',customer);
 const before=f.snapshot();release(Response.json({id:receipt.providerId,to:[privateRecipient],last_event:'delivered'}));const result=await pending;
 assert.equal(result.code,'record_changed');assert.ok(!Object.hasOwn(result,'providerStatus'));assert.equal(f.snapshot(),before);
});

test('new diagnostics never bypass bearer scope, owner binding, expiry, revocation or origin checks',async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1),params={name:'panel_email_delivery_check',arguments:{jobId:receipt.jobId}};
 assert.equal((await f.rpc('tools/call',params,{authorization:'',cookie:'__Host-wg-session='+f.ownerSession})).status,401);
 assert.equal((await f.rpc('tools/call',params,{origin:'https://foreign.example.invalid'})).status,403);
 for(const [column,value] of [['owner','foreign-owner'],['scope','panel:write'],['expires',0],['revoked',1]]){const previous=f.env.DB.sql.prepare('SELECT '+column+' value FROM mcp_grants').get().value;f.env.DB.sql.prepare('UPDATE mcp_grants SET '+column+'=?').run(value);assert.equal((await f.rpc('tools/call',params)).status,401);f.env.DB.sql.prepare('UPDATE mcp_grants SET '+column+'=?').run(previous);}
 assert.equal(f.calls.length,0);assertRedacted(f.logs);
});

for(const change of ['grant-revoked','access-expired'])test(`provider result is withheld when ${change} while its GET is pending`,async t=>{
 const f=await fixture(t);await f.configure();const receipt=await f.seed(1);let release,entered;
 const requested=new Promise(resolve=>{entered=resolve;});f.state.provider=async()=>{entered();return new Promise(resolve=>{release=resolve;});};
 const pending=f.rpc('tools/call',{name:'panel_email_delivery_check',arguments:{jobId:receipt.jobId}});await requested;
 if(change==='grant-revoked')f.env.DB.sql.prepare('UPDATE mcp_grants SET revoked=1').run();else f.env.DB.sql.prepare("UPDATE mcp_tokens SET expires=0 WHERE kind='access'").run();
 const before=f.snapshot();release(Response.json({id:receipt.providerId,to:[privateRecipient],last_event:'delivered'}));const response=await pending;
 assert.equal(response.status,401);const result=await response.json();assert.equal(result.error,'invalid_token');assert.ok(!JSON.stringify(result).includes('delivered'));assertRedacted(result);assert.equal(f.snapshot(),before);
});

test('the installed order tool can resolve a pilot ticket without querying real orders',async t=>{
 const f=await fixture(t);await f.configure();await f.seed(31);
 const {makeDotHandoffPilotDraft}=await import('../server/dot-handoff-pilot.mjs');
 const draft=await makeDotHandoffPilotDraft(f.env);
 const query='dot-pilot:'+draft.subject.split(' · ').at(-1),before=f.snapshot();
 const result=await f.call('panel_orders',{q:query});
 assert.equal(result.testOnly,true);
 assert.deepEqual(result.items,[{synthetic:true,reference:'DOT-DEMO-001',vehicle:'VW Golf (fiktiv)',service:'Classic',status:'Preis prüfen'}]);
 assert.equal(result.hasMore,false);
 for(const args of [{q:'dot-pilot:invalid'},{q:'dot-pilot:'+'0'.repeat(32)},{q:query,wg:'WG-000031'}]){
   const trial=await (await f.rpc('tools/call',{name:'panel_orders',arguments:args})).json();
   assert.equal(trial.result?.isError,true);assert.ok(!JSON.stringify(trial).includes(privateRecipient));
 }
 assert.equal(f.snapshot(),before);assert.equal(f.calls.length,0);
});
