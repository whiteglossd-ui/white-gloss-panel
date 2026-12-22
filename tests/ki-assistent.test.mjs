import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {transcribeAudio} from '../server/ki-assistent.mjs';
import {preferredChannel,channelProblem,recordingType} from '../public/ki-assistent.js';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
const providerResult=value=>({id:'resp_synthetic',status:'completed',model:'synthetic-text',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
const plan=(overrides={})=>({action:'whatsapp',customer:'Müller',subject:'',message:'Hallo Frau Müller, ich hole das Auto um 9 Uhr ab.',view:'',reply:'Entwurf für Frau Müller ist bereit.',question:'',...overrides});

async function fixture(t,{answer=plan(),voice={}}={}){
  const requests=[],transcriptions=[];
  const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async request=>new Response('<!doctype html>',{headers:{'Content-Type':new URL(request.url).pathname.endsWith('.js')?'text/javascript':'text/html; charset=utf-8'}})},
    ASSISTANT_ADAPTERS:{async check(){},async analyze(config,payload){requests.push(payload);return providerResult(typeof answer==='function'?answer(payload):answer);}},
    VOICE_ADAPTERS:{models:async()=>voice.models??['voxtral-mini-latest','mistral-large-latest'],transcribe:async input=>{transcriptions.push(input);return {text:voice.text??'Schreib Frau Müller, ich hole das Auto um 9 Uhr.'};}}};
  t.after(()=>env.DB.close());
  const app=await createApplication(env),raw=randomBytes(32).toString('hex'),customerRaw=randomBytes(32).toString('hex');
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+3600000,Date.now()).run();
  await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(customerRaw),'customer@example.invalid',Date.now()+3600000,Date.now()).run();
  const call=(path,body,{role='owner',type='application/json',headers={}}={})=>app.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,cookie:'__Host-wg-session='+(role==='owner'?raw:customerRaw),...(body===undefined?{}:{'Content-Type':type}),...headers},body:body===undefined?undefined:type==='application/json'?JSON.stringify(body):body}));
  async function reviewAndConfirm(path,body,options={}){
    const response=await call(path,body,options);
    if(!response.ok)return response;
    const proposal=await response.json();
    assert.equal(proposal.state,'pending_approval');
    const scope=path.includes('?test=true')?'?test=true':'';
    return call('/api/ki-assistent/confirm'+scope,{id:proposal.approval.id,confirmed:true},options);
  }
  return {env,app,call,reviewAndConfirm,requests,transcriptions};
}
async function connectAI(f,dataApproved=true){
  assert.equal((await f.call('/api/assistant/settings',{apiKey:'synthetic-ai-key',model:'synthetic-text',dataApproved})).status,200);
  assert.equal((await f.call('/api/assistant/check',{})).status,200);
}
async function customer(f,{name,email='',phone=''}){
  const response=await f.call('/api/customer',{customer:{name,email,phone}});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result.customer??result;
}

test('a spoken command becomes a draft; only the command reaches the AI provider and nothing is sent',async t=>{
  const f=await fixture(t);await connectAI(f);
  await customer(f,{name:'Sabine Müller',email:'sabine@example.invalid',phone:'0170 1234567'});
  const response=await f.call('/api/ki-assistent/plan',{text:'Schreib Frau Müller per WhatsApp, ich hole das Auto um 9 Uhr ab',confirmed:true});
  const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));
  assert.equal(result.plan.action,'whatsapp');assert.equal(result.candidates.length,1);
  assert.equal(result.candidates[0].name,'Sabine Müller');assert.equal(result.candidates[0].channels.email.address,'sabine@example.invalid');
  assert.equal(result.candidates[0].channels.whatsapp.allowed,false,'no WhatsApp history means no free-form send');
  const sent=JSON.stringify(f.requests);
  assert.ok(sent.includes('ich hole das Auto um 9 Uhr ab'));
  for(const secret of ['sabine@example.invalid','1234567'])assert.equal(sent.includes(secret),false,'customer data must not be sent to the AI');
  assert.equal(f.requests[0].store,false);assert.equal(f.requests[0].text.format.type,'json_schema');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_deliveries').first()).n,0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_outgoing').first()).n,0);
});

test('Mira resolves an exact order-status command locally and never crosses into another area',async t=>{
  const f=await fixture(t),{createOrder}=await import('../src/worker.mjs');
  const order=await createOrder(f.env,{name:'Synthetische Anfrage'},true);
  const command={text:'Status bitte',orderId:order.id,confirmed:true};
  const testResult=await f.call('/api/ki-assistent/plan?test=true',command);
  assert.equal(testResult.status,200);const payload=await testResult.json();
  assert.equal(payload.plan.action,'order_status');assert.match(payload.plan.reply,/Preise prüfen/);assert.equal(payload.orderId,order.id);
  const liveResult=await f.call('/api/ki-assistent/plan',command);
  assert.equal(liveResult.status,200);const live=await liveResult.json();
  assert.equal(live.orderId,undefined);assert.doesNotMatch(live.plan.reply,/Preise prüfen/);
  assert.equal(f.requests.length,0);
  assert.equal((await f.call('/api/ki-assistent/plan?test=true',command,{role:'customer'})).status,403);
});

test('several matching customers are returned for an explicit choice',async t=>{
  const f=await fixture(t,{answer:plan({action:'email',subject:'Abholung',message:'Hallo, ich hole das Auto um 9 Uhr ab.\n\nViele Grüße'})});await connectAI(f);
  await customer(f,{name:'Sabine Müller',email:'sabine@example.invalid'});await customer(f,{name:'Peter Müller',email:'peter@example.invalid'});
  const result=await (await f.call('/api/ki-assistent/plan',{text:'Mail an Müller',confirmed:true})).json();
  assert.equal(result.candidates.length,2);assert.match(result.notice,/Mehrere Kunden/);
});

test('Mira proposes an exact invoice line locally, then saves once after owner approval',async t=>{
  const f=await fixture(t),{createOrder,getOrder,saveOrder}=await import('../src/worker.mjs');
  const created=await createOrder(f.env,{name:'Lena Müller'},true);
  const original=await saveOrder(f.env,{...created,offer:{totalCents:10000,lines:[{title:'Reinigung',amountCents:10000}]}},created.version,'Fixture','test');
  const suffix='?test=true',command={text:'Füg bei der Rechnung von Lena Müller spontan noch Ozonbehandlung für 65 Euro hinzu',confirmed:true};
  const planned=await f.call('/api/ki-assistent/plan'+suffix,command);
  assert.equal(planned.status,200);const plan=await planned.json();
  assert.equal(plan.plan.action,'invoice_draft_line');assert.equal(plan.invoiceDraft.amountCents,6500);assert.equal(plan.invoiceDraft.orderId,original.id);
  assert.equal(plan.invoiceDraft.title,'Ozonbehandlung');
  assert.equal((await getOrder(f.env,original.id)).invoiceDraft,undefined);
  const route='/api/ki-assistent/invoice-draft-line',action={...plan.invoiceDraft,requestId:randomUUID()};
  assert.equal((await f.reviewAndConfirm(route+suffix,action)).status,409);
  assert.equal((await f.reviewAndConfirm(route+suffix,{...action,confirmed:true},{role:'customer'})).status,403);
  assert.equal((await f.call(route,{...action,confirmed:true})).status,404);
  const first=await f.reviewAndConfirm(route+suffix,{...action,confirmed:true});assert.equal(first.status,200,await first.clone().text());
  assert.equal((await first.json()).totalCents,16500);
  const repeat=await f.reviewAndConfirm(route+suffix,{...action,confirmed:true});assert.equal(repeat.status,200);assert.equal((await repeat.json()).alreadyApplied,true);
  const order=await getOrder(f.env,original.id);
  assert.deepEqual(order.offer,original.offer);assert.equal(order.invoice,undefined);assert.equal(order.invoiceDraft.lines.length,2);assert.equal(f.requests.length,0);
});

test('invoice Undo is atomic, scoped, idempotent and never overwrites newer work',async t=>{
  const f=await fixture(t),{createOrder,getOrder,saveOrder}=await import('../src/worker.mjs');
  const created=await createOrder(f.env,{name:'Synthetische Mira-Prüfung'},true);
  const original=await saveOrder(f.env,{...created,offer:{totalCents:10000,lines:[{title:'Reinigung',amountCents:10000}]}},created.version,'Fixture','test');
  const path='/api/ki-assistent',testMode='?test=true',id=randomUUID(),input={orderId:original.id,version:original.version,title:'Ozon',amountCents:6500,requestId:id,confirmed:true};
  const first=await f.reviewAndConfirm(path+'/invoice-draft-line'+testMode,input);assert.equal(first.status,200,await first.clone().text());
  const log=(await (await f.call(path+'/actions'+testMode)).json()).actions;
  assert.equal(log.length,1);assert.equal(log[0].id,id);assert.equal(log[0].reversible,true);
  assert.equal((await (await f.call(path+'/actions')).json()).actions.length,0);
  assert.equal((await f.call(path+'/actions/undo'+testMode,{id})).status,400);
  assert.equal((await f.call(path+'/actions/undo',{id,confirmed:true})).status,404);
  assert.equal((await f.call(path+'/actions/undo'+testMode,{id,confirmed:true},{role:'customer'})).status,403);
  const undo=await f.call(path+'/actions/undo'+testMode,{id,confirmed:true});assert.equal(undo.status,200,await undo.clone().text());
  const restored=await getOrder(f.env,original.id);assert.equal(restored.invoiceDraft,undefined);assert.deepEqual(restored.offer,original.offer);
  assert.equal(restored.invoiceDraftHistory.at(-1).totalCents,16500);
  assert.equal((await (await f.call(path+'/actions/undo'+testMode,{id,confirmed:true})).json()).alreadyUndone,true);
  assert.equal((await (await f.reviewAndConfirm(path+'/invoice-draft-line'+testMode,input)).json()).alreadyApplied,true);
  assert.equal((await getOrder(f.env,original.id)).invoiceDraft,undefined);
  const secondId=randomUUID();
  assert.equal((await f.reviewAndConfirm(path+'/invoice-draft-line'+testMode,{...input,requestId:secondId,version:restored.version})).status,200);
  const newer=await getOrder(f.env,original.id);
  await saveOrder(f.env,{...newer,notes:[{note:'Nicht überschreiben'}]},newer.version,'Fixture','test');
  assert.equal((await f.call(path+'/actions/undo'+testMode,{id:secondId,confirmed:true})).status,409);
  assert.equal((await getOrder(f.env,original.id)).notes[0].note,'Nicht überschreiben');
});

