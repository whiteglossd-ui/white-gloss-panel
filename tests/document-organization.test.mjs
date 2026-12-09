import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {assistantSchema} from '../server/assistant.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {organizePendingDocuments, documentOrganizationStatus} from '../server/document-organization.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {protect} from '../src/worker.mjs';

const origin='https://panel.white-gloss.de',owner='owner@example.invalid',at='2026-11-01T20:00:00Z';
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aNFkAAAAASUVORK5CYII=','base64');
const answer=(category='Vertrag',wg='WG-12345678',extra={})=>({
  status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({category,wg,confidence:0.98,uncertain:false,...extra})}]}]
});
async function fixture(t,{configured=true}={}){
  const db=new PanelDatabase(':memory:'),files=new Map(),calls=[];
  const env={DB:db,PANEL_ORIGIN:origin,CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),OWNER_EMAIL_SHA256:digest(owner),
    BUCKET:{get:async key=>files.get(key)??null},ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>db.close());
  async function configure(){
    const key=await protect(env,'synthetic-only');
    db.sql.prepare("INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,updated_at,provider) VALUES(1,?,'fixture-model',0,?,?,'openai')").run(key,at,at);
  }
  await assistantSchema(env);
  if(configured)await configure();
  const app=await createApplication(env),tokens={};
  for(const email of [owner,'customer@example.invalid']){
    tokens[email]=digest(randomUUID());
    db.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(tokens[email]),email,Date.now()+3600000,Date.now());
  }
  function call(path,body,email=owner){
    return app.fetch(new Request(origin+path,{method:body?'POST':'GET',
      headers:{origin,cookie:'__Host-wg-session='+tokens[email],'content-type':'application/json'},body:body?JSON.stringify(body):undefined}));
  }
  function order(wg,extra={}){
    const id=randomUUID();
    db.sql.prepare("INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,'Anfrage',?,?,'owner','fixture',0)")
      .run(id,wg,JSON.stringify(extra),at);
    return id;
  }
  function add(name,bytes,mime='application/pdf',synthetic=0){
    const id=randomUUID();
    db.sql.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)').run(id,synthetic,name,mime,createHash('sha256').update(bytes).digest('hex'),bytes.length,at,'PANEL');
    files.set(id,{body:new Uint8Array(bytes)});return 'accounting:'+id;
  }
  const get=id=>db.sql.prepare('SELECT * FROM document_organization WHERE document_key=?').get(id);
  env.ASSISTANT_ADAPTERS={analyze:async(_config,payload)=>{calls.push(payload);return answer();}};
  return {env,db:db.sql,calls,files,call,add,get,order,configure};
}
async function pdf(){
  const doc=await PDFDocument.create();
  doc.addPage().drawText('Vertrag WG-12345678, synthetische Testdaten');
  return Buffer.from(await doc.save());
}

test('owner can read organization settings without a provider request or changing a grant',async t=>{
  const f=await fixture(t);
  const before=await documentOrganizationStatus(f.env);
  const response=await f.call('/api/document-organization/settings');
  assert.equal(response.status,200);assert.deepEqual(await response.json(),before);
  assert.equal((await f.call('/api/document-organization/settings',undefined,'customer@example.invalid')).status,403);
  assert.deepEqual(await documentOrganizationStatus(f.env),before);
});

test('organizes historical and incoming neutral scans from private PDF and image bytes under the separate grant',async t=>{
  const f=await fixture(t),bytes=await pdf(),known=f.order('WG-12345678'),historical=f.add('Scan.pdf',bytes);
  const testId=f.add('Nur-Testdaten.pdf',bytes,'application/pdf',1);
  assert.equal((await documentOrganizationStatus(f.env)).providerState,'ready');
  assert.equal((await documentOrganizationStatus(f.env)).lastRun,null);
  assert.equal((await organizePendingDocuments(f.env)).processed,1);
  const {at:runAt,...counts}=(await documentOrganizationStatus(f.env)).lastRun;
  assert.ok(Number.isFinite(Date.parse(runAt)));
  assert.deepEqual(counts,{indexed:1,assigned:1,review:0,failed:0,providerState:'ready'});
  const newer=f.add('IMG_00023.png',image,'image/png');
  await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,2);
  const [document,photo]=f.calls.map(p=>p.input[0].content[1]);
  assert.equal(f.calls[0].store,false);
  assert.equal(document.type,'input_file');assert.equal(document.file_data,'data:application/pdf;base64,'+bytes.toString('base64'));
  assert.equal(photo.type,'input_image');assert.equal(photo.image_url,'data:image/png;base64,'+image.toString('base64'));
  for(const id of [historical,newer]){
    const r=f.get(id);assert.equal(r.actor,'ai');assert.equal(r.category,'Vertrag');assert.equal(r.order_id,known);assert.equal(r.basis,'content');
  }
  const list=await (await f.call('/api/documents')).json();
  assert.ok(list.documents.every(doc=>doc.organization.wg==='WG-12345678'));
  assert.equal(f.get(testId),undefined);
  assert.equal(f.db.prepare('SELECT data_approved FROM assistant_settings').get().data_approved,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM accounting_classifications').get().n,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM book_entries').get().n,0);
  assert.equal((await organizePendingDocuments(f.env)).processed,0);
});

