import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {randomUUID} from 'node:crypto';
import {calendarSourcesHTML,mountCalendarSources} from '../public/calendar-sources.js';
import {dueTaskAlarms,taskAlarmKey} from '../public/task-alarms.js';

function globalValue(t,key,value){const old=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});}
const data={sources:[{id:'source',name:'Familie <script>',color:'green',enabled:true,autoSync:true,lastSuccessAt:'2026-11-15T12:00:00Z',error:'Abgleich fehlgeschlagen'}],events:[{id:'source:one',sourceName:'Familie',color:'green',title:'Termin <img onerror=x>',start:'2026-11-17',end:'2026-11-18',allDay:true}],range:{from:'2026-11-16',to:'2026-12-17'},connection:{readApproved:false},hasMore:false};
test('external calendar presentation separates cached data, source colors, authorization and FamilyWall guidance',()=>{
  const dom=new JSDOM(calendarSourcesHTML(data,{settings:true})),d=dom.window.document;
  const events=new JSDOM(calendarSourcesHTML(data)).window.document;assert.equal(events.querySelector('[data-calendar-connect]'),null);
  assert.equal(d.querySelectorAll('.calendar-source-color-green').length,1);assert.equal(d.querySelectorAll('script,img').length,0);assert.match(d.body.textContent,/Google-Freigabe erforderlich/);assert.match(d.body.textContent,/veraltet/);assert.match(d.body.textContent,/FamilyWall/);assert.match(events.body.textContent,/ganztägig/);assert.match(d.body.textContent,/15 Minuten/);assert.ok(events.querySelector('[data-calendar-range] [name=from]'));dom.window.close();
});
test('calendar date filter includes its last day, preserves the cached dates on error and can be reopened',async t=>{
  const dom=new JSDOM('<main></main>'),w=dom.window;t.after(()=>w.close());
  for(const [key,value] of Object.entries({window:w,document:w.document,FormData:w.FormData}))globalValue(t,key,value);
  const calls=[];
  t.mock.method(globalThis,'fetch',async path=>{calls.push(String(path));return Response.json(data);});
  const root=w.document.querySelector('main'),tick=()=>new Promise(resolve=>setImmediate(resolve));
  mountCalendarSources(root);await tick();
  assert.equal(root.querySelector('.calendar-period').open,false);
  const submit=(from,to)=>{const form=root.querySelector('[data-calendar-range]');form.elements.from.value=from;form.elements.to.value=to;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));};
  submit('2026-11-29','2026-11-28');await tick();
  assert.equal(calls.length,1);assert.equal(root.querySelector('.calendar-period').open,true);
  assert.match(root.querySelector('[role=alert]').textContent,/Enddatum/);
  submit('2026-12-31','2026-12-31');await tick();
  assert.equal(calls.at(-1),'/api/calendar-sources?from=2026-12-31&to=2027-01-01');
});

test('calendar UI performs no provider action on opening and rejects a malformed authorization URL',async t=>{
  const dom=new JSDOM('<main id="calendar"></main>',{url:'https://panel.example.invalid'}),w=dom.window;const calls=[];
  t.after(()=>w.close());for(const [key,value] of Object.entries({document:w.document,window:w,location:w.location,FormData:w.FormData}))globalValue(t,key,value);
  t.mock.method(globalThis,'fetch',async(path,options)=>{calls.push({path,options});return Response.json(path==='/auth/calendar/start'?{authorizationUrl:'https://wrong.example.invalid'}:data);});
  const root=w.document.querySelector('main');mountCalendarSources(root,{settings:true});await new Promise(resolve=>setTimeout(resolve,30));assert.deepEqual(calls.map(c=>c.path),['/api/calendar-sources']);
  root.querySelector('[data-calendar-connect]').click();await new Promise(resolve=>setTimeout(resolve,30));assert.match(root.textContent,/Anmeldeadresse ist ungültig/);
});
test('reminder clocks use Berlin time and each scheduled time has its own browser key',()=>{
  const task={id:'one',due:'2027-01-12',time:'09:30',remind:true,done:false};
  assert.equal(dueTaskAlarms([task],new Date('2027-01-12T08:29:59Z')).length,0);assert.equal(dueTaskAlarms([task],new Date('2027-01-12T08:30:00Z')).length,1);assert.equal(dueTaskAlarms([{...task,done:true}],new Date('2027-01-12T08:31:00Z')).length,0);assert.notEqual(taskAlarmKey(task),taskAlarmKey({...task,time:'10:30'}));
});
test('browser reminders survive remount, re-arm after rescheduling and stop when their view is removed',async t=>{
  const dom=new JSDOM('<main></main>',{url:'https://panel.example.invalid'}),w=dom.window;t.after(()=>w.close());
  for(const [key,value] of Object.entries({window:w,localStorage:w.localStorage}))globalValue(t,key,value);
  const {mountTaskAlarms}=await import('../public/task-alarms.js?'+randomUUID());let tasks=[{id:'one',due:'2001-01-01',time:'09:00',remind:true,done:false}],notified=0;
  const root=w.document.querySelector('main'),options={tasks:()=>tasks,notify:()=>{notified++;}};
  let alarm=mountTaskAlarms(root,options);alarm.check();alarm.check();assert.equal(notified,1);alarm.dispose();
  alarm=mountTaskAlarms(root,options);alarm.check();assert.equal(notified,1);tasks=[{...tasks[0],time:'10:00'}];alarm.check();assert.equal(notified,2);
  tasks=[{...tasks[0],time:'11:00',done:true}];alarm.check();assert.equal(notified,2);root.remove();tasks=[{...tasks[0],done:false}];alarm.check();assert.equal(notified,2);alarm.dispose();
});
