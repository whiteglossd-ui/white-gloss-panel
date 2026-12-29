// Mehrere Google-Konten, private Gmail-Postfächer und die Outlook-Ansicht.
// Synthetische Daten, kein Website-Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {setting,protect} from '../src/worker.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {listMessages,listQuery} from '../server/mailbox-center.mjs';
import {createMailIntake} from '../server/mail-intake.mjs';
import {calendarSourcesHTML} from '../public/calendar-sources.js';
import {mountMailbox} from '../public/mailbox.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function fixture(t){
  const files=new Map();
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,11).toString('base64'),GOOGLE_CLIENT_ID:'fixture-client',GOOGLE_CLIENT_SECRET:'fixture-secret',DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const cookie='__Host-wg-session='+raw;
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  return {env,app,call,cookie};
}

async function addMailbox(call,email){
  const response=await call('/api/mailbox/settings',{create:true,email,username:email,password:'synthetic-secret',imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true});
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).accountId;
}

test('Kalenderfehler google_permissions entsteht bei fehlenden Google-Leserechten und bleibt am betroffenen Konto',async t=>{
  const f=await fixture(t);
  const token=await protect(f.env,'access-a'),refresh=await protect(f.env,'refresh-a');
  await f.env.DB.prepare('INSERT INTO calendar_google_accounts(subject,email,token,refresh,expires,client) VALUES(?,?,?,?,?,NULL)').bind('sub-a','a@example.invalid',token,refresh,Date.now()+3600000).run();
  await f.env.DB.prepare('INSERT INTO calendar_google_accounts(subject,email,token,refresh,expires,client) VALUES(?,?,?,?,?,NULL)').bind('sub-b','b@example.invalid',await protect(f.env,'access-b'),await protect(f.env,'refresh-b'),Date.now()+3600000).run();
  for(const [key,value] of Object.entries({calendarOAuth:true,calendarReadApproved:true,calendarSubject:'sub-a',calendarAccount:'a@example.invalid',calendarExpiresAt:Date.now()+3600000,calendarToken:token,calendarRefreshToken:refresh}))await setting(f.env,key,value);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const auth=options.headers.Authorization;
    if(String(url).includes('sub')||auth==='Bearer access-b')return new Response('denied',{status:403});
    if(auth==='Bearer access-a')return Response.json({items:[{id:'cal-a',summary:'Arbeit',accessRole:'owner'}]});
    return new Response('denied',{status:403});
  });
  const denied=await f.call('/api/calendar-sources/available',{subject:'sub-b'});
  assert.equal(denied.status,409);
  assert.match((await denied.json()).error,/Google-Leserechte/);
  const all=await (await f.call('/api/calendar-sources/available',{all:true})).json();
  assert.equal(all.items.length,1);
  assert.equal(all.accountErrors[0].email,'b@example.invalid');
  const view=await (await f.call('/api/calendar-sources')).json();
  const failed=view.connection.accounts.find(account=>account.subject==='sub-b');
  assert.equal(failed.needsReconnect,true);
  assert.match(failed.lastError,/b@example.invalid/);
  const html=calendarSourcesHTML(view,{settings:true,available:all.items});
  const dom=new JSDOM(html),doc=dom.window.document;
  assert.match(doc.body.textContent,/Google-Konto verbinden/);
  assert.equal(doc.querySelector('[data-calendar-reconnect="sub-b"]')?.textContent.includes('verbinden'),true);
  assert.match(doc.body.textContent,/Google-Leserechte fehlen/);
  assert.equal(doc.querySelector('[data-calendar-add="sub-a"] select[name=providerId]')?.getAttribute('aria-label'),'Google-Kalender a@example.invalid');
  dom.window.close();
});

test('Trennen des aktiven Kalenderkontos lässt das andere Konto verbunden',async t=>{
  const f=await fixture(t);
  await f.env.DB.prepare('INSERT INTO calendar_google_accounts(subject,email,token,refresh,expires,client) VALUES(?,?,?,?,?,NULL)').bind('sub-a','a@example.invalid',await protect(f.env,'a'),await protect(f.env,'ra'),Date.now()+3600000).run();
  await f.env.DB.prepare('INSERT INTO calendar_google_accounts(subject,email,token,refresh,expires,client) VALUES(?,?,?,?,?,NULL)').bind('sub-b','b@example.invalid',await protect(f.env,'b'),await protect(f.env,'rb'),Date.now()+3600000).run();
  for(const [key,value] of Object.entries({calendarOAuth:true,calendarReadApproved:true,calendarSubject:'sub-a',calendarAccount:'a@example.invalid',calendarId:'cal-a'}))await setting(f.env,key,value);
  assert.equal((await f.call('/api/calendar-sources/disconnect',{subject:'sub-a'})).status,200);
  const view=await (await f.call('/api/calendar-sources')).json();
  assert.deepEqual(view.connection.accounts.map(account=>account.email),['b@example.invalid']);
  assert.equal(view.connection.activeSubject,'sub-b');
  assert.equal(view.connection.oauthConnected,true);
});