test('Mira uses bounded local search tools without sending subjects or documents to a model',async t=>{
  const f=await fixture(t),{ingestMessage}=await import('../server/mailbox.mjs'),{runMiraTool,miraReadSchemas}=await import('../server/ai/tool-registry.mjs');
  await ingestMessage(f.env,Buffer.from('From: Test <mail@example.invalid>\r\nSubject: Rechnung Mira-Prüfbeleg\r\n\r\nTestinhalt'),{folder:'INBOX',uid:1,uidValidity:'mira'}, {synthetic:true,notify:false});
  const result=await f.call('/api/ki-assistent/plan?test=true',{text:'Postfach durchsuchen: Mira-Prüfbeleg',confirmed:true});
  assert.equal(result.status,200,await result.clone().text());
  const data=await result.json();assert.equal(data.plan.action,'tool_summary');assert.equal(data.items.length,1);assert.match(data.items[0].title,/Rechnung/);
  const context={role:'owner',synthetic:true};
  await assert.rejects(runMiraTool(f.env,'mail.search',{query:'Mira',action:'send'},context),/Unbekannt/);
  await assert.rejects(runMiraTool(f.env,'mail.search',{query:'Mira'},{...context,role:'staff'}),/Betreiber/);
  await assert.rejects(runMiraTool(f.env,'finance.month.status',{month:'2026-12'},context),/Testbereich/);
  assert.ok(miraReadSchemas().every(tool=>tool.inputSchema.additionalProperties===false));
  assert.deepEqual(f.requests,[]);
});

