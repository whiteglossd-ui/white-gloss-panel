// Built operator UI with the real application in-process; no website server is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';let loads=0;
async function setup(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body,options){files.set(id,{body:new Uint8Array(body),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const cookie='__Host-wg-session='+raw;
  const call=(path,body,mime='application/json')=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie,...(body===undefined?{}:{'Content-Type':mime})},body:body===undefined?undefined:mime==='application/json'?JSON.stringify(body):body}));
  const html=readFileSync(new URL('../dist/client/index.html',import.meta.url),'utf8').replace(/<script[^>]*><\/script>/g,'');const dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window;
  w.Element.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};w.HTMLDialogElement.prototype.showModal??=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close??=function(){this.removeAttribute('open');};
  let pending=0;const errors=[];const fetchImpl=async(url,options={})=>{pending++;try{const headers=new Headers(options.headers);headers.set('origin',origin);headers.set('cookie',cookie);return await app.fetch(new Request(new URL(url,origin),{...options,headers}));}finally{pending--;}};
  for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,FormData:w.FormData,HTMLElement:w.HTMLElement,Event:w.Event,fetch:fetchImpl}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  Object.defineProperty(globalThis,'navigator',{value:{},configurable:true,writable:true});w.addEventListener('error',event=>errors.push(event.error??event.message));
  const settle=async()=>{for(let i=0;i<500;i++){await new Promise(resolve=>setTimeout(resolve,3));if(pending===0){await new Promise(resolve=>setTimeout(resolve,15));if(pending===0)return;}}throw Error('UI blieb beschäftigt.');};
  await import(new URL('../dist/client/app.js?load='+(++loads),import.meta.url).href);await settle();
  const $=selector=>w.document.querySelector(selector),click=async selector=>{const element=$(selector);assert.ok(element,'Element fehlt: '+selector);element.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  return {env,call,w,$,click,settle,errors};
}

test('cloud: fixed areas, new folder, upload into it, search, trash and restore from the operator UI',async t=>{
  const ui=await setup(t);
  await ui.click('.sidebar [data-view="documents"]');
  assert.equal(ui.$('#cloud-title').textContent,'Cloud');
  const names=()=>[...ui.w.document.querySelectorAll('.cloud-folder span')].map(e=>e.textContent);
  assert.deepEqual(names(),['Belege','Rechnungen','Fotos','Behördenpost','Versicherung','Automatische PDFs']);
  await ui.click('[data-cloud-open="versicherung"]');
  assert.match(ui.$('[data-cloud-path]').textContent,/Cloud›Versicherung/);
  await ui.click('[data-cloud-new]');
  ui.$('[data-cloud-name]').value='KFZ';ui.$('[data-cloud-dialog-form]').requestSubmit();await ui.settle();
  assert.deepEqual(names(),['KFZ']);
  const folder=ui.$('.cloud-folder').dataset.cloudOpen;
  const response=await ui.call('/api/cloud/upload/'+folder,Buffer.from('Police Haftpflicht Allianz'),'text/plain');
  assert.equal(response.status,201);
  await ui.click('.cloud-folder');
  assert.match(ui.$('.cloud-row strong').textContent,/^Datei/);
  ui.$('#cloud-q').value='haftpflicht';ui.$('[data-cloud-search]').requestSubmit();await ui.settle();
  assert.match(ui.$('[data-cloud-status]').textContent,/1 Treffer/);
  assert.match(ui.$('.cloud-snippet').innerHTML,/<mark>Haftpflicht<\/mark>/);
  assert.match(ui.$('.cloud-info small').textContent,/Cloud \/ Versicherung \/ KFZ/);
  await ui.click('[data-cloud-act="trash"][data-kind="file"]');
  assert.equal(ui.$('[data-cloud-status]').textContent.includes('keine Treffer'),true);
  await ui.click('[data-cloud-open="trash"]');
  assert.equal(ui.w.document.querySelectorAll('[data-cloud-act="restore"]').length,1);
  await ui.click('[data-cloud-act="restore"]');
  assert.match(ui.$('.cloud-empty').textContent,/Papierkorb ist leer/);
  await ui.click('[data-cloud-tab="all"]');
  assert.ok(ui.$('[data-cloud-library] [data-document-search]'),'bisherige Dokumentenliste bleibt als Tab erreichbar');
  assert.deepEqual(ui.errors,[]);
});
