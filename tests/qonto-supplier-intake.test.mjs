import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {createApplication} from '../server/application.mjs';
import {autoLinkBankDocuments} from '../server/bank-accounting.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {mountAccounting} from '../public/accounting.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',iban='DE89370400440532013000',date='2026-11-24T10:00:00Z';
const path='/api/accounting/qonto-supplier-intake';
const invoiceNumber='TEST-005', clearSearch=()=>Response.json({supplier_invoices:[],meta:{current_page:1,next_page:null,total_count:0}});
async function fixture(t){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,5).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async get(id){return files.get(id)??null;},async put(){},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),org=randomUUID();
  for(const [key,value] of Object.entries({qontoLogin:'fixture',qontoKey:await protect(env,'supplier-fixture-key'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban}]}))await setting(env,key,value);
  const sessions={};
  for(const email of [owner,'customer@example.invalid']){
    const token=randomBytes(32).toString('hex');
    await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(token),email,Date.now()+3600000,Date.now()).run();
    sessions[email]='__Host-wg-session='+token;
  }
  const call=(query=path,body,role=owner,requestOrigin=origin)=>app.fetch(new Request(origin+query,{method:body===undefined?'GET':'POST',headers:{origin:requestOrigin,cookie:sessions[role],...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  async function seed(mark,synthetic=0,source='email',name='Rechnung.pdf'){
    const id=randomUUID(),bytes=Buffer.from('%PDF-1.7\nSynthetic fixture '+mark+'\n%%EOF'),hash=createHash('sha256').update(bytes).digest('hex');
    files.set(id,{body:bytes});
    await env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').bind(id,synthetic,name,'application/pdf',hash,bytes.length,date,'PANEL').run();
    await env.DB.prepare('INSERT INTO accounting_events(document_id,at,actor,action,payload) VALUES(?,?,?,?,?)').bind(id,date,source,'RECEIVED','{}').run();
    return {id,bytes,hash};
  }
  return {env,call,seed,org};
}

test('Qonto supplier intake is off by default, owner-only, explicit and does not accept test records',async t=>{
  const f=await fixture(t),doc=await f.seed('fixture'),testDoc=await f.seed('isolated',1);
  t.mock.method(globalThis,'fetch',()=>{throw Error('Qonto must not be contacted');});
  assert.deepEqual(await (await f.call()).json(),{enabled:false});
  assert.equal((await f.call(path,{documentId:doc.id,invoiceNumber,confirmedUnpaid:true})).status,409);
  f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  assert.equal((await f.call(path,{documentId:doc.id,invoiceNumber,confirmedUnpaid:true},'customer@example.invalid')).status,403);
  assert.equal((await f.call(path,{documentId:doc.id,invoiceNumber,confirmedUnpaid:true},owner,'https://foreign.example.invalid')).status,403);
  assert.equal((await f.call(path,{documentId:doc.id})).status,400);
  assert.equal((await f.call(path,{documentId:testDoc.id,invoiceNumber,confirmedUnpaid:true})).status,404);
  assert.equal((await f.call(path+'?test=true',{documentId:doc.id,invoiceNumber,confirmedUnpaid:true})).status,403);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM qonto_supplier_intake').first()).n,0);
});

test('one approved PDF reaches the Qonto review endpoint and identical Email/WhatsApp copies never go twice',async t=>{
  const f=await fixture(t);f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const mail=await f.seed('duplicate',0,'email'),wa=await f.seed('duplicate',0,'whatsapp','Anders-benannt.pdf');
  const remoteId=randomUUID();let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const target=new URL(url);
    if(target.pathname==='/v2/supplier_invoices'){
      assert.equal(options.method,undefined);
      assert.equal(target.searchParams.get('query'),invoiceNumber);
      assert.equal(target.searchParams.get('query_fields'),'invoice_number,file_name');
      assert.equal(options.body,undefined);
      return clearSearch();
    }
    calls++;
    assert.equal(url,'https://thirdparty.qonto.com/v2/supplier_invoices/bulk');
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'manual');
    assert.equal(options.body.get('skip_attachment_matcher'),'true');
    assert.match(options.body.get('supplier_invoices[][idempotency_key]'),/^[0-9a-f-]{36}$/);
    const file=options.body.get('supplier_invoices[][file]');
    assert.equal(file.type,'application/pdf');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()),mail.bytes);
    return Response.json({supplier_invoices:[{id:remoteId,organization_id:f.org,status:'to_review'}],errors:[]});
  });
  const result=await f.call(path,{documentId:mail.id,invoiceNumber,confirmedUnpaid:true});
  assert.equal(result.status,200);
  assert.match((await result.json()).message,/Keine Zahlung ausgelöst/);
  assert.equal((await (await f.call(path,{documentId:wa.id,invoiceNumber,confirmedUnpaid:true})).json()).status,'ACCEPTED');
  assert.equal((await f.env.DB.prepare('SELECT supplier_invoice_id FROM qonto_supplier_intake').first()).supplier_invoice_id,remoteId);
  assert.deepEqual((await (await f.call()).json()).documents.map(doc=>doc.state),['ACCEPTED','ACCEPTED']);
  assert.equal(calls,1);
});

