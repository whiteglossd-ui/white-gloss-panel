import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountChatVoice,voiceButton} from '../public/chat-voice.js';
import {mountKiAssistent,miraHeaderButtons} from '../public/ki-assistent.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function settle(){for(let i=0;i<8;i++)await tick();}
const candidate=(overrides={})=>({key:'c:1',customerId:'1',name:'Sabine Müller',vehicle:'VW Golf',phone:'0170 1234567',orderId:'00000000-0000-4000-8000-000000000001',
  channels:{whatsapp:{conversationKey:'491701234567',allowed:true,reason:'',sourceMessageId:'00000000-0000-4000-8000-0000000000aa',reopen:false},email:{address:'sabine@example.invalid'},portal:{orderId:'00000000-0000-4000-8000-000000000001'}},...overrides});

function fixture(t,{planResult,respond,openTask,openOffer,openMailDraft,getHandoffOrder,getCurrentOrder}={}){
  const dom=new JSDOM('<!doctype html><body><header>'+miraHeaderButtons+'</header></body>',{url:'https://panel.example.invalid/'});
  t.after(()=>dom.window.close());
  const proto=dom.window.HTMLDialogElement.prototype;
  if(!proto.showModal)proto.showModal=function(){this.setAttribute('open','');};
  if(!proto.close)proto.close=function(){this.removeAttribute('open');};
  const calls=[],toasts=[],hashes=[];
  const fetchImpl=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;
    if(url!=='/api/ki-assistent/dot-link'||body!==undefined)calls.push({url,body});
    const reply=data=>({ok:true,status:200,json:async()=>data});
    if(respond){const custom=await respond(url,body);if(custom)return custom;}
    if(url==='/api/ki-assistent/dot-link')return reply({url:body?.url??''});
    if(url.startsWith('/api/ki-assistent/tools'))return reply({state:'pending_approval',summary:'Eintrag speichern',details:[body.input.title],approval:{id:'test-id',expiresAt:Date.now()+60000}});
    if(url==='/api/ki-assistent/plan')return reply(planResult);
    if(url==='/api/ki-assistent/message-preview')return reply({id:'staged'});
    if(url==='/api/ki-assistent/confirm')return reply({ok:true});
    if(url==='/api/chats/open')return reply({id:'00000000-0000-4000-8000-0000000000cc'});
    if(url.startsWith('/api/chats/t/'))return reply({ok:true});
    if(url==='/api/ki-assistent')return reply({ok:true,ai:{ready:true},voice:{ready:false}});
    throw Error('unexpected '+url);
  };
  const handle=mountKiAssistent({doc:dom.window.document,fetchImpl,openTask,openOffer,openMailDraft,getHandoffOrder,getCurrentOrder,toast:message=>toasts.push(message),navigate:hash=>hashes.push(hash)});
  return {dom,doc:dom.window.document,handle,calls,toasts,hashes};
}
async function command(f,value){
  f.doc.querySelector('[data-ki-mobile]').click();
  f.doc.querySelector('[data-ki-input]').value=value;
  f.doc.querySelector('[data-ki-form]').dispatchEvent(new f.dom.window.Event('submit',{cancelable:true}));
  await settle();
}

