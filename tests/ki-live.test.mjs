import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {liveProvider,liveTurns,audioInput} from '../server/ki-live-protocol.mjs';
import {voiceAccess,relayVoice} from '../server/ki-live.mjs';
import {digest} from '../server/auth.mjs';

for(const provider of ['gemini','openai','xai'])test('PCM duplex and interruptions · '+provider,()=>{
  const {setup,url}=liveProvider(provider,'test-only');
  assert.match(url,/^wss:/);assert.match(JSON.stringify(setup),/panel_auftrag/);
  const control=[],audio=[],out=[];
  const t=liveTurns(provider,{control:e=>control.push(e),audio:e=>audio.push(e),sendProvider:e=>out.push(e),fail:assert.fail});
  const pcm=Buffer.from([1,0,2,0]);
  assert.match(JSON.stringify(audioInput(provider,pcm)),new RegExp(pcm.toString('base64')));
  if(provider==='gemini'){
    t.event({setupComplete:{}});
    t.event({serverContent:{modelTurn:{parts:[{inlineData:{mimeType:'audio/pcm;rate=24000',data:'AQACAA=='}}]}}});
    t.event({serverContent:{interrupted:true}});
    t.event({serverContent:{inputTranscription:{text:'Öffne '}}});
    t.event({toolCall:{functionCalls:[{id:'a',name:'panel_auftrag',args:{command:'Falscher Auftrag'}}]}});
    assert.equal(out[0].toolResponse.functionResponses[0].id,'a');
    t.event({serverContent:{inputTranscription:{text:'meinen Kalender.'},turnComplete:true}});
  }else{
    t.event({type:'session.updated'});
    t.event({type:'response.created',response:{id:'old'}});
    t.event({type:'response.output_audio.delta',response_id:'old',item_id:'old-item',delta:'AQACAA=='});
    t.event({type:'input_audio_buffer.speech_started',item_id:'latest'});
    t.played({type:'played',id:'invented',ms:999});
    t.played({type:'played',id:'old-item',ms:999});
    assert.equal(out.length,provider==='openai'?1:0);
    t.event({type:'response.output_audio.delta',response_id:'old',delta:'AQACAA=='});
    t.event({type:'response.function_call_arguments.done',response_id:'new',name:'panel_auftrag',arguments:'{"command":"Falscher Auftrag"}'});
    t.event({type:'conversation.item.input_audio_transcription.completed',item_id:'stale',transcript:'Veraltet'});
    assert.ok(!control.some(x=>x.type==='command'));
    t.event({type:'conversation.item.input_audio_transcription.completed',item_id:'latest',transcript:'Öffne meinen Kalender.'});
  }
  assert.deepEqual(audio,[pcm]);assert.equal(control[0].type,'ready');
  assert.ok(control.some(e=>e.type==='interrupted'));
  assert.deepEqual(control.at(-1),{type:'command',text:'Öffne meinen Kalender.'});
  t.close();
});
test('same-origin owner session is required before requesting provider credentials',async()=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid')};
  const req={method:'GET',url:'/api/ki-assistent/live',headers:{origin:env.PANEL_ORIGIN}};
  assert.equal((await voiceAccess(env,{...req,url:req.url+'?test=true'})).status,404);
  assert.equal((await voiceAccess(env,{...req,headers:{origin:'https://elsewhere.invalid'}})).status,403);
  assert.equal((await voiceAccess(env,req)).status,401);
  req.headers.cookie='__Host-wg-session='+'a'.repeat(64);
  let email='staff@example.invalid';
  env.DB={prepare(sql){const stmt={bind(){return stmt;},async first(){
    if(sql.startsWith('SELECT s.email'))return {email,last_at:Date.now(),expires_at:Date.now()+10000};
    if(sql.startsWith('SELECT * FROM assistant_settings'))assert.fail('provider credentials requested');
    return null;
  }};return stmt;}};
  assert.equal((await voiceAccess(env,req)).status,403);email='owner@example.invalid';
  assert.equal((await voiceAccess(env,req)).status,409);
});
test('relay closes both ends after consent is revoked',async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  class Socket extends EventEmitter{
    readyState=1;bufferedAmount=0;sent=[];
    send(data){this.sent.push(data);}
    close(){this.readyState=3;this.emit('close');}
    terminate(){this.close();}
  }
  const client=new Socket(),up=new Socket();
  const close=relayVoice(client,up,'gemini',{setup:{}},async()=>false);t.after(close);
  up.emit('open');up.emit('message',Buffer.from('{"setupComplete":{}}'));
  client.emit('message',Buffer.alloc(1440),true);assert.ok(JSON.parse(up.sent.at(-1)).realtimeInput);
  t.mock.timers.tick(15000);await Promise.resolve();
  assert.equal(client.readyState,3);assert.equal(up.readyState,3);
  assert.ok(!client.sent.some(data=>String(data).includes('setup')));
});
for(const rate of [44100,48000])test('microphone preserves duration and PCM amplitude at '+rate,()=>{
  let Worklet;const frames=[];
  runInNewContext(readFileSync('public/ki-live-processor.js','utf8'),{sampleRate:rate,AudioWorkletProcessor:class{port={postMessage:b=>frames.push(new Int16Array(b))};},registerProcessor:(name,C)=>{Worklet=C;}});
  const worklet=new Worklet();
  for(let offset=0;offset<rate*3;offset+=128)worklet.process([[new Float32Array(Math.min(128,rate*3-offset)).fill(0.5)]]);
  assert.equal(frames.length,100);assert.ok(frames.every(frame=>frame.length===720&&frame.every(sample=>sample===16384)));
});

