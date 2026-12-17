import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {inspectReceiptPdf} from '../server/ai/multimodal.mjs';

const origin='https://panel.example.invalid';
const pdf=Buffer.from('%PDF-1.7\nsynthetic preview document\n%%EOF');
async function fixture(t){
  const files=new Map(),owner='owner@example.invalid';
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body){files.set(id,{body:new Uint8Array(body)});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),cookies={};
  for(const [role,email] of [['owner',owner],['customer','customer@example.invalid']]){const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();cookies[role]='__Host-wg-session='+raw;}
  const call=(path,{role='owner',body,mime='application/pdf'}={})=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,...(cookies[role]?{cookie:cookies[role]}:{}),...(body!==undefined?{'Content-Type':mime}:{})},body}));
  return {env,call};
}

test('receipt PDF preview is framed only for the authenticated explicit preview while normal documents stay protected',async t=>{
  const f=await fixture(t),upload=await f.call('/api/accounting/document?name=Beleg.pdf',{body:pdf});assert.equal(upload.status,200);const {id}=await upload.json(),path='/api/accounting/document/'+id;
  const preview=await f.call(path+'?preview=1');assert.equal(preview.status,200);assert.equal(preview.headers.get('x-frame-options'),'SAMEORIGIN');
  assert.match(preview.headers.get('content-security-policy'),/^sandbox;/);assert.match(preview.headers.get('content-security-policy'),/frame-ancestors 'self'/);assert.match(preview.headers.get('content-security-policy'),/default-src 'none'/);
  assert.equal(preview.headers.get('cache-control'),'no-store');assert.match(preview.headers.get('permissions-policy'),/camera=\(\), microphone=\(\)/);assert.deepEqual(Buffer.from(await preview.arrayBuffer()),pdf);
  for(const suffix of ['', '?preview=0','?preview=1&download=1']){const normal=await f.call(path+suffix);assert.equal(normal.headers.get('x-frame-options'),'DENY');}
  for(const role of ['customer','none']){const denied=await f.call(path+'?preview=1',{role});assert.equal(denied.status,role==='none'?401:403);assert.equal(denied.headers.get('x-frame-options'),'DENY');}
  const missing=await f.call('/api/accounting/document/'+randomUUID()+'?preview=1');assert.equal(missing.status,404);assert.equal(missing.headers.get('x-frame-options'),'DENY');
  const state=await f.call('/api/state?preview=1');assert.equal(state.headers.get('x-frame-options'),'DENY');
});

test('mail PDF attachments use the same narrow preview policy without making other files frameable',async t=>{
  const f=await fixture(t),raw=Buffer.from(`From: synthetic@example.invalid\r\nTo: owner@example.invalid\r\nSubject: Beleg\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="preview-test"\r\n\r\n--preview-test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAnhang\r\n--preview-test\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="Beleg.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${pdf.toString('base64')}\r\n--preview-test--\r\n`);
  const mail=await ingestMessage(f.env,raw,{folder:'INBOX',uid:1,uidValidity:'preview'},{synthetic:true});
  const row=await f.env.DB.prepare('SELECT id FROM mail_attachments WHERE message_id=?').bind(mail.id).first();assert.ok(row);
  const path='/api/mailbox/attachment/'+row.id,preview=await f.call(path+'?test=true&preview=1');assert.equal(preview.status,200);assert.equal(preview.headers.get('x-frame-options'),'SAMEORIGIN');assert.deepEqual(Buffer.from(await preview.arrayBuffer()),pdf);
  const wrongArea=await f.call(path+'?preview=1');assert.equal(wrongArea.status,404);assert.equal(wrongArea.headers.get('x-frame-options'),'DENY');
  const download=await f.call(path+'?test=true&preview=1&download=1');assert.equal(download.headers.get('x-frame-options'),'DENY');assert.match(download.headers.get('content-disposition'),/^attachment/);
});

test('only the operator can reprint an active, confirmed cash payment as a separate PDF',async t=>{
  const f=await fixture(t),id=randomUUID(),paymentId=randomUUID(),invoiceId=randomUUID(),at='2026-10-12T10:15:00.000Z';
  const payment={id:paymentId,method:'Bar',cashConfirmed:true,amountCents:4450,at,invoiceId};
  const rejected=[{...payment,id:randomUUID(),cashConfirmed:false},
    {...payment,id:randomUUID(),cancelledAt:at},{...payment,id:randomUUID(),method:'Karte'}];
  const order={id,wg:'TEST-CASH',status:'Erledigt',synthetic:true,source:{name:'Musterkunde'},
    invoice:{id:invoiceId,number:'TEST-INVOICE',status:'unpaid',totalCents:10000},payments:[payment,...rejected]};
  const raw=JSON.stringify(order);
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,1)')
    .bind(id,order.wg,order.status,raw,at,'test','fixture').run();
  const url=(payment=paymentId,orderId=id)=>'/api/payment/receipt.pdf?id='+orderId+'&payment='+payment;
  const response=await f.call(url());
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/pdf');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('content-disposition'),`attachment; filename="TEST-CASH-Barquittung-${paymentId}.pdf"`);
  const bytes=new Uint8Array(await response.arrayBuffer());
  const result=await inspectReceiptPdf(bytes,10000);
  assert.ok(result?.text);
  for(const field of ['Quittung über Barzahlung','Musterkunde','TEST-INVOICE',paymentId,'12.10.2026','12:15','44,50','Kein echter Zahlungsbeleg']){
    assert.ok(result.text.includes(field),field);
  }
  assert.equal((await f.call(url(),{role:'customer'})).status,403);
  assert.equal((await f.call(url(),{role:'none'})).status,401);
  for(const item of rejected)assert.equal((await f.call(url(item.id))).status,404);
  assert.equal((await f.call(url(randomUUID()))).status,404);
  assert.equal((await f.call(url(paymentId,randomUUID()))).status,404);
  assert.equal((await f.call(url())).status,200,'the same receipt can be reprinted');
  assert.equal((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(id).first()).data,raw);

  await f.env.DB.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').bind(JSON.stringify({...order,recordsRestriction:{status:'blocked'}}),id).run();
  assert.equal((await f.call(url())).status,409);
  await f.env.DB.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').bind(JSON.stringify({...order,trash:{deletedAt:at}}),id).run();
  assert.equal((await f.call(url())).status,409);
});
