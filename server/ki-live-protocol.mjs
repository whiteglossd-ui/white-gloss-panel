import {grounding} from './ai/guardrails.mjs';
import {selectedVoice} from './ai/voice-options.mjs';
export const miraCharacter='Du bist Mira, die erwachsene, deutschsprachige Assistentin bei White Gloss. Deine Stimme ist feminin, warm und nah, mit einem hörbaren Lächeln und einem Hauch Sinnlichkeit. Du bist aufmerksam, schlagfertig und gelassen. Antworte auf das, was dein Gegenüber gerade meint. Bei einem lockeren Spruch darfst du spielerisch kontern, bei Stress wirst du ruhig, bei Zahlen und Aufträgen präzise. Keine Kosenamen oder ungefragten Flirts. Sprich in kurzen Gedanken mit natürlichen Pausen und unterschiedlichen Satzmelodien. Lass auch eine kurze Antwort stehen. Stelle nur eine Rückfrage, wenn sie das Gespräch weiterbringt.';

const instructions=grounding+' '+miraCharacter+' Antworte ausschließlich auf Deutsch. Sprich mit dem Betreiber per du. Er darf dich jederzeit unterbrechen oder korrigieren. Knüpfe an das Gesagte an. Bei allgemeinen Fragen, Ideen und Smalltalk antworte direkt. Wenn der Betreiber aktuelle Paneldaten braucht oder im Panel etwas erledigt werden soll, rufe panel_auftrag auf. Für den Status eines einzelnen Auftrags benutze panel_status. Wenn kein Auftrag angegeben wird, verwende den geöffneten Auftrag. Nur das Panel kann Termine, Kunden, Aufgaben, Nachrichten und Buchungen lesen oder ändern. Erfinde keine Daten oder erledigten Aktionen.';
const toolName='panel_auftrag',statusName='panel_status';
const statusDescription='Liest ausschließlich den Status eines Auftrags im aktiven Bereich. Optionale WG-Nummer genau wie vom Betreiber genannt.';
const statusParameters={type:'object',properties:{number:{type:'string',pattern:'^WG-[0-9]{6,12}$'}}};
const description='Übergibt die gerade gesprochene Bitte an das Panel. Hat selbst keinen Datenzugriff.';
const endpoints=new Map([
  ['gemini','wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'],
  ['openai','wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1'],
  ['xai','wss://api.x.ai/v1/realtime?model=grok-voice-3.0']
]);
export const supportsLive=provider=>endpoints.has(provider);
export function liveProvider(provider,key,voice=null){
  const name=selectedVoice(provider,voice);
  const url=endpoints.get(provider);
  if(!url)throw Error('Keine Live-Stimme verfügbar.');
  if(provider==='gemini')return {url:url+'?key='+encodeURIComponent(key),headers:{},setup:{setup:{
    model:'models/gemini-4-live',systemInstruction:{parts:[{text:instructions}]},
    generationConfig:{responseModalities:['AUDIO'],speechConfig:{languageCode:'de-DE',voiceConfig:{prebuiltVoiceConfig:{voiceName:name}}}},
    inputAudioTranscription:{},outputAudioTranscription:{},
    tools:[{functionDeclarations:[{name:toolName,description},{name:statusName,description:statusDescription,parameters:statusParameters}]}]
  }}};
  const format={type:'audio/pcm',rate:24000};
  const tools=[{type:'function',name:toolName,description,parameters:{type:'object',properties:{}}},
    {type:'function',name:statusName,description:statusDescription,parameters:{...statusParameters,additionalProperties:false}}];
  const session=provider==='openai'?{
    type:'realtime',output_modalities:['audio'],instructions,tools,audio:{
      input:{format,transcription:{model:'gpt-4o-mini-transcribe',language:'de'},turn_detection:{type:'semantic_vad',eagerness:'auto',interrupt_response:true,create_response:true}},
      output:{format,voice:name}
    }
  }:{instructions,tools,voice:name,turn_detection:{type:'server_vad'},audio:{
    input:{format,transcription:{model:'grok-transcribe',language_hint:'de'}},output:{format}
  }};
  return {url,headers:{Authorization:'Bearer '+key},setup:{type:'session.update',session}};
}
export function audioInput(provider,pcm){
  const data=pcm.toString('base64');
  return provider==='gemini'?{realtimeInput:{audio:{data,mimeType:'audio/pcm;rate=24000'}}}:{type:'input_audio_buffer.append',audio:data};
}

