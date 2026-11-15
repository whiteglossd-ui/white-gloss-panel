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

test('expired setup link can be explicitly replaced once without extending the old link or requiring a code',async t=>{
 const env=await fixture(t),now=Date.now(),old=await createCustomerSetupLink(env,email,'expired-receipt',now-86400001);
 assert.equal((await customerAuth(env,post('link',{token:tokenFrom(old)}),now)).status,401);
 const requests=await Promise.all([customerAuth(env,post('request',{email,purpose:'setup-link'}),now),customerAuth(env,post('request',{email:email.toUpperCase(),purpose:'setup-link'}),now)]);
 assert.deepEqual(await requests[0].json(),await requests[1].json());
 const queued=await env.DB.prepare('SELECT * FROM auth_customer_codes').first(),unusedCode=await unprotect(env,queued.payload);assert.equal(queued.purpose,'setup-link');
 const mails=[];t.mock.method(globalThis,'fetch',async(_url,options)=>{mails.push({body:JSON.parse(options.body),key:options.headers['Idempotency-Key']});return Response.json({id:'synthetic-renewed-link'});});
 await deliverCustomerCodes(env,now);await deliverCustomerCodes(env,now+1);assert.equal(mails.length,1);assert.deepEqual(mails[0].body.to,[email]);assert.equal(mails[0].key,'wg-account-'+queued.id);
 assert.doesNotMatch(mails[0].body.text,/PIN|Bestätigungscode/);assert.match(mails[0].body.text,/24 Stunden|keinen Auftrag oder Termin/);
 const url=/https:\/\/\S+/.exec(mails[0].body.text)[0],fresh=tokenFrom(url);assert.notEqual(fresh,tokenFrom(old));
 assert.equal((await env.DB.prepare('SELECT expires_at FROM auth_customer_setup_links WHERE receipt_id=?').bind('self-setup-'+queued.id).first()).expires_at,now+86400000);
 assert.equal((await customerAuth(env,post('verify',{email,code:unusedCode}),now)).status,401,'link renewal never exposes the unused internal code as a grant');
 assert.equal((await customerAuth(env,post('link',{token:tokenFrom(old)}),now)).status,401);
 assert.equal((await customerAuth(env,post('link',{token:fresh}),now+86400000)).status,401,'renewed link expires after exactly24 hours');
 const grant=await customerAuth(env,post('link',{token:fresh}),now);assert.equal(grant.status,200);
 assert.equal((await customerAuth(env,post('link',{token:fresh}),now)).status,401,'renewed link is also single-use');
 const cookie=grant.headers.get('set-cookie').split(';')[0];assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 assert.equal((await customerAuth(env,post('login',{email,password}),now)).status,200);
});

test('link renewal responses are neutral for unknown and existing-password accounts, preserving the password',async t=>{
 const env=await fixture(t),now=Date.now(),url=await createCustomerSetupLink(env,email,'existing-account',now);
 const grant=await customerAuth(env,post('link',{token:tokenFrom(url)}),now),cookie=grant.headers.get('set-cookie').split(';')[0];
 assert.equal((await customerAuth(env,post('password',{password,confirmation:password},cookie),now)).status,200);
 const before=await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first();
 const known=await customerAuth(env,post('request',{email,purpose:'setup-link'}),now),unknown=await customerAuth(env,post('request',{email:'unknown@example.invalid',purpose:'setup-link'}),now);
 assert.deepEqual(await known.json(),await unknown.json());let sent=0;t.mock.method(globalThis,'fetch',async()=>{sent++;throw Error('No renewal for an existing password or unknown account');});
 await deliverCustomerCodes(env,now);assert.equal(sent,0);assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_codes').first()).n,0);
 assert.deepEqual(await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first(),before);
});

test('uncertain replacement-link email is retained and never automatically duplicated',async t=>{
 const env=await fixture(t),now=Date.now();await customerAuth(env,post('request',{email,purpose:'setup-link'}),now);
 let sent=0;t.mock.method(globalThis,'fetch',async()=>{sent++;throw Error('Synthetic timeout after provider may have accepted');});
 await deliverCustomerCodes(env,now);await deliverCustomerCodes(env,now+1000);
 await customerAuth(env,post('request',{email,purpose:'setup-link'}),now+1000);await deliverCustomerCodes(env,now+2000);
 assert.equal(sent,1);assert.equal((await env.DB.prepare('SELECT state FROM auth_customer_codes').first()).state,'unknown');
 assert.equal((await env.DB.prepare('SELECT count(*) n FROM auth_customer_setup_links').first()).n,1);
});
