import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createCustomerSetupLink,customerAuth,deliverCustomerCodes} from '../server/customer-auth.mjs';
import {protect,setting,unprotect} from '../src/worker.mjs';

const origin='https://panel.example.invalid',email='customer@example.invalid',password='Synthetic permanent account password';
const post=(action,data,cookie)=>new Request(origin+'/auth/customer/'+action,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(data)});
const tokenFrom=url=>new URLSearchParams(new URL(url).hash.slice(1)).get('setup');
async function fixture(t){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 t.after(()=>env.DB.close());await createApplication(env);
 await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind('order','WG-SYNTHETIC','Preise prüfen',JSON.stringify({source:{email},synthetic:false}),new Date().toISOString(),'test','fixture').run();
 for(const [key,value] of Object.entries({resendKey:await protect(env,'synthetic-key'),emailVerified:true,sendApproved:true,sender:'sender@example.invalid'}))await setting(env,key,value);
 return env;
}

// B-1 (Lars 22.12.2026): „setup-link“ ist aus. Anfragen laufen wie „access-link“: nur ein 24-Stunden-Link, nie ein Passwort per Mail.
const settled=async(list,n)=>{for(let i=0;i<400&&list.length<n;i++)await new Promise(r=>setTimeout(r,5));};
test('B-1: expired setup link is replaced once by a fresh 24-hour link, never by a mailed password',async t=>{
 const env=await fixture(t),now=Date.now(),old=await createCustomerSetupLink(env,email,'expired-receipt',now-86400001);
 assert.equal((await customerAuth(env,post('link',{token:tokenFrom(old)}),now)).status,401);
 const mails=[];t.mock.method(globalThis,'fetch',async(_url,options)=>{mails.push({body:JSON.parse(options.body),key:options.headers['Idempotency-Key']});return Response.json({id:'synthetic-access-mail'});});
 const requests=await Promise.all([customerAuth(env,post('request',{email,purpose:'setup-link'}),now),customerAuth(env,post('request',{email:email.toUpperCase(),purpose:'setup-link'}),now)]);
 assert.deepEqual(await requests[0].json(),await requests[1].json());
 const queued=await env.DB.prepare('SELECT * FROM auth_customer_codes').first();assert.equal(queued.purpose,'new-link');
 await deliverCustomerCodes(env,now);await deliverCustomerCodes(env,now+1);await settled(mails,1);
 assert.equal(mails.length,1);assert.deepEqual(mails[0].body.to,[email]);assert.equal(mails[0].key,'wg-account-'+queued.id);
 assert.doesNotMatch(mails[0].body.text,/Passwort: |PIN/);assert.match(mails[0].body.text,/24 Stunden gültig/);
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_credentials').first()).n,0,'no account before the customer sets a password');
 const fresh=/https:\/\/\S+/.exec(mails[0].body.text)[0];
 assert.equal((await customerAuth(env,post('link',{token:tokenFrom(old)}),now)).status,401);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(fresh)}),now);assert.equal(grant.status,200);
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},grant.headers.get('set-cookie').split(';')[0]),now)).status,200);
 assert.equal((await customerAuth(env,post('login',{email,password}),now)).status,200);
});

test('link renewal responses are neutral for unknown and existing-password accounts, preserving the password',async t=>{
 const env=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'existing-account',now);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(url)}),now),cookie=grant.headers.get('set-cookie').split(';')[0];
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 const before=await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first();
 const mails=[];t.mock.method(globalThis,'fetch',async(_url,options)=>{mails.push(JSON.parse(options.body));return Response.json({id:'synthetic-reset-mail'});});
 const known=await customerAuth(env,post('request',{email,purpose:'setup-link'}),now),unknown=await customerAuth(env,post('request',{email:'unknown@example.invalid',purpose:'setup-link'}),now);
 assert.deepEqual(await known.json(),await unknown.json());
 await deliverCustomerCodes(env,now);await settled(mails,1);
 // Bestehendes Passwort: wie „Passwort vergessen?“ nur ein Link; das Passwort ändert sich erst beim Speichern.
 assert.equal(mails.length,1);assert.deepEqual(mails[0].to,[email]);assert.doesNotMatch(mails[0].text,/Passwort: /);
 assert.deepEqual(await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first(),before);
 assert.equal((await env.DB.prepare("SELECT count(*) n FROM auth_customer_codes WHERE email='unknown@example.invalid'").first()).n,0);
});

test('uncertain replacement-link email is retained and never automatically duplicated',async t=>{
 const env=await fixture(t),now=Date.now();
 let sent=0;t.mock.method(globalThis,'fetch',async()=>{sent++;throw Error('Synthetic timeout after provider may have accepted');});
 await customerAuth(env,post('request',{email,purpose:'setup-link'}),now);
 await deliverCustomerCodes(env,now);await deliverCustomerCodes(env,now+1000);
 await customerAuth(env,post('request',{email,purpose:'setup-link'}),now+1000);await deliverCustomerCodes(env,now+2000);
 for(let i=0;i<400&&sent<1;i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(sent,1);assert.equal((await env.DB.prepare('SELECT state FROM auth_customer_codes').first()).state,'unknown');
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_credentials').first()).n,0,'no account without the customer; recovery is a new link request');
});

test('self-service reset link replaces the password only on save and then returns to login on reuse',async t=>{
 const env=await fixture(t),now=Date.now();
 const setup=await createCustomerSetupLink(env,email,'registration',now);
 const redeem=async url=>(await customerAuth(env,post('link',{token:tokenFrom(url)}),now)).headers.get('set-cookie').split(';')[0];
 const save=(value,cookie)=>customerAuth(env,post('password',{password:value,confirmation:value},cookie),now);
 assert.equal((await save(password,await redeem(setup))).status,200);
 let resolveMessage;
 const sent=new Promise(resolve=>{resolveMessage=resolve;});
 t.mock.method(globalThis,'fetch',async(_url,options)=>{resolveMessage(JSON.parse(options.body));return Response.json({id:'synthetic-reset'});});
 const requested=await customerAuth(env,post('request',{email:' '+email.toUpperCase()+' ',purpose:'access-link'}),now);
 assert.equal(requested.status,200);
 const mail=await sent;assert.deepEqual(mail.to,[email]);const url=mail.text.match(/https:\/\/[^\s]+/)[0];
 const next=password+' erneut',cookie=await redeem(url);
 assert.equal((await customerAuth(env,post('login',{email,password}),now)).status,200);
 assert.equal((await save(next,cookie)).status,200);
 assert.equal((await customerAuth(env,post('login',{email,password}),now)).status,401);
 assert.equal((await customerAuth(env,post('login',{email,password:next}),now)).status,200);
 const used=await customerAuth(env,post('link-status',{token:tokenFrom(url)}),now);
 assert.equal(used.headers.get('set-cookie'),null);assert.equal((await used.json()).login,true);
});
