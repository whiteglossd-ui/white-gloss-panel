// Friday reminder for the receipt folders: one push and one e-mail to the
// operator per Friday, from 8:00 Berlin time. Customers are never contacted.
import {createHash} from 'node:crypto';
import {configuration} from '../src/worker.mjs';
import {COMPANY} from '../src/company.mjs';
import {notifyOwner} from './push.mjs';
import {receiptFolders} from './receipt-intake.mjs';

const berlin=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23',weekday:'short'});
const weekdayOf=day=>new Date(day+'T12:00:00Z').getUTCDay();

export async function sendFridayReceiptReminder(env,now=new Date()){
  const parts=Object.fromEntries(berlin.formatToParts(new Date(now)).map(part=>[part.type,part.value]));
  const day=`${parts.year}-${parts.month}-${parts.day}`;
  if(weekdayOf(day)!==5||Number(parts.hour)<8)return {skipped:true};
  if(await env.DB.prepare('SELECT day FROM friday_receipt_reminders WHERE day=?').bind(day).first())return {skipped:true};
  const counts=await receiptFolders(env,new Date(now).getTime()),open=counts.invoices+counts.cash+counts.review;
  const at=new Date(now).toISOString();
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO friday_receipt_reminders VALUES(?,?,?,?,?,'PENDING','PENDING','')")
    .bind(day,at,counts.invoices,counts.cash,counts.review).run();
  if(!claim.meta.changes)return {skipped:true};
  if(!open){
    await env.DB.prepare("UPDATE friday_receipt_reminders SET push_status='NOTHING_OPEN',email_status='NOTHING_OPEN' WHERE day=?").bind(day).run();
    return {day,...counts,email:'NOTHING_OPEN'};
  }
  const push=await notifyOwner(env,'receipts',{day,...counts}).catch(()=>null);
  await env.DB.prepare('UPDATE friday_receipt_reminders SET push_status=? WHERE day=?').bind(push?.sent?'ACCEPTED':'UNAVAILABLE',day).run();
  const config=await configuration(env,['resendKey']);
  const ownerVerified=createHash('sha256').update(COMPANY.email.toLowerCase()).digest('hex')===env.OWNER_EMAIL_SHA256;
  if(!ownerVerified||!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender){
    await env.DB.prepare("UPDATE friday_receipt_reminders SET email_status='UNAVAILABLE',email_detail='Betreiber-E-Mail oder Versand nicht eingerichtet' WHERE day=?").bind(day).run();
    return {day,...counts,email:'UNAVAILABLE'};
  }
  const text=`Freitag ist Belegtag.\n\nRechnungen: ${counts.invoices}\nBarbelege: ${counts.cash}\nZu prüfen (nicht zuzuordnen): ${counts.review}\n\n${env.PANEL_ORIGIN}/#finance-receipts\n\nBitte jeden Beleg zuordnen und bei Bedarf für die Kanzlei freigeben.`;
  try{
    const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'friday-receipts-'+day},
      body:JSON.stringify({from:config.sender,to:[COMPANY.email],subject:'Freitagsmappe: '+open+' Belege offen · White Gloss',text})});
    const status=response.ok?'ACCEPTED':response.status>=500?'UNKNOWN':'FAILED';void response.body?.cancel().catch(()=>{});
    await env.DB.prepare('UPDATE friday_receipt_reminders SET email_status=?,email_detail=? WHERE day=?').bind(status,'Resend HTTP '+response.status,day).run();
    return {day,...counts,email:status};
  }catch(error){
    await env.DB.prepare('UPDATE friday_receipt_reminders SET email_status=?,email_detail=? WHERE day=?').bind('UNKNOWN',String(error?.message??'Versand unklar').slice(0,250),day).run();
    return {day,...counts,email:'UNKNOWN'};
  }
}
