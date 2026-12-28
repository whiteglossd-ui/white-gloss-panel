// Eine Zahl, überall gleich: Heute-Gruppen, Glocke, Leistenabzeichen und Tab-Titel in der echten Oberfläche (jsdom).
// Synthetische Daten, kein Server, kein echtes Postfach. Die Browser-Variante läuft im GitHub-Job.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EXPECTED,EXPECTED_TOTAL,seedMail,seedWhatsApp,seedMixed,seedPlanner} from './panel-counts-seed.mjs';
import {fixture,boot,origin} from './panel-ui-support.mjs';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const groups=ui=>Object.fromEntries(ui.$$('#today-groups [data-today-group]').map(node=>[node.dataset.todayGroup,node.querySelector('[data-today-count]').textContent.trim()]));

test('Heute-Gruppen, Glocke, Leistenabzeichen und Tab-Titel nennen dieselben Zahlen',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  const ui=await boot(f);
  const total=EXPECTED_TOTAL;
  assert.deepEqual(groups(ui),{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1',planner:'5'},'Heute zeigt jede Quelle');
  assert.equal(ui.$('.panel-notifications [data-notification-count]').textContent,String(total),'Glocke = Summe');
  assert.equal(ui.$('[data-today-total]').textContent,String(total),'Kennzahl „Heute offen“ = Summe');
  assert.ok(ui.w.document.title.startsWith('('+total+') '),'Tab-Titel = Summe: '+ui.w.document.title);
  for(const badge of ui.$$('[data-mail-count]')){assert.equal(badge.hidden,false);assert.equal(badge.textContent,'1','E-Mail-Abzeichen zählt ungelesene Nachrichten');}
  for(const badge of ui.$$('[data-unified-count]')){assert.equal(badge.hidden,false);assert.equal(badge.textContent,String(EXPECTED.chat+EXPECTED.whatsapp),'Nachrichten = Kundenchat + WhatsApp');}
  const bell=Object.fromEntries(ui.$$('.panel-notifications [data-notification-group]').map(node=>[node.dataset.notificationGroup,node.querySelector('strong').textContent]));
  assert.deepEqual(bell,{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1',planner:'5'},'Glocke zeigt dieselben Gruppen wie Heute');
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.requests.filter(url=>url.includes('/api/panel/counts')).length,1,'eine Anfrage versorgt alle Anzeigen');
  assert.deepEqual(ui.errors,[]);
});

test('Alles erledigt erscheint nicht, solange nur E-Mail und WhatsApp offen sind',async t=>{
  const f=await fixture(t);await seedMail(f.env,'Termin verschieben');await seedWhatsApp(f.env,2);
  const ui=await boot(f);
  assert.deepEqual(groups(ui),{orders:'0',mail:'1',chat:'0',whatsapp:'2',payments:'0',planner:'0'});
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.$('.panel-notifications [data-notification-count]').textContent,'3');
  assert.deepEqual(ui.errors,[]);
});

test('Alles erledigt erscheint erst, wenn alle sechs Quellen 0 melden',async t=>{
  const f=await fixture(t);
  const ui=await boot(f);
  assert.deepEqual(groups(ui),{orders:'0',mail:'0',chat:'0',whatsapp:'0',payments:'0',planner:'0'});
  assert.match(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.$('.panel-notifications [data-notification-count]').hidden,true,'bei 0 ist die Glocke leer');
  assert.doesNotMatch(ui.w.document.title,/^\(/);
  assert.deepEqual(ui.errors,[]);
});

test('Alles erledigt erscheint nicht, solange nur Aufgaben, Termine oder die Bank-Warnung offen sind',async t=>{
  const f=await fixture(t);await seedPlanner(f.env);
  const ui=await boot(f);
  assert.deepEqual(groups(ui),{orders:'0',mail:'0',chat:'0',whatsapp:'0',payments:'0',planner:'5'},'nur die sechste Quelle zählt');
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/,'offene Aufgaben und Termine sind nicht „erledigt“');
  assert.equal(ui.$('[data-today-total]').textContent,'5','Kennzahl „Heute offen“ = Summe');
  assert.equal(ui.$('.panel-notifications [data-notification-count]').textContent,'5','Glocke = Summe');
  assert.ok(ui.w.document.title.startsWith('(5) '),'Tab-Titel = Summe: '+ui.w.document.title);
  const bell=Object.fromEntries(ui.$$('.panel-notifications [data-notification-group]').map(node=>[node.dataset.notificationGroup,node.querySelector('strong').textContent]));
  assert.equal(bell.planner,'5','Glocke nennt die sechste Gruppe');
  assert.equal(ui.$('#today-groups [data-today-group="planner"]').dataset.view,'calendar','Sprungziel ist der Kalender');
  assert.deepEqual(ui.errors,[]);
});

test('Vor dem Laden steht „…“, nie „0“',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const ui=await (async()=>{
    // Zähler zurückhalten; alles andere läuft normal.
    const intercept=async request=>{if(new URL(request.url).pathname==='/api/panel/counts'){await gate;}return null;};
    const pendingBoot=boot(f,{intercept});
    await pause(400);
    return {pendingBoot};
  })();
  // Die Oberfläche steht bereits, die Zähler sind unterwegs.
  const w=globalThis.window,read=selector=>w.document.querySelector(selector);
  assert.ok(read('#today-groups'),'Gruppen stehen schon vor den Zahlen');
  assert.deepEqual([...w.document.querySelectorAll('#today-groups [data-today-count]')].map(node=>node.textContent.trim()),['…','…','…','…','…','…']);
  assert.equal(read('.panel-notifications [data-notification-count]').textContent,'…');
  assert.doesNotMatch(w.document.title,/^\(/,'Tab-Titel zeigt kein (0)');
  assert.doesNotMatch(read('#action-center').textContent,/Alles erledigt/,'Beim Laden ist nichts „erledigt“');
  release();const finished=await ui.pendingBoot;
  assert.equal(finished.$('.panel-notifications [data-notification-count]').textContent,String(EXPECTED_TOTAL));
});

// Der Platzhalter „…“ steht im Postfach-Abzeichen des Docks, das Teil des Knopfnamens ist. Ohne Verbergen hieße der
// Knopf beim Laden „Postfach …“ statt „Postfach“ (Vorlesesoftware und der Browsertest zum Knopfnamen sehen das).
test('Der Platzhalter „…“ im Postfach-Abzeichen gehört nicht zum Knopfnamen',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const pendingBoot=boot(f,{intercept:async request=>{if(new URL(request.url).pathname==='/api/panel/counts'){await gate;}return null;}});
  await pause(400);
  const w=globalThis.window,badges=()=>[...w.document.querySelectorAll('.mobile-dock [data-post-count]')];
  const shown=badges().filter(node=>!node.hidden);
  assert.ok(shown.length>0&&shown.every(node=>node.textContent==='…'),'beim Laden steht der Platzhalter im Abzeichen');
  assert.ok(shown.every(node=>node.getAttribute('aria-hidden')==='true'),'der Platzhalter ist für Vorlesesoftware verborgen');
  release();const finished=await pendingBoot;
  const loaded=[...finished.$$('.mobile-dock [data-post-count]')].filter(node=>!node.hidden);
  assert.ok(loaded.length>0&&loaded.every(node=>node.textContent==='6'&&!node.hasAttribute('aria-hidden')),'die geladene Zahl gehört zum Namen');
});

