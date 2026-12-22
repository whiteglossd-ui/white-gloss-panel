import {createHash,randomUUID} from 'node:crypto';
import {AppError,need} from '../src/domain.mjs';
import {servePrivateFile,serveCleanImage} from './private-file.mjs';

const LIMIT=100*1024*1024; // WhatsApp Cloud API document limit. Production streams directly to private storage.
const downloadType='application/octet-stream';
const documentExtensions={
  'text/plain':'txt','text/csv':'csv','application/zip':'zip',
  'application/msword':'doc','application/vnd.ms-excel':'xls','application/vnd.ms-powerpoint':'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx'
};
const pending=new WeakMap();
const formats={
  'image/jpeg':['jpg',b=>b[0]===255&&b[1]===216&&b[2]===255],
  'image/png':['png',b=>b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))],
  'image/webp':['webp',b=>b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'],
  'image/gif':['gif',b=>/^GIF8[79]a/.test(b.toString('ascii',0,6))],
  'application/pdf':['pdf',b=>b.toString('ascii',0,5)==='%PDF-'],
  'audio/ogg':['ogg',b=>b.toString('ascii',0,4)==='OggS'],
  'audio/amr':['amr',b=>b.toString('ascii',0,6)==='#!AMR\n'],
  'audio/aac':['aac',b=>b.toString('ascii',0,4)==='ADIF'||b[0]===255&&(b[1]&0xf6)===0xf0],
  'audio/mpeg':['mp3',b=>b.toString('ascii',0,3)==='ID3'||b[0]===255&&(b[1]&0xe0)===0xe0],
  'audio/mp4':['m4a',b=>b.toString('ascii',4,8)==='ftyp'],
  'video/mp4':['mp4',b=>b.toString('ascii',4,8)==='ftyp'],
  'video/3gpp':['3gp',b=>b.toString('ascii',4,8)==='ftyp'],
  'video/webm':['webm',b=>b.subarray(0,4).equals(Buffer.from('1a45dfa3','hex'))]
};
const normalize=value=>String(value??'').split(';')[0].trim().toLowerCase();
function confirmedType(first,second){
  const expected=normalize(first),received=normalize(second);
  if(!expected||expected===downloadType)return received||downloadType;
  need(!received||received===downloadType||expected===received,'WhatsApp-Dateityp wurde nicht bestätigt.',415);
  return expected;
}

export async function storedWhatsAppMedia(env,messageId){
  return env.DB.prepare(`SELECT asset_id AS id,mime,size,sha256 FROM whatsapp_attachment_files WHERE message_id=?
    UNION ALL SELECT d.id,d.mime,d.size,d.sha256 FROM whatsapp_document_imports i JOIN whatsapp_messages w ON w.id=i.message_id JOIN accounting_documents d ON d.id=i.document_id AND d.synthetic=w.synthetic WHERE i.message_id=? AND i.state='imported'
    UNION ALL SELECT a.id,a.mime,a.size,a.hash FROM whatsapp_media_assignments m JOIN whatsapp_messages w ON w.id=m.message_id JOIN orders o ON o.id=m.order_id AND o.synthetic=w.synthetic JOIN assets a ON a.id=m.asset_id AND a.order_id=o.id WHERE m.message_id=? LIMIT 1`)
    .bind(messageId,messageId,messageId).first();
}

