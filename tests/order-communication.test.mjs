import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {randomUUID,randomBytes} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {orderCommunicationHTML,mountOrderCommunication} from '../public/order-communication.js';

const order={id:'request-1',wg:'WG-4711',source:{name:'Erika Muster',vehicle:'Audi A3',phone:'0151 2345678'}};
const defaultSummary={threadId:null,unread:0,last:null,closed:false,accessRevoked:false,customerEmail:true,notification:{ready:true,state:'ready',message:'Neue Nachrichten werden im Kundenbereich gespeichert.'}};
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
async function settle(){await tick();await tick();}

function boot(t,respond,{nativeAbort=false}={}){
  const dom=new JSDOM('<main>'+orderCommunicationHTML(order)+'</main>',{url:'https://panel.example.invalid',pretendToBeVisual:true}),w=dom.window,calls=[];
  const saved=new Map();
  for(const [key,value] of Object.entries({window:w,document:w.document,AbortController:nativeAbort?globalThis.AbortController:w.AbortController,fetch:async(path,options={})=>{
    const url=new URL(path,w.location.href),request={path:url.pathname,method:options.method??'GET',body:options.body?JSON.parse(options.body):null,signal:options.signal};
    calls.push(request);
    if(url.searchParams.get('wait')==='25')return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
    const supplied=await respond?.(request);
    if(supplied instanceof Response)return supplied;
    const data=supplied??(url.pathname.endsWith('/summary')?defaultSummary:url.pathname==='/api/chats/open'?{id:'thread-1'}:{messages:[],closed:false,read:{owner:0,customer:0}});
    return Response.json(data);
  }})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
  w.confirm=()=>true;
  const root=w.document.querySelector('[data-order-communication]'),controller=mountOrderCommunication(root,{order});
  t.after(()=>{controller.destroy();w.close();for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
  const $=selector=>root.querySelector(selector);
  return {w,root,controller,calls,$,click:async selector=>{$(selector).click();await settle();}};
}

test('summary listeners use their document realm when the host has its own AbortController',async t=>{
  const ui=boot(t,null,{nativeAbort:true});
  await settle();
  assert.notEqual(globalThis.AbortController,ui.w.AbortController);
  assert.equal(ui.calls.length,1);
  assert.ok(ui.calls[0].signal instanceof ui.w.AbortSignal);
  assert.match(ui.$('[data-order-communication-summary]').textContent,/Noch keine Nachrichten/);
  ui.controller.destroy();assert.equal(ui.calls[0].signal.aborted,true);
});

test('chat changes refresh an open order and catch up once after overlapping updates',async t=>{
  let finishFirst;
  const ui=boot(t,()=>new Promise(resolve=>{finishFirst=resolve;}));
  const changed=groups=>ui.w.dispatchEvent(new ui.w.CustomEvent('wg-panel-change',{detail:{groups}}));
  changed(['whatsapp']);
  changed(['chat']);changed(['chat']);
  assert.equal(ui.calls.length,1);
  finishFirst(defaultSummary);await settle();
  assert.equal(ui.calls.length,2);
  finishFirst({...defaultSummary,unread:2});await settle();
  assert.match(ui.$('[data-order-communication-unread]').textContent,/2 ungelesene Nachrichten/);
  changed(['whatsapp']);ui.controller.destroy();changed(['chat']);
  assert.equal(ui.calls.length,2);
});

test('request summary stays read-only and safely displays unread messages and notification limits',async t=>{
  const ui=boot(t,request=>request.path.endsWith('/summary')?{...defaultSummary,unread:2,last:{text:'<img src=x onerror=alert(1)>',sender:'customer',at:new Date().toISOString()},notification:{ready:false,state:'not_configured',message:'E-Mail-Hinweise sind nicht eingerichtet. Nachrichten bleiben im Kundenbereich.'}}:null);
  await settle();
  assert.deepEqual(ui.calls.map(r=>[r.method,r.path]),[['GET','/api/chats/order/request-1/summary']]);
  assert.equal(ui.$('[data-order-communication-unread]').textContent,'2 ungelesene Nachrichten');
  assert.match(ui.$('[data-order-communication-summary]').textContent,/<img src=x/);
  assert.equal(ui.$('[data-order-communication-summary] img'),null);
  assert.equal(ui.$('[data-order-communication-call]').getAttribute('href'),'tel:01512345678');
  assert.equal(ui.$('[data-order-communication-notification]').dataset.state,'not_configured');
  assert.equal(ui.$('[data-order-communication-notification]').classList.contains('is-warning'),true);
  assert.equal(ui.$('[data-order-communication-panel]').hidden,true);
  ui.controller.updateOrder({...order,source:{...order.source,vehicle:'VW Golf',phone:'javascript:alert(1)'}});
  assert.equal(ui.$('[data-order-communication-call]').hidden,true);
  assert.equal(ui.$('[data-order-communication-call]').hasAttribute('href'),false);
  assert.match(ui.$('[data-order-communication-context]').textContent,/VW Golf/);
});

test('explicit opening is deduplicated; templates stay editable and never overwrite or send a draft',async t=>{
  let resolveOpen;
  const ui=boot(t,request=>request.path==='/api/chats/open'?new Promise(resolve=>{resolveOpen=resolve;}):null);
  await settle();
  ui.$('[data-order-communication-open]').click();ui.$('[data-order-communication-open]').click();await settle();
  assert.equal(ui.calls.filter(r=>r.path==='/api/chats/open').length,1);
  assert.deepEqual(ui.calls.find(r=>r.path==='/api/chats/open').body,{orderId:order.id});
  resolveOpen({id:'thread-1'});await settle();
  assert.equal(ui.$('[data-order-communication-panel]').hidden,false);
  assert.equal(ui.$('[data-order-communication-open]').getAttribute('aria-expanded'),'true');
  await ui.click('[data-order-communication-template="photos"]');
  const area=ui.$('textarea'),draft=area.value;
  assert.match(draft,/WG-4711/);assert.match(draft,/Fotos/);assert.equal(ui.controller.hasPending(),true);
  assert.equal(ui.calls.filter(r=>r.path.endsWith('/message')).length,0);
  await ui.click('[data-order-communication-template="pickup"]');assert.equal(area.value,draft);
  assert.match(ui.$('[data-order-communication-draft-note]').textContent,/vorhandener Entwurf bleibt/);
  ui.w.confirm=()=>false;await ui.click('[data-order-communication-close]');assert.equal(ui.$('textarea').value,draft);
  ui.w.confirm=()=>true;await ui.click('[data-order-communication-close]');
  assert.equal(ui.$('[data-order-communication-panel]').hidden,true);assert.equal(ui.controller.hasPending(),false);
  assert.equal(ui.w.document.activeElement,ui.$('[data-order-communication-open]'));
});

test('summary and open failures remain visible and retry without claiming an empty conversation',async t=>{
  let summaryFails=true,openFails=true;
  const ui=boot(t,request=>{
    if(request.path.endsWith('/summary')&&summaryFails)return Response.json({error:'Offline'},{status:503});
    if(request.path==='/api/chats/open'&&openFails)return Response.json({error:'Bitte erneut versuchen.'},{status:503});
    return null;
  });
  await settle();
  assert.match(ui.$('[data-order-communication-summary]').textContent,/nicht geladen/);
  assert.doesNotMatch(ui.$('[data-order-communication-summary]').textContent,/Noch keine Nachrichten/);
  assert.equal(ui.$('[data-order-communication-retry]').hidden,false);
  summaryFails=false;await ui.click('[data-order-communication-retry]');
  assert.equal(ui.$('[data-order-communication-retry]').hidden,true);
  await ui.click('[data-order-communication-open]');assert.match(ui.$('[data-order-communication-error]').textContent,/Unterhaltung nicht geöffnet/);
  assert.equal(ui.$('[data-order-communication-panel]').hidden,true);
  openFails=false;await ui.click('[data-order-communication-open]');
  assert.equal(ui.$('[data-order-communication-panel]').hidden,false);
  assert.equal(ui.$('[data-order-communication-error]').hidden,true);
});

test('failed message remains pending; retry uses the same identity and only reports confirmed storage and provider acceptance',async t=>{
  let failed=true;
  const ui=boot(t,request=>{
    if(!request.path.endsWith('/message'))return null;
    if(failed)return Response.json({error:'Speicherung nicht bestätigt.'},{status:503});
    return {message:{id:1,sender:'owner',text:request.body.text,at:new Date().toISOString(),files:[]},notificationStatus:{ready:true,state:'accepted',message:'E-Mail-Hinweis vom Anbieter angenommen. Zustellung nicht bestätigt.'}};
  });
  await settle();await ui.click('[data-order-communication-open]');
  ui.$('textarea').value='Dürfen wir hierzu noch Details erfahren?';ui.$('.chat-composer').requestSubmit();await settle();
  assert.equal(ui.$('textarea').value,'');assert.equal(ui.controller.hasPending(),true);
  assert.match(ui.$('.chat-msg.failed').textContent,/Details erfahren/);
  failed=false;await ui.click('[data-retry]');
  const sends=ui.calls.filter(r=>r.path.endsWith('/message'));
  assert.equal(sends.length,2);assert.equal(sends[0].body.clientId,sends[1].body.clientId);
  assert.equal(ui.controller.hasPending(),false);
  assert.match(ui.$('.chat-msg.mine .chat-tick').textContent,/Im Kundenbereich gespeichert/);
  assert.match(ui.$('[data-order-communication-notification]').textContent,/Zustellung nicht bestätigt/);
});

test('leaving during opening aborts the request and never mounts a conversation into the old request',async t=>{
  let resolveOpen;
  const ui=boot(t,request=>request.path==='/api/chats/open'?new Promise(resolve=>{resolveOpen=resolve;}):null);
  await settle();ui.$('[data-order-communication-open]').click();await settle();
  ui.controller.destroy();resolveOpen({id:'thread-1'});await settle();
  assert.equal(ui.calls.find(r=>r.path==='/api/chats/open').signal.aborted,true);
  assert.equal(ui.calls.some(r=>r.path==='/api/chats/t/thread-1'),false);
  assert.equal(ui.$('[data-order-communication-panel]').hidden,true);
});

test('closing cannot discard a message while its storage request is in flight',async t=>{
  let completeSend;
  const ui=boot(t,request=>request.path.endsWith('/message')?new Promise(resolve=>{completeSend=()=>resolve({message:{id:1,sender:'owner',text:request.body.text,at:new Date().toISOString(),files:[]}});}):null);
  await settle();await ui.click('[data-order-communication-open]');
  ui.$('textarea').value='Bitte diesen Punkt noch prüfen.';ui.$('.chat-composer').requestSubmit();await settle();
  assert.equal(ui.controller.hasSending(),true);
  ui.w.confirm=()=>{assert.fail('A running send cannot be discarded through a confirmation.');};
  await ui.click('[data-order-communication-close]');
  assert.equal(ui.$('[data-order-communication-panel]').hidden,false);
  assert.match(ui.$('[data-order-communication-error]').textContent,/gerade gespeichert/);
  completeSend();await settle();assert.equal(ui.controller.hasSending(),false);
  await ui.click('[data-order-communication-close]');assert.equal(ui.$('[data-order-communication-panel]').hidden,true);
});

test('operator request retains drafts across tabs and saves; navigation and logout protect drafts and active sends',async t=>{
  const origin='https://panel.example.invalid',owner='owner@example.invalid',DB=new PanelDatabase(':memory:');
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB,BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('')}};
  const app=await createApplication(env),id=randomUUID(),at=new Date().toISOString();
  const data={...order,id,version:1,status:'Preise prüfen',synthetic:false,source:{...order.source,email:'kunde@example.invalid',package:'rundum-service',note:'Rückfrage zur Felge'},notes:[],payments:[],createdAt:at,updatedAt:at};
  await DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture').run();
  const session=randomBytes(32).toString('hex');
  await DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(session),owner,Date.now()+3600000,Date.now()).run();
  const html=readFileSync(new URL('../dist/client/index.html',import.meta.url),'utf8').replace(/<script[^>]*><\/script>/g,'');
  const dom=new JSDOM(html,{url:origin+'/#auftrag='+id,pretendToBeVisual:true}),w=dom.window,saved=new Map(),calls=[];
  w.Element.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
  let pending=0,holdSend=false,releaseSend;
  const fetchImpl=async(path,options={})=>{
    const url=new URL(path,origin);calls.push({path:url.pathname,method:options.method??'GET'});
    if(url.searchParams.get('wait')==='25')return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
    if(holdSend&&url.pathname.endsWith('/message'))await new Promise(resolve=>{releaseSend=resolve;});
    pending++;
    try{const headers=new Headers(options.headers);headers.set('origin',origin);headers.set('cookie','__Host-wg-session='+session);const {signal:_signal,...rest}=options;return await app.fetch(new Request(url,{...rest,headers}));}
    finally{pending--;}
  };
  for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,FormData:w.FormData,HTMLElement:w.HTMLElement,Event:w.Event,AbortController:w.AbortController,navigator:w.navigator,fetch:fetchImpl})){saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});}
  const $=selector=>w.document.querySelector(selector),wait=async()=>{for(let i=0;i<200;i++){await settle();if(!pending)return;}throw Error('Application did not settle.');};
  t.after(async()=>{w.confirm=()=>true;$('[data-click="back"]')?.click();await settle();w.close();DB.close();for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
  await import(new URL('../dist/client/app.js?orderCommunication='+randomUUID(),import.meta.url));await wait();
  assert.ok($('[data-order-communication]'));
  assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_threads').first()).n,0,'render does not create a thread');
  $('[data-order-communication-open]').click();await wait();
  $('[data-order-communication-template="photos"]').click();await settle();
  const textarea=$('[data-order-communication] textarea'),draft=textarea.value;
  assert.match(draft,/Fotos/);
  w.confirm=()=>assert.fail('Switching tabs preserves the conversation and needs no draft discard.');
  $('[data-tab="notes"]').click();await wait();
  assert.equal($('[data-order-communication] textarea'),textarea);
  assert.equal(textarea.value,draft);
  $('#noteform textarea').value='Telefonisch noch abstimmen';$('#noteform').requestSubmit();await wait();
  assert.equal($('[data-order-communication] textarea'),textarea,'saving the adjacent form retains the composer');
  assert.equal(textarea.value,draft);
  w.confirm=()=>false;$('[data-click="back"]').click();await settle();
  assert.ok($('[data-order-communication]'));
  $('#search').value='anderes Fahrzeug';$('#search').dispatchEvent(new w.Event('input',{bubbles:true}));await settle();
  assert.equal($('#search').value,'');assert.equal(textarea.value,draft);
  $('[data-click="logout"]').click();await settle();
  assert.equal(calls.filter(r=>r.path==='/auth/logout').length,0,'rejecting draft discard does not log out');
  holdSend=true;$('.chat-composer').requestSubmit();await settle();
  w.confirm=()=>assert.fail('Active storage must block leaving before confirmation.');
  $('[data-click="logout"]').click();$('[data-click="back"]').click();await settle();
  assert.equal(calls.filter(r=>r.path==='/auth/logout').length,0);
  assert.match($('#toast').textContent,/gerade gespeichert/);
  holdSend=false;releaseSend();await wait();
  assert.equal((await DB.prepare('SELECT COUNT(*) n FROM chat_messages').first()).n,1);
  w.confirm=()=>true;$('[data-click="back"]').click();await wait();
  assert.equal($('[data-order-communication]'),null);
});