function withProviderPlayback(win){
  const utterances=[];
  win.AudioContext=class{
    state='running';audioWorklet={addModule:async()=>{}};
    async resume(){} async close(){this.state='closed';}
    async decodeAudioData(bytes){return bytes;}
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    createBufferSource(){return {connect(){},start(){utterances.push(this);},stop(){this.onended?.();}};}
  };
  return utterances;
}
function liveFixture(t,{planResult,onPlan}={}){
  const f=fixture(t,{planResult,respond:async(url,body)=>{
    if(url==='/api/ki-assistent')return Response.json({ai:{live:'gemini',speech:true},voice:{ready:false}});
    if(url.endsWith('/speech'))return new Response(new Uint8Array([0,1]));
    if(url.endsWith('/plan')&&onPlan)return Response.json(onPlan(body));
  }});
  const win=f.dom.window,sockets=[],recordings=[],spoken=withProviderPlayback(win);
  win.isSecureContext=true;
  Object.defineProperty(win.navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[]})}});
  win.AudioWorkletNode=class{port={};disconnect(){}};
  win.WebSocket=class{
    constructor(){sockets.push(this);}
    emit(type,text){this.onmessage?.({data:JSON.stringify({type,text})});}
    send(data){this.lastSent=data;}
    close(){this.closed=true;}
  };
  win.SpeechRecognition=class{
    start(){recordings.push(this);}
    abort(){this.onend?.();}
    dictate(text){this.onresult({resultIndex:0,results:[{0:{transcript:text},isFinal:true}]});this.onend();}
  };
  return {...f,sockets,spoken,recordings};
}
async function startLive(f){
  f.handle.open();await settle();
  f.doc.querySelector('[data-ki-talk]').click();
  f.doc.querySelector('[data-mira-speak-panel]').checked=true;await settle();
  assert.equal(f.sockets.length,1);
  f.sockets[0].emit('ready');
}

test('live captions leave an edited draft and its send control intact',async t=>{
  const f=liveFixture(t,{planResult:{plan:{action:'email',subject:'Abholung',message:'Der Wagen ist fertig.',reply:'Entwurf bereit.'},candidates:[candidate()]}});
  await startLive(f);
  f.sockets[0].emit('command','Entwirf eine Mail an Sabine Müller zur Abholung');await settle();
  const draft=f.doc.querySelector('[data-ki-message]'),subject=f.doc.querySelector('[data-ki-subject]'),send=f.doc.querySelector('[data-ki-send]');
  draft.value='Der Wagen ist ab 14 Uhr abholbereit.';
  subject.value='Abholung ab 14 Uhr';
  for(const field of [draft,subject])field.dispatchEvent(new f.dom.window.Event('input'));
  f.spoken.at(-1).onended();await settle();
  assert.equal(f.sockets.length,2);
  const socket=f.sockets[1];socket.emit('ready');socket.emit('caption','Ich höre zu.');socket.emit('caption','<b>Gern.</b>');
  assert.equal(f.doc.querySelector('[data-ki-message]'),draft,'captions must not replace the draft');
  assert.equal(f.doc.querySelector('[data-ki-send]'),send,'the original control and listener remain');
  assert.equal(f.doc.querySelector('[data-ki-caption]').textContent,'<b>Gern.</b>');
  assert.equal(f.doc.querySelector('[data-ki-caption] b'),null);
  assert.equal(f.calls.filter(c=>c.url==='/api/ki-assistent/message-preview').length,0);
  send.click();await settle();
  const sends=f.calls.filter(c=>c.url==='/api/ki-assistent/message-preview');
  assert.equal(sends.length,1);
  assert.deepEqual(sends[0].body,{tool:'mail.send',input:{to:'sabine@example.invalid',subject:'Abholung ab 14 Uhr',text:'Der Wagen ist ab 14 Uhr abholbereit.'}});
});

test('a live panel clarification accepts a spoken name with the original planner history',async t=>{
  const first='Bereite eine E-Mail zur Abholung vor',question='An welchen Kunden?',followUp='Sabine Müller';
  const f=liveFixture(t,{onPlan:({text,history})=>text===followUp&&history?.at(-1)?.answer===question
    ?{plan:{action:'email',subject:'Abholung',message:'Der Wagen ist fertig.',reply:'Entwurf bereit.'},candidates:[candidate()]}
    :{plan:{action:'unclear',question},candidates:[]}});
  await startLive(f);
  f.sockets[0].emit('command',first);await settle();
  assert.equal(f.calls.filter(call=>call.url.endsWith('/speech')).at(-1).body.text,question);
  f.spoken.at(-1).onended();await settle();
  assert.equal(f.sockets.length,1,'no new live session while the planner is waiting for an answer');
  assert.equal(f.sockets[0].closed,true);
  const dictation=f.recordings.at(-1);assert.equal(dictation.continuous,false);
  dictation.dictate(followUp);await settle();
  assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/plan')).map(c=>c.body),[
    {text:first,confirmed:true,page:{route:'overview',entityType:'page',entityId:''}},
    {text:followUp,confirmed:true,page:{route:'overview',entityType:'page',entityId:''},history:[{user:first,answer:question}]}
  ]);
  assert.match(f.doc.querySelector('[data-ki-send]').textContent,/Sabine Müller/);
  assert.equal(f.calls.filter(c=>c.url==='/api/ki-assistent/message-preview').length,0,'a name alone grants no permission to send');
  f.spoken.at(-1).onended();await settle();
  assert.equal(f.sockets.length,2,'ordinary live conversation can resume once the clarification is resolved');
});

