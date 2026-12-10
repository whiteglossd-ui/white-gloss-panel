// WhatsApp-Arbeitsablauf im echten UI-Build; ausschließlich synthetische Anbieter.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID,createHmac} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',appSecret='synthetic-ui-meta-secret';
const meta={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-ui-access-token',appSecret,verifyToken:'synthetic-ui-verify'};
const suggestion={name:'<b>Alex Beispiel</b>',vehicle:'VW Golf 7',city:'Horb',service:'Innenreinigung',note:'Bitte Rückfrage klären',desiredDate:'nächster Samstag',timeWindow:'vormittags',uncertainties:['Datum ist noch kein Kalendertermin'],confidence:0.8};
function incoming(){return {object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:meta.phoneNumberId},contacts:[{profile:{name:'Alex Profil'},wa_id:'4915123456789'}],messages:[{from:'4915123456789',id:'wamid.synthetic.ui',timestamp:'1792000000',type:'text',text:{body:'Hallo, bitte Innenreinigung für meinen Golf. <img src=x onerror=alert(1)>'}},{from:'4915123456789',id:'wamid.synthetic.ui.photo',timestamp:'1792000001',type:'image',image:{id:'synthetic-ui-photo',mime_type:'image/jpeg',caption:'Zustand vor der Aufbereitung'}}]}}]}]};}

