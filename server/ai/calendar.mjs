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
  const row=await env.DB.prepare('SELECT order_id FROM appointments WHERE order_id<>? AND start<? AND end>? LIMIT 1')
    .bind(order.id,order.appointment.end,order.appointment.start).first();
  need(!row,'Dieser Zeitraum ist im Panel bereits belegt.',409);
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
  need(order.version===input.version,'Der Termin wurde seit der Mira-Vorschau geändert.',409);
  const updated=proposal(order,input);
  await check(env,updated);
  const extra=env.DB.prepare(`INSERT INTO appointments(order_id,start,end)
    SELECT ?,?,? WHERE changes()=1 ON CONFLICT(order_id) DO UPDATE SET start=excluded.start,end=excluded.end`)
    .bind(order.id,updated.appointment.start,updated.appointment.end);
  try{
    await saveOrder(env,updated,order.version,'Mira-Termin nach Freigabe','owner',[extra]);
  }catch(error){if(String(error.message).includes('Terminüberschneidung'))need(false,'Dieser Zeitraum wurde inzwischen belegt.',409);throw error;}
  return {ok:true,orderId:order.id,reply:'Termin im Panel gespeichert. Es wurde keine Nachricht versendet.'};
}
