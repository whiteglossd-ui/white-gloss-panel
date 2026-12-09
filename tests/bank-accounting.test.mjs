import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',iban='DE89370400440532013000';
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),org=randomUUID();
  for(const [key,value] of Object.entries({qontoLogin:'test-login',qontoKey:await protect(env,'test-secret'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban,name:'Hauptkonto',main:true}]}))await setting(env,key,value);
  const session=async email=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookies={owner:await session(owner),customer:await session('customer@example.invalid')};
  const call=(path,role,body)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie:cookies[role],...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  return {env,call,org};
}

test('Qonto bank sync is read-only, revisioned and manually classified by direction',async t=>{
  const f=await fixture(t),creditId=randomUUID(),debitId=randomUUID();
  const rows=[{id:creditId,side:'credit',status:'completed',amount_cents:10000,currency:'EUR',label:'Privatkunde',reference:'WG-4711',settled_at:'2026-10-17T11:00:00.000Z',updated_at:'2026-10-17T11:00:00.000Z'},
    {id:debitId,side:'debit',status:'completed',amount_cents:2500,currency:'EUR',label:'Reiniger',reference:'',settled_at:'2026-10-17T12:00:00.000Z',updated_at:'2026-10-17T12:00:00.000Z'}];
  const realFetch=globalThis.fetch,requests=[];globalThis.fetch=async(url,options)=>{const target=new URL(url);assert.equal(target.pathname,'/v2/transactions');assert.equal(target.searchParams.get('iban'),iban);assert.equal(options.method??'GET','GET');requests.push(target.href);return Response.json({transactions:rows,meta:{current_page:1,total_pages:1,total_count:rows.length,per_page:100}});};t.after(()=>{globalThis.fetch=realFetch;});
  assert.equal((await f.call('/api/accounting/bank/sync','customer',{})).status,403);
  const first=await (await f.call('/api/accounting/bank/sync','owner',{})).json();assert.equal(first.imported,2);assert.equal(first.checked,2);
  const again=await (await f.call('/api/accounting/bank/sync','owner',{})).json();assert.equal(again.imported,0);
  let data=await (await f.call('/api/accounting/bank','owner')).json();assert.equal(data.items.length,2);
  const credit=data.items.find(item=>item.providerId===creditId),debit=data.items.find(item=>item.providerId===debitId);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:credit.revisionId,category:'PRIVATE_WITHDRAWAL'})).status,400);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:credit.revisionId,version:0,category:'SERVICE_B2C',note:'Privatkunde, Dienstleistung'})).status,200);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:debit.revisionId,version:0,category:'OPERATING_EXPENSE',note:'Qonto-Karte'})).status,200);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:credit.revisionId,version:0,category:'SERVICE_B2B'})).status,409);
  data=await (await f.call('/api/accounting/bank','owner')).json();assert.equal(data.items.find(item=>item.providerId===creditId).classification.actor,'owner');assert.equal(data.items.find(item=>item.providerId===debitId).classification.actor,'owner');
  rows[0]={...rows[0],status:'reversed',updated_at:'2026-10-18T11:00:00.000Z'};
  const changed=await (await f.call('/api/accounting/bank/sync','owner',{})).json();assert.equal(changed.imported,1);
  data=await (await f.call('/api/accounting/bank','owner')).json();assert.equal(data.items.find(item=>item.providerId===creditId).status,'reversed');
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:credit.revisionId,version:1,category:'SERVICE_B2C'})).status,409,'old bank revision cannot be classified');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_bank_revisions').first()).n,3);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_bank_events').first()).n,5);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0);assert.ok(requests.every(url=>url.startsWith('https://thirdparty.qonto.com/v2/transactions?')));
  await assert.rejects(()=>f.env.DB.prepare('DELETE FROM accounting_bank_revisions').run(),/nicht gelöscht/);
});

test('incomplete Qonto pagination leaves the local bank inbox untouched',async t=>{
  const f=await fixture(t),realFetch=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({transactions:[],meta:{current_page:1,total_pages:2,total_count:1,per_page:100}});t.after(()=>{globalThis.fetch=realFetch;});
  const response=await f.call('/api/accounting/bank/sync','owner',{});assert.equal(response.status,502);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_bank_revisions').first()).n,0);
});

