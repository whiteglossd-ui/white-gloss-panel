import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {showQontoInvoice} from '../server/qonto-overview.mjs';
import {mountQontoOverview} from '../public/qonto-overview.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',iban='DE89370400440532013000';
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async get(){throw Error('must not fetch storage');}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),org=randomUUID();
  for(const [key,value] of Object.entries({qontoLogin:'fixture',qontoKey:await protect(env,'fake-secret'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban,name:'Hauptkonto'}]}))await setting(env,key,value);
  const session=async email=>{const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;};
  const cookies={owner:await session(owner),customer:await session('customer@example.invalid')};
  const call=(path,role='owner',method='GET')=>app.fetch(new Request(origin+path,{method,headers:role?{cookie:cookies[role]}:{}}));
  const bank=(providerId=randomUUID(),organization=org,raw={})=>Number(env.DB.sql.prepare(`INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(organization,iban,providerId,randomUUID(),'completed','debit',10000,'EUR','Reiniger','','2026-12-01T10:00:00Z','2026-12-01T12:00:00Z',JSON.stringify(raw),'2026-12-01T13:00:00Z').lastInsertRowid);
  return {env,app,org,call,bank};
}

test('Qonto overview labels local partial payments and never marks mismatches as paid',()=>{
  const base={id:'order',wg:'WG-002',invoice:{status:'unpaid',totalCents:10000},payments:[{amountCents:3000},{amountCents:4000,cancelledAt:'yesterday'}]};
  const model=showQontoInvoice(base,{checked_at:'2026-12-01T10:00:00Z'},Date.parse('2026-12-01T12:00:00Z'));
  assert.equal(model.openCents,7000);assert.equal(model.status,'unpaid');assert.equal(model.partial,true);assert.equal(model.openSource,'panel-recorded-payments');
  const mismatch=showQontoInvoice({...base,payments:[{amountCents:10000}]},{checked_at:'2026-12-01T10:00:00Z',error:'private upstream details'});
  assert.equal(mismatch.mismatch,true);assert.equal(mismatch.openCents,null);assert.equal(mismatch.checkState,'failed');assert.doesNotMatch(JSON.stringify(mismatch),/private upstream/);
  assert.equal(showQontoInvoice({...base,invoice:{...base.invoice,status:'paid'}},null).openCents,0);
  assert.equal(showQontoInvoice({...base,invoice:{...base.invoice,status:'canceled'}},null).openCents,null);
});

test('operator sees only newest scoped bank revisions and unrestricted Qonto orders; overview uses no provider requests',async t=>{
  const f=await fixture(t),id=randomUUID(),root='/api/accounting/qonto-overview';
  f.bank(id);f.bank(id,f.org,{attachment_ids:[randomUUID()],attachment_required:true,url:'private-signed-url'});f.bank(randomUUID(),randomUUID());
  const put=(wg,synthetic,data)=>f.env.DB.sql.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),wg,'Erledigt',JSON.stringify({invoice:{provider:'qonto',number:wg, status:'unpaid',totalCents:10000},...data}),'2026-12-01T10:00:00Z','test','test',synthetic);
  put('WG-VISIBLE',0,{});put('WG-HIDDEN',0,{recordsRestriction:{status:'blocked'}});put('TEST-HIDDEN',1,{});
  const real=globalThis.fetch;globalThis.fetch=async()=>{throw Error('provider is not needed');};t.after(()=>{globalThis.fetch=real;});
  assert.equal((await f.call(root,null)).status,401);
  assert.equal((await f.call(root,'customer')).status,403);
  assert.equal((await f.call(root,'owner','POST')).status,405);
  assert.equal((await f.call(root+'?test=true')).status,409);
  const response=await f.call(root);assert.equal(response.status,200);
  const value=await response.json();assert.deepEqual(value.invoices.map(x=>x.wg),['WG-VISIBLE']);
  assert.equal(value.bank.items.length,1);assert.equal(value.bank.items[0].cachedAttachmentCount,1);
  assert.doesNotMatch(JSON.stringify(value),/private-signed-url|fake-secret/);
});

test('Qonto original requires owner and verified attachment membership, exposes no signed URL in list',async t=>{
  const f=await fixture(t),id=randomUUID(),other=randomUUID(),attachment=randomUUID(),bad=randomUUID(),revision=f.bank(id),foreign=f.bank(other,randomUUID());
  const root='/api/accounting/qonto-overview/transaction/',loc='https://qonto-dev.s3.eu-central-1.amazonaws.com/private/'+attachment+'?signed=fixture';
  const real=globalThis.fetch,requests=[];
  globalThis.fetch=async (url,options)=>{
    requests.push({url,method:options.method??'GET'});const parsed=new URL(url);
    assert.equal(parsed.host,'thirdparty.qonto.com');assert.equal(parsed.pathname,'/v2/transactions/'+id);assert.deepEqual(parsed.searchParams.getAll('includes[]'),['attachments']);
    return Response.json({transaction:{id,attachments:[{id:attachment,file_name:'Original.pdf',url:loc},{id:bad,file_name:'untrusted.pdf',url:'https://example.invalid/a'}]}});
  };t.after(()=>{globalThis.fetch=real;});
  assert.equal((await f.call(root+revision,'customer')).status,403);
  assert.equal((await f.call(root+foreign)).status,404);
  assert.equal(requests.length,0);
  const response=await f.call(root+revision);
  assert.equal(response.status,200);assert.doesNotMatch(await response.text(),/signed=fixture|example.invalid/);
  const original=await f.call(root+revision+'/attachment/'+attachment);
  assert.equal(original.status,303);assert.equal(original.headers.get('location'),loc);assert.equal(original.headers.get('cache-control'),'no-store');assert.equal(original.headers.get('referrer-policy'),'no-referrer');
  assert.equal((await f.call(root+revision+'/attachment/'+randomUUID())).status,404);
  assert.equal((await f.call(root+revision+'/attachment/'+bad)).status,502);
  assert.ok(requests.every(x=>x.method==='GET'));
});

test('finance UI marks old records, fetches provider receipts only when requested, and escapes filenames',async()=>{
  const dom=new JSDOM('<section id="q"></section>'),root=dom.window.document.getElementById('q');
  const calls=[],entry='accounting/qonto-overview';
  const refresh=mountQontoOverview(root,{api:async route=>{
    calls.push(route);
    if(route===entry)return {bank:{lastSyncAt:null,stale:true,items:[{revisionId:1,status:'completed',side:'debit',amountCents:10000,currency:'EUR',label:'Reiniger'}]},invoices:[{orderId:'xyz',number:'WG-123',status:'unpaid',partial:true,openCents:7000,totalCents:10000,openSource:'panel-recorded-payments',checkState:'failed'}]};
    return {items:[{id:'beleg',name:'<img onerror=alert(1)>'}]};
  }});
  await refresh();
  assert.match(root.textContent,/Daten können veraltet sein/);
  assert.match(root.textContent,/Teilzahlung im Panel erfasst/);
  assert.ok(calls.every(path=>path===entry));
  root.querySelector('[data-qonto-receipts]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.at(-1),entry+'/transaction/1');
  assert.equal(root.querySelector('.qonto-receipts a').getAttribute('href'),'/api/'+entry+'/transaction/1/attachment/beleg');
  assert.equal(root.querySelector('.qonto-receipts img'),null);
});
