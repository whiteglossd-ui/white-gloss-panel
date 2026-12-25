import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';

const origin='https://panel.example.invalid';
const endpoint='https://push.example.invalid/synthetic-device';
const publicKey=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,7)]).toString('base64url');
const subscription={endpoint,expirationTime:null,keys:{p256dh:Buffer.alloc(65,1).toString('base64url'),auth:Buffer.alloc(16,2).toString('base64url')}};
let loads=0;
async function boot(t,{notification=false,fetchImpl,registration,userAgent='Synthetic Mobile',permission='default',open=false}={}){
  const dom=new JSDOM('<main id="device"></main>',{url:origin+'/vor-ort',pretendToBeVisual:true}),w=dom.window;
  w.matchMedia=()=>({matches:false});
  const saved=new Map();for(const key of ['window','document','navigator','fetch'])saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  t.after(()=>{for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}dom.window.close();});
  const nav={userAgent,...(registration?{serviceWorker:{getRegistration:async()=>registration,ready:Promise.resolve(registration)}}:{})};let permissionRequests=0;
  if(notification){
    w.PushManager=function SyntheticPushManager(){};
    w.Notification={permission,requestPermission:async()=>{permissionRequests++;w.Notification.permission='granted';return 'granted';}};
  }
  Object.defineProperty(globalThis,'window',{value:w,configurable:true,writable:true});Object.defineProperty(globalThis,'document',{value:w.document,configurable:true,writable:true});Object.defineProperty(globalThis,'navigator',{value:nav,configurable:true,writable:true});Object.defineProperty(globalThis,'fetch',{value:fetchImpl??(async()=>{throw Error('Unerwarteter Zugriff');}),configurable:true,writable:true});
  const {mountDeviceCenter}=await import(new URL('../public/device.js?test='+(++loads),import.meta.url).href);
  mountDeviceCenter(w.document.querySelector('#device'),{open});
  const settle=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setTimeout(resolve,5));};
  await settle();return {w,nav,settle,permissionRequests:()=>permissionRequests};
}

test('installation requires a browser event, preserves accepted state and confirms only appinstalled as installed',async t=>{
  const ui=await boot(t),install=ui.w.document.querySelector('#device-install'),hint=ui.w.document.querySelector('#device-install-hint');
  assert.equal(install.hidden,true);assert.match(ui.w.document.querySelector('#device-push-status').textContent,/nicht unterstützt/);
  const event=new ui.w.Event('beforeinstallprompt');let prompts=0;event.prompt=async()=>{prompts++;};event.userChoice=Promise.resolve({outcome:'accepted'});ui.w.dispatchEvent(event);
  assert.equal(install.hidden,false);install.click();await ui.settle();assert.equal(prompts,1);assert.match(hint.textContent,/bestätigt/);assert.doesNotMatch(hint.textContent,/Browser-Menü/);
  ui.w.dispatchEvent(new ui.w.Event('appinstalled'));assert.match(hint.textContent,/installiert/);assert.equal(install.hidden,true);
});

test('push permission is requested only on click; registration and removal use the mocked device subscription',async t=>{
  const calls=[];let subscribed=0,unsubscribed=0,getStatus=0,current=null;
  const device={endpoint,toJSON:()=>subscription,unsubscribe:async()=>{unsubscribed++;current=null;return true;}};
  const pushManager={getSubscription:async()=>current,subscribe:async options=>{subscribed++;assert.equal(options.userVisibleOnly,true);assert.equal(options.applicationServerKey.length,65);current=device;return device;}};
  const registration={pushManager};
  const fetchImpl=async(url,options={})=>{
    calls.push({url,options});
    if(url==='/api/push'){getStatus++;return Response.json(getStatus===1?{configured:false,thisDevice:false,lastError:null}:{configured:true,thisDevice:true,lastStatus:'sent',lastError:null});}
    if(url==='/api/push/setup')return Response.json({publicKey});
    if(url==='/api/push/subscription')return Response.json({ok:true});
    if(url==='/api/push/subscription/delete')return Response.json({ok:true});
    throw Error('Unerwarteter Pfad');
  };
  const ui=await boot(t,{notification:true,fetchImpl,registration});
  assert.equal(ui.permissionRequests(),0);assert.match(ui.w.document.querySelector('#device-push-status').textContent,/noch nicht eingerichtet/);
  ui.w.document.querySelector('#device-push-enable').click();await ui.settle();
  assert.equal(ui.permissionRequests(),1);assert.equal(subscribed,1,'a new browser subscription is created after permission');
  const posted=calls.find(call=>call.url==='/api/push/subscription');assert.deepEqual(JSON.parse(posted.options.body),subscription);
  const status=ui.w.document.querySelector('#device-push-status').textContent;assert.match(status,/registriert/);assert.match(status,/nicht garantiert/);assert.doesNotMatch(status,/erfolgreich zugestellt/);
  ui.w.document.querySelector('#device-push-disable').click();await ui.settle();assert.equal(unsubscribed,1);assert.match(ui.w.document.querySelector('#device-push-status').textContent,/abgemeldet/);
  assert.equal(JSON.parse(calls.find(call=>call.url==='/api/push/subscription/delete').options.body).endpoint,endpoint);
});