test('one matching customer: WhatsApp draft is shown and only sent after tapping Senden',async t=>{
  const f=fixture(t,{planResult:{ok:true,plan:{action:'whatsapp',customer:'Müller',subject:'',message:'Hallo Frau Müller, ich hole das Auto um 9 Uhr ab.',view:'',reply:'Entwurf bereit.',question:''},candidates:[candidate()],notice:''}});
  await command(f,'Schreib Frau Müller, ich hole das Auto um 9 Uhr ab');
  assert.equal(f.calls.filter(c=>c.url==='/api/ki-assistent/message-preview').length,0,'nothing is sent automatically');
  const draft=f.doc.querySelector('[data-ki-message]');assert.equal(draft.value,'Hallo Frau Müller, ich hole das Auto um 9 Uhr ab.');
  draft.value='Hallo Frau Müller, ich hole das Auto um 9:15 Uhr ab.';draft.dispatchEvent(new f.dom.window.Event('input'));
  const send=f.doc.querySelector('[data-ki-send]');assert.match(send.textContent,/WhatsApp an Sabine Müller/);
  send.click();await settle();
  const sent=f.calls.find(c=>c.url==='/api/ki-assistent/message-preview');
  assert.deepEqual(Object.keys(sent.body.input).sort(),['body','conversationKey','sourceMessageId']);
  assert.equal(sent.body.input.body,'Hallo Frau Müller, ich hole das Auto um 9:15 Uhr ab.');assert.equal(f.calls.find(c=>c.url.endsWith('/confirm')).body.confirmed,true);
  assert.equal(f.doc.querySelector('.ki-dialog'),null);assert.match(f.toasts[0],/übergeben/);
});

test('ambiguous customer must be chosen and a blocked channel cannot be sent',async t=>{
  const blocked=candidate({key:'c:2',name:'Peter Müller',channels:{whatsapp:{conversationKey:'4917000',allowed:false,reason:'Kunde hat seit über 24 Std. nicht geschrieben.'},email:{address:'peter@example.invalid'},portal:null}});
  const f=fixture(t,{planResult:{ok:true,plan:{action:'message',customer:'Müller',subject:'Abholung',message:'Hallo, ich komme um 9 Uhr.',view:'',reply:'',question:''},candidates:[candidate(),blocked],notice:'Mehrere Kunden passen.'}});
  await command(f,'Sag Müller Bescheid, ich komme um 9');
  assert.equal(f.doc.querySelector('[data-ki-send]'),null,'no send button before a customer is chosen');
  const radios=f.doc.querySelectorAll('input[name="ki-candidate"]');assert.equal(radios.length,2);
  radios[1].checked=true;radios[1].dispatchEvent(new f.dom.window.Event('change'));
  assert.equal(f.doc.querySelector('[data-ki-channel][aria-pressed="true"]').dataset.kiChannel,'email','closed WhatsApp window falls back to e-mail');
  f.doc.querySelector('[data-ki-channel="whatsapp"]').click();
  assert.equal(f.doc.querySelector('[data-ki-send]').disabled,true);assert.match(f.doc.querySelector('.ki-blocked').textContent,/24 Std/);
  f.doc.querySelector('[data-ki-channel="email"]').click();
  f.doc.querySelector('[data-ki-send]').click();await settle();
  const mail=f.calls.find(c=>c.url==='/api/ki-assistent/message-preview');
  assert.equal(mail.body.input.to,'peter@example.invalid');assert.equal(mail.body.input.subject,'Abholung');assert.equal(f.calls.find(c=>c.url.endsWith('/confirm')).body.confirmed,true);
});

