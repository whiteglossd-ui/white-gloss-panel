import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {financialMailAttachment} from '../server/mail-finance.mjs';
import {bankDocumentMatch,autoLinkBankDocuments} from '../server/bank-accounting.mjs';
import {bookData,monthView} from '../server/bookkeeping-data.mjs';
import {saveAutoRule,autoBookConfiguredMatches} from '../server/auto-bookkeeping.mjs';
import {sendMonthEndReminder} from '../server/month-reminders.mjs';
import {parseMailCategory} from '../server/mail-ai.mjs';
import {parseReceiptAI} from '../server/receipt-ai.mjs';
import {reviewPendingReceipts} from '../server/receipt-ai.mjs';
import {classifyPendingMail} from '../server/mail-ai.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {protect} from '../src/worker.mjs';

const origin='https://panel.example.invalid',owner='info@white-gloss.de',iso='2026-11-24T10:00:00Z';
async function fixture(t){
 const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,5).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async get(id){return files.get(id)??null;},async put(id,body){files.set(id,{body:new Uint8Array(body)});},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
 t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
 const call=(path,payload)=>app.fetch(new Request(origin+path,{method:payload===undefined?'GET':'POST',headers:{origin,cookie:'__Host-wg-session='+raw,...(payload===undefined?{}:{'Content-Type':'application/json'})},body:payload===undefined?undefined:JSON.stringify(payload)}));
 return {env,call,files};
}
const response=value=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(value)}]}]});

test('financial mail import excludes order confirmations while AI response validation rejects invented or incomplete data',()=>{
 assert.equal(financialMailAttachment({subject:'WG-000071-Auftragsbestaetigung',filename:'WG-000071-Auftragsbestaetigung.pdf'}),false);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'Rechnung-4711.pdf'}),true);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'logo.png',inline:true}),false);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'image001.png',mime:'image/png',size:20000}),false);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'scan.jpg',mime:'image/jpeg',size:10000}),false);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'scan.jpg',mime:'image/jpeg',size:20000}),true);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'Rechnung-WG-000321.pdf',mime:'application/pdf',size:10000}),false);
 assert.equal(financialMailAttachment({subject:'Rechnung November',filename:'Rechnung-4711.pdf',mime:'application/pdf',size:10000}),true);
 assert.equal(parseMailCategory(response({category:'suppliers',confidence:0.97,reason:'Bestellung'})).category,'suppliers');
 assert.throws(()=>parseMailCategory(response({category:'invoice',confidence:1,reason:'x'})),/gültige Kategorie/);
 assert.equal(parseReceiptAI(response({kind:'invoice',amountMinor:11900,documentDate:'2026-11-24',partner:'Reinigungsfirma',confidence:0.95,warnings:[]})).ready,true);
 assert.equal(parseReceiptAI(response({kind:'invoice',amountMinor:11900,documentDate:'2026-11-24',partner:'Reinigungsfirma',confidence:0.95,warnings:['Betrag unklar']})).ready,false);
});

test('cash income is idempotent, separate from test data and included in month review',async t=>{
 const f=await fixture(t),id=randomUUID(),payload={id,kind:'INCOME',amountMinor:2500,entryDate:'2026-11-24',description:'Barverkauf Pflegemittel'};
 assert.equal((await f.call('/api/accounting/cash',payload)).status,200);
 assert.equal((await f.call('/api/accounting/cash',payload)).status,200);
 assert.equal((await (await f.call('/api/accounting/cash')).json()).entries.length,1);
 assert.equal((await (await f.call('/api/accounting/cash?test=true')).json()).entries.length,0);
 assert.equal((await f.call('/api/accounting/cash',{...payload,amountMinor:3000})).status,409);
 const data=await bookData(f.env);assert.ok(data.sources.some(source=>source.key==='cash:'+id));assert.ok(monthView(data,'2026-11').problems.some(problem=>problem.includes('Barverkauf')));
});

