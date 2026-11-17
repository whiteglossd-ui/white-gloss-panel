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
  const mail=async(subject,{body='Nachricht',filename=null,synthetic=false,accountId=1,folder='INBOX'}={})=>{
    const content=filename?'Content-Type: multipart/mixed; boundary="test"\r\n\r\n--test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n'+body+'\r\n--test\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="'+filename+'"\r\n\r\n%PDF-1.7 synthetic invoice attachment for test\r\n%%EOF\r\n--test--':'Content-Type: text/plain; charset=utf-8\r\n\r\n'+body;
    return ingestMessage(env,Buffer.from('From: Sender <sender@example.invalid>\r\nTo: '+owner+'\r\nSubject: '+subject+'\r\nMessage-ID: <'+randomUUID()+'@example.invalid>\r\nMIME-Version: 1.0\r\n'+content),{folder,uid:++uid,uidValidity:'categories'},{synthetic,accountId,notify:false});
  };
  const view=async query=>{const response=await call('/api/mailbox?'+query);assert.equal(response.status,200,await response.clone().text());return response.json();};
  return {env,app,headers,call,mail,view};
}
const snapshot=f=>JSON.stringify(['mail_messages','mail_message_state','mail_attachments'].map(table=>f.env.DB.sql.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()));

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
  await click('[data-mail-category="invoices"]');assert.match(root.querySelector('[data-region="list"]').textContent,/Rechnungen/);assert.match(root.textContent,/Lokale Regeln/);assert.equal(root.querySelectorAll('[data-region="items"] [data-mail-open]').length,1);assert.ok(requests.some(item=>item.url.includes('category=invoices')));
  await click('[data-mail-folder="INBOX"]');assert.deepEqual([...root.querySelectorAll('[data-region="items"] [data-mail-open]')].map(node=>node.dataset.mailOpen),inbox);assert.equal(snapshot(f),before);assert.equal(requests.filter(item=>item.method==='POST').length,0);
});
test('an opened e-mail is reported as a history layer on narrow screens only, and the layer can close it',async t=>{
  const f=await fixture(t);await f.mail('Frage zur Politur');
  const dom=new JSDOM('<div id="root"></div>',{url:origin,pretendToBeVisual:true}),w=dom.window,previous=new Map();let pending=0,narrow=true;
  w.matchMedia=()=>({matches:narrow});w.Element.prototype.scrollIntoView=()=>{};
  for(const [name,value] of Object.entries({window:w,document:w.document,localStorage:w.localStorage,HTMLElement:w.HTMLElement,Event:w.Event,fetch:async(url,options={})=>{pending++;try{return await f.app.fetch(new Request(new URL(url,origin),{...options,headers:{...f.headers,...options.headers}}));}finally{pending--;}}})){previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});}
  t.after(()=>{w.document.getElementById('root').replaceChildren();dom.window.close();for(const [name,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const settle=async()=>{for(let n=0;n<100;n++){await new Promise(resolve=>setTimeout(resolve,5));if(!pending){await new Promise(resolve=>setTimeout(resolve,5));if(!pending)return;}}throw Error('UI did not settle');};
  const root=w.document.getElementById('root'),calls=[],last=()=>calls.at(-1),open=()=>Boolean(root.querySelector('.cc-mail.has-detail'));
  mountMailbox(root,{layer:(target,isOpen,close,id)=>calls.push({target,isOpen,close,id})});
  assert.deepEqual([calls.length,last().isOpen,last().target===root],[1,false,true],'the mount reports its state before anything is loaded');
  await settle();const click=async selector=>{const node=root.querySelector(selector);assert.ok(node,selector);node.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  await click('[data-mail-folder="INBOX"]');assert.equal(last().isOpen,false);
  await click('[data-region="items"] [data-mail-open]');assert.ok(open());assert.equal(last().isOpen,true,'narrow: the opened mail is a layer');assert.equal(last().id,root.querySelector('[data-region="items"] [data-mail-open]').dataset.mailOpen,'the layer names the opened mail');assert.equal(typeof last().close,'function');
  last().close();assert.equal(open(),false,'the layer closes the mail');assert.equal(last().isOpen,false);assert.equal(root.querySelectorAll('[data-region="items"] [data-mail-open]').length,1,'the list is still there');
  await click('[data-region="items"] [data-mail-open]');assert.equal(last().isOpen,true);await click('[data-mail-close]');assert.equal(open(),false);assert.equal(last().isOpen,false,'the arrow in the reader ends the layer');
  narrow=false;await click('[data-region="items"] [data-mail-open]');assert.ok(open());assert.equal(last().isOpen,false,'wide: list and mail stand side by side, no layer');
  await click('[data-mail-close]');assert.equal(open(),false);
});
