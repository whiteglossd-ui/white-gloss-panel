// Gemeinsame synthetische Beispieldaten für die Zähler-Prüfungen (Server, jsdom und Browser).
// Keine echten Kundendaten; E-Mail-Adressen enden auf .invalid.
import {randomUUID} from 'node:crypto';
import {ingestMessage} from '../server/mailbox.mjs';

export const owner='owner@example.invalid';
// Bekannte Mischung: 1 offener Auftragsschritt, 1 E-Mail „Aktion nötig“, 2 ungelesene Kundenchats,
// 3 ungelesene WhatsApp-Nachrichten, 1 überfällige Rechnung und 5 Posten aus Aufgaben, Terminen und
// Bank-Warnung (siehe seedPlanner). Summe 13.
export const EXPECTED=Object.freeze({orders:1,mail:1,chat:2,whatsapp:3,payments:1,planner:5});
export const EXPECTED_TOTAL=Object.values(EXPECTED).reduce((a,b)=>a+b,0);

const berlin=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
export const berlinDay=(offset=0)=>berlin.format(new Date(Date.now()+offset*86400000));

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
// Sechste Quelle „Aufgaben, Termine, Bank-Warnung“. Gezählt werden genau 5 Posten:
//   2 offene Aufgaben (gestern fällig, heute fällig), 2 Termine (heute, mehrtägig über heute hinweg),
//   1 Bank-Warnung (mindestens eine abgelehnte, ungeprüfte Zahlung der letzten 24 Stunden).
// Nicht gezählt werden: erledigte, künftige und undatierte Aufgaben, Notizen, Termine an anderen Tagen,
// ältere und bereits geprüfte abgelehnte Zahlungen.
export async function seedPlanner(env,synthetic=0){
  const now=new Date().toISOString();
  const task=(title,due,done=0)=>env.DB.prepare('INSERT INTO mail_tasks(id,synthetic,title,body,due_date,done,important,created_at,updated_at) VALUES(?,?,?,?,?,?,0,?,?)')
    .bind(randomUUID(),synthetic,title,'',due,done,now,now).run();
  await task('Synthetisch: gestern fällig',berlinDay(-1));
  await task('Synthetisch: heute fällig',berlinDay(0));
  await task('Synthetisch: erledigt',berlinDay(-1),1);
  await task('Synthetisch: morgen fällig',berlinDay(1));
  await task('Synthetisch: ohne Datum',null);
  const entry=(title,day,endDay,kind='event')=>env.DB.prepare('INSERT INTO day_planner_entries(id,synthetic,day,end_day,category,kind,title,start,end,note) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .bind(randomUUID(),synthetic,day,endDay,'work',kind,title,null,null,'').run();
  await entry('Synthetisch: Termin heute',berlinDay(0),berlinDay(0));
  await entry('Synthetisch: mehrtägiger Termin',berlinDay(-1),berlinDay(1));
  await entry('Synthetisch: Termin morgen',berlinDay(1),berlinDay(1));
  await entry('Synthetisch: Notiz heute',berlinDay(0),berlinDay(0),'note');
  if(synthetic)return;
  // Bank-Warnung gibt es nur im Echtbereich. Beispielkonto und Beispielzahlungen, keine echten Bankdaten.
  const iban='DE00000000000000000000',organization='synthetisch';
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('qontoOrganizationId',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(organization)).run();
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('qontoAccounts',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify([{iban}])).run();
  const revision=(providerId,updatedAt)=>env.DB.prepare(`INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
    VALUES(?,?,?,?,'declined','debit',1000,'EUR','Synthetische Zahlung','',NULL,?,'{}',?)`).bind(organization,iban,providerId,providerId,updatedAt,now).run();
  await revision('synthetisch-abgelehnt-1',now);
  await revision('synthetisch-abgelehnt-2',now);
  await revision('synthetisch-alt',new Date(Date.now()-3*86400000).toISOString());
}
// `order` legt einen Auftrag an: (überschreibungen) => Auftrag mit id.
export async function seedMixed(env,order){
  await order({status:'Preise prüfen'});
  await order({status:'Erledigt',invoice:{provider:'qonto',status:'unpaid',number:'WG-ZAEHLER',dueDate:'2020-01-01',totalCents:34900}});
  const chatOrder=await order();
  await seedMail(env,'Anfrage zur Politur');
  await seedChat(env,chatOrder.id,EXPECTED.chat);
  await seedWhatsApp(env,EXPECTED.whatsapp);
  await seedPlanner(env);
}
