// Operator reminders for confirmed order appointments. No customer message is sent.
import {createHash} from 'node:crypto';
import {notifyOwner} from './push.mjs';

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const stages=[['d3',3],['d2',2],['d1',1],['morning',0]];
function local(value){
  const parts=Object.fromEntries(clock.formatToParts(value).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));
  return {day:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`};
}
function shift(day,offset){
  const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10);
}
function snapshot(order){
  const appointment=order.appointment;
  if(!appointment||!Number.isFinite(Date.parse(appointment.start??''))||!order.wg)return null;
  return createHash('sha256').update(JSON.stringify({start:appointment.start,confirmation:appointment.confirmation??null,wg:order.wg})).digest('hex');
}
export function dueAppointmentStages(order,now=new Date()){
  if(order.synthetic||order.status!=='Termin verbindlich'||order.trash?.deletedAt||!snapshot(order))return [];
  const today=local(now),start=local(new Date(order.appointment.start));
  return stages.filter(([stage,days])=>{
    if(today.day!==shift(start.day,-days))return false;
    if(stage==='morning')return today.time>=(start.time<='08:00'?'05:00':'08:00')&&today.time<start.time&&today.time<'12:00';
    return today.time>='08:00'&&today.time<'12:00';
  }).map(([stage])=>stage);
}
export async function appointmentReminderSchema(env){
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS appointment_reminders(
    reminder_key TEXT PRIMARY KEY,order_id TEXT NOT NULL,appointment_hash TEXT NOT NULL,
    stage TEXT NOT NULL,state TEXT NOT NULL,attempted_at TEXT NOT NULL,finished_at TEXT,
    detail TEXT)`).run();
}
export async function sendAppointmentReminders(env,now=new Date()){
  const at=new Date(now).toISOString(),stale=new Date(+new Date(now)-10*60000).toISOString();
  await env.DB.prepare("UPDATE appointment_reminders SET state='unknown',detail='Push-Versuch wurde unterbrochen; vor einem erneuten Versand prüfen.' WHERE state='sending' AND attempted_at<?").bind(stale).run();
  const orders=(await env.DB.prepare("SELECT id,wg,data FROM orders WHERE synthetic=0 AND status='Termin verbindlich' AND json_extract(data,'$.appointment.start') IS NOT NULL ORDER BY updated_at").all()).results;
  let attempted=0;
  for(const row of orders){
    const order={...JSON.parse(row.data),id:row.id,wg:row.wg},hash=snapshot(order);
    for(const stage of dueAppointmentStages(order,now)){
      const key=row.id+'|'+hash+'|'+stage;
      const claimed=await env.DB.prepare("INSERT OR IGNORE INTO appointment_reminders(reminder_key,order_id,appointment_hash,stage,state,attempted_at) VALUES(?,?,?,?,'sending',?)").bind(key,row.id,hash,stage,at).run();
      if(!claimed.meta.changes)continue;
      const latest=await env.DB.prepare('SELECT data,wg FROM orders WHERE id=?').bind(row.id).first();
      const current=latest?{...JSON.parse(latest.data),id:row.id,wg:latest.wg}:null;
      if(!current||snapshot(current)!==hash||!dueAppointmentStages(current,now).includes(stage)){
        await env.DB.prepare("UPDATE appointment_reminders SET state='cancelled',finished_at=? WHERE reminder_key=?").bind(at,key).run();continue;
      }
      attempted++;
      let result;try{result=await notifyOwner(env,'appointment',{orderId:row.id,wg:row.wg,start:current.appointment.start,stage});}catch{result=null;}
      const state=result?.sent>0?'accepted':result===null?'unknown':result.failed>0?'failed':'unavailable';
      await env.DB.prepare('UPDATE appointment_reminders SET state=?,finished_at=?,detail=? WHERE reminder_key=?').bind(state,at,state==='accepted'?null:state==='unavailable'?'Kein Push-Gerät registriert.':state==='failed'?'Push-Dienst hat die Meldung nicht bestätigt.':'Push-Ergebnis unklar.',key).run();
    }
  }
  return attempted;
}
