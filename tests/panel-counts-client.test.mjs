import test from 'node:test';
import assert from 'node:assert/strict';
import {createPanelCounts,COUNT_GROUPS} from '../public/panel-counts.js';
import {groupNoticeRows} from '../public/task-alarms.js';

const reply=(overrides={})=>({orders:1,mail:1,chat:2,whatsapp:3,payments:1,planner:5,total:13,readAt:0,...overrides});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};

test('Zähler zeigen vor dem Laden „…“ und nie „0“',async()=>{
  const gate=deferred(),store=createPanelCounts({api:()=>gate.promise});
  assert.equal(store.get().status,'loading');
  for(const key of [...COUNT_GROUPS.map(group=>group.id),'total','messages'])assert.equal(store.text(key),'…',key+' lädt noch');
  assert.equal(store.visible('mail'),true,'Abzeichen sind beim Laden sichtbar, damit „…“ erscheint');
  const loading=store.refresh();gate.resolve(reply());await loading;
  assert.equal(store.get().status,'ready');
  assert.equal(store.text('total'),'13');
  assert.equal(store.text('messages'),'5','Nachrichten = Kundenchat + WhatsApp');
});

test('Summe ist exakt die Summe der sechs Gruppen, auch wenn der Server eine andere Summe nennt',async()=>{
  const store=createPanelCounts({api:async()=>reply({total:999})});await store.refresh();
  assert.equal(store.get().values.total,13,'die Summe wird aus den Gruppen berechnet, nicht übernommen');
});

test('Abzeichen verschwinden erst, wenn der Server 0 meldet',async()=>{
  const store=createPanelCounts({api:async()=>reply({orders:0,mail:0,chat:0,whatsapp:0,payments:0,planner:0,total:0})});
  assert.equal(store.visible('mail'),true);await store.refresh();
  assert.equal(store.text('mail'),'0');assert.equal(store.visible('mail'),false);assert.equal(store.visible('total'),false);
});

test('Fehler bleiben sichtbar und „Erneut versuchen“ stellt den Zustand wieder her',async()=>{
  let fail=true;const store=createPanelCounts({api:async()=>{if(fail)throw Error('Server nicht erreichbar.');return reply();}});
  await store.refresh();
  assert.equal(store.get().status,'error');assert.match(store.get().error,/nicht erreichbar/);
  assert.equal(store.text('mail'),'—','ohne Daten steht „—“, nie „0“');
  fail=false;await store.refresh();
  assert.equal(store.get().status,'ready');assert.equal(store.get().error,'');assert.equal(store.text('mail'),'1');
});

test('Nach einem Fehler bleiben die letzten bekannten Zahlen stehen',async()=>{
  let fail=false;const store=createPanelCounts({api:async()=>{if(fail)throw Error('Zeitüberschreitung.');return reply();}});
  await store.refresh();fail=true;await store.refresh();
  assert.equal(store.get().status,'error');assert.equal(store.text('total'),'13');
});

test('Unvollständige oder ungültige Antworten gelten als Fehler',async()=>{
  for(const bad of [{orders:1},reply({mail:-1}),reply({chat:'2'}),reply({whatsapp:1.5}),null]){
    const store=createPanelCounts({api:async()=>bad});await store.refresh();
    assert.equal(store.get().status,'error',JSON.stringify(bad));
  }
});

test('Gleichzeitige Aktualisierungen werden gesammelt',async()=>{
  let calls=0;const gates=[deferred(),deferred()],store=createPanelCounts({api:()=>gates[calls++].promise});
  const first=store.refresh(),second=store.refresh(),third=store.refresh();
  assert.equal(calls,1,'es läuft genau eine Anfrage');
  gates[0].resolve(reply());await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2,'danach folgt genau eine weitere');
  gates[1].resolve(reply({mail:4,total:16}));await Promise.all([first,second,third]);
  assert.equal(store.text('mail'),'4');
});