test('navigation closes the assistant and opens the panel area',async t=>{
  const f=fixture(t,{planResult:{ok:true,plan:{action:'navigate',customer:'',subject:'',message:'',view:'calendar',reply:'Kalender.',question:''},candidates:[],notice:''}});
  await command(f,'Öffne den Kalender');
  assert.deepEqual(f.hashes,['#calendar']);assert.equal(f.doc.querySelector('.ki-dialog'),null);
});

test('portal chat sends through the existing chat with an idempotent client id',async t=>{
  const f=fixture(t,{planResult:{ok:true,plan:{action:'portal_chat',customer:'Müller',subject:'',message:'Ihr Auto ist fertig.',view:'',reply:'',question:''},candidates:[candidate()],notice:''}});
  await command(f,'Schreib Müller im Portal, das Auto ist fertig');
  f.doc.querySelector('[data-ki-send]').click();await settle();
  const message=f.calls.find(c=>c.url.endsWith('/message-preview'));assert.equal(message.body.tool,'portal.send');assert.equal(message.body.input.text,'Ihr Auto ist fertig.');
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/confirm')).body,{id:'staged',confirmed:true});
});

test('a command answer for a closed window does not touch the reopened window',async t=>{
  let release;const pending=new Promise(resolve=>{release=resolve;});
  const result={ok:true,plan:{action:'navigate',customer:'',subject:'',message:'',view:'calendar',reply:'',question:''},candidates:[],notice:''};
  const f=fixture(t,{planResult:result,respond:async url=>{if(url==='/api/ki-assistent/plan'){await pending;return {ok:true,status:200,json:async()=>result};}return null;}});
  await command(f,'Öffne den Kalender');
  f.doc.querySelector('[data-ki-close]').click();
  f.doc.querySelector('[data-ki-mobile]').click();
  release();await settle();
  assert.deepEqual(f.hashes,[],'abandoned command must not navigate');
  assert.ok(f.doc.querySelector('.ki-dialog'),'reopened window stays open');
});

test('retry after an unclear send keeps the send id, also when the active channel is tapped again',async t=>{
  let attempts=0;
  const f=fixture(t,{planResult:{ok:true,plan:{action:'email',customer:'Müller',subject:'Abholung',message:'Hallo, ich komme um 9 Uhr.',view:'',reply:'',question:''},candidates:[candidate()],notice:''},
    respond:async url=>{if(url==='/api/ki-assistent/confirm'&&++attempts===1)return {ok:false,status:502,json:async()=>({error:'Versand unklar.'})};return null;}});
  await command(f,'Mail an Müller');
  f.doc.querySelector('[data-ki-send]').click();await settle();
  assert.match(f.doc.querySelector('[data-ki-status]').textContent,/unklar/);
  f.doc.querySelector('[data-ki-channel="email"]').click();
  f.doc.querySelector('[data-ki-send]').click();await settle();
  const sends=f.calls.filter(c=>c.url==='/api/ki-assistent/confirm');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/message-preview')).length,1);
  assert.equal(sends.length,2);assert.equal(sends[0].body.id,sends[1].body.id);
});

