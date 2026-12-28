// Neue E-Mails, Login-Zeit, Filter Alle und wichtige Nachrichten. Synthetische Daten, kein Website-Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import vm from 'node:vm';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest,recordUserLogin,previousUserLogin,redeemLogin} from '../server/auth.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {mountMailbox} from '../public/mailbox.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',password='Synthetic password for tests only';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,17).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);
  const session=async()=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookie=await session();
  const call=(path,body,extraCookie=cookie)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie:extraCookie,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  let uid=0;
  const mail=async(subject,{from='sender@example.invalid',body='Nachricht',newsletter=false,receivedAt=null}={})=>{
    const date=receivedAt?'\r\nDate: '+new Date(receivedAt).toUTCString():'';
    return ingestMessage(env,Buffer.from('From: Sender <'+from+'>\r\nTo: '+owner+(newsletter?'\r\nList-Unsubscribe: <mailto:unsubscribe@example.invalid>':'')+'\r\nSubject: '+subject+'\r\nMessage-ID: <'+randomUUID()+'@example.invalid>'+date+'\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n'+body),{folder:'INBOX',uid:++uid,uidValidity:'neu'},{notify:false});
  };
  return {env,app,call,cookie,mail,session};
}

async function emailLogin(env){
  const raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_tokens(hash,email,return_to,expires_at) VALUES(?,?,?,?)').bind(digest(raw),owner,'/auth/password',Date.now()+600000).run();
  const response=await redeemLogin(env,new Request(origin+'/auth/redeem',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({token:raw})}));
  assert.equal(response.status,200,await response.clone().text());
  return response.headers.get('set-cookie').split(';')[0];
}

test('Anmeldung merkt den vorherigen Login je Nutzer, Neuladen überschreibt ihn nicht',async t=>{
  const f=await fixture(t);
  const first=Date.now()-120000,second=Date.now()-60000;
  await recordUserLogin(f.env,owner,first);
  assert.equal(await previousUserLogin(f.env,owner),null,'erster Login hat noch keinen Vorgänger');
  await recordUserLogin(f.env,owner,second);
  assert.equal(await previousUserLogin(f.env,owner),first);
  await f.call('/api/mailbox');
  await f.call('/api/mailbox/summary');
  await f.call('/api/state');
  assert.equal(await previousUserLogin(f.env,owner),first,'Lesen und Neuladen ändern den vorherigen Login nicht');
  const row=await f.env.DB.prepare('SELECT previous_at,current_at FROM auth_user_logins WHERE user_key=?').bind(owner).first();
  assert.equal(row.current_at,second);
});