test('private Gmail-Nachrichten bleiben für KI, MCP-Suche und Auftragsübernahme unsichtbar',async t=>{
  const f=await fixture(t);
  const business=await addMailbox(f.call,owner);
  const privateId=await addMailbox(f.call,'privat@example.invalid');
  await f.env.DB.prepare('INSERT INTO mailbox_automation_policy(account_id,ai_sort,receipt_scan,private_mode) VALUES(?,0,0,1)').bind(privateId).run();
  const open=await ingestMessage(f.env,Buffer.from('From: Kunde <kunde@example.invalid>\r\nTo: '+owner+'\r\nSubject: Sichtbare Anfrage\r\nMessage-ID: <sichtbar@example.invalid>\r\n\r\nBitte Angebot.'),{folder:'INBOX',uid:1,uidValidity:'biz'},{accountId:business,notify:false});
  const hidden=await ingestMessage(f.env,Buffer.from('From: Privat <freund@example.invalid>\r\nTo: privat@example.invalid\r\nSubject: Private Nachricht\r\nMessage-ID: <privat@example.invalid>\r\n\r\nNur fuer den Betreiber.'),{folder:'INBOX',uid:1,uidValidity:'priv'},{accountId:privateId,notify:false});
  const visible=await listMessages(f.env,0,{...listQuery(new URLSearchParams('folder=all&q=Nachricht')),hidePrivate:true});
  assert.equal(visible.messages.some(row=>row.id===hidden.id),false);
  const ownerView=await (await f.call('/api/mailbox?folder=all')).json();
  assert.equal(ownerView.messages.some(row=>row.id===hidden.id),true);
  assert.equal(ownerView.accounts.find(account=>account.id===privateId).unread,1);
  await assert.rejects(createMailIntake(f.env,{confirmed:true,messageId:hidden.id,name:'Privat'},0),/Private Postfächer/);
  const linked=await f.call('/api/mailbox/link-order',{messageId:hidden.id,orderId:randomUUID()});
  assert.equal(linked.status,403);
  const detail=await (await f.call('/api/mailbox/message/'+hidden.id)).json();
  assert.equal(detail.intake,null);
  const suggestion=await f.call('/api/mailbox/reply-suggestion',{messageId:hidden.id,style:'short',confirmed:true});
  assert.equal(suggestion.status,403);
  const staff=await f.app.fetch(new Request(origin+'/api/mailbox?folder=all',{headers:{origin}}));
  assert.equal(staff.status,401);
  assert.equal(open.id.length,36);
});

test('E-Mail-Ansicht zeigt Alle E-Mails, Postfächer mit Ungelesen-Zahl und das Konto je Nachricht',async t=>{
  const f=await fixture(t);
  const first=await addMailbox(f.call,owner);
  const second=await addMailbox(f.call,'buero@example.invalid');
  await ingestMessage(f.env,Buffer.from('From: Kunde <kunde@example.invalid>\r\nTo: '+owner+'\r\nSubject: Erste Mail\r\nMessage-ID: <eins@example.invalid>\r\n\r\nHallo'),{folder:'INBOX',uid:1,uidValidity:'one'},{accountId:first,notify:false});
  await ingestMessage(f.env,Buffer.from('From: Buero <buero-kunde@example.invalid>\r\nTo: buero@example.invalid\r\nSubject: Zweite Mail\r\nMessage-ID: <zwei@example.invalid>\r\n\r\nHallo'),{folder:'INBOX',uid:1,uidValidity:'two'},{accountId:second,notify:false});
  const html='<div id="root"></div>',dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window,previous=new Map();
  let pending=0;
  for(const [name,value] of Object.entries({window:w,document:w.document,localStorage:w.localStorage,HTMLElement:w.HTMLElement,Event:w.Event,fetch:async(url,options={})=>{pending++;try{return await f.app.fetch(new Request(new URL(url,origin),{...options,headers:{...options.headers,origin,cookie:f.cookie}}));}finally{pending--;}}})){
    previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
  }
  t.after(()=>{dom.window.close();for(const [name,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const settle=async()=>{for(let n=0;n<160;n++){await pause(5);if(!pending){await pause(5);if(!pending)return;}}throw Error('UI did not settle');};
  const root=w.document.getElementById('root');
  mountMailbox(root,{resetOnOpen:true,startSmart:true});
  await settle();
  assert.equal(root.querySelector('[data-cc-title]').textContent,'Alle E-Mails');
  assert.equal(root.querySelector('[data-mail-all]').classList.contains('active'),true);
  assert.match(root.querySelector('.cc-mailboxes').textContent,/buero@example.invalid/);
  assert.equal(root.querySelector('[data-mail-account="'+second+'"] .cc-count')?.textContent,'1');
  assert.equal(root.querySelectorAll('[data-mail-account-label]').length,2);
  assert.ok(root.querySelector('.cc-list'));
  assert.ok(root.querySelector('.cc-reader'));
  assert.ok(root.querySelector('[data-cc-rail]'));
  root.querySelector('[data-mail-account="'+second+'"]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
  await settle();
  assert.equal(root.querySelectorAll('.cc-row[data-mail-open]').length,1);
  assert.match(root.querySelector('.cc-row[data-mail-open]').textContent,/Zweite Mail/);
  assert.equal(root.querySelector('[data-mail-account-label]'),null);
});
