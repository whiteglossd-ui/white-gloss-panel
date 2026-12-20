// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Etappe 0/1: Eine Zahl, überall gleich. Echte Panel-Routen und Datenbank, ausschließlich synthetische Beispieldaten.
//
// Vereinbarung für alle Anzeigen (Etappe 1 baut sie, dieser Test legt sie fest):
//   Glocke            .panel-notifications [data-notification-count]
//   Browser-Tab-Titel "(N) …"
//   Heute-Gruppen     #today-groups [data-today-group="orders|mail|chat|whatsapp|payments"] mit [data-today-count]
//   Leisten-Abzeichen [data-mail-count] (E-Mail) und [data-unified-count] (Nachrichten = WhatsApp + Kundenchat)
// Ein Zähler, der noch lädt, zeigt „…“, nie „0“.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';

const GROUPS=['orders','mail','chat','whatsapp','payments'];
// Bekannte Beispieldaten: 1 offener Auftragsschritt, 1 E-Mail „Aktion nötig“, 2 ungelesene Kundenchats,
// 3 ungelesene WhatsApp-Nachrichten, 1 überfällige Rechnung. Summe 8.
const EXPECTED={orders:1,mail:1,chat:2,whatsapp:3,payments:1};

async function seedMail(env,subject){
  const raw='From: Beispiel Kunde <kunde@example.invalid>\r\nTo: '+owner+'\r\nSubject: '+subject+'\r\nMessage-ID: <'+randomUUID()+'@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nNachricht';
  return ingestMessage(env,Buffer.from(raw),{folder:'INBOX',uid:1,uidValidity:'counts'},{synthetic:false,accountId:1,notify:false});
}
async function seedChat(env,orderId,messages){
  const at=new Date().toISOString(),thread=randomUUID();
  await env.DB.prepare('INSERT INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').bind(thread,orderId,at,at).run();
  for(let index=0;index<messages;index++)await env.DB.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) VALUES(?,'customer',?,?,?)").bind(thread,'Synthetische Frage '+index,'zaehler-'+index,at).run();
}
async function seedWhatsApp(env,messages){
  const at=new Date().toISOString(),key='491700000001';
  for(let index=0;index<messages;index++)await env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
    VALUES(?,?,0,?,?,?,?,'text',?,?,?,?)`).bind(randomUUID(),'wamid.zaehler.'+index,key,'+'+key,key,'Beispielprofil','Synthetische Nachricht '+index,at,at,'synthetic-phone-number').run();
}
async function seedAll(f){
  await f.seedOrder({status:'Preise prüfen'});
  await f.seedOrder({status:'Erledigt',invoice:{provider:'qonto',status:'unpaid',number:'WG-ZAEHLER',dueDate:'2020-01-01',totalCents:34900}});
  const chatOrder=await f.seedOrder();
  await seedMail(f.env,'Anfrage zur Politur');
  await seedChat(f.env,chatOrder.id,EXPECTED.chat);
  await seedWhatsApp(f.env,EXPECTED.whatsapp);
}

const number=text=>{const match=/\d+/.exec(String(text??''));return match?Number(match[0]):null;};
async function readCounts(page){
  return page.evaluate(()=>{
    const text=selector=>{const node=document.querySelector(selector);return node&&!node.hidden?node.textContent.trim():null;};
    const groups={};
    for(const node of document.querySelectorAll('#today-groups [data-today-group]'))groups[node.dataset.todayGroup]=node.querySelector('[data-today-count]')?.textContent.trim()??null;
    const title=/^\((\d+)\)\s/.exec(document.title);
    const visible=selector=>[...document.querySelectorAll(selector)].filter(node=>!node.hidden&&node.getClientRects().length).map(node=>node.textContent.trim());
    return {groups,bell:text('.panel-notifications [data-notification-count]'),title:title?Number(title[1]):null,mailBadges:visible('[data-mail-count]'),messageBadges:visible('[data-unified-count]'),allDone:/Alles erledigt/.test(document.querySelector('#overview-work')?.textContent??'')};
  });
}
// Wartet, bis zwei Messungen im Abstand von 500 ms gleich sind. Beim roten Stand liefert das trotzdem Werte zum Vergleichen.
async function settled(page){
  await page.waitForLoadState('networkidle');
  let previous=JSON.stringify(await readCounts(page)),current;
  for(let attempt=0;attempt<20;attempt++){
    await page.waitForTimeout(500);current=JSON.stringify(await readCounts(page));
    if(current===previous)break;previous=current;
  }
  return JSON.parse(current);
}

const scenarios=[
  {browserName:'chromium',viewport:{width:390,height:844},mobile:true,dock:true},
  {browserName:'chromium',viewport:{width:1366,height:800},dock:false},
  {browserName:'webkit',viewport:{width:390,height:844},mobile:true,dock:true}
];
for(const scenario of scenarios)test(`Glocke, Heute, Leistenabzeichen und Tab-Titel zeigen dieselben Zahlen · ${scenario.browserName} ${scenario.viewport.width}px`,async t=>{
  const f=await browserFixture(t,scenario),{page,errors}=f;
  await seedAll(f);
  await page.goto(f.origin+'/');
  await page.locator('#action-center-title').waitFor();
  const counts=await settled(page);
  t.diagnostic('Gemessen: '+JSON.stringify(counts));
  const total=Object.values(EXPECTED).reduce((a,b)=>a+b,0);
  // 1. Heute zeigt jede Quelle als eigene Gruppe mit der bekannten Zahl.
  assert.deepEqual(Object.keys(counts.groups).sort(),[...GROUPS].sort(),'Heute zeigt alle fünf Quellen als Gruppen');
  for(const group of GROUPS)assert.equal(number(counts.groups[group]),EXPECTED[group],`Heute-Gruppe „${group}“`);
  const sum=GROUPS.reduce((acc,group)=>acc+number(counts.groups[group]),0);
  assert.equal(sum,total,'Summe der Heute-Gruppen');
  // 2. Glocke und Tab-Titel nennen dieselbe Summe wie Heute.
  assert.equal(number(counts.bell),total,'Glocke = Summe aller Heute-Gruppen');
  assert.equal(counts.title,total,'Tab-Titel = Summe aller Heute-Gruppen');
  // 3. Leistenabzeichen stimmen mit den Gruppen überein.
  if(scenario.dock||scenario.viewport.width>=900){
    assert.ok(counts.mailBadges.length>0,'Mindestens ein E-Mail-Abzeichen sichtbar');
    for(const badge of counts.mailBadges)assert.equal(number(badge),EXPECTED.mail,'E-Mail-Abzeichen = Heute-Gruppe E-Mail');
    assert.ok(counts.messageBadges.length>0,'Mindestens ein Nachrichten-Abzeichen sichtbar');
    for(const badge of counts.messageBadges)assert.equal(number(badge),EXPECTED.chat+EXPECTED.whatsapp,'Nachrichten-Abzeichen = Kundenchat + WhatsApp');
  }
  assert.equal(counts.allDone,false,'„Alles erledigt“ erscheint nicht, solange Quellen offen sind');
  assert.deepEqual(errors,[]);
});

test('„Alles erledigt“ erscheint nicht, wenn nur E-Mail und WhatsApp offen sind',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true}),{page,errors}=f;
  await seedMail(f.env,'Termin verschieben');
  await seedWhatsApp(f.env,2);
  await page.goto(f.origin+'/');
  await page.locator('#action-center-title').waitFor();
  const counts=await settled(page);
  t.diagnostic('Gemessen: '+JSON.stringify(counts));
  assert.equal(counts.allDone,false,'Heute darf „Alles erledigt“ nicht zeigen, solange E-Mail und WhatsApp offen sind');
  assert.equal(number(counts.groups.mail),1,'E-Mail-Gruppe');
  assert.equal(number(counts.groups.whatsapp),2,'WhatsApp-Gruppe');
  assert.deepEqual(errors,[]);
});

test('Vor dem Laden zeigen Zähler „…“ und nie „0“',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true}),{page}=f;
  await seedAll(f);
  // Zähler-Antworten künstlich zurückhalten, damit der Zustand „lädt noch“ messbar wird.
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route(/\/api\/(panel\/counts|mailbox\/summary|chats\/summary)/,async route=>{await gate;await route.fallback();});
  await page.goto(f.origin+'/',{waitUntil:'domcontentloaded'});
  await page.locator('#action-center-title').waitFor();
  const before=await page.evaluate(()=>({bell:document.querySelector('.panel-notifications [data-notification-count]')?.textContent.trim()??null,groups:[...document.querySelectorAll('#today-groups [data-today-count]')].map(node=>node.textContent.trim()),title:document.title}));
  t.diagnostic('Vor dem Laden: '+JSON.stringify(before));
  assert.ok(before.groups.length>0,'Heute zeigt die Gruppen schon vor den Zahlen');
  for(const value of before.groups)assert.equal(value,'…','Heute-Gruppe zeigt vor dem Laden „…“');
  assert.equal(before.bell,'…','Glocke zeigt vor dem Laden „…“');
  assert.doesNotMatch(before.title,/^\(0\)/,'Tab-Titel zeigt nie (0)');
  release();
});
