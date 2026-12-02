import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect,background,getOrder} from '../src/worker.mjs';
import {invoiceResultHTML} from '../dist/client/invoice-ui.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t,change={}){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex'),id=randomUUID(),at=new Date().toISOString();
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const order={id,wg:'WG-REVIEW-TEST',version:1,synthetic:false,status:'Erledigt',source:{name:'Testkunde',email:'customer@example.invalid',reviewConsent:true},completedAt:'2026-01-01T12:00:00Z',invoice:{provider:'qonto',id:'synthetic-invoice',number:'WG-REVIEW-TEST',status:'paid',mode:'paid',issueDate:'2026-01-01',totalCents:11900,openCents:0},notes:[],payments:[],...change};
  await env.DB.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,order.wg,null,1,order.status,JSON.stringify(order),at,'test','fixture',Number(order.synthetic)).run();
  for(const [key,value] of Object.entries({emailVerified:true,sendApproved:true,backgroundApproved:true,sender:'White Gloss <sender@example.invalid>',reviewUrl:'https://example.invalid/review',resendKey:await protect(env,'synthetic-secret')}))await setting(env,key,value);
  const headers={origin,cookie:'__Host-wg-session='+raw};
  const call=(path,body,override={})=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...(body===undefined?{}:{'Content-Type':'application/json'}),...override},body:body===undefined?undefined:JSON.stringify(body)}));
  const send=(input={confirmed:true},version=1,override={})=>call('/api/action',{id,version,action:'reviewMail',input},override);
  const view=async()=>{const response=await call('/api/order/'+id);assert.equal(response.status,200);return response.json();};
  return {env,app,id,order,call,send,view};
}
const mockSend=(t,{fail=false}={})=>{const sent=[];t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(String(url),'https://api.resend.com/emails');assert.equal(options.method,'POST');assert.equal(options.redirect,'manual');sent.push({key:options.headers['Idempotency-Key'],body:JSON.parse(options.body)});if(fail)throw Error('SECRET synthetic provider error');return Response.json({id:'synthetic-provider-id'});});return sent;};

