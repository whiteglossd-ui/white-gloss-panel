// Genuine Linux GitHub CI only: two browser personas, one isolated real application.
// All customers, requests, files and provider responses below are synthetic fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin,owner,customer} from './harness.mjs';
import {digest} from '../server/auth.mjs';
import {chatNotificationsSettled} from '../server/chat.mjs';
import {protect,setting} from '../src/worker.mjs';

const ownerRoot='[data-order-communication-conversation]',customerRoot='#portal-chat';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
const scenarios=[...([320,390,768,1024,1440].map(width=>({browserName:'chromium',width}))),{browserName:'firefox',width:390},{browserName:'webkit',width:390}];
const countMessages=async f=>(await f.env.DB.prepare('SELECT COUNT(*) AS n FROM chat_messages').first()).n;
const threadFor=async(f,id)=>f.env.DB.prepare('SELECT * FROM chat_threads WHERE order_id=?').bind(id).first();

async function session(env,email){
  const raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();
  return raw;
}

// The shared fixture deliberately pins the owner identity. A second isolated context
// routes to the same application using its own real, customer-scoped session instead.
async function customerBrowser(t,f,{viewport}){
  const origin=f.origin,nativeHttps=f.transport==='native-https';
  const context=await f.context.browser().newContext({viewport,serviceWorkers:'block',reducedMotion:'reduce',...(nativeHttps?{ignoreHTTPSErrors:true}:{})});
  const raw=await session(f.env,customer),pollWaiters=new Set(),control={
    loseNextMessageResponse:false,holdChatPolls:false,
    resumeChatPolls(){control.holdChatPolls=false;for(const resume of pollWaiters)resume();pollWaiters.clear();}
  };
  await context.addCookies([{name:'__Host-wg-session',value:raw,url:origin,secure:true,httpOnly:true,sameSite:'Lax'}]);
  t.after(async()=>{control.resumeChatPolls();await context.close();});
  await context.route('**/*',async route=>{
    const browserRequest=route.request(),url=new URL(browserRequest.url());
    if(url.origin!==origin){f.errors.push('Unexpected external customer browser request: '+url.origin);await route.abort();return;}
    try{
      if(nativeHttps&&browserRequest.method()==='POST'&&url.pathname.endsWith('/file')){
        // WebKit's Blob upload travels unchanged through the existing genuine CI TLS
        // listener; never replace the file bytes or relax the application's checks.
        const received=page.waitForResponse(r=>r.request()===browserRequest);
        await route.continue();const response=await received;
        const length=await browserRequest.headerValue('content-length');
        f.requests.push({path:url.pathname,method:'POST',status:response.status(),persona:'customer',bodyBytes:length===null?null:Number(length),nativeHttps:true});
        return;
      }
      const waitForChatPoll=async()=>{if(control.holdChatPolls&&browserRequest.method()==='GET'&&/^\/api\/kundenchat\/[^/]+$/.test(url.pathname))await new Promise(resolve=>pollWaiters.add(resolve));};
      // Isolate the explicit retry from the separate automatic clientId reconciliation:
      // held requests reach the real app unchanged as soon as the retry is confirmed.
      await waitForChatPoll();
      const headers=new Headers(await browserRequest.allHeaders());headers.set('cookie','__Host-wg-session='+raw);
      if(!['GET','HEAD'].includes(browserRequest.method()))headers.set('origin',origin);
      if(url.searchParams.has('wait'))url.searchParams.set('wait','0');
      const requestBody=browserRequest.postDataBuffer();
      const response=await f.app.fetch(new Request(url,{method:browserRequest.method(),headers,body:requestBody??undefined}));
      const lose=control.loseNextMessageResponse&&url.pathname.endsWith('/message')&&browserRequest.method()==='POST'&&response.status===200;
      f.requests.push({path:url.pathname,method:browserRequest.method(),status:response.status,persona:'customer',responseLost:lose,bodyBytes:requestBody?.length??0});
      if(lose){control.loseNextMessageResponse=false;await response.arrayBuffer();await route.abort('timedout');return;}
      const body=Buffer.from(await response.arrayBuffer());
      await waitForChatPoll(); // Also hold a poll that was already in flight when the test paused it.
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body});
    }catch(error){f.errors.push(String(error));await route.abort().catch(()=>{});}
  });
  const page=await context.newPage();page.on('pageerror',error=>f.errors.push(String(error)));
  return {page,control};
}