test('Passwort-Login verschiebt den vorherigen Login, die Sitzung danach nicht',async t=>{
  const f=await fixture(t);
  const setupCookie=await emailLogin(f.env);
  const saved=await f.app.fetch(new Request(origin+'/auth/password',{method:'POST',headers:{origin,cookie:setupCookie,'Content-Type':'application/json'},body:JSON.stringify({password,confirmation:password})}));
  assert.equal(saved.status,200,await saved.clone().text());
  const login=await f.app.fetch(new Request(origin+'/auth/password/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({email:owner,password})}));
  assert.equal(login.status,200,await login.clone().text());
  const afterFirst=await f.env.DB.prepare('SELECT previous_at,current_at FROM auth_user_logins WHERE user_key=?').bind(owner).first();
  assert.ok(afterFirst.current_at);
  const previous=afterFirst.current_at;
  await pause(5);
  const again=await f.app.fetch(new Request(origin+'/auth/password/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({email:owner,password})}));
  assert.equal(again.status,200);
  const afterSecond=await f.env.DB.prepare('SELECT previous_at,current_at FROM auth_user_logins WHERE user_key=?').bind(owner).first();
  assert.equal(afterSecond.previous_at,previous);
  const cookie=again.headers.get('set-cookie').split(';')[0];
  await f.call('/api/mailbox/summary',undefined,cookie);
  const afterReload=await f.env.DB.prepare('SELECT previous_at,current_at FROM auth_user_logins WHERE user_key=?').bind(owner).first();
  assert.deepEqual(afterReload,afterSecond);
});

test('E-Mail-Ansicht zählt nur Eingänge nach dem vorherigen Login',async t=>{
  const f=await fixture(t),first=Date.now()-120000,previous=Date.now()-60000;
  await recordUserLogin(f.env,owner,first);
  await recordUserLogin(f.env,owner,previous);
  await f.mail('Alte Nachricht',{receivedAt:first-1000});
  await f.mail('Neue Nachricht',{receivedAt:first+1000});
  const view=await (await f.call('/api/mailbox?folder=all')).json();
  assert.equal(view.newSinceLogin,1);
  assert.equal(view.previousLoginAt,first);
  const summary=await (await f.call('/api/mailbox/summary')).json();
  assert.equal(summary.newSinceLogin,1);
  assert.equal(summary.unread,2);
  const counts=await (await f.call('/api/panel/counts')).json();
  assert.equal(counts.mailUnread,2);
});

test('wichtige E-Mails nutzen die vorhandene Einordnung und nie Werbung',async t=>{
  const f=await fixture(t);
  const inquiry=await f.mail('Anfrage zur Politur',{body:'Ich interessiere mich für eine Aufbereitung.'});
  const invoice=await f.mail('Rechnung November');
  const promo=await f.mail('Newsletter Produktvorstellung',{newsletter:true,body:'Vom Newsletter abmelden'});
  const ordinary=await f.mail('Nur eine Info');
  const customerMail=await f.mail('Kurze Rückfrage',{from:'kunde@example.invalid'});
  const at=new Date().toISOString();
  await f.env.DB.prepare('INSERT INTO customers(id,data,search,synthetic,version,created_at,updated_at) VALUES(?,?,?,0,1,?,?)').bind(randomUUID(),JSON.stringify({name:'Kunde',email:'kunde@example.invalid',emailKey:'kunde@example.invalid'}),'kunde',at,at).run();
  const view=await (await f.call('/api/mailbox?folder=all')).json();
  const ids=new Set(view.important.map(item=>item.id));
  assert.equal(ids.has(inquiry.id),true);
  assert.equal(ids.has(invoice.id),true);
  assert.equal(ids.has(customerMail.id),true);
  assert.equal(ids.has(promo.id),false,'Werbung und Newsletter sind nie wichtig');
  assert.equal(ids.has(ordinary.id),false);
});

test('Öffnen von E-Mail setzt Postfach und Filter auf Alle, wichtige Mails stehen oben',async t=>{
  const f=await fixture(t);
  await f.mail('Anfrage zur Politur');
  await f.mail('Newsletter Produktvorstellung',{newsletter:true});
  const previous=Date.now()-30000;
  await recordUserLogin(f.env,owner,previous-30000);
  await recordUserLogin(f.env,owner,previous);
  const html='<div id="root"></div>',dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window,previousGlobals=new Map(),requests=[];
  let pending=0;
  for(const [name,value] of Object.entries({window:w,document:w.document,localStorage:w.localStorage,HTMLElement:w.HTMLElement,Event:w.Event,fetch:async(url,options={})=>{pending++;requests.push(String(url));try{return await f.app.fetch(new Request(new URL(url,origin),{...options,headers:{...options.headers,origin,cookie:f.cookie}}));}finally{pending--;}}})){
    previousGlobals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));
    Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
  }
  t.after(()=>{w.document.getElementById('root').replaceChildren();dom.window.close();for(const [name,descriptor] of previousGlobals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const settle=async()=>{for(let n=0;n<120;n++){await pause(5);if(!pending){await pause(5);if(!pending)return;}}throw Error('UI did not settle');};
  const root=w.document.getElementById('root');
  mountMailbox(root,{startSmart:true,resetOnOpen:true});
  await settle();
  const click=async selector=>{const node=root.querySelector(selector);assert.ok(node,selector);node.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  assert.equal(root.querySelector('[data-cc-title]').textContent,'Alle E-Mails');
  assert.equal(root.querySelector('[data-mail-smart="all"]').getAttribute('aria-pressed'),'true');
  assert.match(root.querySelector('[data-mail-since-login]').textContent,/seit der letzten Anmeldung neu/);
  assert.ok(root.querySelector('[data-mail-important]'));
  assert.match(root.querySelector('[data-mail-important]').textContent,/Wichtige E-Mails/);
  assert.match(root.querySelector('[data-mail-important]').textContent,/Anfrage zur Politur/);
  assert.doesNotMatch(root.querySelector('[data-mail-important]').textContent,/Newsletter/);
  await click('[data-mail-folder="INBOX"]');
  assert.equal(root.querySelector('[data-cc-title]').textContent,'E-Mail');
  assert.equal(root.querySelector('[data-mail-folder="INBOX"]').classList.contains('active'),true);
  root.replaceChildren();
  mountMailbox(root,{startSmart:true,resetOnOpen:true});
  await settle();
  assert.equal(root.querySelector('[data-cc-title]').textContent,'Alle E-Mails');
  assert.equal(root.querySelector('[data-mail-smart="all"]').getAttribute('aria-pressed'),'true');
});

test('Service Worker setzt das App-Abzeichen bei neuer E-Mail',async()=>{
  const badges=[],listeners=new Map();
  const self={location:{origin},navigator:{setAppBadge:async count=>badges.push(count),clearAppBadge:async()=>badges.push(0)},registration:{showNotification:async()=>{}},clients:{matchAll:async()=>[]},addEventListener:(type,handler)=>listeners.set(type,handler)};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL,fetch:async()=>Response.json({unread:4})});
  let waiting;
  listeners.get('push')({data:{json:()=>({title:'White Gloss',body:'Neue E-Mail im Panel.',url:'/#mailbox',tag:'wg-mail',badge:3})},waitUntil:task=>{waiting=task;}});
  await waiting;
  assert.deepEqual(badges,[3]);
  listeners.get('push')({data:{json:()=>({title:'White Gloss',body:'Neue E-Mail im Panel.',url:'/#mailbox',tag:'wg-mail'})},waitUntil:task=>{waiting=task;}});
  await waiting;
  assert.deepEqual(badges,[3,4]);
});
