import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest,sessionIdentity,customerAccountAccess} from '../server/auth.mjs';
import {randomUUID} from 'node:crypto';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {createCustomerSetupLink,customerAuth,customerAuthPage} from '../server/customer-auth.mjs';

const origin='https://panel.example.invalid',email='customer@example.invalid',password='A synthetic durable account password';
const post=(action,data,cookie)=>new Request(origin+'/auth/customer/'+action,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(data)});
async function fixture(t){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 t.after(async()=>{await chatNotificationsSettled();env.DB.close();});const app=await createApplication(env);
 await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind('order','WG-SYNTHETIC','Preise prüfen',JSON.stringify({source:{email},synthetic:false}),new Date().toISOString(),'test','fixture').run();
 return {env,app};
}
const tokenFrom=url=>new URLSearchParams(new URL(url).hash.slice(1)).get('setup');
const cookieFrom=response=>response.headers.get('set-cookie').split(';')[0];

test('receipt setup link is encrypted at rest, fixed for 24 hours and idempotent per receipt',async t=>{
 const {env}=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'receipt-one',now),token=tokenFrom(url);
 assert.equal(new URL(url).pathname,'/auth/customer');assert.equal(new URL(url).searchParams.get('returnTo'),'/kunde');assert.equal(new URL(url).searchParams.get('step'),'link');assert.match(token,/^[a-f0-9]{64}$/);assert.ok(!new URL(url).search.includes(token));
 assert.equal(await createCustomerSetupLink(env,email.toUpperCase(),'receipt-one',now+60000),url);
 const stored=await env.DB.prepare('SELECT * FROM auth_customer_setup_links').first();
 assert.equal(stored.expires_at,now+86400000);assert.equal(stored.token_hash,digest(token));assert.ok(!JSON.stringify(stored).includes(token));
 assert.equal(await createCustomerSetupLink(env,'other@example.invalid','receipt-one',now),null);
 assert.equal(await createCustomerSetupLink(env,email,'receipt-one',now+86400000),null);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_setup_links').first()).n,1);
});

test('opening the landing page never redeems a link; explicit redemption grants no customer data',async t=>{
 const {env,app}=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'receipt-two',now),token=tokenFrom(url);
 assert.equal((await app.fetch(new Request(url))).status,200);assert.equal((await app.fetch(new Request(url,{method:'HEAD'}))).status,200);
 assert.equal((await env.DB.prepare('SELECT state FROM auth_customer_setup_links').first()).state,'active');
 assert.ok(!(await customerAuthPage().text()).includes(token));
 const response=await customerAuth(env,post('link',{token}),now);assert.equal(response.status,200);
 const cookie=cookieFrom(response);assert.match(response.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
 assert.equal(await sessionIdentity(env,new Request(origin,{headers:{cookie}}),now),null);
 assert.equal((await app.fetch(new Request(origin+'/api/portal/me',{headers:{cookie}}))).status,401);
 assert.equal(cookieFrom(await customerAuth(env,post('link',{token}),now)),cookie);
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 const login=await customerAuth(env,post('login',{email:' '+email.toUpperCase()+' ',password}),now);assert.equal(login.status,200);
 assert.equal(await sessionIdentity(env,new Request(origin,{headers:{cookie:cookieFrom(login)}}),now),email);
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,401);
});

test('expired, foreign-origin and concurrent setup link redemption remain closed',async t=>{
 const {env}=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'receipt-three',now),token=tokenFrom(url);
 assert.equal((await customerAuth(env,post('link',{token}),now+86400000)).status,401);
 const foreign=post('link',{token});foreign.headers.set('origin','https://foreign.example.invalid');
 await assert.rejects(()=>customerAuth(env,foreign,now),error=>error.status===403);
 const results=await Promise.all([customerAuth(env,post('link',{token}),now),customerAuth(env,post('link',{token}),now)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,200]);
 const cookie=cookieFrom(results.find(r=>r.status===200));
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now+600001)).status,401);
});