test('an existing WhatsApp conversation is linked by phone number and keeps the 24-hour rule',async t=>{
  const f=await fixture(t);await connectAI(f);
  await customer(f,{name:'Sabine Müller',phone:'0170 1234567'});
  const now=new Date().toISOString();
  await f.env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id) VALUES(?,?,0,?,?,?,?,?,?,?,?,?)`)
    .bind(randomUUID(),'wamid.synthetic','491701234567','491701234567','synthetic','Sabine','text','Hallo',now,now,'100').run();
  const result=await (await f.call('/api/ki-assistent/plan',{text:'WhatsApp an Müller',confirmed:true})).json();
  const whatsapp=result.candidates[0].channels.whatsapp;
  assert.equal(whatsapp.conversationKey,'491701234567');assert.equal(whatsapp.allowed,false);assert.match(whatsapp.reason,/WhatsApp-Verbindung/);
});

test('navigation and unclear commands need no customer and invalid AI values fail closed',async t=>{
  let answer=plan({action:'navigate',customer:'',message:'',view:'calendar',reply:'Ich öffne den Kalender.'});
  const f=await fixture(t,{answer:()=>answer});await connectAI(f);
  let result=await (await f.call('/api/ki-assistent/plan',{text:'Zeig mir den Kalender',confirmed:true})).json();
  assert.equal(result.plan.action,'navigate');assert.equal(result.plan.view,'calendar');assert.deepEqual(result.candidates,[]);
  answer=plan({action:'navigate',view:'../admin'});
  result=await (await f.call('/api/ki-assistent/plan',{text:'öffne etwas',confirmed:true})).json();assert.equal(result.plan.action,'unclear');assert.ok(result.plan.question);
  answer=plan({action:'delete_everything'});
  result=await (await f.call('/api/ki-assistent/plan',{text:'lösche alles',confirmed:true})).json();assert.equal(result.plan.action,'unclear');
});

test('plan requires owner, consent and an approved AI connection',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/api/ki-assistent/plan',{text:'Hallo',confirmed:true},{role:'customer'})).status,403);
  assert.equal((await f.call('/api/ki-assistent/plan',{text:'Hallo',confirmed:true})).status,409);
  await connectAI(f,false);
  assert.equal((await f.call('/api/ki-assistent/plan',{text:'Hallo',confirmed:true})).status,409);
  await connectAI(f);
  assert.equal((await f.call('/api/ki-assistent/plan',{text:'Hallo'})).status,400);
  assert.equal((await f.call('/api/ki-assistent/plan',{text:'',confirmed:true})).status,400);
  assert.equal(f.requests.length,0);
});

test('voice settings are encrypted, checked against the model list and needed for transcription',async t=>{
  const f=await fixture(t);
  const audio=Buffer.from('synthetic-audio');
  assert.equal((await f.call('/api/ki-assistent/transcribe',audio,{type:'audio/webm'})).status,409);
  let response=await f.call('/api/ki-assistent/voice-settings',{apiKey:'synthetic-mistral-key',model:'voxtral-mini-latest',dataApproved:true});assert.equal(response.status,200,await response.text());
  const stored=await f.env.DB.prepare('SELECT * FROM ki_voice_settings WHERE id=1').first();assert.equal(stored.api_key.includes('synthetic-mistral-key'),false);
  const status=await (await f.call('/api/ki-assistent')).json();assert.equal(JSON.stringify(status).includes('synthetic-mistral-key'),false);assert.equal(status.voice.ready,false);
  assert.equal((await f.call('/api/ki-assistent/transcribe',audio,{type:'audio/webm'})).status,409,'unchecked connection');
  assert.equal((await f.call('/api/ki-assistent/voice-check',{})).status,200);
  assert.equal((await (await f.call('/api/ki-assistent')).json()).voice.ready,true);
  response=await f.call('/api/ki-assistent/transcribe',audio,{type:'audio/mp4'});const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));assert.match(result.text,/9 Uhr/);
  assert.equal(f.transcriptions[0].model,'voxtral-mini-latest');assert.equal(f.transcriptions[0].type,'audio/mp4');assert.deepEqual(Buffer.from(f.transcriptions[0].bytes),audio);
  assert.equal((await f.call('/api/ki-assistent/transcribe',audio,{type:'text/plain'})).status,415);
  assert.equal((await f.call('/api/ki-assistent/transcribe',Buffer.alloc(0),{type:'audio/webm'})).status,400);
  assert.equal((await f.call('/api/ki-assistent/transcribe',audio,{type:'audio/webm',headers:{origin:'https://evil.example.invalid'}})).status,403);
  assert.equal((await f.call('/api/ki-assistent/transcribe',audio,{type:'audio/webm',role:'customer'})).status,403);
  assert.equal(f.transcriptions.length,1);
});

test('voice check names available models when the configured one is missing',async t=>{
  const f=await fixture(t,{voice:{models:['voxtral-mini-transcribe-3-0','mistral-small']}});
  await f.call('/api/ki-assistent/voice-settings',{apiKey:'synthetic-mistral-key',model:'voxtral-mini-latest',dataApproved:true});
  const response=await f.call('/api/ki-assistent/voice-check',{});const result=await response.json();
  assert.equal(response.status,502);assert.match(result.error,/voxtral-mini-transcribe-3-0/);
});

test('only the operator panel page may ask for the microphone',async t=>{
  const f=await fixture(t);
  const panel=await f.call('/');assert.equal(panel.headers.get('permissions-policy'),'camera=(), microphone=(self), geolocation=()');
  const script=await f.call('/app.js');assert.equal(script.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=()');
  const api=await f.call('/api/ki-assistent');assert.equal(api.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=()');
});

test('draft card picks a sensible channel and explains blocked channels',()=>{
  const open={whatsapp:{allowed:true},email:{address:'a@example.invalid'},portal:{orderId:'x'}};
  assert.equal(preferredChannel('message',open),'whatsapp');
  assert.equal(preferredChannel('message',{...open,whatsapp:{allowed:false}}),'portal');
  assert.equal(preferredChannel('message',{email:{address:'a@example.invalid'}}),'email');
  assert.equal(preferredChannel('email',{}),'email');assert.equal(preferredChannel('portal_chat',{}),'portal');
  assert.equal(channelProblem('whatsapp',open),'');
  assert.match(channelProblem('whatsapp',{whatsapp:{allowed:false,reason:'24 Std.'}}),/24 Std/);
  assert.match(channelProblem('email',{}),/E-Mail-Adresse/);assert.match(channelProblem('portal',{}),/Auftrag/);
  assert.equal(recordingType({isTypeSupported:type=>type==='audio/mp4'}),'audio/mp4');assert.equal(recordingType(undefined),'');
});

test('offer previews isolate owner and test area and never release an offer or send mail',async t=>{
  const f=await fixture(t);const {createOrder}=await import('../src/worker.mjs');
  const first=await createOrder(f.env,{name:'Müller Test',vehicle:'Golf',package:'Classic',amountCents:14900},true);
  const second=await createOrder(f.env,{name:'Müller Beispiel',vehicle:'Polo',package:'Classic',amountCents:0},true);
  const discarded=await createOrder(f.env,{name:'Müller Entfernt',vehicle:'Bora',package:'Classic',amountCents:0},true,{prepare:o=>({...o,trash:{deletedAt:'2026-12-01'}})});
  const path='/api/ki-assistent/offer-preview';
  assert.equal((await f.call(path+'?test=true',{query:'Müller'},{role:'customer'})).status,403);
  assert.equal((await f.call(path+'?test=true',{query:'Müller'},{headers:{origin:'https://outside.example.invalid'}})).status,403);
  assert.deepEqual((await (await f.call(path,{orderId:first.id})).json()).candidates,[]);
  const before=await f.env.DB.prepare('SELECT * FROM orders ORDER BY id').all();
  const reply=await f.call(path+'?test=true',{query:'Müller'});assert.equal(reply.status,200);
  const result=await reply.json();
  assert.deepEqual(new Set(result.candidates.map(c=>c.orderId)),new Set([first.id,second.id]));
  assert.equal(result.candidates.find(c=>c.orderId===first.id).lines[0].amountCents,14900);
  assert.equal(result.candidates.find(c=>c.orderId===second.id).lines[0].amountCents,null);
  assert.ok(!result.candidates.some(c=>c.orderId===discarded.id));
  const selected=await (await f.call(path+'?test=true',{orderId:first.id})).json();
  assert.equal(selected.candidates[0].orderId,first.id);
  assert.equal(f.requests.length,0);
  assert.deepEqual(await f.env.DB.prepare('SELECT * FROM orders ORDER BY id').all(),before);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_deliveries').first()).n,0);
});

test('secretary checks access, reports evidence and respects the document policy',async t=>{
  const f=await fixture(t);
  for(const name of ['briefing','documents','connections']){
    assert.equal((await f.call('/api/ki-assistent/'+name,{}, {role:'customer'})).status,403);
    const res=await f.call('/api/ki-assistent/'+name,{});
    assert.equal(res.status,200,name);
    const result=await res.json();assert.ok(result.reply);
    if(name==='documents')assert.match(result.reply,/ausgeschaltet/);
    if(name==='connections'){
      assert.equal(result.rows.find(row=>row.label==='Nachrichten').state,'ok');
      assert.equal(result.rows.find(row=>row.label==='WhatsApp').state,'missing');
    }
    assert.equal((await f.call('/api/ki-assistent/'+name+'?test=true',{})).status,409);
  }
  assert.equal(f.requests.length,0);
});

test('connection overview recognizes a refresh-only calendar and uses the newer provider check',async t=>{
  const f=await fixture(t),{protect,setting}=await import('../src/worker.mjs');
  f.env.GOOGLE_CLIENT_ID='mock';f.env.GOOGLE_CLIENT_SECRET='mock';
  for(const [key,value] of Object.entries({calendarOAuth:true,calendarRefreshToken:await protect(f.env,'mock'),calendarId:'primary',calendarProvider:'Google'}))await setting(f.env,key,value);
  const checks=[];
  t.mock.method(globalThis,'fetch',async input=>{
    checks.push(String(input));
    if(String(input).endsWith('/token'))return Response.json({access_token:'mock',expires_in:3600});
    return Response.json({error:'mock transient error'},{status:503});
  });
  const rows=async body=>(await (await f.call('/api/ki-assistent/connections',body)).json()).rows;
  const calendar=list=>list.find(row=>row.label==='Kalender').state;
  assert.equal(calendar(await rows()),'unchecked');
  assert.equal(calendar(await rows({})),'error');
  assert.deepEqual(checks,['https://oauth2.googleapis.com/token','https://www.googleapis.com/calendar/v3/calendars/primary?fields=id%2CtimeZone']);
  assert.equal(calendar(await rows()),'error');
  await setting(f.env,'calendarVerified',true);
  await setting(f.env,'calendarCheckedAt',new Date().toISOString());
  assert.equal(calendar(await rows()),'previous');
});

test('offer preview keeps existing prices separate from a sourced, incomplete workshop calculation',async t=>{
  const f=await fixture(t);const {createOrder}=await import('../src/worker.mjs');
  const {version}=await f.env.DB.prepare('SELECT version FROM service_prices WHERE id=1').first();
  const saved=await f.call('/api/service-prices',{version,prices:{basis:15900}});
  assert.equal(saved.status,200,await saved.clone().text());
  const order=await createOrder(f.env,{name:'Synthetische Anfrage',vehicle:'Golf',packageId:'basis',classId:'kompakt',
    delivery:'Kunde bringt',amountCents:14900,requestedServices:['Smart Repair']},true);
  const before=await f.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(order.id).first();
  const response=await f.call('/api/ki-assistent/offer-preview?test=true',{orderId:order.id});
  assert.equal(response.status,200);
  const {candidates:[candidate],workshop}=await response.json();
  assert.equal(workshop.version,version+1);
  assert.equal(candidate.lines[0].amountCents,14900);
  assert.equal(candidate.priceProposal.lines[0].amountCents,15900);
  assert.equal(candidate.priceProposal.lines[1].amountCents,null);
  assert.equal(candidate.priceProposal.totalCents,null);
  assert.deepEqual(await f.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(order.id).first(),before);
  assert.equal(f.requests.length,0);
});

test('order briefing uses the stored workflow step and isolates the test area',async t=>{
  const f=await fixture(t),id=randomUUID(),at=new Date().toISOString();
  await f.env.DB.prepare('INSERT INTO orders(id,wg,status,data,updated_at,actor,action,synthetic) VALUES(?,?,?,?,?,?,?,1)').bind(id,'TEST-120','Angebot offen','{}',at,'owner','fixture').run();
  const testResult=await (await f.call('/api/ki-assistent/order-status?test=true',{orderId:id})).json();
  assert.equal(testResult.orderId,id);assert.match(testResult.reply,/Kundenannahme/);
  const liveResult=await (await f.call('/api/ki-assistent/order-status',{orderId:id})).json();
  assert.equal(liveResult.orderId,undefined);assert.equal(f.requests.length,0);
});

test('chat voice notes and operator dictation have independent grants',async t=>{
  const f=await fixture(t),audio={bytes:Buffer.from('test'),type:'audio/ogg'};
  await f.call('/api/ki-assistent/voice-settings',{apiKey:'synthetic-voice',dataApproved:true});
  await f.call('/api/ki-assistent/voice-check',{});
  await assert.rejects(transcribeAudio(f.env,audio,false,true),/Sprachnotizen/);
  assert.equal(f.transcriptions.length,0);
  await f.call('/api/ki-assistent/voice-settings',{dataApproved:false,chatApproved:true});
  assert.match((await transcribeAudio(f.env,audio,false,true)).text,/9 Uhr/);
  await assert.rejects(transcribeAudio(f.env,audio,false,false),/Spracherkennung/);
  await f.call('/api/ki-assistent/voice-settings',{dataApproved:false,chatApproved:false});
  await assert.rejects(transcribeAudio(f.env,audio,false,true),/Sprachnotizen/);
  assert.equal(f.transcriptions.length,1);
});

test('spoken follow-ups use only four bounded turns and the approved provider',async t=>{
  const f=await fixture(t);await connectAI(f);
  const history=Array.from({length:6},(_,i)=>({user:'Frage '+i,answer:i===5?'x'.repeat(500)+'TOO_LONG':'Antwort '+i,internal:'PRIVATE'}));
  await f.call('/api/ki-assistent/plan',{text:'Und danach?',confirmed:true,history});
  const sent=JSON.stringify(f.requests[0]);
  assert.match(sent,/Frage 2/);assert.match(sent,/Frage 5/);assert.match(sent,/Und danach/);assert.doesNotMatch(sent,/Frage 0|Frage 1|TOO_LONG|PRIVATE/);
});

test('Mira uses the verified provider for German speech and isolates the training area',async t=>{
  const f=await fixture(t);await connectAI(f);const data={text:'Guten Morgen.',confirmed:true};
  assert.equal((await f.call('/api/ki-assistent/speech?test=true',data)).status,409);
  assert.equal((await f.call('/api/ki-assistent/speech',data,{role:'customer'})).status,403);
  const requests=[];
  f.env.ASSISTANT_ADAPTERS.speechFetch=async(url,options)=>{
    requests.push({url,body:JSON.parse(options.body)});
    return url.includes('googleapis')?Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'audio/L16;rate=24000',data:'AAABAA=='}}]}}]}):new Response(Uint8Array.from([1,2]),{headers:{'Content-Type':'audio/mpeg'}});
  };
  const mp3=await f.call('/api/ki-assistent/speech?test=true',data);
  assert.equal(mp3.headers.get('content-type'),'audio/mpeg');assert.equal(requests[0].body.voice,'marin');
  await f.env.DB.prepare("UPDATE assistant_settings SET provider='gemini' WHERE id=1").run();
  const wav=await f.call('/api/ki-assistent/speech?test=true',data),bytes=Buffer.from(await wav.arrayBuffer());
  assert.equal(wav.headers.get('content-type'),'audio/wav');assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.readUInt32LE(24),24000);assert.equal(bytes.length,48);
  assert.equal(requests[1].body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Achernar');
  await f.env.DB.prepare('UPDATE assistant_settings SET data_approved=0 WHERE id=1').run();
  assert.equal((await f.call('/api/ki-assistent/speech?test=true',data)).status,409);assert.equal(requests.length,2);
});

test('Dot shortcut is stored for the owner and accepts only a direct ChatGPT Dot link',async t=>{
  const f=await fixture(t),route='/api/ki-assistent/dot-link';
  const id='a'.repeat(64)+'~'+'b'.repeat(32),url='https://chatgpt.com/dots?id='+id;
  assert.deepEqual(await (await f.call(route)).json(),{url:''});
  for(const bad of ['https://chatgpt.com.evil.invalid/dots?id='+id,url+'&text=private',url+'#private','https://bad@chatgpt.com/dots?id='+id]){
    assert.equal((await f.call(route,{url:bad})).status,400);
  }
  assert.equal((await f.call(route,{url},{headers:{origin:'https://other.invalid'}})).status,403);
  assert.equal((await f.call(route,{url},{role:'customer'})).status,403);
  assert.equal((await f.call(route+'?test=true',{url})).status,409);
  assert.equal((await f.call(route,{url})).status,200);
  assert.deepEqual(await (await f.call(route)).json(),{url});
  assert.equal((await f.call(route,undefined,{role:'customer'})).status,403);
  assert.equal(f.requests.length,0);
});

test('Dot handoff pilot creates an opaque email draft and reads only an invented order',async t=>{
  const f=await fixture(t),route='/api/ki-assistent/dot-handoff-pilot';
  assert.equal((await f.call(route,{}, {role:'customer'})).status,403);
  assert.equal((await f.call(route,{orderId:'existing'})).status,400);
  const response=await f.call(route,{});
  assert.equal(response.status,200);
  const {draft}=await response.json();
  assert.match(draft.subject,/^White-Gloss · Dot-Paneltest · [a-f0-9]{32}$/);
  assert.equal(draft.to,'');
  assert.match(draft.text,/Keine Kundendaten/);
  const token=draft.subject.split(' · ').at(-1);
  const {mcpRead}=await import('../server/mcp-tools.mjs');
  const identity={id:'synthetic-mcp-test',owner:'synthetic'};
  const demo=await mcpRead(f.env,'panel_dot_handoff_pilot',{token},identity);
  assert.deepEqual(demo,{synthetic:true,reference:'DOT-DEMO-001',vehicle:'VW Golf (fiktiv)',service:'Classic',status:'Preis prüfen'});
  await assert.rejects(mcpRead(f.env,'panel_dot_handoff_pilot',{token:'0'.repeat(32)},identity),/nicht verfügbar/);
  await f.env.DB.prepare("UPDATE settings SET value=json_set(value,'$.expiresAt',0) WHERE key='dotHandoffPilot'").run();
  await assert.rejects(mcpRead(f.env,'panel_dot_handoff_pilot',{token},identity),/abgelaufen/);
  assert.equal((await f.call(route,{})).status,200);
  await assert.rejects(mcpRead(f.env,'panel_dot_handoff_pilot',{token},identity),/nicht verfügbar/);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_deliveries').first()).n,0);
  assert.deepEqual(f.requests,[]);
});

test('real Dot handoff starts disabled and settings cannot be changed by customers or the test area',async t=>{
  const f=await fixture(t),route='/api/ki-assistent/dot-order-handoff';
  assert.deepEqual(await (await f.call(route)).json(),{enabled:false,senderEmail:'',recipient:'',senders:[]});
  assert.equal((await f.call(route,{mode:'configure',enabled:true,senderId:1,recipient:'work@example.invalid',confirmed:true},{role:'customer'})).status,403);
  assert.equal((await f.call(route+'?test=true',{mode:'configure',enabled:false,confirmed:true})).status,409);
  assert.equal((await f.call(route,{mode:'send',orderId:randomUUID(),version:1,confirmed:true})).status,409);
});

test('model routing and provider voice are centrally stored and checked independently',async t=>{
  const f=await fixture(t),{assistantCredentials}=await import('../server/assistant.mjs');
  const checked=[];
  f.env.ASSISTANT_ADAPTERS.check=async config=>{checked.push(config.model);};
  const payload={provider:'openai',apiKey:'synthetic-key',model:'synthetic-pro',fastModel:'synthetic-fast',visionModel:'synthetic-vision',liveVoice:'cedar',dataApproved:true};
  assert.equal((await f.call('/api/assistant/settings',payload)).status,200);
  assert.equal((await f.call('/api/assistant/check',{})).status,200);
  assert.deepEqual(checked,['synthetic-pro','synthetic-fast','synthetic-vision']);
  assert.equal((await assistantCredentials(f.env,'vision')).config.model,'synthetic-vision');
  assert.equal((await assistantCredentials(f.env,'fast')).config.model,'synthetic-fast');
  assert.equal((await assistantCredentials(f.env)).config.voice,'cedar');
  assert.equal((await f.call('/api/assistant/settings',{...payload,liveVoice:'Achernar'})).status,400);
  const updated=await f.call('/api/assistant/settings',{...payload,visionModel:'synthetic-vision-2'});
  assert.equal(updated.status,200);
  assert.equal((await assistantCredentials(f.env)).row.verified_at,null);
});

test('attachment preview is owner-only, same-origin and does not book the document',async t=>{
  const f=await fixture(t),path='/api/ki-assistent/attachment-preview';
  const xml='<not-an-invoice/>';
  assert.equal((await f.call(path,xml,{type:'application/xml',role:'customer'})).status,403);
  assert.equal((await f.call(path,xml,{type:'application/xml',headers:{origin:'https://outside.invalid'}})).status,403);
  assert.equal((await f.call(path,xml,{type:'text/html'})).status,415);
  const result=await f.call(path,xml,{type:'application/xml'});
  assert.equal(result.status,200);assert.equal((await result.json()).kind,'manual');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,0);
  assert.deepEqual(f.requests,[]);
});

test('Mira mail and Cloud tools enforce scope, deduplicate and Undo their exact edits',async t=>{
  const f=await fixture(t),{ingestMessage}=await import('../server/mailbox.mjs');
  const mail=await ingestMessage(f.env,Buffer.from('From: Test <mail@example.invalid>\r\nSubject: Mira Undo\r\n\r\nTest'),{folder:'INBOX',uid:1,uidValidity:'mira-undo'}, {synthetic:true,notify:false});
  const base='/api/ki-assistent',scope='?test=true',fileId=randomUUID(),at=new Date().toISOString();
  await f.env.DB.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,1,'root','Alt.pdf','application/pdf',8,?,?,?)").bind(fileId,'a'.repeat(64),at,at).run();
  const tool=(name,input,options)=>f.reviewAndConfirm(base+'/tools'+scope,{tool:name,input},options);
  const a={requestId:randomUUID(),messageId:mail.id,folder:'Archive'};
  const b={requestId:randomUUID(),fileId,name:'Neu.pdf',folderId:'belege'};
  assert.equal((await tool('mail.message.organize',a,{role:'customer'})).status,403);
  assert.equal((await f.reviewAndConfirm(base+'/tools',{tool:'mail.message.organize',input:a})).status,404);
  assert.equal((await tool('mail.message.organize',{...a,folder:'Trash'})).status,400);
  const archived=await tool('mail.message.organize',a);assert.equal(archived.status,200,await archived.clone().text());
  const moved=await tool('cloud.file.organize',b);assert.equal(moved.status,200,await moved.clone().text());
  assert.equal((await (await tool('cloud.file.organize',b)).json()).alreadyApplied,true);
  assert.equal((await tool('cloud.file.organize',{...b,name:'Andere.pdf'})).status,409);
  const log=await (await f.call(base+'/actions'+scope)).json();
  assert.equal(log.actions.filter(row=>row.reversible).length,2);
  assert.equal((await f.call(base+'/actions/undo'+scope,{id:a.requestId,confirmed:true})).status,200);
  assert.equal((await f.call(base+'/actions/undo'+scope,{id:b.requestId,confirmed:true})).status,200);
  assert.equal((await f.env.DB.prepare('SELECT work_folder FROM mail_message_state WHERE message_id=?').bind(mail.id).first()).work_folder,null);
  const file=await f.env.DB.prepare('SELECT "name",folder_id FROM cloud_files WHERE id=?').bind(fileId).first();
  assert.equal(file.name,'Alt.pdf');assert.equal(file.folder_id,'root');
  const c={...b,requestId:randomUUID()};
  assert.equal((await tool('cloud.file.organize',c)).status,200);
  await f.env.DB.prepare("UPDATE cloud_files SET name='Manuell.pdf' WHERE id=?").bind(fileId).run();
  assert.equal((await f.call(base+'/actions/undo'+scope,{id:c.requestId,confirmed:true})).status,409);
  assert.equal((await f.env.DB.prepare('SELECT name FROM cloud_files WHERE id=?').bind(fileId).first()).name,'Manuell.pdf');
});

test('Mira Undo restores operational status, workshop draft and task without signing or sending',async t=>{
  const f=await fixture(t),{createOrder,getOrder,saveOrder}=await import('../src/worker.mjs');
  const {saveTask}=await import('../server/mailbox-center.mjs');
  const initial=await createOrder(f.env,{name:'Synthetischer Werkstattauftrag'},true);
  const completed=await saveOrder(f.env,{...initial,status:'Erledigt',acceptance:{mode:'existing'},appointment:{confirmation:{mode:'existing'}}},initial.version,'Fixture','test');
  const inWork=await saveOrder(f.env,{...completed,status:'In Arbeit'},completed.version,'Fixture','test');
  const base='/api/ki-assistent',scope='?test=true',undo=id=>f.call(base+'/actions/undo'+scope,{id,confirmed:true});
  const tool=(name,input)=>f.reviewAndConfirm(base+'/tools'+scope,{tool:name,input});
  const first=randomUUID(),second=randomUUID(),third=randomUUID();
  const status=await tool('order.setStatus',{orderId:inWork.id,version:inWork.version,requestId:first,status:'Erledigt',reason:'Arbeiten abgeschlossen'});
  assert.equal(status.status,200,await status.clone().text());
  assert.equal((await getOrder(f.env,inWork.id)).status,'Erledigt');
  const reverted=await undo(first);assert.equal(reverted.status,200,await reverted.clone().text());
  const restored=await getOrder(f.env,inWork.id);assert.equal(restored.status,'In Arbeit');assert.equal(restored.completedAt,undefined);
  const protocol=await tool('workshop.protocol.update',{orderId:inWork.id,version:restored.version,requestId:second,kind:'intake',note:'Beispielnotiz',check:'damageKnown',checked:true});
  assert.equal(protocol.status,200,await protocol.clone().text());
  const recorded=await getOrder(f.env,inWork.id);assert.equal(recorded.workshop.intake.checklist.damageKnown,true);assert.equal(recorded.intake,undefined);
  assert.equal((await undo(second)).status,200);
  assert.equal((await getOrder(f.env,inWork.id)).workshop.intake,undefined);
  const task=await saveTask(f.env,{title:'Beispielaufgabe'},1);
  assert.equal((await tool('task.setDone',{taskId:task.id,done:true,requestId:third})).status,200);
  assert.equal((await undo(third)).status,200);
  assert.equal((await f.env.DB.prepare('SELECT done FROM mail_tasks WHERE id=?').bind(task.id).first()).done,0);
});

test('Mira reviews a registration PDF and imports it only into the selected, unchanged order',async t=>{
  const fields={summary:'Teil I',holderName:'Anna Muster',vin:'WVWZZZ1KZ6W000001',plate:'BB WG 67',
    manufacturer:'VW',model:'Golf',firstRegistered:'2024-02-29',supplier:'',invoiceNumber:'',grossAmount:'',documentDate:''};
  const f=await fixture(t,{answer:fields});await connectAI(f);
  const {createOrder,saveOrder}=await import('../src/worker.mjs'),{getVehicle,getCustomer}=await import('../src/customers.mjs');
  const order=await createOrder(f.env,{name:'Betreuter Kunde'},true);
  const route='/api/ki-assistent',scope='?test=true';
  const analyze=route+'/image-analysis?test=true&kind=registration';
  const pdf={type:'application/pdf',headers:{'X-Mira-Confirmed':'true'}};
  assert.equal((await f.call(analyze,'%PDF-1.6',{type:'application/pdf'})).status,403);
  assert.equal((await f.call(analyze,'not-a-pdf',pdf)).status,415);
  const response=await f.call(analyze,'%PDF-1.6',pdf);
  assert.equal(response.status,200,await response.clone().text());
  const report=await response.json();assert.equal(report.fields.holderName,fields.holderName);
  assert.equal(report.fields.manufacturer,fields.manufacturer);
  assert.equal(f.requests[0].input[0].content[1].type,'input_file');
  assert.match(f.requests[0].input[0].content[1].file_data,/^data:application\/pdf;base64,/);
  assert.equal((await f.call(analyze,'%PDF-1.6',pdf)).status,200);
  assert.equal(f.requests.length,1);
  const targetRoute=route+'/registration-target?test=true&orderId='+order.id;
  const target=(await (await f.call(targetRoute)).json());
  assert.equal(target.customerName,'Betreuter Kunde');
  const {customerName,vehicleLabel,vehicleId,vehicleVersion,...binding}=target;
  const post=input=>f.reviewAndConfirm(route+'/tools'+scope,{tool:'vehicle.registration.import',input});
  const data={...binding,requestId:randomUUID(),holderName:fields.holderName,make:'VW',model:'Golf',plate:fields.plate,vin:fields.vin,
    firstRegistered:fields.firstRegistered,confirmed:true};
  assert.equal((await post({...data,confirmed:false})).status,400);
  assert.equal((await post({...data,firstRegistered:'2023-02-29'})).status,400);
  assert.equal((await f.reviewAndConfirm(route+'/tools',{tool:'vehicle.registration.import',input:data})).status,404);
  assert.equal((await f.reviewAndConfirm(route+'/tools'+scope,{tool:'vehicle.registration.import',input:data},{role:'customer'})).status,403);
  const imported=await post(data);assert.equal(imported.status,200,await imported.clone().text());
  const result=await imported.json(),vehicle=await getVehicle(f.env,result.vehicleId);
  assert.equal(vehicle.holderName,fields.holderName);
  assert.equal(vehicle.firstRegistered,fields.firstRegistered);
  assert.equal(vehicle.customerId,binding.customerId);
  assert.equal((await getCustomer(f.env,binding.customerId)).name,'Betreuter Kunde');
  assert.equal((await (await post(data)).json()).alreadyApplied,true);
  const updated=await (await f.call(targetRoute)).json();
  assert.equal(updated.vehicleId,result.vehicleId);
  const next={...data,requestId:randomUUID(),vehicleId:updated.vehicleId,vehicleVersion:updated.vehicleVersion};
  assert.equal((await post({...next,vin:'WVWZZZ1KZ6W000002'})).status,409);
  await saveOrder(f.env,{...order,notes:[{note:'Späterer Bearbeitungsstand'}]},order.version,'Fixture','test');
  assert.equal((await post(next)).status,409);
});

test('Mira calendar previews are inert, use session-bound click and voice, and recheck occupied slots',async t=>{
  const f=await fixture(t),{createOrder,getOrder}=await import('../src/worker.mjs');
  const {createNativeApprovals}=await import('../server/ai/native-approval.mjs');
  const order=await createOrder(f.env,{name:'Mira Kalender Test'},true);
  const other=await createOrder(f.env,{name:'Mira Kollision Test'},true);
  const root='/api/ki-assistent',scope='?test=true',commands=[];
  const book='Termin buchen: 2090-10-17 11:00, 60 Minuten';
  const stage=(text,orderId)=>f.call(root+'/plan'+scope,{text,orderId,confirmed:true});
  const result=await stage(book,order.id);assert.equal(result.status,200,await result.clone().text());
  const preview=await result.json();assert.equal(preview.approval.tool,'calendar.appointment.save');
  assert.match(preview.plan.reply,/Nur Panel-Kalender geprüft/);
  assert.equal((await getOrder(f.env,order.id)).appointment,undefined);
  assert.equal((await f.call(root+'/confirm',{id:preview.approval.id,confirmed:true})).status,404);
  assert.equal((await f.call(root+'/confirm'+scope,{id:preview.approval.id,confirmed:true})).status,200);
  assert.equal((await stage(book,other.id)).status,409);
  const voice=createNativeApprovals(f.env,{session:'1'.repeat(64),valid:()=>true,notify:event=>commands.push(event)});
  t.after(()=>voice.close());
  const context={orderId:order.id,synthetic:true};
  const move='Termin verschieben: 2090-10-17 13:15, 75 Minuten';
  const voicePreview=await voice.propose(move,context);assert.equal(voicePreview.approval,true);
  assert.match(await voice.transcript('Ja',context).then(result=>result.reply),/warte/);
  voice.presented();
  assert.match(await voice.transcript('Ja, mach das',context).then(result=>result.reply),/gespeichert/);
  const appointment=(await getOrder(f.env,order.id)).appointment;
  assert.equal(appointment.duration,75);
  assert.equal(appointment.start,'2090-10-17T11:15:00.000Z');
  assert.equal(appointment.confirmation,undefined);
  assert.equal(commands.filter(event=>event.type==='approval').length,1);
  assert.equal(f.requests.length,0);
});

test('native read-only summaries do not leave the active session or disclose raw records',async t=>{
  const f=await fixture(t),{createNativeApprovals}=await import('../server/ai/native-approval.mjs');
  const notify=()=>assert.fail('read-only summaries do not create an approval');
  const voice=createNativeApprovals(f.env,{session:'1'.repeat(64),valid:()=>true,notify});
  t.after(()=>voice.close());
  const context={orderId:'',synthetic:true};
  const text='Kalender prüfen: 2090-10-17';
  assert.match((await voice.propose(text,context)).reply,/freigeben/);
  const approved={...context,panelSpeech:true};
  assert.match((await voice.propose(text,approved)).reply,/0 Termine im Panel/);
  assert.equal(voice.hasPending(),false);
  assert.deepEqual(f.requests,[]);
});

test('undo revokes the exact staged draft approval without affecting another session or a completed write',async t=>{
  const f=await fixture(t),{createOrder,getOrder}=await import('../src/worker.mjs');
  const order=await createOrder(f.env,{name:'Mira Undo Termin'},true);
  const scope='?test=true',root='/api/ki-assistent';
  const stage=()=>f.call(root+'/plan'+scope,{text:'Termin buchen: 2090-10-17 11:00, 60 Minuten',orderId:order.id,confirmed:true});
  const first=(await (await stage()).json()).approval.id;
  const second=(await (await stage()).json()).approval.id;
  assert.ok((await (await f.call(root+'/actions'+scope)).json()).actions.some(entry=>entry.id===first&&entry.reversible));
  assert.equal((await f.call(root+'/actions/undo'+scope,{id:first,confirmed:true},{role:'customer'})).status,403);
  const {undoStagedMiraApproval}=await import('../server/ai/approvals.mjs');
  assert.equal(await undoStagedMiraApproval(f.env,'1'.repeat(64),true,first),null);
  const undo=id=>f.call(root+'/actions/undo'+scope,{id,confirmed:true});
  const confirm=id=>f.call(root+'/confirm'+scope,{id,confirmed:true});
  assert.equal((await undo(first)).status,200);
  assert.equal((await (await undo(first)).json()).alreadyUndone,true);
  assert.equal((await confirm(first)).status,409);
  assert.equal((await getOrder(f.env,order.id)).appointment,undefined);
  assert.equal((await confirm(second)).status,200);
  assert.equal((await undo(second)).status,200);
  assert.equal((await getOrder(f.env,order.id)).appointment,null);
  assert.equal(await f.env.DB.prepare('SELECT 1 FROM appointments WHERE order_id=?').bind(order.id).first(),null);
});

test('Mira replies in the right Kanzlei thread only after explicit session approval',async t=>{
  const f=await fixture(t),advisorId=randomUUID(),questionId=randomUUID(),now=new Date().toISOString();
  await f.env.DB.prepare('INSERT INTO advisor_accounts(id,company,email,enabled,revision,created_at,updated_at) VALUES(?,?,?,1,?,?,?)')
    .bind(advisorId,'Kanzlei Test','kanzlei@example.invalid',randomUUID(),now,now).run();
  const providerId=randomUUID(),org=randomUUID();
  await f.env.DB.prepare('INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(org,'DE89370400440532013000',providerId,'fixture','completed','debit',2500,'EUR','Reiniger','',now,now,'{}',now).run();
  const bank=await f.env.DB.prepare('SELECT revision_id FROM accounting_bank_revisions WHERE provider_id=?').bind(providerId).first();
  const target=String(bank.revision_id);
  await f.env.DB.prepare("INSERT INTO advisor_comments VALUES(?,'bank',?,?,?,?)").bind(questionId,target,'Beleg vorhanden?','advisor:'+advisorId,now).run();
  const api='/api/ki-assistent',command='Kanzlei beantworten: '+questionId+', Der Beleg liegt vor.';
  const stage=(query='')=>f.call(api+'/plan'+query,{text:command,confirmed:true});
  assert.equal((await stage('?test=true')).status,409);
  const staged=await stage();assert.equal(staged.status,200,await staged.clone().text());
  const approval=(await staged.json()).approval;
  assert.equal(approval.tool,'advisor.question.answer');
  assert.deepEqual(approval.details,['Beleg vorhanden?','Der Beleg liegt vor.']);
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM advisor_comments WHERE actor='owner'").first()).n,0);
  assert.equal((await f.call(api+'/confirm',{id:approval.id,confirmed:true},{role:'customer'})).status,403);
  const confirm=()=>f.call(api+'/confirm',{id:approval.id,confirmed:true});
  assert.equal((await confirm()).status,200);
  assert.equal((await confirm()).status,200);
  const rows=(await f.env.DB.prepare("SELECT target_id,body FROM advisor_comments WHERE actor='owner'").all()).results;
  assert.deepEqual(rows.map(row=>({...row})),[{target_id:target,body:'Der Beleg liegt vor.'}]);
});

test('Mira saves and undoes separate correction and supplement drafts without altering a finalized invoice',async t=>{
  const f=await fixture(t),{createOrder,getOrder,saveOrder}=await import('../src/worker.mjs');
  const base=await createOrder(f.env,{name:'Mira Rechnungstest'},true);
  const invoice={id:randomUUID(),number:'WG-000931',provider:'qonto',status:'unpaid',totalCents:10000,vatBasisPoints:1900,
    lines:[{title:'Reinigung',amountCents:10000}]};
  const order=await saveOrder(f.env,{...base,invoice},base.version,'Fixture','test');
  const api='/api/ki-assistent',scope='?test=true';
  async function prepare(text){
    const staged=await f.call(api+'/plan'+scope,{text,orderId:order.id,confirmed:true});
    assert.equal(staged.status,200,await staged.clone().text());
    const approval=(await staged.json()).approval;
    assert.equal(approval.tool,'invoice.followup.prepare');
    const confirmed=await f.call(api+'/confirm'+scope,{id:approval.id,confirmed:true});
    assert.equal(confirmed.status,200,await confirmed.clone().text());
    return (await confirmed.json()).actionId;
  }
  const undo=id=>f.call(api+'/actions/undo'+scope,{id,confirmed:true});
  const first=await prepare('Korrekturentwurf: Rechnungsanschrift nach Absprache');
  assert.equal((await getOrder(f.env,order.id)).miraInvoiceFollowups.correction.reason,'Rechnungsanschrift nach Absprache');
  assert.equal((await undo(first)).status,200);
  const second=await prepare('Nachtragsentwurf: Ozon für 65 Euro');
  const updated=await getOrder(f.env,order.id);
  assert.deepEqual(updated.invoice,invoice);
  assert.equal(updated.miraInvoiceFollowups.supplement.lines[0].amountCents,6500);
  assert.equal((await undo(second)).status,200);
  assert.equal((await (await undo(second)).json()).alreadyUndone,true);
  assert.equal((await getOrder(f.env,order.id)).miraInvoiceFollowups,undefined);
  const third=await prepare('Korrekturentwurf: Position nach Absprache korrigieren');
  const latest=await getOrder(f.env,order.id);
  await saveOrder(f.env,{...latest,notes:[{note:'Nicht überschreiben'}]},latest.version,'Fixture','test');
  assert.equal((await undo(third)).status,409);
  assert.deepEqual((await getOrder(f.env,order.id)).invoice,invoice);
  assert.equal(f.requests.length,0);
});

test('Mira confirms a reviewed offer or an existing binding appointment without double sending',async t=>{
  const f=await fixture(t),{createOrder,setting,saveOrder}=await import('../src/worker.mjs');
  await setting(f.env,'numberAudit',true);
  const target='kunde@example.invalid',customerOrder=await createOrder(f.env,{name:'Mira Versandtest',email:target},false);
  let order=await saveOrder(f.env,{...customerOrder,status:'Angebot offen',offerToken:'opaque-fixture',
    offer:{totalCents:12500,expiresAt:'2090-10-17T09:00:00Z'}},customerOrder.version,'Fixture','test');
  const offers=[],messages=[];
  f.env.operations.action=async(_env,current,operation)=>{offers.push([current.id,current.version,operation]);};
  f.env.MAILBOX_ADAPTERS={async verifySmtp(){},async sendMail(_config,message){messages.push(message);return {accepted:[message.to]};}};
  const mailbox=await f.call('/api/mailbox/settings',{email:owner,username:owner,password:'synthetic-fixture',
    imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true});
  assert.equal(mailbox.status,200,await mailbox.clone().text());
  assert.equal((await f.call('/api/mailbox/check',{kind:'smtp'})).status,200);
  const root='/api/ki-assistent';
  const ask=(text,scope='')=>f.call(root+'/plan'+scope,{text,orderId:order.id,confirmed:true});
  const confirm=id=>f.call(root+'/confirm',{id,confirmed:true});
  assert.equal((await ask('Terminzusage senden')).status,409);
  assert.equal((await ask('Angebot senden','?test=true')).status,409);
  const proposal=await ask('Angebot senden');assert.equal(proposal.status,200,await proposal.clone().text());
  const offerId=(await proposal.json()).approval.id;
  assert.equal(offers.length,0);
  assert.equal((await confirm(offerId)).status,200);
  assert.equal((await confirm(offerId)).status,200);
  assert.deepEqual(offers,[[order.id,order.version,'sendOffer']]);
  order=await saveOrder(f.env,{...order,status:'Termin verbindlich',acceptance:{mode:'offline',at:new Date().toISOString()},
    appointment:{start:'2090-10-17T09:00:00Z',end:'2090-10-17T10:00:00Z',confirmation:{mode:'online'},delivery:'Kunde bringt',location:'Teststraße 1'}},
    order.version,'Fixture','test');
  const appointment=await ask('Terminzusage senden');assert.equal(appointment.status,200,await appointment.clone().text());
  const appointmentId=(await appointment.json()).approval.id;
  assert.equal(messages.length,0);
  const sent=await confirm(appointmentId);assert.equal(sent.status,200,await sent.clone().text());
  assert.equal(messages.length,1);assert.equal(messages[0].to,target);
  assert.match(messages[0].text,/17\.10\.2090/);
  const repeat=(await (await ask('Terminzusage senden')).json()).approval.id;
  assert.equal((await confirm(repeat)).status,200);
  assert.equal(messages.length,1);
});

test('Mira draft log can undo task creation and edits, but never a later manual edit',async t=>{
  const f=await fixture(t),api='/api/ki-assistent',scope='?test=true';
  async function approve(text){
    const preview=await f.call(api+'/plan'+scope,{text,confirmed:true});
    assert.equal(preview.status,200,await preview.clone().text());
    const id=(await preview.json()).approval.id;
    const saved=await f.call(api+'/confirm'+scope,{id,confirmed:true});assert.equal(saved.status,200,await saved.clone().text());
    const {actionId}=await saved.json();assert.equal(actionId,id);return id;
  }
  const created=await approve('Aufgabenentwurf: Frist prüfen');
  assert.equal((await f.call(api+'/actions/undo'+scope,{id:created,confirmed:true})).status,200);
  assert.equal(await f.env.DB.prepare('SELECT id FROM mail_tasks WHERE id=?').bind(created).first(),null);
  const id=await approve('Aufgabenentwurf: Original');
  const edit=await approve('Aufgabenentwurf '+id+': Geändert');
  assert.equal((await f.call(api+'/actions/undo'+scope,{id:edit,confirmed:true})).status,200);
  assert.equal((await f.env.DB.prepare('SELECT title FROM mail_tasks WHERE id=?').bind(id).first()).title,'Original');
  const next=await approve('Aufgabenentwurf '+id+': Neuer Text');
  await f.env.DB.prepare("UPDATE mail_tasks SET updated_at='2100-01-01',title='Neuere Arbeit' WHERE id=?").bind(id).run();
  assert.equal((await f.call(api+'/actions/undo'+scope,{id:next,confirmed:true})).status,409);
});

test('mail draft, WhatsApp draft and Smart-Tab correction can each be undone without sending',async t=>{
  const f=await fixture(t),api='/api/ki-assistent',scope='?test=true';
  const {ingestMessage}=await import('../server/mailbox.mjs');
  const {id:mail}=await ingestMessage(f.env,Buffer.from('From: Test <me@example.invalid>\r\nSubject: Termin\r\n\r\nBitte melden.'),{folder:'INBOX',uid:1,uidValidity:'done'},{synthetic:true,notify:false});
  const wa=randomUUID(),now=new Date().toISOString();
  await f.env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
    VALUES(?,?,1,'491234567','491234567','491234567','Kunde','text','Hallo',?,?,'111')`).bind(wa,'wamid.'+wa,now,now).run();
  for(const [text,table,key] of [
    ['E-Mail-Antwortentwurf '+mail+': Gern.', 'mail_drafts','id'],
    ['WhatsApp-Antwortentwurf '+wa+': Gern.', 'whatsapp_reply_drafts','id'],
    ['Smart-Tab korrigieren '+mail+': other','mail_category_overrides','message_id']
  ]){
    const preview=await f.call(api+'/plan'+scope,{text,confirmed:true});assert.equal(preview.status,200,await preview.clone().text());
    const stage=(await preview.json()).approval.id;
    const saved=await f.call(api+'/confirm'+scope,{id:stage,confirmed:true});assert.equal(saved.status,200,await saved.clone().text());
    const target=key==='id'?stage:mail;
    assert.ok(await f.env.DB.prepare('SELECT 1 FROM '+table+' WHERE '+key+'=?').bind(target).first());
    const undo=await f.call(api+'/actions/undo'+scope,{id:stage,confirmed:true});assert.equal(undo.status,200,await undo.clone().text());
    assert.equal(await f.env.DB.prepare('SELECT 1 FROM '+table+' WHERE '+key+'=?').bind(target).first(),null);
  }
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_deliveries').first()).n,0);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_outgoing').first()).n,0);
});