test('HTTP 200 errors and ambiguous responses do not confirm or retry; pending bank uploads stay on their own path',async t=>{
  const f=await fixture(t);f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const bad=await f.seed('rejected'),unknown=await f.seed('unknown'),bank=await f.seed('bank'),id=randomUUID(),providerId=randomUUID();
  await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(f.org,iban,providerId,'fixture','completed','debit',2500,'EUR','Reiniger','',date,date,'{}',date).run();
  const revision=await f.env.DB.prepare('SELECT * FROM accounting_bank_revisions').first();
  await f.env.DB.prepare('INSERT INTO accounting_bank_attachment_jobs VALUES(?,?,?,?,?,?)').bind(id,revision.revision_id,bank.id,'PENDING',date,'Prüfen').run();
  let calls=0;
  t.mock.method(globalThis,'fetch',url=>{
    if(new URL(url).pathname==='/v2/supplier_invoices')return clearSearch();
    calls++;
    if(calls===1)return Response.json({supplier_invoices:[],errors:[{code:'invalid_file',detail:'private-provider-detail'}]});
    throw Error('timeout after provider might have accepted');
  });
  const result=await f.call(path,{documentId:bad.id,invoiceNumber,confirmedUnpaid:true});
  const data=await result.json();
  assert.equal(data.status,'REJECTED');
  assert.doesNotMatch(JSON.stringify(data),/private-provider-detail/);
  assert.equal((await (await f.call(path,{documentId:unknown.id,invoiceNumber,confirmedUnpaid:true})).json()).status,'UNKNOWN');
  assert.equal((await (await f.call(path,{documentId:unknown.id,invoiceNumber,confirmedUnpaid:true})).json()).status,'UNKNOWN');
  assert.equal((await f.call(path,{documentId:bank.id,invoiceNumber,confirmedUnpaid:true})).status,409);
  assert.equal(await autoLinkBankDocuments(f.env,{qontoLogin:'fixture',qontoKey:'fixture'},[{row:{...revision,prior_version:0},matches:[{id:unknown.id,sha256:unknown.hash}]}]),0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM accounting_bank_classifications').first()).n,0);
  assert.equal(calls,2);
});

test('connection state reflects a denied supplier write, never infers it from a successful read and resets on key change',async t=>{
  const f=await fixture(t);f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const doc=await f.seed('observer'),requested=[];
  t.mock.method(globalThis,'fetch',(url,options)=>{
    requested.push(options.method??'GET');
    return new URL(url).pathname==='/v2/supplier_invoices'?clearSearch():Response.json({errors:[{code:'forbidden'}]},{status:403});
  });
  const status=async()=>((await (await f.call('/api/ki-assistent/connections')).json()).rows.find(item=>item.scope==='supplier_invoice.write'));
  assert.equal((await status()).state,'unchecked');assert.deepEqual(requested,[]);
  assert.equal((await (await f.call(path,{documentId:doc.id,invoiceNumber,confirmedUnpaid:true})).json()).status,'REJECTED');
  const denied=await status();assert.equal(denied.state,'error');assert.match(denied.hint,/supplier_invoice\.write/);
  assert.doesNotMatch(JSON.stringify(denied),/supplier-fixture-key/);
  await setting(f.env,'qontoKey',await protect(f.env,'synthetic-replacement-key'));
  assert.equal((await status()).state,'unchecked');assert.deepEqual(requested,['GET','POST']);
});

test('supplier PDF transfer is an explicit action inside the existing receipt UI',async t=>{
  const documentId=randomUUID(),dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main');
  t.after(()=>dom.window.close());
  let sent=0,accepted=false;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('?exceptions=true'))return Response.json({documents:[{id:documentId,filename:'Rechnung.pdf',mime:'application/pdf',receivedAt:date,size:800,folder:'review'}]});
    assert.equal(url,path);
    if(options.method==='GET')return Response.json({enabled:true,documents:[{id:documentId,state:accepted?'ACCEPTED':null}]});
    assert.deepEqual(JSON.parse(options.body),{documentId,invoiceNumber,confirmedUnpaid:true});
    sent++;accepted=true;
    return Response.json({status:'ACCEPTED',message:'Original zur Prüfung erfasst.'});
  });
  const reload=mountAccounting(root,{section:'receipts'});
  await reload(()=>true);
  const form=root.querySelector('[data-qonto-supplier-intake]');
  assert.ok(form);
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(sent,0);
  form.elements.unpaid.checked=true;
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(sent,0);
  form.elements.invoiceNumber.value=invoiceNumber;
  form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(sent,1);
  assert.match(root.textContent,/In Qonto zur Prüfung erfasst/);
  assert.equal(root.querySelector('[data-qonto-supplier-intake]'),null);
});