test('Scheitern die Zähler, bleibt der Fehler sichtbar und „Erneut versuchen“ lädt neu',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  let broken=true;
  const ui=await boot(f,{intercept:async request=>{if(broken&&new URL(request.url).pathname==='/api/panel/counts')return new Response(JSON.stringify({error:'Synthetischer Ausfall.'}),{status:500,headers:{'Content-Type':'application/json'}});return null;}});
  assert.match(ui.$('#today-status').textContent,/Zähler konnten nicht geladen werden/);
  assert.deepEqual(Object.values(groups(ui)),['—','—','—','—','—','—'],'ohne Daten steht „—“, nicht „0“');
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/,'ein Fehler ist nie „erledigt“');
  assert.match(ui.$('.panel-notifications section').textContent,/Erneut versuchen/,'auch die Glocke bietet es an');
  broken=false;
  await ui.click('#today-status [data-click="refreshCounts"]');
  assert.deepEqual(groups(ui),{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1',planner:'5'});
  assert.equal(ui.$('#today-status').textContent.trim(),'','Hinweis verschwindet nach dem Erfolg');
});

test('Glocke markiert nichts als neu, solange der Gelesen-Zeitpunkt unbekannt ist',async t=>{
  const f=await fixture(t);
  await f.order({acceptance:{at:new Date().toISOString()},offer:{lines:[],totalCents:0}});
  const ui=await boot(f,{intercept:async request=>new URL(request.url).pathname==='/api/panel/counts'?new Response(JSON.stringify({error:'Synthetischer Ausfall.'}),{status:500,headers:{'Content-Type':'application/json'}}):null});
  assert.ok(ui.$('.panel-notifications section a'),'der Verlauf ist trotzdem sichtbar');
  assert.equal(ui.$$('.panel-notifications section a[data-unread="true"]').length,0,'ohne bekannten Zeitpunkt ist nichts „neu“');
  assert.equal([...ui.$$('.panel-notifications section button')].filter(button=>/als gelesen markieren/.test(button.textContent)).length,0,'und es gibt nichts zu markieren');
});

test('Glocke: Verlauf nach Tag, Gelesen-Status liegt auf dem Server',async t=>{
  const f=await fixture(t);
  await f.order({acceptance:{at:new Date().toISOString()},offer:{lines:[],totalCents:0}});
  const first=await boot(f);
  assert.ok(first.$('.panel-notifications [data-notice-day="today"]'),'Heute als Tagesüberschrift');
  assert.ok(first.$('.panel-notifications section a[data-unread="true"]'),'Zeile ist neu');
  const mark=[...first.$$('.panel-notifications section button')].find(button=>/als gelesen markieren/.test(button.textContent));
  assert.ok(mark);
  await first.click(mark);
  assert.equal(first.$$('.panel-notifications section a[data-unread="true"]').length,0,'nach dem Markieren nichts mehr neu');
  const stored=await (await f.app.fetch(new Request(origin+'/api/panel/counts',{headers:{origin,cookie:f.cookie}}))).json();
  assert.ok(stored.readAt>0,'Zeitpunkt liegt auf dem Server');
  // Zweites Gerät: frisches Fenster mit leerem Speicher.
  const second=await boot(f);
  assert.equal(second.w.localStorage.getItem('wg-notifications-seen'),null);
  assert.ok(second.$('.panel-notifications section a'),'Verlauf ist da');
  assert.equal(second.$$('.panel-notifications section a[data-unread="true"]').length,0,'zweites Gerät sieht ihn als gelesen');
});
