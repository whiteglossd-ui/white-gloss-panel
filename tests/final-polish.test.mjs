import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting,settings} from '../src/worker.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {autoLinkBankDocumentsDetailed} from '../server/bank-accounting.mjs';
import {taxLabel} from '../public/tax-profile.js';
import {combineInboxData,renderUnifiedInboxList} from '../public/unified-inbox.js';
import {mountRequestReview} from '../public/request-review.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',iban='DE89370400440532013000';

async function appFixture(t){
  const files=new Map();
  const env={
    PANEL_ORIGIN:origin,
    OWNER_EMAIL_SHA256:digest(owner),
    CONFIG_KEY:Buffer.alloc(32,17).toString('base64'),
    DB:new PanelDatabase(':memory:'),
    BUCKET:{
      async put(id,body,options){files.set(id,{body:new Uint8Array(body),httpMetadata:options?.httpMetadata??{}});},
      async get(id){return files.get(id)??null;},
      async delete(id){files.delete(id);}
    },
    ASSETS:{fetch:async()=>new Response('asset')}
  };
  t.after(()=>env.DB.close());
  const app=await createApplication(env),org=randomUUID(),raw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  for(const [k,v] of Object.entries({qontoLogin:'test-login',qontoKey:await protect(env,'test-secret'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban,name:'Hauptkonto',main:true}]}))await setting(env,k,v);
  const call=(path,body)=>app.fetch(new Request(origin+path,{
    method:body===undefined?'GET':'POST',
    headers:{origin,cookie:'__Host-wg-session='+raw,...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)
  }));
  return {env,call,org};
}

test('auto-linked bank receipt can be cleanly undone append-only via /api/accounting/bank/undo',async t=>{
  const f=await appFixture(t),db=f.env.DB.sql,when='2026-11-10T10:00:00Z';
  const rev=Number(db.prepare(
    "INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,'completed','debit',4990,'EUR','Koch Chemie GmbH','RE-9001',?,?,'{}',?)"
  ).run(f.org,iban,randomUUID(),randomUUID(),when,when,when).lastInsertRowid);
  const docId=randomUUID();
  db.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').run(docId,'KochChemie-RE-9001.pdf','application/pdf','hash-9001',1024,when,'PANEL');
  db.prepare("INSERT INTO accounting_ai_reviews(document_id,status,result_json,attempted_at) VALUES(?,'READY',?,?)").run(
    docId,JSON.stringify({kind:'invoice',confidence:0.97,amountMinor:4990,documentDate:'2026-11-10',partner:'Koch Chemie GmbH',invoiceNumber:'RE-9001',currency:'EUR',payment:'transfer'}),when
  );
  const result=await autoLinkBankDocumentsDetailed(f.env,await settings(f.env));
  assert.equal(result.count,1);
  assert.equal(result.linked.length,1);
  assert.equal(result.linked[0].revisionId,rev);
  assert.equal(result.linked[0].documentId,docId);
  const undo=await f.call('/api/accounting/bank/undo',{revisionId:rev,documentId:docId});
  assert.equal(undo.status,200);
  const undoBody=await undo.json();
  assert.equal(undoBody.undone,1);
  const latest=db.prepare('SELECT version,category,document_id,actor FROM accounting_bank_classifications WHERE bank_revision_id=? ORDER BY version DESC LIMIT 1').get(rev);
  assert.equal(latest.version,2);
  assert.equal(latest.category,'UNCLEAR');
  assert.equal(latest.document_id,null);
  assert.equal(latest.actor,'owner');
  const evt=db.prepare("SELECT COUNT(*) n FROM accounting_bank_events WHERE bank_revision_id=? AND action='AUTO_MATCH_UNDONE'").get(rev);
  assert.equal(evt.n,1);
  const repeat=await f.call('/api/accounting/bank/undo',{revisionId:rev,documentId:docId});
  assert.equal(repeat.status,409);
});

test('mailbox supports unread sort and suppresses intake CTA on automated noreply emails',async t=>{
  const f=await appFixture(t);
  const makeMail=(from,subject,date)=>Buffer.from(
    `From: ${from}\r\nTo: ${owner}\r\nSubject: ${subject}\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nDate: ${date}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHallo, ich möchte ein Angebot anfragen.\r\n`
  );
  const readMsg=await ingestMessage(f.env,makeMail('Kunde Alt <alt@example.invalid>','Anfrage Politur','Sat, 17 Oct 2026 12:00:00 +0200'),{folder:'INBOX',uid:1,uidValidity:'v1'});
  const unreadMsg=await ingestMessage(f.env,makeMail('Kunde Neu <neu@example.invalid>','Anfrage Innenraum','Sat, 17 Oct 2026 09:00:00 +0200'),{folder:'INBOX',uid:2,uidValidity:'v1'});
  const noreplyMsg=await ingestMessage(f.env,makeMail('System <no-reply@dienst.example.invalid>','Anfrage Bestätigung automatisch','Sat, 17 Oct 2026 11:00:00 +0200'),{folder:'INBOX',uid:3,uidValidity:'v1'});
  assert.equal((await f.call('/api/mailbox/state',{messageId:readMsg.id,read:true})).status,200);
  assert.equal((await f.call('/api/mailbox/state',{messageId:noreplyMsg.id,read:true})).status,200);
  const sorted=await (await f.call('/api/mailbox?folder=INBOX&sort=unread')).json();
  assert.equal(sorted.messages[0].id,unreadMsg.id,'unread email should come first when sort=unread');
  const noreplyDetail=await (await f.call('/api/mailbox/message/'+noreplyMsg.id)).json();
  assert.equal(noreplyDetail.intake,null,'noreply email must not offer unverbindliche Anfrage anlegen');
  const customerDetail=await (await f.call('/api/mailbox/message/'+unreadMsg.id)).json();
  assert.deepEqual(customerDetail.intake,{orderId:null,wg:null,archived:false},'real inbound inquiry should offer intake creation');
});

