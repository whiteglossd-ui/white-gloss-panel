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
 const button=root.querySelector('[data-assistant-start]'),cancel=()=>root.querySelector('[data-assistant-cancel]');
 return {w,root,button,cancel};
}

for(const method of ['click','navigation','removal'])test('an active receipt check cancels on '+method+' and ignores a late result',async t=>{
 let finish,signal;const pending=new Promise(resolve=>finish=resolve);
 const f=fixture(t,async(_url,options)=>{signal=options.signal;return pending;});
 f.button.click();assert.equal(f.button.disabled,true);assert.ok(f.cancel());
 if(method==='click')f.cancel().click();
 if(method==='navigation')f.w.dispatchEvent(new f.w.Event('popstate'));
 if(method==='removal')f.root.remove();
 await tick();assert.ok(signal.aborted);assert.equal(f.cancel(),null);assert.equal(f.button.disabled,false);
 finish(Response.json({suggestion}));await tick();
 assert.equal(f.root.querySelector('[data-assistant-output]').textContent,'');
});

test('retrying the same selected receipt retains its request id',async t=>{
 const ids=[];const f=fixture(t,async(_url,options)=>{
   ids.push(JSON.parse(options.body).requestId);
   if(ids.length===1)return Response.json({error:'Vorübergehend nicht verfügbar'},{status:503});
   return Response.json({suggestion});
 });
 f.button.click();await tick();assert.match(f.root.textContent,/Vorübergehend nicht verfügbar/);
 f.button.click();await tick();assert.equal(ids.length,2);assert.equal(ids[1],ids[0]);assert.match(f.root.querySelector('[data-assistant-output]').textContent,/Testlieferant/);
});
