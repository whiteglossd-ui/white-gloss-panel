import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {fridayTaskDates} from '../server/qonto-overview.mjs';
import {mountFridayOverview} from '../public/friday-overview.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid',route='accounting/qonto-overview/friday';
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),org=randomUUID();
  for(const [key,value] of Object.entries({qontoLogin:'fixture',qontoKey:await protect(env,'fake-secret'),qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban:'DE89370400440532013000'}]}))await setting(env,key,value);
  async function session(email){const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;}
  const cookies={owner:await session(owner),customer:await session('customer@example.invalid')};
  const get=(suffix='',role='owner',method='GET')=>app.fetch(new Request(origin+'/api/'+route+suffix,{method,headers:role?{cookie:cookies[role]}:{}}));
  return {env,get,org};
}
test('Friday follows Berlin midnight and works across the year boundary',()=>{
  assert.deepEqual(fridayTaskDates(new Date('2026-12-10T23:15:00Z')),{today:'2026-12-11',friday:'2026-12-11'});
  assert.deepEqual(fridayTaskDates(new Date('2026-12-31T23:15:00Z')),{today:'2027-01-01',friday:'2027-01-01'});
  assert.deepEqual(fridayTaskDates(new Date('2026-12-11T23:15:00Z')),{today:'2026-12-12',friday:'2026-12-18'});
});
test('local Friday counters require owner, ignore synthetic and do not call any provider',async t=>{
  const f=await fixture(t);let hits=0;
  t.mock.method(globalThis,'fetch',async()=>{hits++;throw Error('must not fetch');});
  for(const synthetic of [0,1])await f.env.DB.prepare('INSERT INTO accounting_documents VALUES(?,?,?,?,?,?,?,?)')
    .bind(randomUUID(),synthetic,'Test.pdf','application/pdf',randomUUID(),100,'2026-01-01T10:00:00Z','PANEL').run();
  assert.equal((await f.get('','customer')).status,403);
  assert.equal((await f.get('?test=true')).status,409);
  assert.equal((await f.get('','owner','POST')).status,405);
  const x=await (await f.get()).json();
  assert.deepEqual(x.receipts,{invoices:0,cash:0,review:1,pending:0,done:0});
  assert.equal(hits,0);
});
test('Friday provider list separates payable, duplicate and scheduled rows and never derives debt from total',async t=>{
  const f=await fixture(t),row=(status,extra={})=>({id:randomUUID(),organization_id:f.org,status,invoice_number:'S-'+status,is_credit_note:false,matched_transactions:[],
    total_amount:{value:'100.00',currency:'EUR'},payable_amount:{value:'25.00',currency:'EUR'},due_date:'2026-12-10',private_provider_field:'private',...extra});
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;const u=new URL(url);
    assert.equal(u.pathname,'/v2/supplier_invoices');
    assert.equal(options.method,undefined);
    assert.ok(u.searchParams.getAll('filter[status][]').includes('to_pay'));
    assert.ok(!u.searchParams.getAll('filter[status][]').includes('paid'));
    return Response.json({supplier_invoices:[row('to_pay'),row('to_pay',{has_duplicates:true}),row('scheduled'),row('to_approve'),row('to_pay',{payable_amount:null}),row('paid')],meta:{current_page:1,next_page:2}});
  });
  assert.equal((await f.get('/suppliers','customer')).status,403);
  const result=await f.get('/suppliers');
  assert.equal(result.status,200);
  const d=await result.json();
  assert.equal(d.nextPage,2);
  assert.deepEqual(d.items.map(x=>x.action),['open','review','pending','approval','review']);
  assert.equal(d.items[0].payable.value,'25.00');
  assert.equal(d.items[4].payable,null);
  assert.doesNotMatch(JSON.stringify(d),/private_provider_field|100.00/);
  assert.equal(calls,1);
});
test('Friday screen keeps local receipts available when Qonto fails; partial pages are labeled and no write is sent',async()=>{
  const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main');
  const calls=[];let fail=false;
  const refresh=mountFridayOverview(root,{api:async(path,...extra)=>{
    assert.deepEqual(extra,[]);calls.push(path);
    if(path===route)return {today:'2026-12-08',friday:'2026-12-11',observedAt:'2026-12-08T12:00:00Z',receipts:{invoices:1,cash:0,review:2,pending:0}};
    if(fail)throw Error('unavailable');
    const page=Number(path.at(-1));
    return {page,nextPage:page===1?2:null,observedAt:'2026-12-08T12:00:00Z',items:[{id:randomUUID(),number:'TEST-'+page,label:'<img onerror=alert(1)>',status:'to_pay',action:'open',dueDate:'2026-12-07',payable:{value:'25.00',currency:'EUR'}}]};
  }});
  await refresh();
  assert.match(root.textContent,/Teilansicht/);
  assert.match(root.textContent,/überfällig/);
  assert.match(root.textContent,/2 unklare Belege/);
  assert.equal(root.querySelector('img'),null);
  root.querySelector('[data-friday-next]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(root.textContent,/Alle Seiten/);
  assert.match(root.textContent,/TEST-2/);
  fail=true;
  await refresh();
  assert.match(root.textContent,/Qonto-Liste nicht vollständig bestätigt/);
  assert.match(root.textContent,/2 unklare Belege/);
  assert.ok(calls.every(path=>path.startsWith(route)));
  dom.window.close();
});