test('approved AI classifies old mail and checks the original invoice without sending or posting',async t=>{
 const f=await fixture(t),bytes=Buffer.from('%PDF-1.7\nsynthetic invoice\n%%EOF'),boundary='ai-boundary';
 const mail=Buffer.from(`From: Lieferant <lieferant@example.invalid>\r\nTo: ${owner}\r\nSubject: Rechnung 4711\r\nDate: Tue, 24 Nov 2026 10:00:00 +0100\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAnbei die Rechnung.\r\n--${boundary}\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="Rechnung-4711.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${bytes.toString('base64')}\r\n--${boundary}--\r\n`);
 const incoming=await ingestMessage(f.env,mail,{folder:'INBOX',uid:1,uidValidity:'ai'},{notify:false});
 const key=await protect(f.env,'synthetic-key');await f.env.DB.prepare("INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,last_error,updated_at,provider,base_url) VALUES(1,?,'gpt-4o',1,?,NULL,?,'openai',NULL)").bind(key,iso,iso).run();
 const calls=[];f.env.ASSISTANT_ADAPTERS={analyze:async(_config,payload)=>{calls.push(payload);return response(calls.length===1?{category:'invoices',confidence:0.99,reason:'Rechnung im Betreff'}:{kind:'invoice',amountMinor:11900,documentDate:'2026-11-24',partner:'Lieferant GmbH',confidence:0.98,warnings:[]});}};
 assert.equal((await classifyPendingMail(f.env)).done,1);
 const category=await (await f.call('/api/mailbox?category=invoices&folder=all')).json();assert.equal(category.messages[0].id,incoming.id);
 assert.equal((await reviewPendingReceipts(f.env)).reviewed,1);
 const document=await f.env.DB.prepare('SELECT * FROM accounting_ai_reviews').first();assert.equal(document.status,'READY');
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,0);
 assert.equal(calls.length,2);assert.match(JSON.stringify(calls[1]),/input_file/);
});

test('only one exact bank/document match uploads to Qonto and configured future rule books once',async t=>{
 // The bank fixture must remain newer than the saved auto-booking rule.
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-23T10:00:00Z')});
 const f=await fixture(t),docId=randomUUID(),providerId=randomUUID(),bytes=Buffer.from('%PDF-1.7\nsynthetic invoice\n%%EOF');
 f.files.set(docId,{body:new Uint8Array(bytes)});
 await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(docId,'Rechnung-Miete.pdf','application/pdf',createHash('sha256').update(bytes).digest('hex'),bytes.length,iso,'PANEL').run();
 await f.env.DB.prepare('INSERT INTO accounting_classifications VALUES(?,?,1,?,?,?,?,?,?,?,?)').bind(randomUUID(),docId,'RENT','QONTO_TRANSFER',11900,'2026-11-24','Reinigungsfirma','Manuell geprüft',iso,'owner').run();
 await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(randomUUID(),'DE89370400440532013000',providerId,'bankhash','completed','debit',11900,'EUR','Reinigungsfirma','Miete',iso,iso,'{}',iso).run();
 const bank=await f.env.DB.prepare('SELECT * FROM accounting_bank_revisions').first(),doc={amount_minor:11900,document_date:'2026-11-24',partner:'Reinigungsfirma',payment_path:'QONTO_TRANSFER',category:'RENT',mime:'application/pdf'};
 assert.equal(bankDocumentMatch(bank,doc),true);assert.equal(bankDocumentMatch({...bank,amount_minor:12000},doc),false);
 const originalFetch=globalThis.fetch,uploads=[];globalThis.fetch=async(url,options)=>{uploads.push({url,options});return new Response('',{status:200});};t.after(()=>{globalThis.fetch=originalFetch;});
 assert.equal(await autoLinkBankDocuments(f.env,{qontoLogin:'fixture',qontoKey:'fixture'}),1);
 assert.equal(uploads.length,1);assert.equal(new URL(uploads[0].url).pathname,'/v2/transactions/'+providerId+'/attachments');assert.ok(uploads[0].options.headers['X-Qonto-Idempotency-Key']);
 assert.equal(await autoLinkBankDocuments(f.env,{qontoLogin:'fixture',qontoKey:'fixture'}),0);assert.equal(uploads.length,1);
 assert.equal((await f.env.DB.prepare('SELECT status FROM accounting_bank_attachment_jobs').first()).status,'ACCEPTED');
 assert.equal((await autoBookConfiguredMatches(f.env)).skipped,true);
 const data=await bookData(f.env),commandId=randomUUID(),config={advisor:'1001',client:'7',chart:'03',length:4,yearStart:'2026-01-01',locked:0};
 await f.env.DB.batch([f.env.DB.prepare('INSERT INTO book_commands VALUES(?,?,?,?,?)').bind(commandId,data.version,iso,'settings','DATEV durch Betreiber geprüft'),f.env.DB.prepare('INSERT INTO book_settings(command_id,data) VALUES(?,?)').bind(commandId,JSON.stringify(config))]);
 await saveAutoRule(f.env,await bookData(f.env),{ruleKey:'RENT',enabled:true,side:'S',account:'4210',counter:'1200',tax:''});
 assert.equal((await autoBookConfiguredMatches(f.env)).posted,1);
 assert.equal((await autoBookConfiguredMatches(f.env)).posted,0);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM book_entries').first()).n,1);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM book_matches').first()).n,1);
 assert.equal(monthView(await bookData(f.env),'2026-11').problems.length,0);
 const auto=await f.env.DB.prepare('SELECT bank_revision_id revisionId,version FROM accounting_bank_classifications WHERE document_id=?').bind(docId).first();
 assert.equal((await f.call('/api/accounting/bank/undo-match',{...auto,version:auto.version+1})).status,409);
 assert.equal((await f.call('/api/accounting/bank/undo-match',auto)).status,200);
 assert.equal((await f.call('/api/accounting/bank/undo-match',auto)).status,409);
 assert.equal((await f.env.DB.prepare('SELECT document_id FROM accounting_bank_classifications ORDER BY version DESC LIMIT 1').first()).document_id,null);
 assert.equal(uploads.length,1);
});

