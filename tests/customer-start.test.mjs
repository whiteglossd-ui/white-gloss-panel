// Real application seams and in-memory SQLite; no HTTP server or real provider messages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest,sessionIdentity,customerAccountAccess} from '../server/auth.mjs';
import {createCustomerSetupLink,customerAuth,deliverCustomerCodes,customerAuthSchema} from '../server/customer-auth.mjs';
import {setting,protect,getOrder} from '../src/worker.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {nodeResponseHeaders} from '../server/http-headers.mjs';

const origin='https://panel.example.invalid',email='customer@example.invalid',password='A synthetic password for the direct customer start',hub='synthetic-hub-secret-with-at-least-32-characters';
const cookie=(response,name='session')=>response.headers.getSetCookie().find(value=>value.startsWith('__Host-wg-'+name+'='))?.split(';')[0];
const post=(path,input,cookies='')=>new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...(cookies?{cookie:cookies}:{})},body:JSON.stringify(input)});
const auth=(action,input,cookies)=>post('/auth/customer/'+action,input,cookies);
const token=url=>new URLSearchParams(new URL(url).hash.slice(1)).get('setup');
const mailURL=mail=>/https:\/\/\S+/.exec(mail.text)?.[0];
const mailPassword=mail=>/^Passwort: ([A-Za-z2-9]{7})$/m.exec(mail.text)?.[1];
const inquiry=(id=81,address=email)=>({id,intake_version:1,customer_name:'Synthetic request',phone:'',email:address,vehicle:'Testmarke Modell',vehicle_make:'Testmarke',vehicle_model:'Modell',package_id:'rundum-service',class_id:'',extra_ids:[],city_slug:'',note:'Bitte den Kratzer begutachten.',total_cents:0,pickup_cents:0,preferred_date:'',preferred_slot:'',address:'',review_email_consent:false,request_kind:'rundum-service',requested_services:['Smart Repair'],pickup_requested:true});
async function fixture(t){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,6).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 const app=await createApplication(env),mails=[];t.after(async()=>{await chatNotificationsSettled();env.DB.close();});
 for(const [key,value] of Object.entries({numberAudit:true,hubKey:await protect(env,hub),hubVerified:true,websiteBaseline:{maxId:0},resendKey:await protect(env,'synthetic-provider-key'),emailVerified:true,sendApproved:true,sender:'synthetic@example.invalid'}))await setting(env,key,value);
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');assert.ok((await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n>0,'inquiry exists before provider call');mails.push(JSON.parse(options.body));return Response.json({id:'synthetic-mail-'+mails.length});});
 const send=async(id=81,address=email)=>{const response=await app.fetch(new Request(origin+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+hub},body:JSON.stringify({inquiry:inquiry(id,address)})}));assert.equal(response.status,200);return (await env.DB.prepare('SELECT order_id FROM website_intakes WHERE website_id=?').bind(String(id)).first()).order_id;};
 return {env,app,mails,send};
}
// Receipts sent before 2026-11-28 carried one-time setup links; they stay redeemable.
// B-1: Die Eingangsbestätigung trägt selbst schon einen solchen Link; der Altlink ersetzt ihn für diese Anfrage.
async function legacyLink(f,id){await f.env.DB.prepare('DELETE FROM auth_customer_credentials WHERE email=?').bind(email).run();await f.env.DB.prepare('DELETE FROM auth_customer_setup_links WHERE receipt_id=?').bind('website-receipt-'+id).run();return createCustomerSetupLink(f.env,email,'website-receipt-'+id,Date.now(),'/kunde#'+id);}
// B-1 (Lars 22.12.2026): kein Passwort per Mail. Der Kunde öffnet den 24-Stunden-Link und legt sein eigenes Passwort fest.
async function mailedLogin(f,mail,returnTo){return (await passwordFrom(f,mailURL(mail),{returnTo})).response;}
async function grant(f,url,cookies=''){const response=await f.app.fetch(auth('link',{token:token(url)},cookies));assert.equal(response.status,200);return response;}
async function passwordFrom(f,url,{remember=false,cookies='',value=password,returnTo}={}){
 const proof=await grant(f,url,cookies),grantCookie=cookie(proof,'setup');
 const response=await f.app.fetch(auth('password',{password:value,confirmation:value,remember,returnTo},[grantCookie,cookies].filter(Boolean).join('; ')));
 assert.equal(response.status,200);return {response,grantCookie,proof};
}

