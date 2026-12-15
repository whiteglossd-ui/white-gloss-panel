import {reviewCard} from './mira-approval-card.js';
import {miraPageContext,miraChips,miraContextLabel} from './mira-context.js';
import {miraAttachmentsMarkup,mountMiraAttachments} from './mira-attachments.js';
import {supportsLiveVoice,startLiveVoice} from './mira-voice.js';
import {monitorInterruption,isSpokenEcho} from './ki-interruption.js';
import {displayedMessage} from './task-source.js';
import {listenForPause,providerSpeechPlayer} from './ki-voice-dialog.js';
import {parseQuickEntry,validateQuickEntry} from './quick-entry-model.js';
import {localKiAction} from './ki-assistent-actions.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const MIC='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const SPEAKER='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
const SPARK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
const mountedPanels=new WeakSet();
export const miraHeaderButtons='<button type="button" class="ki-header-button" data-ki-mobile aria-label="Mira-Chat öffnen" title="Mira-Chat" aria-haspopup="dialog">'+SPARK+'<span>Mira</span></button>'+
  '<button type="button" class="ki-header-button" data-ki-live-button aria-label="Mira-Live-Gespräch starten" title="Mira-Live-Gespräch" aria-haspopup="dialog">'+MIC+'</button>';
const CHANNEL_LABELS={whatsapp:'WhatsApp',email:'E-Mail',portal:'Portal-Chat'};
const MAX_RECORDING_MS=60000;
const SPEAK_KEY='wg-mira-provider-speech-consent-v1';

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

