import {customerBrand} from './customer-brand.mjs';
import {configuration,protect,unprotect,getOrder} from '../src/worker.mjs';
import {need} from '../src/domain.mjs';
import {recordOperationIssue,assertRecordOperation} from '../src/record-compat.mjs';
import {prepareCustomerPassword,prepareCustomerInvite,customerPasswordText} from './customer-auth.mjs';
import {datenkernEnabled} from './datenkern-schalter.mjs';
import {customerAccountAccess} from './auth.mjs';

// Resend retains idempotency keys for 24h. Stop an hour earlier, including a
// process crash after fetch, rather than risk an additional customer email.
const SAFE_RETRY_MS=23*3600000,LEASE_MS=60000;
const timestamp=now=>new Date(now).toISOString();
export async function websiteReceiptSchema(env){
 await env.DB.batch([
  env.DB.prepare('CREATE TABLE IF NOT EXISTS website_intakes(website_id TEXT PRIMARY KEY,order_id TEXT NOT NULL,fingerprint TEXT NOT NULL,created_at TEXT NOT NULL)'),
  env.DB.prepare('CREATE TABLE IF NOT EXISTS website_receipts(order_id TEXT PRIMARY KEY,job_id TEXT UNIQUE NOT NULL,recipient TEXT NOT NULL,payload TEXT,first_attempt_at INTEGER,next_attempt_at INTEGER NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL)')
 ]);
}
export async function ensureWebsiteReceipt(env,order,now=Date.now()){
 if(order.synthetic||order.source?.intakeVersion!==1)return null;
 const email=String(order.source.email??'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||recordOperationIssue(order,'customer-communication'))return null;
 const jobId='website-receipt-'+order.id,at=timestamp(now);
 await env.DB.batch([
  env.DB.prepare("INSERT OR IGNORE INTO jobs(id,order_id,kind,state,created_at,updated_at,detail) VALUES(?,?,'website-receipt','queued',?,?,'Anfrage gespeichert; Eingangsbestätigung zum Versand vorgemerkt.')").bind(jobId,order.id,at,at),
  env.DB.prepare('INSERT OR IGNORE INTO website_receipts(order_id,job_id,recipient,next_attempt_at,created_at) VALUES(?,?,?,?,?)').bind(order.id,jobId,email,now,now)
 ]);
 return jobId;
}
export async function receiptStatus(env,orderId){
 const row=await env.DB.prepare("SELECT j.state FROM jobs j JOIN website_receipts r ON r.job_id=j.id WHERE r.order_id=?").bind(orderId).first();
 if(!row)return 'failed';
 if(row.state==='sent')return 'accepted';
 if(row.state==='pending')return 'unknown';
 if(['unknown','failed'].includes(row.state))return row.state;
 const config=await configuration(env,['resendKey']);
 return config.emailVerified&&config.sendApproved&&config.resendKey&&config.sender?'queued':'not_configured';
}
async function preparePayload(env,row,config,now){
 const order=await getOrder(env,row.order_id),email=String(order.source.email??'').trim().toLowerCase();
 need(email===row.recipient&&!recordOperationIssue(order,'customer-communication'),'Kundenakte oder Empfänger wurde verändert. Eingangsbestätigung bleibt gesperrt.',409);
 // The credential and the encrypted mail carrying its password are committed together,
 // so a crash cannot leave an account whose password no mail will ever contain.
 const destination='/kunde#'+order.id,login=customerAccountAccess(env,destination).url;
 const brand=await customerBrand(env);
 const build=(password,invite=null)=>{const access=invite?'Zugang einrichten (24 Stunden gültig, nur einmal nutzbar):\n'+invite+'\n\nDort legen Sie Ihr eigenes Passwort fest. Erst dann entsteht Ihr Kundenkonto.':password?customerPasswordText(env,email,password,destination):'Direkt zu Ihrer Anfrage:\n'+login+'\n\nMelden Sie sich mit Ihrer E-Mail-Adresse und Ihrem Passwort an. Passwort vergessen? Dort erhalten Sie einen neuen Zugang.';
  return {from:config.sender,to:[email],subject:'Anfrage eingegangen · '+brand.name+' '+order.wg,text:'Hallo '+order.source.name+',\n\nIhre unverbindliche '+(order.source.requestKind==='rundum-service'?'Rundum-Service-':'')+'Anfrage '+order.wg+' ist bei uns eingegangen. Wir prüfen Ihre Angaben und stimmen das individuelle Angebot mit Ihnen ab. Diese E-Mail bestätigt keinen verbindlichen Auftrag oder Termin. Vereinbarte Arbeiten beginnen erst nach Ihrer Freigabe.\n\n'+access+'\n\nSo geht es weiter:\n1. Im Kundenportal anmelden und Ihr eigenes Passwort festlegen.\n2. Fotos ergänzen, Wünsche und Besonderheiten mitteilen.\n3. Angebot prüfen und bei Zustimmung freigeben.\n4. Uhrzeit persönlich abstimmen und Termin bestätigen.\n5. Nach Abschluss die Rechnung im Portal öffnen und bezahlen.\n\nViele Grüße\n'+brand.name};};
 if(datenkernEnabled(env)){
  // Etappe 5 (Kundenweg): kein vorab angelegtes Passwort, kein Passwort per Mail. Link und Mail gemeinsam speichern.
  const invite=await prepareCustomerInvite(env,email,'website-receipt-'+order.id,now,destination);
  if(invite){
   const sealed=await protect(env,JSON.stringify(build(null,invite.url)));
   const [,stored]=await env.DB.batch([invite.statement,env.DB.prepare('UPDATE website_receipts SET payload=? WHERE job_id=? AND payload IS NULL AND EXISTS(SELECT 1 FROM auth_customer_setup_links WHERE token_hash=?)').bind(sealed,row.job_id,invite.tokenHash)]);
   if(stored.meta.changes)return sealed;
  }
  const plain=await protect(env,JSON.stringify(build(null)));
  await env.DB.prepare('UPDATE website_receipts SET payload=? WHERE job_id=? AND payload IS NULL').bind(plain,row.job_id).run();
  return plain;
 }
 const prepared=await prepareCustomerPassword(env,email,now);
 let encrypted=await protect(env,JSON.stringify(build(prepared?.password)));
 if(prepared){
  const [,stored]=await env.DB.batch([prepared.statement,env.DB.prepare('UPDATE website_receipts SET payload=? WHERE job_id=? AND payload IS NULL AND EXISTS(SELECT 1 FROM auth_customer_credentials WHERE email=? AND revision=?)').bind(encrypted,row.job_id,email,prepared.revision)]);
  if(stored.meta.changes)return encrypted;
  // Another account appeared meanwhile: send the plain login mail instead.
  encrypted=await protect(env,JSON.stringify(build(null)));
 }
 await env.DB.prepare('UPDATE website_receipts SET payload=? WHERE job_id=? AND payload IS NULL').bind(encrypted,row.job_id).run();
 return encrypted;
}
async function finish(env,row,state,detail,now,providerId=null,retry=false){
 await env.DB.batch([
  env.DB.prepare("UPDATE jobs SET state=?,provider_id=COALESCE(?,provider_id),detail=?,updated_at=? WHERE id=? AND state='pending'").bind(state,providerId,detail,timestamp(now),row.job_id),
  env.DB.prepare('UPDATE website_receipts SET lease_until=0,next_attempt_at=? WHERE job_id=?').bind(retry?now+60000:now+SAFE_RETRY_MS+1,row.job_id)
 ]);
}
export async function deliverWebsiteReceipts(env,now=Date.now(),onlyOrderId=null){
 // Recover the small commit→queue crash gap without emailing historical rows.
 const unqueued=(await env.DB.prepare("SELECT o.id FROM orders o LEFT JOIN website_receipts r ON r.order_id=o.id WHERE o.synthetic=0 AND json_extract(o.data,'$.source.intakeVersion')=1 AND r.order_id IS NULL AND json_extract(o.data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized') AND COALESCE(json_array_length(o.data,'$.documentCancellations'),0)=0 LIMIT 40").all()).results;
 for(const row of unqueued)await ensureWebsiteReceipt(env,await getOrder(env,row.id),now);
 const config=await configuration(env,['resendKey']);
 if(!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender)return;
 const rows=(await env.DB.prepare("SELECT r.*,j.state FROM website_receipts r JOIN jobs j ON j.id=r.job_id WHERE j.state IN ('queued','unknown','pending','failed') AND r.next_attempt_at<=? AND r.lease_until<=? AND (? IS NULL OR r.order_id=?) ORDER BY r.created_at LIMIT 10").bind(now,now,onlyOrderId,onlyOrderId).all()).results;
 for(const row of rows){
  if(row.first_attempt_at!==null&&now-row.first_attempt_at>=SAFE_RETRY_MS){
   await env.DB.prepare("UPDATE jobs SET state='unknown',detail='Anbieterergebnis unbestätigt; sichere Wiederholungsfrist abgelaufen. Keine neue E-Mail ausgelöst. Bitte beim Anbieter lesend klären.',updated_at=? WHERE id=? AND state IN ('unknown','pending')").bind(timestamp(now),row.job_id).run();continue;
  }
  const claimed=await env.DB.batch([
   env.DB.prepare("UPDATE website_receipts SET lease_until=?,attempts=attempts+1 WHERE job_id=? AND lease_until<=? AND next_attempt_at<=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND state IN ('queued','unknown','pending','failed'))").bind(now+LEASE_MS,row.job_id,now,now,row.job_id),
   env.DB.prepare("UPDATE jobs SET state='pending',updated_at=?,detail='Versand wird mit festem Wiederholungsschlüssel versucht; Zustellung unbestätigt.' WHERE id=? AND EXISTS(SELECT 1 FROM website_receipts WHERE job_id=? AND lease_until=?)").bind(timestamp(now),row.job_id,row.job_id,now+LEASE_MS)
  ]);
  if(!claimed[0].meta.changes)continue;
  let encrypted=row.payload;
  try{
   if(!encrypted)encrypted=await preparePayload(env,row,config,now);
   const payload=JSON.parse(await unprotect(env,encrypted));
   // Re-read synchronously after every awaited operation. A source edit can
   // reassign email while encryption or a previous read is pending. No await
   // separates this current recipient/restriction check from provider fetch.
   const currentRow=env.DB.sql.prepare('SELECT data,version FROM orders WHERE id=?').get(row.order_id);
   need(currentRow,'Auftrag nicht gefunden.',409);
   const current=JSON.parse(currentRow.data);
   assertRecordOperation(current,'customer-communication');
   need(String(current.source?.email??'').trim().toLowerCase()===row.recipient,'Empfänger wurde geändert.',409);
   env.DB.sql.prepare('UPDATE website_receipts SET first_attempt_at=COALESCE(first_attempt_at,?) WHERE job_id=?').run(now,row.job_id);
   const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':row.job_id},body:JSON.stringify(payload)});
   const remote=await response.json().catch(()=>null);
   if(response.ok&&typeof remote?.id==='string'&&remote.id.length>0&&remote.id.length<=256){await finish(env,row,'sent','Vom Versanddienst angenommen; die tatsächliche Zustellung ist noch nicht bestätigt.',now,remote.id);continue;}
   if(response.ok||response.status===429||response.status>=500){await finish(env,row,'unknown','Anbieterannahme nicht eindeutig bestätigt; Anfrage gespeichert. Wiederholung mit demselben Anbieter-Schlüssel innerhalb der sicheren Frist vorgemerkt.',now,null,true);continue;}
   await finish(env,row,'failed','Der Versanddienst hat die E-Mail nicht angenommen (HTTP '+response.status+'). Anfrage gespeichert. Nach Korrektur sicher erneut versuchen.',now);
  }catch(error){
   const blocked=error?.status===409;
   await finish(env,row,blocked?'failed':'unknown',blocked?'Versand gesperrt: Kundenakte oder Empfänger wurde verändert. Anfrage bleibt gespeichert.':'Versandergebnis unklar. Anfrage gespeichert; sichere Wiederholung mit demselben Anbieter-Schlüssel vorgemerkt.',now,null,!blocked);
  }
 }
}
export async function retryWebsiteReceipt(env,jobId,now=Date.now()){
 const row=await env.DB.prepare("SELECT r.*,j.state FROM website_receipts r JOIN jobs j ON j.id=r.job_id WHERE r.job_id=?").bind(jobId).first();
 need(row,'Eingangsbestätigung nicht gefunden.',404);
 need(['unknown','failed','queued'].includes(row.state)&&row.lease_until<=now,'Dieser Versand kann gerade nicht wiederholt werden.',409);
 need(row.first_attempt_at===null||now-row.first_attempt_at<SAFE_RETRY_MS,'Die sichere Wiederholungsfrist ist abgelaufen. Bitte den Anbieterstatus klären; keinen Doppelversand auslösen.',409);
 await env.DB.prepare('UPDATE website_receipts SET next_attempt_at=? WHERE job_id=?').bind(now,row.job_id).run();
 await deliverWebsiteReceipts(env,now,row.order_id);
 return {saved:true,emailStatus:await receiptStatus(env,row.order_id)};
}
