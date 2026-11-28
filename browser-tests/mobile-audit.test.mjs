// Handy-Prüfung aller Bereiche: iPhone (WebKit 390/375) und Android (Chromium 360/412).
// Nur synthetische Daten. Läuft ausschließlich auf dem echten Linux-GitHub-Runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {browserFixture,origin} from './harness.mjs';
import {ingestWhatsAppWebhook} from '../server/whatsapp.mjs';
import {portalNotice} from '../server/chat.mjs';

const settings={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-mobile-token',appSecret:'synthetic-mobile-secret',verifyToken:'synthetic-mobile-verify'};
const sender='491700000001';
const phones=[
  {name:'iphone',browserName:'webkit',viewport:{width:390,height:844}},
  {name:'iphone-se',browserName:'webkit',viewport:{width:375,height:667}},
  {name:'android',browserName:'chromium',viewport:{width:360,height:780}},
  {name:'android-gross',browserName:'chromium',viewport:{width:412,height:915}}
];
const views=['overview','inbox','mailbox','orders','customers','business','calendar','documents','finance','finance-receipts','care','services','prices','protocols','dilution','website','settings','system'];

async function signedWebhook(env,value){
  const raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{id:'synthetic-mobile-waba',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:settings.phoneNumberId},...value}}]}]}));
  return ingestWhatsAppWebhook(env,raw,'sha256='+createHmac('sha256',settings.appSecret).update(raw).digest('hex'));
}

// Sichtbare Bedienelemente unter 44 px, Eingaben unter 16 px (iOS zoomt sonst beim Antippen) und Überlauf.
async function audit(page){
  return page.evaluate(()=>{
    const describe=element=>{
      const id=element.id?'#'+element.id:'',cls=typeof element.className==='string'&&element.className.trim()?'.'+element.className.trim().split(/\s+/).slice(0,2).join('.'):'';
      const label=(element.getAttribute('aria-label')||element.textContent||element.getAttribute('name')||'').trim().replace(/\s+/g,' ').slice(0,28);
      return element.tagName.toLowerCase()+id+cls+(label?' «'+label+'»':'');
    };
    const visible=element=>{
      const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
      return rect.width>0&&rect.height>0&&style.visibility!=='hidden'&&style.display!=='none'&&!element.closest('[hidden],[inert],.visually-hidden,.sr-only');
    };
    const small=[],fonts=[],overflow=[];
    for(const element of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=button]')){
      if(!visible(element))continue;
      // Fließtext-Links im Absatz sind ausgenommen, sie liegen inline im Text.
      if(element.tagName==='A'&&getComputedStyle(element).display==='inline'&&element.closest('p,li small,.hint'))continue;
      const rect=element.getBoundingClientRect(),type=element.getAttribute('type');
      const target=['checkbox','radio'].includes(type)?element.closest('label')?.getBoundingClientRect()??rect:rect;
      if(target.height<44||target.width<24)small.push(describe(element)+' '+Math.round(target.width)+'x'+Math.round(target.height));
      if(['INPUT','SELECT','TEXTAREA'].includes(element.tagName)&&!['checkbox','radio','range','color','file'].includes(type)&&parseFloat(getComputedStyle(element).fontSize)<16)fonts.push(describe(element)+' '+getComputedStyle(element).fontSize);
    }
    const width=document.documentElement.clientWidth;
    for(const element of document.querySelectorAll('body *')){
      if(!visible(element))continue;
      const rect=element.getBoundingClientRect();
      if(rect.right<=width+1&&rect.left>=-1)continue;
      // Inhalte in horizontal scrollbaren Leisten sind gewollt.
      let parent=element.parentElement,scrolls=false;
      while(parent&&parent!==document.body){const style=getComputedStyle(parent);if(['auto','scroll','hidden','clip'].includes(style.overflowX)){scrolls=true;break;}parent=parent.parentElement;}
      if(!scrolls&&getComputedStyle(element).position!=='fixed')overflow.push(describe(element)+' '+Math.round(rect.left)+'..'+Math.round(rect.right));
    }
    return {pageOverflow:document.documentElement.scrollWidth-width,small:[...new Set(small)].slice(0,40),smallCount:small.length,fonts:[...new Set(fonts)].slice(0,20),overflow:overflow.slice(0,12)};
  });
}