async function mediaSource(env,message,config,maxBytes){
  const adapter=(message.message_type==='document'&&env.WHATSAPP_ADAPTERS?.downloadDocument)||env.WHATSAPP_ADAPTERS?.downloadMedia;
  if(adapter){
    const file=await adapter(config,message.media_id);
    need(file?.bytes instanceof Uint8Array,'WhatsApp-Datei konnte nicht gelesen werden.',502);
    return {chunks:[file.bytes],mime:file.mime,checksum:file.sha256};
  }
  need(!message.synthetic,'Im Testbereich ist kein WhatsApp-Testanhang hinterlegt.',404);
  need(/^[a-zA-Z0-9_-]{1,180}$/.test(message.media_id),'WhatsApp-Medien-ID ist ungültig.',422);
  const headers={Authorization:'Bearer '+config.accessToken};
  const metadataResponse=await fetch(`https://graph.facebook.com/${config.graphVersion}/${message.media_id}`,{headers,redirect:'manual',signal:AbortSignal.timeout(15000)});
  need(metadataResponse.ok,'WhatsApp stellt den Anhang nicht mehr bereit oder der Zugang ist abgelaufen.',502);
  const metadata=await metadataResponse.json();
  need(metadata?.id===message.media_id,'WhatsApp-Mediendaten passen nicht zur Nachricht.',502);
  let url;
  try{url=new URL(metadata.url);}catch{throw new AppError('WhatsApp-Medienadresse ist ungültig.',502);}
  need(url.origin==='https://lookaside.fbsbx.com'&&!url.username&&!url.password,'WhatsApp-Medienadresse ist ungültig.',502);
  need(!metadata.file_size||Number(metadata.file_size)<=maxBytes,'WhatsApp-Datei überschreitet das Größenlimit.',413);
  const response=await fetch(url,{headers,redirect:'manual',signal:AbortSignal.timeout(90000)});
  need(response.ok&&response.body,'WhatsApp-Datei ist beim Anbieter nicht verfügbar.',502);
  const mime=confirmedType(metadata.mime_type,response.headers.get('content-type'));
  need(Number(response.headers.get('content-length'))<=maxBytes,'WhatsApp-Datei überschreitet das Größenlimit.',413);
  return {chunks:response.body,mime,checksum:metadata.sha256};
}

async function storeOriginal(env,message,loadConfig,maxBytes){
  const config=await loadConfig();
  need(config.phoneNumberId===message.phone_number_id,'Der Anhang gehört zu einer anderen WhatsApp-Verbindung.',409);
  const source=await mediaSource(env,message,config,maxBytes);
  const type=confirmedType(message.media_mime,source.mime),inline=Object.hasOwn(formats,type);
  const id=randomUUID(),mime=inline||Object.hasOwn(documentExtensions,type)?type:downloadType,hash=createHash('sha256');
  let size=0,head=Buffer.alloc(0),sha256='';
  async function* validated(){
    for await(const chunk of source.chunks){
      size+=chunk.byteLength;
      need(size<=maxBytes,'WhatsApp-Datei überschreitet das Größenlimit.',413);
      if(head.length<16)head=Buffer.concat([head,chunk.subarray(0,16-head.length)]);
      hash.update(chunk);
      yield chunk;
    }
    need(size>0,'WhatsApp-Datei ist leer.',422);
    need(!inline||formats[type][1](head),'WhatsApp-Datei passt nicht zum angekündigten Format.',415);
    sha256=hash.digest('hex');
    const checksums=[sha256,Buffer.from(sha256,'hex').toString('base64')];
    for(const expected of [message.media_sha256,source.checksum])need(!expected||checksums.includes(expected),'Prüfsumme des WhatsApp-Anhangs stimmt nicht.',422);
  }
  const options={httpMetadata:{contentType:mime}};
  if(env.BUCKET.putStream)await env.BUCKET.putStream(id,validated(),options);
  else{
    const chunks=[];
    for await(const chunk of validated())chunks.push(chunk);
    await env.BUCKET.put(id,Buffer.concat(chunks),options);
  }
  try{
    const current=await loadConfig();
    need(current.phoneNumberId===config.phoneNumberId&&current.accessToken===config.accessToken,'WhatsApp-Verbindung wurde während des Abrufs geändert.',409);
    const insert=await env.DB.prepare('INSERT OR IGNORE INTO whatsapp_attachment_files(message_id,asset_id,mime,size,sha256) VALUES(?,?,?,?,?)')
      .bind(message.id,id,mime,size,sha256).run();
    if(insert.meta.changes)return {id,mime,size,sha256};
  }catch(error){await env.BUCKET.delete(id);throw error;}
  // Another process stored this immutable original while it was downloading.
  await env.BUCKET.delete(id);
  return storedWhatsAppMedia(env,message.id);
}

