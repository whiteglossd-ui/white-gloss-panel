import {voiceOptions} from './ai/voice-options.mjs';
// KI ausschließlich als nachvollziehbarer Prüfvorschlag. Keine automatische
// Klassifikation, Auftragsänderung, Preisfreigabe oder Kundenkommunikation.
import {createHash,randomUUID} from 'node:crypto';
import {protect,unprotect,getOrder} from '../src/worker.mjs';
import {AppError,need,text} from '../src/domain.mjs';
import {assertRecordOperation,recordOperationIssue} from '../src/record-compat.mjs';
import {CATEGORIES,PAYMENT_PATHS} from './accounting.mjs';
import {rewriteText} from './compose-ai.mjs';

const ROOT='/api/assistant',UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const nullableString={type:['string','null']};
const base=(properties)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const schemas={
  receipt:base({category:{type:'string',enum:CATEGORIES},paymentPath:{type:'string',enum:PAYMENT_PATHS},amountMinor:{type:['integer','null']},documentDate:nullableString,partner:{type:'string'},note:{type:'string'},confidence:{type:'number'},warnings:{type:'array',items:{type:'string'}}}),
  text:base({correctedText:{type:'string'},changes:{type:'array',items:{type:'string'}},note:{type:'string'}}),
  vehicle:base({conditionSummary:{type:'string'},findings:{type:'array',items:base({area:{type:'string'},observation:{type:'string'},severity:{type:'string',enum:['keine','leicht','mittel','stark','unklar']},calculationHint:{type:'string'}})},uncertainties:{type:'array',items:{type:'string'}},calculationNote:{type:'string'}})
};
const prompts={
  receipt:'Lies nur diesen Beleg aus. Erkenne Lieferant, Datum und Bruttobetrag in Cent. Unbekannte Werte sind null oder leer. Kategorie und Zahlungsweg sind lediglich Vorschläge. Keine steuerliche Prüfung behaupten, keine Werte schätzen und Unsicherheiten in warnings nennen.',
  text:'Korrigiere ausschließlich deutsche Rechtschreibung, Grammatik und offensichtliche Zeichensetzung. Bewahre Inhalt, Ton, Namen, Termine, Preise und Zahlen exakt. Keine neuen Zusagen oder Fakten ergänzen. Gib den korrigierten Text und eine kurze Änderungsliste zurück.',
  vehicle:'Analysiere nur sichtbare Fahrzeugmerkmale für eine interne Detailing-Kalkulation. Beschreibe Beobachtungen ohne Schadensdiagnose und ohne Preis. Nenne Unsicherheiten durch Licht, Bildqualität und fehlende Perspektiven. Keine Kundenbotschaft formulieren und keinen Festpreis vorschlagen.'
};
const PROVIDERS={
  openai:{label:'OpenAI / ChatGPT',base:'https://api.openai.com/v1',mode:'responses',models:['gpt-6-astra','gpt-4o','gpt-4o-mini']},
  xai:{label:'xAI / Grok',base:'https://api.x.ai/v1',mode:'chat',models:['grok-4','grok-3']},
  openrouter:{label:'OpenRouter',base:'https://openrouter.ai/api/v1',mode:'chat',models:['openai/gpt-4o-mini','x-ai/grok-4']},
  groq:{label:'Groq',base:'https://api.groq.com/openai/v1',mode:'chat',models:['llama-3.3-70b-versatile']},
  mistral:{label:'Mistral',base:'https://api.mistral.ai/v1',mode:'chat',models:['mistral-large-latest','pixtral-large-latest']},
  gemini:{label:'Google / Gemini',base:'https://generativelanguage.googleapis.com/v1beta/openai',mode:'chat',models:['gemini-3.1-flash-lite','gemini-2.5-flash','gemini-3.8-flash','gemini-2.5-flash-lite']},
  compatible:{label:'Andere KI',base:null,mode:'chat',models:[]}
};
export function assistantProviderChoices(){return Object.entries(PROVIDERS).map(([id,item])=>({id,label:item.label,models:item.models}));}
function providerTarget(input,old){
  const provider=text(input.provider||old?.provider||'openai',40);need(PROVIDERS[provider],'Unbekannter KI-Anbieter.',400);
  if(provider!=='compatible'){need(!text(input.baseUrl,300),'Diese KI hat eine feste Adresse.',400);return {provider,base:PROVIDERS[provider].base,mode:PROVIDERS[provider].mode,stored:null};}
  let url;try{url=new URL(text(input.baseUrl||old?.base_url,300));}catch{throw new AppError('KI-Adresse ist ungültig.',400);}
  need(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&(url.pathname==='/'||url.pathname===''),'KI-Adresse muss ein reiner HTTPS-Ursprung ohne Schlüssel sein.',400);
  return {provider,base:url.origin+'/v1',mode:'chat',stored:url.origin};
}
function schemaInstruction(payload){return payload.text?.format?.schema?'Antworte ausschließlich mit einem JSON-Objekt nach diesem Schema. Verwende exakt diese Feldnamen und erlaubten Werte: '+JSON.stringify(payload.text.format.schema):'';}
function chatBody(payload){
  const content=[];
  for(const part of payload.input?.[0]?.content??[]){
    if(part.type==='input_text')content.push({type:'text',text:part.text});
    else if(part.type==='input_image')content.push({type:'image_url',image_url:{url:part.image_url}});
    else if(part.type==='input_file')throw new AppError('PDF-Belege kann diese KI nicht direkt lesen. Dafür OpenAI oder Google Gemini nutzen oder ein Foto senden.',409);
    else throw new AppError('Diese KI unterstützt den Inhalt nicht.',409);
  }
  const contract=schemaInstruction(payload);if(contract)content.push({type:'text',text:contract});
  return {model:payload.model,messages:[{role:'user',content}],response_format:{type:'json_object'},max_tokens:payload.max_output_tokens??2000};
}
function asResponses(data){
  const message=data.choices?.[0]?.message?.content,textValue=typeof message==='string'?message:JSON.stringify(message??'');
  return {id:data.id,status:data.choices?.[0]?.finish_reason==='stop'?'completed':'incomplete',model:data.model,output:[{type:'message',content:[{type:'output_text',text:textValue}]}]};
}
export const GEMINI_FLASH='gemini-3.5-flash-lite';
async function geminiParts(payload){
  return Promise.all((payload.input??[]).flatMap(message=>(typeof message.content==='string'?[{type:'input_text',text:message.content}]:(message.content??[])).map(async part=>{
    if(part.type==='input_text')return {text:part.text};
    const value=part.type==='input_file'?part.file_data:part.type==='input_image'?part.image_url:part.type==='input_audio'?part.audio_data:null;
    const match=/^data:(application\/pdf|image\/(?:jpeg|png|webp)|audio\/(?:webm|ogg|m4a|mpeg|wav|aac));base64,([A-Za-z0-9+/=]+)$/.exec(value??'');
    need(match&&Buffer.byteLength(match[2],'base64')<=12*1024*1024,'Dokumentformat oder Größe wird nicht unterstützt.',413);
    if(match[1].startsWith('image/')){
      const {compressGeminiPhoto}=await import('./ai/image-compression.mjs');
      const photo=await compressGeminiPhoto(Buffer.from(match[2],'base64'),match[1]);
      return {inlineData:{mimeType:'image/jpeg',data:photo.toString('base64')}};
    }
    return {inlineData:{mimeType:match[1],data:match[2]}};
  })));
}
async function geminiGenerate(config,payload,timeoutMs){
  const contract=payload.text?.format?.schema;
  const system=(payload.input??[]).filter(message=>['developer','system'].includes(message.role));
  const messages=(payload.input??[]).filter(message=>!['developer','system'].includes(message.role));
  const contents=await Promise.all(messages.map(async message=>({role:message.role==='assistant'?'model':'user',parts:await geminiParts({input:[message]})})));
  const instruction={systemInstruction:{parts:[...await geminiParts({input:system}),{text:'Antworte ausschließlich auf Deutsch. Zusammenfassungen umfassen maximal zwei kurze Sätze oder drei knappe Stichpunkte. Behalte technische Schemawerte, Eigennamen und wörtliche Belege unverändert.'}]}};

  const result=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(config.model)+':generateContent',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),headers:{'Content-Type':'application/json','x-goog-api-key':config.apiKey},
    body:JSON.stringify({contents,...instruction,generationConfig:{
      thinkingConfig:{thinkingLevel:'minimal'},maxOutputTokens:payload.max_output_tokens??2000,
      ...(contract?{responseMimeType:'application/json',responseJsonSchema:contract}:{})
    }})
  });
  need(result.ok,'Gemini-Analyse fehlgeschlagen: HTTP '+result.status,502);
  const raw=await result.text();need(raw.length<=2000000,'KI-Antwort ist zu groß.',502);
  const data=JSON.parse(raw),candidate=data.candidates?.[0];
  const value=candidate?.content?.parts?.filter(part=>!part.thought&&typeof part.text==='string').map(part=>part.text).join('')??'';
  need(value,'Gemini-Antwort enthält kein lesbares Ergebnis.',502);
  return {id:data.responseId,status:candidate.finishReason==='STOP'?'completed':'incomplete',model:config.model,output:[{type:'message',content:[{type:'output_text',text:value}]}]};
}
export async function completeAssistant(env,config,payload,{timeoutMs=90000}={}){
  if(env.ASSISTANT_ADAPTERS?.analyze)return env.ASSISTANT_ADAPTERS.analyze(config,payload);
  if(config.provider==='gemini')return geminiGenerate(config,payload,timeoutMs);
  need(env.ASSISTANT_ADAPTERS,'Nur Gemini ist für Analysen freigegeben.',409);
  const responses=config.mode==='responses',result=await fetch(config.base+(responses?'/responses':'/chat/completions'),{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify(responses?payload:chatBody(payload)),redirect:'manual',signal:AbortSignal.timeout(timeoutMs)});
  need(![301,302,303,307,308].includes(result.status),'Weiterleitung der KI-Adresse ist nicht erlaubt.',502);need(result.ok,'KI-Analyse fehlgeschlagen: HTTP '+result.status,502);
  const raw=await result.text();need(raw.length<=2000000,'KI-Antwort ist zu groß.',502);let data;try{data=JSON.parse(raw);}catch{throw new AppError('KI-Antwort konnte nicht gelesen werden.',502);}return responses?data:asResponses(data);
}

