import {appointmentConfirmed,berlin,need} from '../../src/domain.mjs';
import {getOrder} from '../../src/worker.mjs';
import {assertRecordOperation} from '../../src/record-compat.mjs';
import {hash} from '../qonto.mjs';
import {sendMail} from '../mailbox.mjs';

async function candidate(env,id,synthetic,kind){
  need(!synthetic,'Testaufträge versenden keine Kunden-E-Mails.',409);
  need(id,'Bitte zuerst den gewünschten Auftrag öffnen.');
  const order=await getOrder(env,id);
  need(!order.synthetic,'Auftrag ist in diesem Bereich nicht verfügbar.',404);
  assertRecordOperation(order,'send');
  const to=String(order.source.email??'').trim();
  need(/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(to),'Gültige Kunden-E-Mail fehlt.',409);
  if(kind==='offer'){
    need(order.status==='Angebot offen'&&order.offerToken&&Date.parse(order.offer?.expiresAt)>Date.now(),
      'Nur ein geprüftes, noch offenes Angebot kann versendet werden.',409);
  }else{
    need(appointmentConfirmed(order)&&order.acceptance&&order.status==='Termin verbindlich'&&Date.parse(order.appointment?.start)>Date.now(),
      'Ein verbindlich bestätigter zukünftiger Termin ist erforderlich.',409);
  }
  return {order,to};
}
export async function previewMiraCustomerNotice(env,command,id,synthetic){
  const match=/^(Angebot senden|Terminzusage senden)[.!]?$/iu.exec(command);
  if(!match)return null;
  const kind=match[1].toLowerCase().startsWith('angebot')?'offer':'appointment';
  const {order,to}=await candidate(env,id,synthetic,kind);
  return {tool:'customer.notice.send',input:{orderId:order.id,version:order.version,kind},
    summary:kind==='offer'?'Geprüftes Angebot '+order.wg+' per E-Mail senden.':
      'Den verbindlichen Termin zu '+order.wg+' am '+berlin(order.appointment.start)+' Uhr per E-Mail bestätigen.',
    details:[to,...(kind==='offer'?[new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(order.offer.totalCents/100)+' brutto']:
      [order.appointment.delivery,order.appointment.location].filter(Boolean))]};
}
export async function executeMiraCustomerNotice(env,input){
  const {order,to}=await candidate(env,input.orderId,false,input.kind);
  need(order.version===input.version,'Der Vorgang wurde seit der Mira-Vorschau geändert.',409);
  if(input.kind==='offer'){
    need(env.operations?.action,'Angebotsversand ist nicht verfügbar.',409);
    await env.operations.action(env,order,'sendOffer',{});
    return {ok:true,reply:'Angebot wurde dem Versanddienst übergeben.'};
  }
  const key=hash([order.id,order.appointment.start,order.appointment.end,order.appointment.location,order.appointment.delivery,to]);
  const requestId=[key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20,32)].join('-');
  const result=await sendMail(env,{requestId,orderId:order.id,confirmed:true,to,subject:'Ihre Terminbestätigung '+order.wg,
    text:'Guten Tag,\n\nwir bestätigen Ihnen den vereinbarten Termin am '+berlin(order.appointment.start)+' Uhr.'+
      (order.appointment.location?'\nOrt: '+order.appointment.location:'')+'\n\nViele Grüße\nWhite-Gloss Detailing'},null,{expectedOrderVersion:input.version});
  need(result.ok,'Die Termin-E-Mail wurde nicht vom Versanddienst angenommen.',409);
  return {ok:true,reply:'Terminzusage wurde dem Versanddienst übergeben.'};
}