test('closing while the microphone permission is pending releases the microphone',async t=>{
  let grant;const stopped=[];
  const f=fixture(t,{planResult:{ok:true,plan:{action:'unclear',customer:'',subject:'',message:'',view:'',reply:'',question:'?'},candidates:[],notice:''},
    respond:async url=>url==='/api/ki-assistent'?{ok:true,status:200,json:async()=>({ok:true,voice:{ready:true}})}:null});
  const win=f.dom.window;let started=0;
  Object.defineProperty(win.navigator,'mediaDevices',{value:{getUserMedia:()=>new Promise(resolve=>{grant=()=>resolve({getTracks:()=>[{stop:()=>stopped.push(true)}]});})},configurable:true});
  win.MediaRecorder=class{static isTypeSupported(){return true;}constructor(){this.state='inactive';}addEventListener(){}start(){started++;}stop(){}};
  f.doc.querySelector('[data-ki-mobile]').click();
  f.doc.querySelector('[data-ki-mic]').click();await settle();
  f.doc.querySelector('[data-ki-close]').click();
  grant();await settle();
  assert.equal(started,0,'no recording after close');assert.equal(stopped.length,1,'microphone track stopped');
});

test('clear task commands require approval without a provider request',async t=>{
  const opened=[];
  const f=fixture(t,{openTask:(command,close)=>{opened.push(command);close();}});
  await command(f,'Aufgabe: morgen Material bestellen');
  assert.deepEqual(opened,[]);
  assert.deepEqual(f.calls.map(c=>c.url),['/api/ki-assistent/tools']);
  f.doc.querySelector('.mira-approval-card button').click();await settle();
  assert.equal(f.calls.at(-1).url,'/api/ki-assistent/confirm');
  assert.match(f.calls[0].body.input.title,/Material bestellen/);
});
test('offer preview does not open or modify anything until a specific request is chosen',async t=>{
  const opened=[];
  const f=fixture(t,{openOffer:(id,close)=>{opened.push(id);close();},respond:async url=>{
    if(url.endsWith('/offer-preview'))return {ok:true,status:200,json:async()=>({candidates:[
      {orderId:'1',wg:'WG-000001',name:'Müller',lines:[{title:'Classic',amountCents:null}],
        priceProposal:{lines:[{title:'Smart Repair <img src=x>',amountCents:null,reason:'Partnerpreis einholen'}],totalCents:null,knownSubtotalCents:0,planning:{baseMinutes:2880,additionalWorkTimeUnconfirmed:true,pickupTimeUnconfirmed:true}}},
      {orderId:'2',wg:'WG-000002',name:'<img src=x>',lines:[]}
    ]})};
  }});
  await command(f,'Angebotsentwurf für Müller');
  assert.deepEqual(f.calls.map(c=>c.url),['/api/ki-assistent/offer-preview']);
  assert.deepEqual(opened,[]);
  assert.equal(f.doc.querySelector('img'),null);
  assert.match(f.doc.querySelector('.ki-card').textContent,/Preis prüfen/);
  assert.match(f.doc.querySelector('.ki-card').textContent,/Partnerpreis einholen/);
  assert.match(f.doc.querySelector('.ki-card').textContent,/Kein Gesamtpreis/);
  assert.match(f.doc.querySelector('.ki-card').textContent,/Werkstattzeit: 2 Tage als Paket-Planungsblock/);
  assert.match(f.doc.querySelector('.ki-card').textContent,/Partnerarbeiten sind zeitlich nicht eingerechnet.*Fahrzeit separat prüfen.*Kein Termin reserviert/);
  const second=f.doc.querySelectorAll('details')[1];second.open=true;
  second.querySelector('[data-ki-price]').click();assert.deepEqual(opened,['2']);
  assert.equal(f.calls.length,1);
});

test('even an explicit send command requires confirmation of the resulting email',async t=>{
  const f=fixture(t,{planResult:{plan:{action:'email',subject:'Abholung',message:'Ihr Wagen ist bereit.',reply:''},candidates:[candidate()]}});
  await command(f,'Sende E-Mail an Sabine Müller: Ihr Wagen ist bereit.');
  assert.deepEqual(f.calls.map(c=>c.url),['/api/ki-assistent/plan']);
  f.doc.querySelector('[data-ki-send]').click();await settle();
  assert.deepEqual(f.calls.map(c=>c.url),['/api/ki-assistent/plan','/api/ki-assistent/message-preview','/api/ki-assistent/confirm']);
  assert.equal(f.calls[1].body.input.to,'sabine@example.invalid');
});

