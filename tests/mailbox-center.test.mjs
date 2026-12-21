import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {ingestMessage,remindDueTasks} from '../server/mailbox.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t,{mailbox={},assistant}={}){
  const files=new Map(),env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,11).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{async put(id,body,options){files.set(id,{body:new Uint8Array(body),httpMetadata:options?.httpMetadata??{}});},async get(id){return files.get(id)??null;},async delete(id){files.delete(id);}},ASSETS:{fetch:async()=>new Response('asset')},MAILBOX_ADAPTERS:mailbox,ASSISTANT_ADAPTERS:assistant};
  t.after(()=>env.DB.close());const app=await createApplication(env),raw=randomBytes(32).toString('hex');await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie:'__Host-wg-session='+raw,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  return {env,call};
}
async function mail(f,{synthetic=false,from='kunde@example.invalid',html=false,subject='Kommunikationstest',references=''}={}){
  const body=html?`<html><body><script>alert(1)</script><style>body{display:none}</style><p onmouseover="alert(2)"><strong>Sicherer Inhalt</strong></p><img src="https://tracker.example.invalid/pixel"><a href="javascript:alert(3)">Link</a></body></html>`:'';
  const raw=Buffer.from(`From: Testkunde <${from}>\r\nTo: ${owner}\r\nSubject: ${subject}\r\n${references?'In-Reply-To: '+references+'\r\nReferences: '+references+'\r\n':''}Message-ID: <${randomUUID()}@example.invalid>\r\nDate: Sat, 17 Oct 2026 10:00:00 +0200\r\nMIME-Version: 1.0\r\nContent-Type: ${html?'text/html':'text/plain'}; charset=utf-8\r\n\r\n${html?body:'Guten Tag, bitte um Rückmeldung.'}\r\n`);
  return ingestMessage(f.env,raw,{folder:'INBOX',uid:Math.floor(Math.random()*100000)+1,uidValidity:'center-test'},{synthetic});
}
async function smtp(f){await f.call('/api/mailbox/settings',{email:owner,imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true,username:owner,password:'synthetic-secret'});assert.equal((await f.call('/api/mailbox/check',{kind:'smtp'})).status,200);}

test('HTML is sanitized and synthetic working states, notes and drafts stay isolated',async t=>{
  const f=await fixture(t),message=await mail(f,{synthetic:true,html:true}),suffix='?test=true';
  const detail=await (await f.call('/api/mailbox/message/'+message.id+suffix)).json();
  assert.match(detail.message.htmlBody,/Sicherer Inhalt/);assert.doesNotMatch(detail.message.htmlBody,/script|onmouseover|https:\/\/|javascript:/i);
  assert.equal((await f.call('/api/mailbox/folder'+suffix,{name:'Wartet auf Kunde'})).status,200);
  assert.equal((await f.call('/api/mailbox/state'+suffix,{messageId:message.id,read:true,flagged:true,folder:'Wartet auf Kunde'})).status,200);
  const changed=await (await f.call('/api/mailbox'+suffix)).json();assert.equal(changed.messages[0].read,true);assert.equal(changed.messages[0].flagged,true);assert.equal(changed.messages[0].folder,'Wartet auf Kunde');
  const note=await (await f.call('/api/mailbox/note'+suffix,{body:'Erste interne Notiz',messageId:message.id})).json();assert.ok(note.id);
  assert.equal((await f.call('/api/mailbox/note'+suffix,{id:note.id,body:'Notiz präzisiert',messageId:message.id})).status,200);
  const draft=await (await f.call('/api/mailbox/draft'+suffix,{to:'kunde@example.invalid',subject:'Antwort',text:'Erster Entwurf',replyTo:message.id})).json();assert.ok(draft.id);
  assert.equal((await f.call('/api/mailbox/draft'+suffix,{id:draft.id,to:'kunde@example.invalid',subject:'Antwort präzisiert',text:'Überarbeiteter Entwurf',replyTo:message.id})).status,200);
  const testView=await (await f.call('/api/mailbox'+suffix)).json();assert.equal(testView.notes[0].body,'Notiz präzisiert');assert.equal(testView.drafts[0].text,'Überarbeiteter Entwurf');
  const liveView=await (await f.call('/api/mailbox')).json();assert.equal(liveView.messages.length,0);assert.equal(liveView.notes.length,0);assert.equal(liveView.drafts.length,0);
  assert.equal((await f.call('/api/mailbox/message/'+message.id)).status,404);assert.equal((await f.call('/api/mailbox/note/delete'+suffix,{id:note.id})).status,200);
});

