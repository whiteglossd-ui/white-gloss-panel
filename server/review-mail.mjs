import {need,AppError} from '../src/domain.mjs';
import {settings,configuration,claimJob,getOrder} from '../src/worker.mjs';
import {recordOperationIssue,assertRecordOperation,assertCurrentRecordOperation} from '../src/record-compat.mjs';
import {COMPANY} from '../src/company.mjs';

function reviewLink(value){
  if(typeof value!=='string'||value.length>1000||/[\s\u0000-\u001f\u007f]/.test(value))return null;
  try{const url=new URL(value);return url.protocol==='https:'&&url.hostname&& !url.username&&!url.password?url.href:null;}catch{return null;}
}
function invoiceIssued(order){return Boolean(order.invoice?.number&&['unpaid','open','overdue','paid','issued','sent'].includes(order.invoice.status));}
function eligibility(order,config){
  const restricted=recordOperationIssue(order,'send');if(restricted)return restricted;
  if(order.synthetic)return 'Für Testaufträge werden keine Bewertungsmails versendet.';
  if(['Storniert','Abgelehnt','Abgelaufen'].includes(order.status))return 'Für diesen abgeschlossenen Vorgang ist kein Bewertungsversand freigegeben.';
  if(!invoiceIssued(order))return 'Zuerst eine Rechnung ausstellen. Stornierte Rechnungen und Entwürfe sind ausgeschlossen.';
  if(order.source?.reviewConsent!==true)return 'Die Einwilligung des Kunden zur Bewertungsmail fehlt. Du kannst sie bei den Kundenangaben dokumentieren.';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.source?.email??''))return 'Eine gültige Kunden-E-Mail fehlt.';
  if(!reviewLink(config.reviewUrl))return 'In den Einstellungen fehlt ein gültiger HTTPS-Bewertungslink.';
  if(!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender)return 'E-Mail-Versand zuerst prüfen und freigeben.';
  return null;
}
export async function reviewMailInfo(env,order){
  const config=await settings(env),job=await env.DB.prepare("SELECT state,updated_at FROM jobs WHERE order_id=? AND kind='review'").bind(order.id).first();
  const state=job?.state??'not_sent',blocked=job&&!['failed'].includes(state);
  const jobReason=state==='sent'?'Bewertungsmail vom Versanddienst angenommen. Die Zustellung ist noch nicht bestätigt.':state==='pending'?'Bewertungsmail wird verarbeitet. Bitte nicht erneut senden.':'Das bisherige Versandergebnis ist offen oder gesperrt. Bitte zuerst den Anbieterstatus prüfen.';
  const reason=blocked?jobReason:eligibility(order,config);
  return {canSend:!reason,state,at:job?.updated_at??null,providerAccepted:state==='sent',message:reason??'Bewertungslink einmalig per E-Mail senden. Es wird keine Rechnung angehängt.'};
}
export async function sendReviewMail(env,order,input){
  need(input?.confirmed===true,'Bitte den Versand des Bewertungslinks bestätigen.');
  assertRecordOperation(order,'send');const config=await configuration(env,['resendKey']);
  const reason=eligibility(order,config);need(!reason,reason??'Bewertungsmail nicht freigegeben.',409);
  const job=await claimJob(env,order,'review');
  if(!job){const info=await reviewMailInfo(env,order);return {message:info.message,reviewMailInfo:info};}
  let attempted=false;
  try{
    const current=await getOrder(env,order.id);need(current.version===order.version,'Auftrag wurde verändert. Bitte erneut öffnen.',409);
    const latest=await configuration(env,['resendKey']),latestIssue=eligibility(current,latest);need(!latestIssue,latestIssue??'Bewertungsmail nicht freigegeben.',409);
    assertCurrentRecordOperation(env,current,'send',current.version);
    attempted=true;
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+latest.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-'+current.id+'-review'},body:JSON.stringify({from:latest.sender,to:[current.source.email],subject:'Ihre Bewertung für White Gloss',text:'Hallo '+current.source.name+',\n\nvielen Dank für Ihr Vertrauen. Wenn Sie einen Moment Zeit haben, freue ich mich über Ihre ehrliche Bewertung:\n'+reviewLink(latest.reviewUrl)+'\n\nBei Fragen oder besonderen Wünschen antworten Sie einfach auf diese E-Mail.\n\nViele Grüße\n'+COMPANY.owner+'\n'+COMPANY.name}),redirect:'manual',signal:AbortSignal.timeout(20000)});
    const data=await response.json().catch(()=>null);need(response.ok&&typeof data?.id==='string'&&data.id.length>0&&data.id.length<=200,'Versandergebnis ungeklärt. Bitte zuerst den Anbieterstatus prüfen.',502);
    await env.DB.prepare("UPDATE jobs SET state='sent',provider_id=?,updated_at=? WHERE id=?").bind(data.id,new Date().toISOString(),job).run();
    const info=await reviewMailInfo(env,current);return {message:info.message,reviewMailInfo:info};
  }catch(error){
    await env.DB.prepare('UPDATE jobs SET state=?,detail=?,updated_at=? WHERE id=?').bind(attempted?'unknown':'failed',attempted?'Versandergebnis ungeklärt. Kein erneuter Versand ohne Anbieterabgleich.':'Vor dem Versand angehalten.',new Date().toISOString(),job).run();
    if(attempted)throw new AppError('Versandergebnis ungeklärt. Bitte zuerst den Anbieterstatus prüfen; nicht erneut senden.',502);
    throw error;
  }
}
