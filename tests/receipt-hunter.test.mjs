import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createApplication} from '../server/application.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {collectReceiptHunterCandidates} from '../server/receipt-hunter.mjs';
import {permitsReceiptAutomation} from '../server/mailbox-policy.mjs';
import {prepareSupplierDrafts} from '../server/supplier-drafts.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {digest} from '../server/auth.mjs';

test('bank-driven intake searches eligible mail, WhatsApp and Cloud without uploading or duplicating originals',async t=>{
  const origin='https://panel.example.invalid',owner='test@example.invalid',files=new Map(),db=new PanelDatabase(':memory:');
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB:db,
    BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},
    ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>db.close());
  const app=await createApplication(env),token='f'.repeat(64),now='2026-11-24T11:00:00.000Z';
  db.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(token),owner,Date.now()+3600000,Date.now());
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));
  const config={qontoOrganizationId:randomUUID(),qontoAccounts:[{iban:'DE89370400440532013000'}]},price=11900;
  db.sql.prepare("INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,'completed','debit',?,'EUR','Reinigungsfirma','4711',?,?,'{}',?)")
    .run(config.qontoOrganizationId,config.qontoAccounts[0].iban,randomUUID(),'test',price,now,now,now);
  const bytes=value=>Buffer.from('%PDF-1.7\nSynthetic '+value+' invoice example\n%%EOF');
  const sha=b=>createHash('sha256').update(b).digest('hex');
  for(const [index,email] of [owner,'other@example.invalid'].entries()){
    const response=await call('/api/mailbox/settings',{create:index>0,email,username:email,imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true,password:'synthetic-fixture'});
    assert.equal(response.status,200,await response.clone().text());
  }
  db.sql.prepare('INSERT INTO mailbox_automation_policy VALUES(2,1,1,1)').run();
  const mailText=(subject,content)=>Buffer.from(['From: Reinigungsfirma <reinigungsfirma@example.invalid>','To: '+owner,'Subject: '+subject,
    'Message-ID: <'+randomUUID()+'@example.invalid>','Date: Tue, 24 Nov 2026 10:00:00 +0100','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="test-separator"','','--test-separator','Content-Type: text/plain','','Reinigungsfirma · EUR 119,00','--test-separator','Content-Type: application/pdf','Content-Disposition: attachment; filename="Dokument.pdf"','Content-Transfer-Encoding: base64','',content.toString('base64'),'--test-separator--'].join('\r\n'));
  await ingestMessage(env,mailText('Material 119,00',bytes('mail')),{uid:1,uidValidity:'gmail:fictional'}, {accountId:1,notify:false});
  await ingestMessage(env,mailText('Material 119,00',bytes('private')),{uid:1,uidValidity:'gmail:private'}, {accountId:2,notify:false});
  await ingestMessage(env,mailText('WG-000123 119,00',bytes('own')),{uid:2,uidValidity:'imap'}, {accountId:1,notify:false});
  const wa=randomUUID(),waFile=randomUUID(),waBytes=bytes('whatsapp');
  db.sql.prepare("INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id,media_name) VALUES(?,?,0,?,?,?,'Reinigungsfirma','document','EUR 119,00',?,?,?,'Dokument.pdf')")
    .run(wa,'wamid.synthetic','synthetic','491701234','sender',now,now,'1234');
  db.sql.prepare("INSERT INTO whatsapp_attachment_files VALUES(?,?,'application/pdf',?,?)").run(wa,waFile,waBytes.length,sha(waBytes));
  files.set(waFile,{body:waBytes});
  for(const [name,content] of [['Reinigungsfirma 119,00.pdf',bytes('cloud')],['Reinigungsfirma Kopie 119,00.pdf',waBytes]]){
    const id=randomUUID();files.set(id,{body:content});
    db.sql.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,0,'belege',?,'application/pdf',?,?,?,?)").run(id,name,content.length,sha(content),now,now);
  }
  // A noisy first page must not bury an older valid original.
  for(let i=0;i<165;i++){
    const content=bytes('unrelated-'+i),recent='2026-11-25T10:00:00.000Z';
    db.sql.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,0,'belege','Unrelated.pdf','application/pdf',?,?,?,?)")
      .run(randomUUID(),content.length,sha(content),recent,recent);
  }
  assert.equal((await collectReceiptHunterCandidates(env,config)).imported,3);
  assert.equal((await collectReceiptHunterCandidates(env,config)).imported,0);
  assert.deepEqual(db.sql.prepare('SELECT source FROM receipt_hunter_imports ORDER BY source').all().map(row=>row.source),['cloud','mail','whatsapp']);
  db.sql.prepare('INSERT INTO mailbox_automation_policy VALUES(1,1,0,1)').run();
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents d WHERE '+permitsReceiptAutomation).first()).n,2);
  env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  const docs=db.sql.prepare("SELECT document_id FROM receipt_hunter_imports WHERE source!='mail'").all();
  const details={kind:'invoice',ready:true,currency:'EUR',confidence:.99,invoiceNumber:'INV-4711',partner:'Reinigungsfirma',
    amountMinor:price,iban:'DE89370400440532013000',dueDate:'2026-12-01',documentDate:'2026-11-24',reference:'Referenz 4711'};
  for(const doc of docs)db.sql.prepare("INSERT INTO accounting_ai_reviews(document_id,status,attempted_at,result_json) VALUES(?,'READY',?,?)").run(doc.document_id,now,JSON.stringify(details));
  assert.equal((await prepareSupplierDrafts(env)).prepared,1);
  assert.equal((await prepareSupplierDrafts(env)).prepared,0);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM qonto_supplier_intake').first()).n,0,'draft generation never queues a provider submission');
  assert.equal(JSON.parse(db.sql.prepare('SELECT draft FROM qonto_supplier_drafts').get().draft).reference,'Referenz 4711');
  const {undoMiraAction}=await import('../server/ai/audit-log.mjs');
  const log=db.sql.prepare("SELECT id FROM mira_object_actions WHERE tool='supplier.draft.prepare'").get();
  assert.equal((await undoMiraAction(env,log.id,false)).ok,true);
  assert.equal((await prepareSupplierDrafts(env)).prepared,0,'a dismissed draft is not silently recreated');
  assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM qonto_supplier_drafts').get().n,0);

});
