// Real browser layout and manual reply flow; run only through the genuine Linux CI harness.
// All WhatsApp credentials, signatures, recipients and provider responses below are synthetic.
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {browserFixture,origin} from './harness.mjs';
import {ingestWhatsAppWebhook} from '../server/whatsapp.mjs';
import {portalNotice} from '../server/chat.mjs';

const settings={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-browser-whatsapp-token',appSecret:'synthetic-browser-whatsapp-secret',verifyToken:'synthetic-browser-whatsapp-verify'};
const sender='491700000000';

async function signedWebhook(env,value){
  const raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{id:'synthetic-browser-waba',changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:settings.phoneNumberId},...value}}]}]}));
  return ingestWhatsAppWebhook(env,raw,'sha256='+createHmac('sha256',settings.appSecret).update(raw).digest('hex'));
}

async function assertReplyLayout(page,viewport){
  await page.evaluate(async()=>{await document.fonts.ready;});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'WhatsApp view has no horizontal overflow');
  if(viewport.width<=390){
    const row=page.locator('#whatsapp-reply-form .chat-inputrow');
    const input=await row.locator('textarea').boundingBox(),send=await row.locator('.chat-send').boundingBox();
    assert.ok(input.width>=48&&Math.abs(send.y+send.height/2-input.y-input.height/2)<4,'composer controls share one row');
    assert.equal(await page.locator('[data-wa-reply-count]').isVisible(),false);
    const more=page.locator('.wa-head .wa-menu > summary');
    await more.click();
    assert.ok(await page.locator('.wa-menu').getByRole('button',{name:'Emoji auswählen'}).isVisible());
    await more.click();
  }
  for(const selector of ['#whatsapp-reply-form textarea','[data-wa-reply-send]']){
    const element=page.locator(selector);
    const box=await element.evaluate(async element=>{
      // Center all scroll ancestors instead of accepting a fractional clip at the nearest edge.
      element.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const rect=element.getBoundingClientRect(),style=getComputedStyle(element);
      return {left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,fontSize:parseFloat(style.fontSize)};
    });
    assert.ok(box.left>=-1&&box.right<=viewport.width+1,selector+' fits horizontally: '+JSON.stringify(box));
    assert.ok(box.top>=-1&&box.bottom<=viewport.height+1,selector+' fits vertically after scrolling: '+JSON.stringify(box));
    // Chat-style composer like Panelchat: wide text field, round 44 px send button (touch target).
    assert.ok(box.width>=(selector.includes('textarea')?140:44),selector+' remains wide enough to use');
    assert.ok(box.height>=44,selector+' has a usable touch height');
    assert.ok(box.fontSize>=(selector.includes('textarea')&&viewport.width<760?16:12),selector+' has readable text');
  }
}

