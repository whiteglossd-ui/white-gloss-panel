// Synthetic cached calendar sources and a real reminder scheduler in native CI
// browsers. No Google synchronization, physical device or real push is invoked.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin} from './harness.mjs';
import {remindDueTasks} from '../server/mailbox.mjs';

async function openTasks(page){
 await page.goto(origin+'/#mailbox');await page.locator('.cc-head h1').waitFor();
 if(await page.locator('[data-cc-rail]').isVisible()&&!(await page.locator('.cc').evaluate(element=>element.classList.contains('cc-rail-open'))))await page.locator('[data-cc-rail]').click();
 if(!await page.locator('.cc-rail [data-mail-tasks]').isVisible())await page.locator('.cc-rail [data-cc-group=more]>summary').click();await page.locator('.cc-rail [data-mail-tasks]').click();await page.locator('#mail-task-form').waitFor();
}
async function sectionScreenshot(page,selector,name){await mkdir('test-results',{recursive:true});await page.locator(selector).evaluate(element=>element.scrollIntoView({block:'start'}));await page.screenshot({path:'test-results/'+name+'.png',fullPage:false});}
async function seedCalendars(env){
 const at=new Date().toISOString(),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),tomorrow=new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10),following=new Date(Date.parse(today+'T12:00:00Z')+2*86400000).toISOString().slice(0,10),ids=[];
 for(const [index,name,color] of [[0,'Familie','blue'],[1,'Werkstattplanung','green']]){
  const id=randomUUID();ids.push(id);
  await env.DB.prepare('INSERT INTO calendar_sources(id,provider_id,name,color,enabled,auto_sync,last_success_at,created_at,updated_at) VALUES(?,?,?,?,1,0,?,?,?)').bind(id,'synthetic-'+index+'@example.invalid',name,color,at,at,at).run();
  await env.DB.prepare('INSERT INTO calendar_cached_events(source_id,event_id,title,start,end,all_day,event_timezone) VALUES(?,?,?,?,?,1,?)').bind(id,'synthetic-'+index,index?'Interne Werkstattplanung':'Familientag',tomorrow,following,'Europe/Berlin').run();
 }
 return ids;
}
for(const width of [1440,390,320])test(`assistenz reminder status and separate calendar sources ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
 await openTasks(p);await p.locator('[data-task-more]').click();const form=p.locator('#mail-task-form');
 await form.locator('[name="title"]').fill('Rückruf zur Fahrzeugabholung');await form.locator('[name="body"]').fill('Erst nach Rücksprache bestätigen.');
 await form.locator('[name="type"]').selectOption('call');await form.locator('[name="due"]').fill('2035-11-17');await form.locator('[name="time"]').fill('09:30');await form.locator('[name="remind"]').check();
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'reminder form fits '+width+'px');
 await sectionScreenshot(p,'#mail-task-form','assistenz-erinnerung-'+width);
 if(width===320)await p.screenshot({path:'test-results/review-assistenz-reminders-320.jpg',type:'jpeg',quality:68,fullPage:false});
 await form.locator('[type="submit"]').click();await p.locator('.cc-task',{hasText:'Rückruf zur Fahrzeugabholung'}).waitFor();
 const task=await f.env.DB.prepare('SELECT * FROM mail_tasks').first();assert.equal(task.task_type,'call');assert.equal(task.due_date,'2035-11-17');assert.equal(task.due_time,'09:30');assert.equal(task.remind,1);
 // Advance only the explicit scheduler argument, not the browser clock. With no
 // registered device the real scheduler must report unavailable, never sent.
 assert.equal(await remindDueTasks(f.env,new Date('2035-11-17T09:00:00Z')),1);
 const unavailable=await f.env.DB.prepare('SELECT reminder_state,reminded_at FROM mail_tasks WHERE id=?').bind(task.id).first();assert.equal(unavailable.reminder_state,'unavailable');assert.equal(unavailable.reminded_at,null);
 await openTasks(p);const row=p.locator('.cc-task',{hasText:'Rückruf zur Fahrzeugabholung'});await row.getByText('Kein Push-Gerät',{exact:true}).waitFor();
 await row.locator('[data-task-retry]').click();await row.getByText('Geplant',{exact:true}).waitFor();
 const retried=await f.env.DB.prepare('SELECT task_type,due_date,due_time,reminder_state FROM mail_tasks WHERE id=?').bind(task.id).first();assert.deepEqual({...retried},{task_type:'call',due_date:'2035-11-17',due_time:'09:30',reminder_state:'scheduled'});

 const sourceIds=await seedCalendars(f.env);await p.goto(origin+'/#calendar');const sources=p.locator('#calendar-sources-root');await sources.locator('[data-calendar-events]').waitFor();
 await sources.locator('.calendar-external-event',{hasText:'Familientag'}).waitFor();
 assert.equal(await sources.locator('article',{hasText:'Familientag'}).count(),1);
 assert.equal(await p.locator('a[href^="/api/calendar.ics"]').count(),1);
 assert.equal(await sources.locator('.calendar-external-event').count(),2);assert.equal(await sources.locator('[data-calendar-connect]').count(),0);
 const colors=await sources.locator('.calendar-external-event').evaluateAll(events=>events.map(event=>getComputedStyle(event).borderInlineStartColor));assert.notEqual(colors[0],colors[1],'calendar sources have visibly different border colors');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'calendar sources fit '+width+'px');
 await sectionScreenshot(p,'#calendar-events-title','assistenz-kalenderquellen-'+width);
 if(width===320||width===1440)await p.screenshot({path:'test-results/review-assistenz-calendar-'+width+'.jpg',type:'jpeg',quality:68,fullPage:false});
 await p.goto(origin+'/#settings-kalender');const settings=p.locator('#calendar-settings-sources');await settings.locator('[data-calendar-connect]').waitFor();
 const family=settings.locator(`[data-calendar-source="${sourceIds[0]}"]`);await family.locator('[name="color"]').selectOption('orange');await family.locator('[name="name"]').fill('Familie privat');await family.locator('[type="submit"]').click();
 await settings.getByText('Kalenderquelle gespeichert.',{exact:true}).waitFor();await p.goto(origin+'/#calendar');await sources.locator('.calendar-external-event.calendar-source-color-orange',{hasText:'Familientag'}).waitFor();await p.goto(origin+'/#settings-kalender');
 await family.locator('[name="enabled"]').uncheck();await family.locator('[type="submit"]').click();await settings.getByText('Kalenderquelle gespeichert.',{exact:true}).waitFor();await p.goto(origin+'/#calendar');await sources.locator('[data-calendar-events]').waitFor();assert.equal(await sources.locator('.calendar-external-event',{hasText:'Familientag'}).count(),0);
 assert.equal(await sources.locator('.calendar-external-event').count(),1,'hiding a private source changes only the additional calendar view');
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0,'calendar display changes create no customer orders');
 await p.goto(origin+'/#settings-kalender');await settings.locator('.calendar-familywall summary').click();assert.equal(await settings.locator('.calendar-familywall a').getAttribute('href'),'https://support.familywall.com/en/support/solutions/articles/47001239518-display-familywall-events-in-google-calendar');
 assert.equal(f.requests.some(request=>request.path==='/api/calendar-sources/sync'),false,'cached-source UI tests do not claim an actual Google sync');
 assert.deepEqual(f.errors,[]);
});
