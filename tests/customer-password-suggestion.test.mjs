import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {createCustomerSetupLink,customerAuth} from '../server/customer-auth.mjs';
import {generateCustomerPassword,CUSTOMER_PASSWORD_ALPHABET} from '../server/customer-password.mjs';

const origin='https://panel.example.invalid',email='customer@example.invalid';
const post=(action,data,cookie)=>new Request(origin+'/auth/customer/'+action,{method:'POST',headers:{origin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(data)});
const cookieFrom=response=>response.headers.get('set-cookie').split(';')[0];
async function grant(t){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 t.after(async()=>{await chatNotificationsSettled();env.DB.close();});await createApplication(env);
 await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind('order','WG-SYNTHETIC','Preise prüfen',JSON.stringify({source:{email},synthetic:false}),new Date().toISOString(),'test','fixture').run();
 const now=Date.now(),url=await createCustomerSetupLink(env,email,'receipt-suggest',now);
 const token=new URLSearchParams(new URL(url).hash.slice(1)).get('setup');
 const cookie=cookieFrom(await customerAuth(env,post('link',{token}),now));
 return {env,now,cookie};
}

test('generated customer passwords are 7 readable letters and digits from a CSPRNG',()=>{
 const seen=new Set();
 for(let index=0;index<2000;index++){
  const value=generateCustomerPassword();seen.add(value);
  assert.match(value,/^[A-Za-z2-9]{7}$/);assert.match(value,/[A-Za-z]/);assert.match(value,/[2-9]/);
  assert.doesNotMatch(value,/[0OoQ1lIg]/,'no easily confused characters');
 }
 assert.equal(CUSTOMER_PASSWORD_ALPHABET.length,54);assert.equal(new Set(CUSTOMER_PASSWORD_ALPHABET).size,54);
 assert.ok(seen.size>1990,'no repeated values in a small sample');
});

test('only the server-suggested 7-character password is accepted; own passwords keep 15 characters',async t=>{
 const {env,now,cookie}=await grant(t);
 assert.equal((await customerAuth(env,post('suggest',{}),now)).status,401,'no grant, no suggestion');
 const first=await (await customerAuth(env,post('suggest',{},cookie),now)).json();
 const second=await (await customerAuth(env,post('suggest',{},cookie),now)).json();
 assert.match(second.password,/^[A-Za-z2-9]{7}$/);
 const stored=await env.DB.prepare('SELECT suggested_digest FROM auth_customer_setup_links').first();
 assert.match(stored.suggested_digest,/^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(stored).includes(second.password),'password is not stored in clear text');
 const short='Ab3cdEf'===second.password?'Bc4deFg':'Ab3cdEf';
 assert.equal((await customerAuth(env,post('password',{password:short,confirmation:short},cookie),now)).status,400,'a random short password is rejected');
 if(first.password!==second.password)assert.equal((await customerAuth(env,post('password',{password:first.password,confirmation:first.password},cookie),now)).status,400,'an older suggestion is replaced');
 const saved=await customerAuth(env,post('password',{password:second.password,confirmation:second.password},cookie),now);
 assert.equal(saved.status,200);
 assert.equal((await env.DB.prepare('SELECT suggested_digest FROM auth_customer_setup_links').first()).suggested_digest,null);
 const login=await customerAuth(env,post('login',{email,password:second.password}),now);
 assert.equal(login.status,200);
});