test('supplier import stops on a remote match or inconclusive Qonto search before any claim or upload',async t=>{
  const f=await fixture(t);f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const doc=await f.seed('remote-match');
  let steps=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(new URL(url).pathname,'/v2/supplier_invoices');
    assert.equal(options.method,undefined);
    assert.equal(options.body,undefined);
    steps++;
    if(steps===1)return Response.json({supplier_invoices:[{invoice_number:invoiceNumber,status:'paid',private:'hidden'}],meta:{current_page:1,next_page:null,total_count:1}});
    if(steps===2)return Response.json({supplier_invoices:[],meta:{current_page:1,next_page:2,total_count:1}});
    return new Response('private provider text',{status:503});
  });
  const payload={documentId:doc.id,invoiceNumber,confirmedUnpaid:true};
  assert.equal((await f.call(path,{...payload,invoiceNumber:''})).status,400);
  const duplicate=await f.call(path,payload);
  assert.equal(duplicate.status,409);
  const duplicateMessage=await duplicate.text();
  assert.match(duplicateMessage,/möglichen Treffer/);
  assert.doesNotMatch(duplicateMessage,/hidden|paid|TEST-005/);
  const partial=await f.call(path,payload);assert.equal(partial.status,502);
  const unavailable=await f.call(path,payload);assert.equal(unavailable.status,502);
  assert.doesNotMatch(await unavailable.text(),/private provider text/);
  assert.equal(steps,3);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) AS n FROM qonto_supplier_intake').first()).n,0);
});

test('Mira supplier intake stages only a prepared PDF and requires the unchanged document review',async t=>{
  const f=await fixture(t);f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const doc=await f.seed('mira-approved'),root='/api/ki-assistent';
  const draft={supplier:'Reiniger GmbH',invoiceNumber,iban,amountMinor:2500,dueDate:'2026-12-03',reference:invoiceNumber,currency:'EUR'};
  const stage=(query='')=>f.call(root+'/plan'+query,{text:'Lieferantenentwurf übergeben: '+doc.id,confirmed:true});
  assert.equal((await stage()).status,404);
  await f.env.DB.prepare('INSERT INTO qonto_supplier_drafts VALUES(?,?,?,?)').bind(doc.id,'test-identity',JSON.stringify(draft),date).run();
  let writes=0,reads=0;
  t.mock.method(globalThis,'fetch',(url)=>{
    if(new URL(url).pathname==='/v2/supplier_invoices'){reads++;return clearSearch();}
    writes++;
    return Response.json({supplier_invoices:[{id:randomUUID(),organization_id:f.org,status:'to_review'}],errors:[]});
  });
  assert.equal((await stage('?test=true')).status,409);
  const staged=await stage();assert.equal(staged.status,200,await staged.clone().text());
  const preview=await staged.json();assert.equal(preview.approval.tool,'supplier.document.submit');
  assert.match(preview.plan.reply,/Keine Zahlung/i);
  assert.deepEqual([reads,writes],[0,0]);
  const confirm=id=>f.call(root+'/confirm',{id,confirmed:true});
  await f.env.DB.prepare('UPDATE qonto_supplier_drafts SET draft=? WHERE document_id=?').bind(JSON.stringify({...draft,amountMinor:3000}),doc.id).run();
  assert.equal((await confirm(preview.approval.id)).status,409);
  assert.deepEqual([reads,writes],[0,0]);
  const next=(await (await stage()).json()).approval.id;
  assert.equal((await confirm(next)).status,200);
  assert.equal((await confirm(next)).status,200);
  assert.deepEqual([reads,writes],[1,1]);
});