test('missing, changed and unverified providers require separate approval; toggling contents processes formerly unavailable originals',async t=>{
  const f=await fixture(t,{configured:false}),id=f.add('Scan.pdf',await pdf());f.order('WG-12345678');
  assert.equal((await documentOrganizationStatus(f.env)).providerState,'unconfigured');
  assert.equal((await organizePendingDocuments(f.env)).processed,0);
  await f.configure();
  assert.equal((await documentOrganizationStatus(f.env)).providerState,'changed');
  assert.equal((await organizePendingDocuments(f.env)).processed,0);
  const settings='/api/document-organization/settings';
  assert.equal((await f.call(settings,{approveProvider:true},'customer@example.invalid')).status,403);
  assert.equal((await f.call(settings+'?test=true',{enabled:false})).status,409);
  f.db.prepare('UPDATE assistant_settings SET verified_at=NULL').run();
  assert.equal((await f.call(settings,{approveProvider:true})).status,409);
  f.db.prepare('UPDATE assistant_settings SET verified_at=?').run(at);
  assert.equal((await f.call(settings,{approveProvider:true})).status,200);
  await f.call(settings,{contents:false});await organizePendingDocuments(f.env);
  assert.equal(f.get(id).status,'review');assert.equal(f.calls.length,0);
  await f.call(settings,{contents:true});await organizePendingDocuments(f.env);
  assert.equal(f.get(id).status,'assigned');assert.equal(f.calls.length,1);
  f.db.prepare("UPDATE assistant_settings SET provider='compatible',base_url='https://ai.example.invalid'").run();
  assert.equal((await documentOrganizationStatus(f.env)).providerState,'changed');
  f.add('neuer Scan.pdf',await pdf());assert.equal((await organizePendingDocuments(f.env)).processed,0);
});

test('a manual correction during a leased run wins, concurrent maintenance sends a scan once, and stale forms are rejected',async t=>{
  const f=await fixture(t),id=f.add('Scan.pdf',await pdf()),known=f.order('WG-12345678');
  let started,release;
  const arriving=new Promise(resolve=>{started=resolve;}),resume=new Promise(resolve=>{release=resolve;});
  f.env.ASSISTANT_ADAPTERS.analyze=async(...args)=>{f.calls.push(args);started();await resume;return answer();};
  const run=organizePendingDocuments(f.env);await arriving;
  const second=await organizePendingDocuments(f.env);assert.equal(second.processed,0);
  const path='/api/document-organization/assign',change={id,version:f.get(id).version,category:'Lieferschein',wg:'WG-12345678'};
  assert.equal((await f.call(path,change)).status,200);assert.equal((await f.call(path,change)).status,409);
  release();await run;
  const row=f.get(id);assert.equal(row.actor,'owner');assert.equal(row.category,'Lieferschein');assert.equal(row.order_id,known);
  assert.equal((await organizePendingDocuments(f.env)).processed,0);assert.equal(f.calls.length,1);
});

test('restricted references, review deployment and invalid originals do not enter provider requests',async t=>{
  const f=await fixture(t),bytes=await pdf(),blocked=f.order('WG-111111',{recordsRestriction:{status:'blocked'}});
  const id=f.add('Vertrag_WG-111111.pdf',bytes),wrongType=f.add('IMG_001.png',Buffer.from('<html>fake</html>'),'image/png');
  f.env.WHATSAPP_REVIEW_MODE='true';await organizePendingDocuments(f.env);
  assert.equal(f.get(id),undefined);
  f.env.WHATSAPP_REVIEW_MODE='false';await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,0);assert.equal(f.get(id).status,'review');assert.equal(f.get(id).order_id,null);assert.ok(blocked);
  assert.equal(f.get(wrongType).status,'review');
});

test('revoking permission during an original read prevents transmission; a later grant resumes the pending job',async t=>{
  const f=await fixture(t),bytes=await pdf(),id=f.add('Scan.pdf',bytes);f.order('WG-12345678');
  const original=f.env.BUCKET.get;
  f.env.BUCKET.get=async key=>{await f.call('/api/document-organization/settings',{enabled:false});return original(key);};
  await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,0);assert.equal(f.get(id).status,'pending');
  assert.equal((await organizePendingDocuments(f.env)).skipped,true);
  f.env.BUCKET.get=original;await f.call('/api/document-organization/settings',{enabled:true});
  await organizePendingDocuments(f.env);assert.equal(f.get(id).actor,'ai');
});

