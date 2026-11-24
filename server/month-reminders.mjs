import {createHash} from 'node:crypto';
import {configuration} from '../src/worker.mjs';
import {COMPANY} from '../src/company.mjs';
import {bookData,monthView,lastPeriod} from './bookkeeping-data.mjs';
import {notifyOwner} from './push.mjs';

const berlin=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
export async function sendMonthEndReminder(env,now=new Date()){
  const parts=berlin.format(new Date(now)),[date,time]=parts.split(' ');
  if(Number(date.slice(8))!==1||Number(time.slice(0,2))<8)return {skipped:true};
  const month=new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-2,1)).toISOString().slice(0,7);
  if(await env.DB.prepare('SELECT month FROM book_month_reminders WHERE month=?').bind(month).first())return {skipped:true};
  const data=await bookData(env);if(lastPeriod(data,month)?.kind==='close')return {skipped:true};
  const view=monthView(data,month),at=new Date(now).toISOString();
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO book_month_reminders VALUES(?,?,?,'PENDING','PENDING','')").bind(month,at,view.problems.length).run();
  if(!claim.meta.changes)return {skipped:true};
  const push=await notifyOwner(env,'month',{month,problems:view.problems.length}).catch(()=>null);
  await env.DB.prepare('UPDATE book_month_reminders SET push_status=? WHERE month=?').bind(push?.sent?'ACCEPTED':'UNAVAILABLE',month).run();
  const config=await configuration(env,['resendKey']);
  const ownerVerified=createHash('sha256').update(COMPANY.email.toLowerCase()).digest('hex')===env.OWNER_EMAIL_SHA256;
  if(!ownerVerified||!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender){await env.DB.prepare("UPDATE book_month_reminders SET email_status='UNAVAILABLE',email_detail='Betreiber-E-Mail oder Versand nicht eingerichtet' WHERE month=?").bind(month).run();return {month,problems:view.problems.length,email:'UNAVAILABLE'};}
  try{const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'book-month-'+month},body:JSON.stringify({from:config.sender,to:[COMPANY.email],subject:'Monatsabschluss '+month+' prüfen · White Gloss',text:'Der Monat '+month+' ist abgeschlossen und wartet auf deine Prüfung im Panel.\n\nOffene Prüfpunkte: '+view.problems.length+'\n\n'+env.PANEL_ORIGIN+'/buchhaltung\n\nBitte Bank, Barkasse, privat bezahlte Ausgaben und Belege prüfen, bevor du den Monat freigibst.'})});
    const status=response.ok?'ACCEPTED':response.status>=500?'UNKNOWN':'FAILED';void response.body?.cancel().catch(()=>{});await env.DB.prepare('UPDATE book_month_reminders SET email_status=?,email_detail=? WHERE month=?').bind(status,'Resend HTTP '+response.status,month).run();return {month,problems:view.problems.length,email:status};
  }catch(error){await env.DB.prepare('UPDATE book_month_reminders SET email_status=?,email_detail=? WHERE month=?').bind('UNKNOWN',String(error?.message??'Versand unklar').slice(0,250),month).run();return {month,problems:view.problems.length,email:'UNKNOWN'};}
}
