import {parseQuickEntry,validateQuickEntry} from './quick-entry-model.js';
import {localKiAction,directSend} from './ki-assistent-actions.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const MIC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const SPARK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const CHANNEL_LABELS={whatsapp:'WhatsApp',email:'E-Mail',portal:'Portal-Chat'};
const MAX_RECORDING_MS=60000;
const SPEAK_KEY='wg-ki-speak';

export function newRequestId(cryptoImpl=globalThis.crypto){return cryptoImpl.randomUUID();}
// Welcher Kanal zum Befehl passt. Bei „message“ (kein Kanal genannt) zuerst eine
// offene WhatsApp-Unterhaltung, dann Portal-Chat, dann E-Mail.
export function preferredChannel(action,channels){
  const wanted={whatsapp:'whatsapp',email:'email',portal_chat:'portal'}[action];
  if(wanted)return wanted;
  if(channels?.whatsapp?.allowed)return 'whatsapp';
  if(channels?.portal)return 'portal';
  if(channels?.email)return 'email';
  return channels?.whatsapp?'whatsapp':'email';
}
export function channelProblem(channel,channels){
  if(channel==='whatsapp'){
    if(!channels?.whatsapp)return 'Für diesen Kunden ist keine WhatsApp-Nummer bekannt.';
    if(!channels.whatsapp.allowed)return channels.whatsapp.reason||'WhatsApp-Versand ist gerade nicht möglich.';
    return '';
  }
  if(channel==='email')return channels?.email?'':'Für diesen Kunden ist keine E-Mail-Adresse gespeichert.';
  if(channel==='portal')return channels?.portal?'':'Für diesen Kunden gibt es keinen Auftrag mit Portal-Chat.';
  return 'Unbekannter Kanal.';
}
export function recordingType(Recorder=globalThis.MediaRecorder){
  if(!Recorder?.isTypeSupported)return '';
  return ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(type=>Recorder.isTypeSupported(type))??'';
}
const readSpeak=()=>{try{return globalThis.localStorage?.getItem(SPEAK_KEY)==='1';}catch{return false;}};
const writeSpeak=value=>{try{globalThis.localStorage?.setItem(SPEAK_KEY,value?'1':'0');}catch{/* Speicher gesperrt: Einstellung gilt nur bis zum Neuladen. */}};

