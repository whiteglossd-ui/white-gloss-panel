import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

test('Betreiberübersicht liest fällige Mahnstufen und Widerrufe, ohne zu versenden',async t=>{
  const origin='https://panel.example.invalid',env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:randomBytes(32).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')}};
  t.after(()=>env.DB.close());const app=await createApplication(env);
  const raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),'owner@example.invalid',Date.now()+3600000,Date.now()).run();
  async function order(status,synthetic=false){const id=randomUUID(),data={id,wg:'WG-'+id.slice(0,6),status,synthetic,source:{name:'Muster',email:'kunde@example.invalid'},invoice:{provider:'qonto',mode:'invoice',status:'unpaid',dueDate:'2026-10-20',totalCents:10000},payments:[],notes:[]};await env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)').bind(id,data.wg,status,JSON.stringify(data),new Date().toISOString(),'test','fixture',Number(synthetic)).run();return data;}
  const due=await order('Erledigt'),paid=await order('Bezahlt');await order('Erledigt',true);
  const id=randomUUID();await env.DB.prepare('INSERT INTO portal_withdrawals VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,due.id,due.wg,'kunde@example.invalid','Muster','kunde@example.invalid','','Erklärung',Date.parse('2026-11-02T10:00:00Z'),digest('synthetic')).run();
  const response=await app.fetch(new Request(origin+'/api/overview/work',{headers:{cookie:'__Host-wg-session='+raw}}));
  assert.equal(response.status,200);const result=await response.json();
  assert.deepEqual(result.dunning.map(row=>row.orderId),[due.id]);assert.equal(result.dunning[0].label,'Zahlungserinnerung');
  assert.equal(result.withdrawals[0].id,id);assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM jobs').first()).n,0);
  assert.notEqual(result.dunning[0].orderId,paid.id);
  assert.equal((await app.fetch(new Request(origin+'/api/overview/work'))).status,401);
  const review=()=>app.fetch(new Request(origin+'/api/overview/withdrawal/review',{method:'POST',headers:{cookie:'__Host-wg-session='+raw,origin,'content-type':'application/json'},body:JSON.stringify({id})}));
  assert.equal((await app.fetch(new Request(origin+'/api/overview/withdrawal/review',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({id})}))).status,401);
  assert.equal((await review()).status,200);
  assert.equal((await review()).status,200);
  const after=await (await app.fetch(new Request(origin+'/api/overview/work',{headers:{cookie:'__Host-wg-session='+raw}}))).json();
  assert.deepEqual(after.withdrawals,[]);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM portal_withdrawals WHERE id=?').bind(id).first()).n,1);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM portal_withdrawal_reviews WHERE withdrawal_id=?').bind(id).first()).n,1);
});
