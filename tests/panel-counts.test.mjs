import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {seedMail,seedChat,seedWhatsApp,seedMixed,seedPlanner,berlinDay} from './panel-counts-seed.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='customer@example.invalid';

async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,body);},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);
  const session=async identity=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),identity,Date.now()+3600000,Date.now()).run();return raw;};
  const ownerCookie=await session(owner),customerCookie=await session(customer);
  const call=(path,{method='GET',cookie=ownerCookie,headers={}}={})=>app.fetch(new Request(origin+path,{method,headers:{origin,...(cookie?{cookie:'__Host-wg-session='+cookie}:{}),...headers}}));
  const counts=async (area='')=>{const response=await call('/api/panel/counts'+area);assert.equal(response.status,200,await response.clone().text());return response.json();};
  const order=async(overrides={},synthetic=false)=>{
    const id=randomUUID(),at=new Date().toISOString();
    const data={id,wg:(synthetic?'TEST-':'WG-')+id.slice(0,8),synthetic,status:'Angenommen',source:{name:'Erika Muster',email:customer,vehicle:'VW Golf',plate:'FDS-WG 1'},notes:[],payments:[],createdAt:at,updatedAt:at,
      appointment:{start:'2035-10-15T07:00:00.000Z',end:'2035-10-15T10:00:00.000Z',duration:180,delivery:'Kunde bringt',location:'Teststraße 1, Horb'},...overrides};
    await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture',Number(synthetic)).run();
    return data;
  };
  const mail=subject=>seedMail(env,subject),chat=(orderId,messages)=>seedChat(env,orderId,messages),whatsapp=(messages,synthetic=0)=>seedWhatsApp(env,messages,synthetic);
  return {env,call,counts,order,mail,chat,whatsapp};
}

const mixed=f=>seedMixed(f.env,f.order);

test('Zählerquelle liefert Aufträge, E-Mail, Kundenchat, WhatsApp und Zahlungen als eine Summe',async t=>{
  const f=await fixture(t);
  assert.deepEqual(await f.counts(),{orders:0,mail:0,chat:0,whatsapp:0,payments:0,planner:0,total:0,readAt:0,mailUnread:0},'leeres Panel zählt überall 0, nicht fehlend');
  await mixed(f);
  const counts=await f.counts();
  assert.deepEqual(counts,{orders:1,mail:1,chat:2,whatsapp:3,payments:1,planner:5,total:13,readAt:0,mailUnread:1});
  assert.equal(counts.total,counts.orders+counts.mail+counts.chat+counts.whatsapp+counts.payments+counts.planner,'Summe ist exakt die Summe der Gruppen');
});

test('Zählerquelle enthält ausschließlich Zahlen, keine Kundendaten',async t=>{
  const f=await fixture(t);await mixed(f);
  const counts=await f.counts();
  assert.deepEqual(Object.keys(counts).sort(),['chat','mail','mailUnread','orders','payments','planner','readAt','total','whatsapp']);
  for(const [key,value] of Object.entries(counts))assert.ok(Number.isSafeInteger(value)&&value>=0,key+' ist eine nichtnegative Ganzzahl');
  const text=JSON.stringify(counts);
  for(const secret of ['Erika','Muster','example.invalid','WG-','Politur'])assert.ok(!text.includes(secret),secret+' darf nicht in der Antwort stehen');
});

test('Testbereich und Echtbereich zählen getrennt',async t=>{
  const f=await fixture(t);await mixed(f);
  await f.order({status:'Preise prüfen'},true);await f.whatsapp(2,1);
  assert.equal((await f.counts()).total,13,'Testdaten verändern die Zahlen des Echtbereichs nicht');
  assert.deepEqual(await f.counts('?test=true'),{orders:1,mail:0,chat:0,whatsapp:2,payments:0,planner:0,total:3,readAt:0,mailUnread:0});
});

test('Wartet nur der Kunde, ist das keine eigene Arbeit und zählt nicht',async t=>{
  const f=await fixture(t);
  await f.order();
  assert.equal((await f.counts()).orders,0,'unbestätigter Terminvorschlag in der Zukunft steht auf Warten');
  await f.order({status:'Preise prüfen'});
  assert.equal((await f.counts()).orders,1);
});

test('Auftrag im Papierkorb zählt nicht',async t=>{
  const f=await fixture(t);
  await f.order({status:'Preise prüfen',trash:{deletedAt:new Date().toISOString(),reason:'Test'}});
  assert.equal((await f.counts()).total,0);
});

