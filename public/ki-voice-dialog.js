const VOICE_KEY='wg-ki-german-voice';
const preferredNames=/\b(katja|seraphina|amelie|amala|petra|anna|helena|hedda|marlene|vicki|katrin|sabine|sandra|lara|lea)\b/i;

function storedVoice(win){try{return win.localStorage.getItem(VOICE_KEY);}catch{return '';}}
export function germanVoices(synth){
  return (synth?.getVoices?.()||[]).filter(voice=>/^de(?:[-_]|$)/i.test(voice.lang));
}
export function selectVoice(voices,selected){
  return voices.find(voice=>selected&&voice.voiceURI===selected)||voices.find(voice=>preferredNames.test(voice.name))||voices.find(voice=>voice.default)||voices[0];
}
export function spokenReply(win,message){
  const utterance=new win.SpeechSynthesisUtterance(message);
  const voice=selectVoice(germanVoices(win.speechSynthesis),storedVoice(win));
  if(voice)utterance.voice=voice;
  utterance.lang=voice?.lang||'de-DE';
  return utterance;
}
export function setupVoiceChoice(select){
  const win=select.ownerDocument.defaultView,synth=win.speechSynthesis;
  function refresh(){
    const choices=germanVoices(synth);
    select.replaceChildren(new win.Option('Mira · automatisch',''),new win.Option('Gerätestimme','device'),...choices.map(voice=>new win.Option(voice.name,voice.voiceURI)));
    select.value=storedVoice(win)==='device'||choices.some(voice=>voice.voiceURI===storedVoice(win))?storedVoice(win):'';
  }
  refresh();
  select.addEventListener('focus',refresh);
  select.addEventListener('change',()=>{try{win.localStorage.setItem(VOICE_KEY,select.value);}catch{/* Browserspeicher ist optional. */}});
}

// Die Pause wird ausschließlich auf dem Gerät erkannt. Der bestehende Recorder
// liefert weiterhin das Originalformat an die freigegebene Transkription.
export function listenForPause(win,stream,onPause){
  const Audio=win.AudioContext||win.webkitAudioContext;
  if(!Audio)return ()=>{};
  let context,timer;
  const cleanup=()=>{win.clearInterval(timer);if(context&&context.state!=='closed')void context.close().catch(()=>{});};
  try{
    context=new Audio();
    const meter=context.createAnalyser();
    meter.fftSize=1024;
    context.createMediaStreamSource(stream).connect(meter);
    void context.resume().catch(()=>{});
    const buffer=new Uint8Array(meter.fftSize);
    const started=Date.now();let lastVoice=0;
    timer=win.setInterval(()=>{
      meter.getByteTimeDomainData(buffer);
      let energy=0;
      for(const value of buffer)energy+=((value-128)/128)**2;
      const now=Date.now();
      if(Math.sqrt(energy/buffer.length)>0.018)lastVoice=now;
      else if(lastVoice&&now-lastVoice>=1100)onPause(true);
      else if(!lastVoice&&now-started>=10000)onPause(false);
    },100);
  }catch{cleanup();}
  return cleanup;
}

export function providerSpeechPlayer(win,fetchImpl){
  let context=null,controller=null,source=null;
  function stop(){
    controller?.abort();controller=null;
    if(source){try{source.stop();}catch{/* schon beendet */}source=null;}
  }
  return {
    prime(){
      if(storedVoice(win))return;
      const Audio=win.AudioContext||win.webkitAudioContext;
      try{if(Audio){context??=new Audio();void context.resume().catch(()=>{});}}catch{/* Gerätestimme verfügbar. */}
    },
    available(){return !storedVoice(win)&&context?.state==='running';},
    async play(message,query){
      const ctx=context;
      const request=new win.AbortController();controller=request;
      const response=await fetchImpl('/api/ki-assistent/speech'+query,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:message,confirmed:true}),signal:request.signal});
      if(!response.ok)throw Error('Sprachdienst nicht verfügbar.');
      const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
      if(request.signal.aborted||ctx!==context)return;
      const node=ctx.createBufferSource();node.buffer=buffer;node.connect(ctx.destination);source=node;
      await new Promise(resolve=>{node.onended=resolve;node.start();});
      if(source===node)source=null;
    },
    stop,
    close(){stop();const ctx=context;context=null;if(ctx)void ctx.close().catch(()=>{});}
  };
}
