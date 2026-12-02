import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {calendarOffsetFor,calendarWorkspaceHTML} from '../public/calendar-ui.js';
import {dailyBriefing,plannerRange} from '../public/day-planner.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',day='2026-03-29';
const root='/api/day-planner',range='?from=2026-03-01&to=2026-04-04';
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,21).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('asset')}};
  const app=await createApplication(env);t.after(()=>env.DB.close());
  async function session(email){
    const raw=randomBytes(32).toString('hex');
    await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();
    return '__Host-wg-session='+raw;
  }
  const cookie=await session(owner),customer=await session('customer@example.invalid');
  return {env,customer,call:(path,body,headers={})=>app.fetch(new Request(origin+path,{
    method:body===undefined?'GET':'POST',headers:{origin,cookie,...(body===undefined?{}:{'content-type':'application/json'}),...headers},
    body:body===undefined?undefined:JSON.stringify(body)
  }))};
}
const entry={day,category:'private',kind:'event',title:'Privater Testtermin',start:'09:15',end:'10:15',note:'Nur intern'};
test('planner entries persist, are owner-only and live/test stay separate',async t=>{
  const {call,env,customer}=await fixture(t);
  assert.equal((await call(root+range,undefined,{cookie:''})).status,401);
  assert.equal((await call(root+range,undefined,{cookie:customer})).status,403);
  assert.equal((await call(root,entry,{origin:'https://example.invalid'})).status,403);
  for(const payload of [{...entry,day:'2026-02-31'},{...entry,category:'green'},{...entry,end:'08:15'},{...entry,orderId:'520fea46-68af-4ca7-b13d-3ea37aa35b10'}])assert.equal((await call(root,payload)).status,400);
  const added=await call(root,entry);assert.equal(added.status,200);const {id}=await added.json();
  assert.equal((await call(root+'?test=true',{...entry,id})).status,404);
  assert.equal((await call(root,{...entry,id,category:'bad-seven',kind:'note',title:'Aktualisiert'})).status,200);
  assert.equal((await call(root, {...entry,id,category:'work',orderId:'520fea46-68af-4ca7-b13d-3ea37aa35b10'})).status,404);
  const snapshot=await call(root+range);
  assert.equal(snapshot.headers.get('cache-control'),'no-store');
  assert.deepEqual((await snapshot.json()).entries,[{...entry,id,category:'bad-seven',kind:'note',title:'Aktualisiert',orderId:null,wg:null}]);
  assert.deepEqual((await (await call(root+range+'&test=true')).json()).entries,[]);
  assert.equal((await call(root+'/delete?test=true',{id})).status,404);
  assert.equal((await call(root+'/delete',{id})).status,200);
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM orders').first()).n,0);
});
test('existing mailbox tasks appear without duplication and use the same completion state',async t=>{
  const {call}=await fixture(t);
  const response=await call('/api/mailbox/task',{title:'Fahrzeug abholen',body:'Schlüssel',due:day,time:'14:30'});
  assert.equal(response.status,200);const {id}=await response.json();
  assert.equal((await call('/api/mailbox/task',{title:'Offen ohne Datum'})).status,200);
  assert.equal((await call('/api/mailbox/task?test=true',{title:'Testaufgabe',due:day})).status,200);
  const view=async()=>await (await call(root+range)).json();
  assert.deepEqual((await view()).tasks.map(task=>[task.id,task.start,task.note,task.done]),[[id,'14:30','Schlüssel',0]]);
  assert.equal((await view()).undated,1);
  assert.equal((await call('/api/mailbox/task/done',{id,done:true})).status,200);
  assert.equal((await view()).tasks[0].done,1);
  assert.equal((await call(root+'?from=2026-03-01&to=2026-12-01')).status,400);
});
test('briefing uses Berlin date, omits suggestions and avoids double-counting linked jobs',()=>{
  const confirmed={id:'job',wg:'WG-TEST',status:'Termin verbindlich',source:{name:'Muster'},appointment:{start:'2026-03-28T23:30:00Z'}};
  const data={entries:[{day,kind:'event',orderId:'job'},{day,kind:'note'},{day,kind:'event',title:'Privat',start:'12:00'}],tasks:[{day,title:'Aufgabe',start:'08:30'},{day,done:true}],undated:2};
  assert.deepEqual(dailyBriefing([confirmed,{...confirmed,status:'Angebot offen'}],data,day),{
    orderCount:1,entryCount:1,taskCount:1,undated:2,next:[{title:'WG-TEST · Muster',start:'00:30'},{title:'Aufgabe',start:'08:30'},{title:'Privat',start:'12:00'}]
  });
  assert.deepEqual(plannerRange(0,day),{from:'2026-02-23',to:'2026-04-05'});
});
test('month and timeline show mixed entries in time order and escape notes',()=>{
  const items=[{id:'early',day,category:'bad-seven',kind:'event',title:'Früh',start:'06:00'},{id:'late',day,category:'private',kind:'note',title:'Spät',start:'15:00',note:'<b>Intern</b>'}];
  const order={id:'job',wg:'WG-TEST',status:'Termin verbindlich',source:{name:'Muster'},appointment:{start:'2026-03-29T08:30:00Z',end:'2026-03-29T09:30:00Z'}};
  const html=calendarWorkspaceHTML([order],{offset:calendarOffsetFor(day),selectedDay:day,planner:{entries:items,tasks:[{id:'task',day,title:'Aufgabe',start:'11:00'}]}});
  const timeline=html.split('class="schedule-day-list"')[1];
  assert.ok(timeline.indexOf('Früh')<timeline.indexOf('Muster')&&timeline.indexOf('Muster')<timeline.indexOf('Aufgabe')&&timeline.indexOf('Aufgabe')<timeline.indexOf('Spät'));
  assert.match(timeline,/&lt;b&gt;Intern&lt;\/b&gt;/);
  assert.match(html,/planner-bad-seven/);
  assert.match(html,/planner-private/);
  assert.match(timeline,/data-order="job"/);
});