test('transient failures retry with backoff; low-confidence results and conflicting references stay available for review',async t=>{
  const f=await fixture(t),bytes=await pdf(),id=f.add('Scan_WG-111111.pdf',bytes);
  f.order('WG-111111');f.order('WG-222222');
  f.env.ASSISTANT_ADAPTERS.analyze=async()=>{throw Error('simulated service outage');};
  await organizePendingDocuments(f.env);
  assert.equal(f.get(id).status,'failed');assert.equal(f.get(id).attempts,1);assert.equal((await organizePendingDocuments(f.env)).processed,0);
  const retry={id,version:f.get(id).version};
  assert.equal((await f.call('/api/document-organization/retry',retry)).status,200);
  assert.equal((await f.call('/api/document-organization/retry',retry)).status,409);
  f.env.ASSISTANT_ADAPTERS.analyze=async()=>answer('Vertrag','WG-222222');
  await organizePendingDocuments(f.env);assert.equal(f.get(id).status,'review');assert.equal(f.get(id).order_id,null);
  const ambiguous=f.add('IMG_003.png',image,'image/png');
  f.env.ASSISTANT_ADAPTERS.analyze=async()=>answer('Vertrag','WG-222222',{confidence:0.4,uncertain:true});
  await organizePendingDocuments(f.env);assert.equal(f.get(ambiguous).status,'review');assert.equal(f.get(ambiguous).category,'');assert.equal(f.get(ambiguous).order_id,null);
});

test('uses a late receipt review for the actual category and inspects the original for a remaining WG link',async t=>{
  const f=await fixture(t),id=f.add('Scan.pdf',await pdf()),linked=f.order('WG-12345678');
  const settings='/api/document-organization/settings';
  await f.call(settings,{contents:false});
  await organizePendingDocuments(f.env);assert.equal(f.get(id).status,'review');
  f.db.prepare("INSERT INTO accounting_ai_reviews(document_id,status,attempted_at,result_json) VALUES(?,'READY',?,?)").run(
    id.slice('accounting:'.length),at,JSON.stringify({kind:'invoice',ready:true}));
  await f.call(settings,{contents:true});await organizePendingDocuments(f.env);
  const row=f.get(id);
  assert.equal(f.calls.length,1);assert.equal(row.category,'Rechnung');assert.equal(row.order_id,linked);
  assert.equal(row.actor,'source');assert.equal(row.basis,'content');
});

test('rechecking after private archive reads catches a newly restricted inferred order',async t=>{
  const f=await fixture(t),id=f.add('Vertrag_WG-12345678.pdf',await pdf()),linked=f.order('WG-12345678');
  const original=f.env.BUCKET.get;
  f.env.BUCKET.get=async key=>{
    f.db.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').run(JSON.stringify({recordsRestriction:{status:'blocked'}}),linked);
    return original(key);
  };
  await organizePendingDocuments(f.env);assert.equal(f.calls.length,0);
  await organizePendingDocuments(f.env);assert.equal(f.get(id).status,'review');assert.equal(f.get(id).order_id,null);
});

test('metadata mode only sends descriptive filenames and never links an invented response reference',async t=>{
  const f=await fixture(t);f.order('WG-12345678');
  const id=f.add('Firmenvertrag.pdf',await pdf());
  await f.call('/api/document-organization/settings',{contents:false});
  await organizePendingDocuments(f.env);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].input[0].content.length,1);
  assert.equal(f.get(id).category,'Vertrag');assert.equal(f.get(id).order_id,null);
  assert.equal(f.get(id).basis,'metadata');
});

test('indexed official notices route to Behördenpost with a single absolute deadline task, never to receipts',async t=>{
  const f=await fixture(t,{configured:false});
  const first=f.add('Steuer.pdf',Buffer.from('%PDF-1.6 Test 1'));
  const second=f.add('Anhörung.pdf',Buffer.from('%PDF-1.6 Test 2'));
  const invoice=f.add('Rechnung.pdf',Buffer.from('%PDF-1.6 Test 3'));
  const addIndex=(key,body)=>{
    const row=f.db.prepare('SELECT sha256,filename FROM accounting_documents WHERE id=?').get(key.split(':')[1]);
    f.db.prepare("INSERT INTO cloud_catalog_text(document_key,sha256,status,at) VALUES(?,?,'done',?)").run(key,row.sha256,at);
    f.db.prepare('INSERT INTO cloud_search(doc_key,synthetic,name,body) VALUES(?,0,?,?)').run(key,row.filename,body);
  };
  addIndex(first,'Finanzamt Böblingen\nSteuerbescheid\nBitte antworten bis 7. Januar 2027.');
  addIndex(second,'Landratsamt Böblingen\nAnhörung\nInnerhalb von zwei Wochen antworten.');
  addIndex(invoice,'Rechnung Nr. 1 an das Finanzamt\nRechnungsnummer: 1\nzahlbar bis 2027-01-08');
  await organizePendingDocuments(f.env);
  await organizePendingDocuments(f.env);
  for(const key of [first,second])assert.equal(f.get(key).category,'Behördenpost');
  assert.notEqual(f.get(invoice).category,'Behördenpost');
  const tasks=f.db.prepare('SELECT due_date FROM mail_tasks').all();
  assert.equal(tasks.length,1);assert.equal(tasks[0].due_date,'2027-01-07');
  assert.equal(f.calls.length,0);
  const {listFolder}=await import('../server/cloud.mjs');
  const folder=await listFolder(f.env,'behoerdenpost',0);
  assert.deepEqual(folder.auto.items.map(file=>file.id).sort(),[first,second].sort());
  assert.equal((await listFolder(f.env,'belege',0)).auto.items.some(file=>file.id===first),false);
});
