import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {assistantSchema} from '../server/assistant.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {organizePendingDocuments} from '../server/document-organization.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {parseReceiptAI} from '../server/receipt-ai.mjs';
import {receiptFolder,receiptFolders} from '../server/receipt-intake.mjs';
import {sendFridayReceiptReminder} from '../server/friday-receipts.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {protect} from '../src/worker.mjs';

// All mails, senders and documents are synthetic.
const origin='https://panel.white-gloss.de',owner='owner@example.invalid',at='2026-11-01T20:00:00Z';
const answer=category=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({category,wg:null,confidence:0.97,uncertain:false})}]}]});
async function fixture(t){
  const files=new Map(),calls=[],db=new PanelDatabase(':memory:');
  const env={DB:db,PANEL_ORIGIN:origin,CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),OWNER_EMAIL_SHA256:digest(owner),
    BUCKET:{async get(id){return files.get(id)??null;},async put(id,body){files.set(id,{body:new Uint8Array(body)});},async delete(id){files.delete(id);}},
    ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>db.close());
  await assistantSchema(env);
  db.sql.prepare("INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,updated_at,provider) VALUES(1,?,'fixture-model',0,?,?,'openai')").run(await protect(env,'synthetic-only'),at,at);
  const app=await createApplication(env),session=randomBytes(32).toString('hex');
  db.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(session),owner,Date.now()+3600000,Date.now());
  const call=path=>app.fetch(new Request(origin+path,{headers:{origin,cookie:'__Host-wg-session='+session}}));
  let category='Rechnung';
  env.ASSISTANT_ADAPTERS={analyze:async(_config,payload)=>{calls.push(payload);return answer(category);}};
  let uid=0;
  async function mail(bytes,{subject='Unterlagen',filename='Scan.pdf'}={}){
    const boundary='synthetic-boundary';
    const raw=Buffer.from(`From: Lieferant <lieferant@example.invalid>\r\nTo: ${owner}\r\nSubject: ${subject}\r\nDate: Tue, 24 Nov 2026 10:00:00 +0100\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAnbei.\r\n--${boundary}\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="${filename}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${bytes.toString('base64')}\r\n--${boundary}--\r\n`);
    return ingestMessage(env,raw,{folder:'INBOX',uid:++uid,uidValidity:'intake'},{notify:false});
  }
  return {env,db:db.sql,calls,call,mail,setCategory:value=>{category=value;}};
}
async function pdf(text){
  const doc=await PDFDocument.create();doc.addPage().drawText(text);
  return Buffer.from(await doc.save());
}

test('an incoming neutral mail attachment recognized from its content enters the receipt inbox once, unshared and unclassified',async t=>{
  const f=await fixture(t),bytes=await pdf('Rechnung 4711, synthetische Testdaten');
  await f.mail(bytes);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n,0);
  await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].input[0].content[1].type,'input_file');
  const imported=f.db.prepare('SELECT * FROM receipt_auto_imports').all();
  assert.equal(imported.length,1);assert.equal(imported[0].source,'mail');assert.equal(imported[0].category,'Rechnung');
  const events=f.db.prepare('SELECT actor,action FROM accounting_events WHERE document_id=? ORDER BY id').all(imported[0].document_id);
  assert.deepEqual(events.map(e=>e.action),['RECEIVED','ADVISOR_WITHHELD']);assert.ok(events.every(e=>e.actor==='ai'));
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounting_classifications').get().n,0);
  const inbox=await (await f.call('/api/accounting')).json();
  assert.equal(inbox.documents.length,1);
  assert.equal(inbox.documents[0].source,'EMAIL');assert.equal(inbox.documents[0].autoImported,true);
  assert.equal(inbox.documents[0].advisorShared,false);assert.equal(inbox.documents[0].folder,'pending');
  // The catalog lists the mail original once and links it to the receipt.
  const catalog=await (await f.call('/api/documents')).json();
  assert.equal(catalog.documents.filter(d=>d.source==='accounting').length,0);
  assert.equal(catalog.documents.filter(d=>d.source==='mail').length,1);
  // The same bytes in a second mail are not imported twice.
  await f.mail(bytes,{subject:'Nochmal'});await organizePendingDocuments(f.env);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n,1);
});

test('documents that are not invoices or receipts stay out of the receipt inbox',async t=>{
  const f=await fixture(t);f.setCategory('Vertrag');
  await f.mail(await pdf('Vertrag, synthetische Testdaten'));
  await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,1);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounting_documents').get().n,0);
});

test('receipt AI reads explicit payment notes; older results remain valid',()=>{
  const response=value=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(value)}]}]});
  const base={kind:'receipt',amountMinor:1990,documentDate:'2026-11-24',partner:'Tankstelle Muster',confidence:0.95,warnings:[]};
  assert.equal(parseReceiptAI(response({...base,payment:'cash'})).payment,'cash');
  assert.equal(parseReceiptAI(response(base)).payment,'unknown');
  assert.equal(parseReceiptAI(response({...base,currency:'EUR',netMinor:1672,taxMinor:318,invoiceNumber:'RE-120'})).invoiceNumber,'RE-120');
  const item={description:'Reiniger',quantity:'2 Stück',amountMinor:1990,basis:'gross'};
  assert.deepEqual(parseReceiptAI(response({...base,currency:'EUR',complete:true,lines:[item]})).lines,[item]);
  assert.equal(parseReceiptAI(response({...base,currency:'EUR',complete:false})).ready,false);
  for(const currency of [null,'USD'])assert.equal(parseReceiptAI(response({...base,currency})).ready,false);
  assert.equal(parseReceiptAI(response({...base,currency:'EUR',netMinor:1500,taxMinor:318})).ready,false);
  assert.throws(()=>parseReceiptAI(response({...base,payment:'crypto'})),/ungültige Werte/);
});

