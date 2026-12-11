import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {openReceiptCapture,uploadReceiptFile,RECEIPT_MAX_BYTES} from '../public/receipt-capture.js';

function fixture(t,respond=()=>Response.json({ok:true,id:'saved-receipt'})){
  const dom=new JSDOM('<body><button>Scan</button></body>',{url:'https://panel.example.invalid'}),w=dom.window,calls=[],previous=new Map();
  for(const [name,value] of Object.entries({window:w,document:w.document,fetch:async(url,options)=>{calls.push({url,options});return respond();}})){previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  t.after(()=>{w.close();for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
  const choose=file=>{const input=w.document.querySelector('[data-receipt-camera]');Object.defineProperty(input,'files',{value:file?[file]:[],configurable:true});input.dispatchEvent(new w.Event('change'));};
  return {w,calls,choose};
}
test('camera shortcut uses native capture, ignores repeated clicks and returns stored receipt',async t=>{
  let release;const pending=new Promise(resolve=>release=resolve),f=fixture(t,async()=>{await pending;return Response.json({id:'receipt-id'});}),saved=[],statuses=[];
  const first=openReceiptCapture({synthetic:true,onSaved:value=>saved.push(value.id),onStatus:value=>statuses.push(value)});
  assert.equal(first,openReceiptCapture());const input=f.w.document.querySelector('input');assert.equal(input.getAttribute('capture'),'environment');assert.equal(input.accept,'image/jpeg,image/png,image/webp');
  f.choose(new File([Buffer.alloc(60)],'camera.jpg',{type:'image/jpeg'}));f.choose(new File([Buffer.alloc(60)],'second.jpg',{type:'image/jpeg'}));assert.equal(f.calls.length,1);assert.match(f.calls[0].url,/test=true/);
  release();assert.equal((await first).id,'receipt-id');assert.deepEqual(saved,['receipt-id']);assert.equal(f.w.document.querySelector('input'),null);assert.equal(statuses.at(-1),'Beleg gespeichert.');
});
test('camera cancellation sends nothing and allows another capture',async t=>{
  const f=fixture(t),first=openReceiptCapture();f.w.document.querySelector('input').dispatchEvent(new f.w.Event('cancel'));assert.equal(await first,null);assert.equal(f.calls.length,0);
  const next=openReceiptCapture();f.choose(null);assert.equal(await next,null);assert.equal(f.calls.length,0);
});
test('bad or oversized files are rejected locally, failed upload releases the shortcut',async t=>{
  const f=fixture(t,()=>Response.json({error:'Dateiinhalt passt nicht zum Dateityp.'},{status:415}));
  await assert.rejects(uploadReceiptFile(new File(['text'],'bad.txt',{type:'text/plain'})),/PDF/);
  await assert.rejects(uploadReceiptFile({name:'large.jpg',type:'image/jpeg',size:RECEIPT_MAX_BYTES+1}),/100 MB/);assert.equal(f.calls.length,0);
  const first=openReceiptCapture();f.choose(new File([Buffer.alloc(60)],'bad.jpg',{type:'image/jpeg'}));await assert.rejects(first,/Dateiinhalt/);
  const next=openReceiptCapture();f.choose(null);assert.equal(await next,null);
});