test('B-1: receipt mail carries only a 24-hour invite link; the own password then opens exactly the own inquiries',async t=>{
 const f=await fixture(t),first=await f.send(81),second=await f.send(82),foreign=await f.send(83,'foreign@example.invalid');
 assert.notEqual(first,second);
 for(const mail of f.mails){assert.equal(mailPassword(mail),undefined,'no password in any mail');assert.doesNotMatch(mail.text,/Passwort: /);assert.match(mail.text,/24 Stunden gültig, nur einmal nutzbar/);}
 assert.match(f.mails[0].text,/Wünsche und Besonderheiten/);
 const invite=new URL(mailURL(f.mails[0]));assert.equal(invite.searchParams.get('returnTo'),'/kunde#'+first);assert.equal(invite.searchParams.get('step'),'link');assert.match(token(invite.href),/^[a-f0-9]{64}$/);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,0,'no account before the customer confirms via the link');
 const links=await f.env.DB.prepare('SELECT * FROM auth_customer_setup_links ORDER BY created_at').all();assert.equal(links.results.length,3);
 for(const row of links.results){assert.equal(row.token_sealed,'','the link token is never stored readable');assert.ok(row.expires_at-row.created_at<=86400000,'valid for at most 24 hours');}
 const response=await mailedLogin(f,f.mails[0],'/kunde#'+second);assert.equal((await response.json()).returnTo,'/kunde#'+first,'the link keeps its own inquiry target');
 const newCookie=cookie(response);assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:newCookie}})),email);
 const stored=await f.env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first();assert.ok(stored);assert.ok(!JSON.stringify(stored).includes(password),'only the scrypt result is stored');
 const view=await f.app.fetch(new Request(origin+'/api/portal/me',{headers:{cookie:newCookie}}));assert.equal(view.status,200);const portal=await view.json();assert.equal(portal.initialPassword,false);const portalOrders=portal.orders;assert.deepEqual(portalOrders.map(o=>o.id).sort(),[first,second].sort());
 for(const id of [first,second]){const canonical=await getOrder(f.env,id),projected=portalOrders.find(o=>o.id===id);assert.equal(projected.wg,canonical.wg);assert.equal(projected.status,canonical.status);assert.ok(projected.wg,'real website inquiries preserve their database-issued reference');}
 const forbidden=await f.app.fetch(post('/api/portal/o/'+foreign+'/chat',{},newCookie));assert.equal(forbidden.status,403);
 assert.equal((await f.app.fetch(auth('login',{email:'foreign@example.invalid',password}))).status,401);
 assert.equal((await f.env.DB.prepare('SELECT state FROM auth_customer_setup_links WHERE token_hash=?').bind(digest(token(mailURL(f.mails[0])))).first()).state,'used','the invite link works only once');
 const login=await f.app.fetch(auth('login',{email:' '+email.toUpperCase()+' ',password}));assert.equal(login.status,200);
});

test('existing credentials get only a normal login link to the new inquiry and authenticated redirects retain the target',async t=>{
 const f=await fixture(t);await f.send();await mailedLogin(f,f.mails[0]);
 const before=await f.env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first(),second=await f.send(82),url=mailURL(f.mails[1]);
 assert.equal(new URL(url).hash,'');assert.equal(new URL(url).searchParams.get('returnTo'),'/kunde#'+second);assert.equal(new URL(url).searchParams.has('step'),false);assert.equal(mailPassword(f.mails[1]),undefined);
 assert.deepEqual(await f.env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first(),before);
 const login=await f.app.fetch(auth('login',{email,password,returnTo:'/kunde#'+second}));assert.equal(login.status,200);assert.equal((await login.json()).returnTo,'/kunde#'+second);
 const redirected=await f.app.fetch(new Request(url,{headers:{cookie:cookie(login)}}));assert.equal(redirected.status,303);assert.equal(redirected.headers.get('location'),origin+'/kunde#'+second);
 const foreignToken=randomBytes(32).toString('hex');await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(foreignToken),'foreign@example.invalid',Date.now()+86400000,Date.now()).run();assert.equal((await f.app.fetch(new Request(url,{headers:{cookie:'__Host-wg-session='+foreignToken}}))).status,200,'another signed-in customer sees login for this receipt');
 for(const returnTo of ['https://foreign.example.invalid','//foreign.example.invalid','/auth/password','/kunde#'+second+'?other=1']){
  const response=await f.app.fetch(new Request(origin+'/auth/customer?returnTo='+encodeURIComponent(returnTo),{headers:{cookie:cookie(login)}}));assert.equal(response.headers.get('location'),origin+'/kunde');
 }
});