test('CRM links require exact stored addresses and never fuzzy-match another customer',async t=>{
  const f=await fixture(t),message=await mail(f,{from:'exact@example.invalid'}),at=new Date().toISOString();
  for(const [name,email] of [['Exakt Treffer','exact@example.invalid'],['Ähnlich Kein Treffer','exact.other@example.invalid'],['Eigenes Postfach',owner]])await f.env.DB.prepare('INSERT INTO customers(id,data,search,synthetic,version,created_at,updated_at) VALUES(?,?,?,0,1,?,?)').bind(randomUUID(),JSON.stringify({name,email,emailKey:email}),name.toLowerCase(),at,at).run();
  for(const [wg,email] of [['WG-EXAKT','exact@example.invalid'],['WG-FALSCH','other@example.invalid']]){const id=randomUUID(),data={id,wg,version:1,status:'Anfrage',source:{name:wg,email},notes:[],payments:[]};await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,wg,data.status,JSON.stringify(data),at,'test','fixture').run();}
  const detail=await (await f.call('/api/mailbox/message/'+message.id)).json();assert.deepEqual(detail.crm.customers.map(item=>item.name),['Exakt Treffer']);assert.deepEqual(detail.crm.orders.map(item=>item.wg),['WG-EXAKT']);
});

test('draft survives unknown SMTP result and is removed only after accepted delivery',async t=>{
  let fail=true;const sent=[];const f=await fixture(t,{mailbox:{async verifySmtp(){},async sendMail(config,message){sent.push(message);if(fail)throw Error('synthetic timeout');return {accepted:[message.to],rejected:[],messageId:'<accepted@example.invalid>',response:'250 accepted'};}}});await smtp(f);
  const first=await (await f.call('/api/mailbox/draft',{to:'kunde@example.invalid',subject:'Unklar',text:'Entwurf bleibt erhalten'})).json();fail=true;
  assert.equal((await f.call('/api/mailbox/send',{requestId:randomUUID(),draftId:first.id,to:'kunde@example.invalid',subject:'Unklar',text:'Entwurf bleibt erhalten',confirmed:true})).status,502);
  assert.equal((await (await f.call('/api/mailbox')).json()).drafts.length,1);
  const second=await (await f.call('/api/mailbox/draft',{to:'kunde@example.invalid',subject:'Angenommen',text:'Entwurf wird nach Versand gelöscht'})).json();fail=false;
  assert.equal((await f.call('/api/mailbox/send',{requestId:randomUUID(),draftId:second.id,to:'kunde@example.invalid',subject:'Angenommen',text:'Entwurf wird nach Versand gelöscht',confirmed:true})).status,200);
  const view=await (await f.call('/api/mailbox')).json();assert.deepEqual(view.drafts.map(item=>item.id),[first.id]);assert.equal(sent.length,2);
});

test('open inquiry follows real send transitions with fixture-only SMTP and reopens for a customer follow-up',async t=>{
  const calls=[];let outcome='FAILED',started,resolve;
  let entered=new Promise(r=>{started=r;});const blocked=new Promise(r=>{resolve=r;});
  const f=await fixture(t,{mailbox:{async verifySmtp(){},async sendMail(config,message){
    calls.push(message);
    if(outcome==='FAILED'){started();await blocked;return {accepted:[],rejected:[message.to]};}
    if(outcome==='UNKNOWN')throw Error('fixture timeout');
    if(outcome==='PARTIAL')return {accepted:[message.cc],rejected:[message.to]};
    return {accepted:[message.to],rejected:[]};
  }}});
  await smtp(f);
  const original=await mail(f,{subject:'Anfrage Fahrzeugaufbereitung'});
  const check=async expected=>{
    const response=await f.call('/api/mailbox?folder=INBOX&filter=openRequests');
    assert.equal(response.status,200,await response.clone().text());
    assert.deepEqual((await response.json()).messages.map(m=>m.id),expected);
  };
  const submit=(data={})=>f.call('/api/mailbox/send',{requestId:randomUUID(),replyTo:original.id,to:'kunde@example.invalid',subject:'Antwort',text:'Synthetische Antwort',confirmed:true,...data});
  await check([original.id]);
  const first=submit();await entered;
  try{await check([original.id]);}finally{resolve();}
  assert.equal((await (await first).json()).status,'FAILED');await check([original.id]);
  outcome='UNKNOWN';const requestId=randomUUID();
  assert.equal((await submit({requestId})).status,502);await check([original.id]);
  assert.equal((await submit({requestId})).status,409);assert.equal(calls.length,2);
  outcome='PARTIAL';assert.equal((await (await submit({cc:'copy@example.invalid'})).json()).status,'PARTIAL');await check([original.id]);
  outcome='SENT';
  const accepted=await (await submit()).json();assert.equal(accepted.status,'SENT');await check([]);
  const followup=await mail(f,{subject:'Termin zur Fahrzeugaufbereitung',references:calls.at(-1).messageId});
  await check([followup.id]);assert.equal(calls.length,4);
});