test('Mira customer, order and offer tools require approval and preserve issued records',async t=>{
  const f=await fixture(t),api='/api/ki-assistent',scope='?test=true';
  const {createOrder,getOrder}=await import('../src/worker.mjs');
  const order=await createOrder(f.env,{name:'Mira Schreibtest'},true);
  async function approve(text){
    const preview=await f.call(api+'/plan'+scope,{text,orderId:order.id,confirmed:true});
    assert.equal(preview.status,200,await preview.clone().text());
    const {id}=((await preview.json()).approval);
    assert.equal((await f.call(api+'/confirm'+scope,{id,confirmed:true},{role:'customer'})).status,403);
    const saved=await f.call(api+'/confirm'+scope,{id,confirmed:true});assert.equal(saved.status,200,await saved.clone().text());
    return id;
  }
  await approve('Kundenakte ändern: Telefon: 07451 123456');
  assert.equal((await getOrder(f.env,order.id)).source.phone,undefined);
  await approve('Auftrag ändern: Fahrzeug: VW Golf');
  assert.equal((await getOrder(f.env,order.id)).source.vehicle,'VW Golf');
  const id=await approve('Angebotsentwurf speichern: Ozonbehandlung für 65 Euro');
  const stored=await getOrder(f.env,order.id);
  assert.equal(stored.assessment.totalCents,6500);assert.equal(stored.offer,undefined);
  assert.equal((await f.call(api+'/actions/undo'+scope,{id,confirmed:true})).status,200);
  assert.equal((await getOrder(f.env,order.id)).assessment,undefined);
});

