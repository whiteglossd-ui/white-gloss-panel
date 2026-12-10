// Real browser layout and manual reply flow; run only through the genuine Linux CI harness.
// All WhatsApp credentials, signatures, recipients and provider responses below are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {browserFixture,origin} from './harness.mjs';
import {ingestWhatsAppWebhook} from '../server/whatsapp.mjs';
import {portalNotice} from '../server/chat.mjs';

const settings={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-browser-whatsapp-token',appSecret:'synthetic-browser-whatsapp-secret',verifyToken:'synthetic-browser-whatsapp-verify'};
const sender='491700000000';
import {checkChatReply} from './whatsapp-reply-flow.mjs';

async function signedWebhook(env,value){
  const raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{id:'synthetic-browser-waba',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:settings.phoneNumberId},...value}}]}]}));
  return ingestWhatsAppWebhook(env,raw,'sha256='+createHmac('sha256',settings.appSecret).update(raw).digest('hex'));
}

test('a WhatsApp photo, reaction and PDF can be opened on a phone from Nachrichten and Dokumente',async t=>{
  const {env,page,errors}=await browserFixture(t,{viewport:{width:390,height:844}});
  const pdf=await PDFDocument.create();
  pdf.addPage([180,240]);
  const originals=new Map([
    ['80001',{mime:'image/png',bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQNcoCAAERALJFWM/BAAAAAElFTkSuQmCC','base64')}],
    ['80002',{mime:'application/pdf',bytes:Buffer.from(await pdf.save())}],
    ['80003',{mime:'audio/ogg',bytes:Buffer.from('OggS synthetic audio fixture')}]
  ]);
  env.WHATSAPP_ADAPTERS={
    check:async()=>({id:settings.phoneNumberId,verified_name:'Testbetrieb',display_phone_number:'+1 555 0000000'}),
    downloadMedia:async(_config,id)=>originals.get(id)
  };
  await page.goto(origin+'/');
  await page.evaluate(async values=>{
    for(const [path,body] of [['settings',values],['check',{}]]){
      const result=await fetch('/api/whatsapp/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!result.ok)throw Error('Prüfzugang nicht bereit');
    }
  },settings);
  const timestamp=String(Math.floor(Date.now()/1000));
  function attachment(id,type,extra){
    const original=originals.get(id);
    return {from:sender,id:'wamid.'+id,timestamp,type,[type]:{id,mime_type:original.mime,sha256:createHash('sha256').update(original.bytes).digest('base64'),...extra}};
  }
  const incoming=await signedWebhook(env,{messages:[
    attachment('80001','image',{caption:'Fahrzeugfoto 🚗'}),
    attachment('80002','document',{filename:'Abholung.pdf'}),
    attachment('80003','audio',{}),
    {from:sender,id:'wamid.reaction',timestamp,type:'reaction',reaction:{message_id:'wamid.80001',emoji:'👍'}}
  ]});
  assert.equal(incoming.received,4);
  const audio=await env.DB.prepare("SELECT id FROM whatsapp_messages WHERE provider_message_id='wamid.80003'").first();
  await env.DB.prepare("INSERT INTO mira_audio_transcripts(message_id,state,updated_at,transcript,summary) VALUES(?,'done',?,?,'Kurzfassung')")
    .bind(audio.id,new Date().toISOString(),'Die Unterlagen sind fertig.').run();

  await page.goto(origin+'/#inbox');
  await page.locator('#unified-inbox-root .unified-inbox-item[href^="#whatsapp="]').click();
  await page.getByText('Die Unterlagen sind fertig.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-wa-transcribe]:visible').count(),0);
  assert.ok(await page.getByRole('button',{name:'An Finanzen (Beleg) übergeben',exact:true}).count()>0);
  assert.ok(await page.getByRole('button',{name:'An Auftrag anhängen',exact:true}).count()>0);
  const photo=page.locator('.wa-attachment img');
  await photo.scrollIntoViewIfNeeded();
  await photo.evaluate(image=>image.decode());
  assert.equal(await photo.evaluate(image=>image.naturalWidth),1);
  const bubble=page.locator('.whatsapp-message',{has:photo});
  assert.match(await bubble.textContent(),/Fahrzeugfoto 🚗/);
  assert.equal(await bubble.locator('.wa-reaction').textContent(),'👍');
  await bubble.locator('[data-wa-preview]').click();
  await page.locator('.receipt-preview img').evaluate(image=>image.decode());
  await page.locator('.receipt-preview [data-receipt-close]').first().click();
  const documents=page.locator('.whatsapp-message',{hasText:'Abholung.pdf'});
  await documents.locator('[data-wa-preview]').click();
  await page.locator('.receipt-preview canvas').waitFor();
  assert.match(await page.locator('.receipt-preview-pages').textContent(),/Seite 1 von 1/);
  await page.locator('.receipt-preview [data-receipt-close]').first().click();
  await page.goto(origin+'/#documents');
  // The cloud keeps the central list as its second tab.
  await page.locator('[data-cloud-tab="all"]').click();
  await page.locator('[data-document-source]').selectOption('whatsapp');
  await page.locator('[data-document-search]').fill('Abholung');
  const file=page.locator('[data-document-id]',{hasText:'Abholung.pdf'});
  await file.locator('[data-document-preview]').click();
  await page.locator('.receipt-preview canvas').waitFor();
  await page.locator('.receipt-preview [data-receipt-close]').first().click();
  assert.match(await file.locator('[data-document-context]').getAttribute('href'),/^#whatsapp=/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  assert.deepEqual(errors,[]);
});

for(const viewport of [{width:390,height:844},{width:320,height:680},{width:768,height:1024}])
  test(`Panelchat und WhatsApp bei ${viewport.width}×${viewport.height}`,t=>checkChatReply(t,viewport));
