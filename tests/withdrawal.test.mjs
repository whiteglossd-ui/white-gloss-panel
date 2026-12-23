import test from 'node:test';
import assert from 'node:assert/strict';
import {esc,berlin,receiptText,STATEMENT} from '../server/withdrawal.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {protect,setting} from '../src/worker.mjs';

const origin='https://panel.example.invalid';
async function fixture(t){
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,4).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async request=>new Response('asset:'+new URL(request.url).pathname)}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env);
  async function session(email){const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),email,Date.now()+3600000,Date.now()).run();return '__Host-wg-session='+raw;}
  async function order(email='kunde@example.invalid'){
    const id=randomUUID(),wg='WG-'+id.slice(0,6),data={id,wg,status:'Angenommen',synthetic:false,source:{name:'Max Muster',email,vehicle:'VW Golf'},acceptance:{at:new Date().toISOString()},payments:[],notes:[]};
    await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,wg,'Angenommen',JSON.stringify(data),new Date().toISOString(),'test','fixture').run();return {id,wg};
  }
  const get=(path,cookie)=>app.fetch(new Request(origin+path,{headers:{cookie}}));
  const post=(path,cookie,fields)=>app.fetch(new Request(origin+path,{method:'POST',headers:{cookie,origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}));
  return {env,order,get,post,customer:await session('kunde@example.invalid'),foreign:await session('fremd@example.invalid'),owner:await session('owner@example.invalid')};
}

test('Widerruf läuft zweistufig über isoliertes SQLite und ein Doppelklick speichert nur eine Erklärung',async t=>{
  const f=await fixture(t),o=await f.order(),path='/api/portal/widerruf';
  const first=await (await f.get(path,f.customer)).text();
  assert.match(first,/Vertrag widerrufen/);assert.match(first,/\/withdrawal\.css/);assert.doesNotMatch(first,/<(?:script|style)\b[^>]*\s(?:style|nonce)=/i);assert.doesNotMatch(first,/\sstyle=/i);
  const fields={orderId:o.id,name:'Max Muster',contactEmail:'max@example.invalid',note:'Bitte prüfen'};
  const review=await f.post(path+'/pruefen',f.customer,fields);assert.equal(review.status,200);
  const html=await review.text();assert.match(html,/Widerruf bestätigen/);assert.match(html,/Schritt 2 von 2/);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM portal_withdrawals').first()).n,0);
  const firstPost=await f.post(path+'/bestaetigen',f.customer,fields),secondPost=await f.post(path+'/bestaetigen',f.customer,fields);
  assert.equal(firstPost.status,303);assert.equal(secondPost.status,303);assert.equal(firstPost.headers.get('location'),secondPost.headers.get('location'));
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM portal_withdrawals').first()).n,1);
  const receipt=await (await f.get(new URL(firstPost.headers.get('location')).pathname+new URL(firstPost.headers.get('location')).search,f.customer)).text();
  assert.match(receipt,/Widerruf eingegangen/);assert.match(receipt,/Bestätigungs-E-Mail wird vorbereitet/);assert.doesNotMatch(receipt,/zugestellt/i);
});

test('fremder Kunde und Betreibervorschau können keinen Widerruf abgeben',async t=>{
  const f=await fixture(t),o=await f.order(),path='/api/portal/widerruf';
  const fields={orderId:o.id,name:'Max Muster',contactEmail:'max@example.invalid'};
  assert.equal((await f.post(path+'/bestaetigen',f.foreign,fields)).status,403);
  const owner=await f.post(path+'/bestaetigen',f.owner,fields);assert.equal(owner.status,403);
  assert.match(await owner.text(),/role="alert"/);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM portal_withdrawals').first()).n,0);
});

test('Bestätigungsmail nennt Betreff, Inhalt und Ortszeit plus UTC ohne Zustellbehauptung',async t=>{
  const f=await fixture(t),o=await f.order(),secret=randomBytes(32).toString('base64url');
  await setting(f.env,'resendKey',await protect(f.env,secret));await setting(f.env,'emailVerified',true);await setting(f.env,'sendApproved',true);await setting(f.env,'sender','White Gloss <sender@example.invalid>');
  const oldFetch=globalThis.fetch;let payload,headers;
  globalThis.fetch=async(_url,options)=>{payload=JSON.parse(options.body);headers=options.headers;return Response.json({id:'synthetic-provider-id'});};
  t.after(()=>{globalThis.fetch=oldFetch;});
  const sent=await f.post('/api/portal/widerruf/bestaetigen',f.customer,{orderId:o.id,name:'Max Muster',contactEmail:'max@example.invalid'});
  assert.equal(sent.status,303);assert.match(payload.subject,/Eingangsbestätigung deines Widerrufs/);
  assert.match(payload.text,/Ortszeit Deutschland/);assert.match(payload.text,/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \(UTC\)/);
  assert.match(payload.text,/Hiermit widerrufe ich/);assert.match(headers['Idempotency-Key'],/^withdrawal-receipt-/);
  const row=await f.env.DB.prepare('SELECT state FROM portal_withdrawal_receipts').first();assert.equal(row.state,'sent');
  const receipt=await (await f.get(new URL(sent.headers.get('location')).pathname+new URL(sent.headers.get('location')).search,f.customer)).text();
  assert.match(receipt,/vom Versanddienst angenommen/);assert.doesNotMatch(receipt,/zugestellt/i);
});

test('Widerruf: HTML-Ausgabe wird maskiert',()=>{
  assert.equal(esc('<a href="x">&\'</a>'),'&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null),'');
});

test('Widerruf: Eingangszeit nutzt Ortszeit Deutschland in Sommer- und Winterzeit',()=>{
  assert.match(berlin(Date.parse('2026-07-01T10:00:00Z')),/12:00:00/);
  assert.match(berlin(Date.parse('2026-11-27T10:00:00Z')),/11:00:00/);
});

test('Widerruf: Eingangsbestätigung enthält Erklärung, Auftrag, Zeitpunkt und keine Zustellzusage',()=>{
  const at=Date.parse('2026-11-27T10:00:00Z');
  const body=receiptText({wg:'WG-000123',name:'Max Muster',contactEmail:'max@example.invalid',note:'Bitte bestätigen',receivedAt:at});
  for(const part of [STATEMENT,'WG-000123','Max Muster','max@example.invalid','Bitte bestätigen','2026-11-27T10:00:00.000Z (UTC)','Ortszeit Deutschland'])assert.ok(body.includes(part),part);
  assert.match(body,/bestätigt nur den Eingang/);
  assert.ok(!/Zustellung (ist|wurde) bestätigt/.test(body));
});