test('folders follow the AI result until the operator assigns the receipt',()=>{
  const now=Date.parse('2026-11-27T10:00:00Z'),receivedAt='2026-11-27T09:00:00Z';
  assert.equal(receiptFolder({review:null,receivedAt,now}),'pending');
  assert.equal(receiptFolder({review:null,receivedAt:'2026-11-20T09:00:00Z',now}),'review');
  assert.equal(receiptFolder({review:{status:'READY',payment:'cash'},receivedAt,now}),'cash');
  assert.equal(receiptFolder({review:{status:'READY',payment:'card'},receivedAt,now}),'invoices');
  assert.equal(receiptFolder({review:{status:'REVIEW'},receivedAt,now}),'review');
  assert.equal(receiptFolder({classification:{category:'UNCLEAR'},review:{status:'READY'},receivedAt,now}),'invoices');
  assert.equal(receiptFolder({classification:{category:'RENT'},review:{status:'REVIEW'},receivedAt,now}),'done');
});

test('the Friday reminder runs once from 8:00 Berlin time and counts each folder',async t=>{
  const f=await fixture(t),add=(id,review)=>{
    f.db.prepare("INSERT INTO accounting_documents VALUES(?,0,'Beleg.pdf','application/pdf',?,10,'2026-11-26T09:00:00Z','PANEL')").run(id,id.padEnd(64,'0'));
    if(review)f.db.prepare("INSERT INTO accounting_ai_reviews VALUES(?,?,?,'m','2026-11-26T09:00:00Z')").run(id,review.status,JSON.stringify(review.result??{}));
  };
  add('a',{status:'READY',result:{payment:'cash'}});add('b',{status:'READY',result:{payment:'transfer'}});add('c',{status:'FAILED'});
  const thursday=new Date('2026-11-26T09:00:00Z'),early=new Date('2026-11-27T06:30:00Z'),friday=new Date('2026-11-27T08:00:00Z');
  assert.equal((await sendFridayReceiptReminder(f.env,thursday)).skipped,true);
  assert.equal((await sendFridayReceiptReminder(f.env,early)).skipped,true);
  assert.deepEqual(await receiptFolders(f.env,friday.getTime()),{invoices:1,cash:1,review:1,pending:0,done:0});
  const sent=await sendFridayReceiptReminder(f.env,friday);
  assert.equal(sent.day,'2026-11-27');assert.equal(sent.email,'UNAVAILABLE');
  const row=f.db.prepare('SELECT * FROM friday_receipt_reminders').get();
  assert.deepEqual([row.invoices,row.cash,row.review,row.push_status],[1,1,1,'UNAVAILABLE']);
  assert.equal((await sendFridayReceiptReminder(f.env,new Date('2026-11-27T15:00:00Z'))).skipped,true);
});

test('the receipt inbox shows the Friday folders and prefills an AI suggestion without saving it',async t=>{
  const {JSDOM}=await import('jsdom'),{mountAccounting}=await import('../public/accounting.js');
  const dom=new JSDOM('<main></main>',{url:origin});t.after(()=>dom.window.close());
  const doc=(id,folder,aiReview=null)=>({id,filename:id+'.pdf',mime:'application/pdf',size:2048,sha256:'0',receivedAt:at,source:'EMAIL',autoImported:true,advisorShared:false,duplicateCount:1,classification:null,aiReview,folder});
  const documents=[doc('kassenbon','cash',{status:'READY',amountMinor:1990,documentDate:'2026-11-24',partner:'Tankstelle Muster',payment:'cash'}),doc('rechnung','invoices',{status:'READY',amountMinor:11900,documentDate:'2026-11-24',partner:'Lieferant Muster',payment:'transfer'}),doc('unklar','review',{status:'REVIEW'})];
  const posts=[];
  t.mock.method(globalThis,'fetch',async(_path,options={})=>{if(options.method==='POST')posts.push(options);return new Response(JSON.stringify({profile:{},documents}));});
  const root=dom.window.document.querySelector('main');mountAccounting(root);
  for(let i=0;i<100&&!root.querySelector('[data-receipt-folder]');i++)await new Promise(resolve=>setTimeout(resolve,5));
  const labels=[...root.querySelectorAll('[data-receipt-folder]')].map(b=>b.textContent.replace(/\s+/g,' ').trim());
  assert.deepEqual(labels.slice(0,3),['Rechnungen 1','Barbelege 1','Prüfen 1']);
  root.querySelector('[data-receipt-folder="cash"]').click();
  const cards=root.querySelectorAll('[data-receipt-id]');
  assert.equal(cards.length,1);assert.equal(cards[0].dataset.receiptId,'kassenbon');
  const form=cards[0].querySelector('[data-accounting-classify]');
  assert.equal(form.dataset.version,'0');assert.equal(form.elements.paymentPath.value,'CASH');assert.equal(form.elements.amount.value,'19,90');
  assert.match(cards[0].textContent,/Automatisch von der KI übernommen · E-Mail/);
  assert.equal(posts.length,0);
});