test('unified inbox filters WhatsApp and Kundenportal channels cleanly',()=>{
  const items=combineInboxData({
    chats:{threads:[{id:'00000000-0000-4000-8000-000000000005',name:'Portal Kunde',wg:'WG-55',vehicle:'BMW M3',last:{text:'Hallo im Portal'},lastAt:'2026-11-10T12:00:00Z',unread:0}]},
    whatsapp:{conversations:[{conversationKey:'491701234567',senderPhone:'+491701234567',profileName:'WA Kunde',lastBody:'Hallo per WhatsApp',lastAt:'2026-11-10T13:00:00Z',unread:1}]}
  });
  const waOnly=renderUnifiedInboxList(items,{filter:'whatsapp'});
  assert.match(waOnly,/WA Kunde/);
  assert.doesNotMatch(waOnly,/Portal Kunde/);
  const portalOnly=renderUnifiedInboxList(items,{filter:'portal'});
  assert.match(portalOnly,/Portal Kunde/);
  assert.doesNotMatch(portalOnly,/WA Kunde/);
});

test('Anfrage öffnen schickt nichts an eine KI; erst der Klick startet die Prüfung (Gesamtauftrag vom 26.12.2026)',async t=>{
  const dom=new JSDOM('<section id="r"><div data-review-output></div><details data-review-ki hidden><summary>KI</summary><form hidden><p data-review-provider></p><button type="submit">Jetzt an die KI geben und prüfen</button></form></details><p role="status"></p></section>');
  t.after(()=>dom.window.close());
  const root=dom.window.document.getElementById('r'),calls=[];
  await mountRequestReview(root,{order:{id:'ord-1'},synthetic:false,api:async(path,payload)=>{
    calls.push({path,payload});
    if(!payload)return {checklist:{missing:[],photoCount:2},photos:['a/1'],catalog:[],provider:{id:'gemini',revision:'v2',label:'Google / Gemini',ready:true,photoLimits:{maxPhotos:4,maxBytesPerPhoto:1000000,maxTotalBytes:4000000}}};
    return {review:{photosAnalyzed:2,reason:'Kurz und knapp auf Deutsch.',draft:'Hallo, wir haben alles erhalten.',createdAt:'2026-12-05T09:00:00Z'}};
  }});
  assert.equal(calls.length,1,'beim Öffnen wird nur gelesen');assert.equal(calls[0].payload,undefined);
  assert.equal(root.querySelector('[data-review-ki]').hidden,false,'die Prüfung wird angeboten');
  root.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].payload,{confirmed:true,provider:'gemini',revision:'v2'});
  assert.match(root.querySelector('[data-review-output]').textContent,/Kurz und knapp auf Deutsch/);
});

test('tax profile localizes every raw backend enum cleanly to German',()=>{
  assert.equal(taxLabel('legalForm','SOLE_PROPRIETOR'),'Einzelunternehmen');
  assert.equal(taxLabel('profitMethod','CASH_BASIS'),'Einnahmenüberschussrechnung (EÜR)');
  assert.equal(taxLabel('vatRegime','REGULAR'),'Regelbesteuerung');
  assert.equal(taxLabel('vatTiming','CASH'),'Ist-Versteuerung');
  assert.equal(taxLabel('vatPeriod','QUARTERLY'),'Vierteljährlich');
  assert.equal(taxLabel('vatTimingEvidence','OFFICIAL_EVIDENCE_VERIFIED'),'Amtlicher Nachweis geprüft');
});

test('Resend 403 on portal invite returns deliveryWarning without throwing HTTP 403',async t=>{
  const f=await appFixture(t),at=new Date().toISOString(),orderId=randomUUID();
  await setting(f.env,'resendKey',await protect(f.env,'re_test_key'));
  await setting(f.env,'sender','White Gloss <anfrage@white-gloss.de>');
  await setting(f.env,'emailVerified',true);
  await setting(f.env,'sendApproved',true);
  const order={id:orderId,wg:'WG-403',version:1,status:'Angebot offen',source:{name:'Max Mustermann',email:'max@example.invalid',vehicle:'Audi RS6'},offer:{totalCents:25000,services:'Politur',expiresAt:new Date(Date.now()+86400000).toISOString()},notes:[],payments:[]};
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(orderId,order.wg,order.status,JSON.stringify(order),at,'owner','seed').run();
  t.mock.method(globalThis,'fetch',async()=>Response.json({message:'domain not verified'},{status:403}));
  const res=await f.call('/api/action',{id:orderId,action:'portalInvite',version:1});
  assert.equal(res.status,200);
  const body=await res.json();
  assert.match(body.deliveryWarning??'',/403|Absenderdomain/);
});

