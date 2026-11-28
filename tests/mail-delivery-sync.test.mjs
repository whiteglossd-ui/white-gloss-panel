import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {protect,setting} from '../src/worker.mjs';
import {syncMailDeliveries,mailDeliveryProblems,acknowledgeMailProblem,nextMailCheck} from '../server/mail-delivery-sync.mjs';
import {overviewWork} from '../server/overview-work.mjs';
import {buildActionCenter} from '../public/action-center.mjs';

const origin='https://panel.example.invalid',email='customer@example.invalid',MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
async function fixture(t,{verified=true}={}){
 const env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{get:async()=>null}};
 t.after(async()=>{await chatNotificationsSettled();env.DB.close();});await createApplication(env);
 for(const [key,value] of Object.entries({resendKey:await protect(env,'synthetic-key'),emailVerified:verified,sendApproved:true,sender:'sender@example.invalid'}))await setting(env,key,value);
 await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES(?,?,?,?,?,?,?)').bind('order-1','WG-1001','Angebot offen',JSON.stringify({source:{email,name:'Synthetische Kundin'},synthetic:false}),new Date().toISOString(),'test','fixture').run();
 const now=Date.now(),sent=new Date(now-30*MIN).toISOString();
 const job=async(id,kind,providerId,state='sent',at=sent)=>env.DB.prepare('INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at,provider_id,detail) VALUES(?,?,?,?,?,?,?,?)').bind(id,'order-1',kind,state,at,at,providerId,'An den Versanddienst übergeben.').run();
 return {env,now,job};
}
const provider=(t,events)=>{const calls=[];t.mock.method(globalThis,'fetch',async(url,options)=>{calls.push({url,method:options.method});const id=decodeURIComponent(url.split('/').pop()),event=events[id];if(typeof event==='number')return new Response('{}',{status:event});return Response.json({id,to:[email],last_event:event});});return calls;};

test('schedule: frequent at first, daily after acceptance, never after a final problem or 7 days',()=>{
 const now=Date.now();
 assert.equal(nextMailCheck('sent',now-10*MIN,now),now+15*MIN);
 assert.equal(nextMailCheck('delivery_delayed',now-5*HOUR,now),now+HOUR);
 assert.equal(nextMailCheck('sent',now-3*DAY,now),now+12*HOUR);
 assert.equal(nextMailCheck('delivered',now-HOUR,now),now+DAY);
 for(const status of ['bounced','suppressed','complained','failed','canceled'])assert.equal(nextMailCheck(status,now-HOUR,now),null);
 assert.equal(nextMailCheck('sent',now-8*DAY,now),null);
 assert.equal(nextMailCheck('unchecked',now-HOUR,now,3),null);
});

