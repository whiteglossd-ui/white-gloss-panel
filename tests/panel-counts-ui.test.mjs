// Eine Zahl, überall gleich: Heute-Gruppen, Glocke, Leistenabzeichen und Tab-Titel in der echten Oberfläche (jsdom).
// Synthetische Daten, kein Server, kein echtes Postfach. Die Browser-Variante läuft im GitHub-Job.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {EXPECTED,seedMail,seedWhatsApp,seedMixed} from './panel-counts-seed.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,43).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,body);},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const order=async(overrides={})=>{
    const id=randomUUID(),at=new Date().toISOString();
    const data={id,wg:'WG-'+id.slice(0,8),synthetic:false,status:'Angenommen',source:{name:'Erika Muster',email:'customer@example.invalid',vehicle:'VW Golf',plate:'FDS-WG 1'},notes:[],payments:[],createdAt:at,updatedAt:at,
      appointment:{start:'2035-10-15T07:00:00.000Z',end:'2035-10-15T10:00:00.000Z',duration:180,delivery:'Kunde bringt',location:'Teststraße 1, Horb'},...overrides};
    await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture',0).run();
    return data;
  };
  return {env,app,order,cookie:'__Host-wg-session='+raw};
}
// `intercept(request)` darf eine Antwort liefern; sonst geht die Anfrage an die echte Anwendung.
async function boot(f,{intercept}={}){
  const html=readFileSync(new URL('../dist/client/index.html',import.meta.url),'utf8').replace(/<script[^>]*><\/script>/g,''),dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window;
  w.Element.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};w.HTMLDialogElement.prototype.showModal??=function(){this.setAttribute('open','');};
  let pending=0;const errors=[],requests=[];
  const fetchImpl=async(url,options={})=>{pending++;try{
    requests.push(String(url));const headers=new Headers(options.headers);headers.set('origin',origin);headers.set('cookie',f.cookie);
    const request=new Request(new URL(url,origin),{...options,headers});
    return await intercept?.(request)??await f.app.fetch(request);
  }finally{pending--;}};
  for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,FormData:w.FormData,HTMLElement:w.HTMLElement,Event:w.Event,fetch:fetchImpl,crypto:globalThis.crypto}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  Object.defineProperty(globalThis,'navigator',{value:{},configurable:true,writable:true});w.addEventListener('error',event=>errors.push(event.error??event.message));
  const settle=async()=>{for(let i=0;i<500;i++){await pause(3);if(pending===0){await pause(15);if(pending===0)return;}}throw Error('UI blieb beschäftigt.');};
  await import(new URL('../dist/client/app.js?panel-counts-ui='+randomUUID(),import.meta.url).href);await settle();
  const $=selector=>w.document.querySelector(selector),$$=selector=>[...w.document.querySelectorAll(selector)];
  const click=async selector=>{const element=typeof selector==='string'?$(selector):selector;assert.ok(element,'Element fehlt: '+selector);element.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  return {w,$,$$,click,settle,errors,requests};
}
const groups=ui=>Object.fromEntries(ui.$$('#today-groups [data-today-group]').map(node=>[node.dataset.todayGroup,node.querySelector('[data-today-count]').textContent.trim()]));