export async function checkChatReply(t,viewport){
  const f=await browserFixture(t,{viewport}),{page}=f,sends=[],providerMessageId='wamid.synthetic.browser.reply.'+viewport.width;
  page.setDefaultTimeout(10000);
  f.env.WHATSAPP_ADAPTERS={
    async check(){return {id:settings.phoneNumberId,verified_name:'Synthetischer Betrieb',display_phone_number:'+1 555 0000000'};},
    async uploadMedia(config,form){assert.equal(form.get('file').name,'Auftrag.pdf');return {id:'543210'};},
    async sendReply(config,payload){sends.push({config,payload});return {messages:[{id:payload.type==='text'?providerMessageId:providerMessageId+'.file'}]};}
  };
  await page.goto(origin+'/');
  const setup=await page.evaluate(async settings=>{
    const post=(path,body)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const saved=await post('/api/whatsapp/settings',settings),checked=await post('/api/whatsapp/check',{});
    return {saved:saved.status,checked:checked.status};
  },settings);
  assert.deepEqual(setup,{saved:200,checked:200});
  const incoming=await signedWebhook(f.env,{contacts:[{wa_id:sender,profile:{name:'Synthetischer Kunde'}}],messages:[{from:sender,id:'wamid.synthetic.browser.incoming.'+viewport.width,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:'Hallo, ist eine Innenreinigung möglich?'}}]});
  assert.equal(incoming.received,1);

  const order=await f.seedOrder();
  assert.equal(await portalNotice(f.env,order.id,'Frage aus dem Kundenpanel'),true);
  await page.goto(origin+'/#inbox');
  const inbox=page.locator('#unified-inbox-root');
  await inbox.getByRole('heading',{level:1,name:'Nachrichten'}).waitFor();
  const panelThread=inbox.locator('.unified-inbox-item[href^="#chat="]'),waThread=inbox.locator('.unified-inbox-item[href^="#whatsapp="]');
  await panelThread.waitFor();await waThread.waitFor();
  await panelThread.click();await inbox.locator('.chat-msg.theirs',{hasText:'Frage aus dem Kundenpanel'}).waitFor();
  if(viewport.width>=1024)assert.ok(await page.locator('.workspace').evaluate(el=>el.scrollHeight<=el.clientHeight+1),'open conversation: only the list and the messages scroll');
  assert.equal(await inbox.locator('.chat-composer [data-ai-suggest]:visible').count(),1);
  if(await page.evaluate(()=>innerWidth>=1024))assert.equal(await inbox.getByRole('link',{name:'Zurück zu Nachrichten'}).count(),0);
  async function checkComposer(){
    const row=inbox.locator('.unified-inputrow:visible');
    assert.ok(await row.evaluate(el=>{const parent=el.getBoundingClientRect();return [...el.children].filter(c=>c.getBoundingClientRect().width).every(c=>{const r=c.getBoundingClientRect();return r.left>=parent.left-1&&r.right<=parent.right+1&&r.bottom<=parent.bottom+1;});}));
    assert.ok(await row.evaluate(el=>{const mid=s=>{const r=el.querySelector(s).getBoundingClientRect();return r.top+r.height/2;};return Math.abs(mid('.chat-attach')-mid('.chat-send'))<=3;}),'Anhang und Senden liegen auf einer Höhe');
    const tools=inbox.locator('.unified-chat-tools:visible');
    assert.ok(await tools.evaluate(el=>{const buttons=[...el.querySelectorAll('button,summary')].filter(e=>e.getBoundingClientRect().width);return buttons.length===3&&getComputedStyle(el).columnGap==='8px'&&buttons.every(b=>b.textContent.trim()||b.getAttribute('aria-label'))&&Math.max(...buttons.map(b=>b.getBoundingClientRect().top))-Math.min(...buttons.map(b=>b.getBoundingClientRect().top))<=8;}));
  }
  await checkComposer();
  await inbox.locator('.chat-composer textarea').fill('Antwort im Kundenpanel');
  await inbox.getByRole('button',{name:'Senden',exact:true}).click();
  await inbox.locator('.chat-msg.mine .chat-delivery',{hasText:'Im Kundenbereich gespeichert'}).waitFor();
  assert.equal(sends.length,0);
  if(!(await waThread.isVisible())){await inbox.getByRole('link',{name:'Zurück zu Nachrichten'}).click();await waThread.waitFor();}
  await waThread.click();
  await inbox.locator('.unified-inbox-item[href^="#whatsapp="]').waitFor({state:'attached'});
  const textarea=page.locator('#whatsapp-reply-form textarea'),sendButton=page.locator('[data-wa-reply-send]');
  await textarea.waitFor({state:'visible'});
  await checkComposer();
  assert.equal(await textarea.getAttribute('maxlength'),'4096');assert.equal(await textarea.evaluate(element=>element.readOnly),false);
  assert.equal(await sendButton.getAttribute('type'),'button');
  assert.match(await page.locator('.wa-head').textContent(),/\+491700000000/);
  assert.equal(await page.locator('#whatsapp-reply-form [name=recipient]').count(),0);
  const first='Guten Tag, eine Innenreinigung ist möglich.';
  await textarea.fill(first);await textarea.press('End');await textarea.press('Enter');
  assert.equal(await textarea.inputValue(),first+'\n','Enter inserts a newline');assert.equal(sends.length,0,'Enter never sends a message');
  const body=first+'\nWelche Fahrzeuggröße hat Ihr Auto?';await textarea.fill(body);
  const selection=[5,12];
  await textarea.evaluate((input,[start,end])=>{input.focus();input.setSelectionRange(start,end);},selection);
  const followUp='Zusatzfrage vom selben WhatsApp-Kontakt';
  const arrived=await signedWebhook(f.env,{contacts:[{wa_id:sender,profile:{name:'Synthetischer Kunde'}}],messages:[{from:sender,id:'wamid.synthetic.browser.followup.'+viewport.width,timestamp:String(Math.floor(Date.now()/1000)),type:'text',text:{body:followUp}}]});
  assert.equal(arrived.received,1);
  await inbox.locator('.whatsapp-message',{hasText:followUp}).waitFor({timeout:20000});
  assert.equal(await textarea.inputValue(),body,'a new incoming WhatsApp preserves the draft');
  assert.deepEqual(await textarea.evaluate(input=>[input===document.activeElement,input.selectionStart,input.selectionEnd]),[true,...selection]);
  assert.equal(sends.length,0);
  await assertReplyLayout(page,viewport);

  const [sent]=await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname==='/api/whatsapp/reply'&&response.request().method()==='POST'),sendButton.click()]);
  assert.equal(sent.status(),200);await page.locator('.whatsapp-message-outgoing [data-wa-delivery="accepted"]').waitFor();
  await page.locator('#whatsapp-root[aria-busy]').waitFor({state:'detached'});
  assert.equal(sends.length,1);assert.equal(sends[0].config.phoneNumberId,settings.phoneNumberId);
  assert.deepEqual(sends[0].payload,{messaging_product:'whatsapp',recipient_type:'individual',to:'+'+sender,type:'text',text:{preview_url:false,body}});
  assert.equal(await page.locator('.whatsapp-message-outgoing>div').textContent(),body);
  assert.equal(await page.locator('.whatsapp-message-outgoing [data-wa-delivery]').textContent(),'Von Meta angenommen');
  assert.equal(await textarea.inputValue(),'','accepted ledger entry clears the sent draft');

  await signedWebhook(f.env,{statuses:[{id:providerMessageId,recipient_id:sender,status:'delivered',timestamp:String(Math.floor(Date.now()/1000))}]});
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await inbox.locator('.whatsapp-message-outgoing [data-wa-delivery="delivered"]').waitFor({timeout:20000});
  assert.equal(await page.locator('.whatsapp-message-outgoing [data-wa-delivery]').textContent(),'Zugestellt');
  assert.equal(await page.locator('.whatsapp-message-outgoing [data-wa-delivery="accepted"]').count(),0);
  assert.equal(sends.length,1,'refresh and status updates never resend');
  await assertReplyLayout(page,viewport);await f.screenshot('whatsapp-direct-reply-'+viewport.width);
  assert.equal(f.requests.filter(request=>request.path==='/api/whatsapp/reply'&&request.method==='POST').length,1);
  const pdf=await PDFDocument.create();pdf.addPage([180,240]);
  const bytes=Buffer.from(await pdf.save());
  const [chooser]=await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#whatsapp-reply-form label.chat-attach').click()
  ]);
  await chooser.setFiles({name:'Auftrag.pdf',mimeType:'application/octet-stream',buffer:bytes});
  await page.locator('[data-wa-file-chip]').waitFor({state:'visible'});
  assert.equal(await sendButton.isEnabled(),true,'an attachment can be sent without text');
  const [uploaded]=await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname==='/api/whatsapp/reply'),sendButton.click()]);
  assert.equal(uploaded.status(),200);
  await page.getByRole('button',{name:'Auftrag.pdf'}).click();
  const preview=page.getByRole('dialog',{name:'Dokumentvorschau'});
  await preview.locator('canvas').waitFor();
  const link=preview.getByRole('link',{name:'Original herunterladen'});
  const stored=await link.evaluate(async element=>{
    const response=await fetch(element.href,{credentials:'same-origin'});
    return {status:response.status,bytes:Array.from(new Uint8Array(await response.arrayBuffer()))};
  });
  assert.equal(stored.status,200);assert.deepEqual(Buffer.from(stored.bytes),bytes);
  assert.equal(sends.length,2);assert.deepEqual(sends[1].payload.document,{id:'543210',filename:'Auftrag.pdf'});
  assert.equal(f.requests.some(request=>request.status>=400),false);assert.deepEqual(f.errors,[]);
}
