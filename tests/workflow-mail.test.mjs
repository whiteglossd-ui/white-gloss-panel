import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {digest} from '../server/auth.mjs';
import {createApplication} from '../server/application.mjs';
import {protect,setting} from '../src/worker.mjs';
import {checkMailbox,syncMailbox} from '../server/mailbox.mjs';
import {deliverWorkflowMail} from '../server/workflow-mail.mjs';

async function fixture(t){
  const origin='https://panel.example.invalid',owner='owner@example.invalid';
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,3).toString('base64'),GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'fixture-secret',DB:new PanelDatabase(':memory:')};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw='a'.repeat(64),db=env.DB.sql;
  db.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),owner,Date.now()+3600000,Date.now());
  const call=(path,body,cookie='__Host-wg-session='+raw)=>app.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}));
  return {env:Object.assign(env,{app}),call,db,owner};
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

test('adding Gmail always offers account selection without a hint and uses the configured callback throughout',async t=>{
  const {call,env,db}=await fixture(t),route='/api/mailbox/oauth-redirect-uri',selected='chosen.additional@gmail.com';
  const expected=env.PANEL_ORIGIN+'/auth/mailbox/callback';
  assert.equal((await call(route,undefined,'')).status,401);
  const response=await call(route);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{redirectUri:expected,calendarRedirectUri:env.PANEL_ORIGIN+'/auth/calendar/callback'});
  assert.equal((await call(route,{})).status,405);
  t.mock.method(globalThis,'fetch',async(url,params)=>{
    if(url.endsWith('/profile')){
      assert.equal(params.headers.Authorization,'Bearer access-for-tests');
      return Response.json({emailAddress:' Chosen.Additional@gmail.com '});
    }
    assert.equal(url,'https://oauth2.googleapis.com/token');
    assert.equal(params.body.get('redirect_uri'),expected);
    return Response.json({access_token:'access-for-tests',refresh_token:'refresh-for-tests',scope:'https://mail.google.com/'});
  });
  const start=await call('/auth/mailbox/start',{gmailHistory:true});
  assert.equal(start.status,200);
  const {searchParams}=new URL((await start.json()).authorizationUrl);
  assert.equal(searchParams.get('prompt'),'select_account consent');
  assert.equal(searchParams.get('access_type'),'offline');
  assert.equal(searchParams.has('login_hint'),false);
  assert.equal(searchParams.get('redirect_uri'),expected);
  assert.equal((await call('/auth/mailbox/callback?code=fixture&state='+searchParams.get('state'))).status,303);
  const row=db.prepare('SELECT email,username FROM mailbox_accounts').get();
  assert.equal(row.email,selected);
  assert.equal(row.username,selected);
});