test('manifest and offline shell contain the installable app assets without customer data endpoints',()=>{
  const panel=JSON.parse(readFileSync(new URL('../public/panel.webmanifest',import.meta.url),'utf8'));
  assert.equal(panel.start_url,'/');assert.equal(panel.id,'/');assert.equal(panel.display,'standalone');
  assert.match(readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),/href="\/panel.webmanifest"/);
  const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.start_url,'/vor-ort');assert.equal(manifest.scope,'/');assert.equal(manifest.display,'standalone');
  for(const icon of manifest.icons)assert.equal(existsSync(new URL('../public'+icon.src,import.meta.url)),true,icon.src);
  const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),literal=/const SHELL=(\[[^;]+\]);/.exec(source)[1],shell=vm.runInNewContext(literal);
  for(const path of ['/vor-ort','/device.js','/vor-ort.js','/tokens.css','/style.css','/brand.css','/surface.css','/motion.js','/manifest.webmanifest','/icon-192.png'])assert.ok(shell.includes(path),path);
  assert.equal(shell.some(path=>path.startsWith('/api/')||path.startsWith('/auth/')),false);
});

test('service worker displays only generic allowed messages and navigates clicks to an internal panel route',async()=>{
  const listeners=new Map(),shown=[],opened=[];
  const client={url:origin+'/vor-ort',focused:0,navigated:'',async focus(){this.focused++;},async navigate(url){this.navigated=url;}};
  const self={location:{origin},registration:{showNotification:async(...args)=>{shown.push(args);}},clients:{matchAll:async()=>[client],openWindow:async url=>{opened.push(url);},claim:async()=>{}},addEventListener:(type,handler)=>listeners.set(type,handler)};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL,Response,console,caches:{}});
  const push=async data=>{let waiting;listeners.get('push')({data:{json:()=>data},waitUntil:promise=>{waiting=promise;}});await waiting;};
  await push({title:'White Gloss',body:'Neue Kundennachricht im Panel.',url:'/#chat',tag:'wg-chat'});
  await push({title:'White Gloss',body:'Eine Aufgabe ist fällig.',url:'/#tasks',tag:'wg-task'});
  await push({title:'White Gloss',body:'Rückruf um 09:30',url:'/#tasks',tag:'wg-task'});
  await push({title:'White Gloss',body:'Kundin Erika: vertraulicher Text',url:'/#chat',tag:'wg-chat'});
  await push({title:'White Gloss',body:'Neue Website-Anfrage im Panel.',url:'https://evil.example.invalid',tag:'wg-website'});
  assert.equal(shown.length,2);assert.equal(shown[0][1].body,'Neue Kundennachricht im Panel.');assert.equal(shown[0][1].data.url,'/#chat');assert.equal(shown[1][1].requireInteraction,true);assert.equal(shown[1][1].body,'Eine Aufgabe ist fällig.');
  let waiting,closed=0;listeners.get('notificationclick')({notification:{data:{url:'/#chat'},close:()=>{closed++;}},waitUntil:promise=>{waiting=promise;}});await waiting;
  assert.equal(closed,1);assert.equal(client.focused,1);assert.equal(client.navigated,origin+'/#chat');assert.deepEqual(opened,[]);
});

