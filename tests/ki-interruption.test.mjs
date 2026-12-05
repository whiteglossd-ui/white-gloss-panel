import test from 'node:test';
import assert from 'node:assert/strict';
import {monitorInterruption} from '../public/ki-interruption.js';

test('approved audio keeps the start of the interruption, closes the microphone, and delivers one WAV after the pause',async()=>{
  let processor,starts=0,stops=0,closed=0,submissions=[];
  const track={stop(){stops++;},getSettings:()=>({echoCancellation:true})};
  const pass=()=>({connect(){},disconnect(){}});
  const win={Blob,navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})}},AudioContext:class{
    sampleRate=16000;async resume(){}async close(){closed++;}createMediaStreamSource=pass;
    createGain(){return {...pass(),gain:{value:1}};}createScriptProcessor(){processor=pass();return processor;}
  }};
  const control=monitorInterruption(win,{server:true,reply:'Guten Morgen',start:()=>starts++,submit:v=>submissions.push(v),fail:assert.fail});
  await new Promise(resolve=>setImmediate(resolve));
  function frames(n,level){
    for(let i=0;i<n;i++)processor.onaudioprocess?.({inputBuffer:{getChannelData:()=>Float32Array.from({length:1024},(_,j)=>level*Math.sin(j/8))}});
  }
  frames(10,.006);assert.equal(starts,0);frames(4,.18);assert.equal(starts,1);frames(20,0);
  assert.equal(submissions.length,1);assert.equal(submissions[0].audio.type,'audio/wav');
  const bytes=Buffer.from(await submissions[0].audio.arrayBuffer());assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.readUInt32LE(24),16000);assert.ok(bytes.readUInt32LE(40)>4*1024*2);
  assert.equal(stops,1);assert.equal(closed,1);control.cancel();assert.equal(stops,1);
});

test('native recognition excludes earlier echo results and stops only on real speech',()=>{
  let recognition,starts=0,text;
  const win={SpeechRecognition:class{start(){recognition=this;}stop(){this.onend();}abort(){}}};
  monitorInterruption(win,{server:false,reply:'Wir treffen uns am Montag',start:()=>starts++,submit:turn=>text=turn.text,fail:assert.fail});
  const turn=(s,final)=>({0:{transcript:s},isFinal:final}),echo=turn('am Montag',true);
  recognition.onresult({results:[echo]});assert.equal(starts,0);
  recognition.onresult({results:[echo,turn('Moment',false)]});assert.equal(starts,1);
  recognition.onresult({results:[echo,turn('Moment, ich meinte Freitag',true)]});
  assert.equal(text,'Moment, ich meinte Freitag');assert.equal(starts,1);
});