test('a Qonto match based on a 94 percent AI result stays in manual review',async t=>{
 const f=await fixture(t),docId=randomUUID();
 await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(docId,'Rechnung.pdf','application/pdf','hash',42,iso,'PANEL').run();
 await f.env.DB.prepare("INSERT INTO accounting_ai_reviews(document_id,status,result_json,attempted_at) VALUES(?,'READY',?,?)")
   .bind(docId,JSON.stringify({confidence:0.94,amountMinor:11900,documentDate:'2026-11-24',partner:'Reinigungsfirma',currency:'EUR'}),iso).run();
 await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
   .bind(randomUUID(),'DE89370400440532013000',randomUUID(),'bankhash','completed','debit',11900,'EUR','Reinigungsfirma','Miete',iso,iso,'{}',iso).run();
 const provider=t.mock.method(globalThis,'fetch',async()=>{throw Error('Kein Anbieteraufruf bei niedriger Konfidenz');});
 assert.equal(await autoLinkBankDocuments(f.env,{qontoLogin:'fixture',qontoKey:'fixture'}),0);
 assert.equal(provider.mock.callCount(),0);
 const review=await (await f.call('/api/accounting/bank/review')).json();
 assert.match(review.items[0].reason,/unter 95 %/);
 assert.equal(review.items[0].documents[0].id,docId);
});

test('a Qonto rate-limited attachment retries with the original idempotency key and not before it is due',async t=>{
 const f=await fixture(t),docId=randomUUID(),providerId=randomUUID(),org=randomUUID(),iban='DE89370400440532013000',bytes=Buffer.from('%PDF-1.7\nfixture\n%%EOF');
 const hash=createHash('sha256').update(bytes).digest('hex');f.files.set(docId,{body:bytes});
 await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(docId,'Beleg.pdf','application/pdf',hash,bytes.length,iso,'PANEL').run();
 await f.env.DB.prepare('INSERT INTO accounting_classifications VALUES(?,?,1,?,?,?,?,?,?,?,?)').bind(randomUUID(),docId,'RENT','QONTO_TRANSFER',11900,'2026-11-24','Reinigungsfirma','geprüft',iso,'owner').run();
 await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(org,iban,providerId,'bankhash','completed','debit',11900,'EUR','Reinigungsfirma','Miete',iso,iso,'{}',iso).run();
 const config={qontoLogin:'fixture',qontoKey:'fixture',qontoOrganizationId:org,qontoAccounts:[{iban}]},keys=[];
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
   keys.push(options.headers['X-Qonto-Idempotency-Key']);
   return keys.length===1?new Response('',{status:429,headers:{'Retry-After':'60'}}):new Response('',{status:200});
 });
 assert.equal(await autoLinkBankDocuments(f.env,config),1);
 assert.equal(f.env.DB.sql.prepare('SELECT status FROM accounting_bank_attachment_jobs').get().status,'RETRYABLE');
 const {retryQontoAttachments}=await import('../server/bank-accounting.mjs');
 assert.equal(await retryQontoAttachments(f.env,config,Date.now()),0);
 assert.equal(await retryQontoAttachments(f.env,config,Date.now()+65000),1);
 assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
 assert.equal(f.env.DB.sql.prepare('SELECT status FROM accounting_bank_attachment_jobs').get().status,'ACCEPTED');
 assert.equal(await retryQontoAttachments(f.env,config,Date.now()+125000),0);
});