async function resolveFile(env,messageId,synthetic,loadConfig,maxBytes){
  need(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=LIMIT,'Ungültiges Größenlimit für den WhatsApp-Anhang.');
  const message=await env.DB.prepare('SELECT * FROM whatsapp_messages WHERE id=? AND synthetic=?').bind(messageId,Number(synthetic)).first();
  need(message?.media_id&&['image','sticker','audio','video','document'].includes(message.message_type),'WhatsApp-Anhang nicht gefunden.',404);
  let file=await storedWhatsAppMedia(env,message.id);
  if(!file){
    let downloads=pending.get(env);
    if(!downloads){downloads=new Map();pending.set(env,downloads);}
    const key=message.id+':'+maxBytes;
    if(!downloads.has(key)){
      downloads.set(key,storeOriginal(env,message,loadConfig,maxBytes).finally(()=>downloads.delete(key)));
    }
    file=await downloads.get(key);
  }
  need(file.size<=maxBytes,'WhatsApp-Datei überschreitet das Größenlimit.',413);
  return {file,message};
}

export async function readStoredWhatsAppOriginal(env,messageId,synthetic,loadConfig,maxBytes){
  const {file}=await resolveFile(env,messageId,synthetic,loadConfig,maxBytes);
  const object=await env.BUCKET.get(file.id);
  need(object?.body&&object.body.byteLength===file.size,'WhatsApp-Datei ist nicht verfügbar.',404);
  need(file.sha256===createHash('sha256').update(object.body).digest('hex'),'Die Prüfsumme des gespeicherten WhatsApp-Anhangs stimmt nicht.',503);
  return {bytes:object.body,mime:file.mime};
}
// Keep new attachments before the provider's retention period ends, even when
// nobody opens the conversation. Archive originals independently of bookkeeping.
export async function retainWhatsAppMedia(env,phoneNumberId,loadConfig){
  const now=Date.now(),cutoff=new Date(now-30*86400000).toISOString();
  const {results}=await env.DB.prepare(`SELECT m.id FROM whatsapp_messages m
    LEFT JOIN whatsapp_attachment_attempts t ON t.message_id=m.id
    WHERE m.synthetic=0 AND m.phone_number_id=? AND m.sent_at>=? AND m.media_id IS NOT NULL
      AND m.message_type IN ('image','document','audio','sticker','video') AND COALESCE(t.next_attempt,0)<=? AND COALESCE(t.attempts,0)<3
      AND NOT EXISTS(SELECT 1 FROM whatsapp_attachment_files f WHERE f.message_id=m.id)
      AND NOT EXISTS(SELECT 1 FROM whatsapp_document_imports i WHERE i.message_id=m.id AND i.state='imported')
      AND NOT EXISTS(SELECT 1 FROM whatsapp_media_assignments a WHERE a.message_id=m.id)
    ORDER BY COALESCE(t.attempts,0),m.sent_at,m.id LIMIT 2`).bind(phoneNumberId,cutoff,now).all();
  for(const message of results){
    const claim=await env.DB.prepare(`INSERT INTO whatsapp_attachment_attempts(message_id,attempts,next_attempt) VALUES(?,1,?)
      ON CONFLICT(message_id) DO UPDATE SET attempts=attempts+1,next_attempt=excluded.next_attempt
      WHERE attempts<3 AND next_attempt<=?`).bind(message.id,now+3600000,now).run();
    if(!claim.meta.changes)continue;
    try{await resolveFile(env,message.id,false,loadConfig,LIMIT);}
    catch{continue;} // An unavailable original can still be requested from the conversation.
    await env.DB.prepare('DELETE FROM whatsapp_attachment_attempts WHERE message_id=?').bind(message.id).run();
  }
}
export async function serveWhatsAppMedia(env,request,messageId,synthetic,loadConfig){
  const {file,message}=await resolveFile(env,messageId,synthetic,loadConfig,LIMIT);
  const extension=Object.hasOwn(formats,file.mime)?formats[file.mime][0]:Object.hasOwn(documentExtensions,file.mime)?documentExtensions[file.mime]:'bin';
  const name=String(message.media_name||'WhatsApp-Anhang.'+extension).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
  const disposition=new URL(request.url).searchParams.get('download')==='1'||!Object.hasOwn(formats,file.mime)?'attachment':'inline';
  // B-5: Anzeige und Herunterladen ohne EXIF; das Original bleibt für die Buchhaltung (readStoredWhatsAppOriginal).
  return serveCleanImage(env.BUCKET,request,{...file,name},disposition);
}