test('AI reply requires confirmation, returns an editable draft and never sends mail',async t=>{
  const analyses=[];const f=await fixture(t,{assistant:{async check(){},async analyze(config,payload){analyses.push(payload);return {id:'synthetic-reply',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({correctedText:'Guten Tag, gerne bestätige ich den Erhalt Ihrer Nachricht.',changes:[],note:'Antwortentwurf'})}]}]};}}});
  const message=await mail(f,{synthetic:true}),path='/api/mailbox/reply-suggestion?test=true';
  assert.equal((await f.call(path,{messageId:message.id,style:'professional'})).status,400);assert.equal(analyses.length,0);
  await f.call('/api/assistant/settings',{apiKey:'synthetic-key',model:'synthetic-model',dataApproved:true});assert.equal((await f.call('/api/assistant/check',{})).status,200);
  const response=await f.call(path,{messageId:message.id,style:'professional',confirmed:true}),result=await response.json();assert.equal(response.status,200);assert.match(result.draft,/bestätige ich den Erhalt/);assert.equal(analyses.length,1);assert.match(analyses[0].input[0].content,/Keine neuen Preise, Termine oder Zusagen/);
  const view=await (await f.call('/api/mailbox?test=true')).json();assert.equal(view.deliveries.length,0);assert.equal(view.drafts.length,0);assert.equal(view.messages.length,1);
});

test('tasks stay with the mailbox, include a note and stay out of the live area',async t=>{
  const f=await fixture(t),suffix='?test=true';
  assert.equal((await f.call('/api/mailbox/task'+suffix,{})).status,400);
  const created=await (await f.call('/api/mailbox/task'+suffix,{title:'Rückruf vorbereiten',body:'Notiz zur Aufgabe',due:'2026-11-12',important:true})).json();
  assert.ok(created.id);
  const testView=await (await f.call('/api/mailbox'+suffix)).json();
  assert.equal(testView.tasks[0].title,'Rückruf vorbereiten');assert.equal(testView.tasks[0].body,'Notiz zur Aufgabe');assert.equal(testView.tasks[0].due,'2026-11-12');assert.equal(testView.tasks[0].important,true);assert.equal(testView.tasks[0].done,false);
  assert.equal((await f.call('/api/mailbox/task/done'+suffix,{id:created.id,done:true})).status,200);
  const doneView=await (await f.call('/api/mailbox'+suffix)).json();assert.equal(doneView.tasks[0].done,true);
  const liveView=await (await f.call('/api/mailbox')).json();assert.equal(liveView.tasks.length,0);
  assert.equal((await f.call('/api/mailbox/task/delete'+suffix,{id:created.id})).status,200);
  assert.equal((await (await f.call('/api/mailbox'+suffix)).json()).tasks.length,0);
});

test('a reminder rings once at the Berlin time and never for the test area',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/api/mailbox/task',{title:'Ohne Zeit',remind:true})).status,400);
  assert.equal((await f.call('/api/mailbox/task',{title:'Schlechte Zeit',due:'2026-11-12',time:'25:00',remind:true})).status,400);
  await enablePush(f);
  const live=await (await f.call('/api/mailbox/task',{title:'Rückruf',due:'2026-11-12',time:'09:30',remind:true})).json();
  assert.equal((await (await f.call('/api/mailbox')).json()).tasks[0].time,'09:30');
  assert.equal((await (await f.call('/api/mailbox')).json()).tasks[0].remind,true);
  await f.call('/api/mailbox/task?test=true',{title:'Testwecker',due:'2026-11-12',time:'09:30',remind:true});
  assert.equal(await remindDueTasks(f.env,new Date('2026-11-12T08:29:00Z')),0);
  assert.equal(await remindDueTasks(f.env,new Date('2026-11-12T08:30:00Z')),1);
  assert.ok((await f.env.DB.prepare('SELECT reminded_at FROM mail_tasks WHERE id=?').bind(live.id).first()).reminded_at);
  assert.equal(await remindDueTasks(f.env,new Date('2026-11-12T08:45:00Z')),0);
});