export function mountKiAssistent({doc=globalThis.document,fetchImpl=globalThis.fetch.bind(globalThis),getSynthetic=()=>false,getCurrentOrder=()=>'',openTask=()=>false,openMailDraft=null,openOffer=()=>{},navigate=hash=>{doc.defaultView.location.hash=hash;},toast=()=>{}}={}){
  if(!doc?.body||doc.querySelector('.ki-fab'))return null;
  const win=doc.defaultView;
  const fab=doc.createElement('button');
  fab.type='button';fab.className='ki-fab';fab.setAttribute('aria-label','KI-Assistent öffnen');fab.setAttribute('aria-haspopup','dialog');
  fab.innerHTML=SPARK+'<span>KI-Assistent</span>';
  doc.body.append(fab);
  let dialog=null,status=null,busy=false,recorder=null,recognition=null,stopTimer=null,plan=null,state=null;
  // Jede Fensteröffnung ist eine eigene Sitzung. Antworten und Mikrofonzugriffe einer
  // geschlossenen Sitzung werden verworfen und dürfen das neue Fenster nicht verändern.
  let session=0,attempt=null;
  function commandId(command,synthetic){
    if(attempt?.command!==command||attempt.synthetic!==synthetic)attempt={command,synthetic,id:newRequestId()};
    return attempt.id;
  }
  const query=()=>getSynthetic()?'?test=true':'';
  async function call(path,body,{raw=false,type='application/json'}={}){
    const response=await fetchImpl('/api/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':type},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({error:'Antwort nicht lesbar.'}));
    if(!response.ok)throw Object.assign(Error(data.error||'Anfrage fehlgeschlagen.'),{status:response.status,data});
    return data;
  }
  function setStatus(message,error=false){if(!status)return;status.textContent=message;status.classList.toggle('error',error);}
  function speak(message){
    if(!message||!dialog?.querySelector('[data-ki-speak]')?.checked)return;
    const synth=win.speechSynthesis;if(!synth||!win.SpeechSynthesisUtterance)return;
    try{synth.cancel();const utterance=new win.SpeechSynthesisUtterance(message);utterance.lang='de-DE';synth.speak(utterance);}catch{/* Vorlesen ist optional. */}
  }
  // iOS spricht erst nach einer Berührung: ein leerer Satz direkt im Tipp schaltet frei.
  function unlockSpeech(){
    const synth=win.speechSynthesis;if(!synth||!win.SpeechSynthesisUtterance||!dialog?.querySelector('[data-ki-speak]')?.checked)return;
    try{synth.speak(new win.SpeechSynthesisUtterance(''));}catch{/* optional */}
  }
  function close(){
    stopRecording(true);
    if(dialog?.open)dialog.close();
    dialog?.remove();dialog=null;status=null;plan=null;state=null;busy=false;session++;
    fab.focus();
  }
  function open(){
    if(dialog){dialog.querySelector('[data-ki-input]')?.focus();return;}
    dialog=doc.createElement('dialog');dialog.className='ki-dialog';dialog.setAttribute('aria-labelledby','ki-title');
    dialog.innerHTML=`<div class="ki-head"><h2 id="ki-title">KI-Assistent</h2><button type="button" class="ki-close" data-ki-close aria-label="Schließen">×</button></div>
<form class="ki-body" data-ki-form>
<label class="visually-hidden" for="ki-input">Befehl</label>
<textarea id="ki-input" class="ki-input" data-ki-input maxlength="2000" placeholder="z. B. „Schreib Frau Müller per WhatsApp, ich hole das Auto um 9 Uhr ab“" enterkeyhint="send"></textarea>
<div class="ki-row" aria-label="Beispielbefehle"><button type="button" class="smallbtn" data-ki-example="Aufgabe: morgen ">Aufgabe anlegen</button><button type="button" class="smallbtn" data-ki-example="Angebotsentwurf">Angebot vorbereiten</button></div>
<div class="ki-row"><button type="button" class="smallbtn ki-mic" data-ki-mic aria-pressed="false">${MIC}<span>Sprechen</span></button><button type="submit" class="primary" data-ki-run>Befehl prüfen</button></div>
<label class="ki-speak"><input type="checkbox" data-ki-speak ${readSpeak()?'checked':''}> Antwort vorlesen</label>
<p class="ki-hint">Direktversand: „Sende E-Mail an Vorname Nachname: Nachricht“. Mit „Entwirf“ erhältst du einen bearbeitbaren Entwurf.</p>
<p class="ki-status" data-ki-status role="status" aria-live="polite"></p>
<div data-ki-result></div>
</form>`;
    doc.body.append(dialog);
    status=dialog.querySelector('[data-ki-status]');
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('click',event=>{if(event.target===dialog||event.target.closest('[data-ki-close]'))close();});
    dialog.querySelector('[data-ki-speak]').addEventListener('change',event=>{writeSpeak(event.target.checked);if(!event.target.checked)win.speechSynthesis?.cancel();});
    dialog.querySelector('[data-ki-form]').addEventListener('submit',event=>{event.preventDefault();unlockSpeech();runCommand();});
    dialog.querySelector('[data-ki-input]').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();unlockSpeech();runCommand();}});
    dialog.querySelectorAll('[data-ki-example]').forEach(button=>button.addEventListener('click',()=>{
      if(busy)return;
      const input=dialog.querySelector('[data-ki-input]');input.value=button.dataset.kiExample;input.focus();
      if(input.value==='Angebotsentwurf')void runCommand();
    }));
    dialog.querySelector('[data-ki-mic]').addEventListener('click',()=>{unlockSpeech();toggleRecording();});
    dialog.showModal();
    dialog.querySelector('[data-ki-input]').focus();
  }
  fab.addEventListener('click',open);
  win.addEventListener('hashchange',()=>{if(dialog&&!busy)close();});

  // ---- Sprache ----
  function micButton(){return dialog?.querySelector('[data-ki-mic]');}
  function setMic(active,label){const button=micButton();if(!button)return;button.setAttribute('aria-pressed',String(active));button.querySelector('span').textContent=label;}
  function stopRecording(discard=false){
    clearTimeout(stopTimer);stopTimer=null;
    if(recorder){recorder.discard=discard;if(recorder.state!=='inactive')recorder.stop();}
    if(recognition){try{discard?recognition.abort():recognition.stop();}catch{/* bereits beendet */}}
  }
  async function toggleRecording(){
    if(recorder||recognition){stopRecording(false);return;}
    if(busy)return;
    const mine=session;
    let voice=null;
    try{voice=(await call('ki-assistent'+query())).voice;}catch{voice=null;}
    if(mine!==session||!dialog||recorder||recognition)return;
    if(voice?.ready&&win.navigator.mediaDevices?.getUserMedia&&win.MediaRecorder){
      try{await recordForServer(mine);return;}
      catch(error){setStatus(error.message+' Ich versuche das Diktat des Browsers.',true);}
    }
    browserDictation();
  }
  async function recordForServer(mine){
    let stream;
    try{stream=await win.navigator.mediaDevices.getUserMedia({audio:true});}
    catch{throw Error('Kein Zugriff auf das Mikrofon. Bitte in den Browser-Einstellungen erlauben.');}
    // Fenster inzwischen geschlossen: Mikrofon sofort wieder freigeben.
    if(mine!==session||!dialog||recorder||recognition){stream.getTracks().forEach(track=>track.stop());return;}
    const type=recordingType(win.MediaRecorder),chunks=[];
    const active=new win.MediaRecorder(stream,type?{mimeType:type}:undefined);recorder=active;
    active.addEventListener('dataavailable',event=>{if(event.data?.size)chunks.push(event.data);});
    active.addEventListener('stop',async()=>{
      stream.getTracks().forEach(track=>track.stop());recorder=null;setMic(false,'Sprechen');
      if(active.discard||!dialog||mine!==session)return;
      const mime=(active.mimeType||type||'audio/webm').split(';')[0];
      const blob=new win.Blob(chunks,{type:mime});
      if(!blob.size){setStatus('Die Aufnahme ist leer. Bitte noch einmal sprechen.',true);return;}
      busy=true;setStatus('Sprache wird erkannt …');
      try{
        const result=await call('ki-assistent/transcribe'+query(),blob,{raw:true,type:mime});
        if(mine!==session||!dialog)return;
        dialog.querySelector('[data-ki-input]').value=result.text;busy=false;
        await runCommand();
      }catch(error){if(mine!==session)return;busy=false;setStatus(error.message+' Du kannst den Befehl auch eintippen.',true);}
    });
    active.start();setMic(true,'Stopp');setStatus('Ich höre zu … Tippe auf „Stopp“, wenn du fertig bist.');
    stopTimer=setTimeout(()=>stopRecording(false),MAX_RECORDING_MS);
  }
  function browserDictation(){
    const Recognition=win.SpeechRecognition||win.webkitSpeechRecognition;
    if(!Recognition){setStatus('Spracheingabe ist hier nicht verfügbar. Nutze das Mikrofon deiner Handy-Tastatur oder richte die Spracherkennung in den Einstellungen ein.',true);dialog?.querySelector('[data-ki-input]')?.focus();return;}
    const active=new Recognition();recognition=active;
    active.lang='de-DE';active.interimResults=true;active.continuous=false;active.maxAlternatives=1;
    let finalText='';
    active.onresult=event=>{let interim='';for(let i=event.resultIndex;i<event.results.length;i++){const part=event.results[i][0]?.transcript??'';if(event.results[i].isFinal)finalText+=part;else interim+=part;}const input=dialog?.querySelector('[data-ki-input]');if(input)input.value=(finalText+interim).trim();};
    active.onerror=event=>{setStatus(event.error==='not-allowed'?'Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben.':'Browser-Diktat fehlgeschlagen. Bitte eintippen.',true);};
    active.onend=()=>{recognition=null;setMic(false,'Sprechen');const value=dialog?.querySelector('[data-ki-input]')?.value.trim();if(value&&finalText)runCommand();};
    try{active.start();setMic(true,'Stopp');setStatus('Browser-Diktat läuft … sprich jetzt.');}
    catch{recognition=null;setStatus('Browser-Diktat konnte nicht starten. Bitte eintippen.',true);}
  }

  // ---- Befehl ausführen ----
  async function runCommand(){
    if(busy||!dialog)return;
    const input=dialog.querySelector('[data-ki-input]'),command=input.value.trim();
    if(!command){setStatus('Bitte zuerst einen Befehl sprechen oder eintippen.',true);input.focus();return;}
    const local=localKiAction(command);
    const mine=session,synthetic=getSynthetic();
    busy=true;dialog.querySelector('[data-ki-run]').disabled=true;setStatus(local?.kind==='offer'?'Passende Anfragen werden gesucht …':'KI denkt nach …');dialog.querySelector('[data-ki-result]').innerHTML='';
    try{
      if(local?.kind==='task'){
        const parsed=parseQuickEntry(local.command);
        if(parsed.warnings.length){openTask(local.command,close);return;}
        const {kind,...payload}=validateQuickEntry(parsed);
        await call('mailbox/'+kind+query(),{...payload,createId:commandId(command,synthetic)});
        attempt=null;
        if(mine===session){setStatus('Erledigt. Ich habe „'+payload.title+'“ eingetragen.');input.value='';}
        return;
      }
      async function office(action){
        const orderStatus=action==='order_status';
        const payload=orderStatus?{wg:command.match(/\bWG-\d+\b/i)?.[0]??'',orderId:/\b(?:dies\w*|aktuell\w*|geöffnet\w*)\s+(?:auftrag|vorgang)/iu.test(command)?getCurrentOrder():''}:{};
        const result=await call('ki-assistent/'+(orderStatus?'order-status':action)+query(),payload);
        if(mine!==session||!dialog||synthetic!==getSynthetic())return;
        setStatus(result.reply);speak(result.reply);
        const links={connections:['settings-status','Verbindungen ansehen'],documents:['documents','Dokumente öffnen'],briefing:['overview','Übersicht öffnen']};
        if(orderStatus&&!result.orderId)return;
        const [view,label]=orderStatus?['auftrag='+encodeURIComponent(result.orderId),'Auftrag öffnen']:links[action];
        dialog.querySelector('[data-ki-result]').innerHTML='<a href="#'+view+'">'+label+'</a>';
      }
      if(['connections','documents','briefing','order_status'].includes(local?.kind)){await office(local.kind);return;}
      if(local?.kind==='offer'){
        const result=await call('ki-assistent/offer-preview'+query(),{query:local.query,orderId:getCurrentOrder()});
        if(mine===session&&dialog&&synthetic===getSynthetic()){if(input.value.trim()!==command){setStatus('Der Befehl wurde geändert. Bitte erneut prüfen.');return;}
          setStatus('');showOffer(result,synthetic,command);speak('Die Angebotsvorschau verändert keine Anfrage.');}
        return;
      }
      const result=await call('ki-assistent/plan'+query(),{text:command,confirmed:true});
      if(mine!==session||!dialog||input.value.trim()!==command||synthetic!==getSynthetic())return;
      plan=result.plan;
      if(['connections','documents','briefing','order_status'].includes(plan.action)){await office(plan.action);return;}
      if(plan.action==='crm_answer'){setStatus(plan.reply);speak(plan.reply);return;}
      if(plan.action==='navigate'){setStatus(plan.reply||'Bereich wird geöffnet.');speak(plan.reply);const target='#'+plan.view;close();navigate(target);return;}
      if(plan.action==='unclear'){setStatus(plan.question,true);speak(plan.question);input.focus();return;}
      state={candidates:result.candidates,selected:result.candidates.length===1?0:-1,channel:null,requestId:newRequestId(),notice:result.notice};
      if(plan.action==='open_customer'&&state.selected===0){openCustomer(state.candidates[0]);return;}
      setStatus('');renderDraft();
      const candidate=state.candidates[state.selected];
      if(state.candidates.length===1&&directSend(command,plan.action,candidate)&&!channelProblem(state.channel,candidate.channels)){
        state.requestId=commandId(command,synthetic);busy=false;await send(candidate);return;
      }
      speak(result.notice||plan.reply);
    }catch(error){if(mine===session)setStatus(error.message,true);}
    finally{if(mine===session){busy=false;const run=dialog?.querySelector('[data-ki-run]');if(run)run.disabled=false;}}
  }
  function showOffer({candidates=[],more=false},synthetic,command){
    const root=dialog.querySelector('[data-ki-result]'),money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
    root.innerHTML=`<section class="ki-card" aria-label="Interne Angebotsvorschau">
<h3>Interne Angebotsvorschau</h3><p class="ki-hint">Grundlage sind die vorhandenen Anfragepreise. Kein Angebot wurde gespeichert, freigegeben oder versendet.</p>
${!candidates.length?'<p>Keine passende offene Preisprüfung. Gib die WG-Nummer oder den Kundennamen ein, zum Beispiel „Angebotsentwurf für WG-000321“.</p>':''}
${more?'<p>Weitere Treffer sind möglich. Suche bei Bedarf nach WG-Nummer.</p>':''}
${candidates.map((candidate,index)=>`<details ${candidates.length===1?'open':''}><summary>${esc([candidate.wg,candidate.name,candidate.vehicle].filter(Boolean).join(' · '))}</summary>
${candidate.lines?.length?`<ul>${candidate.lines.map(line=>`<li>${esc(line.title)}: ${line.amountCents===null?'Preis prüfen':esc(money.format(line.amountCents/100))}</li>`).join('')}</ul>`:''}
${candidate.priceUnclear?'<p>Einzelpreise sind nicht vollständig aufgeschlüsselt. Bitte in der Preisprüfung klären.</p>':''}
<button type="button" class="smallbtn" data-ki-price="${index}">Preisprüfung öffnen</button></details>`).join('')}
</section>`;
    root.querySelectorAll('[data-ki-price]').forEach(button=>button.addEventListener('click',()=>{
      if(dialog.querySelector('[data-ki-input]').value.trim()!==command){setStatus('Der Befehl wurde geändert. Bitte erneut prüfen.',true);return;}
      if(!busy&&synthetic===getSynthetic())openOffer(candidates[Number(button.dataset.kiPrice)].orderId,close);
    }));
  }
  function openCustomer(candidate){
    const reply=plan.reply||'Ich öffne '+candidate.name+'.';
    speak(reply);close();
    if(candidate.orderId)navigate('#auftrag='+encodeURIComponent(candidate.orderId));
    else{navigate('#customers');toast('Kunde '+candidate.name+' hat noch keinen Auftrag. Bitte in der Kundenliste öffnen.');}
  }
  function candidateHTML(candidate,index){
    const detail=[candidate.vehicle,candidate.phone,candidate.channels.email?.address].filter(Boolean).join(' · ');
    return `<label class="ki-candidate"><input type="radio" name="ki-candidate" value="${index}" ${state.selected===index?'checked':''}><span><strong>${esc(candidate.name)}</strong>${detail?`<small>${esc(detail)}</small>`:''}</span></label>`;
  }
  function renderDraft(){
    const root=dialog?.querySelector('[data-ki-result]');if(!root||!state)return;
    const draftValue=root.querySelector('[data-ki-message]')?.value??plan.message,subjectValue=root.querySelector('[data-ki-subject]')?.value??plan.subject;
    const candidate=state.candidates[state.selected];
    const isMessage=plan.action!=='open_customer';
    if(candidate&&!state.channel)state.channel=preferredChannel(plan.action,candidate.channels);
    const problem=candidate&&isMessage?channelProblem(state.channel,candidate.channels):'';
    const channelButtons=candidate&&isMessage?Object.entries(CHANNEL_LABELS).map(([id,label])=>`<button type="button" class="smallbtn" data-ki-channel="${id}" aria-pressed="${state.channel===id}">${label}</button>`).join(''):'';
    const target=candidate?esc(candidate.name):'';
    root.innerHTML=`<section class="ki-card" aria-label="Entwurf">
${plan.reply?`<p class="ki-reply">${esc(plan.reply)}</p>`:''}
${state.notice?`<p class="ki-notice">${esc(state.notice)}</p>`:''}
${state.candidates.length>1||!candidate?`<fieldset class="ki-candidates"><legend>${state.candidates.length?'Welchen Kunden meinst du?':'Kein Kunde gefunden'}</legend>${state.candidates.map(candidateHTML).join('')}</fieldset>`:`<h3>An: ${target}</h3>`}
${candidate&&!isMessage?`<button type="button" class="primary ki-send" data-ki-open>${esc(candidate.name)} öffnen</button>`:''}
${candidate&&isMessage?`<div class="ki-channels" role="group" aria-label="Kanal">${channelButtons}</div>
${state.channel==='email'?`<label class="ki-field">Betreff<input data-ki-subject maxlength="200" value="${esc(subjectValue||'Ihr Fahrzeug')}"></label>`:''}
<label class="ki-field">Nachricht (bearbeitbar)<textarea data-ki-message maxlength="4000">${esc(draftValue)}</textarea></label>
${problem?`<p class="ki-blocked">${esc(problem)}</p>`:''}
${candidate.channels.whatsapp?.conversationKey&&state.channel==='whatsapp'&&problem?`<button type="button" class="smallbtn" data-ki-open-whatsapp>WhatsApp-Verlauf öffnen</button>`:''}
${state.channel==='email'&&openMailDraft?'<button type="button" class="smallbtn" data-ki-attach>Foto oder Dokument anhängen</button>':''}
<button type="button" class="primary ki-send" data-ki-send ${problem?'disabled':''}>Per ${CHANNEL_LABELS[state.channel]} an ${target} senden</button>`:''}
</section>`;
    // Eine neue Versand-ID gibt es nur, wenn sich Empfänger, Kanal oder Text wirklich ändern.
    // So erkennt der Server einen erneuten Tipp nach unklarer Antwort als denselben Versand.
    root.querySelectorAll('input[name="ki-candidate"]').forEach(radio=>radio.addEventListener('change',()=>{if(busy||Number(radio.value)===state.selected)return;state.selected=Number(radio.value);state.channel=null;state.notice='';state.requestId=newRequestId();renderDraft();}));
    root.querySelectorAll('[data-ki-channel]').forEach(button=>button.addEventListener('click',()=>{if(busy||button.dataset.kiChannel===state.channel)return;state.channel=button.dataset.kiChannel;state.requestId=newRequestId();renderDraft();}));
    root.querySelector('[data-ki-message]')?.addEventListener('input',()=>{if(!busy)state.requestId=newRequestId();});
    root.querySelector('[data-ki-subject]')?.addEventListener('input',()=>{if(!busy)state.requestId=newRequestId();});
    root.querySelector('[data-ki-open]')?.addEventListener('click',()=>openCustomer(candidate));
    root.querySelector('[data-ki-open-whatsapp]')?.addEventListener('click',()=>{const key=candidate.channels.whatsapp.conversationKey;close();navigate('#whatsapp='+key);});
    root.querySelector('[data-ki-attach]')?.addEventListener('click',()=>{
      if(!busy)openMailDraft({to:candidate.channels.email?.address??'',subject:root.querySelector('[data-ki-subject]').value,text:root.querySelector('[data-ki-message]').value,orderId:candidate.orderId??''},close);
    });
    root.querySelector('[data-ki-send]')?.addEventListener('click',()=>send(candidate));
  }
  async function send(candidate){
    if(busy||!state)return;
    const root=dialog.querySelector('[data-ki-result]'),message=root.querySelector('[data-ki-message]')?.value.trim()??'',subject=root.querySelector('[data-ki-subject]')?.value.trim()??'';
    if(!message){setStatus('Die Nachricht ist leer.',true);return;}
    if(state.channel==='email'&&!subject){setStatus('Bitte einen Betreff eintragen.',true);return;}
    const button=root.querySelector('[data-ki-send]'),channel=state.channel,requestId=state.requestId,mine=session;
    // Während des Versands sind Kunde, Kanal und Text gesperrt.
    const controls=[...root.querySelectorAll('input,textarea,button')];
    busy=true;controls.forEach(control=>{control.disabled=true;});setStatus('Wird gesendet …');
    try{
      if(channel==='whatsapp'){
        const wa=candidate.channels.whatsapp;
        await call('whatsapp/reply'+query(),{requestId,conversationKey:wa.conversationKey,sourceMessageId:wa.sourceMessageId,body:message,confirmed:true});
      }else if(channel==='email'){
        await call('mailbox/send'+query(),{requestId,to:candidate.channels.email.address,subject,text:message,confirmed:true});
      }else{
        const thread=await call('chats/open',{orderId:candidate.channels.portal.orderId});
        await call('chats/t/'+thread.id+'/message',{text:message,clientId:requestId});
      }
      const done=CHANNEL_LABELS[channel]+' an '+candidate.name+' wurde übergeben.';
      attempt=null;toast(done);speak(done);if(mine===session)close();
    }catch(error){
      if(mine!==session)return;
      busy=false;
      // Bei unklarem Ausgang bleibt die Versand-ID gleich: ein erneuter Tipp kann nicht doppelt senden.
      setStatus(error.message,true);controls.forEach(control=>{if(control.isConnected)control.disabled=false;});
      return;
    }
    busy=false;
  }
  return {open,close,element:fab};
}

