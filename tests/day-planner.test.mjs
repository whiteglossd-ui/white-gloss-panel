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
async function fixture(t,{legacyEntry=false}={}){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,21).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('asset')}};
  if(legacyEntry){
    await env.DB.prepare('CREATE TABLE day_planner_entries(id TEXT PRIMARY KEY, synthetic INTEGER NOT NULL, day TEXT NOT NULL, category TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, start TEXT, end TEXT, note TEXT NOT NULL, order_id TEXT)').run();
    await env.DB.prepare("INSERT INTO day_planner_entries (id,synthetic,day,category,kind,title,note) VALUES ('legacy',0,?,'work','event','Alter Eintrag','')").bind(day).run();
  }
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
  assert.deepEqual((await snapshot.json()).entries,[{...entry,id,endDay:day,category:'bad-seven',kind:'note',title:'Aktualisiert',orderId:null,wg:null}]);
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

test('calendar reads overlapping multi-day entries once and preserves legacy single days',async t=>{
  const {call,env}=await fixture(t,{legacyEntry:true});
  const dayView=async date=>(await (await call(`${root}?from=${date}&to=${date}`)).json()).entries;
  const legacy=await dayView(day);
  assert.deepEqual(legacy.map(item=>[item.id,item.day,item.endDay]),[['legacy',day,day]]);
  const block={...entry,day:'2026-03-30',endDay:'2026-04-02',start:'17:00',end:'09:00'};
  for(const endDay of ['2026-03-28','2026-04-31',12])assert.equal((await call(root,{...block,endDay})).status,400);
  const added=await call(root,block);assert.equal(added.status,200);const {id}=await added.json();
  for(const date of ['2026-03-30','2026-04-01','2026-04-02']){
    assert.deepEqual((await dayView(date)).map(item=>[item.id,item.day,item.endDay,item.start,item.end]),[[id,block.day,block.endDay,block.start,block.end]]);
  }
  assert.deepEqual(await dayView('2026-04-03'),[]);
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM day_planner_entries WHERE id=?").bind(id).first()).n,1);
  assert.equal((await call(root,{...block,id,endDay:'',end:'18:00'})).status,200);
  assert.deepEqual(await dayView('2026-04-01'),[]);
  assert.equal((await dayView(block.day))[0].endDay,block.day);
});
test('a planner entry appears only within its inclusive range and shows the right time for that day',()=>{
  const entry={id:'trip',kind:'event',title:'Reise',category:'private',day:'2026-03-29',endDay:'2026-04-02',start:'17:00',end:'09:00'};
  function html(day,mode='month'){return calendarWorkspaceHTML([],{offset:calendarOffsetFor(day),selectedDay:day,mode,planner:{entries:[entry]}});}
  const timeline=day=>html(day).split('class="schedule-day-list"')[1];
  assert.match(timeline('2026-03-29'),/17:00[\s\S]*Reise/);
  assert.match(timeline('2026-04-01'),/Ganztägig[\s\S]*Reise/);
  assert.match(timeline('2026-04-02'),/Bis 09:00[\s\S]*Reise/);
  assert.doesNotMatch(timeline('2026-04-03'),/Reise/);
  assert.match(html('2026-04-01','agenda'),/1 Eintrag/);
  const briefing=dailyBriefing([],{entries:[entry],tasks:[],undated:0},'2026-04-01');
  assert.equal(briefing.entryCount,1);
  assert.deepEqual(briefing.next,[{title:'Reise',start:'Ganztägig'}]);
});
