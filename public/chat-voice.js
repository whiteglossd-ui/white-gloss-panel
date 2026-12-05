import {recordingType} from './ki-assistent.js';

export const voiceButton='<button type="button" class="chat-voice" data-chat-voice aria-label="Nachricht diktieren" title="Nachricht diktieren" aria-pressed="false"><svg viewBox="0 0 24 24" class="chat-icon" aria-hidden="true"><path d="M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zm-3 6v1a6 6 0 0 0 12 0v-1m-6 7v4m-4 0h8"/></svg></button>';

export function mountChatVoice(button,textarea,{synthetic=false,report}){
  if(!button||!textarea)return ()=>{};
  const win=button.ownerDocument.defaultView;
  let recorder,stream,timer,disposed=false,working=false;
  const abort=new win.AbortController();
  const current=()=>!disposed&&button.isConnected&&!textarea.disabled&&!textarea.readOnly;
  function release(){clearTimeout(timer);stream?.getTracks().forEach(track=>track.stop());stream=null;}
  function label(recording){
    const text=recording?'Aufnahme beenden':'Nachricht diktieren';
    button.setAttribute('aria-pressed',String(recording));button.setAttribute('aria-label',text);button.title=text;
  }
  async function click(){
    if(recorder?.state==='recording'){recorder.stop();return;}
    if(!current()||working)return;
    working=true;
    try{
      if(synthetic)throw Error('Diktat ist im Testbereich deaktiviert.');
      if(!win.MediaRecorder||!win.navigator.mediaDevices?.getUserMedia)throw Error('Dieses Gerät unterstützt keine Mikrofonaufnahme.');
      const setup=await fetch('/api/ki-assistent',{credentials:'same-origin',signal:abort.signal});
      if(!setup.ok||!(await setup.json()).voice?.ready)throw Error('Diktat unter Einstellungen → KI → Sprache aktivieren.');
      if(!current())return;
      stream=await win.navigator.mediaDevices.getUserMedia({audio:true});
      if(!current()){release();return;}
      const type=recordingType(win.MediaRecorder),chunks=[];
      recorder=new win.MediaRecorder(stream,type?{mimeType:type}:undefined);
      const capture=recorder;
      recorder.onerror=()=>{
        if(recorder!==capture)return;
        capture.onstop=null;recorder=null;release();working=false;label(false);
        if(current())report('Aufnahme unterbrochen. Bitte das Diktat erneut starten.',true);
      };
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      recorder.onstop=async()=>{
        release();label(false);recorder=null;
        if(!current()){working=false;return;}
        button.disabled=true;report('Sprachnotiz wird transkribiert …');
        try{
          const mime=(chunks[0]?.type||type||'audio/webm').split(';')[0],blob=new win.Blob(chunks,{type:mime});
          const response=await fetch('/api/ki-assistent/transcribe',{method:'POST',credentials:'same-origin',headers:{'Content-Type':mime},body:blob,signal:abort.signal});
          const result=await response.json();if(!response.ok)throw Error(result.error||'Spracherkennung fehlgeschlagen.');
          if(!current())return;
          const text=[textarea.value.trimEnd(),result.text].filter(Boolean).join(' ');
          if(text.length>textarea.maxLength)throw Error('Für dieses Diktat reicht der Platz in der Nachricht nicht aus.');
          textarea.value=text;textarea.dispatchEvent(new win.Event('input',{bubbles:true}));textarea.focus();report('');
        }catch(error){if(current())report(error.message,true);}
        finally{working=false;button.disabled=false;}
      };
      recorder.start();label(true);report('Aufnahme läuft. Zum Beenden erneut auf das Mikrofon tippen.');
      timer=setTimeout(()=>{if(recorder?.state==='recording')recorder.stop();},60000);
    }catch(error){recorder=null;release();label(false);if(current())report(error.name==='NotAllowedError'?'Mikrofonzugriff wurde nicht erlaubt.':error.message,true);}
    finally{if(!recorder)working=false;}
  }
  button.addEventListener('click',click);
  return ()=>{disposed=true;button.removeEventListener('click',click);abort.abort();if(recorder?.state==='recording')recorder.stop();release();};
}