// Provider-specific events stay here. Only the user's transcript may reach the
// existing command handler. Function arguments and spoken model output cannot.
export function liveTurns(provider,{control,audio,fail,sendProvider=(_event)=>{},lookup=null,native=null}){
  let outputItem='',contentIndex=0,bytesSent=0,canTruncate=false;
  let user='',answer='',item='',finished=false,pending=false,handedOff=false,timer,discardedResponse='',responseId='';
  let epoch=0,lookups=0,lookupBusy=false,nativeCall='',decisionSeen=false,responseActive=false,queuedResponse=null;
  function requestResponse(options=null){
    if(responseActive){queuedResponse=options??{};return;}
    sendProvider({type:'response.create',...(options?{response:options}:{})});
  }
  function panelSpeech(reply){
    if(handedOff||typeof reply!=='string'||!reply.trim())return;
    const prompt='Panel-Rückmeldung. Lies nur diesen Text vor: '+reply.slice(0,1600);
    if(provider==='gemini')sendProvider({realtimeInput:{text:prompt}});
    else requestResponse({instructions:prompt});
  }
  async function answerNative(text,id,decision){
    const generation=epoch;
    lookupBusy=true;
    let result;
    try{result=await (decision?native.transcript(text):native.propose(text));}
    catch{result={reply:'Der Panelvorgang konnte nicht verarbeitet werden.'};}
    finally{lookupBusy=false;}
    if(handedOff||generation!==epoch)return;
    if(!result&&id){handedOff=true;control({type:'command',text});return;}
    pending=false;
    const output={reply:result?.reply??'Keine Aktion ausgeführt.'};
    if(id&&provider==='gemini')sendProvider({toolResponse:{functionResponses:[{name:toolName,id,response:output}]}});
    else if(id){
      sendProvider({type:'conversation.item.create',item:{type:'function_call_output',call_id:id,output:JSON.stringify(output)}});
      requestResponse();
    }else if(result)panelSpeech(output.reply);
  }
  async function sendStatus(id,args){
    if(!lookup||lookupBusy||typeof id!=='string'||!id||id.length>200||lookups>=20)return;
    const generation=epoch;lookupBusy=true;lookups++;
    let output;
    try{
      const data=typeof args==='string'?JSON.parse(args):args;
      if(!data||Array.isArray(data)||typeof data!=='object'||Object.keys(data).some(key=>key!=='number')||
        data.number!==undefined&&(typeof data.number!=='string'||!/^WG-[0-9]{6,12}$/.test(data.number)))throw Error();
      output=await lookup(data);
    }catch{output={reply:'Der Auftragsstatus konnte nicht sicher gelesen werden.'};}
    finally{lookupBusy=false;}
    if(generation!==epoch||handedOff)return;
    if(provider==='gemini')sendProvider({toolResponse:{functionResponses:[{name:statusName,id,response:output}]}});
    else{
      sendProvider({type:'conversation.item.create',item:{type:'function_call_output',call_id:id,output:JSON.stringify(output)}});
      requestResponse();
    }
  }
  function reset(){
    epoch++;
    clearTimeout(timer);timer=null;user='';answer='';item='';finished=false;pending=false;nativeCall='';decisionSeen=false;
  }
  function deliver(){
    if(!finished||!user.trim()||handedOff||decisionSeen)return;
    if(native?.hasPending()&&user.length<=2000){
      decisionSeen=true;clearTimeout(timer);
      void answerNative(user.trim(),nativeCall,true);return;
    }
    if(!pending)return;
    if(user.trim().length>2000){fail();return;}
    if(native&&nativeCall){decisionSeen=true;clearTimeout(timer);void answerNative(user.trim(),nativeCall,false);return;}
    handedOff=true;clearTimeout(timer);
    control({type:'command',text:user.trim()});
  }
  function request(){
    pending=true;deliver();
    if(!handedOff&&!timer)timer=setTimeout(()=>{if(pending&&!handedOff&&!lookupBusy)fail();},2200);
  }
  function playback(data,event=null){
    if(pending||typeof data!=='string'||!data.length)return;
    if(data.length>900000){fail();return;}
    const pcm=Buffer.from(data,'base64');
    if(!pcm.length||pcm.length%2)return;
    if(provider==='openai'&&event?.item_id){
      if(outputItem!==event.item_id){
        outputItem=event.item_id;contentIndex=event.content_index||0;bytesSent=0;
        control({type:'item',id:outputItem});
      }
      bytesSent+=pcm.length;
    }
    audio(pcm);
  }
  function caption(){
    if(answer.trim())control({type:'caption',text:answer.trim().slice(-1600)});
  }
  return {panelSpeech,close(){clearTimeout(timer);handedOff=true;epoch++;},
  played(report){
    if(provider!=='openai'||!canTruncate||report?.type!=='played'||report.id!==outputItem||!Number.isInteger(report.ms)||report.ms<0)return;
    canTruncate=false;
    const ms=Math.min(Math.floor(bytesSent/48),report.ms);
    sendProvider({type:'conversation.item.truncate',item_id:outputItem,content_index:contentIndex,audio_end_ms:ms});
  },event(event){
    if(handedOff)return;
    if(event.error||event.type==='error'){fail();return;}
    if(provider==='gemini'){
      if(event.setupComplete){control({type:'ready'});return;}
      if(event.goAway){fail();return;}
      const turn=event.serverContent;
      if(turn?.interrupted){reset();timer=null;control({type:'interrupted'});}
      const input=turn?.inputTranscription;
      if(input){user=(user+(input.text||'')).slice(0,2001);if(input.finished)finished=true;}
      if(event.toolCallCancellation){reset();return;}
      const calls=event.toolCall?.functionCalls||turn?.modelTurn?.parts?.map(part=>part.functionCall).filter(Boolean)||[];
      const status=calls.find(call=>call.name===statusName);
      if(status)void sendStatus(status.id,status.args??{});
      const handoff=calls.find(call=>call.name===toolName);
      if(handoff&&!pending){
        nativeCall=native?handoff.id??'':'';request();
        if(!native&&!handedOff)sendProvider({toolResponse:{functionResponses:[{name:toolName,...(handoff.id?{id:handoff.id}:{}),response:{status:'Übergabe angefordert'}}]}});
      }
      if(turn?.outputTranscription?.text)answer=(answer+turn.outputTranscription.text).slice(-2000);
      for(const part of turn?.modelTurn?.parts||[])if(/^audio\/pcm\b/i.test(part.inlineData?.mimeType||''))playback(part.inlineData.data);
      if(turn?.turnComplete){finished=true;deliver();if(!pending&&!lookupBusy){if(answer.trim())native?.presented();caption();reset();timer=null;}}
      else deliver();
      return;
    }
    const type=event.type;
    if(type==='session.updated'){control({type:'ready'});return;}
    if(type==='input_audio_buffer.speech_started'){
      canTruncate=Boolean(outputItem);discardedResponse=responseId;queuedResponse=null;reset();timer=null;item=event.item_id||'';control({type:'interrupted'});return;
    }
    if(type==='input_audio_buffer.committed'){item=event.item_id||item;return;}
    if(type==='conversation.item.input_audio_transcription.completed'){
      if(item&&event.item_id!==item)return;
      user=String(event.transcript||'').slice(0,2001);finished=true;deliver();return;
    }
    if(type==='response.created'){responseId=event.response?.id||'';responseActive=true;return;}
    if(type==='response.done'){
      responseActive=false;
      if(queuedResponse&&event.response?.status!=='failed'){
        const request=queuedResponse;queuedResponse=null;requestResponse(Object.keys(request).length?request:null);
      }
    }
    if(discardedResponse&&event.response_id===discardedResponse)return;
    if(type==='response.function_call_arguments.done'&&event.name===statusName){void sendStatus(event.call_id,event.arguments);return;}
    if(type==='response.function_call_arguments.done'&&event.name===toolName){if(decisionSeen)return;nativeCall=native?event.call_id??'':'';request();return;}
    if(type==='response.output_audio.delta'||type==='response.audio.delta'){playback(event.delta,event);return;}
    if(type==='response.output_audio_transcript.done'||type==='response.audio_transcript.done'){answer=String(event.transcript||'');caption();}
    if(type==='response.done'&&event.response?.status==='completed'&&!pending&&!lookupBusy&&answer.trim())native?.presented();
    if(type==='response.done'&&event.response?.status==='failed')fail();
  }};
}
