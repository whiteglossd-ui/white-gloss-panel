const words=text=>String(text).toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function isSpokenEcho(text,reply){
  const fragment=words(text);
  return !fragment||(' '+words(reply)+' ').includes(' '+fragment+' ');
}

function wav(win,blocks,rate){
  const count=blocks.reduce((n,b)=>n+b.length,0);
  const bytes=new ArrayBuffer(44+count*2),view=new DataView(bytes);
  const tag=(i,s)=>{for(const ch of s)view.setUint8(i++,ch.charCodeAt(0));};
  tag(0,'RIFF');view.setUint32(4,36+count*2,true);tag(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);
  view.setUint16(34,16,true);tag(36,'data');view.setUint32(40,count*2,true);
  let offset=44;
  for(const block of blocks)for(const sample of block){view.setInt16(offset,Math.max(-1,Math.min(1,sample))*32767,true);offset+=2;}
  return new win.Blob([bytes],{type:'audio/wav'});
}

// Keep just the onset in memory until sustained, echo-cancelled microphone speech
// interrupts playback. Only the resulting turn goes to the approved transcription service.
export function monitorInterruption(win,{server,reply,start,submit,fail}){
  let closed=false,heard=false,recognition=null,stream=null,context=null,processor=null,blocks=[];
  function cancel(){
    if(closed)return;closed=true;
    if(recognition){recognition.onend=null;try{recognition.abort();}catch{/* Already stopped. */}}
    if(processor){processor.onaudioprocess=null;processor.disconnect();}
    stream?.getTracks().forEach(track=>track.stop());
    if(context)void context.close().catch(()=>{});
    blocks=[];
  }
  function finish(){
    if(closed)return;
    if(recognition){try{recognition.stop();}catch{cancel();fail();}return;}
    const audio=heard&&blocks.length?wav(win,blocks,context.sampleRate):null;
    cancel();if(audio)submit({audio});
  }
  const control={cancel,finish};
  if(!server){
    const Recognition=win.SpeechRecognition||win.webkitSpeechRecognition;if(!Recognition)return control;
    recognition=new Recognition();recognition.lang='de-DE';recognition.interimResults=true;recognition.continuous=true;
    let transcript='',first=0;
    recognition.onresult=event=>{
      if(closed)return;
      const results=Array.from(event.results);
      while(!heard&&first<results.length&&isSpokenEcho(results[first][0]?.transcript,reply)){
        if(!results[first].isFinal)return;
        first++;
      }
      const text=results.slice(first).map(result=>result[0]?.transcript??'').join(' ').trim();
      if(!text)return;
      if(!heard){heard=true;start();}
      transcript=text;
      if(event.results[event.results.length-1]?.isFinal)finish();
    };
    recognition.onend=()=>{if(closed)return;const value=transcript;cancel();if(heard&&value)submit({text:value});};
    recognition.onerror=()=>{cancel();if(heard)fail();};
    try{recognition.start();}catch{cancel();}
    return control;
  }
  const Audio=win.AudioContext||win.webkitAudioContext;
  if(!Audio||!win.navigator.mediaDevices?.getUserMedia)return control;
  async function listen(){
    const mic=await win.navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
    if(closed){mic.getTracks().forEach(t=>t.stop());return;}
    stream=mic;
    if(stream.getAudioTracks?.()[0]?.getSettings?.().echoCancellation===false){cancel();return;}
    context=new Audio();await context.resume();
    if(closed)return;
    processor=context.createScriptProcessor(1024,1,1);
    const input=context.createMediaStreamSource(stream),mute=context.createGain();mute.gain.value=0;
    input.connect(processor);processor.connect(mute);mute.connect(context.destination);
    let voiceMs=0,silenceMs=0,totalMs=0,noiseFloor=.004;
    processor.onaudioprocess=event=>{
      if(closed)return;
      const samples=event.inputBuffer.getChannelData(0),ms=samples.length*1000/context.sampleRate;
      let energy=0,crossings=0;
      for(let i=0;i<samples.length;i++){
        energy+=samples[i]*samples[i];
        if(i&&((samples[i]>0)!==(samples[i-1]>0)))crossings++;
      }
      const rms=Math.sqrt(energy/samples.length),frequency=crossings*500/ms;
      const voiced=rms>Math.max(heard?.012:.024,noiseFloor*(heard?1.6:2.6))&&frequency>65&&frequency<5500;
      if(!heard&&!voiced)noiseFloor=.96*noiseFloor+.04*Math.min(rms,.06);
      blocks.push(new Float32Array(samples));
      if(!heard){
        if(blocks.length>Math.ceil(400/ms))blocks.shift();
        voiceMs=voiced?voiceMs+ms:0;
        if(voiceMs<120)return;
        heard=true;start();
      }
      silenceMs=voiced?0:silenceMs+ms;totalMs+=ms;
      if(silenceMs>=950||totalMs>=45000)finish();
    };
  }
  void listen().catch(()=>{cancel();if(heard)fail();});
  return control;
}
