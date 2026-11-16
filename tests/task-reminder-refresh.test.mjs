// Reminder results are written by the background scheduler, not by the open
// browser. Opening "Aufgaben" must therefore show the stored server state.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {remindDueTasks} from '../server/mailbox.mjs';
import {mountMailbox} from '../public/mailbox.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid';

test('opening tasks reloads the reminder result without discarding a started entry',async t=>{
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,23).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),raw=randomBytes(32).toString('hex'),headers={origin,cookie:'__Host-wg-session='+raw};
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const saved=await app.fetch(new Request(origin+'/api/mailbox/task',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({title:'Rückruf zur Fahrzeugabholung',type:'call',due:'2035-11-17',time:'09:30',remind:true})}));
  assert.equal(saved.status,200,await saved.clone().text());

  const dom=new JSDOM('<div id="root"></div>',{url:origin,pretendToBeVisual:true}),w=dom.window,previous=new Map();let pending=0;
  for(const [name,value] of Object.entries({window:w,document:w.document,localStorage:w.localStorage,HTMLElement:w.HTMLElement,Event:w.Event,fetch:async(url,options={})=>{pending++;try{return await app.fetch(new Request(new URL(url,origin),{...options,headers:{...headers,...options.headers}}));}finally{pending--;}}})){previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});}
  const root=w.document.getElementById('root');let dispose=()=>{};
  t.after(()=>{dispose();root.replaceChildren();dom.window.close();for(const [name,descriptor] of previous)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const settle=async()=>{for(let n=0;n<100;n++){await new Promise(resolve=>setTimeout(resolve,5));if(!pending){await new Promise(resolve=>setTimeout(resolve,5));if(!pending)return;}}throw Error('UI did not settle');};
  const openTasks=()=>root.querySelector('[data-mail-tasks]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
  const row=()=>[...root.querySelectorAll('.cc-task')].find(node=>node.textContent.includes('Rückruf zur Fahrzeugabholung'));

  dispose=mountMailbox(root);await settle();openTasks();await settle();
  assert.match(row().textContent,/Geplant/);assert.equal(row().querySelector('[data-task-retry]'),null);

  // The scheduler runs outside this page: no registered device, so nothing was sent.
  assert.equal(await remindDueTasks(env,new Date('2035-11-17T09:00:00Z')),1);

  openTasks();
  // The owner may already be typing while the stored state is still loading.
  const title=root.querySelector('#cc-task-title');title.value='Neue Notiz';title.focus();
  await settle();
  assert.match(row().textContent,/Kein Push-Gerät/,'stored reminder result is visible after opening tasks');
  assert.ok(row().querySelector('[data-task-retry]'),'an unavailable reminder can be scheduled again');
  assert.equal(root.querySelector('#cc-task-title'),title,'the entry form is not replaced by the reload');
  assert.equal(title.value,'Neue Notiz');assert.equal(w.document.activeElement,title);
});