test('chat dictation recovers from a busy microphone, appends speech to the editable message and releases the microphone',async t=>{
  const dom=new JSDOM(voiceButton+'<textarea maxlength="4000">Hallo</textarea>'),w=dom.window;
  t.after(()=>w.close());
  let released=0,starts=0;
  Object.defineProperty(w.navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>released++}]})}});
  w.MediaRecorder=class{
    state='inactive';
    static isTypeSupported(type){return type==='audio/webm';}
    start(){if(++starts===1)throw Error('Mikrofon belegt');this.state='recording';}
    stop(){
      this.state='inactive';
      this.ondataavailable({data:new w.Blob(['synthetic'],{type:'audio/webm'})});
      this.onstop();
    }
  };
  const calls=[];
  t.mock.method(globalThis,'fetch',async(path,options)=>{
    calls.push(path);
    if(path==='/api/ki-assistent')return Response.json({voice:{ready:true}});
    assert.equal(options.body.type,'audio/webm');return Response.json({text:'der Wagen ist fertig.'});
  });
  const button=w.document.querySelector('button'),textarea=w.document.querySelector('textarea');
  const dispose=mountChatVoice(button,textarea,{report:()=>{}});t.after(dispose);
  button.click();await settle();assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(released,1);
  button.click();await settle();assert.equal(button.getAttribute('aria-pressed'),'true');
  button.click();await settle();
  assert.equal(textarea.value,'Hallo der Wagen ist fertig.');
  assert.equal(released,2);assert.deepEqual(calls,['/api/ki-assistent','/api/ki-assistent','/api/ki-assistent/transcribe']);
});

test('Mira listens after her answer, resolves a follow-up, and releases the microphone on close',async t=>{
  const f=fixture(t,{planResult:{plan:{action:'crm_answer',reply:'Prüfe zuerst die Anfrage.'},candidates:[]},respond:async url=>{
    if(url.endsWith('/speech'))return new Response(new Uint8Array([0,1]));
  }});
  const win=f.dom.window,spoken=withProviderPlayback(win),microphones=[];
  win.SpeechRecognition=class{start(){microphones.push(this);}abort(){this.aborted=true;this.onend?.();}};
  const answer=(mic,text)=>{mic.onresult({resultIndex:0,results:[{0:{transcript:text},isFinal:true}]});mic.onend();};
  f.handle.open();f.doc.querySelector('[data-ki-talk]').click();await settle();
  assert.ok(spoken[0]);
  f.doc.querySelector('[data-ki-mic]').click();await settle();
  spoken[0].onended();await settle();assert.ok(microphones.length>=1);
  answer(microphones.at(-1),'Was passiert nach einer Anfrage?');await settle();
  assert.equal(microphones.at(-1).continuous,true);const monitor=microphones.at(-1);
  spoken.at(-1).onended();await settle();assert.equal(monitor.aborted,true);assert.notEqual(microphones.at(-1),monitor);
  answer(microphones.at(-1),'Und danach?');await settle();
  const plans=f.calls.filter(c=>c.url.endsWith('/plan'));
  assert.deepEqual(plans[1].body.history,[{user:'Was passiert nach einer Anfrage?',answer:'Prüfe zuerst die Anfrage.'}]);
  spoken.at(-1).onended();await settle();
  f.handle.close();assert.equal(microphones.at(-1).aborted,true);
  await command(f,'Guten Morgen');assert.equal(f.calls.at(-1).body.history,undefined);
});

