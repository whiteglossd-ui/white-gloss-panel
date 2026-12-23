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
import {browserFixture} from './harness.mjs';
import {EXPECTED,EXPECTED_TOTAL,seedMail,seedWhatsApp,seedMixed,seedPlanner} from '../tests/panel-counts-seed.mjs';

const GROUPS=['orders','mail','chat','whatsapp','payments','planner'];
const seedAll=f=>seedMixed(f.env,f.seedOrder);

const number=text=>{const match=/\d+/.exec(String(text??''));return match?Number(match[0]):null;};
async function readCounts(page){
  return page.evaluate(()=>{
    const text=selector=>{const node=document.querySelector(selector);return node&&!node.hidden?node.textContent.trim():null;};
    const groups={};
    for(const node of document.querySelectorAll('#today-groups [data-today-group]'))groups[node.dataset.todayGroup]=node.querySelector('[data-today-count]')?.textContent.trim()??null;
    const title=/^\((\d+)\)\s/.exec(document.title);
    const visible=selector=>[...document.querySelectorAll(selector)].filter(node=>!node.hidden&&node.getClientRects().length).map(node=>node.textContent.trim());
    return {groups,bell:text('.panel-notifications [data-notification-count]'),title:title?Number(title[1]):null,mailBadges:visible('[data-mail-count]'),messageBadges:visible('[data-unified-count]'),postBadges:visible('[data-post-count]'),allDone:/Alles erledigt/.test(document.querySelector('#action-center')?.textContent??'')};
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
  const total=EXPECTED_TOTAL;
  // 1. Heute zeigt jede Quelle als eigene Gruppe mit der bekannten Zahl.
  assert.deepEqual(Object.keys(counts.groups).sort(),[...GROUPS].sort(),'Heute zeigt alle sechs Quellen als Gruppen');
  for(const group of GROUPS)assert.equal(number(counts.groups[group]),EXPECTED[group],`Heute-Gruppe „${group}“`);
  const sum=GROUPS.reduce((acc,group)=>acc+number(counts.groups[group]),0);
  assert.equal(sum,total,'Summe der Heute-Gruppen');
  // 2. Glocke und Tab-Titel nennen dieselbe Summe wie Heute.
  assert.equal(number(counts.bell),total,'Glocke = Summe aller Heute-Gruppen');
  assert.equal(counts.title,total,'Tab-Titel = Summe aller Heute-Gruppen');
  // 3. Leistenabzeichen stimmen mit den Gruppen überein.
  if(scenario.dock){
    // Am Handy liegen E-Mail und Nachrichten zusammen im Postfach: ein Abzeichen mit der Summe beider.
    assert.deepEqual(counts.postBadges.map(number),[EXPECTED.mail+EXPECTED.chat+EXPECTED.whatsapp],'Postfach-Abzeichen = E-Mail + Kundenchat + WhatsApp');
  }
  if(scenario.viewport.width>=900){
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

test('Aufgaben, Termine und Bank-Warnung zählen in Heute, Glocke und Tab-Titel mit',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true}),{page,errors}=f;
  await seedPlanner(f.env);
  await page.goto(f.origin+'/');
  await page.locator('#action-center-title').waitFor();
  const counts=await settled(page);
  t.diagnostic('Gemessen: '+JSON.stringify(counts));
  assert.equal(number(counts.groups.planner),EXPECTED.planner,'Heute-Gruppe „Aufgaben, Termine, Bank-Warnung“');
  for(const group of GROUPS.filter(group=>group!=='planner'))assert.equal(number(counts.groups[group]),0,`Heute-Gruppe „${group}“ bleibt 0`);
  assert.equal(number(counts.bell),EXPECTED.planner,'Glocke = Summe');
  assert.equal(counts.title,EXPECTED.planner,'Tab-Titel = Summe');
  assert.equal(counts.allDone,false,'„Alles erledigt“ erscheint nicht, solange Aufgaben, Termine oder die Bank-Warnung offen sind');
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

test('Gelesen-Status liegt auf dem Server: ein zweites Gerät sieht den Verlauf als gelesen',async t=>{
  const f=await browserFixture(t,{viewport:{width:1366,height:800}}),{page,errors}=f;
  await f.seedOrder();// bestätigtes Angebot von heute erscheint im Verlauf der Glocke
  const bell=async target=>{
    await target.goto(f.origin+'/');
    await target.locator('.panel-notifications summary').click();
    await target.locator('.panel-notifications section a',{hasText:'Angebot bestätigt'}).first().waitFor();
  };
  await bell(page);
  assert.ok(await page.locator('.panel-notifications section a[data-unread="true"]').count()>0,'Gerät A: Verlaufszeile ist neu');
  await page.getByRole('button',{name:'Verlauf als gelesen markieren'}).click();
  await page.waitForFunction(()=>!document.querySelector('.panel-notifications section a[data-unread="true"]'));
  assert.equal(await page.getByRole('button',{name:'Verlauf als gelesen markieren'}).count(),0,'Gerät A: Knopf verschwindet');
  // Zweites Gerät: eigener Browser-Speicher, nur der Server kennt den Zeitpunkt.
  const second=await f.openIsolatedPage();
  await bell(second);
  assert.equal(await second.locator('.panel-notifications section a[data-unread="true"]').count(),0,'Gerät B: dieselbe Zeile ist schon gelesen');
  assert.equal(await second.getByRole('button',{name:'Verlauf als gelesen markieren'}).count(),0,'Gerät B: kein Lesen-Knopf');
  assert.equal(await second.evaluate(()=>localStorage.getItem('wg-notifications-seen')),null,'Gerät B: kein Gerätespeicher im Spiel');
  assert.deepEqual(errors,[]);
});
