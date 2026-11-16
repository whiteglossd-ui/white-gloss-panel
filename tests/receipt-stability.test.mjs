import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {attachReceiptAssistant} from '../public/assistant.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const suggestion={kind:'receipt',createdAt:'2026-11-16T00:00:00Z',result:{partner:'Testlieferant',documentDate:null,amountMinor:null,category:'UNCLEAR',paymentPath:'UNKNOWN',note:'',warnings:[],confidence:0}};
function fixture(t,fetchImpl=async()=>{throw Error('Unrequested provider access');}){
 const dom=new JSDOM('<main><div id="receipt"></div></main>',{url:'https://panel.example.invalid/#finance-receipts'}),w=dom.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');this.querySelector('button')?.focus();};
 w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
 for(const [name,value] of Object.entries({window:w,document:w.document,fetch:fetchImpl})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
  t.after(()=>descriptor?Object.defineProperty(globalThis,name,descriptor):delete globalThis[name]);
 }
 t.after(()=>dom.window.close());
 const root=w.document.querySelector('#receipt');attachReceiptAssistant(root,{id:'00000000-0000-4000-8000-000000000001'});
 const button=root.querySelector('[data-assistant-start]'),dialog=()=>w.document.querySelector('dialog.assistant-confirm');
 const open=()=>{button.focus();button.click();assert.ok(dialog());};
 const submit=()=>{const form=dialog().querySelector('form');form.elements.confirmed.checked=true;form.requestSubmit();};
 return {w,root,button,dialog,open,submit};
}

for(const method of ['button','cancel','close'])test(`receipt analysis ${method} cancellation releases the actual UI and can reopen`,async t=>{
 let calls=0;const f=fixture(t,async()=>{calls++;throw Error('Unexpected call');});f.open();assert.equal(f.button.disabled,true);
 if(method==='button')f.dialog().querySelector('[data-assistant-cancel]').click();
 else if(method==='close')f.dialog().close();
 else{const event=new f.w.Event('cancel',{cancelable:true});if(f.dialog().dispatchEvent(event))f.dialog()?.close();}
 await tick();assert.equal(f.dialog(),null);assert.equal(f.button.disabled,false);assert.equal(calls,0);assert.equal(f.w.document.activeElement,f.button);
 f.open();f.dialog().querySelector('[data-assistant-cancel]').click();await tick();assert.equal(f.dialog(),null);
});

test('navigation away from a receipt closes its pending analysis dialog',async t=>{
 const f=fixture(t);f.open();f.root.remove();await tick();assert.equal(f.dialog(),null);assert.equal(f.button.disabled,false);
});

for(const outcome of ['success','failure'])test(`closing an in-flight receipt analysis aborts its request and ignores late ${outcome}`,async t=>{
 let release,signal;const response=new Promise(resolve=>release=resolve),f=fixture(t,async(_url,options)=>{signal=options.signal;return response;});
 f.open();f.submit();await tick();assert.ok(signal);f.dialog().querySelector('[data-assistant-cancel]').click();await tick();
 assert.equal(signal.aborted,true);assert.equal(f.dialog(),null);assert.equal(f.button.disabled,false);
 release(outcome==='success'?Response.json({suggestion}):Response.json({error:'Late failure'},{status:502}));await tick();
 assert.equal(f.root.querySelector('[data-assistant-output]').textContent,'');assert.equal(f.root.querySelector('[data-assistant-message]').textContent,'');assert.equal(f.button.disabled,false);
});

test('an explicitly retried analysis reuses its request id and only completes once',async t=>{
 const ids=[];const f=fixture(t,async(_url,options)=>{ids.push(JSON.parse(options.body).requestId);return ids.length===1?Response.json({error:'Vorübergehend nicht verfügbar'},{status:503}):Response.json({suggestion});});
 f.open();f.submit();await tick();assert.match(f.dialog().textContent,/Vorübergehend nicht verfügbar/);f.submit();await tick();
 assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal(f.dialog(),null);assert.equal(f.button.disabled,false);assert.match(f.root.querySelector('[data-assistant-output]').textContent,/Testlieferant/);
});