async function enablePush(f,send=async()=>{}){
  f.env.PUSH_ADAPTERS={send};
  assert.equal((await f.call('/api/push/setup',{})).status,200);
  assert.equal((await f.call('/api/push/subscription',{endpoint:'https://push.example.invalid/test',expirationTime:null,keys:{p256dh:Buffer.alloc(65,1).toString('base64url'),auth:Buffer.alloc(16,2).toString('base64url')}})).status,200);
}
test('task updates preserve links and reminder fields and reject impossible or ambiguous Berlin dates',async t=>{
  const f=await fixture(t),message=await mail(f),id=randomUUID(),at=new Date().toISOString();
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,0)').bind(id,'WG-LINK','Anfrage',JSON.stringify({id,source:{},notes:[]}),at,'test','fixture').run();
  const task=await (await f.call('/api/mailbox/task',{title:'Rückruf',type:'call',orderId:id,messageId:message.id,body:'Behalten',due:'2027-01-12',time:'09:30',remind:true})).json();
  assert.equal((await f.call('/api/mailbox/task',{id:task.id,important:true})).status,200);
  const row=(await (await f.call('/api/mailbox')).json()).tasks[0];assert.equal(row.orderId,id);assert.equal(row.messageId,message.id);assert.equal(row.body,'Behalten');assert.equal(row.type,'call');assert.equal(row.time,'09:30');assert.equal(row.remind,true);
  for(const input of [{due:'2026-02-31'},{due:'2027-03-28',time:'02:30',remind:true},{due:'2027-10-31',time:'02:30',remind:true},{type:'arbitrary'}])assert.equal((await f.call('/api/mailbox/task',{id:task.id,...input})).status,400);
});
test('no push device and provider failure remain visible without a success timestamp; explicit retry preserves the task',async t=>{
  const f=await fixture(t),time=new Date('2026-11-12T09:00:00Z'),task=await (await f.call('/api/mailbox/task',{title:'Rückruf',due:'2026-11-12',time:'09:30',remind:true})).json();
  assert.equal(await remindDueTasks(f.env,time),1);
  let row=(await (await f.call('/api/mailbox')).json()).tasks[0];assert.equal(row.reminderState,'unavailable');assert.equal(row.remindedAt,null);assert.match(row.reminderError,/Push-Gerät/);
  assert.equal(await remindDueTasks(f.env,time),0);
  await enablePush(f,async()=>{throw Object.assign(new Error('private provider detail'),{statusCode:503});});
  assert.equal((await f.call('/api/mailbox/task',{id:task.id,retryReminder:true})).status,200);assert.equal(await remindDueTasks(f.env,time),1);
  row=(await (await f.call('/api/mailbox')).json()).tasks[0];assert.equal(row.reminderState,'failed');assert.equal(row.remindedAt,null);assert.ok(!JSON.stringify(row).includes('private provider detail'));
  f.env.PUSH_ADAPTERS.send=async()=>{};await f.call('/api/mailbox/task',{id:task.id,retryReminder:true});assert.equal(await remindDueTasks(f.env,time),1);
  row=(await (await f.call('/api/mailbox')).json()).tasks[0];assert.equal(row.reminderState,'accepted');assert.ok(row.remindedAt);assert.equal(row.title,'Rückruf');
});
test('parallel reminder runs claim once and a changed task does not inherit an old push result',async t=>{
  const f=await fixture(t),time=new Date('2026-11-12T09:00:00Z');let calls=0,release,started;const entered=new Promise(resolve=>{started=resolve;});
  await enablePush(f,async()=>{calls++;started();await new Promise(resolve=>{release=resolve;});});
  const task=await (await f.call('/api/mailbox/task',{title:'Rückruf',due:'2026-11-12',time:'09:30',remind:true})).json();
  const first=remindDueTasks(f.env,time);await entered;assert.equal(await remindDueTasks(f.env,time),0);
  await f.call('/api/mailbox/task',{id:task.id,due:'2027-01-01'});release();await first;
  const row=(await (await f.call('/api/mailbox')).json()).tasks[0];assert.equal(calls,1);assert.equal(row.due,'2027-01-01');assert.equal(row.reminderState,'scheduled');assert.equal(row.remindedAt,null);
});