test('month-end reminder is created once for the previous Berlin month and awaits operator close',async t=>{
 const f=await fixture(t),now=new Date('2026-12-01T08:00:00Z');
 assert.equal((await sendMonthEndReminder(f.env,new Date('2026-12-01T06:00:00Z'))).skipped,true);
 const first=await sendMonthEndReminder(f.env,now);assert.equal(first.month,'2026-11');assert.equal(first.email,'UNAVAILABLE');
 assert.equal((await sendMonthEndReminder(f.env,now)).skipped,true);
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM book_month_reminders').first()).n,1);
});

test('OpenAI alias links only exact matches within seven days and suggests day fourteen, fees and FX',async()=>{
 const {bankAmountDateMatch}=await import('../server/bank-accounting.mjs');
 const bank={side:'debit',status:'completed',currency:'EUR',amount_minor:10299,label:'CHATGPT',reference:'',settled_at:'2026-12-16T10:00:00Z'};
 const doc={mime:'application/pdf',payment_path:'AI_REVIEW',currency:'EUR',category:'OTHER_EXPENSE',document_date:'2026-12-09',amount_minor:10299,partner:'OpenAI Ireland Limited'};
 assert.equal(bankDocumentMatch(bank,doc),true);
 assert.equal(bankDocumentMatch({...bank,settled_at:'2026-12-17'},doc),false);
 assert.equal(bankAmountDateMatch({...bank,settled_at:'2026-12-23'},doc),true);
 assert.equal(bankAmountDateMatch({...bank,settled_at:'2026-12-24'},doc),false);
 assert.equal(bankAmountDateMatch({...bank,amount_minor:10375},doc),true);
 assert.equal(bankDocumentMatch({...bank,amount_minor:10375},doc),false);
 assert.equal(bankAmountDateMatch(bank,{...doc,currency:'USD'}),true);
 assert.equal(bankDocumentMatch(bank,{...doc,currency:'USD'}),false);
 assert.equal(bankAmountDateMatch({...bank,label:'Unbekannt',amount_minor:10375},doc),false);
});

test('Gemini receipt triage spans regular and Gmail accounts with individual policy and prefilters',async t=>{
 const f=await fixture(t),{COMPANY}=await import('../src/company.mjs'),{GEMINI_FLASH}=await import('../server/assistant.mjs');
 for(const [id,host] of [[1,'imap.example.invalid'],[2,'imap.gmail.com'],[3,'imap.example.invalid']]){
   const address='owner'+id+'@example.invalid';
   await f.env.DB.prepare(`INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,sync_approved,imap_verified_at,updated_at)
      VALUES(?,?,?, ?,993,1,'smtp.example.invalid',465,1,?,'mock',1,?,?)`).bind(id,address,'Postfach '+id,host,address,iso,iso).run();
 }
 await f.env.DB.prepare('INSERT INTO mailbox_automation_policy VALUES(3,0,0,1)').run();
 const key=await protect(f.env,'fake-gemini');
 await f.env.DB.prepare("INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,updated_at,provider) VALUES(1,?,?,1,?,?,'gemini')").bind(key,GEMINI_FLASH,iso,iso).run();
 const calls=[];
 f.env.ASSISTANT_ADAPTERS={analyze:async(config,payload)=>{
   calls.push([config.provider,payload]);
   return response({kind:'invoice',amountMinor:10299,documentDate:'2026-11-24',invoiceNumber:'INV-4711',recipient:COMPANY.name,partner:'OpenAI Ireland Limited',currency:'EUR',confidence:.99,warnings:[]});
 }};
 const input=(num,filename)=>Buffer.from(`From: Rechnungsservice <supplier@example.invalid>\r\nTo: owner${num}@example.invalid\r\nSubject: Rechnung\r\nMIME-Version: 1.0\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="${filename}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from('%PDF-1.7\nSynthetic '+num+filename+'\n%%EOF').toString('base64')}\r\n`);
 for(const [accountId,uid,name] of [[1,1,'Rechnung-1.pdf'],[2,1,'Rechnung-2.pdf'],[2,2,'Rechnung-WG-000321.pdf'],[3,1,'Rechnung-privat.pdf']]){
   await ingestMessage(f.env,input(accountId,name),{folder:'INBOX',uid,uidValidity:'mail-fixture'},{accountId,notify:false});
 }
 const docs=(await f.env.DB.prepare('SELECT id FROM accounting_documents ORDER BY filename').all()).results;
 assert.equal(docs.length,2);
 const first=await f.call('/api/finance/receipt-check',{documentId:docs[0].id});
 assert.equal(first.status,200,await first.clone().text());
 assert.equal((await first.json()).review.incomingInvoice,true);
 assert.equal(calls.length,1);
 assert.equal((await reviewPendingReceipts(f.env)).reviewed,1);
 assert.equal(calls.length,2);
 assert.ok(calls.every(([provider,payload])=>provider==='gemini'&&payload.input[0].content.some(part=>part.type==='input_file')));
 await f.env.DB.prepare("UPDATE accounting_ai_reviews SET status='REVIEW', model='legacy' WHERE document_id=?").bind(docs[0].id).run();
 assert.equal((await reviewPendingReceipts(f.env,{limit:4,retryLegacy:true})).reviewed,1);
 assert.equal((await reviewPendingReceipts(f.env,{limit:4,retryLegacy:true})).reviewed,0);
 assert.equal(calls.length,2,'already analysed bytes reuse the SHA-256 cache');
 assert.equal((await (await f.call('/api/finance/receipt-status')).json()).mailboxes,2);
});

