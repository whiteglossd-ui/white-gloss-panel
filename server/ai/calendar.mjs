import {hash} from '../qonto.mjs';
import {randomUUID} from 'node:crypto';
import {busyIntervals} from '../mira/skills/calendar-busy.mjs';
import {berlin,berlinISO,need,transition,CLOSED_STATES} from '../../src/domain.mjs';
import {getOrder,saveOrder,settings} from '../../src/worker.mjs';
import {recordOperationIssue} from '../../src/record-compat.mjs';

const syntax=/^Termin (buchen|verschieben): (20\d\d-\d\d-\d\d) (\d\d:\d\d), (\d{2,4}) Minuten(?:, verbindlich ohne Unterschrift: ([^\r\n]{3,180}))?[.!]?$/iu;
function proposal(order,input){
  need(!recordOperationIssue(order,'appointment')&&!CLOSED_STATES.includes(order.status),'Auftrag steht für eine Terminänderung nicht zur Verfügung.',409);
  need(Boolean(order.appointment)===(input.mode==='move'),'Bitte ausdrücklich buchen oder verschieben passend zum bisherigen Termin.',409);
  need(!order.appointment?.confirmation||input.releaseReason,'Für einen verbindlichen Termin muss der Freigabegrund ausdrücklich angegeben werden.',409);
  need(!input.releaseReason||order.acceptance,'Verbindliche Termine setzen einen angenommenen Auftrag voraus.',409);
  return transition(order,'appointment',{start:input.start,duration:input.duration,
    delivery:order.appointment?.delivery??'Kunde bringt',location:order.appointment?.location,
    release:Boolean(input.releaseReason),releaseReason:input.releaseReason});
}
async function check(env,order){
  const busy=await busyIntervals(env,order.synthetic,order.appointment.start,order.appointment.end,order.id);
  need(!busy.length,'Dieser Zeitraum ist im Panel bereits belegt.',409);
  const config=await settings(env),connected=!order.synthetic&&config.calendarVerified&&config.calendarOAuth&&config.calendarId;
  if(connected){need(env.operations?.validateAppointment,'Google-Kalender ist nicht verfügbar.',409);await env.operations.validateAppointment(env,order);}
  return Boolean(connected);
}
export async function previewMiraCalendar(env,command,id,synthetic){
  const match=syntax.exec(command);
  if(!match)return null;
  need(id,'Bitte zuerst den passenden Auftrag öffnen.');
  const order=await getOrder(env,id);
  need(order.synthetic===synthetic,'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  const start=berlinISO(match[2]+'T'+match[3]);
  const input={orderId:id,version:order.version,mode:match[1].toLowerCase()==='buchen'?'book':'move',
    start,duration:Number(match[4]),releaseReason:match[5]?.trim()??''};
  const proposed=proposal(order,input);
  const checked=await check(env,proposed);
  const kind=input.releaseReason?'Verbindlicher Termin ohne Kundenunterschrift':'Unverbindlicher Termin';
  return {tool:'calendar.appointment.save',input,summary:order.wg+' · '+kind+' · '+berlin(start)+' Uhr · '+input.duration+' Minuten. '+
    (input.releaseReason?'Freigabegrund: '+input.releaseReason+'. ':'')+
    (checked?'Panel und Google-Kalender geprüft. ':'Nur Panel-Kalender geprüft. ')+'Es wird keine Nachricht versendet.'};
}
export async function applyMiraCalendar(env,input,synthetic){
  const order=await getOrder(env,input.orderId);
  need(order.synthetic===synthetic,'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  const actionId=input.requestId??randomUUID();
  const prior=await env.DB.prepare('SELECT * FROM mira_action_log WHERE id=?').bind(actionId).first();
  if(prior){need(prior.tool==='calendar.appointment.save'&&prior.order_id===order.id&&prior.after_hash===hash(input),'Aktionskennung bereits verwendet.',409);return {ok:true,actionId,alreadyApplied:true};}
  need(order.version===input.version,'Der Termin wurde seit der Mira-Vorschau geändert.',409);
  const updated=proposal(order,input);
  await check(env,updated);
  const extra=env.DB.prepare(`INSERT INTO appointments(order_id,start,end)
    SELECT ?,?,? WHERE changes()=1 ON CONFLICT(order_id) DO UPDATE SET start=excluded.start,end=excluded.end`)
    .bind(order.id,updated.appointment.start,updated.appointment.end);
  try{
    await saveOrder(env,updated,order.version,'Mira-Termin nach Freigabe','owner',[env.DB.prepare(`INSERT INTO mira_action_log SELECT ?,'calendar.appointment.save',?,?,?,?,?,?,NULL WHERE changes()=1`).bind(actionId,order.id,Number(synthetic),order.version+1,JSON.stringify({appointment:order.appointment??null,handover:order.handover??null,status:order.status}),hash(input),new Date().toISOString()),extra]);
  }catch(error){if(String(error.message).includes('Terminüberschneidung'))need(false,'Dieser Zeitraum wurde inzwischen belegt.',409);throw error;}
  return {ok:true,actionId,orderId:order.id,reply:'Termin im Panel gespeichert. Es wurde keine Nachricht versendet.'};
}

export async function undoMiraCalendar(env,entry,synthetic){
  const order=await getOrder(env,entry.order_id);
  need(order.synthetic===synthetic&&!recordOperationIssue(order,'appointment'),'Auftrag nicht verfügbar.',404);
  if(entry.undone_at)return {ok:true,alreadyUndone:true};
  need(order.version===entry.resulting_version,'Termin wurde inzwischen geändert.',409);
  const old=JSON.parse(entry.before_state),next={...order,...old};
  if(next.appointment)await check(env,next);
  const mark=env.DB.prepare('UPDATE mira_action_log SET undone_at=? WHERE id=? AND undone_at IS NULL AND changes()=1').bind(new Date().toISOString(),entry.id);
  const slot=old.appointment?env.DB.prepare('UPDATE appointments SET start=?,end=? WHERE order_id=? AND changes()=1').bind(old.appointment.start,old.appointment.end,order.id):env.DB.prepare('DELETE FROM appointments WHERE order_id=? AND changes()=1').bind(order.id);
  await saveOrder(env,next,order.version,'Mira: Terminänderung rückgängig','owner',[mark,slot]);
  return {ok:true,orderId:order.id};
}
