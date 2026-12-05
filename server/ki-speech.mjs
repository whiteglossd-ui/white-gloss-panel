import {need} from '../src/domain.mjs';
import {assistantCredentials} from './assistant.mjs';

const instructions=[
  'Du bist Mira. Sprich Deutsch mit einer erwachsenen, femininen Stimme in einer entspannten mittleren Lage.',
  'Klinge warm und ein wenig sinnlich, wie in einem persönlichen Gespräch. Lass gelegentlich ein Lächeln durchklingen.',
  'Setze die Betonung auf das wichtige Wort. Variiere das Tempo leicht und lass am Ende eines Gedankens eine kurze Pause.',
  'Namen, Uhrzeiten und Beträge bleiben klar verständlich. Sprich ausschließlich den vorgegebenen Text.'
].join(' ');
const maxAudioBytes=4*1024*1024;
export function supportsSpeech(provider){return provider==='gemini'||provider==='openai';}

function wave(data,rate){
  const header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(36+data.length,4);header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);header.writeUInt16LE(2,32);
  header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(data.length,40);
  return Buffer.concat([header,data]);
}
export async function synthesizeSpeech(env,input,synthetic,requestSignal){
  need(input?.confirmed===true&&typeof input.text==='string'&&input.text.trim()&&input.text.length<=800,'Sprechtext ungültig.');
  const {row,config}=await assistantCredentials(env);
  need(row.data_approved===1&&row.verified_at&&supportsSpeech(config.provider),'KI-Stimme für diese Verbindung nicht verfügbar.',409);
  const transport=env.ASSISTANT_ADAPTERS?.speechFetch;
  need(!synthetic||transport,'Im Testbereich ist die externe Sprachausgabe gesperrt.',409);
  const google=config.provider==='gemini';
  const url=google?'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent':'https://api.openai.com/v1/audio/speech';
  const headers=google?{'x-goog-api-key':config.apiKey}:{Authorization:'Bearer '+config.apiKey};
  const body=google?{contents:[{parts:[{text:instructions+'\n\n'+input.text}]}],generationConfig:{responseModalities:['AUDIO'],speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:'Achernar'}}}}}:{model:'gpt-4o-mini-tts',voice:'marin',input:input.text,instructions,response_format:'mp3'};
  const result=await (transport||fetch)(url,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([requestSignal,AbortSignal.timeout(14000)])});
  need(result.ok,'KI-Stimme gerade nicht verfügbar.',502);
  let audio;
  if(google){
    const json=await result.json(),part=json.candidates?.[0]?.content?.parts?.find(item=>item.inlineData)?.inlineData;
    need(part&&/^audio\/L16\b/i.test(part.mimeType)&&typeof part.data==='string'&&part.data.length<=Math.ceil(maxAudioBytes/3)*4,'Ungültiges Sprachformat.',502);
    const rate=Number(/\brate=(\d+)/i.exec(part.mimeType)?.[1]||24000),pcm=Buffer.from(part.data,'base64');
    need(rate>=8000&&rate<=96000&&pcm.length>0&&pcm.length%2===0,'Ungültige Sprachdaten.',502);
    audio=wave(pcm,rate);
  }else{
    need(/^audio\//i.test(result.headers.get('content-type')||''),'Ungültiges Sprachformat.',502);
    audio=Buffer.from(await result.arrayBuffer());
    need(audio.length>0&&audio.length<=maxAudioBytes,'Ungültige Sprachdaten.',502);
  }
  return new Response(audio,{headers:{'Content-Type':google?'audio/wav':'audio/mpeg','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
