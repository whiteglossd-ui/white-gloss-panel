import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {need,text} from '../src/domain.mjs';
import {visible} from './mcp-visibility.mjs';
import {McpError} from './mcp-auth.mjs';

const key='dotOrderHandoffConfiguration';
const ttl=10*60*1000;
const ticketPattern=/^[a-f0-9]{32}$/u;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const digest=value=>createHash('sha256').update(value).digest('hex');

export async function orderHandoffSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS dot_order_handoffs(
     hash TEXT PRIMARY KEY, owner TEXT NOT NULL, order_id TEXT NOT NULL, version INTEGER NOT NULL,
     expires INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('PENDING','SENT','FAILED','UNKNOWN'))
  )`).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS dot_order_handoffs_order ON dot_order_handoffs(order_id,expires)').run();
}
export async function orderHandoffSettings(env){
  const row=await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  return row?JSON.parse(row.value):null;
}
export async function enableOrderHandoffs(env,{senderId,recipient}){
  const to=typeof recipient==='string'?recipient.trim().toLowerCase():'';
  need(to.length<=180&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/u.test(to),'Genau ein Arbeits-Postfach als Empfänger erforderlich.');
  need(Number.isSafeInteger(senderId)&&senderId>0,'Ein verbundenes Absenderpostfach auswählen.');
  const sender=await env.DB.prepare('SELECT id,email,smtp_verified_at FROM mailbox_accounts WHERE id=?').bind(senderId).first();
  need(sender?.smtp_verified_at,'Absender ist noch nicht geprüft.',409);
  need(sender.email.trim().toLowerCase()!==to,'Absender und Zielpostfach müssen getrennt sein.',409);
  const config={senderId,senderEmail:sender.email.trim().toLowerCase(),recipient:to};
  await env.DB.batch([
    env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,JSON.stringify(config)),
    env.DB.prepare('DELETE FROM dot_order_handoffs')
  ]);
  return config;
}
export async function disableOrderHandoffs(env){
  await env.DB.batch([env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key),env.DB.prepare('DELETE FROM dot_order_handoffs')]);
}
export async function issueOrderHandoff(env,{orderId,version},send){
  const config=await orderHandoffSettings(env),owner=env.OWNER_EMAIL_SHA256;
  need(config&&owner,'Dot-Übergabe ist nicht aktiviert.',409);
  need(typeof orderId==='string'&&uuid.test(orderId)&&Number.isSafeInteger(version)&&version>=1,'Genau einen geöffneten Auftrag auswählen.');
  const token=randomBytes(16).toString('hex'),hash=digest(token),now=Date.now();
  await env.DB.prepare('DELETE FROM dot_order_handoffs WHERE expires<=?').bind(now).run();
  const order=await env.DB.prepare(`SELECT o.id FROM orders o WHERE o.id=? AND o.version=? AND ${visible}`).bind(orderId,version).first();
  need(order,'Vorgang fehlt, wurde geändert oder ist nicht zur Weitergabe freigegeben.',409);
  const locked=await env.DB.prepare(`INSERT INTO dot_order_handoffs(hash,owner,order_id,version,expires,state)
    SELECT ?,?,o.id,o.version,?,'PENDING' FROM orders o
    WHERE o.id=? AND o.version=? AND ${visible}
    AND NOT EXISTS(SELECT 1 FROM dot_order_handoffs h WHERE h.order_id=o.id AND h.expires>? AND h.state IN ('PENDING','SENT','UNKNOWN'))
    AND EXISTS(SELECT 1 FROM settings s WHERE s.key=? AND s.value=?)
    RETURNING hash`).bind(hash,owner,now+ttl,orderId,version,now,key,JSON.stringify(config)).first();
  need(locked,'Für diesen Vorgang wurde bereits eine Übergabe ausgelöst oder die Freigabe wurde geändert.',409);
  try{
    const sender=await env.DB.prepare('SELECT email,smtp_verified_at FROM mailbox_accounts WHERE id=?').bind(config.senderId).first();
    need(sender?.smtp_verified_at&&sender.email.trim().toLowerCase()===config.senderEmail,'Das Absenderpostfach muss neu bestätigt werden.',409);
    const sealed=await send({accountId:config.senderId,expectedSender:config.senderEmail,to:config.recipient,requestId:randomUUID(),
      subject:'White-Gloss · Dot-Auftrag · '+token,text:'Interne Dot-Benachrichtigung. Keine Kundendaten in dieser E-Mail.'});
    const state=sealed?.status==='SENT'?'SENT':'FAILED';
    await env.DB.prepare('UPDATE dot_order_handoffs SET state=? WHERE hash=?').bind(state,hash).run();
    return {status:state};
  }catch(error){
    await env.DB.prepare("UPDATE dot_order_handoffs SET state='UNKNOWN' WHERE hash=?").bind(hash).run();
    throw error;
  }
}
// For a known ticket belonging to the authenticated owner, diagnose only a
// bounded status code. Never return an order ID, version, or customer data.
export async function diagnoseOrderHandoff(env,token,identity){
  const unavailable='unavailable';
  if(typeof token!=='string'||!ticketPattern.test(token)||!identity?.owner||identity.owner!==env.OWNER_EMAIL_SHA256)return unavailable;
  const row=await env.DB.prepare(`SELECT h.state,h.expires,
     CASE WHEN o.id IS NULL OR NOT (${visible}) THEN 0 ELSE 1 END visible_order,
     CASE WHEN o.version=h.version THEN 0 ELSE 1 END changed_order
     FROM dot_order_handoffs h LEFT JOIN orders o ON o.id=h.order_id
     WHERE h.hash=? AND h.owner=? AND EXISTS(SELECT 1 FROM settings s WHERE s.key=?)`).bind(digest(token),identity.owner,key).first();
  if(!row)return unavailable;
  if(!row.visible_order)return 'order_unavailable';
  if(row.changed_order)return 'order_changed';
  if(row.state==='FAILED')return 'mail_failed';
  if(row.state==='UNKNOWN')return 'mail_unconfirmed';
  if(row.expires<=Date.now())return 'expired';
  if(row.state==='PENDING')return 'pending';
  return row.state==='SENT'?'ready':unavailable;
}

export async function readOrderHandoff(env,token,identity){
  const unavailable=()=>new McpError('Auftragsübergabe nicht verfügbar oder abgelaufen.');
  const config=await orderHandoffSettings(env);
  if(!config||typeof token!=='string'||!ticketPattern.test(token)||identity?.owner!==env.OWNER_EMAIL_SHA256||!identity?.owner)throw unavailable();
  const row=await env.DB.prepare(`SELECT o.wg,o.status,o.data FROM dot_order_handoffs h JOIN orders o ON o.id=h.order_id
    WHERE h.hash=? AND h.owner=? AND h.state='SENT' AND h.expires>? AND o.version=h.version AND ${visible}
    AND EXISTS(SELECT 1 FROM settings s WHERE s.key=? AND s.value=?)`).bind(digest(token),identity.owner,Date.now(),key,JSON.stringify(config)).first();
  if(!row)throw unavailable();
  const cached=JSON.parse(row.data),spot=cached.appointment;
  const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/u.test(value)&&Number.isFinite(Date.parse(value))?value.slice(0,40):null;
  const start=validDate(spot?.start),end=validDate(spot?.end);
  const time=start&&end&&!['Storniert','Abgelehnt','Abgelaufen'].includes(row.status)?{start,end}:null;
  const confirmed=!!spot?.confirmation&&typeof spot.confirmation==='object'&&!Array.isArray(spot.confirmation);
  return {wg:row.wg,customerName:text(cached.source?.name,120),vehicle:text(cached.source?.vehicle,120),service:text(cached.source?.package,120),status:row.status,appointment:confirmed?time:null,appointmentProposal:confirmed?null:time};
}