test('Heute-Gruppen, Glocke, Leistenabzeichen und Tab-Titel nennen dieselben Zahlen',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  const ui=await boot(f);
  const total=Object.values(EXPECTED).reduce((a,b)=>a+b,0);
  assert.deepEqual(groups(ui),{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1'},'Heute zeigt jede Quelle');
  assert.equal(ui.$('.panel-notifications [data-notification-count]').textContent,String(total),'Glocke = Summe');
  assert.equal(ui.$('[data-today-total]').textContent,String(total),'Kennzahl „Heute offen“ = Summe');
  assert.ok(ui.w.document.title.startsWith('('+total+') '),'Tab-Titel = Summe: '+ui.w.document.title);
  for(const badge of ui.$$('[data-mail-count]')){assert.equal(badge.hidden,false);assert.equal(badge.textContent,String(EXPECTED.mail));}
  for(const badge of ui.$$('[data-unified-count]')){assert.equal(badge.hidden,false);assert.equal(badge.textContent,String(EXPECTED.chat+EXPECTED.whatsapp),'Nachrichten = Kundenchat + WhatsApp');}
  const bell=Object.fromEntries(ui.$$('.panel-notifications [data-notification-group]').map(node=>[node.dataset.notificationGroup,node.querySelector('strong').textContent]));
  assert.deepEqual(bell,{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1'},'Glocke zeigt dieselben Gruppen wie Heute');
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.requests.filter(url=>url.includes('/api/panel/counts')).length,1,'eine Anfrage versorgt alle Anzeigen');
  assert.deepEqual(ui.errors,[]);
});

test('Alles erledigt erscheint nicht, solange nur E-Mail und WhatsApp offen sind',async t=>{
  const f=await fixture(t);await seedMail(f.env,'Termin verschieben');await seedWhatsApp(f.env,2);
  const ui=await boot(f);
  assert.deepEqual(groups(ui),{orders:'0',mail:'1',chat:'0',whatsapp:'2',payments:'0'});
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.$('.panel-notifications [data-notification-count]').textContent,'3');
  assert.deepEqual(ui.errors,[]);
});

test('Alles erledigt erscheint erst, wenn alle fünf Quellen 0 melden',async t=>{
  const f=await fixture(t);
  const ui=await boot(f);
  assert.deepEqual(groups(ui),{orders:'0',mail:'0',chat:'0',whatsapp:'0',payments:'0'});
  assert.match(ui.$('#action-center').textContent,/Alles erledigt/);
  assert.equal(ui.$('.panel-notifications [data-notification-count]').hidden,true,'bei 0 ist die Glocke leer');
  assert.doesNotMatch(ui.w.document.title,/^\(/);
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
  assert.deepEqual([...w.document.querySelectorAll('#today-groups [data-today-count]')].map(node=>node.textContent.trim()),['…','…','…','…','…']);
  assert.equal(read('.panel-notifications [data-notification-count]').textContent,'…');
  assert.doesNotMatch(w.document.title,/^\(/,'Tab-Titel zeigt kein (0)');
  assert.doesNotMatch(read('#action-center').textContent,/Alles erledigt/,'Beim Laden ist nichts „erledigt“');
  release();const finished=await ui.pendingBoot;
  assert.equal(finished.$('.panel-notifications [data-notification-count]').textContent,'8');
});

test('Scheitern die Zähler, bleibt der Fehler sichtbar und „Erneut versuchen“ lädt neu',async t=>{
  const f=await fixture(t);await seedMixed(f.env,f.order);
  let broken=true;
  const ui=await boot(f,{intercept:async request=>{if(broken&&new URL(request.url).pathname==='/api/panel/counts')return new Response(JSON.stringify({error:'Synthetischer Ausfall.'}),{status:500,headers:{'Content-Type':'application/json'}});return null;}});
  assert.match(ui.$('#today-status').textContent,/Zähler konnten nicht geladen werden/);
  assert.deepEqual(Object.values(groups(ui)),['—','—','—','—','—'],'ohne Daten steht „—“, nicht „0“');
  assert.doesNotMatch(ui.$('#action-center').textContent,/Alles erledigt/,'ein Fehler ist nie „erledigt“');
  assert.match(ui.$('.panel-notifications section').textContent,/Erneut versuchen/,'auch die Glocke bietet es an');
  broken=false;
  await ui.click('#today-status [data-click="refreshCounts"]');
  assert.deepEqual(groups(ui),{orders:'1',mail:'1',chat:'2',whatsapp:'3',payments:'1'});
  assert.equal(ui.$('#today-status').textContent.trim(),'','Hinweis verschwindet nach dem Erfolg');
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
