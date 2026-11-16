// In-process DOM checks only. No application server or browser is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountConversation} from '../public/chat-ui.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
function setup(t,handle=()=>Response.json({}),poll=null){
  const dom=new JSDOM('<div id="chat"></div>',{url:'https://panel.example.invalid/kunde',pretendToBeVisual:true}),w=dom.window;
  const previous=new Map();
  for(const [key,value] of Object.entries({window:w,document:w.document,AbortController:w.AbortController,fetch:async(path,options={})=>{
    if(!options.method){if(!String(path).includes('wait=0')){if(poll)return poll(options);return new Promise((resolve,reject)=>{options.signal?.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})),{once:true});});}return Response.json({messages:[],read:{owner:0,customer:0},closed:false});}
    return handle(path,options);
  }})){previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
  const root=w.document.querySelector('#chat'),updates=[];
  const conversation=mountConversation(root,{base:'/api/test/chat',role:'customer',header:null,emptyText:'Keine Nachrichten',onData:data=>updates.push(data)});
  t.after(()=>{conversation.destroy();w.close();for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return {w,root,conversation,updates,$:selector=>root.querySelector(selector)};
}

test('editable drafts never overwrite text, never send automatically and protect unload',async t=>{
  let sends=0;const ui=setup(t,()=>{sends++;return Response.json({});});await tick();
  assert.equal(ui.conversation.setDraft('Bitte schicken Sie uns Fotos.'),true);
  assert.equal(ui.conversation.getDraft(),'Bitte schicken Sie uns Fotos.');
  assert.equal(ui.conversation.setDraft('Anderer Text'),false);
  assert.equal(ui.conversation.getDraft(),'Bitte schicken Sie uns Fotos.');
  assert.equal(ui.conversation.hasPending(),true);assert.equal(ui.conversation.isDirty(),true);assert.equal(ui.conversation.hasSending(),false);
  const before=new ui.w.Event('beforeunload',{cancelable:true});ui.w.dispatchEvent(before);assert.equal(before.defaultPrevented,true);
  assert.equal(sends,0);
  ui.conversation.destroy();const after=new ui.w.Event('beforeunload',{cancelable:true});ui.w.dispatchEvent(after);assert.equal(after.defaultPrevented,false,'destroy removes unload listener');
});

test('an ambiguous send failure retains text and files and retries with the same identity once',async t=>{
  const bodies=[];let uploads=0;
  const ui=setup(t,(path,options)=>{
    if(path.includes('/file?')){uploads++;return Response.json({id:'private-file'});}
    const body=JSON.parse(options.body);bodies.push(body);
    if(bodies.length===1)throw Error('Antwort unterbrochen');
    return Response.json({message:{id:1,sender:'customer',text:body.text,at:new Date().toISOString(),files:[]}});
  });await tick();
  const input=ui.$('input[type=file]');Object.defineProperty(input,'files',{value:[new ui.w.File(['%PDF-test'],'anfrage.pdf',{type:'application/pdf'})]});input.dispatchEvent(new ui.w.Event('change'));
  ui.conversation.setDraft('Bitte diese Stelle prüfen');
  ui.$('.chat-composer').requestSubmit();assert.equal(bodies.length,0,'file preparation prevents a premature partial send');assert.equal(ui.conversation.getDraft(),'Bitte diese Stelle prüfen');
  await tick();ui.$('.chat-composer').requestSubmit();await tick();
  assert.equal(ui.conversation.hasPending(),true);assert.equal(ui.conversation.hasSending(),false);
  assert.match(ui.$('.chat-msg.failed').textContent,/Bitte diese Stelle prüfen/);assert.match(ui.$('.chat-msg.failed').textContent,/anfrage.pdf/);
  assert.match(ui.$('.chat-error').textContent,/bleibt hier erhalten/);
  assert.match(ui.$('[data-retry]').textContent,/Speicherung nicht bestätigt/);
  const retry=ui.$('[data-retry]');retry.click();retry.click();await tick();
  assert.equal(bodies.length,2);assert.deepEqual(bodies[1],bodies[0],'retry uses the existing idempotency key and uploaded file');assert.equal(uploads,1);
  assert.equal(ui.conversation.hasPending(),false);assert.equal(ui.$('[data-retry]'),null);
  assert.match(ui.$('.chat-tick').textContent,/Im Kundenbereich gespeichert/);assert.doesNotMatch(ui.root.textContent,/zugestellt|E-Mail gesendet/);
});

test('destroy stops a queued send after upload before starting the message request',async t=>{
  let release,posts=0;
  const ui=setup(t,async path=>{if(path.includes('/file?'))return await new Promise(resolve=>{release=()=>resolve(Response.json({id:'uploaded-file'}));});posts++;return Response.json({});});await tick();
  const input=ui.$('input[type=file]');Object.defineProperty(input,'files',{value:[new ui.w.File(['%PDF-test'],'foto.pdf',{type:'application/pdf'})]});input.dispatchEvent(new ui.w.Event('change'));await tick();
  ui.conversation.setDraft('Entwurf mit Datei');ui.$('.chat-composer').requestSubmit();await tick();
  assert.equal(ui.conversation.hasSending(),true);assert.equal(typeof release,'function');
  ui.conversation.destroy();release();await tick();assert.equal(posts,0,'leaving a view must not start a later message POST');
});

for(const lateFailure of [false,true])test('a confirmed live update reconciles a lost POST response '+(lateFailure?'before':'after')+' its error without a second send',async t=>{
  let finishPoll,failPost,body,posts=0;
  const ui=setup(t,async(path,options)=>{
    posts++;body=JSON.parse(options.body);
    if(lateFailure)await new Promise((resolve,reject)=>{failPost=()=>reject(Error('Antwort unterbrochen'));});
    throw Error('Antwort unterbrochen');
  },options=>new Promise((resolve,reject)=>{finishPoll=resolve;options.signal?.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})),{once:true});}));
  await tick();ui.conversation.setDraft('Diese Nachricht wurde bereits gespeichert.');ui.$('.chat-composer').requestSubmit();await tick();
  if(!lateFailure)assert.ok(ui.$('[data-retry]'),'uncertain save remains recoverable until confirmed');
  finishPoll(Response.json({messages:[{id:42,sender:'customer',clientId:body.clientId,text:body.text,at:new Date().toISOString(),files:[]}],read:{owner:0,customer:42},closed:false}));await tick();
  if(lateFailure){failPost();await tick();}
  assert.equal(posts,1,'receiving a confirmation does not retry the POST');assert.equal(ui.root.querySelectorAll('.chat-msg.mine').length,1);
  assert.equal(ui.$('.chat-msg.local'),null);assert.equal(ui.$('[data-retry]'),null);assert.equal(ui.$('.chat-error').textContent,'');assert.equal(ui.conversation.hasPending(),false);
  assert.match(ui.$('.chat-tick').textContent,/Im Kundenbereich gespeichert/);
});