test('invoice review button sends one configured link with consent and reports provider acceptance only',async t=>{
  const f=await fixture(t),sent=mockSend(t);const before=await f.view();assert.equal(before.reviewMailInfo.canSend,true);assert.match(invoiceResultHTML(before),/data-click="reviewMail"/);
  const response=await f.send();assert.equal(response.status,200,await response.clone().text());const result=await response.json();assert.equal(result.reviewMailInfo.state,'sent');assert.equal(result.reviewMailInfo.canSend,false);assert.match(result.message,/Versanddienst angenommen/);assert.match(result.message,/noch nicht bestätigt/);
  assert.equal(sent.length,1);assert.equal(sent[0].key,'wg-'+f.id+'-review');assert.deepEqual(sent[0].body.to,['customer@example.invalid']);assert.match(sent[0].body.text,/https:\/\/example.invalid\/review/);assert.equal(sent[0].body.attachments,undefined);
  assert.deepEqual((await getOrder(f.env,f.id)).invoice,f.order.invoice);assert.doesNotMatch(invoiceResultHTML(await f.view()),/data-click="reviewMail"/);
  assert.equal((await f.send()).status,200);await background(f.env);assert.equal(sent.length,1);
});
test('parallel manual clicks and a due automatic review share one job and provider idempotency key',async t=>{
  const f=await fixture(t),sent=mockSend(t);
  const responses=await Promise.all([f.send(),f.send(),background(f.env)]);assert.equal(responses[0].status,200);assert.equal(responses[1].status,200);assert.equal(sent.length,1);
  const jobs=(await f.env.DB.prepare("SELECT * FROM jobs WHERE order_id=? AND kind='review'").bind(f.id).all()).results;assert.equal(jobs.length,1);assert.equal(jobs[0].state,'sent');
});
test('uncertain provider result remains visible and blocks another manual or automatic send',async t=>{
  const f=await fixture(t),sent=mockSend(t,{fail:true});const response=await f.send();assert.equal(response.status,502);assert.doesNotMatch(await response.text(),/SECRET/);
  const view=await f.view();assert.equal(view.reviewMailInfo.state,'unknown');assert.equal(view.reviewMailInfo.canSend,false);assert.match(view.reviewMailInfo.message,/Anbieterstatus prüfen/);
  assert.equal((await f.send()).status,200);await background(f.env);assert.equal(sent.length,1);
});
test('review action rejects absent confirmation, stale views, nonowners and foreign origins before sending',async t=>{
  const f=await fixture(t),sent=mockSend(t);
  assert.equal((await f.send({})).status,400);assert.equal((await f.send({confirmed:true},0)).status,409);
  assert.equal((await f.send({confirmed:true},1,{origin:'https://foreign.example.invalid'})).status,403);
  const raw=randomBytes(32).toString('hex');await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'customer@example.invalid',Date.now()+3600000,Date.now()).run();
  assert.equal((await f.send({confirmed:true},1,{cookie:'__Host-wg-session='+raw})).status,403);assert.equal(sent.length,0);
});
for(const [label,change] of [
  ['missing consent',{source:{name:'Customer',email:'customer@example.invalid',reviewConsent:false}}],
  ['missing email',{source:{name:'Customer',email:'',reviewConsent:true}}],
  ['no invoice',{invoice:null}],['draft invoice',{invoice:{provider:'qonto',number:'draft',status:'draft'}}],['cancelled invoice',{invoice:{provider:'qonto',number:'cancelled',status:'canceled'}}],
  ['synthetic order',{synthetic:true}],['blocked record',{recordsRestriction:{status:'blocked'}}],['trashed record',{trash:{deletedAt:'2026-01-01T00:00:00Z'}}],['cancelled order',{status:'Storniert'}]
])test('review send is unavailable for '+label,async t=>{
  const f=await fixture(t,change),sent=mockSend(t);const response=await f.send();assert.equal(response.status,409,await response.clone().text());assert.equal(sent.length,0);const info=(await f.view()).reviewMailInfo;if(change.invoice!==null)assert.equal(info.canSend,false);
});
for(const value of ['', 'http://example.invalid/review','javascript:alert(1)','https://user:password@example.invalid/review'])test('review link must be a configured HTTPS URL without credentials: '+value.replace(/password/g,'…'),async t=>{
  const f=await fixture(t),sent=mockSend(t);await setting(f.env,'reviewUrl',value);assert.equal((await f.send()).status,409);assert.equal((await f.view()).reviewMailInfo.canSend,false);assert.equal(sent.length,0);
});
test('missing sending approval blocks review without creating a job or resetting customer consent',async t=>{
  const f=await fixture(t),sent=mockSend(t);await setting(f.env,'sendApproved',false);assert.equal((await f.send()).status,409);assert.equal((await getOrder(f.env,f.id)).source.reviewConsent,true);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0);assert.equal(sent.length,0);
});

test('a confirmed invoice-specific PayPal link does not mark the invoice paid or contact a provider',async t=>{
  const invoice={provider:'qonto',id:'sandbox-invoice',number:'WG-REVIEW-TEST',status:'unpaid',mode:'invoice',issueDate:'2026-01-01',totalCents:11900};
  const f=await fixture(t,{invoice}),received=[];
  t.mock.method(globalThis,'fetch',async()=>{received.push(true);throw Error('No external call expected');});
  const action=(input,version=1)=>f.call('/api/action',{id:f.id,version,action:'invoicePayPalLink',input});
  const url='https://www.paypal.com/ncp/payment/SANDBOX123';
  assert.equal((await action({url:'https://paypal.com.example.invalid/ncp/payment/SANDBOX123',amountCents:11900,confirmed:true})).status,400);
  assert.equal((await action({url,amountCents:9900,confirmed:true})).status,409);
  assert.equal((await action({url,amountCents:11900,confirmed:false})).status,409);
  const added=await action({url,amountCents:11900,confirmed:true});
  assert.equal(added.status,200,await added.clone().text());
  const view=await f.view();
  assert.equal(view.invoiceInfo.paypalUrl,url);
  assert.equal(view.invoice.status,'unpaid');
  assert.deepEqual(view.payments,[]);
  assert.equal(received.length,0);
  assert.equal((await action({remove:true},view.version)).status,200);
  assert.equal((await f.view()).invoiceInfo.paypalUrl,null);
});