test('Mira stellt kein Angebot bereit, solange der Abholpreis offen ist; die Vorschau nennt den Preis unklar',async t=>{
  const f=await fixture(t),api='/api/ki-assistent';
  const {createOrder,getOrder,saveOrder,setting}=await import('../src/worker.mjs'),{transition}=await import('../src/domain.mjs');await setting(f.env,'numberAudit',true);
  const free={name:'Synthetische Abholung',packageId:'basis',classId:'kompakt',delivery:'Abholung',citySlug:'sulz-am-neckar',amountCents:16900,pickupCents:0};
  const away=await createOrder(f.env,{...free,citySlug:'calw'},true),near=await createOrder(f.env,free,true);
  const {candidates}=await (await f.call(api+'/offer-preview?test=true',{query:'Synthetische Abholung'})).json();
  const unclear=order=>candidates.find(candidate=>candidate.orderId===order.id).priceUnclear;
  assert.equal(unclear(away),true);assert.equal(unclear(near),false);
  // Entwurf nur mit Gesamtbetrag, wie ihn Mira selbst speichert: Der offene Abholpreis darf nicht untergehen.
  const {executeMiraBusinessWrite,previewMiraBusinessWrite}=await import('../server/ai/business-writes.mjs');
  for(const [source,open] of [[{...free,citySlug:'calw'},true],[free,false]]){
    const order=await createOrder(f.env,source,false);
    await executeMiraBusinessWrite(f.env,'order.offer.draft',{orderId:order.id,version:order.version,value:'Classic mit Abholung',amountCents:16900,requestId:randomUUID()},false);
    const preview=()=>previewMiraBusinessWrite(f.env,'Angebot erstellen',order.id,false);
    if(!open){assert.equal((await preview()).tool,'order.offer.create');continue;}
    await assert.rejects(preview,error=>error.status===409&&/Abholpreis ist noch offen/.test(error.message));
    assert.equal((await getOrder(f.env,order.id)).status,'Preise prüfen');
    const current=await getOrder(f.env,order.id);
    await saveOrder(f.env,transition(current,'price',{lines:[{id:'package',kind:'package',title:'Classic',amountCents:16900},{id:'pickup',kind:'pickup',title:'Abholung',amountCents:4500}]}),current.version,'Test');
    assert.equal((await preview()).tool,'order.offer.create');
  }
});