test('Offener Kundenwunsch zählt als Auftragsschritt, erledigter nicht',async t=>{
  const f=await fixture(t),at=new Date().toISOString();
  const order=await f.order();
  await f.env.DB.prepare("INSERT INTO portal_requests(id,order_id,kind,data,status,created_at) VALUES(?,?,'termin',?,'offen',?)").bind(randomUUID(),order.id,JSON.stringify({wish:'Anderer Tag'}),at).run();
  await f.env.DB.prepare("INSERT INTO portal_requests(id,order_id,kind,data,status,created_at) VALUES(?,?,'termin',?,'erledigt',?)").bind(randomUUID(),order.id,JSON.stringify({wish:'Alt'}),at).run();
  assert.equal((await f.counts()).orders,1);
});

test('Nur der Betreiber darf die Zähler lesen',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/api/panel/counts',{cookie:null})).ok,false,'ohne Anmeldung keine Zahlen');
  const denied=await f.call('/api/panel/counts',{cookie:await (async()=>{const raw=randomBytes(32).toString('hex');await f.env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),customer,Date.now()+3600000,Date.now()).run();return raw;})()});
  assert.equal(denied.status,403);
  assert.equal((await f.call('/api/panel/counts',{method:'POST'})).status,405);
});

test('Gelesen-Status liegt auf dem Server und gilt für jedes Gerät',async t=>{
  const f=await fixture(t);
  assert.equal((await f.counts()).readAt,0);
  const before=Date.now(),marked=await f.call('/api/panel/notifications-read',{method:'POST'});
  assert.equal(marked.status,200);
  const {readAt}=await marked.json();
  assert.ok(readAt>=before&&readAt<=Date.now());
  assert.equal((await f.counts()).readAt,readAt,'ein anderes Gerät liest denselben Zeitpunkt');
  assert.equal((await f.call('/api/panel/notifications-read',{method:'POST',headers:{origin:'https://fremd.example.invalid'}})).status,403,'fremder Ursprung wird abgewiesen');
  assert.equal((await f.call('/api/panel/notifications-read')).status,405);
  assert.equal((await f.counts()).readAt,readAt,'abgewiesene Aufrufe ändern nichts');
});

test('Sechste Quelle: offene Aufgaben, Termine heute und Bank-Warnung zählen, alles andere nicht',async t=>{
  const f=await fixture(t);await seedPlanner(f.env);
  const counts=await f.counts();
  assert.deepEqual(counts,{orders:0,mail:0,chat:0,whatsapp:0,payments:0,planner:5,total:5,readAt:0,mailUnread:0},
    '2 Aufgaben (gestern, heute) + 2 Termine (heute, mehrtägig) + 1 Bank-Warnung; erledigte, künftige und undatierte Aufgaben, Notiz, Termin morgen und alte Ablehnung zählen nicht');
});

test('Bank-Warnung zählt einmal, solange eine Ablehnung ungeprüft ist, und verschwindet nach der Prüfung',async t=>{
  const f=await fixture(t);await seedPlanner(f.env);
  const revisions=(await f.env.DB.prepare("SELECT revision_id id FROM accounting_bank_revisions WHERE provider_id LIKE 'synthetisch-abgelehnt-%' ORDER BY revision_id").all()).results;
  assert.equal(revisions.length,2);
  const review=id=>f.env.DB.prepare("INSERT INTO accounting_bank_events(bank_revision_id,at,actor,action,payload) VALUES(?,?,?,'DECLINE_REVIEWED','{}')").bind(id,new Date().toISOString(),owner).run();
  await review(revisions[0].id);
  assert.equal((await f.counts()).planner,5,'eine geprüfte, eine ungeprüfte Ablehnung: die Warnung bleibt, einmal gezählt');
  await review(revisions[1].id);
  assert.equal((await f.counts()).planner,4,'alle geprüft: die Warnung entfällt');
});

test('Termin eines Auftrags zählt nicht doppelt und nicht, wenn der Auftrag abgeschlossen ist',async t=>{
  const f=await fixture(t);
  const open=await f.order({status:'Angenommen'}),done=await f.order({status:'Erledigt'});
  const entry=(orderId,title)=>f.env.DB.prepare("INSERT INTO day_planner_entries(id,synthetic,day,end_day,category,kind,title,start,end,note,order_id) VALUES(?,0,?,?,'work','event',?,NULL,NULL,'',?)").bind(randomUUID(),berlinDay(0),berlinDay(0),title,orderId).run();
  await entry(null,'Freier Termin');await entry(open.id,'Auftragsblock offen');await entry(done.id,'Auftragsblock abgeschlossen');
  assert.equal((await f.counts()).planner,2,'freier Termin und Block eines offenen Auftrags; der abgeschlossene Auftrag zählt nicht');
});

test('Testbereich zählt Aufgaben und Termine, aber keine Bank-Warnung',async t=>{
  const f=await fixture(t);
  await seedPlanner(f.env,1);
  assert.equal((await f.counts('?test=true')).planner,4,'2 Aufgaben + 2 Termine im Testbereich');
  assert.equal((await f.counts()).planner,0,'Echtbereich bleibt unberührt');
});