test('natural voice plays provider audio and an interrupted download stays silent',async t=>{
  const {providerSpeechPlayer}=await import('../public/ki-voice-dialog.js');
  const dom=new JSDOM('',{url:'https://panel.example.invalid'});t.after(()=>dom.window.close());
  const win=dom.window,nodes=[],requests=[];let resume;
  win.AudioContext=class{
    state='running';async resume(){}async close(){this.state='closed';}
    async decodeAudioData(bytes){return bytes;}
    createBufferSource(){const node={connect(){},start(){nodes.push(this);},stop(){this.onended?.();}};return node;}
  };
  const fetchImpl=async(url,options)=>{
    requests.push({url,options});if(requests.length===2)await new Promise(r=>{resume=r;});
    return new Response(new Uint8Array([0,1]));
  };
  const player=providerSpeechPlayer(win,fetchImpl);player.prime();assert.ok(player.available());
  const first=player.play('Hallo.','');await settle();assert.equal(nodes.length,1);nodes[0].onended();await first;
  const next=player.play('Zweiter Satz.','');await settle();player.stop();resume();await next;
  assert.ok(requests[1].options.signal.aborted);assert.equal(nodes.length,1);player.close();
});

test('Mira asks permission before reading out panel data and never uses the device voice',async t=>{
  const localReply='Dein Testauftrag ist heute zur Abholung bereit.',spoken=[];
  const f=fixture(t,{respond:async url=>{
    if(url.endsWith('/speech'))return new Response(new Uint8Array([0,1]));
    if(url.endsWith('/briefing'))return Response.json({reply:localReply});
  }});
  const win=f.dom.window;
  win.AudioContext=class{
    state='suspended';
    async resume(){await tick();this.state='running';}
    async close(){this.state='closed';}
    async decodeAudioData(bytes){await tick();return bytes;}
    createBufferSource(){return {connect(){},start(){},stop(){this.onended?.();}};}
  };
  win.SpeechRecognition=class{start(){}abort(){this.onend?.();}};
  win.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
  win.speechSynthesis={cancel(){},getVoices:()=>[],speak(turn){spoken.push(turn.text);}};
  const providerText=()=>f.calls.filter(call=>call.url.endsWith('/speech')).map(call=>call.body.text);
  f.handle.open();f.doc.querySelector('[data-ki-talk]').click();await settle();
  const greeting=f.doc.querySelector('[data-ki-status]').textContent;
  assert.match(greeting,/Mira/);assert.deepEqual(providerText(),[greeting]);assert.deepEqual(spoken,[]);
  await command(f,'Noch mal bitte');assert.deepEqual(providerText(),[greeting,greeting]);
  await command(f,'Tagesüberblick');
  assert.match(f.doc.querySelector('[data-ki-caption]').textContent,/Freigabe/);
  assert.deepEqual(providerText(),[greeting,greeting]);
  f.doc.querySelector('[data-mira-speak-panel]').checked=true;
  await command(f,'Tagesüberblick');
  assert.deepEqual(spoken,[]);assert.deepEqual(providerText(),[greeting,greeting,localReply]);
  f.handle.close();
});

test('device voice prefers a natural German female voice and respects a saved selection',async()=>{
  const {selectVoice}=await import('../public/ki-voice-dialog.js');
  const standard={voiceURI:'anna',name:'Anna'},natural={voiceURI:'seraphina',name:'Microsoft SeraphinaMultilingualNeural (de-DE)'};
  assert.equal(selectVoice([standard,natural],''),natural);
  assert.equal(selectVoice([standard,natural],'anna'),standard);
});

test('Mira drawer has one action log and no Dot or Hermes entry points',async t=>{
  const f=fixture(t);
  const trigger=f.doc.querySelector('[data-ki-mobile]');trigger.click();await settle();
  const dialog=f.doc.querySelector('.ki-dialog'),log=dialog.querySelector('[data-mira-log]');
  assert.equal(dialog.querySelector('#ki-title').textContent,'Mira');
  assert.ok(dialog.querySelector('[data-ki-input]'));
  assert.ok(log);assert.equal(log.open,false);
  assert.equal(dialog.querySelector('[data-dot-pilot],[data-dot-form],[data-dot-open]'),null);
  assert.doesNotMatch(dialog.textContent,/Hermes|Dot-Link/);
  assert.equal(f.calls.some(c=>c.body!==undefined),false);
  dialog.querySelector('[data-ki-close]').click();
  assert.equal(f.doc.activeElement,trigger);
});