test('Mira website draft uses the existing draft editor and undo does not change published content',async t=>{
  const f=await fixture(t),api='/api/ki-assistent';
  const {ensureWebsiteCatalog}=await import('../src/website-catalog.mjs');
  await ensureWebsiteCatalog(f.env);
  const page=await f.env.DB.prepare("SELECT * FROM website_pages WHERE status IN ('draft','active') ORDER BY slug LIMIT 1").first();
  assert.ok(page);
  const response=await f.call(api+'/plan',{text:'Website-Entwurf: '+page.slug+', Titel: Überarbeiteter Entwurf',confirmed:true});
  assert.equal(response.status,200,await response.clone().text());
  const {id}=(await response.json()).approval;
  assert.equal((await f.call(api+'/confirm',{id,confirmed:true})).status,200);
  const get=()=>f.env.DB.prepare('SELECT * FROM website_pages WHERE id=?').bind(page.id).first();
  assert.equal(JSON.parse((await get()).draft).title,'Überarbeiteter Entwurf');
  const undo=await f.call(api+'/actions/undo',{id,confirmed:true});assert.equal(undo.status,200,await undo.clone().text());
  const restored=await get();
  assert.equal(restored.draft,page.draft);assert.equal(restored.published,page.published);
  assert.equal(f.requests.length,0);
});