test('Bereichswechsel verwirft Antworten des alten Bereichs',async()=>{
  let area=false;const gates=[deferred(),deferred()],urls=[];let index=0;
  const store=createPanelCounts({api:path=>{urls.push(path);return gates[index++].promise;},getArea:()=>area});
  const live=store.refresh();
  area=true;const test=store.refresh();
  assert.equal(store.get().status,'loading','Wechsel setzt auf „…“ zurück');
  gates[0].resolve(reply({mail:7,total:19}));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(store.get().values,null,'späte Antwort des Echtbereichs wird verworfen');
  assert.equal(store.get().status,'loading');
  gates[1].resolve(reply({orders:0,mail:0,chat:0,whatsapp:2,payments:0,planner:0,total:2}));await Promise.all([live,test]);
  assert.equal(store.text('total'),'2');assert.ok(urls[1].includes('test=true'));assert.ok(!urls[0].includes('test=true'));
});

test('Gelesen-Zeitpunkt kommt vom Server und wird dort gesetzt',async()=>{
  const calls=[],store=createPanelCounts({api:async(path,body)=>{calls.push([path,body]);return path==='panel/notifications-read'?{readAt:1234}:reply({readAt:99});}});
  await store.refresh();assert.equal(store.get().readAt,99);
  const seen=[];store.subscribe(()=>seen.push(store.get().readAt));
  assert.equal(await store.markRead(),1234);
  assert.deepEqual(calls.at(-1),['panel/notifications-read',{}]);assert.deepEqual(seen,[1234]);
});

test('Verlauf wird nach Tag gruppiert, Geldeingänge desselben Tages zu einer Sammelzeile',()=>{
  const now=Date.parse('2026-12-20T12:00:00Z');
  const rows=[
    {at:'2026-12-20T08:00:00Z',label:'Anfrage · WG-1',href:'#auftrag=1'},
    {at:'2026-12-20T09:00:00Z',label:'Geldeingang',href:'#finance-bank',amount:10000,currency:'EUR'},
    {at:'2026-12-20T10:30:00Z',label:'Geldeingang',href:'#finance-bank',amount:23456,currency:'EUR'},
    {at:'2026-12-19T10:00:00Z',label:'Bewertung · WG-2',href:'#auftrag=2'},
    {at:'2026-12-15T10:00:00Z',label:'Angebot bestätigt · WG-3',href:'#auftrag=3'},
    {at:'2026-12-01T10:00:00Z',label:'Anfrage · WG-4',href:'#auftrag=4'}
  ];
  const groups=groupNoticeRows(rows,now);
  assert.deepEqual(groups.map(group=>group.id),['today','yesterday','week','older']);
  assert.deepEqual(groups.map(group=>group.label),['Heute','Gestern','Diese Woche','Älter']);
  const today=groups[0].rows;
  assert.equal(today.length,2,'zwei Geldeingänge werden zu einer Zeile');
  const money=today.find(row=>row.label.startsWith('Geldeingänge'));
  assert.equal(money.label,'Geldeingänge · 2 Zahlungen · 334,56 EUR · 20.12.2026','Anzahl, Gesamtbetrag und Datum stehen in der Sammelzeile');
  assert.equal(money.href,'#finance-bank');
});

test('Einzelner Geldeingang und leere Verläufe',()=>{
  const now=Date.parse('2026-12-20T12:00:00Z');
  const [today]=groupNoticeRows([{at:'2026-12-20T09:00:00Z',label:'x',href:'#finance-bank',amount:1250,currency:'EUR'}],now);
  assert.equal(today.rows[0].label,'Geldeingänge · 1 Zahlung · 12,50 EUR · 20.12.2026');
  assert.deepEqual(groupNoticeRows([],now),[]);
  assert.deepEqual(groupNoticeRows([{at:'kaputt',label:'x',href:'#'}],now),[],'Zeilen ohne gültiges Datum werden nicht angezeigt');
});

test('Tageswechsel folgt der Berliner Zeit, nicht UTC',()=>{
  const now=Date.parse('2026-12-20T23:30:00Z');// 21.12., 00:30 Uhr in Berlin
  const groups=groupNoticeRows([{at:'2026-12-20T23:10:00Z',label:'neu',href:'#'},{at:'2026-12-20T22:30:00Z',label:'gestern',href:'#'}],now);
  assert.deepEqual(groups.map(group=>[group.id,group.rows.map(row=>row.label)]),[['today',['neu']],['yesterday',['gestern']]]);
});
