import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {getOrder} from '../src/worker.mjs';

test('workshop scope controls private intake, return, photos and operational status by assignment',async t=>{
  const origin='https://panel.example.invalid',owner='owner@example.invalid',files=new Map();
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(id,body){files.set(id,{body});},async get(id){return files.get(id);},async delete(id){files.delete(id);}},
    ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),db=env.DB.sql;
  function call(path,cookie,body,options={}){
    return app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',
      headers:{origin,cookie,...(body===undefined?{}:{'content-type':options.mime??'application/json'}),...options.headers},
      body:body===undefined?undefined:options.mime?body:JSON.stringify(body)}));
  }
  const enabled=['workshop.operate','orders.read','orders.note','appointments.read'];
  const session=partial=>{const key=randomBytes(32).toString('hex');partial(digest(key));return key;};
  const admin='__Host-wg-session='+session(hash=>db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(hash,owner,Date.now()+3600000,Date.now()));
  const invalid=await call('/api/team',admin,{action:'create',permissions:[...enabled,'bank.assign'],email:'invalid@example.invalid'});
  assert.equal(invalid.status,403);
  const grant=await (await call('/api/team',admin,{action:'create',permissions:enabled,email:'staff@example.invalid'})).json();
  const cookie='__Host-wg-team='+session(hash=>db.prepare('INSERT INTO team_sessions VALUES(?,?,?,?)').run(hash,grant.id,1,Date.now()+3600000));
  const order=randomUUID(),other=randomUUID(),now=new Date().toISOString();
  for(const [id,index] of [[order,1],[other,2]])db.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)')
    .run(id,'WG-00000'+index,'In Arbeit',JSON.stringify({source:{vehicle:'Testwagen',plate:'TEST',name:'Privatname',email:'private@example.invalid'},offer:{totalCents:190000},invoice:{totalCents:190000},payments:[]}),now,'test','fixture');
  const workspace='/api/team-work/shop/'+order,assign='/api/workshop/assignment?id='+order;
  assert.equal((await call(workspace,cookie)).status,404);
  assert.equal((await call(assign,cookie,{assignedTo:grant.id,version:1})).status,401);
  assert.equal((await call(assign,admin,{assignedTo:grant.id,version:1})).status,200);
  assert.deepEqual((await (await call('/api/team-work/today',cookie)).json()).orders.map(x=>x.id),[order]);
  assert.deepEqual((await (await call('/api/team-work/orders',cookie)).json()).items.map(x=>x.id),[order]);
  for(const path of ['/api/mailbox','/api/cloud','/api/state','/api/team-work/bank','/api/accounting/bank','/api/order/'+order])
    assert.ok([401,403].includes((await call(path,cookie)).status),path);
  assert.equal((await call('/api/team-work/shop/'+other,cookie)).status,404);
  assert.equal((await call('/vor-ort',cookie)).headers.get('location'),origin+'/mitarbeiter');
  const view=await (await call(workspace,cookie)).json();assert.doesNotMatch(JSON.stringify(view),/invoice|payment|190000|Privatname|private@/i);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz1sAAAAASUVORK5CYII=','base64');
  const upload1=await call(workspace+'/photo',cookie,png,{mime:'image/png'});assert.equal(upload1.status,200,await upload1.clone().text());
  const {id:asset}=await upload1.json();
  assert.equal((await (await call(workspace+'/photo',cookie,png,{mime:'image/png'})).json()).id,asset);
  assert.equal((await call(workspace+'/photo/'+asset,cookie)).headers.get('content-type'),'image/png');
  assert.equal((await call('/api/team-work/shop/'+other+'/photo/'+asset,cookie)).status,404);
  assert.equal((await call(workspace+'/photo',cookie,png,{mime:'image/png',headers:{origin:'https://different.example.invalid'}})).status,403);
  const saved=await call(workspace+'/intake',cookie,{version:2,protocol:{notes:'Test',checklist:{damageKnown:true},photos:[asset],customerSignature:asset,invoice:{totalCents:0}}});
  assert.equal(saved.status,200,await saved.clone().text());
  const draft=(await saved.json()).intake;assert.equal(draft.customerSignature,null);assert.equal(draft.checklist.damageKnown,true);assert.equal(draft.invoice,undefined);
  assert.equal((await call(workspace+'/return',cookie,{version:3,protocol:{openPoints:'Endkontrolle'}})).status,200);
  assert.equal((await call(workspace+'/status',cookie,{version:4,status:'Wartet auf Partner'})).status,200);
  assert.equal((await call(workspace+'/status',cookie,{version:4,status:'Gestartet'})).status,409);
  const observed=await getOrder(env,order);assert.equal(observed.status,'In Arbeit');assert.equal(observed.invoice.totalCents,190000);
  assert.equal(observed.intake,undefined);assert.equal(observed.return,undefined);
  assert.equal((await call(assign,admin,{assignedTo:null,version:5})).status,200);
  assert.equal((await call(workspace+'/photo/'+asset,cookie)).status,404);
});
