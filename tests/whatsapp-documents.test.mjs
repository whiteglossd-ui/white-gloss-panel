import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash,randomBytes} from 'node:crypto';
import {createApplication} from '../server/application.mjs';
import {PanelDatabase} from '../server/storage.mjs';
import {digest} from '../server/auth.mjs';
import {phoneKey} from '../src/customers.mjs';
import {JSDOM} from 'jsdom';
import {mountWhatsApp} from '../public/whatsapp.js';
import {listAdvisorFinance} from '../server/advisor-finance.mjs';
import {processWhatsAppDocumentImports,ingestWhatsAppWebhook} from '../server/whatsapp.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const config={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-private-access',appSecret:'synthetic-private-app',verifyToken:'synthetic-private-verify'};
const sender='491700000001',other='491700000002',pdf=Buffer.from('%PDF-1.7\nsynthetic receipt original only\n%%EOF');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t,{download}={}){
  const files=new Map(),downloads=[];
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')},WHATSAPP_ADAPTERS:{async check(){return {id:config.phoneNumberId};},async downloadDocument(settings,id){downloads.push({settings,id});return download?download(settings,id):{mime:'application/pdf',bytes:pdf};}}};
  t.after(()=>env.DB.close());const app=await createApplication(env),tokens={};
  for(const [role,email] of [['owner',owner],['customer','customer@example.invalid']]){tokens[role]=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(tokens[role]),email,Date.now()+3600000,Date.now()).run();}
  const call=(path,input,role='owner',requestOrigin=origin)=>app.fetch(new Request(origin+path,{method:input===undefined?'GET':'POST',headers:{origin:requestOrigin,cookie:'__Host-wg-session='+tokens[role],...(input===undefined?{}:{'Content-Type':'application/json'})},body:input===undefined?undefined:JSON.stringify(input)}));
  assert.equal((await call('/api/whatsapp/settings',config)).status,200);assert.equal((await call('/api/whatsapp/check',{})).status,200);
  async function incoming(id,{from=sender,mime='application/pdf',checksum=sha(pdf),synthetic=false,type='document',phoneNumberId=config.phoneNumberId}={}){
    const mediaId='media-'+id,raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phoneNumberId},messages:[{id:'wamid.'+id,from,timestamp:String(Math.floor(Date.now()/1000)),type,[type]:{id:mediaId,mime_type:mime,filename:'Beleg-'+id+'.pdf',sha256:checksum}}]}}]}]})),signature='sha256='+createHmac('sha256',config.appSecret).update(raw).digest('hex');
    if(synthetic)await ingestWhatsAppWebhook(env,raw,signature,{synthetic:true});else{const response=await app.fetch(new Request(origin+'/api/whatsapp/webhook',{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':signature},body:raw}));assert.equal(response.status,200,await response.text());}
    return env.DB.prepare('SELECT * FROM whatsapp_messages WHERE provider_message_id=? AND synthetic=?').bind('wamid.'+id,synthetic?1:0).first();
  }
  const importFile=(message,extra={},role='owner')=>call('/api/whatsapp/documents/import',{messageId:message.id,confirmed:true,...extra},role);
  const source=(enabled=true,from=sender)=>call('/api/whatsapp/documents/source',{conversationKey:phoneKey('+'+from),enabled,confirmed:true});
  return {env,app,call,incoming,importFile,source,files,downloads};
}
test('manual WhatsApp receipt import is private, immutable, traceable and idempotent',async t=>{
  const f=await fixture(t),m=await f.incoming('manual');assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);assert.equal(f.downloads.length,0);
  assert.equal((await f.importFile(m,{confirmed:false})).status,400);assert.equal((await f.importFile(m,{},'customer')).status,403);
  assert.equal((await f.call('/api/whatsapp/documents/import',{messageId:m.id,confirmed:true},'owner','https://untrusted.example.invalid')).status,403);
  const first=await (await f.importFile(m)).json(),second=await (await f.importFile(m)).json();assert.equal(first.ok,true);assert.equal(second.import.documentId,first.import.documentId);assert.equal(f.downloads.length,1);
  const docs=(await (await f.call('/api/accounting')).json()).documents;assert.equal(docs.length,1);assert.equal(docs[0].source,'WHATSAPP');assert.equal(docs[0].advisorShared,false);assert.equal(docs[0].classification,null);assert.equal(docs[0].sha256,sha(pdf));assert.equal((await listAdvisorFinance(f.env,'documents')).items.length,0);
  assert.deepEqual(Buffer.from(await (await f.call('/api/accounting/document/'+first.import.documentId)).arrayBuffer()),pdf);
  const view=await (await f.call('/api/whatsapp?conversation='+m.conversation_key)).json();assert.equal(view.messages[0].receiptImport.state,'imported');assert.equal(view.messages[0].receiptEligible,true);assert.equal(view.receiptSource.enabled,false);
  assert.equal((await f.env.DB.prepare('SELECT count(*) n FROM orders').first()).n,0);assert.equal((await f.env.DB.prepare('SELECT count(*) n FROM jobs').first()).n,0);
  await assert.rejects(f.env.DB.prepare('DELETE FROM whatsapp_document_imports').run(),/nicht gelöscht/);await assert.rejects(f.env.DB.prepare("UPDATE whatsapp_document_imports SET state='pending'").run(),/unveränderlich/);
});
test('automatic import requires selected sender, imports only future attachments and never backfills',async t=>{
  const f=await fixture(t);await f.incoming('before');assert.equal((await f.source()).status,200);const after=await f.incoming('after'),stranger=await f.incoming('stranger',{from:other});
  const result=await processWhatsAppDocumentImports(f.env);assert.equal(result.imported,1);assert.equal(f.downloads.length,1);assert.equal(f.downloads[0].id,after.media_id);
  assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);assert.equal(await f.env.DB.prepare('SELECT 1 FROM whatsapp_document_imports WHERE message_id=?').bind(stranger.id).first(),null);
  await f.source(false);await f.incoming('disabled');assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);
  await f.source(true);assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);await f.incoming('after-reenable');assert.equal((await processWhatsAppDocumentImports(f.env)).imported,1);
});
test('simultaneous imports share a persisted claim and failed provider reads can be retried safely',async t=>{
  let release;const pending=new Promise(resolve=>release=resolve);let mode='wait';const f=await fixture(t,{download:async()=>{if(mode==='wait')await pending;if(mode==='fail')throw Error('provider secret synthetic-private-access');return {bytes:pdf,mime:'application/pdf'};}}),m=await f.incoming('race');
  const first=f.importFile(m);for(let i=0;i<100&&!f.downloads.length;i++)await new Promise(resolve=>setTimeout(resolve,1));assert.equal(f.downloads.length,1);
  const second=await (await f.importFile(m)).json();assert.equal(second.import.state,'processing');assert.equal(f.downloads.length,1);release();assert.equal((await (await first).json()).import.state,'imported');
  mode='fail';const failed=await f.incoming('failure'),response=await f.importFile(failed),raw=await response.text();assert.equal(raw.includes(config.accessToken),false);assert.equal(JSON.parse(raw).import.state,'failed');assert.equal(f.files.size,1);
  mode='ok';const retried=await (await f.importFile(failed)).json();assert.equal(retried.import.state,'imported');assert.equal(retried.import.attempts,2);assert.equal(f.files.size,2);
});
for(const kind of ['wrong-hash','wrong-mime','bad-signature','too-large'])test('invalid receipt is rejected without archive write: '+kind,async t=>{
  const f=await fixture(t,{download:async()=>({mime:kind==='wrong-mime'?'image/jpeg':'application/pdf',bytes:kind==='too-large'?Buffer.alloc(12*1024*1024+1):kind==='bad-signature'?Buffer.alloc(100,1):pdf})});
  const m=await f.incoming(kind,{checksum:kind==='wrong-hash'?'0'.repeat(64):sha(pdf)}),result=await (await f.importFile(m)).json();assert.equal(result.import.state,'failed');assert.match(result.import.error,/ungültig/);assert.equal(f.files.size,0);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,0);
});
test('source withdrawal and connection change during download prevent archival',async t=>{
  let during;const f=await fixture(t,{download:async()=>{await during();return {mime:'application/pdf',bytes:pdf};}});await f.incoming('initial');await f.source();await f.incoming('source-withdraw');during=()=>f.source(false);const processed=await processWhatsAppDocumentImports(f.env);assert.equal(processed.failed,1);assert.equal(f.files.size,0);
  const m=await f.incoming('connection-change');during=()=>f.call('/api/whatsapp/settings',{...config,accessToken:'replacement'});const result=await (await f.importFile(m)).json();assert.equal(result.import.state,'failed');assert.equal(f.files.size,0);
});
test('synthetic message cannot be selected through the live import path',async t=>{
  const f=await fixture(t),m=await f.incoming('test-only',{synthetic:true});assert.equal((await f.importFile(m)).status,404);assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);assert.equal(f.downloads.length,0);
  const result=await (await f.call('/api/whatsapp/documents/import?test=true',{messageId:m.id,confirmed:true})).json();assert.equal(result.import.state,'imported');assert.equal((await (await f.call('/api/accounting')).json()).documents.length,0);assert.equal((await (await f.call('/api/accounting?test=true')).json()).documents.length,1);
});
test('expired processing claims recover without another receipt identity, unsupported MIME never downloads',async t=>{
  let failed=true;const f=await fixture(t,{download:async()=>{if(failed)throw Error('temporary outage');return {mime:'application/pdf',bytes:pdf};}}),m=await f.incoming('recover');
  assert.equal((await (await f.importFile(m)).json()).import.state,'failed');
  await f.env.DB.prepare("UPDATE whatsapp_document_imports SET state='processing',attempt_token='abandoned',lease_until=? WHERE message_id=?").bind(Date.now()-1,m.id).run();failed=false;
  assert.equal((await processWhatsAppDocumentImports(f.env)).imported,1);assert.equal((await processWhatsAppDocumentImports(f.env)).processed,0);assert.equal(f.files.size,1);
  const before=f.downloads.length,bad=await f.incoming('invalid-mime',{mime:'__proto__'});assert.equal((await f.importFile(bad)).status,415);assert.equal(f.downloads.length,before);
});
test('automatic queue discovers new candidates beyond its first bounded batch',async t=>{
  const f=await fixture(t);await f.incoming('source');await f.source();
  for(let i=0;i<101;i++)await f.incoming('batch-'+i);
  assert.equal((await processWhatsAppDocumentImports(f.env)).imported,5);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_document_imports').first()).n,100);
  assert.equal((await processWhatsAppDocumentImports(f.env)).imported,5);assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_document_imports').first()).n,101);
});
test('real media reader fixes provider hosts, refuses redirects and enforces provider identity',async t=>{
  const f=await fixture(t),m=await f.incoming('http');delete f.env.WHATSAPP_ADAPTERS.downloadDocument;const requests=[];
  let mode='external';t.mock.method(globalThis,'fetch',async(url,options)=>{requests.push({url,options});if(mode==='redirect')return new Response(null,{status:302,headers:{Location:'https://other.example.invalid/token'}});if(String(url).startsWith('https://graph.facebook.com/'))return Response.json({id:m.media_id,url:mode==='external'?'https://other.example.invalid/secret':'https://lookaside.fbsbx.com/file',mime_type:'application/pdf',sha256:sha(pdf)});return new Response(pdf,{headers:{'Content-Type':'application/pdf'}});});
  assert.equal((await (await f.importFile(m)).json()).import.state,'failed');assert.equal(requests.length,1);assert.equal(requests[0].options.redirect,'manual');
  mode='redirect';assert.equal((await (await f.importFile(m)).json()).import.state,'failed');assert.equal(requests.length,2);
  mode='valid';assert.equal((await (await f.importFile(m)).json()).import.state,'imported');assert.equal(requests.length,4);assert.equal(requests[3].options.redirect,'manual');assert.equal(String(requests[3].url),'https://lookaside.fbsbx.com/file');
});
test('WhatsApp screen exposes deliberate receipt import and explicit per-sender future-only automation',async t=>{
  const f=await fixture(t),m=await f.incoming('screen'),dom=new JSDOM('<main id="root"></main>',{url:origin}),w=dom.window,previous=new Map(),calls=[];
  for(const [name,value] of Object.entries({window:w,document:w.document,location:w.location,FormData:w.FormData,fetch:async(url,options={})=>{calls.push(url);const parsed=new URL(url,origin);return f.call(parsed.pathname+parsed.search,options.body?JSON.parse(options.body):undefined);}})){previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  t.after(()=>{w.close();for(const [name,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
  const root=w.document.querySelector('#root'),settle=async()=>{for(let i=0;i<20;i++)await new Promise(resolve=>setTimeout(resolve,1));};
  mountWhatsApp(root,{conversationKey:m.conversation_key});await settle();assert.equal(f.downloads.length,0);
  const form=root.querySelector('[data-wa-receipt-source]');assert.ok(form);assert.equal(form.elements.enabled.checked,false);assert.match(form.textContent,/Künftige/);
  form.elements.enabled.checked=true;form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await settle();assert.equal(root.querySelector('[data-wa-receipt-source] input').checked,true);assert.equal(f.downloads.length,0);
  const button=root.querySelector('[data-wa-receipt]');assert.ok(button);button.click();button.click();await settle();assert.equal(calls.filter(url=>url.includes('/documents/import')).length,1);assert.equal(f.downloads.length,1);
  assert.match(root.textContent,/Als interner Beleg gespeichert/);assert.equal(root.querySelector('[data-wa-receipt]'),null);assert.equal((await listAdvisorFinance(f.env,'documents')).items.length,0);
});
