// Service worker of the Vor-Ort app: keeps only the program files for poor reception.
// Customer data, API answers and sign-in pages are never stored.
const CACHE='wg-vor-ort-v17';
const SHELL=['/vor-ort','/theme.js','/tokens.css','/style.css','/brand.css','/surface.css','/motion.js','/barlow-latin.woff2','/barlow-latin-medium.woff2','/barlow-latin-semibold.woff2','/wg-display-light.woff2','/wg-display-regular.woff2','/vor-ort.js','/order-billing.mjs','/device.js','/dilution.js','/protocol-form.js','/protocol-photos.js','/protocol-media.js','/media-upload.js','/file-content.js','/signature.js','/pricing.js','/catalog.mjs','/assessment.mjs','/handover.mjs','/protokoll.mjs','/terms.js','/manifest.webmanifest','/icon-192.png','/wg-logo-mark.png'];
// Die Kunden-App darf weder die geschützte Werkstattseite abrufen noch deren Cache verwalten.
const portalWorker=self.registration?.scope?.endsWith('/kunde');
// Installation succeeds only with a complete shell; otherwise the previous worker and cache stay in use.
self.addEventListener('install',event=>{if(portalWorker){event.waitUntil(self.skipWaiting());return;}event.waitUntil(caches.open(CACHE+'-install').then(async staging=>{await Promise.all(SHELL.map(async url=>{const response=await fetch(url,{credentials:'same-origin',redirect:'manual',cache:'reload'});if(!response.ok||response.redirected||response.type!=='basic')throw Error('Programmdatei fehlt: '+url);await staging.put(url,response);}));const cache=await caches.open(CACHE);for(const request of await staging.keys())await cache.put(request,await staging.match(request));await caches.delete(CACHE+'-install');}).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{if(portalWorker){event.waitUntil(self.clients.claim());return;}event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('wg-vor-ort-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(portalWorker||event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/kunde')||url.pathname.startsWith('/portal/')||url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')||url.pathname.includes('/callback')||url.searchParams.has('code')||url.searchParams.has('state'))return;
  const shell=url.pathname==='/vor-ort'||SHELL.includes(url.pathname);if(!shell)return;
  event.respondWith(fetch(event.request).then(response=>{if(response.ok&&!response.redirected&&response.type==='basic'){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(url.pathname,copy));}return response;}).catch(async()=>(await caches.match(url.pathname))??new Response('<!doctype html><html lang="de" data-area="field"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/surface.css"></head><body><main class="appoff card"><p>Keine Verbindung. Bitte später erneut öffnen.</p></main></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8'}})));
});
const messageLink=/^\/#(chat|whatsapp-message|mail)=([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
async function applyMailBadge(count){
  let badge=Number.isSafeInteger(count)&&count>=0?count:null;
  if(badge===null){
    try{if(typeof fetch==='function'){const response=await fetch('/api/mailbox/summary',{credentials:'include'});if(response.ok){const body=await response.json();if(Number.isSafeInteger(body?.unread)&&body.unread>=0)badge=body.unread;}}}catch{/* Ohne Sitzung bleibt das bisherige Abzeichen. */}
  }
  if(badge===null)return;
  try{if(badge>0&&self.navigator?.setAppBadge)await self.navigator.setAppBadge(badge);else if(self.navigator?.clearAppBadge)await self.navigator.clearAppBadge();}catch{/* Ohne Badging-API bleibt das App-Symbol unverändert. */}
}
self.addEventListener('push',event=>{
  let data={};try{data=event.data?.json()??{};}catch{return;}
  const allowed={'/#requests':'Neue Website-Anfrage im Panel.','/#chat':'Neue Kundennachricht im Panel.','/#whatsapp':'Neue WhatsApp-Nachricht im Panel.','/#mailbox':'Neue E-Mail im Panel.','/#tasks':'Eine Aufgabe ist fällig.','/buchhaltung':'Der Monatsabschluss ist zur Prüfung bereit.','/ki-zentrale#n8n':'Ein Ablauf braucht deinen Blick.','/ki-zentrale#berichte':'Der Wochenbericht ist fertig.','/ki-zentrale':'Ein Kunde hat eine Datenanfrage gestellt.','/copilot#freigaben':'Eine Freigabe wartet auf dich.','/copilot#auftraege':'Ein Copilot-Auftrag ist fertig.'};
  const link=messageLink.exec(data.threadUrl);
  const chat=link?.[1]==='chat'&&data.kind==='chat'&&data.url==='/#chat'&&data.tag==='wg-chat-'+link[2]&&data.body===allowed['/#chat'];
  const whatsapp=link?.[1]==='whatsapp-message'&&data.kind==='whatsapp'&&data.url==='/#whatsapp'&&/^wg-whatsapp-[a-f0-9]{32}$/.test(data.tag)&&data.body===allowed['/#whatsapp'];
  const generic=Object.hasOwn(allowed,data.url)&&data.body===allowed[data.url];
  const fleet=data.kind==='fleetInquiry'&&data.url==='/#business'&&/^wg-fleet-[a-f0-9-]{36}$/i.test(data.tag??'')&&data.body==='Neue Fahrzeuganfrage eingegangen.';
  const inquiry=fleet||data.kind==='inquiry'&&/^\/#auftrag=[a-f0-9-]{36}$/i.test(data.url??'')&&data.tag==='wg-inquiry-'+data.url.slice(10)&&data.body==='Neue Auftragsanfrage eingegangen.';
  const appointment=data.kind==='appointment'&&/^\/#auftrag=[a-f0-9-]{36}$/i.test(data.url??'')&&/^Termin (?:in [23] Tagen|morgen|heute): WG-[0-9]{6} · .{10,40}$/.test(data.body??'')&&/^wg-appointment-[a-f0-9-]{36}-(?:d[123]|morning)$/i.test(data.tag??'');
  const task=data.kind==='task'&&data.url==='/#tasks'&&/^Aufgabe fällig: [^\x00-\x1f\x7f]{1,145}$/.test(data.body??'')&&/^wg-task-[a-f0-9-]{36}$/i.test(data.tag??'');
  const month=data.kind==='month'&&data.url==='/buchhaltung'&&/^Monatsabschluss 20\d\d-(?:0[1-9]|1[0-2]): \d{1,4} offene Prüfpunkte\.$/.test(data.body??'')&&/^wg-month-20\d\d-(?:0[1-9]|1[0-2])$/.test(data.tag??'');
  const receipts=data.kind==='receipts'&&data.url==='/#finance-receipts'&&/^Freitagsmappe: \d{1,4} Rechnungen, \d{1,4} Barbelege, \d{1,4} zu prüfen\.$/.test(data.body??'')&&/^wg-receipts-20\d\d-\d\d-\d\d$/.test(data.tag??'');
  const pruefen=data.kind==='kiPruefen'&&/^\/ki-zentrale#pass=[a-f0-9-]{36}$/i.test(data.url??'')&&data.tag==='wg-pruefen-'+data.url.slice(18)&&data.body==='Ein Auto braucht deine Prüfung.';
  if(data.title!=='White Gloss'||!(inquiry||appointment||task||month||receipts||chat||whatsapp||generic||pruefen))return;
  const alarm=task||data.urgent===true&&appointment||data.url==='/#tasks'&&!task;
  const incoming=inquiry||chat||whatsapp||(generic&&['/#chat','/#whatsapp'].includes(data.url));
  event.waitUntil(self.registration.showNotification(data.title,{
    body:data.body,icon:'/icon-192.png',badge:'/icon-192.png',
    tag:typeof data.tag==='string'&&/^wg-[a-z0-9-]{1,90}$/i.test(data.tag)?data.tag:'wg-activity',
    requireInteraction:alarm,renotify:incoming||task,vibrate:alarm?[300,120,300,120,500]:incoming?[180,80,180]:undefined,data:{url:chat||whatsapp||(task&&['mail','whatsapp-message'].includes(link?.[1]))?data.threadUrl:data.url}
  }).then(async()=>{
    if(incoming){
      const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
      for(const client of clients){
        const url=new URL(client.url);
        if(url.origin===self.location.origin&&url.pathname==='/')client.postMessage({type:'wg-incoming-message'});
      }
    }
    if(data.url==='/#mailbox')await applyMailBadge(data.badge);
    if(appointment&&alarm){const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});(clients.find(client=>client.focused)??clients[0])?.postMessage({type:'wg-appointment-alarm',tag:data.tag});}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();const path=event.notification.data?.url;
  if(!['/#business','/#requests','/#chat','/#whatsapp','/#mailbox','/#tasks','/buchhaltung','/#finance-receipts','/ki-zentrale','/ki-zentrale#n8n','/ki-zentrale#berichte','/copilot#freigaben','/copilot#auftraege'].includes(path)&&!/^\/ki-zentrale#pass=[a-f0-9-]{36}$/i.test(path??'')&&!/^\/#auftrag=[a-f0-9-]{36}$/i.test(path??'')&&!messageLink.test(path))return;
  const target=new URL(path,self.location.origin).href;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
    const exact=clients.find(client=>client.url===target);
    if(exact){await exact.focus();return;}
    // Detailed alerts must preserve the open order, chat or mail draft.
    if(messageLink.test(path)||path==='/#tasks'||path==='/#business'||path.startsWith('/#auftrag='))return self.clients.openWindow(target);
    const panel=clients.find(client=>new URL(client.url).origin===self.location.origin);
    if(panel){await panel.focus();await panel.navigate(target);return;}
    return self.clients.openWindow(target);
  }));
});
