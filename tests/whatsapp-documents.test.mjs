import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash,randomBytes} from 'node:crypto';
import {createApplication} from '../server/application.mjs';
import {PanelDatabase,PrivateBucket} from '../server/storage.mjs';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {digest} from '../server/auth.mjs';
import {phoneKey} from '../src/customers.mjs';
import {JSDOM} from 'jsdom';
import {mountWhatsApp} from '../public/whatsapp.js';
import {listAdvisorFinance} from '../server/advisor-finance.mjs';
import {stripCustomerPhoto} from '../server/kundenfoto-metadaten.mjs';
import {processWhatsAppDocumentImports,ingestWhatsAppWebhook,readWhatsAppOriginal,retainRecentWhatsAppAttachments} from '../server/whatsapp.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const config={phoneNumberId:'123456789012345',graphVersion:'v99.1',accessToken:'synthetic-private-access',appSecret:'synthetic-private-app',verifyToken:'synthetic-private-verify'};
const sender='491700000001',other='491700000002',pdf=Buffer.from('%PDF-1.7\nsynthetic receipt original only\n%%EOF');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t,{download}={}){
  const files=new Map(),downloads=[];
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')},WHATSAPP_ADAPTERS:{async check(){return {id:config.phoneNumberId};},async downloadDocument(settings,id){downloads.push({settings,id});return download?download(settings,id):{mime:'application/pdf',bytes:pdf};}}};
  t.after(()=>env.DB.close());const app=await createApplication(env),tokens={};
  for(const [role,email] of [['owner',owner],['customer','customer@example.invalid']]){tokens[role]=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(tokens[role]),email,Date.now()+3600000,Date.now()).run();}
  const call=(path,input,role='owner',requestOrigin=origin,extraHeaders={})=>app.fetch(new Request(origin+path,{method:input===undefined?'GET':'POST',headers:{origin:requestOrigin,cookie:'__Host-wg-session='+tokens[role],...(input===undefined?{}:{'Content-Type':'application/json'}),...extraHeaders},body:input===undefined?undefined:JSON.stringify(input)}));
  assert.equal((await call('/api/whatsapp/settings',config)).status,200);assert.equal((await call('/api/whatsapp/check',{})).status,200);
  async function incoming(id,{from=sender,mime='application/pdf',checksum=sha(pdf),synthetic=false,type='document',phoneNumberId=config.phoneNumberId,filename='Beleg-'+id+'.pdf'}={}){
    const mediaId='media-'+id,raw=Buffer.from(JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phoneNumberId},messages:[{id:'wamid.'+id,from,timestamp:String(Math.floor(Date.now()/1000)),type,[type]:{id:mediaId,mime_type:mime,filename,sha256:checksum}}]}}]}]})),signature='sha256='+createHmac('sha256',config.appSecret).update(raw).digest('hex');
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


test('WhatsApp originals are owner-scoped, cached once and available to the document reader and subsequent manual import',async t=>{
  const f=await fixture(t);
  const message=await f.incoming('private-preview');
  const path='/api/whatsapp/media/'+message.id;
  assert.equal((await f.call(path,undefined,'customer')).status,403);
  assert.equal((await f.call(path+'?test=true')).status,404);
  assert.equal((await f.app.fetch(new Request(origin+path))).status,401);
  assert.equal(f.downloads.length,0);
  const [preview,download]=await Promise.all([f.call(path),f.call(path+'?download=1')]);
  assert.equal(preview.status,200);assert.equal(preview.headers.get('content-type'),'application/pdf');
  assert.equal(preview.headers.get('cache-control'),'no-store');
  assert.match(preview.headers.get('content-disposition'),/^inline;.*Beleg-private-preview\.pdf$/);
  assert.match(download.headers.get('content-disposition'),/^attachment;/);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()),pdf);
  assert.equal(f.downloads.length,1);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,0);
  await assert.rejects(readWhatsAppOriginal(f.env,message.id,false,{maxBytes:pdf.length-1}),error=>error.status===413);
  assert.deepEqual(Buffer.from((await readWhatsAppOriginal(f.env,message.id,false,{maxBytes:pdf.length})).bytes),pdf);
  assert.equal((await (await f.importFile(message)).json()).import.state,'imported');
  assert.equal(f.downloads.length,1);
  const retained=await f.env.DB.prepare('SELECT asset_id FROM whatsapp_attachment_files WHERE message_id=?').bind(message.id).first();
  f.files.set(retained.asset_id,{body:Buffer.alloc(pdf.length)});
  await assert.rejects(readWhatsAppOriginal(f.env,message.id,false,{maxBytes:pdf.length}),error=>error.status===503);
});