test('background check reads Resend only, records bounces as admin hints and never resends',async t=>{
 const {env,now,job}=await fixture(t);
 await job('offer','offer','prov-bounce');await job('invoice-mail','invoice-mail','prov-ok');
 await job('fresh','review','prov-fresh','sent',new Date(now-MIN).toISOString());
 await job('calendar-sync','calendar-sync','prov-calendar');
 const calls=provider(t,{'prov-bounce':'bounced','prov-ok':'delivered','prov-fresh':'delivered'});
 const result=await syncMailDeliveries(env,now,{spacing:0});
 assert.deepEqual(result,{checked:2,problems:1,error:null});
 assert.ok(calls.every(call=>call.method==='GET'&&call.url.startsWith('https://api.resend.com/emails/')),'read-only provider access');
 assert.deepEqual(calls.map(call=>call.url.split('/').pop()).sort(),['prov-bounce','prov-ok'],'fresh mails wait 5 minutes; calendar jobs are not mail');
 const states=(await env.DB.prepare('SELECT id,state,detail FROM jobs ORDER BY id').all()).results;
 assert.equal(states.find(row=>row.id==='offer').state,'sent','job state stays, so nothing is retried automatically');
 assert.match(states.find(row=>row.id==='offer').detail,/^Nicht zugestellt/);
 const {problems}=await mailDeliveryProblems(env);assert.equal(problems.length,1);assert.equal(problems[0].wg,'WG-1001');assert.equal(problems[0].label,'Angebot & Termin');
 const work=await overviewWork(env);assert.equal(work.mailProblems.length,1);assert.equal(work.mailCheck.problems,1);
 const center=buildActionCenter([],new Date(now),{finance:work});const item=center.items.find(entry=>entry.kind==='mail-problem');
 assert.ok(item);assert.equal(item.level,'overdue');assert.match(item.label,/nicht zugestellt/);assert.equal(item.orderId,'order-1');
 // A second run does not touch the final bounce again; the delivered mail waits a day.
 calls.length=0;await syncMailDeliveries(env,now+20*MIN,{spacing:0});assert.deepEqual(calls.map(call=>call.url.split('/').pop()),['prov-fresh']);
 calls.length=0;await syncMailDeliveries(env,now+DAY+30*MIN,{spacing:0});assert.deepEqual(calls.map(call=>call.url.split('/').pop()).sort(),['prov-fresh','prov-ok']);
 assert.equal(await acknowledgeMailProblem(env,'offer',now),true);assert.equal((await mailDeliveryProblems(env)).problems.length,0);
 assert.equal(await acknowledgeMailProblem(env,'offer',now),false);
});

test('a later spam complaint reopens an acknowledged hint',async t=>{
 const {env,now,job}=await fixture(t);await job('offer','offer','prov-1');
 const events={'prov-1':'delivered'};provider(t,events);
 await syncMailDeliveries(env,now,{spacing:0});assert.equal((await mailDeliveryProblems(env)).problems.length,0);
 await acknowledgeMailProblem(env,'offer',now);
 events['prov-1']='complained';await syncMailDeliveries(env,now+DAY+MIN,{spacing:0});
 const {problems}=await mailDeliveryProblems(env);assert.equal(problems.length,1);assert.equal(problems[0].status,'complained');
});

test('a sending-only API key stops the run once and shows one clear hint',async t=>{
 const {env,now,job}=await fixture(t);await job('a','offer','prov-a');await job('b','review','prov-b');
 const calls=provider(t,{'prov-a':403,'prov-b':403});
 const result=await syncMailDeliveries(env,now,{spacing:0});
 assert.equal(calls.length,1);assert.equal(result.checked,0);assert.match(result.error,/Leseberechtigung/);
 const work=await overviewWork(env);const item=buildActionCenter([],new Date(now),{finance:work}).items.find(entry=>entry.kind==='mail-check');
 assert.ok(item);assert.equal(item.view,'system');
});

test('without a verified email provider nothing is contacted',async t=>{
 const {env,now,job}=await fixture(t,{verified:false});await job('a','offer','prov-a');
 const calls=provider(t,{});assert.deepEqual(await syncMailDeliveries(env,now,{spacing:0}),{checked:0,problems:0,error:null});assert.equal(calls.length,0);
});

test('many recent non-mail jobs never starve the mail batch',async t=>{
 const {env,now,job}=await fixture(t);await job('offer','offer','prov-bounce','sent',new Date(now-2*HOUR).toISOString());
 await env.DB.prepare("INSERT INTO orders(id,wg,status,data,updated_at,actor,action) VALUES('order-2','WG-1002','Angebot offen','{\"source\":{}}',?,'test','fixture')").bind(new Date().toISOString()).run();
 for(let index=0;index<45;index++)await env.DB.prepare("INSERT INTO jobs(id,order_id,kind,state,created_at,updated_at,provider_id) VALUES(?,?,?,?,?,?,?)").bind('cal2-'+index,'order-2','calendar-sync-'+index,'sent',new Date(now-10*MIN).toISOString(),new Date(now-10*MIN).toISOString(),'event-'+index).run();
 provider(t,{'prov-bounce':'bounced'});
 assert.deepEqual(await syncMailDeliveries(env,now,{spacing:0}),{checked:1,problems:1,error:null});
});
