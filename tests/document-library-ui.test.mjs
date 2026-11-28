import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {mountDocumentLibrary} from '../public/document-library.js';

const id = '715cf00c-4d99-42ff-b817-0099a5f513a0';
const file = {id:'sample', name:'Angebot.pdf', kind:'PDF', source:'order', mime:'application/pdf', at:'2026-11-01T10:04:00Z', wg:'WG-123456', url:'/api/asset/'+id, contextUrl:'#auftrag='+id};
const tick = () => new Promise(resolve=>setImmediate(resolve));

function fixture(t) {
  const dom = new JSDOM('<main id="documents"></main>', {url:'https://panel.example.invalid/#documents'});
  const {window} = dom, {document} = window;
  for (const [key,value] of Object.entries({window,document})) {
    const prior = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>prior?Object.defineProperty(globalThis,key,prior):delete globalThis[key]);
  }
  t.after(()=>window.close());
  return {root:document.querySelector('main'),window};
}

test('owner document library preserves filters and pages and ignores out-of-date replies',async t=>{
  const {root,window} = fixture(t), requests=[];
  const api = path=>new Promise(resolve=>requests.push({params:new URL(path,window.location.href+'/').searchParams,resolve}));
  const refresh = mountDocumentLibrary(root,{api,synthetic:true});
  assert.equal(requests[0].params.get('test'),'true');
  const source = root.querySelector('[data-document-source]');
  source.value = 'mail';source.dispatchEvent(new window.Event('change'));
  assert.equal(requests[1].params.get('source'),'mail');
  requests[1].resolve({documents:[file],total:51});
  requests[0].resolve({documents:[{...file,name:'Alte Auswahl'}],total:1});
  await tick();assert.equal(root.querySelector('[data-document-id] strong').textContent,'Angebot.pdf');
  const next = root.querySelector('[data-document-next]');assert.equal(next.disabled,false);next.click();
  assert.equal(requests[2].params.get('offset'),'50');requests[2].resolve({documents:[{...file,name:'Seite 2'}],total:51});
  await tick();assert.match(root.querySelector('[data-document-status]').textContent,/51–51/);
  assert.equal(next.disabled,true);assert.equal(root.querySelector('[data-document-prev]').disabled,false);
  const checking=refresh(()=>true);
  assert.equal(requests[3].params.get('offset'),'50');assert.equal(requests[3].params.get('source'),'mail');
  requests[3].resolve({documents:[{...file,name:'Aktueller Stand'}],total:51});assert.equal(await checking,true);
  const search=root.querySelector('[data-document-search]');search.value='WG-123456';search.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Enter'}));
  assert.equal(requests[4].params.get('offset'),'0');assert.equal(requests[4].params.get('q'),'WG-123456');
  requests[4].resolve({documents:[],total:0});await tick();
  assert.match(root.querySelector('[data-document-status]').textContent,/Keine Dokumente/);
  assert.equal(await refresh(()=>false),false);assert.equal(requests.length,5);
});

test('library displays original filename as text and links only to supported private files or contexts',async t=>{
  const {root}=fixture(t);
  const unsafe={...file,id:'unsafe',name:'<img src=x onerror=bad>',url:'https://example.invalid/foreign',contextUrl:'javascript:alert(1)'};
  const missing={...file,id:'missing',name:'Nicht gespeicherte Anlage',source:'mail',url:null,contextUrl:'#mail='+id};
  mountDocumentLibrary(root,{api:async()=>({documents:[file,unsafe,missing],total:3}),synthetic:false});
  await tick();
  assert.equal(root.querySelector('[data-document-id="sample"] [data-document-download]').getAttribute('href'),'/api/asset/'+id);
  assert.ok(root.querySelector('[data-document-id="sample"] [data-document-preview]'));
  const row=root.querySelector('[data-document-id="unsafe"]');assert.equal(row.querySelectorAll('img,a,[data-document-preview]').length,0);assert.equal(row.querySelector('strong').textContent,unsafe.name);
  const unavailable=root.querySelector('[data-document-id="missing"]');assert.equal(unavailable.querySelector('[data-document-preview]'),null);
  assert.equal(unavailable.querySelector('[data-document-context]').getAttribute('href'),'#mail='+id);
});