test('inline drafts persist on their source message and reject a stale tab without overwriting',async t=>{
  const f=await fixture(t),message=await mail(f,{synthetic:true}),suffix='?test=true';
  const base='/api/mailbox/reply-draft',write=(text,before,version)=>f.call(base+suffix,{messageId:message.id,text,before,version});
  const first=randomUUID(),second=randomUUID();
  const draft=(await (await write('Hallo',null,first)).json()).draft;
  assert.equal(draft.text,'Hallo');assert.equal(draft.version,first);
  assert.equal((await (await write('Hallo',null,first)).json()).draft.id,draft.id);
  const saved=(await (await write('Freitag passt',first,second)).json()).draft;
  const conflict=await (await write('Samstag',first,randomUUID())).json();
  assert.equal(conflict.conflict,true);assert.deepEqual(conflict.draft,saved);
  assert.deepEqual((await (await f.call('/api/mailbox/message/'+message.id+suffix)).json()).inlineReply,saved);
  assert.equal((await f.call(base,{messageId:message.id,text:'x',before:null,version:randomUUID()})).status,404);
  assert.equal((await (await write('',second,randomUUID())).json()).draft,null);
  assert.equal((await (await f.call('/api/mailbox'+suffix)).json()).drafts.length,0);
});

test('owner can adopt an inbound email and explicitly selected archived photo as exactly one unpaid inquiry',async t=>{
  const f=await fixture(t),idHeader=randomUUID()+'@example.invalid',from='example-customer@example.invalid';
  const image=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(100,10),Buffer.from([0xff,0xd9])]).toString('base64');
  const raw=Buffer.from([
    'From: Testperson <'+from+'>','To: '+owner,'Subject: Anfrage zur Fahrzeugpflege','Message-ID: <'+idHeader+'>',
    'Date: Sat, 17 Oct 2026 10:00:00 +0200','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="wgtest"','',
    '--wgtest','Content-Type: text/plain; charset=utf-8','','Testanfrage mit Fahrzeugfoto. Vertraulicher Originaltext.','',
    '--wgtest','Content-Type: image/jpeg','Content-Disposition: attachment; filename="Fahrzeug.jpg"','Content-Transfer-Encoding: base64','',image,'',
    '--wgtest--',''
  ].join('\r\n'));
  const opts={synthetic:true,notify:false};
  const source=await ingestMessage(f.env,raw,{folder:'INBOX',uid:42,uidValidity:'fixture-intake'},opts);
  const copy=await ingestMessage(f.env,raw,{folder:'Archive',uid:43,uidValidity:'fixture-intake'},opts);
  const url='/api/mailbox/intake?test=true';
  const detail=await (await f.call('/api/mailbox/message/'+source.id+'?test=true')).json();
  assert.equal(detail.intake.orderId,null);assert.equal(detail.attachments.length,1);assert.equal(detail.attachments[0].archived,true);
  const photoId=detail.attachments[0].id;
  const data={messageId:source.id,name:'Testname',vehicle:'Test-Golf',desiredDate:'2027-01-21',timeWindow:'vormittags',note:'Nur diese Notiz',photoIds:[photoId],confirmed:true};
  assert.equal((await f.call('/api/mailbox/intake',data)).status,404);
  assert.equal((await f.call(url,{...data,confirmed:false})).status,400);
  const other=await mail(f,{synthetic:true});
  assert.equal((await f.call(url,{...data,messageId:other.id})).status,409);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0);
  const admitted=await f.call(url,data);assert.equal(admitted.status,200,await admitted.clone().text());
  const result=await admitted.json();assert.match(result.wg,/^TEST-/);assert.equal(result.photoCount,1);
  const same=await (await f.call(url,data)).json();assert.equal(same.orderId,result.orderId);assert.equal(same.duplicate,true);
  assert.equal((await f.call(url,{...data,note:'not the same'})).status,409);
  if(copy.id!==source.id){const again=await (await f.call(url,{...data,messageId:copy.id,photoIds:[]})).json();assert.equal(again.orderId,result.orderId);assert.equal(again.duplicate,true);}
  const row=await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(result.orderId).first(),stored=JSON.parse(row.data);
  assert.equal(stored.source.note,'Nur diese Notiz');assert.equal(stored.source.desiredDate,'2027-01-21');assert.equal(stored.appointment,undefined);
  assert.doesNotMatch(row.data,/Vertraulicher Originaltext/);
  const gallery=await (await f.call('/api/bookingphotos?id='+result.orderId)).json();
  assert.deepEqual(gallery.photos.map(p=>p.source),['E-Mail']);
  const message=await (await f.call('/api/mailbox/message/'+source.id+'?test=true')).json();
  assert.equal(message.intake.orderId,result.orderId);
  for(const name of ['orders','customers','vehicles','assets','mail_intake_decisions'])assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM '+name).first()).n,1);
  for(const name of ['appointments','jobs'])assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM '+name).first()).n,0);
});