test('WhatsApp UI requires AI release, keeps fields editable, attaches selected photos and creates only a manual request',async t=>{
  const analyses=[],downloads=[],env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')},WHATSAPP_ADAPTERS:{async check(){return {id:meta.phoneNumberId,verified_name:'Synthetischer Betrieb',display_phone_number:'+49 170 0000000'};},async downloadMedia(_config,mediaId){downloads.push(mediaId);return {mime:'image/jpeg',bytes:Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(100,1),Buffer.from([0xff,0xd9])])};}},ASSISTANT_ADAPTERS:{async check(){},async analyze(_config,payload){analyses.push(payload);return {id:'resp_whatsapp_ui',status:'completed',model:'synthetic-text',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(suggestion)}]}]};}}};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex'),cookie='__Host-wg-session='+raw;await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  assert.equal((await call('/api/whatsapp/settings',meta)).status,200);assert.equal((await call('/api/whatsapp/check',{})).status,200);assert.equal((await call('/api/assistant/settings',{apiKey:'synthetic-ui-ai',model:'synthetic-text',dataApproved:true})).status,200);assert.equal((await call('/api/assistant/check',{})).status,200);await env.DB.prepare("INSERT INTO settings(key,value) VALUES('numberAudit','true')").run();
  const sample=incoming(),messages=sample.entry[0].changes[0].value.messages;
  const from=messages[0].from,timestamp='1792000002';
  messages.push(
    {id:'wamid.synthetic.ui.pdf',from,timestamp,type:'document',document:{id:'ui-pdf',mime_type:'application/pdf',filename:'Prüfung & Rückgabe.pdf',caption:'Anliegend 🙂'}},
    {id:'wamid.synthetic.ui.voice',from,timestamp,type:'audio',audio:{id:'ui-audio',mime_type:'audio/ogg; codecs=opus',voice:true}},
    {id:'wamid.synthetic.ui.video',from,timestamp,type:'video',video:{id:'ui-video',mime_type:'video/mp4'}},
    {id:'wamid.synthetic.ui.sticker',from,timestamp,type:'sticker',sticker:{id:'ui-sticker',mime_type:'image/webp'}},
    {id:'wamid.synthetic.ui.reaction',from,timestamp,type:'reaction',reaction:{message_id:'wamid.synthetic.ui.photo',emoji:'👍🏽'}}
  );
  const webhook=Buffer.from(JSON.stringify(sample)),signature='sha256='+createHmac('sha256',appSecret).update(webhook).digest('hex'),received=await app.fetch(new Request(origin+'/api/whatsapp/webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':signature},body:webhook}));assert.equal(received.status,200,await received.text());
  const html=readFileSync(new URL('../dist/client/index.html',import.meta.url),'utf8').replace(/<script[^>]*><\/script>/g,''),dom=new JSDOM(html,{url:origin,pretendToBeVisual:true}),w=dom.window;
  w.Element.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};w.HTMLDialogElement.prototype.showModal??=function(){this.setAttribute('open','');};w.HTMLDialogElement.prototype.close??=function(){this.removeAttribute('open');};
  let pending=0;const errors=[],fetchImpl=async(url,options={})=>{pending++;try{const headers=new Headers(options.headers);headers.set('origin',origin);headers.set('cookie',cookie);return await app.fetch(new Request(new URL(url,origin),{...options,headers}));}finally{pending--;}};
  for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,FormData:w.FormData,HTMLElement:w.HTMLElement,Event:w.Event,fetch:fetchImpl}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});Object.defineProperty(globalThis,'navigator',{value:{},configurable:true,writable:true});w.addEventListener('error',event=>errors.push(event.error??event.message));
  const settle=async()=>{for(let i=0;i<500;i++){await new Promise(resolve=>setTimeout(resolve,3));if(pending===0){await new Promise(resolve=>setTimeout(resolve,15));if(pending===0)return;}}throw Error('UI blieb beschäftigt.');};
  await import(new URL('../dist/client/app.js?whatsapp-ui='+randomUUID(),import.meta.url).href);await settle();const $=selector=>w.document.querySelector(selector),click=async selector=>{const element=$(selector);assert.ok(element,'Element fehlt: '+selector);element.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));await settle();};
  await click('.sidebar [data-view="inbox"]');assert.equal($('#unified-inbox-root h1').textContent,'Nachrichten');const whatsAppLink=[...w.document.querySelectorAll('.unified-inbox-item')].find(link=>link.getAttribute('href').startsWith('#whatsapp='));assert.ok(whatsAppLink);w.location.hash=whatsAppLink.getAttribute('href');await settle();assert.match($('#unified-inbox-root #whatsapp-root').textContent,/Alex Profil/);assert.ok($('.unified-inbox-item[href^="#whatsapp="]'));assert.match($('.whatsapp-messages').textContent,/onerror=alert/);assert.equal($('.whatsapp-messages img[onerror]'),null);assert.equal($('.whatsapp-thread-head a[aria-label="Chat in WhatsApp öffnen"]').href,'https://wa.me/4915123456789');
  const photo=$('.whatsapp-message .wa-attachment img[alt="Foto"]');
  assert.match(photo.getAttribute('src'),/^\/api\/whatsapp\/media\/[a-f0-9-]{36}$/);
  assert.equal(photo.closest('.whatsapp-message').querySelector('.wa-reaction').textContent,'👍🏽');
  assert.match(photo.closest('.whatsapp-message').textContent,/Zustand vor der Aufbereitung/);
  const doc=$('button[data-wa-preview][aria-label="Prüfung & Rückgabe.pdf öffnen"]');
  assert.ok(doc);assert.match(doc.closest('article').textContent,/Anliegend 🙂/);
  assert.match(doc.closest('article').querySelector('a[download]').href,/\?download=1$/);
  assert.match(doc.querySelector('[data-pdf-thumb]').dataset.pdfThumb,/^\/api\/whatsapp\/media\/[a-f0-9-]{36}$/,'PDF shows a first-page preview in the bubble');
  assert.match(doc.textContent,/Prüfung & Rückgabe\.pdf/);
  assert.ok($('.whatsapp-messages [data-wa-day-sep]'),'day separator like in Panelchat');
  assert.ok($('.wa-attachment audio[controls][preload="none"]'));
  assert.ok($('.wa-attachment video[controls][preload="none"]'));
  assert.ok($('.wa-sticker img[alt="Sticker"]'));
  photo.dispatchEvent(new w.Event('error'));
  assert.equal(photo.closest('.wa-attachment').querySelector('[data-wa-media-error]').hidden,false);
  const target=await env.DB.prepare('SELECT id FROM whatsapp_messages WHERE provider_message_id=?').bind('wamid.synthetic.ui').first();
  await click('.sidebar [data-view="inbox"]');assert.equal($('#whatsapp-root'),null);
  w.location.hash='#whatsapp-message='+target.id;await settle();
  assert.match($('#unified-inbox-root .whatsapp-thread-head').textContent,/Alex Profil/);
  assert.match($('#unified-inbox-root .whatsapp-messages').textContent,/Innenreinigung/);
  await click('[data-wa-analyze]');assert.equal(analyses.length,0);const confirmation=$('.whatsapp-confirm form');assert.ok(confirmation);confirmation.elements.confirmed.checked=true;confirmation.requestSubmit();await settle();assert.equal(analyses.length,1);assert.equal($('.whatsapp-confirm'),null);
  const form=$('#whatsapp-apply-form');assert.ok(form);assert.equal(form.elements.name.value,'<b>Alex Beispiel</b>');assert.equal(form.elements.phone.value,'+4915123456789');assert.equal(form.elements.desiredDate.value,'nächster Samstag');assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0);form.elements.vehicle.value='VW Golf 7 GTI';const choices=form.querySelectorAll('input[name=photoIds]');assert.equal(choices.length,1);assert.equal(choices[0].checked,false);assert.equal(downloads.length,0);choices[0].checked=true;form.elements.confirmed.checked=true;form.requestSubmit();await settle();
  assert.match($('#whatsapp-root').textContent,/ANFRAGE ERSTELLT/);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,1);const orderRow=await env.DB.prepare('SELECT id,data FROM orders').first(),order=JSON.parse(orderRow.data);assert.equal(order.source.vehicle,'VW Golf 7 GTI');assert.equal(order.appointment,undefined);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM appointments').first()).n,0);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0);
  assert.equal(downloads.length,1);assert.match($('.whatsapp-message .whatsapp-media-assignment').textContent,/Anhang zugeordnet/);assert.equal($('.whatsapp-message[data-wa-message] img[alt="Foto"]').closest('article').querySelector('[data-wa-assign]'),null);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM assets').first()).n,1);
  const gallery=await (await call('/api/bookingphotos?id='+orderRow.id)).json();assert.equal(gallery.photos.length,1);assert.equal(gallery.photos[0].source,'WhatsApp');
  await click('.sidebar [data-view="settings"]');assert.ok($('a[href="#settings-verbindungen"]'));w.location.hash='#settings-verbindungen';await settle();assert.ok($('a[href="#settings-whatsapp"]'));w.location.hash='#settings-whatsapp';await settle();assert.ok($('#whatsapp-settings-form'));assert.equal($('#settingsform #whatsapp-settings-form'),null);assert.equal(w.document.body.textContent.includes(meta.accessToken),false);assert.equal(w.document.body.textContent.includes(appSecret),false);assert.deepEqual(errors,[]);
});
