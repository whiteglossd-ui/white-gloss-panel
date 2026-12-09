// Selected WhatsApp Business attachments become private, unreviewed receipt originals.
import {createHash,randomUUID} from 'node:crypto';
import {need,text} from '../src/domain.mjs';
import {readLimitedPhoto} from './booking-photos.mjs';
import {storedWhatsAppMedia} from './whatsapp-media.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX=12*1024*1024;
const MIME={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const errors={UNAVAILABLE:'Beleg konnte nicht abgerufen werden. Verbindung prüfen und erneut versuchen.',INVALID_FILE:'Datei ist ungültig, zu groß oder stimmt nicht mit dem WhatsApp-Nachweis überein.',CONNECTION_CHANGED:'WhatsApp-Verbindung wurde geändert. Aktuelle Verbindung prüfen.',SOURCE_DISABLED:'Automatischer Import für diesen Absender wurde ausgeschaltet.'};
export const whatsappDocumentView=row=>row?{state:row.state,documentId:row.document_id??null,attempts:row.attempts,updatedAt:row.updated_at,error:errors[row.error_code]??null}:null;
export async function whatsappDocumentSchema(env){
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS whatsapp_document_sources(synthetic INTEGER NOT NULL,phone_number_id TEXT NOT NULL,sender_phone TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),after_rowid INTEGER NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(synthetic,phone_number_id,sender_phone))`,
    `CREATE TABLE IF NOT EXISTS whatsapp_document_imports(message_id TEXT PRIMARY KEY REFERENCES whatsapp_messages(id),document_id TEXT UNIQUE REFERENCES accounting_documents(id),mode TEXT NOT NULL CHECK(mode IN ('manual','auto')),state TEXT NOT NULL CHECK(state IN ('pending','processing','failed','imported')),attempts INTEGER NOT NULL DEFAULT 0,attempt_token TEXT,lease_until INTEGER,error_code TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
    'CREATE INDEX IF NOT EXISTS whatsapp_document_queue ON whatsapp_document_imports(state,lease_until)',
    "CREATE TRIGGER IF NOT EXISTS no_imported_whatsapp_document_change BEFORE UPDATE ON whatsapp_document_imports WHEN OLD.state='imported' BEGIN SELECT RAISE(ABORT,'Importnachweis ist unveränderlich'); END",
    "CREATE TRIGGER IF NOT EXISTS no_whatsapp_document_delete BEFORE DELETE ON whatsapp_document_imports BEGIN SELECT RAISE(ABORT,'Importnachweise werden nicht gelöscht'); END"
  ].map(sql=>env.DB.prepare(sql)));
}
export function eligibleWhatsAppDocument(message){return Boolean(message?.media_id&&['image','document'].includes(message.message_type)&&Object.hasOwn(MIME,message.media_mime));}
export async function whatsappDocumentState(env,messageId){return whatsappDocumentView(await env.DB.prepare('SELECT * FROM whatsapp_document_imports WHERE message_id=?').bind(messageId).first());}
export async function whatsappDocumentSource(env,synthetic,phoneNumberId,senderPhone){
  const row=await env.DB.prepare('SELECT enabled,updated_at FROM whatsapp_document_sources WHERE synthetic=? AND phone_number_id=? AND sender_phone=?').bind(synthetic?1:0,phoneNumberId,senderPhone).first();
  return {enabled:row?.enabled===1,updatedAt:row?.updated_at??null};
}
export async function saveWhatsAppDocumentSource(env,input,synthetic,config){
  need(input.confirmed===true&&typeof input.enabled==='boolean','Bitte die Importregel ausdrücklich bestätigen.');
  const key=text(input.conversationKey,40);need(/^[0-9+]{6,30}$/.test(key),'Unterhaltung nicht gefunden.',404);
  const rows=(await env.DB.prepare('SELECT DISTINCT sender_phone FROM whatsapp_messages WHERE synthetic=? AND phone_number_id=? AND conversation_key=?').bind(synthetic?1:0,config.phoneNumberId,key).all()).results;
  need(rows.length===1,'Absender gehört nicht eindeutig zur aktuellen WhatsApp-Verbindung.',409);
  const at=new Date().toISOString();
  await env.DB.prepare(`INSERT INTO whatsapp_document_sources VALUES(?,?,?,?,(SELECT COALESCE(MAX(rowid),0) FROM whatsapp_messages),?) ON CONFLICT(synthetic,phone_number_id,sender_phone) DO UPDATE SET enabled=excluded.enabled,after_rowid=CASE WHEN whatsapp_document_sources.enabled=0 AND excluded.enabled=1 THEN excluded.after_rowid ELSE whatsapp_document_sources.after_rowid END,updated_at=excluded.updated_at`).bind(synthetic?1:0,config.phoneNumberId,rows[0].sender_phone,input.enabled?1:0,at).run();
  return {ok:true,enabled:input.enabled,message:input.enabled?'Künftige PDF- und Bildanhänge dieses Absenders werden intern als ungeprüfte Belege übernommen.':'Automatischer Belegimport für diesen Absender ausgeschaltet.'};
}
export async function queueAutomaticWhatsAppDocuments(env,config){
  const at=new Date().toISOString();
  const result=await env.DB.prepare(`INSERT OR IGNORE INTO whatsapp_document_imports(message_id,mode,state,created_at,updated_at)
    SELECT m.id,'auto','pending',?,? FROM whatsapp_messages m JOIN whatsapp_document_sources s ON s.synthetic=m.synthetic AND s.phone_number_id=m.phone_number_id AND s.sender_phone=m.sender_phone
    WHERE s.enabled=1 AND m.synthetic=0 AND m.phone_number_id=? AND m.rowid>s.after_rowid AND NOT EXISTS(SELECT 1 FROM whatsapp_document_imports j WHERE j.message_id=m.id) AND NOT EXISTS(SELECT 1 FROM whatsapp_media_assignments a WHERE a.message_id=m.id) AND m.reply_window_at IS NOT NULL AND m.media_id IS NOT NULL AND m.message_type IN ('image','document') AND m.media_mime IN ('application/pdf','image/jpeg','image/png','image/webp') ORDER BY m.rowid LIMIT 100`).bind(at,at,config.phoneNumberId).run();
  return result.meta.changes;
}
function fingerprint(config){return hash(JSON.stringify([config.phoneNumberId,config.graphVersion,config.accessToken]));}
async function download(env,message,config){
  const stored=await storedWhatsAppMedia(env,message.id);
  if(stored){
    need(stored.size<=MAX,'INVALID_FILE',413);
    const object=await env.BUCKET.get(stored.id);
    if(object)return {mime:stored.mime,bytes:object.body};
  }
  if(env.WHATSAPP_ADAPTERS?.downloadDocument)return env.WHATSAPP_ADAPTERS.downloadDocument(config,message.media_id);
  need(!message.synthetic,'Im Testbereich wird kein echtes WhatsApp-Dokument abgerufen.',409);
  const metadataResponse=await fetch(`https://graph.facebook.com/${config.graphVersion}/${encodeURIComponent(message.media_id)}`,{headers:{Authorization:'Bearer '+config.accessToken},redirect:'manual',signal:AbortSignal.timeout(15000)});
  need(metadataResponse.ok,'UNAVAILABLE',502);const metadata=await metadataResponse.json();need(metadata?.id===message.media_id,'INVALID_FILE',502);
  const url=new URL(metadata.url);need(url.protocol==='https:'&&url.hostname==='lookaside.fbsbx.com'&&!url.username&&!url.password&&(!url.port||url.port==='443'),'INVALID_FILE',502);
  need(!metadata.file_size||Number(metadata.file_size)<=MAX,'INVALID_FILE',413);
  const response=await fetch(url,{headers:{Authorization:'Bearer '+config.accessToken},redirect:'manual',signal:AbortSignal.timeout(30000)}),mime=response.headers.get('content-type')?.split(';')[0]?.trim();
  need(Object.hasOwn(MIME,mime)&&mime===message.media_mime&&(!metadata.mime_type||metadata.mime_type===mime),'INVALID_FILE',415);
  return {bytes:await readLimitedPhoto(response,MAX),mime,sha256:metadata.sha256};
}
function validatedFile(downloaded,message){
  const bytes=downloaded?.bytes,mime=downloaded?.mime;need(bytes instanceof Uint8Array&&bytes.byteLength>30&&bytes.byteLength<=MAX&&Object.hasOwn(MIME,mime)&&mime===message.media_mime,'INVALID_FILE',415);
  const buffer=Buffer.from(bytes),valid=mime==='application/pdf'?buffer.subarray(0,5).toString()==='%PDF-':mime==='image/jpeg'?buffer[0]===255&&buffer[1]===216&&buffer.at(-2)===255&&buffer.at(-1)===217:mime==='image/png'?buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP';
  need(valid,'INVALID_FILE',415);const digest=hash(buffer),accepted=[digest,Buffer.from(digest,'hex').toString('base64')];
  for(const expected of [message.media_sha256,downloaded.sha256])if(expected)need(accepted.includes(expected),'INVALID_FILE',415);
  return {bytes:buffer,mime,digest};
}
async function sourceStillEnabled(env,message,job){
  if(job.mode!=='auto')return true;
  return Boolean(await env.DB.prepare('SELECT 1 FROM whatsapp_document_sources s WHERE s.synthetic=? AND s.phone_number_id=? AND s.sender_phone=? AND s.enabled=1 AND ? > s.after_rowid').bind(message.synthetic,message.phone_number_id,message.sender_phone,message.source_rowid).first());
}
export async function processWhatsAppDocument(env,messageId,loadConfig){
  const now=Date.now(),attempt=randomUUID();
  const claim=await env.DB.prepare("UPDATE whatsapp_document_imports SET state='processing',attempts=attempts+1,attempt_token=?,lease_until=?,error_code=NULL,updated_at=? WHERE message_id=? AND (state='pending' OR (state='processing' AND lease_until<=?))").bind(attempt,now+300000,new Date(now).toISOString(),messageId,now).run();
  if(claim.meta.changes!==1)return whatsappDocumentState(env,messageId);
  let assetId;
  try{
    const message=await env.DB.prepare('SELECT rowid AS source_rowid,* FROM whatsapp_messages WHERE id=?').bind(messageId).first(),job=await env.DB.prepare('SELECT * FROM whatsapp_document_imports WHERE message_id=?').bind(messageId).first();
    need(eligibleWhatsAppDocument(message),'INVALID_FILE',415);const config=await loadConfig();need(message.phone_number_id===config.phoneNumberId,'CONNECTION_CHANGED',409);need(await sourceStillEnabled(env,message,job),'SOURCE_DISABLED',409);
    const file=validatedFile(await download(env,message,config),message);
    need(fingerprint(await loadConfig())===fingerprint(config),'CONNECTION_CHANGED',409);need(await sourceStillEnabled(env,message,job),'SOURCE_DISABLED',409);
    assetId=randomUUID();const at=new Date().toISOString(),name=text(message.media_name||'WhatsApp-Beleg.'+MIME[file.mime],180).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
    await env.BUCKET.put(assetId,file.bytes,{httpMetadata:{contentType:file.mime}});
    need(fingerprint(await loadConfig())===fingerprint(config),'CONNECTION_CHANGED',409);need(await sourceStillEnabled(env,message,job),'SOURCE_DISABLED',409);
    // All business records and the definitive import identity commit together.
    const results=await env.DB.batch([
      env.DB.prepare("INSERT INTO accounting_documents SELECT ?,?,?,?,?,?,?,'PANEL' FROM whatsapp_document_imports WHERE message_id=? AND state='processing' AND attempt_token=?").bind(assetId,message.synthetic,name,file.mime,file.digest,file.bytes.length,at,messageId,attempt),
      env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'whatsapp','RECEIVED',? FROM accounting_documents WHERE id=?").bind(at,JSON.stringify({source:'WHATSAPP',messageId,sha256:file.digest,size:file.bytes.length,mime:file.mime}),assetId),
      env.DB.prepare("INSERT INTO accounting_events(document_id,at,actor,action,payload) SELECT id,?,'whatsapp','ADVISOR_WITHHELD','{}' FROM accounting_documents WHERE id=?").bind(at,assetId),
      env.DB.prepare("UPDATE whatsapp_document_imports SET state='imported',document_id=?,attempt_token=NULL,lease_until=NULL,error_code=NULL,updated_at=? WHERE message_id=? AND state='processing' AND attempt_token=? AND EXISTS(SELECT 1 FROM accounting_documents WHERE id=?)").bind(assetId,at,messageId,attempt,assetId)
    ]);
    if(results[0].meta.changes!==1){await env.BUCKET.delete(assetId).catch(()=>{});return whatsappDocumentState(env,messageId);}
    assetId=null;
  }catch(error){
    if(assetId)await env.BUCKET.delete(assetId).catch(()=>{});
    const code=Object.hasOwn(errors,error.message)?error.message:'UNAVAILABLE';
    await env.DB.prepare("UPDATE whatsapp_document_imports SET state='failed',error_code=?,attempt_token=NULL,lease_until=NULL,updated_at=? WHERE message_id=? AND state='processing' AND attempt_token=?").bind(code,new Date().toISOString(),messageId,attempt).run();
  }
  return whatsappDocumentState(env,messageId);
}
export async function importWhatsAppDocument(env,input,synthetic,loadConfig){
  need(input.confirmed===true&&UUID.test(input.messageId??''),'Bitte die Belegübernahme ausdrücklich bestätigen.');
  const message=await env.DB.prepare('SELECT * FROM whatsapp_messages WHERE id=? AND synthetic=?').bind(input.messageId,synthetic?1:0).first();need(message,'Nachricht nicht gefunden.',404);need(eligibleWhatsAppDocument(message),'Nur PDF, JPEG, PNG oder WebP können als Beleg übernommen werden.',415);
  const config=await loadConfig();need(message.phone_number_id===config.phoneNumberId,'Die Nachricht gehört nicht zur aktuellen WhatsApp-Verbindung.',409);
  const at=new Date().toISOString();await env.DB.prepare("INSERT INTO whatsapp_document_imports(message_id,mode,state,created_at,updated_at) SELECT ?,'manual','pending',?,? WHERE NOT EXISTS(SELECT 1 FROM whatsapp_media_assignments WHERE message_id=?) ON CONFLICT(message_id) DO UPDATE SET mode='manual',state='pending',updated_at=excluded.updated_at WHERE whatsapp_document_imports.state='failed'").bind(message.id,at,at,message.id).run();
  need(!await env.DB.prepare('SELECT 1 FROM whatsapp_media_assignments WHERE message_id=?').bind(message.id).first(),'Anhang ist bereits einem Auftrag zugeordnet.',409);
  const result=await processWhatsAppDocument(env,message.id,loadConfig);return {ok:result?.state==='imported',import:result,message:result?.state==='imported'?'Beleg intern gespeichert. Bitte Inhalt und Zuordnung prüfen.':result?.error||'Import läuft bereits. Über Aktualisieren den gespeicherten Status prüfen.'};
}
export async function processWhatsAppDocumentQueue(env,loadConfig){
  const config=await loadConfig();await queueAutomaticWhatsAppDocuments(env,config);
  const rows=(await env.DB.prepare("SELECT j.message_id FROM whatsapp_document_imports j JOIN whatsapp_messages m ON m.id=j.message_id WHERE m.synthetic=0 AND (j.state='pending' OR (j.state='processing' AND j.lease_until<=?)) ORDER BY j.created_at LIMIT 5").bind(Date.now()).all()).results;
  const results=[];for(const row of rows)results.push(await processWhatsAppDocument(env,row.message_id,loadConfig));
  return {processed:results.length,imported:results.filter(r=>r?.state==='imported').length,failed:results.filter(r=>r?.state==='failed').length};
}