test('only provider-confirmed transfers to another own account become neutral',async t=>{
  const f=await fixture(t),other='DE44500105175407324931',when='2026-10-17T11:00:00.000Z';
  await setting(f.env,'qontoAccounts',[{iban,name:'Hauptkonto'},{iban:other,name:'Rücklagen'}]);
  const debit={id:randomUUID(),side:'debit',status:'completed',amount_cents:5000,currency:'EUR',label:'Interne Überweisung',reference:'',settled_at:when,updated_at:when,operation_type:'transfer',is_external_transaction:false,transfer:{counterparty_account_number:other,counterparty_account_number_format:'IBAN'}};
  const credit={...debit,id:randomUUID(),side:'credit',operation_type:'income',transfer:undefined,income:{counterparty_account_number:iban,counterparty_account_number_format:'IBAN'}};
  const unsigned={...debit,id:randomUUID(),is_external_transaction:true};
  const hold={...debit,id:randomUUID(),status:'pending',amount_cents:0,label:'TEMPORARY HOLD',operation_type:'card'};
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input);assert.equal(url.pathname,'/v2/transactions');
    const transactions=url.searchParams.get('iban')===iban?[debit,unsigned,hold]:[credit];
    return Response.json({transactions,meta:{current_page:1,total_pages:1,total_count:transactions.length}});
  });
  for(let i=0;i<2;i++)assert.equal((await f.call('/api/accounting/bank/sync','owner',{})).status,200);
  const list=(await (await f.call('/api/accounting/bank','owner')).json()).items;
  assert.equal(list.find(x=>x.providerId===debit.id).classification.category,'TRANSFER_OUT');
  assert.equal(list.find(x=>x.providerId===credit.id).classification.category,'TRANSFER_IN');
  assert.equal(list.find(x=>x.providerId===unsigned.id).classification,null);
  assert.ok(!list.some(x=>x.providerId===hold.id));
  assert.equal(f.env.DB.sql.prepare("SELECT COUNT(*) n FROM accounting_bank_events WHERE action='AUTO_INTERNAL_TRANSFER'").get().n,2);
  assert.equal(f.env.DB.sql.prepare('SELECT COUNT(*) n FROM accounting_bank_attachment_jobs').get().n,0);
});

test('one failed account prevents a partial multi-account bank import',async t=>{
  const f=await fixture(t),secondIban='DE44500105175407324931',realFetch=globalThis.fetch;
  await setting(f.env,'qontoAccounts',[{iban,name:'Hauptkonto'},{iban:secondIban,name:'Rücklagenkonto'}]);
  globalThis.fetch=async url=>{const account=new URL(url).searchParams.get('iban');return Response.json(account===iban?{transactions:[{id:randomUUID(),side:'credit',status:'completed',amount_cents:11900,currency:'EUR',label:'Kunde',reference:'',settled_at:'2026-10-17T11:00:00.000Z',updated_at:'2026-10-17T11:00:00.000Z'}],meta:{current_page:1,total_pages:1,total_count:1,per_page:100}}:{transactions:[],meta:{current_page:1,total_pages:1,total_count:1,per_page:100}});};t.after(()=>{globalThis.fetch=realFetch;});
  assert.equal((await f.call('/api/accounting/bank/sync','owner',{})).status,502);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_bank_revisions').first()).n,0);
});

test('Qonto text-only updates do not invalidate a reviewed financial revision',async t=>{
  const f=await fixture(t),id=randomUUID();
  const row={id,side:'credit',status:'completed',amount_cents:11900,currency:'EUR',label:'Ursprünglicher Text',reference:'WG-100',settled_at:'2026-10-17T11:00:00.000Z',updated_at:'2026-10-17T11:00:00.000Z'};
  const realFetch=globalThis.fetch;globalThis.fetch=async()=>Response.json({transactions:[row],meta:{current_page:1,total_pages:1,total_count:1,per_page:100}});t.after(()=>{globalThis.fetch=realFetch;});
  assert.equal((await f.call('/api/accounting/bank/sync','owner',{})).status,200);
  const before=(await (await f.call('/api/accounting/bank','owner')).json()).items[0];
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:before.revisionId,version:0,category:'SERVICE_B2C',note:'Manuell geprüft'})).status,200);
  Object.assign(row,{label:'Redaktionell geänderter Text',reference:'Geänderte Referenz',updated_at:'2026-10-18T11:00:00.000Z'});
  const sync=await f.call('/api/accounting/bank/sync','owner',{});assert.equal(sync.status,200);assert.equal((await sync.clone().json()).imported,0);
  const after=(await (await f.call('/api/accounting/bank','owner')).json()).items[0];assert.equal(after.revisionId,before.revisionId);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:before.revisionId,version:1,category:'SERVICE_B2C',note:'Weiterhin fachlich gültig'})).status,200);
  Object.assign(row,{amount_cents:12000,updated_at:'2026-10-19T11:00:00.000Z'});
  const changed=await f.call('/api/accounting/bank/sync','owner',{});assert.equal(changed.status,200);assert.equal((await changed.clone().json()).imported,1);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:before.revisionId,version:2,category:'SERVICE_B2C'})).status,409,'a real financial change still requires a fresh review');
});

