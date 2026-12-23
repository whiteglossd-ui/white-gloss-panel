// Gemeinsamer Aufbau für Oberflächen-Tests in jsdom: echte Anwendung, In-Memory-Datenbank, kein Server.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

export const origin='https://panel.example.invalid',owner='owner@example.invalid',pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// `extra` ergänzt die Umgebung vor dem Start (z. B. PANEL_DATENKERN_ENABLED für 2E-6).
export async function fixture(t,extra={}){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,43).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,body);},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')},...extra};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const order=async(overrides={})=>{
    const id=randomUUID(),at=new Date().toISOString();
    const data={id,wg:'WG-'+id.slice(0,8),synthetic:false,status:'Angenommen',source:{name:'Erika Muster',email:'customer@example.invalid',vehicle:'VW Golf',plate:'FDS-WG 1'},notes:[],payments:[],createdAt:at,updatedAt:at,
      appointment:{start:'2035-10-15T07:00:00.000Z',end:'2035-10-15T10:00:00.000Z',duration:180,delivery:'Kunde bringt',location:'Teststraße 1, Horb'},...overrides};
    await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture',0).run();
    return data;
  };
  return {env,app,order,cookie:'__Host-wg-session='+raw};
}
// `intercept(request)` darf eine Antwort liefern; sonst geht die Anfrage an die echte Anwendung.
export async function boot(f,{intercept}={}){
  const html=readFileSync(new URL('../dist/client/index.html',import.meta.url),'utf8').replace(/<script[^>]*><\/script>/g,''),dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window;
  w.Element.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};w.HTMLDialogElement.prototype.showModal??=function(){this.setAttribute('open','');};
  let pending=0;const errors=[],requests=[];
  const fetchImpl=async(url,options={})=>{pending++;try{
    requests.push(String(url));const headers=new Headers(options.headers);headers.set('origin',origin);headers.set('cookie',f.cookie);
    const request=new Request(new URL(url,origin),{...options,headers});
    return await intercept?.(request)??await f.app.fetch(request);
  }finally{pending--;}};
  for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,FormData:w.FormData,HTMLElement:w.HTMLElement,Event:w.Event,fetch:fetchImpl,crypto:globalThis.crypto}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  Object.defineProperty(globalThis,'navigator',{value:{},configurable:true,writable:true});w.addEventListener('error',event=>errors.push(event.error??event.message));
  const settle=async()=>{for(let i=0;i<500;i++){await pause(3);if(pending===0){await pause(15);if(pending===0)return;}}throw Error('UI blieb beschäftigt.');};
  await import(new URL('../dist/client/app.js?panel-counts-ui='+randomUUID(),import.meta.url).href);await settle();
  const $=selector=>w.document.querySelector(selector),$$=selector=>[...w.document.querySelectorAll(selector)];
  const click=async selector=>{const element=typeof selector==='string'?$(selector):selector;assert.ok(element,'Element fehlt: '+selector);element.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  return {w,$,$$,click,settle,errors,requests};
}
