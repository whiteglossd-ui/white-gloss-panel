import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {digest} from '../server/auth.mjs';
import {createApplication} from '../server/application.mjs';
import {protect,setting} from '../src/worker.mjs';
import {checkMailbox} from '../server/mailbox.mjs';
import {deliverWorkflowMail} from '../server/workflow-mail.mjs';

async function fixture(t){
  const origin='https://panel.example.invalid',owner='owner@example.invalid';
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'fixture-secret',DB:new PanelDatabase(':memory:')};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw='a'.repeat(64),db=env.DB.sql;
  db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),owner,Date.now()+3600000,Date.now());
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));
  return {env,call,db,owner};
}
test('real status changes enqueue one frozen owner email and retry with the identical provider key',async t=>{
  const {env,call,db,owner}=await fixture(t),now=Date.now(),deliveries=[];
  for(const [k,v] of Object.entries({emailVerified:true,sendApproved:true,resendKey:await protect(env,'test-key'),sender:'verified@example.invalid'}))await setting(env,k,v);
  const post=selected=>call('/api/workflow-mail',{selected});
  assert.equal((await post(['Erledigt'])).status,200);
  const insert=db.prepare("INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,'In Arbeit','{}','2026-11-01','owner','create',?)");
  const change=db.prepare("UPDATE orders SET status=?,version=version+1 WHERE id=?");
  for(const [id,area] of [['one',0],['demo',1]]){insert.run(id,'WG-'+id,area);change.run('Erledigt',id);change.run('Erledigt',id);}
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM workflow_mail').get().n,1);
  t.mock.method(globalThis,'fetch',async(url,params)=>{assert.equal(url,'https://api.resend.com/emails');deliveries.push(params);return deliveries.length===1?new Response('',{status:503}):Response.json({id:'provider-id'});});
  await deliverWorkflowMail(env,now);assert.equal(db.prepare('SELECT state FROM workflow_mail').get().state,'queued');
  await setting(env,'sender','changed@example.invalid');await Promise.all([deliverWorkflowMail(env,now+60000),deliverWorkflowMail(env,now+60000)]);
  assert.equal(deliveries.length,2);assert.equal(deliveries[0].body,deliveries[1].body);assert.deepEqual(JSON.parse(deliveries[0].body).to,[owner]);
  assert.equal(deliveries[0].headers['Idempotency-Key'],deliveries[1].headers['Idempotency-Key']);
  assert.equal(db.prepare('SELECT state FROM workflow_mail').get().state,'accepted');
  change.run('In Arbeit','one');change.run('Erledigt','one');await post([]);await deliverWorkflowMail(env,now+120000);assert.equal(deliveries.length,2);
  assert.equal((await (await call('/api/workflow-mail')).json()).recent[0].state,'cancelled');
});
test('Google mailbox consent is tied to the session; encrypted refresh credentials are used for provider TLS authentication',async t=>{
  const {call,env,db}=await fixture(t),email='qa@example.invalid',seen=[];
  t.mock.method(globalThis,'fetch',async(url,params)=>{
    if(url.endsWith('/profile'))return Response.json({emailAddress:email});
    assert.equal(url,'https://oauth2.googleapis.com/token');return Response.json({access_token:'access-for-tests',refresh_token:'refresh-for-tests',scope:'https://mail.google.com/'});
  });
  const result=await call('/auth/mailbox/start',{});assert.equal(result.status,200);
  const link=new URL((await result.json()).authorizationUrl);assert.equal(link.searchParams.get('code_challenge_method'),'S256');
  const callback='/auth/mailbox/callback?code=test&state='+link.searchParams.get('state');
  assert.equal((await call(callback)).status,303);assert.equal((await call(callback)).status,403);
  const row=db.prepare('SELECT * FROM mailbox_accounts').get();assert.equal(row.email,email);assert.ok(!row.password.includes('refresh-for-tests'));
  env.MAILBOX_ADAPTERS={verifyImap:c=>seen.push(c),verifySmtp:c=>seen.push(c)};
  await checkMailbox(env,'imap',row.id);await checkMailbox(env,'smtp',row.id);
  assert.equal(seen[0].auth.accessToken,'access-for-tests');assert.equal(seen[1].auth.type,'OAuth2');assert.equal(seen[0].secure,true);
  db.prepare("UPDATE mailbox_accounts SET smtp_host='other.example.invalid'").run();
  await assert.rejects(checkMailbox(env,'smtp',row.id),/Google-Server/);assert.equal(seen.length,2);
});

test('two targeted Google grants bind distinct identities and only enable verified inboxes',async t=>{
  const {call,env,db}=await fixture(t),first='first.example@gmail.com',second='second.example@gmail.com';
  let profile=second;
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/profile')?Response.json({emailAddress:profile}):Response.json({access_token:'access-for-tests',refresh_token:'refresh-for-tests',scope:'https://mail.google.com/'}));
  env.MAILBOX_ADAPTERS={verifyImap:async()=>{},verifySmtp:async()=>{}};
  const consent=async email=>{
    const start=await call('/auth/mailbox/start',{email});assert.equal(start.status,200);
    const link=new URL((await start.json()).authorizationUrl);assert.equal(link.searchParams.get('login_hint'),email);
    return call('/auth/mailbox/callback?code=fixture&state='+link.searchParams.get('state'));
  };
  assert.equal((await consent(first)).status,409);assert.equal(db.prepare('SELECT COUNT(*) n FROM mailbox_accounts').get().n,0);
  for(const email of [first,second]){
    profile=email;assert.equal((await consent(email)).status,303);
    const row=db.prepare('SELECT * FROM mailbox_accounts WHERE email=?').get(email);
    assert.ok(row.imap_verified_at&&row.smtp_verified_at);assert.equal(row.sync_approved,1);
  }
  assert.equal((await call('/auth/mailbox/start',{email:first})).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mailbox_accounts').get().n,2);
});