test('review compares two plausible receipts, records one choice, and rejects stale or out-of-scope assignments',async t=>{
  const f=await fixture(t),{seedBankReview}=await import('./office-workflow-fixture.mjs');
  const ids=await seedBankReview(f.env),path='/api/accounting/bank/review';
  assert.equal((await f.call(path,'customer')).status,403);
  const items=(await (await f.call(path,'owner')).json()).items;
  assert.equal(items.length,1);assert.deepEqual(items[0].documents.map(d=>d.id).sort(),[...ids].sort());
  assert.equal(items[0].amount,11900);assert.match(items[0].reason,/2 Belegen/);
  const payload={revisionId:items[0].revisionId,version:0,documentId:ids[1],category:'OPERATING_EXPENSE'};
  assert.deepEqual((await (await f.call(path+'?test=true','owner')).json()).items,[]);
  assert.equal((await f.call(path+'?test=true','owner',payload)).status,409);
  assert.equal((await f.call(path,'owner',payload)).status,200);
  assert.equal((await f.call(path,'owner',{...payload,documentId:ids[0]})).status,409);
  assert.deepEqual((await (await f.call(path,'owner')).json()).items,[]);
  assert.equal((await f.env.DB.prepare('SELECT document_id FROM accounting_bank_classifications').first()).document_id,ids[1]);
});

test('a later receipt retains a previous expense classification after 100 newer debits',async t=>{
  const f=await fixture(t),db=f.env.DB.sql,when='2026-10-17T11:00:00Z';
  const insert=db.prepare("INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,'completed','debit',?,'EUR','Lieferant','RE-00742',?,?,'{}',?)");
  const old=Number(insert.run(f.org,iban,randomUUID(),randomUUID(),5000,when,when,when).lastInsertRowid);
  for(let i=0;i<101;i++)insert.run(f.org,iban,randomUUID(),randomUUID(),2000,when,when,when);
  assert.equal((await f.call('/api/accounting/bank/classify','owner',{revisionId:old,version:0,category:'OPERATING_EXPENSE',note:'Betriebsausgabe geprüft'})).status,200);
  assert.equal((await (await f.call('/api/accounting/bank/review','owner')).json()).missingCount,102);
  db.prepare('INSERT INTO accounting_bank_automation_state VALUES(1,?)').run(new Date().toISOString());
  const doc=randomUUID(),ai={kind:'invoice',confidence:0.98,amountMinor:5000,documentDate:'2026-10-17',partner:'Beispiel GmbH',invoiceNumber:'RE-00742',currency:'USD',payment:'transfer'};
  db.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').run(doc,'Später.pdf','application/pdf','hash',52,when,'PANEL');
  db.prepare("INSERT INTO accounting_ai_reviews(document_id,status,result_json,attempted_at) VALUES(?,'READY',?,?)").run(doc,JSON.stringify(ai),when);
  const {bankAccountingBackground}=await import('../server/bank-accounting.mjs');
  const update=()=>db.prepare('UPDATE accounting_ai_reviews SET result_json=? WHERE document_id=?').run(JSON.stringify(ai),doc);
  assert.equal((await bankAccountingBackground(f.env)).skipped,true);
  ai.currency='EUR';ai.payment='cash';update();assert.equal((await bankAccountingBackground(f.env)).skipped,true);
  ai.payment='transfer';update();assert.equal((await bankAccountingBackground(f.env)).matched,1);
  const row=db.prepare('SELECT * FROM accounting_bank_classifications WHERE bank_revision_id=? ORDER BY version DESC LIMIT 1').get(old);
  assert.equal(row.document_id,doc);assert.equal(row.version,2);assert.match(row.note,/Betriebsausgabe geprüft/);
  assert.equal((await bankAccountingBackground(f.env)).skipped,true);
});