test('every notification the server can send is shown by the service worker and opens its panel page',async()=>{
  // Vertrag Server <-> Service Worker: sonst verwirft das Handy den Hinweis stumm (so war es bei „Neue E-Mail“).
  const serverSource=readFileSync(new URL('../server/push.mjs',import.meta.url),'utf8');
  const messages=[...serverSource.matchAll(/(\w+):\{body:'([^']+)',url:'([^']+)'\}/g)].map(m=>({kind:m[1],body:m[2],url:m[3]}));
  assert.deepEqual(messages.map(m=>m.kind).sort(),['chat','kiBericht','kiDaten','kiFertig','kiFreigabe','kiTechnik','mail','month','task','website','whatsapp']);
  const id='00000000-0000-4000-8000-000000000001';
  messages.push({kind:'inquiry',body:'Neue Auftragsanfrage eingegangen.',url:'/#auftrag='+id,tag:'wg-inquiry-'+id},{kind:'fleetInquiry',body:'Neue Fahrzeuganfrage eingegangen.',url:'/#business',tag:'wg-fleet-'+id},{kind:'kiPruefen',body:'Ein Auto braucht deine Prüfung.',url:'/ki-zentrale#pass='+id,tag:'wg-pruefen-'+id});
  for(const message of messages){
    const listeners=new Map(),shown=[],opened=[];
    const client={url:origin+'/#mailbox',focused:0,navigated:'',postMessage(){},async focus(){this.focused++;},async navigate(url){this.navigated=url;}};
    const self={location:{origin},registration:{showNotification:async(...args)=>{shown.push(args);}},clients:{matchAll:async()=>[client],openWindow:async url=>opened.push(url),claim:async()=>{}},addEventListener:(type,handler)=>listeners.set(type,handler),skipWaiting(){}};
    vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL,Response,console,caches:{}});
    let waiting;listeners.get('push')({data:{json:()=>({title:'White Gloss',...message,tag:message.tag??'wg-'+message.kind})},waitUntil:promise=>{waiting=promise;}});await waiting;
    assert.equal(shown.length,1,message.kind+' is displayed');assert.equal(shown[0][1].data.url,message.url);
    listeners.get('notificationclick')({notification:{data:{url:message.url},close(){}},waitUntil:promise=>{waiting=promise;}});await waiting;
    if(['inquiry','fleetInquiry','task'].includes(message.kind)){
      assert.deepEqual(opened,[origin+message.url]);assert.equal(client.navigated,'');
      client.url=origin+message.url;
      listeners.get('notificationclick')({notification:{data:{url:message.url},close(){}},waitUntil:promise=>{waiting=promise;}});await waiting;
      assert.equal(client.focused,1);assert.equal(opened.length,1);
    }else if(client.url===origin+message.url)assert.equal(client.focused,1);
    else assert.equal(client.navigated,origin+message.url,message.kind+' click opens '+message.url);
  }
});

test('iOS shows Home Screen steps before prompting and opens device settings at the linked section',async t=>{
  const ui=await boot(t,{userAgent:'iPhone',open:true}),doc=ui.w.document;
  assert.equal(doc.querySelector('details').open,true);assert.match(doc.querySelector('#device-push-status').textContent,/Home-Bildschirm/);
  assert.equal(doc.querySelector('#device-push-enable').hidden,true);assert.equal(ui.permissionRequests(),0);
});

test('blocked permission remains visible even if the server has a registered device',async t=>{
  const ui=await boot(t,{notification:true,permission:'denied',registration:{},fetchImpl:async()=>Response.json({configured:true,thisDevice:true})});
  assert.match(ui.w.document.querySelector('#device-push-status').textContent,/blockiert/);
  assert.equal(ui.w.document.querySelector('#device-push-enable').hidden,true);assert.equal(ui.permissionRequests(),0);
});

