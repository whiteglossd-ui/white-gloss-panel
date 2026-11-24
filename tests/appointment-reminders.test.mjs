import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import webPush from 'web-push';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {dueAppointmentStages,sendAppointmentReminders} from '../server/appointment-reminders.mjs';
import {notifyOwner} from '../server/push.mjs';
import {remindDueTasks} from '../server/mailbox.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t){
  const sends=[],keys=webPush.generateVAPIDKeys();
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,16).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('shell')},PUSH_ADAPTERS:{generateVAPIDKeys:async()=>keys,send:async input=>{sends.push(JSON.parse(input.payload));}}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:'POST',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:JSON.stringify(body)}));
  assert.equal((await call('/api/push/setup',{})).status,200);
  assert.equal((await call('/api/push/subscription',{endpoint:'https://push.example.invalid/device',expirationTime:null,keys:{p256dh:Buffer.alloc(65,1).toString('base64url'),auth:Buffer.alloc(16,2).toString('base64url')}})).status,200);
  const id=randomUUID(),order={id,wg:'WG-000071',status:'Termin verbindlich',synthetic:false,source:{name:'Test'},appointment:{start:'2035-06-20T08:00:00.000Z',confirmation:{at:'2035-06-01T10:00:00.000Z'}}};
  await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,order.wg,order.status,JSON.stringify(order),new Date().toISOString(),'test','fixture').run();
  const save=async()=>{order.version=(order.version??1)+1;return env.DB.prepare('UPDATE orders SET status=?,data=?,version=version+1,updated_at=? WHERE id=?').bind(order.status,JSON.stringify(order),new Date().toISOString(),id).run();};
  return {env,sends,id,order,save,call};
}

test('confirmed appointment sends 3, 2, 1 days ahead and on the morning once per stage',async t=>{
  const f=await fixture(t);
  const moments=['2035-06-17T06:00:00Z','2035-06-18T06:00:00Z','2035-06-19T06:00:00Z','2035-06-20T06:00:00Z'];
  assert.equal(await sendAppointmentReminders(f.env,new Date('2035-06-17T05:59:00Z')),0);
  for(const moment of moments){assert.equal(await sendAppointmentReminders(f.env,new Date(moment)),1);assert.equal(await sendAppointmentReminders(f.env,new Date(moment)),0);}
  assert.deepEqual(f.sends.map(item=>item.body.split(':')[0]),['Termin in 3 Tagen','Termin in 2 Tagen','Termin morgen','Termin heute']);
  assert.ok(f.sends.every(item=>item.url==='/#auftrag='+f.id&&item.body.includes('WG-000071')));
  assert.deepEqual(f.sends.map(item=>item.urgent),[false,false,false,true]);
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM appointment_reminders WHERE state='accepted'").first()).n,4);
});

test('rescheduling and cancellation prevent stale appointment notifications',async t=>{
  const f=await fixture(t);
  assert.equal(await sendAppointmentReminders(f.env,new Date('2035-06-17T06:00:00Z')),1);
  f.order.appointment.start='2035-06-22T08:00:00.000Z';await f.save();
  assert.equal(await sendAppointmentReminders(f.env,new Date('2035-06-18T06:00:00Z')),0);
  assert.equal(await sendAppointmentReminders(f.env,new Date('2035-06-19T06:00:00Z')),1);
  f.order.status='Storniert';await f.save();
  assert.equal(await sendAppointmentReminders(f.env,new Date('2035-06-20T06:00:00Z')),0);
  assert.equal(f.sends.length,2);
});

test('Berlin calendar days decide reminder stages across DST, with no proposed appointment push',()=>{
  const order={wg:'WG-000001',status:'Termin verbindlich',synthetic:false,appointment:{start:'2035-03-25T08:00:00Z'}};
  assert.deepEqual(dueAppointmentStages(order,new Date('2035-03-22T07:00:00Z')),['d3']);
  assert.deepEqual(dueAppointmentStages(order,new Date('2035-03-22T21:00:00Z')),[]);
  assert.deepEqual(dueAppointmentStages(order,new Date('2035-03-25T07:00:00Z')),['morning']);
  const early={...order,appointment:{start:'2035-03-25T05:00:00Z'}};
  assert.deepEqual(dueAppointmentStages(early,new Date('2035-03-25T04:00:00Z')),['morning']);
  assert.deepEqual(dueAppointmentStages(early,new Date('2035-03-25T05:00:00Z')),[]);
  assert.deepEqual(dueAppointmentStages({...order,status:'Angenommen'},new Date('2035-03-22T07:00:00Z')),[]);
});

test('important task push identifies the task and marks the notification as urgent',async t=>{
  const f=await fixture(t),id=randomUUID();
  assert.equal((await notifyOwner(f.env,'task',{id,title:'Rückruf zur Fahrzeugabholung',wg:'WG-000071',important:true})).sent,1);
  assert.deepEqual(f.sends[0],{title:'White Gloss',body:'Aufgabe fällig: Rückruf zur Fahrzeugabholung · WG-000071',url:'/#tasks',tag:'wg-task-'+id,kind:'task',urgent:true});
});

test('scheduled task reminder includes title and linked order in its push',async t=>{
  const f=await fixture(t);
  const saved=await f.call('/api/mailbox/task',{title:'Kunde zur Abholung anrufen',due:'2035-06-17',time:'08:00',remind:true,important:true,orderId:f.id});
  assert.equal(saved.status,200,await saved.clone().text());
  assert.equal(await remindDueTasks(f.env,new Date('2035-06-17T06:00:00Z')),1);
  assert.equal(f.sends[0].body,'Aufgabe fällig: Kunde zur Abholung anrufen · WG-000071');
  assert.equal(f.sends[0].urgent,true);
});

test('service worker displays detailed appointment push and opens the matching order',async()=>{
  const listeners=new Map(),shown=[],opened=[],messages=[];
  const self={location:{origin},addEventListener:(type,listener)=>listeners.set(type,listener),registration:{showNotification:async(title,options)=>shown.push({title,options})},clients:{matchAll:async()=>[{focused:true,postMessage:value=>messages.push(value)}],openWindow:async url=>opened.push(url)}};
  runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,caches:{},fetch,URL,Response});
  const id=randomUUID(),payload={title:'White Gloss',body:'Termin heute: WG-000071 · 20.06.2035, 10:00',url:'/#auftrag='+id,tag:'wg-appointment-'+id+'-morning',kind:'appointment',urgent:true};
  let pending;listeners.get('push')({data:{json:()=>payload},waitUntil:promise=>{pending=promise;}});await pending;
  assert.equal(shown.length,1);assert.equal(shown[0].options.requireInteraction,true);assert.ok(shown[0].options.vibrate.length);
  assert.equal(messages.length,1);assert.equal(messages[0].type,'wg-appointment-alarm');assert.equal(messages[0].tag,payload.tag);
  self.clients.matchAll=async()=>[];
  listeners.get('notificationclick')({notification:{data:{url:payload.url},close(){}},waitUntil:promise=>{pending=promise;}});await pending;
  assert.deepEqual(opened,[origin+payload.url]);
});