test('owner can inspect only the exact unclear Qonto attachment without retry, download, or status change',async t=>{
  const f=await fixture(t),providerId=randomUUID(),docId=randomUUID(),jobId=randomUUID(),date='2026-10-17T12:00:00.000Z',filename='Beleg-4711.pdf';
  await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(f.org,iban,providerId,'fixture','completed','debit',2500,'EUR','Reiniger','',date,date,'{}',date).run();
  const revision=(await f.env.DB.prepare('SELECT revision_id FROM accounting_bank_revisions').first()).revision_id;
  await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,0,?,?,?,?,?,?)').bind(docId,filename,'application/pdf','fixture',30,date,'PANEL').run();
  await f.env.DB.prepare('INSERT INTO accounting_bank_classifications VALUES(?,?,1,?,?,?,?,?)').bind(randomUUID(),revision,'OPERATING_EXPENSE',docId,'',date,'system').run();
  await f.env.DB.prepare('INSERT INTO accounting_bank_attachment_jobs VALUES(?,?,?,?,?,?)').bind(jobId,revision,docId,'UNKNOWN',date,'Zeitüberschreitung').run();
  const attachment={id:randomUUID(),file_name:filename,file_size:'30',file_content_type:'application/pdf',url:'https://synthetic.example.invalid/do-not-download'};
  let provider=Response.json({attachments:[attachment]}),calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;
    assert.equal(url,'https://thirdparty.qonto.com/v2/transactions/'+providerId+'/attachments');
    assert.equal(options.method??'GET','GET');
    assert.equal(options.redirect,'manual');
    return provider.clone();
  });
  const path='/api/accounting/bank/attachment-inspection';
  assert.equal((await f.call(path,'customer',{revisionId:revision})).status,403);
  assert.equal((await f.call(path,'owner',{revisionId:999})).status,409);
  assert.equal(calls,0);
  const read=await f.call(path,'owner',{revisionId:revision});
  assert.equal(read.status,200);
  assert.equal(read.headers.get('cache-control'),'no-store');
  const body=await read.json();
  assert.equal(body.attachedCount,1);
  assert.equal(body.metadataMatches,1);
  assert.match(body.message,/Original in Qonto vergleichen/);
  assert.doesNotMatch(JSON.stringify(body),/https:|beleg-4711|test-secret/i);
  provider=Response.json({attachments:[{...attachment,file_size:31}]});
  assert.equal((await (await f.call(path,'owner',{revisionId:revision})).json()).metadataMatches,0);
  provider=Response.json({attachments:[attachment,{...attachment,id:randomUUID()}]});
  assert.equal((await (await f.call(path,'owner',{revisionId:revision})).json()).metadataMatches,2);
  provider=Response.json({attachments:[attachment,attachment]});
  assert.equal((await f.call(path,'owner',{revisionId:revision})).status,502);
  provider=Response.json({errors:[{detail:'confidential-example'}]},{status:403});
  const denied=await f.call(path,'owner',{revisionId:revision});
  assert.equal(denied.status,409);
  assert.doesNotMatch(await denied.text(),/confidential-example/);
  await setting(f.env,'qontoOrganizationId',randomUUID());
  assert.equal((await f.call(path,'owner',{revisionId:revision})).status,409);
  assert.equal(calls,5);
  assert.equal((await f.env.DB.prepare('SELECT status FROM accounting_bank_attachment_jobs').first()).status,'UNKNOWN');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM accounting_bank_events').first()).n,0);
});

test('bank cards expose the Qonto inspection control only when upload status is unclear',async()=>{
  const {bankCard}=await import('../public/accounting.js');
  const card={revisionId:123,accountIban:iban,side:'debit',status:'completed',amountMinor:2500,currency:'EUR',attachment:{status:'UNKNOWN'}};
  assert.match(bankCard(card,[]),/data-qonto-attachment-inspection="123"/);
  assert.doesNotMatch(bankCard({...card,attachment:{status:'ACCEPTED'}},[]),/data-qonto-attachment-inspection/);
});

test('finance UI calls the inspection once and leaves the unclear label visible',async t=>{
  const {JSDOM}=await import('jsdom'),{mountAccounting}=await import('../public/accounting.js');
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main');
  t.after(()=>dom.window.close());
  const paths=[],card={revisionId:123,accountIban:iban,side:'debit',status:'completed',amountMinor:2500,currency:'EUR',attachment:{status:'UNKNOWN'}};
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    paths.push(path);
    if(path==='/api/accounting')return Response.json({documents:[]});
    if(path==='/api/accounting/bank')return Response.json({items:[card]});
    assert.equal(path,'/api/accounting/bank/attachment-inspection');
    assert.deepEqual(JSON.parse(options.body),{revisionId:123});
    return Response.json({message:'Bitte Original in Qonto vergleichen.'});
  });
  const control=mountAccounting(root,{section:'bank'});
  await control(()=>true);
  const button=root.querySelector('[data-qonto-attachment-inspection]');
  assert.ok(button);
  button.click();button.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(paths.filter(path=>path.endsWith('/attachment-inspection')).length,1);
  assert.match(root.querySelector('[role=status]').textContent,/Original in Qonto vergleichen/);
  assert.match(root.textContent,/Uploadstatus unklar/);
});
