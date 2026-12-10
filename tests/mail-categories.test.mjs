import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {mountMailbox} from '../public/mailbox.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,21).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const headers={origin,cookie:'__Host-wg-session='+raw};const call=(path,body)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...headers,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  let uid=0;
  const mail=async(subject,{body='Nachricht',filename=null,synthetic=false,accountId=1,folder='INBOX',replyTo='',newsletter=false}={})=>{
    const content=filename?'Content-Type: multipart/mixed; boundary="test"\r\n\r\n--test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n'+body+'\r\n--test\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="'+filename+'"\r\n\r\n%PDF-1.7 synthetic invoice attachment for test\r\n%%EOF\r\n--test--':'Content-Type: text/plain; charset=utf-8\r\n\r\n'+body;
    return ingestMessage(env,Buffer.from('From: Sender <sender@example.invalid>\r\nTo: '+owner+(replyTo?'\r\nReply-To: '+replyTo:'')+(newsletter?'\r\nList-Unsubscribe: <mailto:unsubscribe@example.invalid>':'')+'\r\nSubject: '+subject+'\r\nMessage-ID: <'+randomUUID()+'@example.invalid>\r\nMIME-Version: 1.0\r\n'+content),{folder,uid:++uid,uidValidity:'categories'},{synthetic,accountId,notify:false});
  };
  const view=async query=>{const response=await call('/api/mailbox?'+query);assert.equal(response.status,200,await response.clone().text());return response.json();};
  return {env,app,headers,call,mail,view};
}
const snapshot=f=>JSON.stringify(['mail_messages','mail_message_state','mail_attachments'].map(table=>f.env.DB.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));

test('smart tabs partition incoming action, customer, finance and advertising across accounts',async t=>{
  const f=await fixture(t);
  const action=await f.mail('Anfrage zur Politur'),gmail=await f.mail('Termin verschieben',{accountId:2}),
    archived=await f.mail('Anfrage schon bearbeitet'),promo=await f.mail('Termin zur Produktvorstellung',{newsletter:true}),
    finance=await f.mail('Rechnung November'),ordinary=await f.mail('Nur eine Info');
  await f.call('/api/mailbox/state',{messageId:archived.id,folder:'Archive'});
  await f.call('/api/mailbox/state',{messageId:action.id,read:true});
  const get=async(query)=>new Set((await f.view('folder=all&'+query)).messages.map(m=>m.id));
  assert.deepEqual(await get('smart=action'),new Set([action.id,gmail.id]));
  assert.deepEqual(await get('smart=action&accountId=2'),new Set([gmail.id]));
  assert.deepEqual(await get('smart=customers'),new Set([archived.id]));
  assert.deepEqual(await get('smart=finance'),new Set([finance.id]));
  assert.deepEqual(await get('smart=other'),new Set([promo.id,ordinary.id]));
  const counts=await (await f.call('/api/mailbox/summary')).json();
  assert.equal(counts.actionRequired,2);
  assert.equal((await f.view('folder=all&smart=action&accountId=2')).actionRequired,2,'main badge is not filtered by the current account');
  assert.equal((await f.call('/api/mailbox?smart=bogus')).status,400);
});