test('known email alone never creates a grant and existing credentials cannot be reset by receipt links',async t=>{
 const {env}=await fixture(t),now=Date.now();
 assert.equal((await customerAuth(env,post('link',{email}),now)).status,401);
 assert.equal((await customerAuth(env,post('password',{email,password,confirmation:password}),now)).status,401);
 const url=await createCustomerSetupLink(env,email,'receipt-before-password',now),token=tokenFrom(url);
 const grant=await customerAuth(env,post('link',{token}),now);const cookie=cookieFrom(grant);
 const competing=await createCustomerSetupLink(env,email,'receipt-competing',now);
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 const before=await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first();
 assert.equal(await createCustomerSetupLink(env,email,'receipt-after-password',now),null);
 const fallback=await customerAuth(env,post('link-status',{token:tokenFrom(competing)}),now);assert.equal(fallback.headers.get('set-cookie'),null);assert.equal((await fallback.json()).email,email);
 assert.deepEqual(await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first(),before);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_credentials').first()).n,1);
});


test('password login preserves only established personal customer destinations',async t=>{
 const {env}=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'receipt-return',now);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(url)}),now);const cookie=cookieFrom(grant);
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 for(const returnTo of ['/kunde','/dokument/'+'a'.repeat(64),'https://foreign.example.invalid','//foreign.example.invalid','/auth/password','/vor-ort']){
  const response=await customerAuth(env,post('login',{email,password,returnTo}),now);
  assert.equal(response.status,200);assert.equal((await response.json()).returnTo,returnTo.startsWith('/dokument/')?returnTo:'/kunde');
 }
});

test('new request permits own portal photo upload before offer or acceptance, denying foreign data',async t=>{
 const {env,app}=await fixture(t),now=Date.now();
 const ownId=randomUUID(),foreignId=randomUUID(),at=new Date(now).toISOString();
 for(const [id,address] of [[ownId,email],[foreignId,'foreign@example.invalid']]){
  const order={id,wg:'WG-'+id.slice(0,8),synthetic:false,status:'Preise prüfen',source:{name:'Synthetic request',email:address,vehicle:'Test car',package:'Rundum-Service'},notes:[],payments:[],createdAt:at,updatedAt:at};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind(id,order.wg,order.status,JSON.stringify(order),at,'test','fixture').run();
 }
 const files=new Map();env.BUCKET={async put(id,bytes,options){files.set(id,{body:new Uint8Array(bytes),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}};
 const url=await createCustomerSetupLink(env,email,'receipt-photo',now);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(url)}),now);assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookieFrom(grant)),now)).status,200);
 const cookie=cookieFrom(await customerAuth(env,post('login',{email,password}),now));
 const openChat=id=>app.fetch(new Request(origin+'/api/portal/o/'+id+'/chat',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:'{}'}));
 const response=await openChat(ownId);assert.equal(response.status,200);const chat=await response.json();assert.equal(chat.available,true);
 assert.equal((await openChat(foreignId)).status,403);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
 const upload=await app.fetch(new Request(origin+chat.base+'/file?name=Testfoto.png',{method:'POST',headers:{origin,cookie,'content-type':'image/png'},body:png}));
 assert.equal(upload.status,200);const file=await upload.json();
 const stored=await env.DB.prepare('SELECT order_id,mime,size FROM assets WHERE id=?').bind(file.id).first();assert.equal(stored.order_id,ownId);assert.equal(stored.mime,'image/png');assert.equal(stored.size,png.length);
 const sent=await app.fetch(new Request(origin+chat.base+'/message',{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify({text:'Foto zu meiner Anfrage',files:[file.id],clientId:'synthetic-first-photo'})}));assert.equal(sent.status,200);
 const bad=await app.fetch(new Request(origin+chat.base+'/file',{method:'POST',headers:{origin,cookie,'content-type':'image/png'},body:Buffer.alloc(70)}));assert.equal(bad.status,415);assert.match((await bad.json()).error,/Dateiinhalt/);
 const big=await app.fetch(new Request(origin+chat.base+'/file',{method:'POST',headers:{origin,cookie,'content-type':'image/png','content-length':String(15*1024*1024+1)},body:png}));assert.equal(big.status,413);assert.match((await big.json()).error,/15 MB/);
 assert.equal((await app.fetch(new Request(origin+chat.base+'/file/'+file.id))).status,401);
});