async function inquiry(f,overrides={}){
  return f.seedOrder({status:'Preise prüfen',assessment:null,offer:null,acceptance:null,appointment:null,
    source:{name:'Synthetische Rundum-Anfrage',email:customer,vehicle:'Testmarke Testmodell',package:'rundum-service',requestKind:'rundum-service',requestedServices:['Fahrzeugaufbereitung','Smart Repair','Felgenreparatur'],pickupRequested:true,note:'TEST · Kratzer und Pflege gemeinsam abstimmen.'},...overrides});
}

async function send(page,root,text,{double=false}={}){
  await page.locator(root+' textarea').fill(text);
  const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/message')&&r.request().method()==='POST'&&r.status()===200);
  if(double)await page.locator(root+' .chat-send').evaluate(button=>{button.click();button.click();});
  else await page.locator(root+' .chat-send').click();
  await response;
  await page.locator(root+' .chat-msg.mine:not(.local) .chat-text').filter({hasText:text}).waitFor();
}

async function dismissNavigation(page,action){
  const dialogPromise=page.waitForEvent('dialog');
  const click=action();
  const dialog=await dialogPromise;assert.equal(dialog.type(),'confirm');assert.match(dialog.message(),/ungesendet|ungespeichert|ausstehend/i);
  await dialog.dismiss();await click;
}