test('an imported WhatsApp file opens even after the provider connection is removed',async t=>{
  const f=await fixture(t);
  const message=await f.incoming('existing-document');
  assert.equal((await (await f.importFile(message)).json()).ok,true);
  await f.env.DB.prepare('DELETE FROM whatsapp_settings').run();
  const reply=await f.call('/api/whatsapp/media/'+message.id);
  assert.equal(reply.status,200);assert.deepEqual(Buffer.from(await reply.arrayBuffer()),pdf);
  assert.equal(f.downloads.length,1);
});

test('maintenance retains unopened WhatsApp originals with bounded retries and no bookkeeping or test import',async t=>{
  const f=await fixture(t),broken=await f.incoming('expired'),valid=await f.incoming('new');
  await f.incoming('test',{synthetic:true});
  f.env.WHATSAPP_ADAPTERS.downloadDocument=async(_config,id)=>{
    f.downloads.push(id);
    if(id===broken.media_id)throw Error('unavailable');
    return {mime:'application/pdf',bytes:pdf};
  };
  await retainRecentWhatsAppAttachments(f.env);
  await retainRecentWhatsAppAttachments(f.env);
  assert.deepEqual(f.downloads.sort(),[broken.media_id,valid.media_id].sort());
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,0);
  assert.equal((await f.env.DB.prepare('SELECT attempts FROM whatsapp_attachment_attempts WHERE message_id=?').bind(broken.id).first()).attempts,1);
  await f.env.DB.prepare('DELETE FROM whatsapp_settings').run();
  assert.deepEqual(Buffer.from(await (await f.call('/api/whatsapp/media/'+valid.id)).arrayBuffer()),pdf);
});

test('WhatsApp photos, stickers and playable media open inline while Office and unknown attachments download with their names',async t=>{
  const f=await fixture(t);
  const officeMime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  for(const [type,mime,name,bytes,disposition,responseMime] of [
    ['image','image/jpeg','Foto.jpg',Buffer.from([255,216,255,224]),'inline','image/jpeg'],
    ['sticker','image/webp','Sticker.webp',Buffer.from('RIFF0000WEBP'),'inline','image/webp'],
    ['audio','audio/ogg; codecs=opus','Sprache.ogg',Buffer.from('OggS0000'),'inline','audio/ogg'],
    ['video','video/mp4','Film.mp4',Buffer.from('0000ftypisom'),'inline','video/mp4'],
    ['document',officeMime,'Liste.docx',Buffer.from('Office test'),'attachment',officeMime],
    ['document','text/html','Dokument.html',Buffer.from('synthetic content'),'attachment','application/octet-stream']
  ]){
    f.env.WHATSAPP_ADAPTERS.downloadMedia=f.env.WHATSAPP_ADAPTERS.downloadDocument=async()=>({mime,bytes});
    const message=await f.incoming(name,{type,mime,checksum:sha(bytes),synthetic:true,filename:name});
    const base='/api/whatsapp/media/'+message.id;
    assert.equal((await f.call(base)).status,404);
    const response=await f.call(base+'?test=true');
    assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),responseMime);
    assert.equal(response.headers.get('content-disposition'),disposition+"; filename*=UTF-8''"+name);
    // B-5: Fotos und Sticker laufen beim Ausliefern durch die Metadaten-Bereinigung, alles andere bleibt Byte für Byte.
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),mime.startsWith('image/')?stripCustomerPhoto(bytes,mime):bytes);
  }
});

test('private streamed WhatsApp originals verify host, owner account, file content and checksum before any durable cache entry',async t=>{
  const f=await fixture(t),directory=await mkdtemp(join(tmpdir(),'wg-wa-original-'));
  f.env.BUCKET=new PrivateBucket(directory);
  t.after(()=>rm(directory,{recursive:true,force:true}));
  delete f.env.WHATSAPP_ADAPTERS.downloadDocument;
  const message=await f.incoming('read-original');
  const requests=[];
  let mode='host';
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push(String(url));assert.equal(options.redirect,'manual');
    if(String(url).startsWith('https://graph.facebook.com/'))return Response.json({id:message.media_id,mime_type:'application/pdf',file_size:pdf.length,url:mode==='host'?'https://example.invalid/file':'https://lookaside.fbsbx.com/file'});
    return new Response(mode==='type'?Buffer.alloc(pdf.length):mode==='hash'?Buffer.concat([pdf,Buffer.from('x')]):pdf,{headers:{'Content-Type':'application/pdf'}});
  });
  const path='/api/whatsapp/media/'+message.id;
  assert.equal((await f.call(path)).status,502);assert.equal(requests.length,1);
  mode='type';assert.equal((await f.call(path)).status,415);
  mode='hash';assert.equal((await f.call(path)).status,422);
  assert.deepEqual(await readdir(directory),[]);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_attachment_files').first()).n,0);
  mode='ok';
  await assert.rejects(readWhatsAppOriginal(f.env,message.id,false,{maxBytes:10}),error=>error.status===413);
  const result=await f.call(path);
  assert.equal(result.status,200);assert.deepEqual(Buffer.from(await result.arrayBuffer()),pdf);
  const partial=await f.call(path,undefined,'owner',origin,{Range:'bytes=1-4'});
  assert.equal(partial.status,206);assert.equal(partial.headers.get('content-range'),'bytes 1-4/'+pdf.length);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()),pdf.subarray(1,5));
});