test('local category views classify separately without changing inbox, originals, read state or working folders',async t=>{
  const f=await fixture(t),cases=[['Rechnung November','invoices'],['Zahlungsbestätigung','receipts'],['Anfrage Fahrzeugaufbereitung','inquiries'],['Termin am Donnerstag','appointments'],['Bestellbestätigung Politur','suppliers'],['Vielen Dank','other']],ids=new Map();
  for(const [subject,category] of cases)ids.set(category,(await f.mail(subject)).id);
  const before=await f.view('folder=INBOX'),saved=snapshot(f);
  for(const [,category] of cases){const data=await f.view('folder=all&category='+category);assert.deepEqual(data.messages.map(item=>item.id),[ids.get(category)]);assert.equal(data.categoryCounts[category].total,1);assert.equal(data.categoryCounts[category].unread,1);assert.equal(data.query.category,category);}
  const after=await f.view('folder=INBOX');assert.deepEqual(after.messages,before.messages);assert.deepEqual(after.counts,before.counts);assert.equal(snapshot(f),saved);assert.equal(after.totalUnread,6);
});
test('categories honor original spam/trash, working folders, account and synthetic boundaries',async t=>{
  const f=await fixture(t),first=await f.mail('Rechnung eins'),second=await f.mail('Rechnung zwei',{accountId:2}),synthetic=await f.mail('Rechnung Test',{synthetic:true});
  await f.mail('Rechnung Spam',{folder:'Spam'});await f.mail('Rechnung Trash',{folder:'Trash'});
  const moved=await f.mail('Rechnung verschoben');await f.call('/api/mailbox/state',{messageId:moved.id,folder:'Trash'});
  await f.env.DB.prepare("INSERT INTO mail_messages(id,dedupe_key,synthetic,direction,folder,from_name,from_address,to_json,subject,text_body,html_body,received_at,imported_at) VALUES(?,?,0,'OUTBOUND','Sent','Sender',?,'[]','Rechnung Ausgang','','',?,?)").bind(randomUUID(),randomUUID(),owner,new Date().toISOString(),new Date().toISOString()).run();
  const data=await f.view('folder=all&category=invoices');assert.deepEqual(new Set(data.messages.map(item=>item.id)),new Set([first.id,second.id]));assert.equal(data.categoryCounts.invoices.total,2);
  assert.deepEqual((await f.view('folder=all&category=invoices&accountId=2')).messages.map(item=>item.id),[second.id]);
  assert.deepEqual((await f.view('folder=all&category=invoices&test=true')).messages.map(item=>item.id),[synthetic.id]);
  assert.equal((await f.call('/api/mailbox?category=unknown')).status,400);
});
test('attachment names, ambiguous language, search and pagination retain deterministic bounded behavior',async t=>{
  const f=await fixture(t),attachment=await f.mail('Ihre Unterlagen',{filename:'Rechnung-2026.pdf'});await f.mail('Anfrage zum Preis',{body:'Bitte senden Sie die Rechnung später.'});
  const other=await f.mail('Eine Frage',{body:'Ich weiß noch nicht weiter.'});await f.mail('Rechnung weitere');
  const invoices=await f.view('folder=all&category=invoices&limit=1');assert.equal(invoices.total,2);assert.equal(invoices.messages.length,1);const page2=await f.view('folder=all&category=invoices&limit=1&offset=1');assert.notEqual(page2.messages[0].id,invoices.messages[0].id);
  assert.deepEqual((await f.view('folder=all&category=invoices&q=Unterlagen')).messages.map(item=>item.id),[attachment.id]);
  assert.deepEqual((await f.view('folder=all&category=other')).messages.map(item=>item.id),[other.id]);assert.equal((await f.view('folder=all&category=inquiries')).total,1);
});
test('category UI opens local views and returns to the untouched inbox without mark-as-read calls',async t=>{
  const f=await fixture(t);await f.mail('Rechnung für Material');await f.mail('Anfrage Fahrzeug');
  const dom=new JSDOM('<div id="root"></div>',{url:origin,pretendToBeVisual:true}),w=dom.window,previous=new Map(),requests=[];let pending=0;
  for(const [name,value] of Object.entries({window:w,document:w.document,localStorage:w.localStorage,HTMLElement:w.HTMLElement,Event:w.Event,fetch:async(url,options={})=>{pending++;requests.push({url:String(url),method:options.method??'GET'});try{return await f.app.fetch(new Request(new URL(url,origin),{...options,headers:{...f.headers,...options.headers}}));}finally{pending--;}}})){previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});}
  t.after(()=>{w.document.getElementById('root').replaceChildren();dom.window.close();for(const [name,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const settle=async()=>{for(let n=0;n<100;n++){await new Promise(resolve=>setTimeout(resolve,5));if(!pending){await new Promise(resolve=>setTimeout(resolve,5));if(!pending)return;}}throw Error('UI did not settle');};
  const root=w.document.getElementById('root');mountMailbox(root);await settle();const click=async selector=>{const node=root.querySelector(selector);assert.ok(node,selector);node.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  await click('[data-mail-folder="INBOX"]');const inbox=[...root.querySelectorAll('[data-region="items"] [data-mail-open]')].map(node=>node.dataset.mailOpen),before=snapshot(f);
  await click('[data-mail-category="invoices"]');assert.equal(root.querySelector('[data-cc-title]').textContent,'Rechnungen');assert.equal(root.querySelectorAll('[data-region="items"] [data-mail-open]').length,1);assert.ok(requests.some(item=>item.url.includes('category=invoices')));
  await click('[data-mail-folder="INBOX"]');assert.deepEqual([...root.querySelectorAll('[data-region="items"] [data-mail-open]')].map(node=>node.dataset.mailOpen),inbox);assert.equal(snapshot(f),before);assert.equal(requests.filter(item=>item.method==='POST').length,0);
});

test('open requests close only for a newer fully accepted customer reply in the same mailbox',async t=>{
  const f=await fixture(t);
  const inquiry=await f.mail('Anfrage zur Politur'),appointment=await f.mail('Termin verschieben',{replyTo:'kunde@example.invalid'});
  await f.mail('Rechnung November');
  await f.call('/api/mailbox/state',{messageId:inquiry.id,read:true});
  const open=async()=>new Set((await f.view('folder=INBOX&filter=openRequests')).messages.map(message=>message.id));
  const both=new Set([inquiry.id,appointment.id]);
  assert.deepEqual(await open(),both);
  async function addReply({target=inquiry,accountId=1,status='SENT',accepted=1,rejected=0,to='Sender@example.invalid',cc=[],at=new Date().toISOString(),linked=true}={}){
    const id=randomUUID(),addresses=list=>JSON.stringify(list.map(address=>({address})));
    await f.env.DB.prepare(`INSERT INTO mail_messages(id,dedupe_key,synthetic,direction,folder,from_name,from_address,to_json,cc_json,subject,text_body,html_body,received_at,imported_at,account_id)
      VALUES(?,?,0,'OUTBOUND','Sent','Sender',?,?,?,'Antwort','','',?,?,?)`).bind(id,randomUUID(),owner,addresses([to]),addresses(cc),at,at,accountId).run();
    if(linked)await f.env.DB.prepare('INSERT INTO mail_thread_links SELECT ?,message_id_hash FROM mail_messages WHERE id=?').bind(id,target.id).run();
    if(status)await f.env.DB.prepare('INSERT INTO mail_deliveries(request_id,message_id,status,accepted_count,rejected_count,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
      .bind(randomUUID(),id,status,accepted,rejected,at,at).run();
  }
  for(const entry of [{accountId:2},{linked:false},{status:null},{status:'PENDING',accepted:0},{status:'FAILED',accepted:0,rejected:1},{status:'UNKNOWN',accepted:0},
    {status:'PARTIAL',rejected:1,cc:['copy@example.invalid']},{to:'other@example.invalid'},{cc:['copy@example.invalid']},
    {at:'2000-01-01T10:00:00.000Z'},{target:appointment}]){
    await addReply(entry);
    assert.deepEqual(await open(),both,JSON.stringify(entry));
  }
  await addReply({cc:['SENDER@example.invalid']});
  assert.deepEqual(await open(),new Set([appointment.id]));
  await addReply({target:appointment,to:'kunde@example.invalid'});
  assert.deepEqual(await open(),new Set());
});

test('legacy newsletter and read appointment notices cannot fill the action badge on later syncs',async t=>{
  const f=await fixture(t);
  const old=await f.mail('Termin bestätigt: Juni',{body:'Der Termin steht.'});
  await f.call('/api/mailbox/state',{messageId:old.id,read:true});
  for(let i=0;i<105;i++)await f.mail('Termin für die Sommerveranstaltung '+i,{body:'Programm der Woche. Newsletter abbestellen'});
  const request=await f.mail('Termin verschieben',{accountId:2,body:'Können Sie den Termin verschieben?'});
  await f.call('/api/mailbox/state',{messageId:request.id,read:true});
  const first=await (await f.call('/api/mailbox/summary')).json();
  assert.ok(first.unread>99);
  assert.equal(first.actionRequired,1);
  assert.deepEqual((await f.view('folder=all&smart=action')).messages.map(message=>message.id),[request.id]);
  assert.equal((await (await f.call('/api/mailbox/summary')).json()).actionRequired,1);
});

test('legacy summaries use a German category preview without calling a provider',async t=>{
  const f=await fixture(t),entry=await f.mail('Anfrage zur Terminplanung');
  await f.env.DB.prepare("INSERT INTO mail_ai_classifications(message_id,status,category,confidence,reason,attempted_at) VALUES(?,'DONE','inquiries',1,'Customer asks about availability.',?)").bind(entry.id,new Date().toISOString()).run();
  const result=await f.view('smart=action');
  assert.equal(result.messages.find(m=>m.id===entry.id).triageSummary,'Kundenanfrage zur Prüfung.');
});
