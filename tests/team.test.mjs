import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

test('owner provisions scoped staff, notes require an explicit grant and access changes revoke sessions',async t=>{
  const origin='https://panel.example.invalid',owner='owner@example.invalid',email='team@example.invalid',password='Persönlicher Mitarbeiter-Testsatz';
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());const app=await createApplication(env),db=env.DB.sql;
  function call(path,cookie='',body){return app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));}
  function identity(email){const raw=randomBytes(32).toString('hex');db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),email,Date.now()+3600000,Date.now());return '__Host-wg-session='+raw;}
  const admin=identity(owner),customer=identity('kunde@example.invalid'),permissions=['orders.read'];
  const insert=db.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,?)');
  for(const [id,syn] of [['one',0],['test',1]])insert.run(id,'WG-'+id,'In Arbeit',JSON.stringify({source:{email:'private@example.invalid'},notes:[]}),new Date().toISOString(),'owner','create',syn);
  const grant=await (await call('/api/team',admin,{action:'create',permissions,email})).json();
  assert.ok(grant.activationUrl);const token=grant.activationUrl.split('=').pop();
  const oldOwner=identity(owner);const activate=await call('/api/team-activate',oldOwner,{token,email,password});assert.equal(activate.status,200);
  assert.equal((await call('/api/team',oldOwner)).status,401);assert.equal((await call('/api/team',admin)).status,200);
  let staff=activate.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('/api/team-activate','',{token,email,password})).status,403);
  const listing=await (await call('/api/team-work/orders',staff)).json();
  assert.deepEqual(listing.items,[{id:'one',title:'WG-one',detail:'In Arbeit',version:1}]);
  const day=await (await call('/api/team-work/today',staff)).json();
  assert.deepEqual(day.orders,[{id:'one',title:'WG-one',detail:'In Arbeit',version:1}]);
  assert.deepEqual(day.appointments,[]);
  assert.doesNotMatch(JSON.stringify(day),/private@example|invoice|bank|cents/i);
  for(const path of ['/api/team','/api/state','/api/advisor/documents','/api/portal/overview'])assert.ok([401,403].includes((await call(path,staff)).status),path);
  for(const path of ['/api/team','/api/team-work/orders'])assert.ok([401,403].includes((await call(path,customer)).status));
  const note={id:'one',version:1,note:'Fahrzeug bereit'};assert.equal((await call('/api/team-work/orders/note',staff,note)).status,403);
  assert.equal((await call('/api/team-work/customers',staff)).status,403);
  const change={action:'update',enabled:true,id:grant.id,revision:1,permissions:['orders.read','orders.note','appointments.read','customers.read']};
  assert.equal((await call('/api/team',admin,change)).status,200);
  assert.equal((await call('/api/team',admin,change)).status,409);
  assert.equal((await call('/api/team-work/session',staff)).status,401);
  const login=await call('/api/team-login','',{email,password});staff=login.headers.get('set-cookie').split(';')[0];
  for(const path of ['appointments','customers'])assert.equal((await call('/api/team-work/'+path,staff)).status,200);
  assert.equal((await call('/api/team-work/orders/note',staff,{...note,id:'test'})).status,404);
  assert.equal((await call('/api/team-work/orders/note',staff,note)).status,200);
  assert.equal((await call('/api/team-work/orders/note',staff,note)).status,409);
  const row=db.prepare("SELECT actor,data FROM orders WHERE id='one'").get();assert.equal(row.actor,'staff:'+grant.id);assert.equal(JSON.parse(row.data).notes[0].note,note.note);
  assert.equal((await call('/api/team',admin,{...change,revision:2,enabled:false})).status,200);
  assert.equal((await call('/api/team-work/orders',staff)).status,401);
  assert.equal((await call('/api/team-login','',{email,password})).status,401);
});

test('team management and bank assignment are independently delegated, audited and revocable',async t=>{
  const origin='https://panel.example.invalid',owner='owner@example.invalid',password='Persönlicher Mitarbeiter-Testsatz';
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:{fetch:async()=>new Response('shell')}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),db=env.DB.sql;
  function call(path,cookie='',body){return app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));}
  const raw=randomBytes(32).toString('hex'),ownerCookie='__Host-wg-session='+raw;
  db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),owner,Date.now()+3600000,Date.now());
  async function provision(email,permissions){
    const grant=await (await call('/api/team',ownerCookie,{action:'create',permissions,email})).json();
    const response=await call('/api/team-activate','',{token:grant.activationUrl.split('=').pop(),email,password});
    return {...grant,cookie:response.headers.get('set-cookie').split(';')[0]};
  }
  const manager=await provision('lead@example.invalid',['team.manage']),bank=await provision('bank@example.invalid',['bank.assign']);
  const team='/api/team-work/team',account='/api/team-work/bank',assign=account+'/classify';
  assert.equal((await call(team,bank.cookie)).status,403);
  assert.equal((await call(account,manager.cookie)).status,403);
  const matrix=await (await call(team,manager.cookie)).json();
  assert.ok(!matrix.grants['bank.assign']&&!matrix.grants['team.manage']);
  assert.ok(matrix.accounts.every(a=>a.editable===false));
  const create={action:'create',email:'employee@example.invalid',permissions:['orders.read']};
  assert.equal((await call(team,manager.cookie,{...create,permissions:['bank.assign']})).status,403);
  assert.equal((await call(team,manager.cookie,{...create,permissions:['team.manage']})).status,403);
  assert.ok((await (await call(team,manager.cookie,create)).json()).activationUrl);
  const update={action:'reset',id:bank.id,enabled:true,revision:1,permissions:[]};
  assert.equal((await call(team,manager.cookie,update)).status,403);
  assert.equal((await call(team,manager.cookie,{...update,id:manager.id})).status,403);
  db.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('demo','DE00','one','hash','completed','debit',1000,'EUR','Pflege','Test','2026-01-01','{}','2026-01-01');
  const list=await (await call(account,bank.cookie)).json();
  assert.equal(list.items[0].label,'Pflege');
  const classification={revisionId:list.items[0].revisionId,version:0,category:'OPERATING_EXPENSE',note:'Pflegeprodukte'};
  assert.equal((await call(assign,manager.cookie,classification)).status,403);
  assert.equal((await call(assign,bank.cookie,classification)).status,200);
  assert.equal((await call(assign,bank.cookie,classification)).status,409);
  assert.equal(db.prepare('SELECT actor FROM accounting_bank_events').get().actor,'staff:'+bank.id);
  for(const path of ['/api/team','/api/accounting/bank/sync','/api/ki-assistent'])assert.ok([401,403].includes((await call(path,bank.cookie)).status));
  await call('/api/team',ownerCookie,{...update,action:'update'});
  assert.equal((await call(account,bank.cookie)).status,401);
});
