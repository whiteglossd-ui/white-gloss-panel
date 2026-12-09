import {COMPANY} from '../src/company.mjs';
import {need,text} from '../src/domain.mjs';
import {orderBalance,activeInvoices} from '../src/order-billing.mjs';

export const DEFAULT_TEMPLATES=[
  {label:'Termin',body:'Guten Tag, welcher Termin passt Ihnen?'},
  {label:'Rückfrage',body:'Guten Tag, dazu habe ich noch eine kurze Rückfrage: '},
  {label:'Fertigmeldung',body:'Guten Tag, Ihr Auftrag ist fertig. Bitte melden Sie sich für die Übergabe.'}
];
export async function communicationPreferences(env){
  const row=await env.DB.prepare("SELECT value FROM settings WHERE key='communicationPreferences'").first();
  const saved=JSON.parse(row?.value??'{}');
  return {name:saved.name||COMPANY.name,salutation:saved.salutation||'Sie',signature:saved.signature??COMPANY.name,templates:saved.templates??DEFAULT_TEMPLATES};
}
export async function saveCommunicationPreferences(env,input){
  need(Array.isArray(input.templates)&&input.templates.length<=8,'Maximal acht Schnellvorlagen.');
  const templates=input.templates.map(row=>({label:text(row?.label,45),body:text(row?.body,700)})).filter(row=>row.label&&row.body);
  const values={name:text(input.name,120),salutation:input.salutation==='du'?'du':'Sie',signature:text(input.signature,500),templates};
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('communicationPreferences',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(values)).run();
  return communicationPreferences(env);
}
export function communicationOrder(order){
  const balance=orderBalance(order);
  return {id:order.id,wg:order.wg,status:order.status,appointment:order.appointment?.start??null,open:activeInvoices(order).length>0?balance.open:0};
}
export async function conversationStateSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS communication_done(
    channel TEXT NOT NULL,synthetic INTEGER NOT NULL,conversation TEXT NOT NULL,last_inbound INTEGER NOT NULL,
    PRIMARY KEY(channel,synthetic,conversation))`).run();
}
export async function setConversationDone(env,{channel,synthetic,key,done,lastInbound}){
  need(typeof done==='boolean','Handlungsstatus ungültig.');
  const scope=Number(synthetic);
  if(done)await env.DB.prepare('INSERT INTO communication_done VALUES(?,?,?,?) ON CONFLICT DO UPDATE SET last_inbound=excluded.last_inbound').bind(channel,scope,key,lastInbound).run();
  else await env.DB.prepare('DELETE FROM communication_done WHERE channel=? AND synthetic=? AND conversation=?').bind(channel,scope,key).run();
  return {done};
}
