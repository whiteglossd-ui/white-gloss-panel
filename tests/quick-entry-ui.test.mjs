import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {randomBytes} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {openQuickEntry,openReplyTemplate} from '../public/quick-entry.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',now=()=>new Date('2026-11-16T10:00:00Z');
async function fixture(t,options={}){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:{fetch:async()=>new Response('asset')},BUCKET:{async put(){},async get(){return null;},async delete(){}}};
  const app=await createApplication(env),token=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(token),owner,Date.now()+3600000,Date.now()).run();
  const dom=new JSDOM('<button id="launch">Schnelleingabe</button>',{url:origin}),w=dom.window,doc=w.document,calls=[],saved=[];doc.querySelector('button').focus();
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  t.after(()=>{w.close();env.DB.close();});
  const fetchImpl=async(path,request)=>{assert.match(path,/^\/api\/mailbox\/(note|task)(\?test=true)?$/);calls.push({path,request});const response=await app.fetch(new Request(origin+path,{...request,headers:{...request.headers,origin,cookie:'__Host-wg-session='+token}}));return options.respond?options.respond(response):response;};
  const ui=openQuickEntry({document:doc,fetchImpl,now,initialCommand:options.initialCommand,synthetic:options.synthetic??true,onSaved:result=>saved.push(result)});
  const $=selector=>doc.querySelector(selector),settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
  const input=(selector,value)=>{$(selector).value=value;$(selector).dispatchEvent(new w.Event('input',{bubbles:true}));};
  const submit=selector=>$(selector).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  const preview=command=>{input('[name="command"]',command);submit('[data-quick-input]');};
  return {env,dom,w,doc,calls,saved,ui,$,settle,input,submit,preview};
}
test('dictated note is only saved after editable preview and through the existing owner API',async t=>{
  const f=await fixture(t);f.preview('Notiz Kunde möchte Rückruf');assert.equal(f.calls.length,0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_notes').first()).n,0);
  f.input('[data-quick-preview] [name="body"]','Kunde möchte Rückruf nach 16 Uhr');f.submit('[data-quick-preview]');await f.settle();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/mailbox/note?test=true');assert.equal(f.calls[0].request.credentials,'same-origin');
  const row=await f.env.DB.prepare('SELECT * FROM mail_notes').first();assert.equal(row.body,'Kunde möchte Rückruf nach 16 Uhr');assert.equal(row.synthetic,1);assert.equal(f.saved[0].id,row.id);
  assert.equal(f.$('dialog'),null);assert.equal(f.doc.activeElement.id,'launch');assert.equal(f.w.localStorage.length,0);assert.equal(f.w.sessionStorage.length,0);
});
test('ambiguous reminder remains editable and never defaults to today or saves prematurely',async t=>{
  const f=await fixture(t);f.preview('Erinnerung Montag um halb zehn Rückruf');assert.equal(f.$('[name="due"]').value,'');assert.equal(f.$('[name="time"]').value,'');
  f.submit('[data-quick-preview]');await f.settle();assert.equal(f.calls.length,0);assert.match(f.$('[data-quick-status]').textContent,/Datum/);
  f.input('[name="due"]','2026-11-18');f.input('[name="time"]','09:30');f.submit('[data-quick-preview]');await f.settle();
  const row=await f.env.DB.prepare('SELECT * FROM mail_tasks').first();assert.equal(row.due_date,'2026-11-18');assert.equal(row.due_time,'09:30');assert.equal(row.remind,1);assert.equal(row.synthetic,1);assert.equal(row.task_type,'call');
});
test('cancel, Escape and navigation remove the dialog without writes or retained text',async t=>{
  const f=await fixture(t);f.preview('Notiz <img src=x onerror=alert(1)>');assert.equal(f.$('img'),null);f.$('dialog').dispatchEvent(new f.w.Event('cancel',{cancelable:true}));assert.equal(f.$('dialog'),null);assert.equal(f.calls.length,0);
  openQuickEntry({document:f.doc,fetchImpl:()=>{throw Error('must not fetch');}});f.w.dispatchEvent(new f.w.Event('popstate'));assert.equal(f.$('dialog'),null);
  openQuickEntry({document:f.doc,fetchImpl:()=>{throw Error('must not fetch');}});f.$('[data-quick-close]').click();assert.equal(f.$('dialog'),null);
});
test('changing the dictated source invalidates the old preview',async t=>{
  const f=await fixture(t);f.preview('Notiz erster Text');f.input('[name="command"]','Notiz zweiter Text');assert.equal(f.$('[data-quick-preview]').hidden,true);
  f.submit('[data-quick-preview]');await f.settle();assert.equal(f.calls.length,0);
  f.submit('[data-quick-input]');assert.equal(f.$('[data-quick-preview] [name="body"]').value,'zweiter Text');
});
test('double submission claims one save and a late success cannot recreate a closed dialog',async t=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});const f=await fixture(t,{respond:async response=>{await pending;return response;}});
  f.preview('Notiz nur einmal');f.submit('[data-quick-preview]');f.submit('[data-quick-preview]');await f.settle();assert.equal(f.calls.length,1);
  f.$('[data-quick-close]').click();release();await f.settle();assert.equal(f.$('dialog'),null);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_notes').first()).n,1);
});
test('an uncertain network result prevents a second save and preserves the preview for checking',async t=>{
  const f=await fixture(t,{respond:async()=>{throw Error('connection lost');}});f.preview('Notiz Ausgang prüfen');f.submit('[data-quick-preview]');await f.settle();
  assert.match(f.$('[data-quick-status]').textContent,/Ausgang.*unklar/);assert.equal(f.$('[data-quick-save]').disabled,true);f.submit('[data-quick-preview]');await f.settle();assert.equal(f.calls.length,1);
  assert.equal(f.$('[data-quick-preview] [name="body"]').value,'Ausgang prüfen');
});
test('reply templates stay local, escape source data and only apply an edited draft explicitly',async t=>{
  const f=await fixture(t);f.ui.close();const applied=[];openReplyTemplate({document:f.doc,text:'<img src=x onerror=alert(1)> Bitte 20 Euro zusagen!',onApply:value=>applied.push(value)});
  assert.equal(f.$('img'),null);assert.equal(applied.length,0);assert.equal(f.calls.length,0);
  f.input('[name="reply"]','Mein geprüfter Entwurf.');f.submit('[data-reply-preview]');assert.deepEqual(applied,['Mein geprüfter Entwurf.']);assert.equal(f.$('dialog'),null);assert.equal(f.calls.length,0);
});
test('price tools make own catalog and external research distinct and transmit no command text',async t=>{
  const f=await fixture(t);f.preview('Notiz Erika erika@example.invalid');const link=f.$('[data-quick-research]');assert.match(link.href,/Fahrzeugaufbereitung/);assert.doesNotMatch(link.href,/Erika|example/);assert.equal(link.target,'_blank');assert.match(link.rel,/noreferrer/);assert.equal(f.calls.length,0);
  assert.match(f.$('dialog').textContent,/Eigene Katalogpreise/);assert.match(f.$('dialog').textContent,/keine geprüften Marktpreise/);
});

test('a prefilled assistant task waits for confirmation and is saved exactly once without a reminder',async t=>{
  const f=await fixture(t,{initialCommand:'Aufgabe: morgen Material bestellen'});
  assert.equal(f.$('[name="due"]').value,'2026-11-17');
  assert.equal(f.$('[name="remind"]').checked,false);
  assert.equal(f.calls.length,0);
  f.submit('[data-quick-preview]');f.submit('[data-quick-preview]');await f.settle();
  assert.equal(f.calls.length,1);
  const row=await f.env.DB.prepare('SELECT * FROM mail_tasks').first();
  assert.equal(row.title,'Material bestellen');assert.equal(row.due_date,'2026-11-17');assert.equal(row.remind,0);
});