for(const provider of ['gemini','openai'])test('native status result stays in the same live session · '+provider,async()=>{
  const control=[],out=[],calls=[];
  const relay=liveTurns(provider,{control:event=>control.push(event),audio(){},sendProvider:event=>out.push(event),fail:assert.fail,
    async lookup(input){calls.push(input);return {reply:'WG-000123 steht auf Erledigt.'};}});
  const read=(id,args)=>provider==='gemini'?
    {toolCall:{functionCalls:[{id,name:'panel_status',args}]}}:
    {type:'response.function_call_arguments.done',name:'panel_status',call_id:id,arguments:JSON.stringify(args)};
  relay.event(read('first',{number:'WG-000123'}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[{number:'WG-000123'}]);
  assert.match(JSON.stringify(out),/WG-000123 steht auf Erledigt/);
  assert.ok(!control.some(event=>event.type==='command'));
  relay.event(read('forbidden',{number:'WG-000123',action:'invoice.send'}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,1);
  assert.match(JSON.stringify(out),/nicht sicher gelesen/);
  relay.event(read('stale',{number:'WG-000123'}));
  relay.event(provider==='gemini'?{serverContent:{interrupted:true}}:{type:'input_audio_buffer.speech_started'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.doesNotMatch(JSON.stringify(out),/stale/);
  relay.close();
});

test('Gemini sends a native approval question and transcript decision on the same connection',async()=>{
  const output=[],client=[],input=[],calls=[];
  let pending=false,presented=false;
  const session=liveTurns('gemini',{control:m=>client.push(m),sendProvider:m=>output.push(m),audio:m=>input.push(m),fail:assert.fail,
    native:{
      hasPending:()=>pending,
      presented(){presented=true;},
      async propose(text){calls.push(text);pending=true;return {reply:'Vorschau der Nachtragsrechnung.'};},
      async transcript(text){calls.push(text);assert.ok(presented);pending=false;return {reply:'Ausgestellt.'};}
    }
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  session.event({setupComplete:{}});
  session.event({serverContent:{inputTranscription:{text:'Nachtrag: Ozon für 65 Euro',finished:true}}});
  session.event({toolCall:{functionCalls:[{id:'one',name:'panel_auftrag',args:{text:'irreführendes Modellargument'}}]}});
  await flush();assert.match(JSON.stringify(output),/Vorschau/);
  session.event({serverContent:{outputTranscription:{text:'Vorschau der Nachtragsrechnung.'},turnComplete:true}});
  session.event({serverContent:{inputTranscription:{text:'Ja, mach das',finished:true}}});
  await flush();
  assert.deepEqual(calls,['Nachtrag: Ozon für 65 Euro','Ja, mach das']);
  assert.match(JSON.stringify(output),/Ausgestellt/);
  assert.ok(!client.some(event=>event.type==='command'));
  session.close();
});