test('two targeted Google grants bind distinct identities and only enable verified inboxes',async t=>{
  const {call,env,db}=await fixture(t),first='first.example@gmail.com',second='team@example.invalid';
  let profile='frei@example.invalid';
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/profile')?Response.json({emailAddress:profile}):Response.json({access_token:'access-for-tests',refresh_token:'refresh-for-tests',scope:'https://mail.google.com/'}));
  env.MAILBOX_ADAPTERS={verifyImap:async()=>{},verifySmtp:async()=>{}};
  const consent=async email=>{
    const start=await call('/auth/mailbox/start',{email});assert.equal(start.status,200);
    const link=new URL((await start.json()).authorizationUrl);assert.equal(link.searchParams.has('login_hint'),false);
    return call('/auth/mailbox/callback?code=fixture&state='+link.searchParams.get('state'));
  };
  assert.equal((await consent(first)).status,303);
  assert.equal(db.prepare('SELECT email FROM mailbox_accounts').get().email,profile);
  assert.equal(db.prepare('SELECT private_mode FROM mailbox_automation_policy').get().private_mode,1);
  for(const email of [first,second]){
    profile=email;assert.equal((await consent(email)).status,303);
    const row=db.prepare('SELECT * FROM mailbox_accounts WHERE email=?').get(email);
    assert.ok(row.imap_verified_at&&row.smtp_verified_at);assert.equal(row.sync_approved,1);
  }
  assert.equal((await call('/auth/mailbox/start',{email:first})).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mailbox_accounts').get().n,3);
  const original=db.prepare('SELECT id,password FROM mailbox_accounts WHERE email=?').get(first);
  const reconnect=await call('/auth/mailbox/start',{reconnectAccountId:original.id});
  const choice=new URL((await reconnect.json()).authorizationUrl);
  assert.equal(choice.searchParams.get('prompt'),'select_account consent');assert.equal(choice.searchParams.has('login_hint'),false);
  profile='anders@example.invalid';assert.equal((await call('/auth/mailbox/callback?code=fixture&state='+choice.searchParams.get('state'))).status,303);
  assert.equal(db.prepare('SELECT password FROM mailbox_accounts WHERE id=?').get(original.id).password,original.password);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mailbox_accounts').get().n,4);

});

test('new Gmail account uses paginated History checkpoints, retries a failed page and stays private by default',async t=>{
  const {call,env,db}=await fixture(t),email='qa@example.invalid',seen=[];
  let latest='100',failDelta=true,expired=false,bootstrapPage=0;
  const raw=id=>Buffer.from(`From: sender@example.invalid\r\nTo: ${email}\r\nSubject: Rechnung ${id}\r\nMessage-ID: <${id}@example.invalid>\r\n\r\nSynthetische E-Mail`).toString('base64url');
  t.mock.method(globalThis,'fetch',async value=>{
    const url=new URL(value);seen.push(url);
    if(url.pathname==='/token')return Response.json({access_token:'access-for-tests',refresh_token:'refresh-for-tests',scope:'https://mail.google.com/'});
    if(url.pathname.endsWith('/profile'))return Response.json({emailAddress:email,historyId:latest});
    if(url.pathname.endsWith('/messages')){
      assert.equal(url.searchParams.get('labelIds'),'INBOX');
      if(expired)return Response.json({messages:[{id:'a'},{id:'b'},{id:'c'}]});
      if(!bootstrapPage++)return Response.json({messages:[{id:'a'}],nextPageToken:'next'});
      assert.equal(url.searchParams.get('pageToken'),'next');return Response.json({messages:[{id:'b'}]});
    }
    if(url.pathname.endsWith('/history')){
      assert.equal(url.searchParams.get('startHistoryId'),'100');
      return expired?Response.json({error:'expired'},{status:404}):Response.json({historyId:'150',history:[{messagesAdded:[{message:{id:'b'}},{message:{id:'c'}}]}]});
    }
    const id=url.pathname.split('/').at(-1);
    if(id==='c'&&failDelta){failDelta=false;return new Response('',{status:503});}
    assert.equal(url.searchParams.get('format'),'raw');return Response.json({id,raw:raw(id),labelIds:['INBOX']});
  });
  const start=await call('/auth/mailbox/start',{gmailHistory:true});assert.equal(start.status,200);
  const link=new URL((await start.json()).authorizationUrl);
  assert.equal((await call('/auth/mailbox/callback?code=fixture&state='+link.searchParams.get('state'))).status,303);
  const account=db.prepare('SELECT * FROM mailbox_accounts').get();
  env.MAILBOX_ADAPTERS={verifyImap:async()=>{}};
  await checkMailbox(env,'imap',account.id);
  const sync=()=>syncMailbox(env,{accountId:account.id});
  const state=()=>db.prepare('SELECT history_id,bootstrap_id,page_token FROM mailbox_gmail_history').get();
  assert.equal((await sync()).more,true);
  assert.deepEqual({...state()},{history_id:null,bootstrap_id:'100',page_token:'next'});
  assert.equal((await sync()).imported,1);assert.equal(state().history_id,'100');
  await assert.rejects(sync,/HTTP 503/);assert.equal(state().history_id,'100');
  assert.equal((await sync()).imported,1);assert.equal(state().history_id,'150');
  assert.equal(seen.filter(url=>url.pathname.endsWith('/messages/b')).length,1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mail_messages').get().n,3);
  const mailbox=await (await call('/api/mailbox?folder=all')).json();
  assert.equal(mailbox.accounts[0].privateMode,true);assert.equal(mailbox.accounts[0].gmailHistory,true);
  assert.equal((await call('/api/mailbox/automation?test=true',{accountId:account.id,aiSort:true,receiptScan:true,privateMode:false})).status,409);
  assert.equal((await call('/api/mailbox/automation',{accountId:account.id,aiSort:true,receiptScan:true,privateMode:false})).status,409);
  const enabled=await (await call('/api/mailbox')).json();assert.equal(enabled.accounts[0].privateMode,true);assert.equal(enabled.accounts[0].receiptScan,false);
  expired=true;latest='500';
  db.prepare("UPDATE mailbox_gmail_history SET history_id='100'").run();
  assert.equal((await sync()).imported,0);assert.equal(state().history_id,'500');
  assert.equal((await call('/api/mailbox/google-disconnect',{accountId:account.id,confirmed:false})).status,400);
  assert.equal((await call('/api/mailbox/google-disconnect',{accountId:account.id,confirmed:true})).status,200);
  const connections=await (await call('/api/ki-assistent/connections')).json();
  assert.equal(connections.rows.find(row=>row.label==='Gmail').state,'missing');
  assert.equal(connections.rows.find(row=>row.label==='SMTP').state,'missing');
  await assert.rejects(sync,/getrennt/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mail_messages').get().n,3);
  const reconnect=new URL((await (await call('/auth/mailbox/start',{reconnectAccountId:account.id})).json()).authorizationUrl);
  assert.equal(reconnect.searchParams.has('login_hint'),false);
  assert.equal((await call('/auth/mailbox/callback?code=fixture&state='+reconnect.searchParams.get('state'))).status,303);
  assert.equal(state().history_id,'500');
});

test('the shared Google client is encrypted and each existing Gmail grant stays pinned',async t=>{
  const {call,db,env}=await fixture(t),route='/api/mailbox/oauth-client';
  const clientId='123-fixture.apps.googleusercontent.com',clientSecret='fixture-only-secret';
  assert.equal((await call(route,{clientId,clientSecret},'')).status,401);
  assert.equal((await call(route,{clientId,clientSecret})).status,200);
  assert.ok(!db.prepare("SELECT value FROM settings WHERE key='mailboxGoogleClient'").get().value.includes(clientSecret));
  const {googleWebClient}=await import('../server/calendar-oauth.mjs');
  assert.deepEqual(await googleWebClient(env),{id:clientId,secret:clientSecret});
  const consent=new URL((await (await call('/auth/mailbox/start',{})).json()).authorizationUrl);
  assert.equal(consent.searchParams.get('client_id'),clientId);
  await call(route,{clientId:'456-next.apps.googleusercontent.com',clientSecret:'different-secret'});
  t.mock.method(globalThis,'fetch',async(url,params)=>{
    if(url.endsWith('/profile'))return Response.json({emailAddress:'fixture@example.test'});
    assert.equal(params.body.get('client_id'),clientId);
    assert.equal(params.body.get('client_secret'),clientSecret);
    return Response.json({access_token:'access',refresh_token:'refresh',scope:'https://mail.google.com/'});
  });
  assert.equal((await call('/auth/mailbox/callback?code=fixture&state='+consent.searchParams.get('state'))).status,303);
  const {oauthCredentials}=await import('../server/mailbox-oauth.mjs');
  assert.equal((await oauthCredentials(env,db.prepare('SELECT * FROM mailbox_accounts').get())).accessToken,'access');
});

test('Anfrage aus dem Konfigurator: Wunschtag reserviert nichts, stellt den Portalzugang bereit und schützt Mira-Aktionen',async t=>{
  const {env,call,db}=await fixture(t);await setting(env,'numberAudit',true);
  const operatorMails=[];for(const [k,v] of Object.entries({emailVerified:true,sendApproved:true,resendKey:await protect(env,'test-key'),sender:'verified@example.invalid',inquiryRecipient:'anfrage@white-gloss.de'}))await setting(env,k,v);
  t.mock.method(globalThis,'fetch',async(url,params)=>{assert.equal(url,'https://api.resend.com/emails');operatorMails.push(JSON.parse(params.body));return Response.json({id:'synthetic-mail'});});
  const secret='synthetic-hub-secret-with-at-least-32-characters';await setting(env,'hubKey',await protect(env,secret));await setting(env,'hubVerified',true);await setting(env,'websiteBaseline',{maxId:0});
  const day=new Date(Date.now()+4*86400000).toISOString().slice(0,10),start=day+'T08:00:00.000Z';
  const inquiry={id:91,intake_version:1,customer_name:'Test Person',phone:'',email:'booking@example.invalid',vehicle_make:'VW',vehicle_model:'Golf',package_id:'premium',class_id:'kompakt',extra_ids:[],city_slug:'',note:'Testobjekt',total_cents:37900,pickup_cents:0,preferred_date:day,preferred_slot:'',address:'',review_email_consent:false,request_kind:'konfigurator',requested_services:[],pickup_requested:false};
  const send=data=>env.app.fetch(new Request(env.PANEL_ORIGIN+'/api/website/intake',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({inquiry:data})}));
  const rejected=await send({...inquiry,preferred_date:'2020-01-01'});
  assert.equal(rejected.status,400);assert.equal((await rejected.json()).error,'Bitte wähle einen Wunschtag ab heute.');
  assert.equal((await send(inquiry)).status,200);assert.equal((await send(inquiry)).status,200);
  assert.equal(db.prepare('SELECT count(*) n FROM appointments').get().n,0);
  assert.equal(db.prepare('SELECT count(*) n FROM customer_orders').get().n,1);
  assert.equal(db.prepare('SELECT count(*) n FROM website_receipts').get().n,1);
  const id=db.prepare('SELECT id FROM orders').get().id;
  const anBetrieb=operatorMails.filter(mail=>mail.to.includes('anfrage@white-gloss.de'));assert.equal(operatorMails.length,2,'eine Meldung an den Betrieb, eine Eingangsbestätigung');assert.equal(anBetrieb.length,1);assert.ok(anBetrieb[0].text.includes('/#auftrag='+id));
  const {runSteps}=await import('../server/mira/skills/index.mjs');
  const run=name=>runSteps(env,false,'d'.repeat(64),[{name,input:name.startsWith('summarize')?{}:{orderId:id}}]);
  assert.equal((await run('summarize_online_booking_requests')).results[0].value.count,1);
  assert.equal((await run('generate_customer_portal_link')).approval.state,'pending_approval');
  await assert.rejects(run('prepare_booking_confirmation'),/verbindlich bestätigen/);
  const row=db.prepare('SELECT data FROM orders WHERE id=?').get(id),order=JSON.parse(row.data);
  assert.ok(!order.appointment);order.acceptance={signature:'fixture'};order.appointment={start,confirmation:{at:new Date().toISOString()}};
  db.prepare('UPDATE orders SET data=?,version=version+1 WHERE id=?').run(JSON.stringify(order),id);
  assert.equal((await run('prepare_booking_confirmation')).approval.state,'pending_approval');
  assert.equal(db.prepare('SELECT count(*) n FROM mail_deliveries').get().n,0);
});