async function geometry(page,root){
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
  const sendButton=page.locator(root+' .chat-send');
  await sendButton.evaluate(button=>button.scrollIntoView({block:'center',behavior:'instant'}));
  // Firefox reports transformed viewport coordinates as floats, even for an exact CSS pixel size.
  const box=await sendButton.boundingBox(),layout=await sendButton.evaluate(button=>[button.offsetWidth,button.offsetHeight]);
  assert.ok(layout.every(size=>size>=44)&&box&&box.width>=44-0.001&&box.height>=44-0.001,'send remains a 44px touch target ('+root+' '+JSON.stringify(box)+')');
  assert.ok(await sendButton.evaluate(button=>{const r=button.getBoundingClientRect();return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'send is not hidden by fixed navigation');
  assert.ok(await page.locator(root+' textarea').evaluate(node=>parseFloat(getComputedStyle(node).fontSize)>=16),'mobile input does not trigger small-font zoom');
}

async function capture(f,page,{browserName,width,role}){
  await mkdir('test-results',{recursive:true});
  const card=role==='owner'?'[data-order-communication]':'.portal-chatcard';
  await page.evaluate(()=>document.fonts.ready);
  await page.locator(card+' .chat').evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
  await page.locator(card+' .chat-scroll').evaluate(node=>{node.scrollTop=node.scrollHeight;});
  await page.screenshot({path:`test-results/COMM001-${browserName}-${width}-${role}.png`,fullPage:true});
  await page.locator(card+' .chat-scroll').evaluate(node=>{node.scrollTop=0;});
  await page.screenshot({path:`test-results/COMM001-${browserName}-${width}-${role}-chat-start.png`,fullPage:true});
  if(browserName==='chromium'&&[320,1440].includes(width)){
    await page.locator(card).evaluate(node=>{
      // Desktop owner pages scroll inside .workspace; mobile and customer pages
      // scroll the document. Use the actual scroll container, keeping sticky headers.
      for(let parent=node.parentElement;parent&&parent!==document.scrollingElement;parent=parent.parentElement){
        if(/auto|scroll/.test(getComputedStyle(parent).overflowY)&&parent.scrollHeight>parent.clientHeight){
          parent.scrollTo({top:Math.max(0,parent.scrollTop+node.getBoundingClientRect().top-parent.getBoundingClientRect().top-90),left:0,behavior:'instant'});return;
        }
      }
      window.scrollTo({top:Math.max(0,scrollY+node.getBoundingClientRect().top-90),left:0,behavior:'instant'});
    });
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const heading=await page.locator(card+' h2,'+card+' h3').first().boundingBox();
    assert.ok(heading&&heading.y>=0&&heading.y+heading.height<900,'review image includes the full communication heading');
    const bytes=await page.screenshot({path:`test-results/review-communication-${role}-${width}.jpg`,type:'jpeg',quality:65,fullPage:false});
    assert.ok(bytes.length<=300000,'review image stays within the fixed export limit');
  }
}

for(const scenario of scenarios)test(`COMM001 request conversation before offer ${scenario.browserName} ${scenario.width}`,async t=>{
  const viewport={width:scenario.width,height:900},nativeHttps=scenario.browserName==='webkit';
  const f=await browserFixture(t,{viewport,browserName:scenario.browserName,...(nativeHttps?{identity:null,httpsTransport:true}:{})}),ownerPage=f.page,origin=f.origin;
  if(nativeHttps){
    const raw=await session(f.env,owner);
    await f.context.addCookies([{name:'__Host-wg-session',value:raw,url:origin,secure:true,httpOnly:true,sameSite:'Lax'}]);
    await ownerPage.route('**/api/chats/t/**',route=>{const url=new URL(route.request().url());if(url.searchParams.has('wait'))url.searchParams.set('wait','0');return route.continue({url:url.href});});
  }
  const order=await inquiry(f),second=await inquiry(f,{source:{name:'Zweite synthetische Anfrage',email:customer,vehicle:'ZWEITES EIGENES FAHRZEUG'}});
  const foreign=await inquiry(f,{source:{name:'FREMDER PRIVATER KUNDE',email:'foreign@example.invalid',vehicle:'FREMDES PRIVATES FAHRZEUG'}});
  const {page:customerPage,control}=await customerBrowser(t,f,{viewport});

  await ownerPage.bringToFront();
  const ownerSummary=ownerPage.waitForResponse(r=>new URL(r.url()).pathname===`/api/chats/order/${order.id}/summary`&&r.status()===200);
  await ownerPage.goto(origin+'/#auftrag='+order.id);await ownerSummary;
  await ownerPage.locator('[data-order-communication-open]').waitFor();
  assert.equal(await threadFor(f,order.id),null,'opening the request summary creates no chat');
  assert.ok(await ownerPage.evaluate(()=>Boolean(document.querySelector('.order-next').compareDocumentPosition(document.querySelector('[data-order-communication]'))&Node.DOCUMENT_POSITION_FOLLOWING)),'der nächste Schritt steht vor dem Kundenchat');
  await customerPage.bringToFront();
  const portalSummary=customerPage.waitForResponse(r=>new URL(r.url()).pathname===`/api/portal/o/${order.id}/chat-summary`&&r.status()===200);
  await customerPage.goto(origin+'/kunde#'+order.id);await portalSummary;
  assert.equal(await customerPage.locator('[data-act="chat"]').count(),1,'one unambiguous customer chat action');
  assert.equal(await threadFor(f,order.id),null,'customer summary creates no chat either');
  assert.ok(!(await customerPage.locator('body').textContent()).includes('FREMDER PRIVATER'),'other customers remain absent');
  assert.ok(await customerPage.evaluate(()=>Boolean(document.querySelector('[data-portal-panel="profil"]').contains(document.querySelector('.portal-chatcard')))),'communication is in the dedicated message tab');

  await customerPage.locator('[data-portal-tab="profil"]').click();await customerPage.locator('[data-act="chat"]').click();await customerPage.locator(customerRoot+' textarea').waitFor();
  await send(customerPage,customerRoot,'TEST · Können wir den Kratzer zusammen mit der Aufbereitung besprechen?');
  const beforeOwner=await threadFor(f,order.id);assert.equal(beforeOwner.owner_read_id,0);
  await ownerPage.bringToFront();
  const updatedSummary=ownerPage.waitForResponse(r=>new URL(r.url()).pathname===`/api/chats/order/${order.id}/summary`&&r.status()===200);
  await ownerPage.reload();await updatedSummary;
  await ownerPage.locator('[data-order-communication-unread]:not([hidden])').waitFor();
  assert.match(await ownerPage.locator('[data-order-communication-summary]').textContent(),/Kratzer/);
  assert.equal((await threadFor(f,order.id)).owner_read_id,0,'summary must not acknowledge the customer message');

  await ownerPage.locator('[data-order-communication-open]').focus();await ownerPage.keyboard.press('Enter');await ownerPage.locator(ownerRoot+' textarea').waitFor();
  await ownerPage.locator('[data-order-communication-template="photos"]').click();
  const draft=await ownerPage.locator(ownerRoot+' textarea').inputValue();assert.match(draft,/Fotos/);assert.ok(draft.includes(order.wg));
  assert.equal(await countMessages(f),1,'a template prepares a draft and never sends it');
  await dismissNavigation(ownerPage,()=>ownerPage.locator('[data-click="back"]').click());
  assert.equal(new URL(ownerPage.url()).hash,'#auftrag='+order.id);assert.equal(await ownerPage.locator(ownerRoot+' textarea').inputValue(),draft,'cancelling navigation keeps the complete owner draft');

  // Keep the customer on a closed summary while the owner replies; summaries must
  // show an unread answer without silently advancing the customer's read receipt.
  await customerPage.bringToFront();
  const closedSummary=customerPage.waitForResponse(r=>new URL(r.url()).pathname===`/api/portal/o/${order.id}/chat-summary`&&r.status()===200);
  await customerPage.reload();await closedSummary;
  const customerRead=(await threadFor(f,order.id)).customer_read_id;
  await ownerPage.bringToFront();
  await send(ownerPage,ownerRoot,'TEST · Ja, bitte ergänze ein Foto. Umfang und Preis stimmen wir vorher ab.',{double:true});
  assert.equal(await countMessages(f),2,'double click creates one owner answer');
  await customerPage.bringToFront();
  const unreadSummary=customerPage.waitForResponse(r=>new URL(r.url()).pathname===`/api/portal/o/${order.id}/chat-summary`&&r.status()===200);
  await customerPage.reload();await unreadSummary;await customerPage.locator('[data-portal-tab="profil"]').click();await customerPage.locator('[data-chat-unread]:not([hidden])').waitFor();
  assert.equal((await threadFor(f,order.id)).customer_read_id,customerRead,'customer summary must not acknowledge the owner answer');
  await customerPage.locator('[data-act="chat"]').click();await customerPage.locator(customerRoot+' .chat-msg.theirs .chat-text').filter({hasText:'Umfang und Preis'}).waitFor();

  await customerPage.locator(customerRoot+' textarea').fill('TEST · Ungesendeter Entwurf bleibt bei dieser Anfrage.');
  await dismissNavigation(customerPage,()=>customerPage.locator('[data-order="'+second.id+'"]').click());
  assert.equal(new URL(customerPage.url()).hash,'#'+order.id);
  assert.match(await customerPage.locator(customerRoot+' textarea').inputValue(),/Ungesendeter Entwurf/);
  await customerPage.locator(customerRoot+' textarea').fill('');
  const chooser=customerPage.waitForEvent('filechooser');await customerPage.locator('[data-act="photo"]').click();
  await (await chooser).setFiles({name:'synthetischer-kratzer.png',mimeType:'image/png',buffer:png});
  await customerPage.locator(customerRoot+' .chat-pending .chat-chip').waitFor();
  await customerPage.locator(customerRoot+' textarea').fill('TEST · Das Foto gehört genau zu dieser Anfrage.');
  control.holdChatPolls=true;
  try{
    control.loseNextMessageResponse=true;await customerPage.locator(customerRoot+' .chat-send').click();
    await customerPage.locator(customerRoot+' [data-retry]').waitFor();
    if(await countMessages(f)!==3)t.diagnostic('Synthetic chat transport failure '+JSON.stringify({browser:scenario.browserName,error:await customerPage.locator(customerRoot+' .chat-error').textContent(),requests:f.requests.filter(r=>r.persona==='customer'&&r.method==='POST'&&/\/(file|message)$/.test(r.path)).map(r=>({kind:r.path.endsWith('/file')?'file':'message',status:r.status,bodyBytes:r.bodyBytes,responseLost:r.responseLost}))}));
    assert.equal(await countMessages(f),3,'response timeout may follow a successful durable save');
    await dismissNavigation(customerPage,()=>customerPage.locator('[data-order="'+second.id+'"]').click());
    await customerPage.locator(customerRoot+' [data-retry]').click();
    await customerPage.locator(customerRoot+' .chat-msg.mine:not(.local) .chat-text').filter({hasText:'Foto gehört genau'}).waitFor();
    assert.equal(await customerPage.locator(customerRoot+' [data-retry]').count(),0);
    assert.equal(await customerPage.locator(customerRoot+' .chat-text').filter({hasText:'Foto gehört genau'}).count(),1,'retry leaves one visible message');
    assert.equal(await countMessages(f),3,'retry after a lost response does not duplicate the message');
  }finally{control.resumeChatPolls();}
  const stored=await f.env.DB.prepare('SELECT a.order_id,c.message_id,a.mime,a.size FROM chat_attachments c JOIN assets a ON a.id=c.asset_id').all();
  assert.equal(stored.results.length,1);assert.equal(stored.results[0].order_id,order.id);assert.ok(stored.results[0].message_id>0);assert.equal(stored.results[0].mime,'image/jpeg');assert.ok(stored.results[0].size>50,'the actual application stored a non-empty checked photo');
  await ownerPage.bringToFront();
  await ownerPage.locator(ownerRoot+' .chat-msg.theirs .chat-text').filter({hasText:'Foto gehört genau'}).waitFor();
  const fileURL=await customerPage.locator(customerRoot+' button.chat-image').getAttribute('data-full');
  assert.equal(await customerPage.evaluate(async path=>(await fetch(path)).status,fileURL),200,'own sent photo is readable');
  const stranger=await session(f.env,'foreign@example.invalid');
  assert.equal((await f.app.fetch(new Request(origin+fileURL,{headers:{cookie:'__Host-wg-session='+stranger}}))).status,403,'another customer cannot read the private chat photo');
  assert.equal((await f.app.fetch(new Request(origin+fileURL))).status,401,'private photo requires authentication');
  assert.equal(await customerPage.evaluate(async id=>(await fetch('/api/portal/o/'+id+'/chat-summary')).status,foreign.id),403,'foreign request summary is also protected');
  assert.equal(await threadFor(f,second.id),null,'cancelled navigation never creates another request chat');

  await geometry(ownerPage,ownerRoot);await capture(f,ownerPage,{...scenario,role:'owner'});
  await customerPage.bringToFront();await geometry(customerPage,customerRoot);await capture(f,customerPage,{...scenario,role:'customer'});
  await customerPage.locator('[data-order="'+second.id+'"]').click();await customerPage.locator('[data-portal-tab="profil"]').click();await customerPage.locator('[data-act="chat"]').click();
  await customerPage.locator(customerRoot+' textarea').waitFor();assert.ok(!(await customerPage.locator(customerRoot).textContent()).includes('Foto gehört genau'),'new request never displays the previous conversation');
  assert.deepEqual(f.errors,[]);
});

for(const state of ['accepted','failed'])test(`COMM002 first owner answer shows provider ${state} without claiming delivery`,async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:900}}),{page}=f,order=await inquiry(f),mails=[];
  await setting(f.env,'resendKey',await protect(f.env,'re_synthetic_communication'));await setting(f.env,'emailVerified',true);await setting(f.env,'sendApproved',true);await setting(f.env,'sender','White Gloss <buchung@example.invalid>');
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(options.body);assert.deepEqual(body.to,[customer]);mails.push(body);
    return state==='accepted'?new Response(JSON.stringify({id:'synthetic-communication-notice'})):new Response(JSON.stringify({message:'Synthetic provider rejection'}),{status:422});
  });
  await page.goto(origin+'/#auftrag='+order.id);await page.locator('[data-order-communication-open]').click();await page.locator(ownerRoot+' textarea').waitFor();
  assert.equal((await threadFor(f,order.id)).token_hash,null,'opening the owner view alone issues no customer link');
  await send(page,ownerRoot,'TEST · Erste Antwort direkt aus der Anfrage.');await chatNotificationsSettled();
  assert.equal(await countMessages(f),1);assert.equal(mails.length,1,'one combined notification attempt');assert.ok((await threadFor(f,order.id)).token_hash,'first reply establishes the existing secure customer route');
  await page.locator(`[data-order-communication-notification][data-state="${state}"]`).waitFor();
  const message=await page.locator('[data-order-communication-notification]').textContent();
  if(state==='accepted')assert.match(message,/Versanddienst angenommen; Zustellung noch nicht bestätigt/);
  else assert.match(message,/gespeichert.*fehlgeschlagen.*erneut/);
  assert.match(mails[0].text,/\/auth\/customer/);assert.doesNotMatch(mails[0].text,/\bPIN\b/);
  assert.deepEqual(f.errors,[]);
});