test('PDF is assigned as a private order attachment without producing a finance receipt',async t=>{
  const {randomUUID}=await import('node:crypto'),f=await fixture(t),message=await f.incoming('order-pdf');
  const id=randomUUID(),at=new Date().toISOString(),data={id,wg:'WG-SYNTHETIC',version:1,status:'Anfrage',source:{name:'Beispiel'},payments:[]};
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)')
    .bind(id,data.wg,data.status,JSON.stringify(data),at,'test','fixture').run();
  const response=await f.call('/api/whatsapp/media/assign',{messageId:message.id,orderId:id,confirmed:true});
  assert.equal(response.status,200,await response.clone().text());
  assert.equal((await f.importFile(message)).status,409);
  const assigned=await response.json(),asset=await f.env.DB.prepare('SELECT kind,mime,order_id FROM assets WHERE id=?').bind(assigned.assetId).first();
  assert.deepEqual({...asset},{kind:'communication-document',mime:'application/pdf',order_id:id});
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,0);
  assert.equal((await (await f.call('/api/whatsapp?detail=true&conversation='+message.conversation_key)).json()).messages[0].assignedOrderId,id);
});

test('finishing a WhatsApp conversation is local and a new incoming item reopens it',async t=>{
  const f=await fixture(t),first=await f.incoming('done-original'),key=first.conversation_key;
  const list=async()=> (await (await f.call('/api/whatsapp?list=true')).json()).conversations[0];
  assert.equal((await list()).done,0);
  assert.equal((await f.call('/api/whatsapp/done?test=true',{conversationKey:key,done:true})).status,404);
  assert.ok((await (await f.call('/api/whatsapp/done',{conversationKey:key,done:true})).json()).done);
  assert.equal((await list()).done,1);
  await f.incoming('done-followup');
  assert.equal((await list()).done,0);
  assert.equal(f.downloads.length,0);
});
// B-5 (Antigravity, Lars 22.12.2026): WhatsApp-Fotos werden ohne Standort- und Kameradaten angezeigt.
// Das gespeicherte Original bleibt unverändert und prüfbar (Belegoriginal für die Buchhaltung). Synthetisches Bild.
test('B-5 WhatsApp photo is served without EXIF while the stored accounting original stays byte-identical',async t=>{
  const segment=(marker,body)=>Buffer.concat([Buffer.from([0xFF,marker,(body.length+2)>>8,(body.length+2)&255]),body]);
  const exifJpeg=Buffer.concat([Buffer.from([0xFF,0xD8]),segment(0xE1,Buffer.from('Exif\0\0MM\0*\0\0\0\x08GPS-Kamera-Probe','latin1')),
    segment(0xC0,Buffer.from([8,0,8,0,8,1,1,0x11,0])),segment(0xDA,Buffer.from([1,1,0,0,0x3F,0])),Buffer.alloc(40,7),Buffer.from([0xFF,0xD9])]);
  const f=await fixture(t,{download:async()=>({mime:'image/jpeg',bytes:exifJpeg})});
  f.env.WHATSAPP_ADAPTERS.downloadMedia=f.env.WHATSAPP_ADAPTERS.downloadDocument;// Fotos laufen über den Medien-Download
  const m=await f.incoming('foto-exif',{mime:'image/jpeg',type:'image',checksum:sha(exifJpeg),filename:'Foto.jpg'});
  for(const path of ['/api/whatsapp/media/'+m.id,'/api/whatsapp/media/'+m.id+'?download=1']){
    const reply=await f.call(path);assert.equal(reply.status,200,path);
    const served=Buffer.from(await reply.arrayBuffer());
    assert.ok(!served.includes('Exif')&&!served.includes('GPS-Kamera'),'no metadata in the served photo: '+path);
    assert.ok(served.includes(Buffer.alloc(40,7)),'image data kept');
    assert.equal(Number(reply.headers.get('content-length')),served.length);
    assert.equal(reply.headers.get('cache-control'),'no-store');
  }
  const ranged=await f.call('/api/whatsapp/media/'+m.id,undefined,'owner',origin,{range:'bytes=0-3'});
  assert.equal(ranged.status,206);assert.equal(Buffer.from(await ranged.arrayBuffer()).length,4);
  const original=await readWhatsAppOriginal(f.env,m.id,false,{maxBytes:exifJpeg.length});
  assert.deepEqual(Buffer.from(original.bytes),exifJpeg,'stored original unchanged for accounting');
});