test('an authority receipt without its own object is copied only from a linked WhatsApp attachment with the same hash',async t=>{
 const f=await fixture(t),id=randomUUID(),msg=randomUUID(),asset=randomUUID(),bytes=Buffer.from('%PDF-1.7\nSynthese\n%%EOF');
 const hash=createHash('sha256').update(bytes).digest('hex');
 f.files.set(asset,{body:bytes});
 await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(id,'BESCHEID.pdf','application/pdf',hash,bytes.length,iso,'PANEL').run();
 await f.env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
   VALUES(?,?,0,'test','+490000000','test','Behörde','document','',?,?,'test')`).bind(msg,msg,iso,iso).run();
 await f.env.DB.prepare('INSERT INTO whatsapp_attachment_files VALUES(?,?,?,?,?)').bind(msg,asset,'application/pdf',bytes.length,hash).run();
 await f.env.DB.prepare("INSERT INTO whatsapp_document_imports(message_id,document_id,mode,state,created_at,updated_at) VALUES(?,?,'manual','imported',?,?)").bind(msg,id,iso,iso).run();
 assert.equal((await (await f.call('/api/finance/triage',{documentId:id,authorityConfirmed:true})).json()).authority,1);
 const event=await f.env.DB.prepare("SELECT payload FROM accounting_events WHERE document_id=? AND action='NON_FINANCIAL'").bind(id).first();
 const {cloudId}=JSON.parse(event.payload);
 assert.equal((await f.env.DB.prepare('SELECT folder_id FROM cloud_files WHERE id=?').bind(cloudId).first()).folder_id,'behoerdenpost');
 assert.deepEqual(Buffer.from(f.files.get(cloudId).body),bytes);
 assert.deepEqual(f.files.get(asset).body,bytes);
 assert.equal((await (await f.call('/api/finance/triage',{documentId:id,authorityConfirmed:true})).json()).authority,0);
});

test('a vendor rule skips AI only for a complete self-consistent invoice with exact buyer and organization',async t=>{
 const f=await fixture(t),{learnedInvoiceFromText}=await import('../server/vendor-rules.mjs');
 await f.env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?)').bind('qontoOrganizationId',JSON.stringify('test-org')).run();
 await f.env.DB.prepare('INSERT INTO vendor_rules VALUES(?,?,?,?,?,?,?,?)').bind('test-org','vendor-alias:openai|vendor:openai','OPERATING_EXPENSE',1900,'invoice',0,1,iso).run();
 const text=['Aussteller: OpenAI Ireland Limited','Rechnungsempfänger: Testfirma','Rechnungsnummer: INV-4711','Rechnungsdatum: 24.11.2026','Netto: 100,00 EUR','MwSt.: 19,00 EUR','Brutto: 119,00 EUR'].join('\n');
 assert.equal((await learnedInvoiceFromText(f.env,text,'Testfirma','invoice-hash')).amountMinor,11900);
 assert.equal(await learnedInvoiceFromText(f.env,text,'Andere Firma','invoice-hash'),null);
 assert.equal(await learnedInvoiceFromText(f.env,text.replace('19,00','18,99'),'Testfirma','invoice-hash'),null);
});
