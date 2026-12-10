import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {createApplication} from '../server/application.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {digest} from '../server/auth.mjs';
import {triageReceipts} from '../server/finance-triage.mjs';
import {confirmedVendorRule,vendorVatBasisPoints} from '../server/vendor-rules.mjs';
import {protect,setting} from '../src/worker.mjs';
import {ledgerStatus,invoiceRows} from '../dist/client/finance-data.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',day='2026-10-19',at=day+'T12:00:00Z',iban='DE89370400440532013000';
async function fixture(t){
  const files=new Map(),env={DB:new PanelDatabase(':memory:'),PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),
    CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),org=randomUUID(),key='b'.repeat(64),visitor='d'.repeat(64);
  for(const [name,value] of Object.entries({qontoLogin:'fixture',qontoKey:await protect(env,'fixture'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban}]}))await setting(env,name,value);
  for(const [secret,email] of [[key,owner],[visitor,'customer@example.invalid']])env.DB.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(secret),email,Date.now()+3600000,Date.now());
  const call=(path,data,role='owner')=>app.fetch(new Request(origin+path,{method:data?'POST':'GET',headers:{origin,'content-type':'application/json',cookie:'__Host-wg-session='+(role==='owner'?key:visitor)},body:data?JSON.stringify(data):undefined}));
  const store=async(name,mime,body,scope=0)=>{
    const id=randomUUID(),sha=createHash('sha256').update(body).digest('hex');
    await env.BUCKET.put(id,body);
    env.DB.sql.prepare("INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,'PANEL')").run(id,scope,name,mime,sha,body.length,at);
    return id;
  };
  const bank=async({label='Karte: Dienst 1234',amount=11900,organization=org,side='debit',provider={attachment_required:true}}={})=>{
    const row=await env.DB.prepare(`INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
      VALUES(?,?,?,?,'completed',?,?,'EUR',?,'',?,?,?,?) RETURNING *`).bind(organization,iban,randomUUID(),randomUUID(),side,amount,label,at,at,JSON.stringify(provider),at).first();
    return row;
  };
  return {env,db:env.DB.sql,files,store,bank,call,org};
}
async function pdf(lines){const doc=await PDFDocument.create();doc.addPage().drawText(lines.join('\n'),{x:36,y:700,size:14});return Buffer.from(await doc.save());}

test('legacy triage keeps immutable originals, archives decorations and verified outgoing invoices, and handles verified authority deadlines once',async t=>{
  const f=await fixture(t),order=randomUUID();
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)')
    .bind(order,'WG-000123','Erledigt',JSON.stringify({invoice:{number:'WG-000123'}}),at,'test','fixture').run();
  const authority=await f.store('BESCHEID.pdf','application/pdf',await pdf(['Finanzamt', 'Bescheid zur Festsetzung', 'Zahlbar bis 14.12.2026']));
  const invoice=await f.store('WG-000123.pdf','application/pdf',await pdf(['Ausgangsrechnung WG-000123']));
  const decoration=await f.store('logo.png','image/png',Buffer.from([1,2,3]));
  const misleading=await f.store('BESCHEID-unbestätigt.pdf','application/pdf',await pdf(['Rechnung','Rechnungsnummer: 1133','Lieferant einer Einrichtung']));
  const reviewed=await f.store('logo.png','image/png',Buffer.from([3,4,5]));
  f.db.prepare("INSERT INTO accounting_classifications VALUES(?,?,1,'OTHER_EXPENSE','CASH',100,?,'Test','','2026-10-19','owner')").run(randomUUID(),reviewed,day);
  assert.equal((await f.call('/api/finance/triage',{},'customer')).status,403);
  const attempts=await Promise.all([triageReceipts(f.env),triageReceipts(f.env)]);
  const result=Object.fromEntries(Object.keys(attempts[0]).map(key=>[key,attempts[0][key]+attempts[1][key]]));
  assert.deepEqual(result,{checked:4,authority:1,decoration:1,invoice:1,review:1,ignored:0});
  assert.equal((await triageReceipts(f.env)).checked,0);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM cloud_files WHERE folder_id='behoerdenpost'").get().n,1);
  assert.equal(f.db.prepare('SELECT due_date FROM mail_tasks').get().due_date,'2026-12-14');
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM mail_tasks').get().n,1);
  for(const id of [authority,invoice,decoration,misleading,reviewed])assert.ok(f.files.has(id));
  assert.equal(JSON.parse(f.db.prepare("SELECT payload FROM accounting_events WHERE document_id=? AND action='NON_FINANCIAL'").get(invoice).payload).orderId,order);
  assert.equal(f.db.prepare("SELECT COUNT(*) n FROM accounting_events WHERE document_id IN (?,?) AND action='NON_FINANCIAL'").get(misleading,reviewed).n,0);
});