test('verified reset retains inquiry context, invalidates old sessions and grants only a fresh remembered session',async t=>{
 const f=await fixture(t),id=await f.send(),now=Date.now();
 const oldCookie=cookie(await mailedLogin(f,f.mails[0]));
 const login=await f.app.fetch(auth('login',{email,password})),secondCookie=cookie(login);
 assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:oldCookie}}),now+5*3600000),null,'default login session retains normal idle expiry');
 const requested=await customerAuth(f.env,auth('request',{email,purpose:'reset',returnTo:'/kunde#'+id}),now+61000);assert.equal(requested.status,200);await deliverCustomerCodes(f.env,now+61000);
 const codeMail=f.mails.at(-1),code=/\b\d{6}\b/.exec(codeMail.text)[0];assert.equal(new URL(mailURL(codeMail)).searchParams.get('returnTo'),'/kunde#'+id);
 const proof=await customerAuth(f.env,auth('verify',{email,code}),now+61000);assert.equal((await proof.json()).customerReturnTo,'/kunde#'+id);
 const changed='A synthetic self-chosen replacement',saved=await customerAuth(f.env,auth('password',{password:changed,confirmation:changed,remember:true,returnTo:'//foreign.example.invalid'},cookie(proof,'setup')),now+61000);assert.equal(saved.status,200);assert.equal((await saved.json()).returnTo,'/kunde#'+id);
 for(const old of [oldCookie,secondCookie])assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:old}}),now+61000),null);
 assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(saved)}}),now+5*3600000),email);assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(saved)}}),now+31*86400000),null);
 assert.equal((await customerAuth(f.env,auth('login',{email,password}),now+61000)).status,401);assert.equal((await customerAuth(f.env,auth('login',{email,password:changed}),now+61000)).status,200);
 assert.equal((await f.app.fetch(post('/auth/logout',{},cookie(saved)))).status,200);assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(saved)}}),now+61000),null);
});

test('B-1: setup-link is off; a customer without password gets only a 24-hour link, never a mailed password',async t=>{
 const f=await fixture(t),id=await f.send(),later=Date.now()+61000;
 await f.env.DB.prepare('DELETE FROM auth_customer_setup_links').run();
 const requested=await customerAuth(f.env,auth('request',{email,purpose:'setup-link',returnTo:'/kunde#'+id}),later);assert.equal(requested.status,200);assert.match((await requested.json()).message,/persönlichen Zugangslink/);
 // Die Anfrage stößt den Versand selbst an (wie „access-link“); kurz warten, bis die Mail da ist.
 const settle=async n=>{for(let i=0;i<400&&f.mails.length<n;i++)await new Promise(r=>setTimeout(r,5));};
 await deliverCustomerCodes(f.env,later);await settle(2);const renewed=f.mails.at(-1);assert.equal(f.mails.length,2);assert.match(renewed.subject,/Zugangslink/);assert.equal(mailPassword(renewed),undefined);assert.doesNotMatch(renewed.text,/Passwort: /);
 assert.equal(new URL(mailURL(renewed)).searchParams.get('returnTo'),'/kunde#'+id);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,0,'no account before the customer sets a password');
 const {response}=await passwordFrom(f,mailURL(renewed),{returnTo:'/kunde#'+id});assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(response)}}),later),email);
 const before=await f.env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(email).first();
 assert.equal((await customerAuth(f.env,auth('request',{email,purpose:'setup-link'}),later+120000)).status,200);await deliverCustomerCodes(f.env,later+120000);await settle(3);
 assert.doesNotMatch(f.mails.at(-1).text,/Passwort: /);assert.deepEqual(await f.env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(email).first(),before,'an existing password is never replaced by this request');
 // Alte, noch wartende Anfrage aus der Zeit vor B-1 erzeugt nie ein Passwort.
 await f.env.DB.prepare('DELETE FROM auth_customer_credentials').run();const sent=f.mails.length;
 await f.env.DB.prepare("INSERT INTO auth_customer_codes(email,id,purpose,credential_revision,code_digest,payload,state,created_at,expires_at,return_to) VALUES(?,?,'setup-link',NULL,'x','x','queued',?,?,'/kunde') ON CONFLICT(email) DO UPDATE SET purpose='setup-link',state='queued',payload='x',created_at=excluded.created_at,expires_at=excluded.expires_at").bind(email,'legacy-'+id,later+200000,later+86400000).run();
 await deliverCustomerCodes(f.env,later+200000);assert.equal(f.mails.length,sent);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,0);
 assert.equal((await f.env.DB.prepare('SELECT state FROM auth_customer_codes WHERE email=?').bind(email).first()).state,'cancelled');
});