// Einstellungen: Mistral-Schlüssel für die Spracherkennung.
export async function mountVoiceSettings(root,{fetchImpl=globalThis.fetch.bind(globalThis)}={}){
  if(!root||root.dataset.kiReady)return;
  root.dataset.kiReady='true';
  const call=async(path,body)=>{const response=await fetchImpl('/api/ki-assistent'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json().catch(()=>({error:'Antwort nicht lesbar.'}));if(!response.ok)throw Error(data.error||'Anfrage fehlgeschlagen.');return data;};
  let voice;try{voice=(await call('')).voice;}catch(error){root.innerHTML=`<section class="card formsection sectiongap"><h2>KI-Assistent · Spracherkennung</h2><p class="error">${esc(error.message)}</p></section>`;return;}
  const render=()=>{
    root.innerHTML=`<section class="card formsection sectiongap ki-voice-settings"><h2>KI-Assistent · Spracherkennung</h2>
<p>Der KI-Knopf unten rechts versteht Sprache über <strong>Mistral Voxtral</strong> (ca. 0,3 Cent pro Minute). Nur die Aufnahme deines Befehls wird übertragen. Ohne Einrichtung nutzt der Knopf das Diktat des Browsers.</p>
<p class="hint">Status: ${voice.ready?'bereit':voice.configured?(voice.verifiedAt?'Freigabe fehlt':'noch nicht geprüft'):'nicht eingerichtet'}${voice.lastError?' · '+esc(voice.lastError):''}</p>
<form data-voice-form>
<label>Mistral-Schlüssel<input name="apiKey" type="password" autocomplete="off" placeholder="${voice.configured?'gespeichert · nur zum Ändern eintragen':'Schlüssel aus console.mistral.ai'}"></label>
<label>Modell<input name="model" value="${esc(voice.model)}" maxlength="100" autocomplete="off"></label>
<label class="check"><input type="checkbox" name="dataApproved" ${voice.dataApproved?'checked':''}> Eigene Befehle und Chat-Diktate mit Mistral transkribieren.</label>
<label class="check"><input type="checkbox" name="chatApproved" ${voice.chatApproved?'checked':''}> Ausgewählte WhatsApp-Sprachnotizen von Kunden mit Mistral transkribieren.</label>
<div class="actions"><button class="primary" type="submit">Speichern</button> <button class="smallbtn" type="button" data-voice-check ${voice.configured?'':'disabled'}>Verbindung prüfen</button></div>
<p class="hint" data-voice-status role="status" aria-live="polite"></p>
</form></section>`;
    const form=root.querySelector('[data-voice-form]'),status=root.querySelector('[data-voice-status]');
    form.addEventListener('submit',async event=>{event.preventDefault();status.textContent='Wird gespeichert …';try{const result=await call('/voice-settings',{apiKey:form.elements.apiKey.value,model:form.elements.model.value,dataApproved:form.elements.dataApproved.checked,chatApproved:form.elements.chatApproved.checked});voice=result.voice;render();root.querySelector('[data-voice-status]').textContent=result.message;}catch(error){status.textContent=error.message;}});
    root.querySelector('[data-voice-check]').addEventListener('click',async()=>{status.textContent='Wird geprüft …';try{const result=await call('/voice-check',{});voice=result.voice;render();root.querySelector('[data-voice-status]').textContent=result.message;}catch(error){status.textContent=error.message;try{voice=(await call('')).voice;}catch{/* Status bleibt */}}});
  };
  render();
}