export async function assistantSchema(env){
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS assistant_settings(
      id INTEGER PRIMARY KEY CHECK(id=1),api_key TEXT NOT NULL,model TEXT NOT NULL,
      data_approved INTEGER NOT NULL CHECK(data_approved IN (0,1)),verified_at TEXT,last_error TEXT,updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS assistant_suggestions(
      id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,request_hash TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('receipt','text','vehicle')),
      source_id TEXT NOT NULL,source_hash TEXT NOT NULL,synthetic INTEGER NOT NULL CHECK(synthetic IN (0,1)),
      provider_response_id TEXT,model TEXT NOT NULL,result_json TEXT NOT NULL,created_at TEXT NOT NULL,actor TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS assistant_suggestions_source ON assistant_suggestions(source_id,created_at DESC)',
    `CREATE TRIGGER IF NOT EXISTS no_assistant_suggestions_update BEFORE UPDATE ON assistant_suggestions BEGIN SELECT RAISE(ABORT,'KI-Prüfvorschläge sind unveränderlich'); END`,
    `CREATE TRIGGER IF NOT EXISTS no_assistant_suggestions_delete BEFORE DELETE ON assistant_suggestions BEGIN SELECT RAISE(ABORT,'KI-Prüfvorschläge werden nicht gelöscht'); END`
  ].map(sql=>env.DB.prepare(sql)));
  const columns=new Set(((await env.DB.prepare("SELECT name FROM pragma_table_info('assistant_settings')").all()).results??[]).map(row=>row.name));
  if(!columns.has('provider'))await env.DB.prepare("ALTER TABLE assistant_settings ADD COLUMN provider TEXT NOT NULL DEFAULT 'openai'").run();
  if(!columns.has('base_url'))await env.DB.prepare('ALTER TABLE assistant_settings ADD COLUMN base_url TEXT').run();
  for(const name of ['fast_model','vision_model','live_voice'])if(!columns.has(name))await env.DB.prepare('ALTER TABLE assistant_settings ADD COLUMN '+name+' TEXT').run();
  await migrateGeminiKey(env);
}
export async function migrateGeminiKey(env){
  const previous=await env.DB.prepare('SELECT * FROM assistant_settings WHERE id=1').first();
  if(previous?.provider==='gemini'&&previous.api_key){
    if(previous.model!==GEMINI_FLASH||previous.fast_model||previous.vision_model)
      await env.DB.prepare("UPDATE assistant_settings SET model=?,fast_model=NULL,vision_model=NULL,updated_at=? WHERE id=1 AND provider='gemini' AND updated_at=?")
        .bind(GEMINI_FLASH,new Date().toISOString(),previous.updated_at).run();
    return;
  }
  const key=String(env.GEMINI_API_KEY??'').trim();
  if(!key)return;
  // Do not repurpose the old provider's encrypted credential. Keep it for a rollback.
  if(previous?.api_key)await env.DB.prepare(`CREATE TABLE IF NOT EXISTS assistant_legacy_credentials(
    provider TEXT PRIMARY KEY, encrypted_key TEXT NOT NULL)`).run();
  if(previous?.api_key)await env.DB.prepare('INSERT OR IGNORE INTO assistant_legacy_credentials VALUES(?,?)').bind(previous.provider,previous.api_key).run();
  const apiKey=await protect(env,key),now=new Date().toISOString();
  await env.DB.prepare(`INSERT INTO assistant_settings(id,api_key,model,data_approved,updated_at,provider)
    VALUES(1,?,?,1,?,'gemini') ON CONFLICT(id) DO UPDATE SET api_key=excluded.api_key,model=excluded.model,
    provider='gemini',verified_at=NULL,last_error=NULL,base_url=NULL,fast_model=NULL,vision_model=NULL,live_voice=NULL,updated_at=excluded.updated_at
    WHERE assistant_settings.provider!='gemini' OR assistant_settings.api_key=''`).bind(apiKey,GEMINI_FLASH,now).run();
}
export async function verifyManagedGemini(env){
  if(!env.GEMINI_API_KEY)return;
  const row=await env.DB.prepare("SELECT 1 FROM assistant_settings WHERE id=1 AND provider='gemini' AND data_approved=1 AND verified_at IS NULL AND last_error IS NULL").first();
  if(row)await checkAssistant(env).catch(()=>{});
}
async function bodyJSON(request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<=100000,'Anfrage zu groß.',413);
  try{const value=JSON.parse(raw);need(value&&typeof value==='object'&&!Array.isArray(value),'Ungültige Eingabe.');return value;}
  catch(error){if(error instanceof AppError)throw error;throw new AppError('Ungültige Eingabe.',400);}
}
function publicSettings(row,env){
  const fixture=Boolean(env.ASSISTANT_ADAPTERS),provider=fixture&&row?.provider?row.provider:'gemini';
  const configured=Boolean(row?.api_key&&(fixture||row.provider==='gemini'));
  return {providers:fixture?assistantProviderChoices():[{id:'gemini',label:'Google Gemini',models:[GEMINI_FLASH]}],
    provider,baseUrl:fixture&&provider==='compatible'?row.base_url:'',configured,model:fixture?row?.model??GEMINI_FLASH:GEMINI_FLASH,
    fastModel:fixture?row?.fast_model??'':'',visionModel:fixture?row?.vision_model??'':'',
    liveVoice:provider===row?.provider?row.live_voice??'':'',liveVoices:voiceOptions(provider),dataApproved:row?.data_approved===1,
    verifiedAt:configured?row.verified_at:null,lastError:configured?row.last_error:null,updatedAt:row?.updated_at??null};
}
export async function assistantCredentials(env,lane='default'){const row=await env.DB.prepare('SELECT * FROM assistant_settings WHERE id=1').first();need(row?.api_key,'KI-Verbindung ist noch nicht eingerichtet.',409);need(row.provider==='gemini'||env.ASSISTANT_ADAPTERS,'Gemini-Schlüssel in KI & Mira hinterlegen.',409);let apiKey;try{apiKey=await unprotect(env,row.api_key);}catch{throw new AppError('KI-Schlüssel kann nicht entschlüsselt werden. Bitte erneut geschützt speichern.',503);}need(apiKey,'KI-Schlüssel fehlt.',409);const target=providerTarget({provider:row.provider||'openai',baseUrl:row.provider==='compatible'?row.base_url:''},row);return {row,apiKey,config:{apiKey,model:target.provider==='gemini'?GEMINI_FLASH:(lane==='fast'?row.fast_model:lane==='vision'?row.vision_model:null)||row.model,provider:target.provider,base:target.base,mode:target.mode,voice:row.live_voice??null}};}
function suggestionView(row){return {id:row.id,kind:row.kind,sourceId:row.source_id,sourceHash:row.source_hash,synthetic:row.synthetic===1,providerResponseId:row.provider_response_id,model:row.model,result:JSON.parse(row.result_json),createdAt:row.created_at,actor:row.actor};}
async function saveSettings(env,input){
  const old=await env.DB.prepare('SELECT * FROM assistant_settings WHERE id=1').first();
  if(!env.ASSISTANT_ADAPTERS)input={apiKey:input.apiKey,dataApproved:input.dataApproved,liveVoice:input.liveVoice,provider:'gemini',model:GEMINI_FLASH,fastModel:'',visionModel:''};
  const model=text(input.model||old?.model||'gpt-6-astra',100),rawKey=text(input.apiKey,500),target=providerTarget(input,old);
  need(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(model),'Modellname ist ungültig.');
  const apiKey=rawKey?await protect(env,rawKey):(old?.provider===target.provider||env.ASSISTANT_ADAPTERS?old?.api_key??'':'');need(apiKey,'KI-Schlüssel fehlt.',400);
  const sameProvider=old?.provider===target.provider&&(old.base_url??'')===(target.stored??'');
  function routed(field,previous){
    if(input[field]===undefined)return sameProvider?previous??null:null;
    need(typeof input[field]==='string','Modellname muss Text sein.');
    const value=input[field].trim();
    need(!value||/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(value),'Zusätzliches Modell ist ungültig.');
    return value||null;
  }
  const fast=routed('fastModel',old?.fast_model),vision=routed('visionModel',old?.vision_model);
  const voice=input.liveVoice===undefined?(sameProvider?old?.live_voice??null:null):input.liveVoice||null;
  need(voice===null||typeof voice==='string'&&voiceOptions(target.provider).includes(voice),'Stimme ist für diesen Anbieter nicht verfügbar.');
  const changed=!old||!sameProvider||old.model!==model||(old.fast_model??null)!==fast||(old.vision_model??null)!==vision||Boolean(rawKey),at=new Date().toISOString();
  await env.DB.prepare(`INSERT INTO assistant_settings(id,api_key,model,data_approved,verified_at,last_error,updated_at,provider,base_url,fast_model,vision_model,live_voice)
    VALUES(1,?,?,?,?,NULL,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET api_key=excluded.api_key,model=excluded.model,data_approved=excluded.data_approved,
    verified_at=excluded.verified_at,last_error=NULL,updated_at=excluded.updated_at,provider=excluded.provider,base_url=excluded.base_url,
    fast_model=excluded.fast_model,vision_model=excluded.vision_model,live_voice=excluded.live_voice`)
    .bind(apiKey,model,(input.dataApproved??(old?old.data_approved===1:true))===true?1:0,changed?null:old.verified_at,at,target.provider,target.stored,fast,vision,voice).run();
  return {ok:true,message:'KI-Verbindung geschützt gespeichert. Bitte Verbindung prüfen, bevor Inhalte analysiert werden.'};
}
export async function checkAssistant(env,{diagnostic=false}={}){
  const {row,config}=await assistantCredentials(env),at=new Date().toISOString();let error=null;
  try{
    const models=[...new Set([row.model,row.fast_model,row.vision_model].filter(Boolean))];
    if(env.ASSISTANT_ADAPTERS?.check)for(const model of models)await env.ASSISTANT_ADAPTERS.check({...config,model});
    else if(config.provider==='gemini'){
      const result=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+GEMINI_FLASH,{
        headers:{'x-goog-api-key':config.apiKey},redirect:'error',signal:AbortSignal.timeout(10000)});
      need(result.ok,'Gemini-Verbindung fehlgeschlagen: HTTP '+result.status,502);
      await result.body?.cancel();
    }else{
      const paths=config.mode==='responses'?models.map(model=>'/models/'+encodeURIComponent(model)):['/models'];
      for(const path of paths){
        const result=await fetch(config.base+path,{headers:{Authorization:'Bearer '+config.apiKey},redirect:'manual',signal:AbortSignal.timeout(10000)});
        need(![301,302,303,307,308].includes(result.status),'Weiterleitung der KI-Adresse ist nicht erlaubt.',502);
        need(result.ok,'KI-Verbindung fehlgeschlagen: HTTP '+result.status,502);
        if(config.mode!=='responses'&&(row.fast_model||row.vision_model)){
          const catalog=await result.json(),available=new Set(Array.isArray(catalog?.data)?catalog.data.map(item=>item?.id):[]);
          need(models.every(model=>available.has(model)),'Mindestens ein eingestelltes Modell fehlt im Anbieterkatalog.',409);
        }else void result.body?.cancel().catch(()=>{});
      }
    }
  }catch(cause){error=cause instanceof AppError?cause.message:'KI-Dienst ist nicht erreichbar. Die Verbindung wurde nicht bestätigt.';}
  if(!diagnostic){
    const checked=await env.DB.prepare('UPDATE assistant_settings SET verified_at=?,last_error=?,updated_at=? WHERE id=1 AND updated_at=?')
      .bind(error?null:at,error,at,row.updated_at).run();
    need(checked.meta.changes>0,'Die KI-Einstellungen wurden während der Prüfung geändert. Bitte erneut prüfen.',409);
  }
  need(!error,error,502);
  return {ok:true,message:'KI-Modell erfolgreich lesend geprüft. Es wurden keine Inhalte zur Analyse übertragen.'};
}
function validateResult(kind,value){
  need(value&&typeof value==='object'&&!Array.isArray(value),'KI-Antwort hat kein gültiges Ergebnis.',502);
  if(kind==='receipt'){
    need(CATEGORIES.includes(value.category)&&PAYMENT_PATHS.includes(value.paymentPath),'KI-Kategorie oder Zahlungsweg ist ungültig.',502);
    need(value.amountMinor===null||(Number.isSafeInteger(value.amountMinor)&&value.amountMinor>=0&&value.amountMinor<=1000000000),'KI-Betrag ist ungültig.',502);
    need(value.documentDate===null||(/^\d{4}-\d{2}-\d{2}$/.test(value.documentDate)&&!Number.isNaN(Date.parse(value.documentDate+'T00:00:00Z'))),'KI-Datum ist ungültig.',502);
    need(Number.isFinite(value.confidence)&&value.confidence>=0&&value.confidence<=1,'KI-Konfidenz ist ungültig.',502);
    return {category:value.category,paymentPath:value.paymentPath,amountMinor:value.amountMinor,documentDate:value.documentDate,partner:text(value.partner,180),note:text(value.note,1000),confidence:value.confidence,warnings:Array.isArray(value.warnings)?value.warnings.slice(0,12).map(item=>text(item,500)):[]};
  }
  if(kind==='text'){
    need(typeof value.correctedText==='string'&&value.correctedText.trim(),'KI-Antwort enthält keinen korrigierten Text.',502);
    return {correctedText:text(value.correctedText,20000),changes:Array.isArray(value.changes)?value.changes.slice(0,30).map(item=>text(item,500)):[],note:text(value.note,1000)};
  }
  return {conditionSummary:text(value.conditionSummary,5000),findings:Array.isArray(value.findings)?value.findings.slice(0,30).map(item=>({area:text(item?.area,180),observation:text(item?.observation,1500),severity:['keine','leicht','mittel','stark','unklar'].includes(item?.severity)?item.severity:'unklar',calculationHint:text(item?.calculationHint,1000)})):[],uncertainties:Array.isArray(value.uncertainties)?value.uncertainties.slice(0,20).map(item=>text(item,1000)):[],calculationNote:text(value.calculationNote,2000)};
}
function outputJSON(data){
  need(data?.status==='completed','KI-Analyse ist unvollständig oder wurde abgelehnt.',502);
  const refusal=data.output?.flatMap(item=>item?.content??[]).find(item=>item?.type==='refusal');need(!refusal,'KI-Analyse wurde vom Anbieter abgelehnt.',502);
  const raw=data.output?.flatMap(item=>item?.content??[]).filter(item=>item?.type==='output_text').map(item=>item.text).join('');need(raw&&raw.length<=200000,'KI-Antwort enthält kein lesbares Ergebnis.',502);
  try{return JSON.parse(raw);}catch{throw new AppError('KI-Antwort ist kein gültiges JSON.',502);}
}
async function sourceForAnalysis(env,input,synthetic){
  if(input.kind==='text'){
    const original=text(input.text,20000);need(original,'Text zur Korrektur fehlt.');return {sourceId:'text',sourceHash:hash(original),content:[{type:'input_text',text:original}]};
  }
  need(UUID.test(input.sourceId??''),'Quelle für die Analyse nicht gefunden.',404);
  if(input.kind==='receipt'){
    const row=await env.DB.prepare('SELECT * FROM accounting_documents WHERE id=?').bind(input.sourceId).first();need(row&&row.synthetic===synthetic,'Beleg nicht gefunden.',404);
    const file=await env.BUCKET.get(row.id);need(file&&hash(file.body)===row.sha256,'Beleg fehlt oder die Integritätsprüfung ist fehlgeschlagen.',503);
    const data='data:'+row.mime+';base64,'+Buffer.from(file.body).toString('base64');
    return {sourceId:row.id,sourceHash:row.sha256,content:[row.mime==='application/pdf'?{type:'input_file',filename:text(row.filename,180),file_data:data,detail:'high'}:{type:'input_image',image_url:data,detail:'high'}]};
  }
  const row=await env.DB.prepare("SELECT * FROM assets WHERE id=? AND kind IN ('booking','photo')").bind(input.sourceId).first();need(row&&['image/jpeg','image/png','image/webp'].includes(row.mime),'Fahrzeugfoto nicht gefunden oder Dateityp nicht unterstützt.',404);
  const order=await getOrder(env,row.order_id);need(order.synthetic===Boolean(synthetic),'Fahrzeugfoto gehört nicht zu diesem Bereich.',404);assertRecordOperation(order,'assistant');
  const file=await env.BUCKET.get(row.id);need(file&&hash(file.body)===row.hash,'Fahrzeugfoto fehlt oder die Integritätsprüfung ist fehlgeschlagen.',503);
  return {sourceId:row.id,sourceHash:row.hash,content:[{type:'input_image',image_url:'data:'+row.mime+';base64,'+Buffer.from(file.body).toString('base64'),detail:'high'}]};
}
async function analyze(env,input,synthetic){
  need(['receipt','text','vehicle'].includes(input.kind),'Unbekannte Analyseart.');need(input.confirmed===true,'Bitte die Übertragung an den KI-Anbieter ausdrücklich bestätigen.');need(UUID.test(input.requestId??''),'Analyse-ID fehlt oder ist ungültig.');
  const {row,config}=await assistantCredentials(env,input.kind==='text'?'fast':'vision');need(row.data_approved===1,'Bitte zuerst die Übertragung von Inhalten an den KI-Anbieter in den KI-Einstellungen freigeben.',409);need(row.verified_at,'KI-Verbindung zuerst erfolgreich prüfen.',409);
  const source=await sourceForAnalysis(env,input,synthetic?1:0),requestHash=hash(JSON.stringify({kind:input.kind,sourceId:source.sourceId,sourceHash:source.sourceHash}));
  const previous=await env.DB.prepare('SELECT * FROM assistant_suggestions WHERE request_id=?').bind(input.requestId).first();if(previous){need(previous.request_hash===requestHash,'Diese Analyse-ID wurde bereits für andere Inhalte verwendet.',409);return {ok:true,duplicate:true,suggestion:suggestionView(previous)};}
  need(!synthetic||env.ASSISTANT_ADAPTERS?.analyze,'Im Testbereich werden keine echten Inhalte an einen KI-Anbieter übertragen.',409);
  if(input.kind!=='text'){
    const cached=await env.DB.prepare('SELECT * FROM assistant_suggestions WHERE kind=? AND source_id=? AND source_hash=? AND synthetic=? ORDER BY created_at DESC LIMIT 1')
      .bind(input.kind,source.sourceId,source.sourceHash,synthetic?1:0).first();
    if(cached)return {ok:true,duplicate:true,suggestion:suggestionView(cached)};
  }
  const payload={model:config.model,store:false,input:[{role:'user',content:[...source.content,{type:'input_text',text:prompts[input.kind]}]}],text:{format:{type:'json_schema',name:'white_gloss_'+input.kind+'_review',strict:true,schema:schemas[input.kind]}},max_output_tokens:3000};
  let data;if(env.ASSISTANT_ADAPTERS?.analyze)data=await env.ASSISTANT_ADAPTERS.analyze(config,payload);else data=await completeAssistant({...env,ASSISTANT_ADAPTERS:null},config,payload);
  const result=validateResult(input.kind,outputJSON(data)),id=randomUUID(),at=new Date().toISOString();
  await env.DB.prepare('INSERT INTO assistant_suggestions(id,request_id,request_hash,kind,source_id,source_hash,synthetic,provider_response_id,model,result_json,created_at,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id,input.requestId,requestHash,input.kind,source.sourceId,source.sourceHash,synthetic?1:0,text(data.id,180)||null,text(data.model||config.model,100),JSON.stringify(result),at,'owner').run();
  return {ok:true,suggestion:suggestionView(await env.DB.prepare('SELECT * FROM assistant_suggestions WHERE id=?').bind(id).first())};
}
export async function reviewNewPhotos(env){
  const settings=await env.DB.prepare("SELECT updated_at FROM assistant_settings WHERE id=1 AND provider='gemini' AND data_approved=1 AND verified_at IS NOT NULL").first();
  if(!settings)return 0;
  const rows=(await env.DB.prepare(`SELECT a.id,a.order_id FROM assets a JOIN orders o ON o.id=a.order_id
    WHERE o.synthetic=0 AND o.status!='Preise prüfen' AND json_extract(o.data,'$.trash.deletedAt') IS NULL
    AND a.created_at>=? AND a.kind IN ('booking','photo') AND a.mime IN ('image/jpeg','image/webp','image/png')
    AND NOT EXISTS(SELECT 1 FROM assistant_suggestions s WHERE s.kind='vehicle' AND s.source_id=a.id AND s.source_hash=a.hash)
    ORDER BY a.created_at,a.id LIMIT 4`).bind(settings.updated_at).all()).results;
  let reviewed=0;
  for(const row of rows){
    if(recordOperationIssue(await getOrder(env,row.order_id),'assistant'))continue;
    await analyze(env,{kind:'vehicle',confirmed:true,sourceId:row.id,requestId:randomUUID()},false);
    reviewed++;
  }
  return reviewed;
}
export async function handleAssistant(env,request,isOwner){
  const url=new URL(request.url),path=url.pathname;if(path!==ROOT&&!path.startsWith(ROOT+'/'))return null;need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  if(request.method==='GET'&&path===ROOT){const source=text(url.searchParams.get('source'),100),synthetic=url.searchParams.get('test')==='true'?1:0,settings=await env.DB.prepare('SELECT * FROM assistant_settings WHERE id=1').first();const rows=source?(await env.DB.prepare('SELECT * FROM assistant_suggestions WHERE source_id=? AND synthetic=? ORDER BY created_at DESC LIMIT 20').bind(source,synthetic).all()).results:(await env.DB.prepare('SELECT * FROM assistant_suggestions WHERE synthetic=? ORDER BY created_at DESC LIMIT 50').bind(synthetic).all()).results;return response({settings:publicSettings(settings,env),suggestions:rows.map(suggestionView)});}
  if(request.method==='POST'&&path===ROOT+'/settings')return response(await saveSettings(env,await bodyJSON(request)));
  if(request.method==='POST'&&path===ROOT+'/check'){await bodyJSON(request);return response(await checkAssistant(env));}
  if(request.method==='POST'&&path===ROOT+'/rewrite')return response(await rewriteText(env,await bodyJSON(request),url.searchParams.get('test')==='true'));
  if(request.method==='POST'&&path===ROOT+'/analyze')return response(await analyze(env,await bodyJSON(request),url.searchParams.get('test')==='true'));
  return response({error:'Funktion nicht gefunden.'},404);
}