test('native incoming alerts renotify per conversation, refresh open panels and preserve other tabs on click',async()=>{
  const id='7d36a58b-92e3-4d2a-a5c9-e7973c8a3b7f',shown=[],opened=[],messages=[],listeners=new Map();
  const client={url:origin+'/#orders',postMessage:data=>messages.push(data.type),async focus(){throw Error('Existing order tab must be preserved');}};
  const self={location:{origin},registration:{showNotification:async(_,options)=>shown.push(options)},clients:{matchAll:async()=>[client],openWindow:async url=>opened.push(url)},addEventListener:(type,handler)=>listeners.set(type,handler)};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL});
  let waiting;
  for(const [kind,path,body,tag] of [['chat','chat','Neue Kundennachricht im Panel.','wg-chat-'+id],['whatsapp','whatsapp-message','Neue WhatsApp-Nachricht im Panel.','wg-whatsapp-'+'a'.repeat(32)]]){
    const threadUrl='/#'+path+'='+id,payload={kind,title:'White Gloss',url:'/#'+kind,body,tag,threadUrl};
    listeners.get('push')({data:{json:()=>payload},waitUntil:task=>{waiting=task;}});await waiting;
    const options=shown.at(-1);assert.equal(options.renotify,true);assert.ok(options.vibrate.length);assert.equal(options.tag,tag);
    assert.equal(options.data.url,threadUrl);assert.equal(messages.at(-1),'wg-incoming-message');
    listeners.get('notificationclick')({notification:{data:options.data,close(){}},waitUntil:task=>{waiting=task;}});await waiting;
    assert.equal(opened.at(-1),origin+threadUrl);
  }
  assert.equal(messages.length,2);
});

test('authentication restores an opaque notification link after an expired owner session',async t=>{
  const source=readFileSync(new URL('../public/auth.js',import.meta.url),'utf8');
  const id='7d36a58b-92e3-4d2a-a5c9-e7973c8a3b7f';
  for(const fragment of ['#chat='+id,'#whatsapp-message='+id,'#whatsapp=4912345678']){
    const dom=new JSDOM('<form id="auth-form"><input id="auth-email"><input id="auth-password"><button type="submit">Login</button></form><span id="auth-message"></span><button id="auth-recovery"></button>');t.after(()=>dom.window.close());
    let target=null;
    const doc=dom.window.document,location={href:origin+'/auth/login'+fragment,replace:path=>{target=path;}};
    vm.runInNewContext(source,{URL,location,document:doc,fetch:async()=>Response.json({returnTo:'/'})});
    doc.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(target,fragment.startsWith('#whatsapp=')?'/':'/'+fragment);
  }
});

test('callback notifications open their exact source and reject foreign destinations',async()=>{
  const id='7d36a58b-92e3-4d2a-a5c9-e7973c8a3b7f',listeners=new Map(),shown=[],opened=[];
  const self={location:{origin},registration:{showNotification:async(_,options)=>shown.push(options)},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)},addEventListener:(type,handler)=>listeners.set(type,handler)};
  vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL});
  for(const threadUrl of ['/#mail='+id,'/#whatsapp-message='+id,'https://example.invalid/']){
    let waiting;
    listeners.get('push')({data:{json:()=>({title:'White Gloss',kind:'task',tag:'wg-task-'+id,body:'Aufgabe fällig: Rückruf',url:'/#tasks',threadUrl})},waitUntil:p=>{waiting=p;}});
    await waiting;
    const destination=threadUrl.startsWith('/#')?threadUrl:'/#tasks';
    assert.equal(shown.at(-1).data.url,destination);
    listeners.get('notificationclick')({notification:{close(){},data:shown.at(-1).data},waitUntil:p=>{waiting=p;}});
    await waiting;assert.equal(opened.at(-1),origin+destination);
  }
});

test('Kunden-App übernimmt sofort und lädt weder Werkstatt noch private Daten in einen Cache',async()=>{
  const manifest=JSON.parse(readFileSync(new URL('../public/kunde.webmanifest',import.meta.url),'utf8'));
  assert.equal(manifest.start_url,'/kunde');assert.equal(manifest.scope,'/kunde');
  for(const scope of ['/kunde','/']){
    const listeners=new Map(),events=[];
    const self={location:{origin},registration:{scope:origin+scope},addEventListener:(name,fn)=>listeners.set(name,fn),
      skipWaiting:async()=>events.push('aktivieren'),clients:{claim:async()=>events.push('übernehmen')}};
    vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL});
    if(scope==='/kunde'){
      for(const type of ['install','activate']){
        let waiting;listeners.get(type)({waitUntil:value=>{waiting=value;}});await waiting;
      }
      assert.deepEqual(events,['aktivieren','übernehmen']);
    }
    for(const path of ['/kunde','/api/chats','/auth/calendar/callback?code=x','/auth/mailbox/callback','/api/portal/me']){
      listeners.get('fetch')({request:new Request(origin+path),respondWith:()=>assert.fail('Privater Abruf im Cache')});
    }
  }
});
