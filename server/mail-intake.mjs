// Confirmed, owner-only intake from an inbound mailbox record. No provider calls.
import {createHash,randomUUID} from 'node:crypto';
import {AppError,need,text} from '../src/domain.mjs';
import {emailKey} from '../src/customers.mjs';
import {createOrder} from '../src/worker.mjs';
import {validUpload} from './mailbox-center.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIME=new Set(['image/jpeg','image/png','image/webp']);
const MAX_PHOTOS=10,TOTAL_BYTES=30*1024*1024;
const hash=value=>createHash('sha256').update(value).digest('hex');
const intakeKey=(row,synthetic)=>hash(JSON.stringify([synthetic,row.from_address.toLowerCase(),row.message_id_hash||row.id]));
export async function mailIntakeSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS mail_intake_decisions(
    source_key TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES mail_messages(id),
    order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), request_hash TEXT NOT NULL, created_at TEXT NOT NULL)`).run();
}
async function existing(env,key){
  const row=await env.DB.prepare(`SELECT d.message_id,d.order_id,d.request_hash,o.wg,
    json_extract(o.data,'$.trash.deletedAt') AS deleted_at
    FROM mail_intake_decisions d JOIN orders o ON o.id=d.order_id WHERE d.source_key=?`).bind(key).first();
  return row?{...row,archived:Boolean(row.deleted_at)}:null;
}
export async function mailIntakeView(env,row,synthetic){
  if(row.direction!=='INBOUND'||!EMAIL.test(row.from_address)||row.from_address.length>180)return null;
  if(await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(row.account_id).first())return null;
  const found=await existing(env,intakeKey(row,synthetic));
  if(found)return {orderId:found.archived?null:found.order_id,wg:found.wg,archived:found.archived};
  return {orderId:null,wg:null,archived:false};
}
function wishDate(value){
  const date=text(value,25);
  if(!date)return '';
  const parsed=new Date(date+'T00:00:00Z');
  need(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===date,'Bitte ein gültiges Wunschdatum wählen.');
  return date;
}
export async function createMailIntake(env,input,synthetic){
  need(input.confirmed===true,'Bitte die unverbindliche Anfrage ausdrücklich bestätigen.');
  need(typeof input.messageId==='string'&&UUID.test(input.messageId),'E-Mail nicht gefunden.',404);
  const row=await env.DB.prepare("SELECT * FROM mail_messages WHERE id=? AND synthetic=? AND direction='INBOUND'").bind(input.messageId,synthetic).first();
  need(row&&EMAIL.test(row.from_address)&&row.from_address.length<=180,'Keine geeignete empfangene E-Mail gefunden.',404);
  need(!await env.DB.prepare('SELECT 1 FROM mailbox_automation_policy WHERE account_id=? AND private_mode=1').bind(row.account_id).first(),'Private Postfächer werden nicht in Aufträge übernommen.',403);
  const k=intakeKey(row,synthetic),source={name:text(input.name,180),vehicle:text(input.vehicle,180),plate:text(input.plate,40),
    desiredDate:wishDate(input.desiredDate),timeWindow:text(input.timeWindow,100),note:text(input.note,2000),
    email:synthetic?'mira-mail+'+hash(emailKey(row.from_address)).slice(0,16)+'@example.invalid':emailKey(row.from_address),
    reviewConsent:false,channel:'EMAIL',mailMessageId:row.id};
  if(synthetic)source.name=('TEST · '+source.name).slice(0,180);
  need(input.photoIds===undefined||Array.isArray(input.photoIds)&&input.photoIds.length<=MAX_PHOTOS&&input.photoIds.every(id=>typeof id==='string'&&UUID.test(id)),'Bitte höchstens zehn gültige Bildanhänge auswählen.');
  const photoIds=[...new Set(input.photoIds??[])].sort(),choice=input.customerId||null;
  need(!choice||typeof choice==='string'&&UUID.test(choice),'Kundenzuordnung ungültig.');
  const requestHash=hash(JSON.stringify([source,choice,photoIds]));
  function duplicate(result){
    if(result.message_id===row.id)need(result.request_hash===requestHash,'Diese E-Mail wurde bereits übernommen. Bitte den vorhandenen Vorgang öffnen.',409);
    return {ok:true,duplicate:true,orderId:result.archived?null:result.order_id,wg:result.wg,archived:result.archived};
  }
  const prior=await existing(env,k);if(prior)return duplicate(prior);
  // Never fuzzy-match sender names or link to a different customer via unconfirmed message contents.
  const matches=(await env.DB.prepare(`SELECT c.id, EXISTS (SELECT 1 FROM customer_orders l JOIN orders o ON o.id=l.order_id
    WHERE l.customer_id=c.id AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') IN ('blocked','anonymized')) AS restricted
    FROM customers c WHERE c.synthetic=? AND json_extract(c.data,'$.emailKey') IN (?,?) LIMIT 20`).bind(synthetic,source.email,emailKey(row.from_address)).all()).results;
  const selected=choice?matches.find(match=>match.id===choice):matches.length===1?matches[0]:null;
  need(!choice||selected,'Die ausgewählte Kundenakte passt nicht eindeutig zum gespeicherten Absender.',409);
  need(selected||matches.length<2,'Mehrere Kundenakten passen. Bitte einen vorhandenen Kunden ausdrücklich auswählen.',409);
  need(!selected?.restricted,'Diese Kundenakte ist für neue Vorgänge gesperrt.',409);

  const id=randomUUID(),at=new Date().toISOString(),staged=[];
  let total=0;
  try{
    for(const attachmentId of photoIds){
      const a=await env.DB.prepare(`SELECT a.* FROM mail_attachments a WHERE a.id=? AND a.message_id=?
        AND a.inline=0 AND a.document_id IS NULL
        AND (a.archived=1 OR EXISTS(SELECT 1 FROM mail_attachment_restorations r WHERE r.attachment_id=a.id))`).bind(attachmentId,row.id).first();
      need(a&&MIME.has(a.mime),'Mindestens ein Foto gehört nicht zu dieser E-Mail, ist nicht verfügbar oder ist ein Beleg.',409);
      total+=a.size;need(total<=TOTAL_BYTES,'Die ausgewählten Fotos dürfen zusammen höchstens 30 MB groß sein.',413);
      const file=await env.BUCKET.get(a.id);
      need(file,'Mindestens ein Foto ist nicht verfügbar. Kein Vorgang wurde angelegt.',503);
      const bytes=Buffer.from(file.body);
      need(bytes.length===a.size&&hash(bytes)===a.sha256&&await validUpload(bytes,a.mime),'Ein Foto ließ sich nicht verifizieren. Kein Vorgang wurde angelegt.',409);
      if(staged.some(s=>s.digest===a.sha256))continue;
      const assetId=randomUUID();await env.BUCKET.put(assetId,bytes,{httpMetadata:{contentType:a.mime}});
      staged.push({id:assetId,size:bytes.length,mime:a.mime,digest:a.sha256,name:('E-Mail · '+text(a.filename,180)).slice(0,250)});
    }
    const extra=[env.DB.prepare('INSERT INTO mail_intake_decisions VALUES(?,?,?,?,?)').bind(k,row.id,id,requestHash,at)];
    for(const a of staged)extra.push(
      env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(a.id,id,'booking',a.mime,a.digest,a.size,at),
      env.DB.prepare('INSERT INTO booking_photo_sources VALUES(?,?,?,?)').bind(id,hash('email:'+a.digest),a.id,a.name));
    const order=await createOrder(env,source,Boolean(synthetic),{id,customerId:selected?.id??null,action:'E-Mail-Anfrage manuell übernommen',extra});
    return {ok:true,orderId:order.id,wg:order.wg,photoCount:staged.length};
  }catch(error){
    const raced=await existing(env,k);
    if(raced?.order_id!==id)await Promise.allSettled(staged.map(a=>env.BUCKET.delete(a.id)));
    if(raced)return duplicate(raced);
    if(error instanceof AppError)throw error;
    throw new AppError('E-Mail-Anfrage konnte nicht übernommen werden. Bitte vor einem erneuten Versuch den Vorgang prüfen.',502);
  }
}