test('action completion is persistent, reversible, scoped and leaves the original in INBOX',async t=>{
  const f=await fixture(t),entry=await mail(f,{subject:'Termin neu abstimmen'});
  const badge=async()=> (await (await f.call('/api/mailbox/summary')).json()).actionRequired;
  assert.equal(await badge(),1);
  assert.equal((await f.call('/api/mailbox/action-done?test=true',{messageId:entry.id,done:true})).status,404);
  assert.equal((await (await f.call('/api/mailbox/action-done',{messageId:entry.id,done:true})).json()).actionRequired,0);
  assert.equal(await badge(),0);
  assert.equal((await (await f.call('/api/mailbox/message/'+entry.id)).json()).message.folder,'INBOX');
  assert.equal((await (await f.call('/api/mailbox/message/'+entry.id)).json()).message.actionDone,true);
  await f.call('/api/mailbox/action-done',{messageId:entry.id,done:false});
  assert.equal(await badge(),1);
});

test('newsletter, Auto-Submitted and already classified messages do not consume model calls',async t=>{
  const {classifyPendingMail}=await import('../server/mail-ai.mjs');
  const calls=[];
  const f=await fixture(t,{assistant:{async check(){},async analyze(_config,payload){
    calls.push(payload);
    return {status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({category:'inquiries',confidence:.99,reason:'Termin verschieben'})}]}]};
  }}});
  await f.call('/api/assistant/settings',{apiKey:'mock-gemini',provider:'gemini',model:'gemini-3.5-flash-lite',dataApproved:true});
  await f.call('/api/assistant/check',{});
  for(const [uid,headers] of [[1,'List-Unsubscribe: <mailto:leave@example.invalid>'],[2,'Auto-Submitted: auto-replied'],[3,'X-Original-Source: test']]){
    await ingestMessage(f.env,Buffer.from('From: Test <person@example.invalid>\r\nTo: '+owner+'\r\nSubject: Termin verschieben\r\n'+headers+'\r\n\r\nBitte bestätigen.'),{folder:'INBOX',uid,uidValidity:'prefilter'},{notify:false});
  }
  assert.equal((await classifyPendingMail(f.env)).done,3);
  assert.equal((await classifyPendingMail(f.env)).done,0);
  assert.equal(calls.length,1);
  const repeated=Buffer.from('From: Test <person@example.invalid>\r\nTo: '+owner+'\r\nMessage-ID: <copy@example.invalid>\r\nSubject: Termin verschieben\r\n\r\nBitte bestätigen.');
  await ingestMessage(f.env,repeated,{folder:'INBOX',uid:4,uidValidity:'prefilter'},{notify:false});
  await ingestMessage(f.env,repeated,{folder:'Archive',uid:5,uidValidity:'prefilter'},{notify:false});
  assert.equal((await classifyPendingMail(f.env)).done,2);
  assert.equal(calls.length,2,'a genuine copy of an already classified Message-ID reuses the result');
  assert.equal(calls[0].input[0].role,'developer');
  assert.match(calls[0].input[0].content,/ausschließlich auf Deutsch/);
  assert.equal((await (await f.call('/api/mailbox/summary')).json()).actionRequired,2);
});

test('mailbox view reports message counts per account for the account bar',async t=>{
  const f=await fixture(t);await mail(f,{synthetic:true});await mail(f,{synthetic:true});
  const view=await (await f.call('/api/mailbox?test=true')).json(),entries=Object.values(view.accountStats);
  assert.equal(entries.length,1);assert.equal(entries[0].total,2);assert.equal(entries[0].unread,2);
  assert.deepEqual((await (await f.call('/api/mailbox')).json()).accountStats,{});
});