test('business account links reuse a valid customer session without mail or one-use auth tokens',async t=>{
 const {env,app}=await fixture(t),now=Date.now(),setup=await createCustomerSetupLink(env,email,'receipt-session-reuse',now);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(setup)}),now);assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookieFrom(grant)),now)).status,200);
 const cookie=cookieFrom(await customerAuth(env,post('login',{email,password,remember:true}),now));
 const account=customerAccountAccess(env,'/dokument/'+'a'.repeat(64));
 const response=await app.fetch(new Request(account.url,{headers:{cookie}}));assert.equal(response.status,303);assert.equal(new URL(response.headers.get('location')).pathname,'/dokument/'+'a'.repeat(64));
 for(const destination of ['/kunde','https://foreign.example.invalid','/auth/password']){
  const safe=await app.fetch(new Request(customerAccountAccess(env,destination).url,{headers:{cookie}}));assert.equal(safe.status,303);assert.equal(new URL(safe.headers.get('location')).pathname,'/kunde');
 }
 assert.equal((await app.fetch(new Request(origin+'/auth/customer',{headers:{cookie}}))).status,200,'no-query setup fragment landing remains available');
 assert.equal((await app.fetch(new Request(account.url+'&step=password',{headers:{cookie}}))).status,200,'explicit setup step is preserved');
 assert.equal((await app.fetch(new Request(account.url))).status,200,'expired or missing sessions show normal password login');
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_tokens').first()).n,0);assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_codes').first()).n,0);
});

test('order linkage prefers the normalized legacy mailbox over a shared telephone number',async t=>{
 const {env}=await fixture(t);const {resolveOrderLink}=await import('../src/customers.mjs');
 const link=source=>resolveOrderLink(env,{source});
 const first=await link({name:'Erste Person',email:'other@example.invalid',phone:'0740012345'});await env.DB.batch(first.statements);
 const second=await link({name:'Zweite Person',email,phone:'0740012345'});await env.DB.batch(second.statements);assert.notEqual(first.customerId,second.customerId);
 await env.DB.prepare("UPDATE customers SET data=json_set(json_remove(data,'$.emailKey'),'$.email',?) WHERE id=?").bind(' '+email.toUpperCase()+' ',second.customerId).run();
 assert.equal((await link({name:'Zweite Person',email,phone:'0740012345'})).customerId,second.customerId);
});

test('loopback HTTP test session stays separate from HTTPS and survives another request',async t=>{
 const {env}=await fixture(t);env.PANEL_ORIGIN='http://localhost';env.NODE_ENV='test';const app=await createApplication(env);
 const url=await createCustomerSetupLink(env,email,'test-http');
 const submit=(path,data,cookie='')=>app.fetch(new Request(env.PANEL_ORIGIN+'/auth/customer/'+path,{method:'POST',headers:{origin:env.PANEL_ORIGIN,'content-type':'application/json',cookie},body:JSON.stringify(data)}));
 const grant=await submit('link',{token:tokenFrom(url)});const saved=await submit('password',{password,confirmation:password},cookieFrom(grant));assert.equal(saved.status,200);
 const cookie=cookieFrom(saved);assert.match(cookie,/^wg-test-session=/);assert.doesNotMatch(saved.headers.get('set-cookie'),/; Secure/);
 assert.equal(await sessionIdentity(env,new Request(env.PANEL_ORIGIN,{headers:{cookie}})),email);
 assert.equal(await sessionIdentity(env,new Request(origin,{headers:{cookie}})),null);
});