test('owner-confirmed vendor rules do not cross organizations, vendors, types or VAT rates',async t=>{
  const f=await fixture(t),row=await f.bank();
  const doc=await f.store('invoice.pdf','application/pdf',await pdf(['Rechnung 42']));
  const result={kind:'invoice',confidence:.98,partner:'Service GmbH',amountMinor:11900,netMinor:10000,taxMinor:1900,currency:'EUR',documentDate:day};
  f.db.prepare("INSERT INTO accounting_ai_reviews(document_id,status,result_json,attempted_at) VALUES(?,'READY',?,?)").run(doc,JSON.stringify(result),at);
  const classified=await f.call('/api/accounting/bank/classify',{revisionId:row.revision_id,category:'OPERATING_EXPENSE',documentId:doc,version:0});
  assert.equal(classified.status,200,await classified.clone().text());
  const newBank=await f.bank(),next={partner:'Service GmbH',standard_type:'invoice',amount_minor:11900,net_minor:10000,tax_minor:1900};
  assert.equal((await confirmedVendorRule(f.env,newBank,next)).vat_basis_points,1900);
  assert.equal(await confirmedVendorRule(f.env,{...newBank,organization_id:'other'},next),null);
  assert.equal(await confirmedVendorRule(f.env,newBank,{...next,partner:'Anderer Dienstleister'}),null);
  assert.equal(await confirmedVendorRule(f.env,newBank,{...next,standard_type:'receipt'}),null);
  assert.equal(await confirmedVendorRule(f.env,newBank,{...next,tax_minor:700}),null);
  assert.equal(vendorVatBasisPoints({netMinor:1,taxMinor:0,amountMinor:1}),null);
});

test('ledger is scoped to the connected accounts and receipt exemptions are explicit and reversible',async t=>{
  const f=await fixture(t),bank=await f.bank();
  await f.bank({organization:randomUUID()});
  assert.equal((await f.call('/api/finance/ledger',undefined,'customer')).status,403);
  const get=async()=>await (await f.call('/api/finance/ledger')).json();
  assert.equal((await get()).items.length,1);
  assert.deepEqual(ledgerStatus((await get()).items[0],false),['danger','Beleg fehlt']);
  assert.equal((await f.call('/api/finance/receipt-decision',{revisionId:bank.revision_id,required:false})).status,200);
  assert.deepEqual(ledgerStatus((await get()).items[0],false),['neutral','Kein Beleg nötig']);
  assert.equal((await f.call('/api/finance/receipt-decision',{revisionId:bank.revision_id,required:true})).status,200);
  assert.deepEqual(ledgerStatus((await get()).items[0],true),['warn','KI-Vorschlag']);
});

test('invoice register keeps the recorded payment method and supplemental invoices',()=>{
  const [main,supplement]=invoiceRows([{id:'order',source:{name:'Firma'},invoice:{id:'main',number:'1',status:'paid',issueDate:'2026-10-19'},
    supplementaryInvoices:[{id:'supplement',number:'2',status:'unpaid',issueDate:'2026-10-18'}],
    payments:[{invoiceId:'main',method:'Überweisung',at}]}]);
  assert.equal(main.payment.method,'Überweisung');assert.equal(supplement.payment,undefined);
});