for(const provider of ['gemini','openai','xai'])test('native '+provider+' contract renders a draft and follow-up on the same connection',async t=>{
  let turns=0;
  const f=await fixture(t,{answer:()=>++turns===1?plan({action:'unclear',customer:'',message:'',question:'Welche Kundin?',reply:''}):plan({action:'email',customer:'Müller',reply:'Entwurf bereit.'})});
  await connectAI(f);await customer(f,{name:'Sabine Müller',email:'sabine@example.invalid'});
  const {createNativeApprovals}=await import('../server/ai/native-approval.mjs');
  const {liveTurns}=await import('../server/ki-live-protocol.mjs');
  const browser=[],upstream=[],context={orderId:'',synthetic:false,panelSpeech:false};
  const native=createNativeApprovals(f.env,{session:'1'.repeat(64),valid:()=>true,notify:event=>browser.push(event)});
  const connection=liveTurns(provider,{control:event=>browser.push(event),audio(){},sendProvider:event=>upstream.push(event),fail:assert.fail,
    native:{propose:text=>native.propose(text,context),transcript:text=>native.transcript(text,context),hasPending:()=>native.hasPending(),presented:()=>native.presented()}});
  t.after(()=>{connection.close();native.close();});
  async function send(text,id){
    if(provider==='gemini'){
      connection.event({serverContent:{inputTranscription:{text,finished:true}}});
      connection.event({toolCall:{functionCalls:[{id,name:'panel_auftrag',args:{text:'not trusted'}}]}});
    }else{
      connection.event({type:'input_audio_buffer.speech_started',item_id:id});
      connection.event({type:'conversation.item.input_audio_transcription.completed',item_id:id,transcript:text});
      connection.event({type:'response.function_call_arguments.done',name:'panel_auftrag',call_id:id,arguments:'{}'});
    }
    for(let i=0;i<30&&!browser.some(e=>e.type==='panel-command'&&e.text===text);i++)await new Promise(r=>setTimeout(r,5));
    assert.ok(browser.some(e=>e.type==='panel-command'&&e.text===text));
    if(provider==='gemini')connection.event({serverContent:{turnComplete:true}});
  }
  await send('Schreibe eine Antwort','draft-first');
  await send('Sabine Müller','draft-next');
  assert.ok(!browser.some(e=>e.type==='command'));
  assert.match(JSON.stringify(upstream),/Welche Kundin/);
  assert.equal(browser.filter(e=>e.type==='panel-command').at(-1).result.candidates[0].name,'Sabine Müller');
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_deliveries').first()).n,0);
});

test('arming a browser-prepared approval keeps native confirmation bound to its original owner session',async t=>{
  const f=await fixture(t);
  const {createNativeApprovals}=await import('../server/ai/native-approval.mjs');
  const {stageMiraApproval}=await import('../server/ai/approvals.mjs');
  const ownerSession='1'.repeat(64),otherSession='2'.repeat(64);
  const {id}=await stageMiraApproval(f.env,ownerSession,true,'task.draft.save',{title:'Nativ bestätigt'});
  const voice=(session)=>createNativeApprovals(f.env,{session,valid:()=>true,notify(){}});
  const ownerVoice=voice(ownerSession),foreign=voice(otherSession);
  t.after(()=>{ownerVoice.close();foreign.close();});
  const context={orderId:'',synthetic:true};
  assert.match((await foreign.arm(id,context)).reply,/nicht mehr verfügbar/);
  assert.equal(foreign.hasPending(),false);
  assert.match((await ownerVoice.arm(id,context)).reply,/sichtbare Zusammenfassung/);
  assert.match((await ownerVoice.transcript('Ja',context)).reply,/warte/);
  ownerVoice.presented();
  assert.match((await ownerVoice.transcript('Ja',context)).reply,/Aufgabe gespeichert/);
  assert.equal((await f.env.DB.prepare('SELECT title FROM mail_tasks WHERE id=?').bind(id).first()).title,'Nativ bestätigt');
});

test('Mira-Skills prüfen Rollen, Bereiche, vier Runden und sitzungsgebundene Freigaben',async t=>{
  const f=await fixture(t),base='/api/ki-assistent',scope='?test=true';
  const invoke=steps=>f.call(base+'/skills/run'+scope,{steps});
  const catalog=await (await f.call(base+'/skills'+scope)).json();
  assert.equal(new Set(catalog.skills.map(s=>s.skillGroup)).size,5);
  assert.equal(catalog.skills.length,31);
  assert.ok(catalog.skills.every(s=>s.parameters.additionalProperties===false));
  const reads=['get_service_catalog','get_unread_action_inbox','list_stalled_orders','search_cloud_documents'].map((name,i)=>({name,input:[{},{},{days:7},{query:'nicht vorhanden'}][i]}));
  const result=await invoke(reads);assert.equal(result.status,200);assert.equal((await result.json()).results.length,4);
  assert.equal((await invoke([...reads,reads[0]])).status,400);
  assert.equal((await invoke([{name:'list_stalled_orders',input:{days:366}}])).status,400);
  assert.equal((await f.call(base+'/skills/run'+scope,{steps:reads},{role:'customer'})).status,403);
  const draft={name:'create_task_or_reminder',input:{title:'Synthetische Mira-Aufgabe'}};
  const propose=async()=>{const res=await invoke([draft]);assert.equal(res.status,200);return (await res.json()).approval;};
  const count=async()=>(await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_tasks WHERE title=?').bind(draft.input.title).first()).n;
  const first=await propose();assert.equal(first.state,'pending_approval');assert.equal(await count(),0);
  assert.equal((await f.call(base+'/actions/undo'+scope,{id:first.id,confirmed:true})).status,200);
  assert.equal((await f.call(base+'/confirm'+scope,{id:first.id,confirmed:true})).status,409);
  const second=await propose(),confirm=()=>f.call(base+'/confirm'+scope,{id:second.id,confirmed:true});
  assert.equal((await confirm()).status,200);assert.equal((await confirm()).status,200);assert.equal(await count(),1);
  const audit=await (await f.call(base+'/actions'+scope)).json();
  assert.ok(audit.actions.some(a=>a.id===second.id&&a.skill==='create_task_or_reminder'&&a.state==='done'));
  const third=await propose();
  catalog.config.enabled.operations_calendar=false;
  assert.equal((await f.call(base+'/skills/preferences'+scope,catalog.config)).status,200);
  assert.equal((await invoke([draft])).status,403);
  assert.equal((await f.call(base+'/confirm'+scope,{id:third.id,confirmed:true})).status,403);
  assert.equal(await count(),1);
  assert.equal((await invoke([{name:'trigger_receipt_qonto_match',input:{}}])).status,409);
  assert.deepEqual(f.requests,[]);
});

test('Mira verwendet Katalogpreise und Kalenderbelegung und übernimmt Nachrichtendaten erst nach Prüfung',async t=>{
  const f=await fixture(t),base='/api/ki-assistent',scope='?test=true';
  const query=async(name,input={})=>{
    const r=await f.call(base+'/skills/run'+scope,{steps:[{name,input}]});assert.equal(r.status,200,await r.clone().text());return (await r.json()).results[0].value;
  };
  const {vehicleClasses,packages,catalogQuote}=await import('../src/catalog.mjs');
  const selection={packageId:packages[0].id,classId:vehicleClasses[0].id};
  const quote=await query('calculate_quote_draft',selection);
  const local=catalogQuote({...selection,extraIds:[],delivery:'Kunde bringt'});
  assert.equal(quote.totalCents,local.totalCents);assert.equal(quote.netCents+quote.taxCents,quote.totalCents);
  const day='2040-04-04',occupied='2040-04-04T07:00:00.000Z';
  await f.env.DB.prepare("INSERT INTO day_planner_entries(id,synthetic,day,category,kind,title,start,end,note) VALUES(?,1,?,'work','event','Belegt','09:00','10:00','')").bind(randomUUID(),day).run();
  const free=await query('suggest_free_slots',{day,duration:60});
  assert.ok(free.slots.length);assert.ok(!free.slots.includes(occupied));assert.ok(!free.slots.includes('2040-04-04T06:30:00.000Z'));
  const {ingestMessage}=await import('../server/mailbox.mjs');
  const mail=await ingestMessage(f.env,Buffer.from('From: Erika <office@example.invalid>\r\nSubject: Termin\r\n\r\nAdresse: Marktweg 8\r\nObjekt: Werkraum\r\nTermin: 2040-04-04\r\nLeistung: Wartung'),{folder:'INBOX',uid:1,uidValidity:'skills'}, {synthetic:true,notify:false});
  const data=await query('extract_booking_data_from_thread',{channel:'email',messageId:mail.id});assert.equal(data.services,'Wartung');
  const planned=await f.call(base+'/plan'+scope,{confirmed:true,text:'Daten in Auftrag übernehmen',page:{route:'mailbox',entityType:'email',entityId:mail.id}});
  assert.equal(planned.status,200,await planned.clone().text());const {approval}=await planned.json();
  assert.ok(approval.details.includes('Werkraum'));assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n,0);
  const applied=await f.call(base+'/confirm'+scope,{id:approval.id,confirmed:true});assert.equal(applied.status,200,await applied.clone().text());
  const source=JSON.parse((await f.env.DB.prepare('SELECT data FROM orders').first()).data).source;
  assert.equal(source.address,'Marktweg 8');assert.equal(source.vehicle,'Werkraum');assert.equal(source.email,'office@example.invalid');
  assert.equal(source.desiredDate,day);assert.deepEqual(f.requests,[]);
});

