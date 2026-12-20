// Gemeinsame synthetische Beispieldaten für die Zähler-Prüfungen (Server, jsdom und Browser).
// Keine echten Kundendaten; E-Mail-Adressen enden auf .invalid.
import {randomUUID} from 'node:crypto';
import {ingestMessage} from '../server/mailbox.mjs';

export const owner='owner@example.invalid';
// Bekannte Mischung: 1 offener Auftragsschritt, 1 E-Mail „Aktion nötig“, 2 ungelesene Kundenchats,
// 3 ungelesene WhatsApp-Nachrichten, 1 überfällige Rechnung. Summe 8.
export const EXPECTED=Object.freeze({orders:1,mail:1,chat:2,whatsapp:3,payments:1});

export async function seedMail(env,subject,uid=Math.floor(Math.random()*1e6)+1){
  const raw='From: Beispiel Kunde <kunde@example.invalid>\r\nTo: '+owner+'\r\nSubject: '+subject+'\r\nMessage-ID: <'+randomUUID()+'@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nNachricht';
  return ingestMessage(env,Buffer.from(raw),{folder:'INBOX',uid,uidValidity:'counts'},{synthetic:false,accountId:1,notify:false});
}
export async function seedChat(env,orderId,messages){
  const at=new Date().toISOString(),thread=randomUUID();
  await env.DB.prepare('INSERT INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').bind(thread,orderId,at,at).run();
  for(let index=0;index<messages;index++)await env.DB.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) VALUES(?,'customer',?,?,?)").bind(thread,'Synthetische Frage '+index,'zaehler-'+index,at).run();
}
export async function seedWhatsApp(env,messages,synthetic=0){
  const at=new Date().toISOString(),key='4917000000'+String(synthetic).padStart(2,'0');
  for(let index=0;index<messages;index++)await env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
    VALUES(?,?,?,?,?,?,?,'text',?,?,?,?)`).bind(randomUUID(),'wamid.zaehler.'+randomUUID(),synthetic,key,'+'+key,key,'Beispielprofil','Synthetische Nachricht '+index,at,at,'synthetic-phone-number').run();
}
// `order` legt einen Auftrag an: (überschreibungen) => Auftrag mit id.
export async function seedMixed(env,order){
  await order({status:'Preise prüfen'});
  await order({status:'Erledigt',invoice:{provider:'qonto',status:'unpaid',number:'WG-ZAEHLER',dueDate:'2020-01-01',totalCents:34900}});
  const chatOrder=await order();
  await seedMail(env,'Anfrage zur Politur');
  await seedChat(env,chatOrder.id,EXPECTED.chat);
  await seedWhatsApp(env,EXPECTED.whatsapp);
}