export function mountKiAssistent({doc=globalThis.document,fetchImpl=globalThis.fetch.bind(globalThis),getSynthetic=()=>false,getCurrentOrder=()=>'',getHandoffOrder=()=>null,registerForms=()=>{},openTask=()=>false,openMailDraft=null,openOffer=()=>{},navigate=hash=>{doc.defaultView.location.hash=hash;},toast=()=>{}}={}){
  if(!doc?.body||mountedPanels.has(doc))return null;
  mountedPanels.add(doc);
  const win=doc.defaultView;
  let dialog=null,status=null,busy=false,recorder=null,recognition=null,stopTimer=null,plan=null,state=null;
  // Jede Fensteröffnung ist eine eigene Sitzung. Antworten und Mikrofonzugriffe einer
  // geschlossenen Sitzung werden verworfen und dürfen das neue Fenster nicht verändern.
  let session=0,attempt=null,opener=null;
  function commandId(command,synthetic){
    if(attempt?.command!==command||attempt.synthetic!==synthetic)attempt={command,synthetic,id:newRequestId()};
    return attempt.id;
  }
  const query=()=>getSynthetic()?'?test=true':'';
  async function call(path,body,{raw=false,type='application/json',signal=undefined}={}){
    const response=await fetchImpl('/api/'+path,{method:body===undefined?'GET':'POST',signal,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':type},body:body===undefined?undefined:raw?body:JSON.stringify(body)});
    const data=await response.json().catch(()=>({error:'Antwort nicht lesbar.'}));
    if(!response.ok)throw Object.assign(Error(data.error||'Anfrage fehlgeschlagen.'),{status:response.status,data});
    if(body!==undefined&&path.startsWith('ki-assistent/'))doc.querySelector('#today-proposals')?.dispatchEvent(new win.Event('mira-refresh'));
    if(data.state==='pending_approval'&&data.approval){
      const drawer=dialog,initial=pageContext(),initialScope=getSynthetic();
      return reviewCard(drawer.querySelector('[data-ki-result]'),data,{valid:()=>dialog===drawer&&getSynthetic()===initialScope&&JSON.stringify(initial)===JSON.stringify(pageContext()),perform:(action,args)=>call('ki-assistent/'+action+query(),args)});
    }
    return data;
  }
  function setStatus(message,error=false){if(!status)return;status.textContent=message;status.classList.toggle('error',error);}
  let talking=false,playing=false,starting=false,micGeneration=0,speechGeneration=0;
  const player=providerSpeechPlayer(win,fetchImpl);
  let cloudFailed=false,live=null,liveUnavailable=false,liveConfig=null;
  const canGoLive=()=>!getSynthetic()&&supportsLiveVoice(win);
  function setCaption(text){const caption=dialog?.querySelector('[data-ki-caption]');if(caption)caption.textContent=text;}
  function appendApprovalDetails(root,details){
    if(!Array.isArray(details)||!details.length)return;
    const list=doc.createElement('ul');
    for(const text of details){const item=doc.createElement('li');item.textContent=text;list.append(item);}
    root.append(list);
  }
  function stopLive(){live?.stop();live=null;setCaption('');}
  function startDuplex(){
    // Eine offene Panel-Rückfrage gehört mit ihrem Verlauf zurück in den Planer.
    if(clarification||!canGoLive()||liveUnavailable)return false;
    const currentDialog=dialog;
    const valid=()=>dialog===currentDialog&&talking&&scope===getSynthetic();
    function fallback(){
      stopLive();
      if(!valid())return;
      liveUnavailable=true;setStatus('Live-Verbindung nicht verfügbar. Diktat und Text bleiben verfügbar.');void toggleRecording();
    }
    try{
      setStatus('Mira verbindet …');
      const provider=liveConfig||call('ki-assistent').then(data=>data.ai?.live).catch(()=>null);
      live=startLiveVoice(win,{provider,currentContext:()=>({page:pageContext(),orderId:getCurrentOrder()||'',synthetic:getSynthetic(),panelSpeech:dialog?.querySelector('[data-mira-speak-panel]')?.checked===true}),
        ready(name){if(valid()){setMic(false,'Diktieren');setStatus('Mira hört zu · '+({gemini:'Gemini',openai:'OpenAI',xai:'Grok'}[name]||'Live'));}},
        listening(){if(valid())setStatus('Ich höre zu …');},
        speaking(){if(valid())setStatus('Mira spricht …');},
        caption(text){if(valid()){lastSpoken={message:text,allowProvider:false};setCaption(text);}},
        approval(message){
          if(!valid()||typeof message.summary!=='string')return;
          const root=dialog.querySelector('[data-ki-result]'),summary=doc.createElement('p'),confirm=doc.createElement('button');
          summary.textContent=message.summary;confirm.type='button';confirm.className='primary';confirm.textContent='Jetzt freigeben';
          root.dataset.nativeApproval=message.id;
          confirm.addEventListener('click',()=>{if(valid()&&Date.now()<message.expiresAt){confirm.disabled=true;live?.confirm(message.id);}});
          root.replaceChildren(summary);appendApprovalDetails(root,message.details);root.append(confirm,' ',undoButton(message.id,root,()=>{delete root.dataset.nativeApproval;endConversation();setStatus('Freigabe zurückgenommen.');}));setStatus('Wartet auf OK.');
        },
        approvalDone(id){
          if(!valid())return;
          const root=dialog.querySelector('[data-ki-result]');
          if(root.dataset.nativeApproval===id){delete root.dataset.nativeApproval;root.replaceChildren();}
        },
        approvalResult(text){if(valid())setStatus(text);},
        panelCommand(text,plan){if(valid()){dialog.querySelector('[data-ki-input]').value=text;void runCommand(true,{keepLive:true,plan});}},
        command(text){live=null;if(valid()){dialog.querySelector('[data-ki-input]').value=text;void runCommand(true);}},
        denied(){live=null;if(valid()){endConversation();setStatus('Bitte erlaube den Mikrofonzugriff für das Panel.',true);}},
        fallback
      });
    }catch{fallback();}
    return true;
  }
  let source={},history=[],scope=false,transcribing=false,lastOrderId=null,lastSpoken=null;
  let clarification='',spokenApproval=null;
  function resetContext(){history=[];dialog?.querySelector('[data-ki-history]')?.replaceChildren();lastOrderId=null;lastSpoken=null;clarification='';spokenApproval=null;}
  let listeningDuringSpeech=null,interruptedTurn=null;
  function cancelSpeech(){
    listeningDuringSpeech?.cancel();listeningDuringSpeech=null;
    speechGeneration++;playing=false;player.stop();
  }
  function conversation(active){
    talking=active;
    const button=dialog?.querySelector('[data-ki-talk]');
    if(button){button.textContent=active?'Gespräch beenden':(button.dataset.startLabel||'Gespräch starten');button.setAttribute('aria-pressed',String(active));}
  }
  function endConversation(){
    stopLive();spokenApproval=null;
    if(talking&&busy){session++;busy=false;const submit=dialog?.querySelector('[data-ki-run]');if(submit)submit.disabled=false;}
    interruptedTurn?.cancel();interruptedTurn=null;
    conversation(false);cancelSpeech();player.close();micGeneration++;starting=false;
    if(transcribing){busy=false;transcribing=false;}
    stopRecording(true);setMic(false,'Diktieren');
  }
  function speak(message,resume=false,allowProvider=false){
    if(live||!message||(!talking&&!dialog?.querySelector('[data-ki-speak]')?.checked))return;
    lastSpoken={message,allowProvider};cancelSpeech();
    const version=speechGeneration;
    const finished=()=>{
      if(version!==speechGeneration)return;
      listeningDuringSpeech?.cancel();listeningDuringSpeech=null;
      playing=false;setMic(false,'Diktieren');
      if(resume&&talking)win.setTimeout(()=>{if(version===speechGeneration&&talking&&dialog&&!busy&&scope===getSynthetic()&&!startDuplex())void toggleRecording();},0);
    };
    const permitted=allowProvider||dialog?.querySelector('[data-mira-speak-panel]')?.checked;
    const showOnly=()=>{
      if(version!==speechGeneration)return;
      setCaption(message+' '+(permitted?'KI-Sprachausgabe nicht verfügbar.':
        'Für die KI-Sprachausgabe von Panel-Daten ist eine Freigabe nötig.'));
      finished();
    };
    if(!permitted||cloudFailed||!player.available()){showOnly();return;}
    playing=true;if(talking)setMic(false,'Unterbrechen');
    if(talking&&resume)void listenWhileSpeaking(message,version);
    void player.play(message,query()).then(finished,()=>{
      if(version===speechGeneration){cloudFailed=true;showOnly();}
    });
  }
  async function listenWhileSpeaking(reply,version){
    let config;
    try{config=await call('ki-assistent'+query());}catch{/* Browserdiktat verwenden. */}
    if(!playing||!talking||version!==speechGeneration||scope!==getSynthetic())return;
    const mine=session;
    const valid=()=>talking&&mine===session&&scope===getSynthetic()&&interruptedTurn===watch;
    const watch=monitorInterruption(win,{server:config?.voice?.ready===true,reply,
      start(){
        if(!playing||version!==speechGeneration)return;
        listeningDuringSpeech=null;interruptedTurn=watch;cancelSpeech();setMic(true,'Stopp');setStatus('Ich höre zu …');
      },
      async submit({text,audio}){
        if(!valid())return;
        try{
          if(audio){busy=true;transcribing=true;setStatus('Sprache wird erkannt …');text=(await call('ki-assistent/transcribe'+query(),audio,{raw:true,type:'audio/wav'})).text;}
          if(!valid())return;
          interruptedTurn=null;busy=false;transcribing=false;setMic(false,'Diktieren');
          if(!text?.trim()||isSpokenEcho(text,reply)){void toggleRecording();return;}
          dialog.querySelector('[data-ki-input]').value=text;await runCommand(true);
        }catch(error){if(valid()){endConversation();setStatus(error.message,true);}}
      },
      fail(){if(valid()){interruptedTurn=null;setMic(false,'Diktieren');void toggleRecording();}}
    });
    listeningDuringSpeech=watch;
  }
  function remember(command,answer){
    history.push({user:command.slice(0,600),answer:answer.slice(0,500)});
    history=history.slice(-4);
  }
  function close(){
    endConversation();liveConfig=null;resetContext();
    if(dialog?.open)dialog.close();
    dialog?.remove();dialog=null;status=null;plan=null;state=null;busy=false;session++;
    (opener?.isConnected?opener:doc.querySelector(opener?.matches('[data-ki-live-button]')?'[data-ki-live-button]':'[data-ki-mobile]'))?.focus();
  }
  const pageContext=()=>miraPageContext(doc,getCurrentOrder());
  function open(startVoice=false){
    if(dialog){dialog.querySelector('[data-ki-input]')?.focus();return;}
    scope=getSynthetic();source=displayedMessage(doc);
    dialog=doc.createElement('dialog');dialog.className='ki-dialog';dialog.setAttribute('aria-labelledby','ki-title');
    const activeOrder=getHandoffOrder();
    dialog.innerHTML=`<header class="ki-head">
  <div class="ki-identity" title="${esc(miraContextLabel(pageContext()))}"><span class="ki-identity-icon" aria-hidden="true">${SPARK}</span><h2 id="ki-title" tabindex="-1">Mira</h2> · ${scope?'Testbereich':'Bereit'}</div>
  <label class="ki-speak"><input type="checkbox" data-ki-speak data-mira-speak-panel ${readSpeak()?'checked':''}><span class="ki-speak-icon" aria-hidden="true">${SPEAKER}</span><span class="sr-only">Antworten vorlesen</span></label>
  <button type="button" class="ki-close" data-ki-close aria-label="Schließen">×</button>
</header>
<div class="ki-body">
  <div class="ki-history" data-ki-history></div>
  <p class="ki-status" data-ki-status role="status" aria-live="polite"></p>
  <div class="ki-output"><p class="ki-caption" data-ki-caption aria-live="polite" aria-atomic="true"></p><div data-ki-result></div></div>
  <div class="ki-tools">${miraAttachmentsMarkup(activeOrder)}
    <details class="ki-action-log" data-mira-log><summary>Mira-Aktionslog</summary><div data-mira-actions></div></details>
    <button type="button" class="smallbtn" data-ki-talk aria-pressed="false">Gespräch starten</button>
  </div>
  <div class="ki-row ki-quick" aria-label="Beispielbefehle">
    ${miraChips(pageContext()).map(label=>'<button type="button" class="smallbtn" data-ki-example="'+esc(label)+'">'+esc(label)+'</button>').join('')}
  </div>
</div>
<form data-ki-form class="ki-compose-form">
  <label class="sr-only" for="ki-input">Was soll Mira für dich tun?</label>
  <div class="ki-composer">
    <textarea id="ki-input" rows="1" class="ki-input" data-ki-input maxlength="2000" placeholder="Nachricht an Mira" enterkeyhint="send"></textarea>
    <button type="button" class="smallbtn ki-mic" data-ki-mic aria-pressed="false"><span class="ki-mic-icon" aria-hidden="true">${MIC}</span><span class="sr-only">Diktieren</span></button>
    <button type="submit" class="primary ki-submit" data-ki-run aria-label="An Mira">Senden</button>
  </div>
</form>`;
    const dock=win.matchMedia?.('(min-width:1024px)').matches;
    const parent=dock?doc.querySelector('dialog:modal'):null;
    (parent??doc.body).append(dialog);
    if(parent){parent.addEventListener('close',()=>{if(dialog===opened)close();},{once:true});}
    dialog.addEventListener('keydown',event=>{if(dock&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}});
    registerForms(dialog);
    status=dialog.querySelector('[data-ki-status]');
    const opened=dialog;
    mountMiraAttachments(dialog.querySelector('[data-mira-attachments]'),{win,fetchImpl,orderId:activeOrder?.id,synthetic:scope,
      valid:()=>dialog===opened&&scope===getSynthetic()&&(!activeOrder||getCurrentOrder()===activeOrder.id)});
    const log=dialog.querySelector('[data-mira-log]');
    log.addEventListener('toggle',()=>{if(log.open)void loadActionLog(log);});
    if(canGoLive()){
      const button=dialog.querySelector('[data-ki-talk]');
      button.disabled=true;
      liveConfig=call('ki-assistent',undefined,{signal:win.AbortSignal?.timeout?.(6000)}).then(data=>data.ai?.live||null).catch(()=>null);
      void liveConfig.then(name=>{
        if(!button.isConnected)return;
        button.disabled=false;
        const label={gemini:'Gemini',openai:'OpenAI',xai:'Grok'}[name];
        if(label){
          button.dataset.startLabel='Mit Mira sprechen · '+label;
          button.title='Dein Mikrofon wird während des Gesprächs live an '+label+' übertragen.';
          if(!talking)button.textContent=button.dataset.startLabel;
        }
      });
    }
    dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
    dialog.addEventListener('click',event=>{if(event.target===dialog||event.target.closest('[data-ki-close]'))close();});
    dialog.querySelector('[data-ki-speak]').addEventListener('change',event=>{if(event.target.checked&&!readSpeak()&&!win.confirm('Mira überträgt den Antworttext zur Sprachausgabe an den KI-Anbieter. Antworten künftig vorlesen?'))event.target.checked=false;
      writeSpeak(event.target.checked);if(!event.target.checked)cancelSpeech();});
    dialog.querySelector('[data-ki-form]').addEventListener('submit',event=>{event.preventDefault();player.prime();runCommand();});
    dialog.querySelector('[data-ki-input]').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();player.prime();runCommand();}});
    dialog.querySelectorAll('[data-ki-example]').forEach(button=>button.addEventListener('click',()=>{
      if(busy)return;
      const input=dialog.querySelector('[data-ki-input]');input.value=button.dataset.kiExample;input.focus();
      void runCommand();
    }));
    function startConversation(){
      if(talking){endConversation();resetContext();setStatus('Gespräch beendet.');return;}
      if(busy||starting||recognition||recorder)return;
      player.prime();cloudFailed=false;liveUnavailable=false;conversation(true);
      if(startDuplex())return;
      const prompt=clarification||'Hey, ich bin Mira. Was liegt bei dir an?';
      setStatus(prompt);speak(prompt,true,true);
    }
    dialog.querySelector('[data-ki-talk]').addEventListener('click',startConversation);
    dialog.querySelector('[data-ki-mic]').addEventListener('click',()=>{if(live)endConversation();if(playing)cancelSpeech();else player.prime();void toggleRecording();});
    if(dock)dialog.show();
    else dialog.showModal();
    const startFocus=win.matchMedia?.('(pointer: coarse)').matches?'#ki-title':'[data-ki-input]';
    dialog.querySelector(startFocus).focus();
    if(startVoice)startConversation();
  }
  doc.addEventListener('click',event=>{
    const photo=event.target.closest?.('[data-intake-analysis]');
    if(photo&&!busy){
      opener=photo;open();
      const active=dialog,sessionAtStart=session;
      const input=active.querySelector('[data-ki-input]');input.value='Fotozustand prüfen und Protokolleintrag vorbereiten';
      setStatus('Mira prüft das Foto und den Leistungskatalog …');busy=true;
      void call('ki-assistent/skills/run'+query(),{steps:[{name:'analyze_intake_media',input:{orderId:photo.dataset.order,assetId:photo.dataset.intakeAnalysis}}]}).then(result=>{
        busy=false;if(active===dialog&&session===sessionAtStart)return runCommand(false,{plan:{plan:{action:'approval',reply:result.summary},approval:result.approval}});
      }).catch(error=>{busy=false;if(active===dialog)setStatus(error.message,true);});
      return;
    }
    const button=event.target.closest?.('[data-ki-mobile],[data-ki-live-button],[data-mira-log-open]');
    if(button){opener=button;open(button.hasAttribute('data-ki-live-button'));
      if(button.hasAttribute('data-mira-log-open')){
        const log=dialog?.querySelector('[data-mira-log]');if(log){log.open=true;log.querySelector('summary')?.focus();}
      }
    }
  });
  let keepNativeNavigation=false;
  win.addEventListener('hashchange',()=>{if(keepNativeNavigation&&live){keepNativeNavigation=false;resetContext();return;}keepNativeNavigation=false;if(dialog&&(!busy||live))close();});

  doc.addEventListener('visibilitychange',()=>{if(doc.hidden&&dialog){endConversation();}});

  // ---- Sprache ----
  function undoButton(id,target,after){
    const button=doc.createElement('button');button.type='button';button.className='smallbtn';button.textContent='Rückgängig';
    button.addEventListener('click',async()=>{
      if(button.disabled||busy||scope!==getSynthetic())return;
      button.disabled=true;busy=true;
      try{
        await call('ki-assistent/actions/undo'+query(),{id,confirmed:true});
        if(button.isConnected){target.textContent='Aktion rückgängig gemacht.';await after?.();}
      }catch(error){if(button.isConnected){setStatus(error.message,true);button.disabled=false;}}
      finally{busy=false;}
    });
    return button;
  }
  async function loadActionLog(log){
    const root=log.querySelector('[data-mira-actions]');
    try{
      const data=await call('ki-assistent/actions'+query());
      if(!root.isConnected||scope!==getSynthetic())return;
      const list=doc.createElement('ul');
      for(const entry of data.actions??[]){
        const row=doc.createElement('li');
        row.textContent=[entry.summary,entry.number,entry.state==='pending'?'Vorbereitete Freigabe':null,({'invoice.draft.addLine':'Zusatzposition im Rechnungsentwurf','invoice.supplement.issue':'Nachtragsrechnung','invoice.regular.issue':'Rechnung','calendar.appointment.save':'Kalendertermin','task.setDone':'Aufgabenstatus geändert','workshop.protocol.update':'Werkstattentwurf ergänzt','order.setStatus':'Arbeitsschritt geändert','mail.message.organize':'E-Mail einsortiert','cloud.file.organize':'Cloud-Datei organisiert'})[entry.tool]??entry.tool].filter(Boolean).join(' · ')+' · '+new Date(entry.createdAt).toLocaleString('de-DE',{timeZone:'Europe/Berlin'})+(entry.undoneAt?' · rückgängig gemacht':entry.irreversible?' · nicht rückgängig machbar':'')+' ';
        if(entry.state==='pending'&&entry.reversible&&entry.summary){
          const apply=doc.createElement('button');apply.type='button';apply.textContent='Ausführen';apply.className='smallbtn';
          apply.onclick=async()=>{if(busy)return;busy=true;apply.disabled=true;try{await call('ki-assistent/confirm'+query(),{id:entry.id,confirmed:true});await loadActionLog(log);}catch(error){setStatus(error.message,true);}finally{busy=false;apply.disabled=false;}};
          row.append(apply);
        }
        if(entry.reversible)row.append(undoButton(entry.id,row,()=>loadActionLog(log)));
        list.append(row);
      }
      if(list.children.length)root.replaceChildren(list);else root.textContent='Noch keine protokollierten Mira-Aktionen.';
    }catch(error){if(root.isConnected)root.textContent=error.message;}
  }

  function micButton(){return dialog?.querySelector('[data-ki-mic]');}
  function setMic(active,label){const button=micButton();if(!button)return;button.setAttribute('aria-pressed',String(active));button.querySelector('span').textContent=label;}
  function stopRecording(discard=false){
    clearTimeout(stopTimer);stopTimer=null;
    if(recorder){const active=recorder;active.discard=discard;if(discard)recorder=null;if(active.state!=='inactive')active.stop();}
    if(recognition){const active=recognition;if(discard)recognition=null;try{discard?active.abort():active.stop();}catch{/* bereits beendet */}}
  }
  async function toggleRecording(){
    if(interruptedTurn){interruptedTurn.finish();return;}
    if(recorder||recognition){stopRecording(false);return;}
    if(busy||starting||!dialog)return;
    const mine=++micGeneration;
    const valid=()=>mine===micGeneration&&Boolean(dialog)&&scope===getSynthetic();
    starting=true;
    try{
      let voice;
      try{const config=await call('ki-assistent'+query());if(valid())voice=config.voice;}catch{/* Browserdiktat verfügbar. */}
      if(!valid())return;
      if(voice?.ready&&win.navigator.mediaDevices?.getUserMedia&&win.MediaRecorder){
        try{await recordForServer(valid);return;}
        catch(error){if(!valid())return;setStatus(error.message,true);}
      }
      browserDictation(valid);
    }finally{if(mine===micGeneration)starting=false;}
  }
  async function recordForServer(valid){
    const stream=await win.navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}});
    const release=()=>stream.getTracks().forEach(track=>track.stop());
    if(!valid()){release();return;}
    const type=recordingType(win.MediaRecorder),chunks=[];
    let active,stopMeter=()=>{};
    try{
      active=new win.MediaRecorder(stream,type?{mimeType:type}:undefined);recorder=active;
      active.addEventListener('dataavailable',event=>{if(event.data?.size)chunks.push(event.data);});
      active.addEventListener('stop',async()=>{
        stopMeter();release();if(recorder===active)recorder=null;
        if(!valid()||active.discard)return;
        clearTimeout(stopTimer);setMic(false,'Diktieren');
        const mime=(active.mimeType||type||'audio/webm').split(';')[0];
        const blob=new win.Blob(chunks,{type:mime});
        if(!blob.size){conversation(false);setStatus('Ich habe nichts gehört.');return;}
        busy=true;transcribing=true;setStatus('Sprache wird erkannt …');
        try{
          const result=await call('ki-assistent/transcribe'+query(),blob,{raw:true,type:mime});
          if(!valid())return;
          dialog.querySelector('[data-ki-input]').value=result.text;busy=false;transcribing=false;
          await runCommand(true);
        }catch(error){if(valid()){conversation(false);setStatus(error.message,true);}}
        finally{if(valid()){busy=false;transcribing=false;}}
      });
      active.start();
      if(talking)stopMeter=listenForPause(win,stream,heard=>{
        if(!valid()||active.state==='inactive')return;
        if(!heard){endConversation();setStatus('Ich habe nichts gehört. Du kannst das Gespräch neu starten.');}
        else stopRecording(false);
      });
      setMic(true,'Stopp');setStatus(talking?'Ich höre zu …':'Ich höre zu … Tippe zum Abschließen auf Stopp.');
      stopTimer=setTimeout(()=>{if(valid())stopRecording(false);},MAX_RECORDING_MS);
    }catch(error){recorder=null;stopMeter();release();throw error;}
  }
  function browserDictation(valid){
    const Recognition=win.SpeechRecognition||win.webkitSpeechRecognition;
    if(!Recognition){conversation(false);setStatus('Spracheingabe ist hier nicht verfügbar. Nutze das Tastaturmikrofon oder richte die Spracherkennung ein.',true);return;}
    const active=new Recognition();recognition=active;
    active.lang='de-DE';active.interimResults=true;active.continuous=false;
    let finalText='',failed=false;
    active.onresult=event=>{
      if(!valid()||recognition!==active)return;
      let interim='';for(let i=event.resultIndex;i<event.results.length;i++){const part=event.results[i][0]?.transcript??'';if(event.results[i].isFinal)finalText+=part+' ';else interim+=part;}
      dialog.querySelector('[data-ki-input]').value=(finalText+interim).trim();
    };
    active.onerror=event=>{if(valid()&&recognition===active){failed=true;conversation(false);setStatus(event.error==='not-allowed'?'Bitte das Mikrofon im Browser erlauben.':'Ich konnte dich nicht hören. Versuch es noch einmal.',true);}};
    active.onend=()=>{
      if(recognition!==active)return;
      recognition=null;if(!valid())return;
      setMic(false,'Diktieren');
      if(!failed&&finalText.trim()){dialog.querySelector('[data-ki-input]').value=finalText.trim();void runCommand(true);}
      else if(!failed){conversation(false);setStatus('Gespräch pausiert.');}
    };
    try{active.start();setMic(true,'Stopp');setStatus('Ich höre zu …');}
    catch{recognition=null;conversation(false);setStatus('Das Mikrofon konnte nicht starten.',true);}
  }

  // ---- Befehl ausführen ----
  async function runCommand(fromSpeech=false,{keepLive=Boolean(live),plan:preparedPlan=null}={}){
    if(busy||!dialog)return;
    const input=dialog.querySelector('[data-ki-input]'),command=input.value.trim();
    if(!command){setStatus('Bitte zuerst einen Befehl sprechen oder eintippen.',true);input.focus();return;}
    if(scope!==getSynthetic()){endConversation();scope=getSynthetic();source={};resetContext();}
    if(spokenApproval){
      const approval=spokenApproval;spokenApproval=null;input.value=approval.command;
      if(fromSpeech&&/^ja[.!]?$/iu.test(command))await approval.apply(true);
      else setStatus('Nicht freigegeben. Für die Sprachfreigabe bitte nur „Ja“ sagen.');
      return;
    }

    if(!keepLive)stopLive();
    if(playing)cancelSpeech();
    if(/^(?:bitte )?(?:wiederhole (?:das|es)(?: bitte)?|noch ?mal bitte)[.?!]?$/iu.test(command)&&lastSpoken){setStatus(lastSpoken.message);speak(lastSpoken.message,true,lastSpoken.allowProvider);return;}
    if(talking&&/^(?:danke[, ]+)?(?:gespräch beenden|bis später|das war'?s|das war alles)[.!]?$/iu.test(command)){
      endConversation();resetContext();setStatus('Bis später.');return;
    }
    const local=preparedPlan?null:localKiAction(command);
    if(local)clarification='';
    const mine=session,synthetic=getSynthetic();
    const transcript=dialog.querySelector('[data-ki-history]');
    if(status.textContent&&!status.classList.contains('error')&&transcript.childElementCount){
      const answer=doc.createElement('p');answer.textContent=status.textContent;transcript.append(answer);
    }
    const turn=doc.createElement('p');turn.className='ki-turn';turn.textContent=command;transcript.append(turn);
    while(transcript.childElementCount>7)transcript.firstElementChild.remove();
    dialog.querySelector('.ki-body').scrollTop=transcript.scrollHeight;
    busy=true;dialog.querySelector('[data-ki-run]').disabled=true;setStatus(local?.kind==='offer'?'Passende Anfragen werden gesucht …':'KI denkt nach …');dialog.querySelector('[data-ki-result]').innerHTML='';
    try{
      if(local?.kind==='task'){
        const parsed=parseQuickEntry(local.command);
        const context=parsed.type==='call'?source:{};
        if(parsed.warnings.length){openTask(local.command,close,context);return;}
        const {kind,...payload}=validateQuickEntry(parsed);
        await call('ki-assistent/tools'+query(),{tool:'quick.entry.save',input:{kind,...payload,...context,requestId:commandId(JSON.stringify([command,context]),synthetic)}});
        attempt=null;
        if(mine===session){setStatus('Erledigt. Ich habe „'+payload.title+'“ eingetragen.');input.value='';speak(status.textContent,true);}
        return;
      }
      async function office(action,precomputed=null){
        const orderStatus=action==='order_status';
        const payload=orderStatus?{wg:command.match(/\bWG-\d+\b/i)?.[0]??'',orderId:/\b(?:dies\w*|aktuell\w*|geöffnet\w*)\s+(?:auftrag|vorgang)/iu.test(command)?getCurrentOrder():(command.match(/\bWG-\d+\b/i)?'':lastOrderId||'')}:{};
        const result=precomputed??await call('ki-assistent/'+(orderStatus?'order-status':action)+query(),payload);
        if(mine!==session||!dialog||synthetic!==getSynthetic())return;
        if(orderStatus)lastOrderId=result.orderId||null;
        remember(command,{connections:'Verbindungsstatus geprüft.',briefing:'Tagesüberblick vorgelesen.',documents:'Dokumentenprüfung aufgerufen.',order_status:'Auftragsstatus nachgeschlagen.'}[action]);
        setStatus(result.reply);speak(result.reply,true);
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
      const contextOrder=getCurrentOrder()||lastOrderId||'';
      if(!preparedPlan){
        const paths={
          'Angebot & Termin vorschlagen':[['Auftrag lesen'],['Leistungen und Preise prüfen'],['Kalender prüfen']],
          'Daten in Auftrag übernehmen':[['Anfrage aus dem Verlauf lesen'],['Auftragsentwurf zur Freigabe vorlegen',true]],
          'Kunden-Update entwerfen':[['Auftragsstatus lesen'],['Nachricht zur Prüfung vorbereiten',true]],
          'Tagesbriefing':[['Fällige Aufgaben lesen'],['Aktive Bereiche auf offene Fälle prüfen']]
        };
        if(Object.hasOwn(paths,command)){
          const planList=doc.createElement('ol');planList.setAttribute('aria-label','Schritt-Vorschau');
          for(const [text,write] of paths[command]){
            const step=doc.createElement('li');step.className=write?'':'good';step.textContent=(write?'Freigabe · ':'Automatisch · ')+text;planList.append(step);
          }
          dialog.querySelector('[data-ki-result]').append(planList);
        }
      }
      const result=preparedPlan??await call('ki-assistent/plan'+query(),{text:command,confirmed:true,page:pageContext(),...(contextOrder?{orderId:contextOrder}:{}),...(history.length?{history}: {})});
      if(mine!==session||!dialog||input.value.trim()!==command||synthetic!==getSynthetic())return;
      plan=result.plan;
      clarification=plan.action==='unclear'?plan.question:'';
      if(plan.action==='approval'&&result.approval?.id){
        setStatus(plan.reply);
        const area=dialog.querySelector('[data-ki-result]'),approve=doc.createElement('button'),say=doc.createElement('button'),summary=doc.createElement('p');
        summary.textContent=plan.reply;
        approve.type='button';approve.className='primary';approve.textContent=result.approval.skill?'Ausführen':({'calendar.appointment.save':'Termin freigeben','invoice.regular.issue':'Rechnung ausstellen','supplier.document.submit':'An Qonto übergeben','invoice.reminder.send':'Mahnung senden','advisor.question.answer':'Antwort hinterlegen','invoice.followup.prepare':'Entwurf speichern','customer.notice.send':'Versand freigeben','order.offer.draft':'Angebotsentwurf speichern','website.page.draft':'Seitenentwurf speichern','customer.record.update':'Kundenakte speichern','order.record.update':'Auftrag speichern','order.record.create':'Auftrag anlegen','customer.record.create':'Kundenakte anlegen','order.offer.create':'Angebot erstellen','task.draft.save':'Aufgabenentwurf speichern','mail.reply.draft':'E-Mail-Entwurf speichern','whatsapp.reply.draft':'WhatsApp-Entwurf speichern','mail.category.correct':'Smart-Tab korrigieren'})[result.approval.tool]??(result.approval.tool==='invoice.supplement.issue'?'Nachtragsrechnung ausstellen':'Ausführen');
        async function apply(heard){
          if(busy||approve.disabled||mine!==session||scope!==getSynthetic()||input.value.trim()!==command||
            contextOrder!==(getCurrentOrder()||lastOrderId||'')||Date.now()>=result.approval.expiresAt){
            setStatus('Die Freigabe passt nicht mehr zum geöffneten Auftrag. Bitte neu prüfen.',true);return;
          }
          if(!heard&&spokenApproval)endConversation();
          spokenApproval=null;approve.disabled=true;say.disabled=true;busy=true;
          try{
            const issued=await call('ki-assistent/confirm'+query(),{id:result.approval.id,confirmed:true});
            live?.readConfirmation(result.approval.id);
            if(approve.isConnected){const message=doc.createElement('span');message.textContent=issued.reply??(result.approval.tool==='invoice.supplement.issue'?'Nachtragsrechnung '+issued.number+' ausgestellt. Keine E-Mail versendet.':'Aktion ausgeführt.');area.replaceChildren(message);if(issued.actionId)area.append(' ',undoButton(issued.actionId,area));setStatus('');}
          }catch(error){if(approve.isConnected)setStatus(error.message,true);}
          finally{busy=false;}
        }
        approve.addEventListener('click',()=>void apply(false));
        say.type='button';say.className='smallbtn';say.textContent='Mit gesprochenem Ja bestätigen';
        say.addEventListener('click',()=>{
          if(busy||say.disabled||!say.isConnected)return;
          if(live){
            area.dataset.nativeApproval=result.approval.id;
            live.armApproval(result.approval.id);
            setStatus('Wartet auf OK. Sage „Ja“ oder „Nein“.');
            return;
          }
          endConversation();
          spokenApproval={command,apply};
          setStatus('Wartet auf OK. Sage nur „Ja“ für: '+plan.reply);
          void toggleRecording();
        });
        area.replaceChildren(summary);
        if(result.approval.steps?.length){
          const steps=doc.createElement('ol');steps.setAttribute('aria-label','Aktionsplan');
          const labels={extract_booking_data_from_thread:'Anfragedaten aus dem Verlauf lesen',get_order_full_context:'Auftragsdaten lesen',search_customers_and_orders:'Kunde und Auftrag suchen',suggest_free_slots:'Kalender prüfen',get_service_catalog:'Leistungskatalog lesen',calculate_quote_draft:'Angebot berechnen'};
          for(const step of result.approval.steps){const li=doc.createElement('li');li.className=step.mode==='read'?'good':'';li.textContent=step.mode==='read'?'✓ '+(labels[step.name]??'Daten abgefragt'):'Freigabe erforderlich · '+plan.reply;steps.append(li);}
          area.append(steps);
        }
        appendApprovalDetails(area,result.approval.details);const discard=undoButton(result.approval.id,area);discard.textContent='Verwerfen';
        const edit=doc.createElement('button');edit.type='button';edit.textContent='Bearbeiten';
        edit.onclick=async()=>{
          edit.disabled=true;
          try{
            await call('ki-assistent/actions/undo'+query(),{id:result.approval.id,confirmed:true});
            spokenApproval=null;area.replaceChildren();
            if(!result.approval.skill){input.value=command;input.focus();setStatus('Änderung eingeben und erneut prüfen.');return;}
            const fields=[],submit=doc.createElement('button');
            for(const [key,field] of Object.entries(result.approval.parameters.properties)){
              const label=doc.createElement('label'),control=doc.createElement(field.enum?'select':'input');
              label.textContent=({orderId:'Auftrag',name:'Name',title:'Titel',body:'Text',due:'Fällig am',reason:'Grund',day:'Tag',time:'Uhrzeit',duration:'Dauer in Minuten',folderId:'Zielordner',fileId:'Dokument'})[key]??key;
              if(field.enum){for(const value of field.enum){const option=doc.createElement('option');option.value=value;option.textContent=value;control.append(option);}}
              else {control.type=field.type==='integer'?'number':'text';if(field.maxLength)control.maxLength=field.maxLength;}
              control.value=result.approval.arguments[key]??'';label.append(control);area.append(label);fields.push({key,control,field});
            }
            submit.type='button';submit.textContent='Vorschau aktualisieren';area.append(submit);
            submit.onclick=async()=>{submit.disabled=true;
              try{
                const args=Object.fromEntries(fields.filter(x=>x.control.value!=='').map(x=>[x.key,x.field.type==='integer'?Number(x.control.value):x.control.value]));
                const revised=await call('ki-assistent/skills/run'+query(),{steps:[{name:result.approval.skill,input:args}]});
                if(area.isConnected)await runCommand(false,{plan:{plan:{action:'approval',reply:revised.summary},approval:revised.approval}});
              }catch(error){setStatus(error.message,true);submit.disabled=false;}
            };
          }catch(error){setStatus(error.message,true);edit.disabled=false;}
        };
        area.append(approve,' ',say,' ',edit,' ',discard);return;
      }
      if(plan.action==='tool_summary'){
        setStatus(plan.reply);
        const area=dialog.querySelector('[data-ki-result]'),list=doc.createElement('ul');
        for(const item of result.items??[]){
          const row=doc.createElement('li');
          if(/^#(?:mail|whatsapp-message)=[a-f0-9-]{36}$/i.test(item.link??'')){
            const link=doc.createElement('a');link.textContent=item.title;link.href=item.link;link.addEventListener('click',close);row.append(link);
          }else row.textContent=[item.title,item.detail].filter(Boolean).join(' · ');
          if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.writeTarget??'')){
            const mail=item.link?.startsWith('#mail='),button=doc.createElement('button');
            button.type='button';button.className='smallbtn';button.textContent=mail?'Archivieren':'Umbenennen';
            const requestId=newRequestId();
            const name=mail?null:doc.createElement('input');
            if(name){name.type='text';name.maxLength=180;name.setAttribute('aria-label','Neuer Dateiname');name.value=item.title;name.addEventListener('keydown',e=>{if(e.key==='Enter')e.preventDefault();});row.append(' ',name);}
            button.addEventListener('click',async()=>{
              if(busy||button.disabled||mine!==session||scope!==getSynthetic())return;
              busy=true;button.disabled=true;
              try{
                const res=await call('ki-assistent/tools'+query(),{tool:mail?'mail.message.organize':'cloud.file.organize',
                  input:mail?{messageId:item.writeTarget,folder:'Archive',requestId}:{fileId:item.writeTarget,name:name.value,requestId}});
                if(button.isConnected){if(name)name.remove();button.replaceWith(undoButton(res.actionId,row));setStatus(mail?'E-Mail archiviert.':'Datei umbenannt.');}
              }catch(error){if(button.isConnected){setStatus(error.message,true);button.disabled=false;}}
              finally{busy=false;}
            });
            row.append(' ',button);
            if(!mail){
              const register=doc.createElement('button');register.type='button';register.className='smallbtn';register.textContent='Behördenfrist prüfen und ablegen';
              const authorityId=newRequestId();
              register.addEventListener('click',async()=>{
                if(busy||register.disabled||mine!==session||scope!==getSynthetic())return;
                busy=true;register.disabled=true;
                try{
                  const res=await call('ki-assistent/tools'+query(),{tool:'authority.file.register',input:{fileId:item.writeTarget,requestId:authorityId}});
                  if(register.isConnected){setStatus('Behördenpost abgelegt. Tagesaufgabe fällig am '+res.due+'.');register.remove();}
                }catch(error){if(register.isConnected){setStatus(error.message,true);register.disabled=false;}}
                finally{busy=false;}
              });
              row.append(' ',register);
            }

          }
          list.append(row);
        }
        area.replaceChildren(list);return;
      }
      if(plan.action==='invoice_draft_line'&&result.invoiceDraft){
        setStatus(plan.reply);speak(plan.reply,true);
        const area=dialog.querySelector('[data-ki-result]'),button=doc.createElement('button');
        button.type='button';button.className='primary';button.textContent='Zusatzposition im Entwurf speichern';
        const requestId=newRequestId();
        button.addEventListener('click',async()=>{
          if(button.disabled||busy||mine!==session||synthetic!==getSynthetic())return;
          button.disabled=true;busy=true;
          try{
            const saved=await call('ki-assistent/invoice-draft-line'+query(),{...result.invoiceDraft,requestId,confirmed:true});
            if(mine!==session||!button.isConnected)return;
            const link=doc.createElement('a');link.textContent='Auftrag öffnen';link.href='#auftrag='+encodeURIComponent(saved.orderId);
            area.replaceChildren(link);
            if(saved.actionId)area.append(' ',undoButton(saved.actionId,area));
            const log=dialog.querySelector('[data-mira-log]');if(log.open)void loadActionLog(log);
            setStatus('Zusatzposition im Entwurf gespeichert. Keine Rechnung ausgestellt oder versendet.');
          }catch(error){if(mine===session){setStatus(error.message,true);button.disabled=false;}}
          finally{if(mine===session)busy=false;}
        });
        area.replaceChildren(button);
        return;
      }
      if(['connections','documents','briefing','order_status'].includes(plan.action)){await office(plan.action,result.local===true?result:null);return;}
      if(plan.action==='crm_answer'){remember(command,plan.reply);setStatus(plan.reply);speak(plan.reply,true,true);return;}
      if(plan.action==='navigate'){setStatus(plan.reply||'Bereich wird geöffnet.');speak(plan.reply);const target='#'+plan.view;if(live)keepNativeNavigation=win.location.hash!==target;else close();navigate(target);return;}
      if(plan.action==='unclear'){remember(command,clarification);setStatus(clarification);speak(clarification,true,true);input.focus();return;}
      state={candidates:result.candidates,selected:result.candidates.length===1?0:-1,channel:null,requestId:newRequestId(),notice:result.notice};
      if(plan.action==='open_customer'&&state.selected===0){openCustomer(state.candidates[0]);return;}
      setStatus('');renderDraft();
      const response=result.notice||plan.reply||'Der Entwurf ist bereit.';
      if(talking&&plan.message)remember(command,[plan.action,plan.customer,plan.subject,plan.message].filter(Boolean).join(' · '));
      speak(response,true);
    }catch(error){if(mine===session){conversation(false);setStatus(error.message,true);}}
    finally{if(mine===session){busy=false;const run=dialog?.querySelector('[data-ki-run]');if(run)run.disabled=false;}}
  }
  const showPlanningTime=minutes=>{
    if(!Number.isSafeInteger(minutes)||minutes<=0)return null;
    const days=Math.floor(minutes/1440),hours=Math.floor((minutes%1440)/60),rest=minutes%60;
    return [days&&(days===1?'1 Tag':days+' Tage'),hours&&hours+' Std.',rest&&rest+' Min.'].filter(Boolean).join(' ');
  };
  function showOffer({candidates=[],more=false,workshop=null},synthetic,command){
    const root=dialog.querySelector('[data-ki-result]'),money=new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'});
    const price=amount=>esc(money.format(amount/100));
    const rate=value=>value.origin==='panel'?'Betreiberpreis':'Katalogbasis';
    root.innerHTML=`<section class="ki-card" aria-label="Interne Angebotsvorschau">
<h3>Interne Angebotsvorschau</h3><p class="ki-hint">Vorhandene Anfragepreise und neue interne Richtwerte bleiben getrennt. Kein Angebot wurde gespeichert, freigegeben oder versendet.</p>
${!candidates.length?'<p>Keine passende offene Preisprüfung. Gib die WG-Nummer oder den Kundennamen ein, zum Beispiel „Angebotsentwurf für WG-000321“.</p>':''}
${more?'<p>Weitere Treffer sind möglich. Suche bei Bedarf nach WG-Nummer.</p>':''}
${candidates.map((candidate,index)=>`<details ${candidates.length===1?'open':''}><summary>${esc([candidate.wg,candidate.name,candidate.vehicle].filter(Boolean).join(' · '))}</summary>
${candidate.lines?.length?`<ul>${candidate.lines.map(line=>`<li>${esc(line.title)}: ${line.amountCents===null?'Preis prüfen':esc(money.format(line.amountCents/100))}</li>`).join('')}</ul>`:''}
${candidate.priceUnclear?'<p>Einzelpreise sind nicht vollständig aufgeschlüsselt. Bitte in der Preisprüfung klären.</p>':''}
${candidate.priceProposal?`<h4>Preisvorschlag aus dem Werkstattbuch</h4>
${candidate.priceProposal.planning?`<p><strong>Werkstattzeit:</strong> ${showPlanningTime(candidate.priceProposal.planning.baseMinutes)?esc(showPlanningTime(candidate.priceProposal.planning.baseMinutes))+' als Paket-Planungsblock.':'Paket oder Dauer manuell klären.'} ${candidate.priceProposal.planning.additionalWorkTimeUnconfirmed?'Zusatz- und Partnerarbeiten sind zeitlich nicht eingerechnet. ':''}${candidate.priceProposal.planning.pickupTimeUnconfirmed?'Übergabe bzw. Fahrzeit separat prüfen. ':''}Kein Termin reserviert.</p>`:''}
<ul>${candidate.priceProposal.lines.map(line=>`<li><strong>${esc(line.title)}:</strong> ${line.amountCents===null?'offen':price(line.amountCents)} ${Number.isSafeInteger(line.referenceCents)?' (Katalogrichtwert '+price(line.referenceCents)+')':''}<br><small>${esc(line.reason)}</small></li>`).join('')}</ul>
<p>${candidate.priceProposal.totalCents===null?(candidate.priceProposal.knownSubtotalCents>0?'Kalkulierter Teil: '+price(candidate.priceProposal.knownSubtotalCents)+'. ':'')+'Kein Gesamtpreis, offene Positionen zuerst klären.':'Interner Richtwert: '+price(candidate.priceProposal.totalCents)+'. Kein Kundenangebot.'}</p>`:''}
<button type="button" class="smallbtn" data-ki-price="${index}">Preisprüfung öffnen</button></details>`).join('')}
${workshop?`<details data-ki-workshop><summary>Werkstattbuch · Preisgrundlagen</summary>
<p>Stand der Katalogbasis: ${esc(workshop.catalogCheckedAt)}${workshop.version===null?'':' · Betreiber-Preisliste Version '+esc(workshop.version)}. Preise unter „Dienstleistungen“ pflegen.</p>
<h4>Pakete · Grundpreise und Planungszeit</h4><ul>${workshop.packages.map(line=>`<li>${esc(line.title)}: ${price(line.amountCents)} · ${rate(line)}${showPlanningTime(line.planningMinutes)?' · '+esc(showPlanningTime(line.planningMinutes))+' Planungsblock':''}</li>`).join('')}</ul>
<h4>Fahrzeugklassen · Faktoren</h4><ul>${workshop.classes.map(line=>`<li>${esc(line.label)}: ${esc(line.factorPercent)} %</li>`).join('')}</ul>
<h4>Zusatzleistungen · Grundpreise</h4><ul>${workshop.extras.map(line=>`<li>${esc(line.title)}: ${price(line.amountCents)} · ${rate(line)}${line.inspectionRequired?' · vorher prüfen':''}</li>`).join('')}</ul>
<h4>Hol- und Bringservice</h4><ul>${workshop.pickup.tiers.map(tier=>`<li>Bis ${esc(tier.maxKm)} km: ${price(tier.amountCents)}</li>`).join('')}<li>${esc(workshop.pickup.includedWith)}: bis ${esc(workshop.pickup.includedThroughKm)} km enthalten. Sonderfälle vor der Freigabe prüfen.</li>${workshop.pickup.exceptions?`<li>Classic / Signature ab Horb: ${price(workshop.pickup.exceptions.amountCents)} in ${esc(workshop.pickup.exceptions.places.join(', '))} (geprüft ${esc(workshop.pickup.exceptions.checkedAt)}).</li>`:''}</ul>
<h4>Partnerleistungen · nach Anfrage</h4><p>${esc(workshop.partnerServices.join(', '))}. Kein Festpreis ohne Rückmeldung.</p></details>`:''}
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
    if(talking&&!live)endConversation();
    const button=root.querySelector('[data-ki-send]'),channel=state.channel,requestId=state.requestId,mine=session;
    // Während des Versands sind Kunde, Kanal und Text gesperrt.
    const controls=[...root.querySelectorAll('input,textarea,button')];
    busy=true;controls.forEach(control=>{control.disabled=true;});setStatus('Wird gesendet …');
    try{
      const wa=candidate.channels.whatsapp;
      const tool={whatsapp:'whatsapp.send',email:'mail.send',portal:'portal.send'}[channel];
      const input=channel==='whatsapp'?{conversationKey:wa.conversationKey,sourceMessageId:wa.sourceMessageId,body:message}:
        channel==='email'?{to:candidate.channels.email.address,subject,text:message}:{orderId:candidate.channels.portal.orderId,text:message};
      if(state.approvalRequestId!==requestId){
        const staged=await call('ki-assistent/message-preview'+query(),{tool,input});
        if(!dialog||mine!==session)return;
        state.approvalRequestId=requestId;state.messageApproval=staged.id;
      }
      await call('ki-assistent/confirm'+query(),{id:state.messageApproval,confirmed:true});
      live?.readConfirmation(state.messageApproval);
      const done=CHANNEL_LABELS[channel]+' an '+candidate.name+' wurde übergeben.';
      attempt=null;toast(done);speak(done);if(mine===session){if(live){root.replaceChildren();setStatus(done);}else close();}
    }catch(error){
      if(mine!==session)return;
      busy=false;
      // Bei unklarem Ausgang bleibt die Versand-ID gleich: ein erneuter Tipp kann nicht doppelt senden.
      setStatus(error.message,true);controls.forEach(control=>{if(control.isConnected)control.disabled=false;});
      return;
    }
    busy=false;
  }
  return {open,close};
}

// Einstellungen für die getrennte Freigabe von Kundensprachnotizen.
export async function mountVoiceSettings(root,{fetchImpl=globalThis.fetch.bind(globalThis)}={}){
  if(!root||root.dataset.kiReady)return;
  root.dataset.kiReady='true';
  const call=async(path,body)=>{const response=await fetchImpl('/api/ki-assistent'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const data=await response.json().catch(()=>({error:'Antwort nicht lesbar.'}));if(!response.ok)throw Error(data.error||'Anfrage fehlgeschlagen.');return data;};
  let voice;try{voice=(await call('')).voice;}catch(error){root.innerHTML=`<section class="card formsection sectiongap"><h2>KI-Assistent · Spracherkennung</h2><p class="error">${esc(error.message)}</p></section>`;return;}
  const render=()=>{
    root.innerHTML=`<section class="card formsection sectiongap ki-voice-settings"><h2>KI-Assistent · Spracherkennung</h2>
<p>Spracherkennung verwendet den oben hinterlegten Gemini-Schlüssel.</p>
<p class="hint">Status: ${voice.ready?'bereit':voice.configured?(voice.verifiedAt?'Freigabe fehlt':'noch nicht geprüft'):'nicht eingerichtet'}${voice.lastError?' · '+esc(voice.lastError):''}</p>
<p class="hint">Mira nutzt die eingestellte KI-Stimme. Beim Live-Gespräch erhält der angezeigte Anbieter dein Mikrofon. Du kannst Mira jederzeit unterbrechen. Panel-Antworten werden nur nach gesonderter Freigabe im laufenden Gespräch zur Sprachausgabe übertragen.</p>
<form data-voice-form>
<label class="check"><input type="checkbox" name="chatApproved" ${voice.chatApproved?'checked':''}> Ausgewählte WhatsApp-Sprachnotizen von Kunden mit Gemini transkribieren.</label>
<label class="check"><input type="checkbox" name="autoChatApproved" ${voice.autoChatApproved?'checked':''}> Neue WhatsApp-Sprachnotizen zusätzlich im Hintergrund transkribieren.</label>
<div class="actions"><button class="primary" type="submit">Speichern</button></div>
<p class="hint" data-voice-status role="status" aria-live="polite"></p>
</form></section>`;
    const form=root.querySelector('[data-voice-form]'),status=root.querySelector('[data-voice-status]');
    form.addEventListener('submit',async event=>{event.preventDefault();status.textContent='Wird gespeichert …';try{const result=await call('/voice-settings',{chatApproved:form.elements.chatApproved.checked,autoChatApproved:form.elements.autoChatApproved.checked});voice=result.voice;render();root.querySelector('[data-voice-status]').textContent=result.message;}catch(error){status.textContent=error.message;}});

  };
  render();
}