test('password and session creation roll back together if session persistence fails',async t=>{
 const f=await fixture(t),id=await f.send();const proof=await grant(f,await legacyLink(f,id)),grantCookie=cookie(proof,'setup'),prepare=f.env.DB.prepare.bind(f.env.DB);let block=true;
 f.env.DB.prepare=query=>{const statement=prepare(query);if(query.startsWith('INSERT INTO auth_sessions SELECT')){const run=statement._run;statement._run=()=>{if(block)throw Error('synthetic session write failure');return run();};}return statement;};
 await assert.rejects(customerAuth(f.env,auth('password',{password,confirmation:password},grantCookie)),/session write failure/);
 assert.equal((await prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,0);assert.equal((await prepare('SELECT COUNT(*) n FROM auth_sessions').first()).n,0);assert.equal((await prepare('SELECT state FROM auth_customer_setup_links').first()).state,'verified');
 block=false;const saved=await customerAuth(f.env,auth('password',{password,confirmation:password},grantCookie));assert.equal(saved.status,200);assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(saved)}})),email);
});

test('concurrent setup has one credential and one session, while old receipt targets survive additive migration',async t=>{
 const f=await fixture(t),id=await f.send(),url=await legacyLink(f,id);
 const before=await f.env.DB.prepare('SELECT token_hash,token_sealed,expires_at FROM auth_customer_setup_links').first();
 await f.env.DB.prepare('ALTER TABLE auth_customer_setup_links DROP COLUMN return_to').run();await f.env.DB.prepare('ALTER TABLE auth_customer_codes DROP COLUMN return_to').run();await customerAuthSchema(f.env);
 assert.deepEqual(await f.env.DB.prepare('SELECT token_hash,token_sealed,expires_at FROM auth_customer_setup_links').first(),before);assert.equal((await f.env.DB.prepare('SELECT return_to FROM auth_customer_setup_links').first()).return_to,'/kunde');assert.equal(f.mails.length,1);
 const proof=await grant(f,url);assert.equal((await proof.json()).customerReturnTo,'/kunde#'+id);
 const results=await Promise.all([0,1].map(()=>customerAuth(f.env,auth('password',{password,confirmation:password},cookie(proof,'setup')))));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_customer_credentials').first()).n,1);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM auth_sessions').first()).n,1);
 const winner=results.find(r=>r.status===200);assert.equal((await winner.json()).returnTo,'/kunde#'+id);assert.equal(await sessionIdentity(f.env,new Request(origin,{headers:{cookie:cookie(winner)}})),email);
});

test('portal inquiry metadata uses canonical SQL identity, reference and status despite stale JSON copies',async t=>{
 const f=await fixture(t),ownId=await f.send(),foreignId=await f.send(82,'foreign@example.invalid');
 const response=await mailedLogin(f,f.mails[0]);
 const row=await f.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(ownId).first(),original=JSON.parse(row.data);
 assert.equal(original.wg,undefined,'actual website intake stores the issued reference in SQL, not in the initial JSON');
 const at=new Date().toISOString();await f.env.DB.prepare('INSERT INTO portal_change_requests(id,order_id,data,created_at) VALUES(?,?,?,?)').bind(randomUUID(),foreignId,JSON.stringify({wish:'PRIVATE FOREIGN REQUEST'}),at).run();
 const stale={...original,id:foreignId,wg:'STALE-JSON-REFERENCE',status:'Storniert',version:9999};
 await f.env.DB.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').bind(JSON.stringify(stale),ownId).run();
 const canonical=await getOrder(f.env,ownId);assert.equal(canonical.id,ownId);assert.equal(canonical.wg,row.wg);assert.equal(canonical.version,row.version+1);assert.equal(canonical.status,row.status);
 const result=await f.app.fetch(new Request(origin+'/api/portal/me',{headers:{cookie:cookie(response)}}));assert.equal(result.status,200);const dto=await result.json();assert.equal(dto.orders.length,1);
 const view=dto.orders[0];assert.equal(view.id,canonical.id);assert.equal(view.wg,canonical.wg);assert.equal(view.status,canonical.status);assert.equal(view.closed,false);assert.equal(view.step,0);assert.deepEqual(view.requests,[]);assert.doesNotMatch(JSON.stringify(dto),/PRIVATE FOREIGN REQUEST|STALE-JSON-REFERENCE/);
 const denied=await f.app.fetch(new Request(origin+'/api/portal/o/'+foreignId+'/chat-summary',{headers:{cookie:cookie(response)}}));assert.equal(denied.status,403);
});
