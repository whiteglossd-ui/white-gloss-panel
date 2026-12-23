import {group,id,orderContext} from './shared.mjs';
import {customerAccountAccess} from '../../auth.mjs';
import {need,berlin} from '../../../src/domain.mjs';
import {recordOperationIssue} from '../../../src/record-compat.mjs';
import {busyIntervals} from './calendar-busy.mjs';
const communication=group('communications'),sales=group('sales_leads');
export async function bookingMessage(env,orderId,synthetic,confirmation){
  const o=await orderContext(env,orderId,synthetic);
  need(!recordOperationIssue(o,'send')&&o.source.email,'Für diesen Auftrag ist kein E-Mail-Versand möglich.',409);
  const link=customerAccountAccess(env,'/kunde#'+o.id).url;
  const subject=(confirmation?'Terminbestätigung':'Dein Kundenportal')+' · '+o.wg;
  if(confirmation)need(o.appointment?.confirmation&&o.acceptance,'Bitte den Termin zuerst verbindlich bestätigen.',409);
  const text=(confirmation?'Wir bestätigen deinen Termin am '+berlin(o.appointment.start)+' Uhr.\n\n':'')+'Dein persönlicher Kundenbereich: '+link;
  return {tool:'portal.access.mail',input:{orderId,version:o.version,confirmation},summary:subject,details:[o.source.email,text],mail:{orderId,to:o.source.email,subject,text}};
}
export const bookingSkills=[
  communication('generate_customer_portal_link','write',{orderId:id},(env,p,scope)=>bookingMessage(env,p.orderId,scope,false)),
  communication('prepare_booking_confirmation','write',{orderId:id},(env,p,scope)=>bookingMessage(env,p.orderId,scope,true)),
  sales('summarize_online_booking_requests','read',{},async(env,_input,scope)=>{
    const rows=(await env.DB.prepare("SELECT id,wg,data FROM orders WHERE synthetic=? AND status='Preise prüfen' AND (website_id IS NOT NULL OR json_extract(data,'$.source.intakeVersion')=1) AND json_extract(data,'$.trash.deletedAt') IS NULL").bind(Number(scope)).all()).results;
    const requests=[];
    for(const row of rows){
      const o=JSON.parse(row.data);if(recordOperationIssue(o,'assistant'))continue;
      const slot=o.appointment,free=slot?!(await busyIntervals(env,scope,slot.start,slot.end,row.id)).length:null;
      requests.push({number:row.wg,desired:o.source.desiredDate||'Nicht angegeben',time:slot?.start?berlin(slot.start):'Nicht angegeben',available:free,estimateCents:o.source.amountCents??null});
    }
    return {count:requests.length,estimatedCents:requests.reduce((n,r)=>n+(r.estimateCents??0),0),requests:requests.slice(0,40)};
  })
];