test('repeat vendor documents only auto-link a unique exact-amount debit and never upload the same original twice',async t=>{
  const {autoLinkBankDocuments}=await import('../server/bank-accounting.mjs');
  const f=await fixture(t),first=await f.bank();
  const seed=async name=>{
    const id=await f.store(name+'.pdf','application/pdf',await pdf(['Rechnung '+name]));
    const data={kind:'invoice',confidence:.88,partner:'Service GmbH',amountMinor:11900,netMinor:10000,taxMinor:1900,currency:'EUR',documentDate:day,invoiceNumber:name};
    f.db.prepare("INSERT INTO accounting_ai_reviews(document_id,status,result_json,attempted_at) VALUES(?,'READY',?,?)").run(id,JSON.stringify(data),at);
    return id;
  };
  const id=await seed('A123456');
  assert.equal((await f.call('/api/accounting/bank/classify',{revisionId:first.revision_id,category:'OPERATING_EXPENSE',documentId:id,version:0})).status,200);
  const target=await f.bank();
  const second=await seed('B123456');
  const config={qontoLogin:'fixture',qontoKey:'fixture',qontoOrganizationId:f.org,qontoAccounts:[{iban}]},uploads=[];
  t.mock.method(globalThis,'fetch',async(url,params)=>{
    uploads.push(new URL(url).pathname);assert.equal(params.method,'POST');
    return Response.json({attachments:[]},{status:201});
  });
  assert.equal(await autoLinkBankDocuments(f.env,config),1);
  assert.equal(f.db.prepare('SELECT document_id FROM accounting_bank_classifications WHERE bank_revision_id=?').get(target.revision_id).document_id,second);
  assert.equal(await autoLinkBankDocuments(f.env,config),0);
  assert.equal(uploads.length,1);
  const ambiguous=await f.bank();
  await seed('C123456');await seed('D123456');
  assert.equal(await autoLinkBankDocuments(f.env,config),0);
  assert.equal(f.db.prepare('SELECT 1 FROM accounting_bank_classifications WHERE bank_revision_id=?').get(ambiguous.revision_id),undefined);
  assert.equal(uploads.length,1);
});

test('liquidity uses the displayed cent amounts even with a stale cached result; tax profile changes detect conflicts',async t=>{
  const {overviewView}=await import('../dist/client/finance-views.js');
  const html=overviewView({data:{income:173654,expenses:160030,result:11624}});
  assert.match(html,/136,24/);assert.doesNotMatch(html,/116,24/);
  const f=await fixture(t),{profile}=await (await f.call('/api/accounting')).json();
  const {taxFields,taxLabel}=await import('../public/tax-profile.js');
  const previous=Object.fromEntries(Object.keys(taxFields).map(k=>[k,profile[k]]));
  for(const [key,value] of Object.entries(previous))assert.notEqual(taxLabel(key,value),value);
  const change={previous,values:{...previous,vatTiming:'SOLL'}};
  assert.equal((await f.call('/api/accounting/profile',change,'customer')).status,403);
  assert.equal((await f.call('/api/accounting/profile',change)).status,200);
  assert.equal((await f.call('/api/accounting/profile',change)).status,409);
});

test('receipt picker ranks exact currency and amount matches and deduplicates file hashes',async()=>{
  const {receiptChoices}=await import('../dist/client/receipt-picker.js');
  const doc=(id,hash,currency,amount)=>({id,sha256:hash,aiReview:{partner:'Lieferant '+id,currency,amountMinor:amount},source:'EMAIL',receivedAt:'2026-11-06'});
  const choices=receiptChoices([doc('a','1','USD',100),doc('b','2','EUR',100),doc('c','2','EUR',100)],{amountMinor:100,currency:'EUR'});
  assert.deepEqual(choices.map(c=>c.id),['b','a']);
  assert.match(choices[0].detail,/1,00.*6.11.2026.*E-Mail/);
});
