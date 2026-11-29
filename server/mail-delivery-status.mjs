import {AppError,need} from '../src/domain.mjs';
import {configuration} from '../src/worker.mjs';
import {isMailJob} from '../src/website-intake.mjs';

const details={
  sent:'An den Versanddienst übergeben. Die Zustellung ist noch nicht bestätigt.',
  delivered:'Vom empfangenden Mailserver angenommen. Ob die E-Mail im Posteingang oder Spamordner liegt, ist nicht feststellbar.',
  delivery_delayed:'Die Zustellung verzögert sich beim Empfänger. Keine neue E-Mail auslösen; den vorhandenen Versand erneut prüfen.',
  bounced:'Nicht zugestellt: Der empfangende Mailserver hat die E-Mail abgewiesen. Bitte die Kundenadresse prüfen, bevor erneut versendet wird.',
  suppressed:'Versand unterdrückt: Der Versanddienst meldet für diese E-Mail eine gesperrte Empfängeradresse. Bitte Adresse und Sperrgrund beim Anbieter prüfen.',
  complained:'Der Empfänger hat die E-Mail als Spam gemeldet. Keine weitere E-Mail ohne Klärung versenden.',
  failed:'Der Versanddienst meldet einen fehlgeschlagenen Versand. Bitte den Grund beim Anbieter prüfen; keine automatische Wiederholung.',
  scheduled:'Der Versanddienst hat die E-Mail vorgemerkt. Sie ist noch nicht zugestellt.',
  canceled:'Der vorgemerkte Versand wurde abgebrochen. Es wird keine neue E-Mail ausgelöst.',
  opened:'Der Versanddienst meldet ein Öffnungsereignis. Das beweist weder persönliches Lesen noch die Ablage im Posteingang.',
  clicked:'Der Versanddienst meldet ein Klickereignis. Das beweist weder eine persönliche Bestätigung noch die Ablage im Posteingang.'
};

// A verified provider ID resolves an uncertain request without making it retryable.
// The caller may persist state/detail while preserving the job and its provider ID.
export class MailDeliveryError extends AppError{
  constructor(code,message,status=502){super(message,status);this.code=code;}
}
/** @param {{guard?:()=>void}} [options] */
export async function checkMailDelivery(env,job,recipient,options={}){
  if(!(job&&['unknown','sent'].includes(job.state)&&typeof job.provider_id==='string'&&job.provider_id.length>0&&job.provider_id.length<=256))throw new MailDeliveryError('not_checkable','Für diese E-Mail liegt keine prüfbare Versandbestätigung vor.',409);
  const expected=String(recipient??'').trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(expected))throw new MailDeliveryError('not_checkable','Die Empfängeradresse für den Versandabgleich fehlt.',409);
  let config;try{config=await configuration(env,['resendKey']);}catch{throw new MailDeliveryError('credential_unreadable','Der Zugang zum E-Mail-Anbieter kann nicht sicher gelesen werden.',503);}
  if(!config.resendKey)throw new MailDeliveryError('credential_missing','Der Zugang zum E-Mail-Anbieter fehlt.',409);
  let response;
  options.guard?.();
  try{
    response=await fetch('https://api.resend.com/emails/'+encodeURIComponent(job.provider_id),{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+config.resendKey}});
  }catch(error){
    throw new MailDeliveryError(['TimeoutError','AbortError'].includes(error?.name)?'provider_timeout':'provider_unavailable','Der Zustellstatus konnte nicht gelesen werden. Der bisherige Versand bleibt unverändert.');
  }
  options.guard?.();
  if([401,403].includes(response.status))throw new MailDeliveryError('provider_read_forbidden','Der vorhandene Resend-Zugang erlaubt diese Zustellprüfung nicht. Leseberechtigung beim Anbieter prüfen.');
  if(response.status===404)throw new MailDeliveryError('provider_not_found','Die Versandreferenz ist mit dem aktuellen Resend-Zugang nicht auffindbar. Älteren Anbieterzugang prüfen; die Zustellung bleibt unbestätigt.',404);
  if(response.status===429)throw new MailDeliveryError('provider_rate_limited','Der Versanddienst begrenzt derzeit Statusabfragen. Später erneut lesend prüfen.');
  if(!response.ok)throw new MailDeliveryError('provider_unavailable','Der Zustellstatus konnte nicht gelesen werden. Der bisherige Versand bleibt unverändert.');
  const remote=await response.json().catch(()=>null);
  options.guard?.();
  if(!remote||typeof remote!=='object'||Array.isArray(remote))throw new MailDeliveryError('invalid_provider_response','Der Versanddienst hat keine gültige Statusantwort geliefert.',409);
  if(!(remote.id===job.provider_id&&Array.isArray(remote.to)&&remote.to.some(value=>typeof value==='string'&&value.trim().toLowerCase()===expected)))throw new MailDeliveryError('provider_mismatch','Die Anbieterantwort gehört nicht eindeutig zu dieser E-Mail und Empfängeradresse.',409);
  const providerStatus=typeof remote.last_event==='string'&&Object.hasOwn(details,remote.last_event)?remote.last_event:'unknown';
  const multipleRecipients=remote.to.length>1||(Array.isArray(remote.cc)&&remote.cc.length>0)||(Array.isArray(remote.bcc)&&remote.bcc.length>0);
  const detail=(details[providerStatus]??'Der Versanddienst kennt die E-Mail, meldet aber keinen eindeutigen Zustellstatus. Keine neue E-Mail auslösen.')+(multipleRecipients?' Diese E-Mail hat mehrere Empfänger; der letzte Anbieterstatus belegt nicht die Zustellung an jeden Einzelnen.':'');
  return {state:'sent',providerStatus,detail};
}

/** Stored recipient of a mail job; falls back to the order's customer address. */
export async function mailRecipient(env,job){
  const id=job.id,recipient=await env.DB.prepare('SELECT recipient FROM protocol_deliveries WHERE job_id=? UNION ALL SELECT recipient FROM acceptance_deliveries WHERE job_id=? UNION ALL SELECT recipient FROM invoice_deliveries WHERE job_id=? UNION ALL SELECT recipient FROM website_receipts WHERE job_id=?').bind(id,id,id,id).first();
  return recipient?.recipient??JSON.parse(job.data).source?.email;
}

export async function readMailDelivery(env,id){
  need(typeof id==='string'&&id.length>0&&id.length<=256,'Versandnachweis nicht gefunden.',404);
  const job=await env.DB.prepare('SELECT j.*,o.data,o.synthetic FROM jobs j JOIN orders o ON o.id=j.order_id WHERE j.id=?').bind(id).first();
  need(job&&job.synthetic===0&&isMailJob(job.kind),'Versandnachweis nicht gefunden.',404);
  const result=await checkMailDelivery(env,job,await mailRecipient(env,job));
  return {providerStatus:result.providerStatus,detail:result.detail,checkedAt:new Date().toISOString()};
}
