// Automatic, read-only delivery check for the email transaction log (Resend API).
// Runs in the 15-minute maintenance job. It never sends, retries or changes a job's
// state; it stores the provider's last event and flags problems for the operator.
import {configuration,setting} from '../src/worker.mjs';
import {isMailJob} from '../src/website-intake.mjs';
import {checkMailDelivery,mailRecipient,MailDeliveryError} from './mail-delivery-status.mjs';

const MINUTE=60000,HOUR=60*MINUTE,DAY=24*HOUR;
export const MAIL_PROBLEM_STATUSES=['bounced','suppressed','complained','failed'];
const FINAL_STATUSES=new Set([...MAIL_PROBLEM_STATUSES,'canceled']);
const ACCEPTED_STATUSES=new Set(['delivered','opened','clicked']);
// Account-wide errors stop the run; per-mail errors are recorded on that mail only.
const ACCOUNT_ERRORS=new Set(['credential_missing','credential_unreadable','provider_read_forbidden','provider_rate_limited','provider_unavailable','provider_timeout']);
const WINDOW_MS=7*DAY,BATCH=20,SPACING_MS=600;

export async function mailDeliverySchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS mail_delivery_checks(job_id TEXT PRIMARY KEY,provider_status TEXT NOT NULL,detail TEXT,error_code TEXT,checks INTEGER NOT NULL DEFAULT 0,checked_at INTEGER NOT NULL,next_check_at INTEGER,acknowledged_at INTEGER)').run();
}

/** When to look again. null = no further automatic check. */
export function nextMailCheck(status,sentAt,now,checks=1){
  const age=now-sentAt;
  if(FINAL_STATUSES.has(status)||age>=WINDOW_MS)return null;
  if(status==='unchecked')return checks>=3?null:now+6*HOUR;
  // Spam complaints can follow a delivery, so accepted mails get a daily look.
  if(ACCEPTED_STATUSES.has(status))return now+DAY;
  if(age<2*HOUR)return now+15*MINUTE;
  if(age<2*DAY)return now+HOUR;
  return now+12*HOUR;
}

export async function recordMailCheck(env,job,result,now,errorCode=null){
  await mailDeliverySchema(env);
  const status=result?.providerStatus??'unchecked',detail=result?.detail??null;
  const previous=await env.DB.prepare('SELECT checks,provider_status FROM mail_delivery_checks WHERE job_id=?').bind(job.id).first();
  const checks=(previous?.checks??0)+1,sentAt=Date.parse(job.created_at)||now;
  // A new problem status must be seen again, even if an earlier one was acknowledged.
  const reopen=previous&&previous.provider_status!==status;
  await env.DB.prepare('INSERT INTO mail_delivery_checks(job_id,provider_status,detail,error_code,checks,checked_at,next_check_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(job_id) DO UPDATE SET provider_status=excluded.provider_status,detail=excluded.detail,error_code=excluded.error_code,checks=excluded.checks,checked_at=excluded.checked_at,next_check_at=excluded.next_check_at,acknowledged_at=CASE WHEN ? THEN NULL ELSE mail_delivery_checks.acknowledged_at END')
    .bind(job.id,status,detail,errorCode,checks,now,nextMailCheck(status,sentAt,now,checks),reopen?1:0).run();
  if(result&&!errorCode)await env.DB.prepare('UPDATE jobs SET detail=?,updated_at=? WHERE id=? AND state=? AND provider_id=?').bind(detail,new Date(now).toISOString(),job.id,job.state,job.provider_id).run();
}

// SQL mirror of isMailJob(), applied before LIMIT so other job kinds cannot fill the batch.
const MAIL_KIND_SQL="(j.kind IN ('offer','reminder','review','invoice-mail','website-receipt') OR j.kind LIKE 'offer-%' OR j.kind LIKE 'document-%' OR j.kind LIKE 'protocol-%' OR j.kind LIKE 'invoice-reminder-%' OR j.kind LIKE 'invoice-copy-%' OR j.kind LIKE 'reminder-%' OR j.kind LIKE 'portal-invite-%')";
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