test('spoken confirmation only consumes the displayed approval after explicitly opening the microphone',async t=>{
  const id='00000000-0000-4000-8000-000000000022',ask='Nachtrag: Ozonbehandlung für 65 Euro';
  const f=fixture(t,{getCurrentOrder:()=>id,planResult:{plan:{action:'approval',reply:'WG-000123 · Ozonbehandlung · 65,00 € brutto.'},approval:{id,tool:'invoice.supplement.issue',expiresAt:Date.now()+60000}},
    respond:async path=>path.endsWith('/confirm')?Response.json({ok:true,number:'WG-000123-N1'}):null});
  let microphone;
  f.dom.window.SpeechRecognition=class{
    start(){microphone=this;}
    dictate(text){this.onresult({resultIndex:0,results:[{0:{transcript:text},isFinal:true}]});this.onend();}
  };
  await command(f,ask);
  const buttons=[...f.doc.querySelectorAll('[data-ki-result] button')];
  const speak=buttons.find(button=>button.textContent.includes('gesprochenem Ja'));
  assert.ok(speak);assert.equal(microphone,undefined);
  speak.click();await settle();
  microphone.dictate('Nein');await settle();
  assert.equal(f.calls.filter(call=>call.url.endsWith('/confirm')).length,0);
  assert.match(f.doc.querySelector('[data-ki-result]').textContent,/65,00/);
  speak.click();await settle();
  microphone.dictate('Ja.');await settle();
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/confirm')).map(call=>call.body),[{id,confirmed:true}]);
  assert.match(f.doc.querySelector('[data-ki-result]').textContent,/WG-000123-N1/);
});

test('after interrupting provider audio, a silent confirmation remains visible while Mira listens again',async t=>{
  const f=fixture(t,{respond:async url=>{
    if(url.endsWith('/speech'))return new Response(new Uint8Array([0,1]));
    if(url.startsWith('/api/mailbox/'))return Response.json({ok:true});
  }});
  const win=f.dom.window,played=withProviderPlayback(win),microphones=[];
  win.SpeechRecognition=class{
    start(){microphones.push(this);}
    stop(){this.onend?.();}
    abort(){this.onend?.();}
  };
  f.handle.open();f.doc.querySelector('[data-ki-talk]').click();await settle();
  assert.equal(played.length,1);
  const monitor=microphones.at(-1);assert.equal(monitor.continuous,true);
  monitor.onresult({results:[{0:{transcript:'Hey ich bin Mira'},isFinal:false}]});
  monitor.onresult({results:[{0:{transcript:'Erinnere mich morgen um neun an den Rückruf'},isFinal:true}]});
  await settle();
  assert.equal(f.calls.filter(call=>call.url.startsWith('/api/mailbox/')).length,0);
  const approval=f.doc.querySelector('.mira-approval-card');assert.ok(approval);approval.querySelector('button').click();await settle();
  assert.match(f.doc.querySelector('[data-ki-caption]').textContent,/eingetragen/);
  assert.equal(played.length,1,'local answer was not sent to the speech provider without consent');
  f.handle.close();
});

test('a task approval without an open order can be confirmed from Mira',async t=>{
  const id='00000000-0000-4000-8000-000000000022';
  const f=fixture(t,{getCurrentOrder:()=>'',
    planResult:{plan:{action:'approval',reply:'Aufgabenentwurf speichern.'},approval:{id,tool:'task.draft.save',expiresAt:Date.now()+60000}},
    respond:async path=>path.endsWith('/confirm')?Response.json({ok:true,actionId:id,reply:'Aufgabe gespeichert.'}):null});
  await command(f,'Aufgabenentwurf: Frist prüfen');
  f.doc.querySelector('[data-ki-result] .primary').click();
  await settle();
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/confirm')).map(call=>call.body),[{id,confirmed:true}]);
  assert.match(f.doc.querySelector('[data-ki-result]').textContent,/Aufgabe gespeichert/);
});