for(const phone of phones)test(`mobile audit ${phone.name} ${phone.viewport.width}x${phone.viewport.height}`,async t=>{
  const f=await browserFixture(t,{viewport:phone.viewport,browserName:phone.browserName,mobile:true}),{page}=f;
  const log=(step,data)=>t.diagnostic('MOBIL '+phone.name+' '+step+' '+JSON.stringify(data));
  page.setDefaultTimeout(10000);
  const pdf=await PDFDocument.create();pdf.addPage([595,842]);pdf.addPage([595,842]);
  const original={mime:'application/pdf',bytes:Buffer.from(await pdf.save())};
  f.env.WHATSAPP_ADAPTERS={
    check:async()=>({id:settings.phoneNumberId,verified_name:'Testbetrieb',display_phone_number:'+1 555 0000000'}),
    downloadMedia:async()=>original,
    async sendReply(){return {messages:[{id:'wamid.synthetic.mobile.reply'}]};}
  };
  await page.goto(origin+'/');
  await page.evaluate(async values=>{
    for(const [path,body] of [['settings',values],['check',{}]]){
      const result=await fetch('/api/whatsapp/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!result.ok)throw Error('Prüfzugang nicht bereit');
    }
  },settings);
  const timestamp=String(Math.floor(Date.now()/1000));
  await signedWebhook(f.env,{contacts:[{wa_id:sender,profile:{name:'Synthetischer Kunde'}}],messages:[
    {from:sender,id:'wamid.mobile.text',timestamp,type:'text',text:{body:'Hallo, ist morgen eine Innenreinigung möglich? Ich könnte das Auto gegen 8 Uhr bringen.'}},
    {from:sender,id:'wamid.mobile.pdf',timestamp,type:'document',document:{id:'90001',mime_type:'application/pdf',sha256:createHash('sha256').update(original.bytes).digest('base64'),filename:'Rechnung-Werkstatt-Oktober-2026-sehr-langer-Dateiname.pdf'}}
  ]});
  const order=await f.seedOrder();
  await portalNotice(f.env,order.id,'Frage aus dem Kundenpanel');

  const overflowing=[];
  for(const view of views){
    await page.goto(origin+'/#'+view);
    await page.locator('#content').waitFor();
    await page.waitForTimeout(250);
    const result=await audit(page);
    log('view '+view,result);
    if(result.pageOverflow>1)overflowing.push(view+': '+JSON.stringify(result.overflow));
  }

  // WhatsApp-Gespräch: Kopf, Blasen, PDF-Karte, Eingabe.
  await page.goto(origin+'/#inbox');
  await page.locator('#unified-inbox-root .unified-inbox-item[href^="#whatsapp="]').click();
  await page.locator('.wa-chat').waitFor();
  await page.waitForFunction(()=>{const gap=document.querySelector('.wa-chat').getBoundingClientRect().top-document.querySelector('.topbar').getBoundingClientRect().bottom;return gap>=-1&&gap<=24;});
  const chat=await page.evaluate(()=>{
    const box=selector=>{const element=document.querySelector(selector);if(!element)return null;const rect=element.getBoundingClientRect();return {top:Math.round(rect.top),bottom:Math.round(rect.bottom),height:Math.round(rect.height),width:Math.round(rect.width)};};
    return {inner:innerHeight,chat:box('.wa-chat'),head:box('.wa-chat .wa-head'),messages:box('.wa-chat .whatsapp-messages'),composer:box('.wa-chat .wa-composer'),dock:box('.mobile-dock'),topbar:box('.topbar'),scrollY:Math.round(scrollY),docHeight:document.documentElement.scrollHeight};
  });
  log('whatsapp layout',chat);
  // Eingabe liegt vollständig über der Navigationsleiste, Verlauf bleibt nutzbar hoch.
  assert.ok(chat.composer.bottom<=chat.dock.top+1,'WhatsApp composer is not covered by the dock: '+JSON.stringify(chat));
  assert.ok(chat.head.top>=chat.topbar.bottom-1,'WhatsApp head is below the top bar: '+JSON.stringify(chat));
  assert.ok(chat.messages.height>=200,'WhatsApp history keeps usable height: '+JSON.stringify(chat));
  log('whatsapp audit',await audit(page));
  // Tastatur simulieren: sichtbarer Bereich schrumpft wie bei iOS/Android.
  await page.locator('#whatsapp-reply-form textarea').focus();
  await page.waitForTimeout(200);
  log('whatsapp focus',await page.evaluate(()=>({scrollY:Math.round(scrollY),composerBottom:Math.round(document.querySelector('.wa-chat .wa-composer').getBoundingClientRect().bottom),inner:innerHeight,vv:Math.round(visualViewport?.height??0)})));

  // PDF-Vollbild.
  const card=page.locator('.whatsapp-message',{hasText:'Rechnung-Werkstatt'}).locator('[data-wa-preview]');
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await page.locator('.receipt-preview canvas').waitFor();
  await page.waitForTimeout(300);
  const viewer=await page.evaluate(()=>{
    const box=selector=>{const element=document.querySelector(selector);if(!element)return null;const rect=element.getBoundingClientRect();return {top:Math.round(rect.top),bottom:Math.round(rect.bottom),left:Math.round(rect.left),right:Math.round(rect.right),height:Math.round(rect.height),width:Math.round(rect.width)};};
    const canvas=document.querySelector('.receipt-preview canvas');
    return {full:document.querySelector('.receipt-preview')?.classList.contains('receipt-preview-full'),dialog:box('.receipt-preview'),head:box('.receipt-preview .modalhead'),pages:box('.receipt-preview-pages'),sheet:box('.receipt-preview-sheet'),canvas:box('.receipt-preview canvas'),actions:box('.receipt-preview-actions'),backing:canvas?[canvas.width,canvas.height]:null,bodyScroll:document.documentElement.scrollHeight>innerHeight,inner:innerHeight,width:innerWidth};
  });
  log('pdf viewer',viewer);
  log('pdf audit',await audit(page));
  await page.locator('.receipt-preview [data-receipt-close]').first().click();

  // Panelchat-Gespräch.
  await page.goto(origin+'/#inbox');
  const panelChat=page.locator('#unified-inbox-root .unified-inbox-item[href^="#chat="]');
  if(await panelChat.count()){
    await panelChat.first().click();
    await page.locator('.messages-panel-thread .chat-composer').waitFor();
    await page.waitForTimeout(300);
    const layout=await page.evaluate(()=>{const box=selector=>{const element=document.querySelector(selector);if(!element)return null;const rect=element.getBoundingClientRect();return {top:Math.round(rect.top),bottom:Math.round(rect.bottom),height:Math.round(rect.height)};};return {inner:innerHeight,thread:box('.messages-panel-thread'),composer:box('.messages-panel-thread .chat-composer'),dock:box('.mobile-dock'),docHeight:document.documentElement.scrollHeight};});
    log('panelchat layout',layout);
    assert.ok(layout.composer.bottom<=layout.dock.top+1,'panel chat composer is not covered by the dock: '+JSON.stringify(layout));
    log('panelchat audit',await audit(page));
  }
  assert.deepEqual(overflowing,[],'no horizontal page overflow');
  assert.deepEqual(f.errors,[]);
});