test('portal extras configurator includes live total preview and 1-click gallery lightbox hooks',()=>{
  const kundeJs=readFileSync(new URL('../public/kunde.js',import.meta.url),'utf8');
  assert.match(kundeJs,/data-extras-total/);
  // Die Summe rechnet extrasEstimate mit den Preisen des Servers (Verhalten: tests/portal-ui.test.mjs).
  assert.match(kundeJs,/extrasEstimate\(chosen,o\.extrasBase\)/);
  assert.match(kundeJs,/openReceiptPreview/);
});

test('tax profile persists vatPeriod and expanded options via /api/accounting/profile',async t=>{
  const f=await appFixture(t);
  const initial=await (await f.call('/api/accounting')).json();
  assert.equal(initial.profile.vatPeriod,'MONTHLY');
  const next={...initial.profile,legalForm:'GMBH',vatPeriod:'QUARTERLY',vatTimingEvidence:'OFFICIAL_EVIDENCE_VERIFIED'};
  const update=await f.call('/api/accounting/profile',{previous:initial.profile,values:next});
  assert.equal(update.status,200);
  const reloaded=await (await f.call('/api/accounting')).json();
  assert.equal(reloaded.profile.legalForm,'GMBH');
  assert.equal(reloaded.profile.vatPeriod,'QUARTERLY');
  assert.equal(reloaded.profile.vatTimingEvidence,'OFFICIAL_EVIDENCE_VERIFIED');
});

test('cloud folder endpoint supports server-side sort and returns trashCount',async t=>{
  const f=await appFixture(t),at=new Date().toISOString();
  const idA=randomUUID(),idB=randomUUID();
  f.env.DB.sql.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,0,'belege','Klein.txt','text/plain',10,'a',?,?)").run(idA,at,at);
  f.env.DB.sql.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,0,'belege','Gross.txt','text/plain',5000,'b',?,?)").run(idB,at,at);
  const bySize=await (await f.call('/api/cloud/folder?id=belege&sort=size')).json();
  assert.deepEqual(bySize.files.map(x=>x.name),['Gross.txt','Klein.txt']);
  assert.equal(bySize.trashCount,0);
  assert.equal((await f.call('/api/cloud/files/'+idA,{action:'trash'})).status,200);
  const afterTrash=await (await f.call('/api/cloud/folder?id=belege')).json();
  assert.equal(afterTrash.trashCount,1);
});

test('request review invalidates cached review when a newer inquiry photo arrives without bumping order version',async t=>{
  const f=await appFixture(t),orderId=randomUUID(),photoId=randomUUID();
  const earlier='2026-12-10T09:00:00.000Z',later='2026-12-10T09:05:00.000Z';
  const order={id:orderId,wg:'WG-PHOTO-1',version:1,synthetic:false,status:'Preise prüfen',source:{name:'Erika Muster',email:'erika@example.invalid',vehicle:'Porsche 911'},notes:[],payments:[]};
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(orderId,order.wg,order.status,JSON.stringify(order),earlier,'owner','seed').run();
  await f.env.DB.prepare('INSERT INTO request_reviews(order_id,version,created_at,result) VALUES(?,?,?,?)').bind(orderId,1,earlier,JSON.stringify({observations:[],missing:['Foto fehlt'],uncertainties:[],packageId:'',reason:'Kurz.',draft:'Bitte Fotos.',photosAnalyzed:0})).run();
  const before=await (await f.call('/api/request-review?order='+orderId)).json();
  assert.equal(before.review?.reason,'Kurz.');
  await f.env.DB.prepare("INSERT INTO assets(id,order_id,kind,mime,hash,size,created_at) VALUES(?,?,'booking','image/jpeg','abc',120,?)").bind(photoId,orderId,later).run();
  const after=await (await f.call('/api/request-review?order='+orderId)).json();
  assert.equal(after.review,null,'newer inquiry photo must invalidate stale cached review');
  assert.deepEqual(after.photos,[photoId]);
});

test('remote Qonto attachments and chat images keep 1-click fullscreen Lightbox hooks',()=>{
  const financeJs=readFileSync(new URL('../public/finance-workspace.js',import.meta.url),'utf8');
  assert.match(financeJs,/openReceiptPreview\(\{url:url\+'\?preview=true',mime,name:doc\.name,opener:content,sourceRoot:root,fullscreen:true\}\)/);
  const chatJs=readFileSync(new URL('../public/chat-ui.js',import.meta.url),'utf8');
  assert.match(chatJs,/button\.dataset\.mime=file\.mime/);
  assert.match(chatJs,/mime:image\.dataset\.mime\|\|'image\/jpeg'/);
});