test('Mira plant höchstens vier Modellrunden und gibt nur lokale Ergebnisse aus',async t=>{
  const f=await fixture(t,{answer:()=>({tool:'get_service_catalog',input:{}})});
  const {modelSkillPlan}=await import('../server/mira/skills/planner.mjs'),{skills}=await import('../server/mira/skills/index.mjs');
  const result=await modelSkillPlan(f.env,{provider:'gemini',model:'synthetic-text',apiKey:'fixture'},{model:'synthetic-text'},true,'8'.repeat(64),'Katalog lesen',{route:'overview'},[skills.get('get_service_catalog')]);
  assert.equal(f.requests.length,4);assert.equal(result.plan.action,'tool_summary');assert.ok(result.items.length>0);
  assert.ok(f.requests.every(p=>p.text.format.strict&&p.text.format.schema.anyOf[0].properties.tool.enum[0]==='get_service_catalog'));
});

test('Mandanten-Wording und Kalenderraster folgen Branche und echtem Monatsbedarf',async()=>{
  const {industryTerms}=await import('../src/company.mjs'),{calendarToday,calendarWorkspaceHTML}=await import('../public/calendar-ui.js');
  assert.deepEqual(['automotive','trades','services'].map(p=>industryTerms(p).object),['Fahrzeug','Projekt','Objekt']);
  const [year,month]=calendarToday().split('-').map(Number);
  for(const [targetMonth,count] of [[2,35],[8,42]]){
    const offset=(2026-year)*12+targetMonth-month;
    const html=calendarWorkspaceHTML([],{offset});
    assert.equal((html.match(/class="schedule-cell\b/g)??[]).length,count);
  }
});

test('Cloud-Skill zeigt alle Vertragsfristen vorab, dedupliziert Tagesaufgaben und findet bestätigte Schlagwörter',async t=>{
  const f=await fixture(t),id=randomUUID(),at=new Date().toISOString(),text='Vertragsende: 15.07.2035\nKündigungsfrist bis 01.05.2035',scope='?test=true';
  await f.env.DB.prepare("INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at) VALUES(?,1,'root','Vertrag.pdf','application/pdf',32,?,?,?)").bind(id,'a'.repeat(64),at,at).run();
  await f.env.DB.prepare('INSERT INTO cloud_search(doc_key,synthetic,name,body) VALUES(?,1,?,?)').bind('cloud:'+id,'Vertrag.pdf',text).run();
  const run=async(name,input)=>{
    const resp=await f.call('/api/ki-assistent/skills/run'+scope,{steps:[{name,input}]});assert.equal(resp.status,200,await resp.clone().text());return resp.json();
  };
  const approve=async proposal=>{
    const resp=await f.call('/api/ki-assistent/confirm'+scope,{id:proposal.approval.id,confirmed:true});assert.equal(resp.status,200,await resp.clone().text());
  };
  const proposal=await run('extract_deadlines_and_create_reminders',{fileId:id});
  assert.deepEqual(proposal.approval.details,['Vertrag.pdf','2035-05-01','2035-07-15']);
  const rows=()=>f.env.DB.prepare('SELECT due_date FROM mail_tasks WHERE synthetic=1 ORDER BY due_date').all();
  assert.equal((await rows()).results.length,0);await approve(proposal);await approve(await run('extract_deadlines_and_create_reminders',{fileId:id}));
  assert.deepEqual((await rows()).results.map(t=>t.due_date),['2035-05-01','2035-07-15']);
  const tag=await run('move_or_tag_document',{fileId:id,tag:'Einkaufsvertrag'});await approve(tag);
  const hits=()=>run('search_cloud_documents',{query:'Einkaufsvertrag'});
  assert.equal((await hits()).results[0].value.items[0].writeTarget,id);
  const res=await f.call('/api/ki-assistent/actions/undo'+scope,{id:tag.approval.id,confirmed:true});
  assert.equal(res.status,200,await res.clone().text());assert.equal((await hits()).results[0].value.items.length,0);
  assert.deepEqual(f.requests,[]);
});

test('Proaktive Karten entstehen einmalig für neue Kontakte, Wartung, Erinnerung und Bewertung',async t=>{
  const f=await fixture(t,{answer:{text:'Danke für Ihre Anfrage.'}});
  await connectAI(f);
  const {collectProposals,listProposals,orderTriggers}=await import('../server/mira/skills/proactive.mjs');
  const {createOrder,setting}=await import('../src/worker.mjs');
  const now=Date.now(),automation={autoDraft:true,reminder:'approval',review:'approval',intervals:{pflege:6}};
  await setting(f.env,'miraSkills',{automation,draftSince:now-60000});
  await setting(f.env,'numberAudit',true);
  const base={name:'Testkunde',email:'kunde@example.invalid',note:'Bitte um Termin',packageId:'pflege',reviewConsent:true,retentionConsent:true};
  await createOrder(f.env,base,false);
  async function seed(status,more){
    const row=await createOrder(f.env,base,false);
    await f.env.DB.prepare('UPDATE orders SET status=?,data=?,version=version+1 WHERE id=?').bind(status,JSON.stringify({...row,...more,status}),row.id).run();
  }
  await seed('Bezahlt',{completedAt:'2020-01-31',payments:[{at:new Date(now-86400000).toISOString()}]});
  await seed('Termin verbindlich',{appointment:{start:new Date(now+86400000).toISOString(),confirmation:{at:new Date(now).toISOString()}}});
  await collectProposals(f.env,now);await collectProposals(f.env,now);
  const cards=await listProposals(f.env,false);
  assert.deepEqual(cards.map(c=>c.kind).sort(),['lead','reminder','retention','review']);
  assert.ok(cards.find(c=>c.kind==='lead').details.filter(s=>s.includes('Uhr')).length===2);
  assert.equal(f.requests.length,1);
  assert.deepEqual(orderTriggers({status:'Bezahlt',source:{},payments:[]},automation,now),[]);
});

test('Fotoanalyse bindet Katalog, Auftragsfoto und Freigabe und nutzt den Bildcache',async t=>{
  const f=await fixture(t,{answer:{summary:'Oberflächliche Spur an der linken Seite.',ids:[]}});await connectAI(f);
  const {createOrder,getOrder}=await import('../src/worker.mjs'),o=await createOrder(f.env,{name:'Test'},true);
  const asset=randomUUID(),bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWP4DwQACfsD/c8LaHIAAAAASUVORK5CYII=','base64');
  f.env.BUCKET.get=async()=>({body:bytes});
  await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(asset,o.id,'booking','image/png',digest(bytes),bytes.length,new Date().toISOString()).run();
  const run=()=>f.call('/api/ki-assistent/skills/run?test=true',{steps:[{name:'analyze_intake_media',input:{orderId:o.id,assetId:asset}}]});
  const result=await run();assert.equal(result.status,200,await result.clone().text());
  const {approval}=await result.json();assert.equal(approval.tool,'workshop.protocol.update');
  assert.equal((await getOrder(f.env,o.id)).workshop,undefined);
  assert.equal((await run()).status,200);assert.equal(f.requests.length,1);
  assert.equal((await f.call('/api/ki-assistent/confirm?test=true',{id:approval.id,confirmed:true})).status,200);
  assert.match((await getOrder(f.env,o.id)).workshop.intake.notes,/Oberflächliche Spur/);
  const report=await f.call('/api/ki-assistent/skills/run?test=true',{steps:[{name:'act_and_report',input:{}}]});
  assert.ok((await report.json()).results[0].value.items.some(row=>row.detail==='Rückgängig verfügbar'));
});