/** @returns {Promise<{checked:number,problems:number,error:string|null}>} */
export async function syncMailDeliveries(env,now=Date.now(),{spacing=SPACING_MS}={}){
  await mailDeliverySchema(env);
  const config=await configuration(env,['resendKey']).catch(()=>null);
  if(!config?.resendKey||!config.emailVerified)return {checked:0,problems:0,error:null};
  const since=new Date(now-WINDOW_MS).toISOString(),firstLook=new Date(now-5*MINUTE).toISOString();
  const rows=(await env.DB.prepare("SELECT j.*,o.data FROM jobs j JOIN orders o ON o.id=j.order_id LEFT JOIN mail_delivery_checks c ON c.job_id=j.id WHERE o.synthetic=0 AND "+MAIL_KIND_SQL+" AND j.state IN ('sent','unknown') AND j.provider_id IS NOT NULL AND j.created_at>=? AND ((c.job_id IS NULL AND j.updated_at<=?) OR (c.next_check_at IS NOT NULL AND c.next_check_at<=?)) ORDER BY COALESCE(c.checked_at,0),j.created_at DESC LIMIT ?").bind(since,firstLook,now,BATCH).all()).results.filter(job=>isMailJob(job.kind));
  let checked=0,problems=0,error=null;
  for(const job of rows){
    if(checked)await pause(spacing);
    try{
      const result=await checkMailDelivery(env,job,await mailRecipient(env,job));
      await recordMailCheck(env,job,result,now);checked++;
      if(MAIL_PROBLEM_STATUSES.includes(result.providerStatus))problems++;
    }catch(failure){
      if(!(failure instanceof MailDeliveryError))throw failure;
      if(ACCOUNT_ERRORS.has(failure.code)){error=failure.message;break;}
      await recordMailCheck(env,job,{providerStatus:'unchecked',detail:failure.message},now,failure.code);checked++;
    }
  }
  await setting(env,'mailDeliveryCheck',{at:new Date(now).toISOString(),checked,problems,error});
  return {checked,problems,error};
}

const kindLabel=kind=>kind==='website-receipt'?'Eingangsbestätigung & Zugangsdaten':kind.startsWith('protocol-')?'Dokumenten-PDF':kind.startsWith('document-')?'Dokument zur Unterschrift':kind==='invoice-mail'?'Rechnung':kind.startsWith('invoice-reminder-')?'Zahlungserinnerung':kind.startsWith('invoice-copy-')?'Rechnungskopie':kind==='review'?'Bewertungsanfrage':kind==='reminder'||kind.startsWith('reminder-')?'Terminerinnerung':kind.startsWith('portal-invite-')?'Portal-Einladung':kind.startsWith('offer')?'Angebot & Termin':'E-Mail';

/** Stored state only; never contacts the provider. */
export async function mailDeliveryProblems(env){
  await mailDeliverySchema(env);
  const marks=MAIL_PROBLEM_STATUSES.map(()=>'?').join(',');
  const rows=(await env.DB.prepare(`SELECT c.job_id jobId,c.provider_status status,c.detail,c.checked_at checkedAt,j.kind,j.order_id orderId,o.wg,json_extract(o.data,'$.source.name') name FROM mail_delivery_checks c JOIN jobs j ON j.id=c.job_id JOIN orders o ON o.id=j.order_id WHERE c.acknowledged_at IS NULL AND o.synthetic=0 AND c.provider_status IN (${marks}) ORDER BY c.checked_at DESC LIMIT 20`).bind(...MAIL_PROBLEM_STATUSES).all()).results;
  const state=(await env.DB.prepare("SELECT value FROM settings WHERE key='mailDeliveryCheck'").first())?.value;
  const check=state?JSON.parse(state):null;
  return {problems:rows.map(row=>({...row,label:kindLabel(row.kind),checkedAt:new Date(row.checkedAt).toISOString()})),check};
}

export async function acknowledgeMailProblem(env,jobId,now=Date.now()){
  await mailDeliverySchema(env);
  const result=await env.DB.prepare('UPDATE mail_delivery_checks SET acknowledged_at=? WHERE job_id=? AND acknowledged_at IS NULL').bind(now,jobId).run();
  return result.meta.changes>0;
}

/** Latest stored check per job, for the transaction log. */
export async function mailChecksFor(env,jobIds){
  if(!jobIds.length)return {};
  await mailDeliverySchema(env);
  const rows=(await env.DB.prepare(`SELECT job_id,provider_status,checked_at,next_check_at FROM mail_delivery_checks WHERE job_id IN (${jobIds.map(()=>'?').join(',')})`).bind(...jobIds).all()).results;
  return Object.fromEntries(rows.map(row=>[row.job_id,{status:row.provider_status,checkedAt:new Date(row.checked_at).toISOString(),auto:row.next_check_at!==null}]));
}
