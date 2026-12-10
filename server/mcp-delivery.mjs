import {settings,unprotect} from '../src/worker.mjs';
import {checkMailDelivery,MailDeliveryError} from './mail-delivery-status.mjs';
import {qontoWriteStatus} from './qonto.mjs';
import {visible} from './mcp-visibility.mjs';

const stamp=value=>typeof value==='string'&&value.length<=40&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const reference=value=>typeof value==='string'&&value.length>0&&value.length<=256&&!/[\u0000-\u001f\u007f]/.test(value);
const states=new Set(['queued','pending','sent','unknown','failed','cancelled','paused']);
const mailKinds=['offer','reminder','review','invoice-mail','website-receipt'];
const families=['offer','document','protocol','invoice-reminder','invoice-copy','reminder','portal-invite'];
const mailKindSql="(j.kind IN ('offer','reminder','review','invoice-mail','website-receipt') OR "+families.map(kind=>"j.kind GLOB '"+kind+"-*'").join(' OR ')+')';
const kindOf=value=>mailKinds.includes(value)?value:families.find(kind=>String(value).startsWith(kind+'-'))??'unknown';
async function credential(env,sealed){
 const configured=typeof sealed==='string'&&sealed.length>0;
 if(!configured)return {configured:false,decryptable:false};
 try{return {configured:true,decryptable:Boolean((await unprotect(env,sealed)).trim())};}catch{return {configured:true,decryptable:false};}
}
function senderDomain(value){
 if(typeof value!=='string'||value.length>1000)return null;
 const match=/(?:^|<)([^\s<>@]+)@([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)>?$/i.exec(value.trim());
 return match&&match[2].includes('.')?match[2].toLowerCase():null;
}

// Only fixed categories leave the server. Provider errors can contain identifiers.
function issueCodes(message){
 /** @type {Array<[RegExp,string]>} */
 const categories=[
  [/invalid_grant|Freigabe abgelaufen oder widerrufen/iu,'google_reconnect'],
  [/OAuth-Webclient abgelehnt/iu,'google_client'],
  [/Google hat keinen verwendbaren Kalenderzugang/iu,'google_token'],
  [/Google-Leserechte|erneute Autorisierung/iu,'google_permissions'],
  [/Google|Kalender/iu,'calendar'],[/Qonto|Bankabgleich/iu,'qonto'],
  [/WhatsApp/iu,'whatsapp'],[/Postfach|E-Mail-Zustellprüfung/iu,'mailbox'],
  [/Beleg|Lieferantenentw/iu,'receipts'],[/Versand|Kunden-E-Mail/iu,'delivery'],
  [/Rechnungsabgleich|Buchung/iu,'accounting'],[/Cloud-Suchindex/iu,'cloud']
 ];
 return [...new Set(String(message??'').split(' · ').filter(Boolean).map(part=>categories.find(([pattern])=>pattern.test(part))?.[1]??'other'))];
}

export async function readConnections(env){
 const saved=await settings(env);
 const [hub,resend]=await Promise.all([credential(env,saved.hubKey),credential(env,saved.resendKey)]);
 const domain=senderDomain(saved.sender),mailReady=resend.decryptable&&saved.emailVerified===true&&saved.sendApproved===true&&Boolean(domain);
 const mailboxAvailable=Boolean(await env.DB.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mailbox_accounts'").first());
 const accounts=mailboxAvailable?(await env.DB.prepare('SELECT id,password,imap_secure,smtp_secure,sync_approved,imap_verified_at,smtp_verified_at,last_sync_at,last_sync_error FROM mailbox_accounts ORDER BY id LIMIT 51').all()).results:[];
 const mailboxes=await Promise.all(accounts.slice(0,50).map(async account=>({accountId:account.id,password:await credential(env,account.password),imapTls:account.imap_secure===1?'implicit':'starttls-required',smtpTls:account.smtp_secure===1?'implicit':'starttls-required',syncApproved:account.sync_approved===1,imapVerifiedAt:stamp(account.imap_verified_at),smtpVerifiedAt:stamp(account.smtp_verified_at),lastSyncAt:stamp(account.last_sync_at),lastSyncFailed:Boolean(account.last_sync_error)})));
 const tables=new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('calendar_sources','whatsapp_settings','whatsapp_document_sources')").all()).results.map(row=>row.name));
 const calendarCounts=tables.has('calendar_sources')?await env.DB.prepare('SELECT COUNT(*) total,COALESCE(SUM(enabled=1),0) enabled,MAX(last_success_at) last_success_at FROM calendar_sources').first():null;
 const whatsapp=tables.has('whatsapp_settings')?await env.DB.prepare('SELECT phone_number_id,access_token,app_secret,verify_token,verified_at,last_received_at,last_error FROM whatsapp_settings WHERE id=1').first():null;
 const importSources=tables.has('whatsapp_document_sources')?(await env.DB.prepare('SELECT COUNT(*) n FROM whatsapp_document_sources WHERE synthetic=0 AND enabled=1').first()).n:0;
 const [calendarRefresh,whatsappAccess]=await Promise.all([credential(env,saved.calendarRefreshToken),credential(env,whatsapp?.access_token)]);
 return {
  source:'stored-panel-configuration',mode:'read-only',retrievedAt:new Date().toISOString(),providerReadPerformed:false,
  qonto:{storedVerified:saved.qontoVerified===true,writeObservations:saved.qontoVerified?(await qontoWriteStatus(env).catch(()=>[])).map(({scope,state,at})=>({scope,state,at})):[]},
  website:{credential:hub,storedVerified:saved.hubVerified===true,checkedAt:stamp(saved.websiteCheckedAt),numberAudit:saved.numberAudit===true},
  email:{provider:'resend',credential:resend,senderConfigured:Boolean(domain),senderDomain:domain,storedVerified:saved.emailVerified===true,checkedAt:stamp(saved.emailCheckedAt),sendApproved:saved.sendApproved===true,firstReceiptConfigured:mailReady,configurationOnly:true},
  customerAccount:{enabled:env.CUSTOMER_ACCESS_APPROVED==='true',passwordLogin:true,setupEmailConfigured:mailReady},
  calendar:{oauthConnected:saved.calendarOAuth===true,storedVerified:saved.calendarVerified===true,additionalReadApproved:saved.calendarReadApproved===true,refreshCredential:calendarRefresh,workCalendarSelected:Boolean(saved.calendarId),sourceIssues:tables.has('calendar_sources')?[...new Set((await env.DB.prepare('SELECT DISTINCT last_error FROM calendar_sources WHERE enabled=1 AND last_error IS NOT NULL').all()).results.flatMap(row=>issueCodes(row.last_error)))]:[],additionalSources:calendarCounts?.total??0,enabledSources:calendarCounts?.enabled??0,lastAdditionalSyncAt:stamp(calendarCounts?.last_success_at),configurationOnly:true},
  whatsapp:{credential:whatsappAccess,phoneConfigured:Boolean(whatsapp?.phone_number_id),appSecretConfigured:Boolean(whatsapp?.app_secret),webhookTokenConfigured:Boolean(whatsapp?.verify_token),storedVerifiedAt:stamp(whatsapp?.verified_at),lastInboundAt:stamp(whatsapp?.last_received_at),lastCheckFailed:Boolean(whatsapp?.last_error),reviewMode:env.WHATSAPP_REVIEW_MODE==='true',automaticReceiptSources:importSources,configurationOnly:true},
  background:{standalone:env.STANDALONE_AUTH==='true',lastAttemptAt:stamp(saved.lastScheduledAttempt),lastSuccessAt:stamp(saved.lastScheduledAt),lastAttemptFailed:Boolean(saved.lastScheduledError),issues:issueCodes(saved.lastScheduledError),lastBusinessRunAt:stamp(saved.lastBackgroundAt),lastBusinessRunFailed:Boolean(saved.lastBackgroundError),scheduledBusinessMailApproved:saved.backgroundApproved===true,firstReceiptRequiresBackgroundApproval:false},
  mailboxes,mailboxCoverage:{available:mailboxAvailable,limit:50,hasMore:accounts.length>50},
  detail:'Gespeicherte Konfiguration und frühere Prüfzeitpunkte. Es wurde kein Anbieter neu geprüft, keine Nachricht versendet und keine Einstellung geändert.'
 };
}

export async function readEmailDeliveries(env,args){
 const limit=Number.isInteger(args.limit)&&args.limit>=1&&args.limit<=50?args.limit:20,offset=Number.isInteger(args.offset)&&args.offset>=0&&args.offset<=100000?args.offset:0,wg=typeof args.wg==='string'?args.wg:'';
 const rows=(await env.DB.prepare(`SELECT j.id,j.kind,j.state,j.provider_id,j.created_at,j.updated_at,o.wg FROM jobs j JOIN orders o ON o.id=j.order_id WHERE ${visible} AND ${mailKindSql} AND (?='' OR o.wg=?) ORDER BY j.created_at DESC,j.id LIMIT ? OFFSET ?`).bind(wg,wg,limit+1,offset).all()).results;
 return {items:rows.slice(0,limit).map(row=>({jobId:row.id,wg:row.wg,kind:kindOf(row.kind),state:states.has(row.state)?row.state:'unknown',createdAt:stamp(row.created_at),updatedAt:stamp(row.updated_at),providerReferenceAvailable:reference(row.provider_id),providerCheckAvailable:['sent','unknown'].includes(row.state)&&reference(row.provider_id),providerAcceptanceRecorded:row.state==='sent',deliveryStatus:'not_checked'})),nextOffset:rows.length>limit?offset+limit:null,source:'stored-panel-state',mode:'read-only',retrievedAt:new Date().toISOString(),coverage:'order-mail-jobs',detail:'Gespeicherte auftragsbezogene Mailjobs. Anbieterannahme ist keine Zustellbestätigung. SMTP-Postfachsendungen und separat angeforderte Kontocodes sind nicht Teil dieser Liste.'};
}

const originalRecipient=`COALESCE((SELECT recipient FROM protocol_deliveries WHERE job_id=j.id),(SELECT recipient FROM acceptance_deliveries WHERE job_id=j.id),(SELECT recipient FROM invoice_deliveries WHERE job_id=j.id),(SELECT recipient FROM website_receipts WHERE job_id=j.id),json_extract(o.data,'$.source.email'))`;
function deliveryRow(env,jobId){
 return env.DB.sql.prepare(`SELECT j.id,j.order_id,j.kind,j.state,j.provider_id,${originalRecipient} recipient FROM jobs j JOIN orders o ON o.id=j.order_id WHERE j.id=? AND ${visible} AND ${mailKindSql}`).get(jobId);
}
const errors={
 not_found:'Für diese Referenz ist kein freigegebener Versandnachweis verfügbar.',
 no_provider_reference:'Es liegt keine bestätigte Anbieterreferenz vor. Kein Anbieterabruf und kein Neuversand ausgelöst.',
 not_checkable:'Dieser gespeicherte Versandstatus erlaubt keine sichere Anbieterprüfung. Kein Neuversand ausgelöst.',
 credential_missing:'Der Zugang zum E-Mail-Anbieter fehlt. Die Nachricht bleibt unverändert.',
 credential_unreadable:'Der gespeicherte Anbieterzugang kann nicht sicher gelesen werden. Die Nachricht bleibt unverändert.',
 provider_read_forbidden:'Der vorhandene Resend-Zugang erlaubt diese Zustellprüfung nicht. Die Leseberechtigung muss beim Anbieter geprüft werden.',
 provider_not_found:'Die gespeicherte Versandreferenz wurde mit dem aktuellen Anbieterzugang nicht gefunden. Die Zustellung bleibt unbestätigt.',
 provider_rate_limited:'Der Anbieter begrenzt Statusabfragen. Später erneut lesend prüfen; keine neue E-Mail senden.',
 provider_timeout:'Die Anbieterprüfung hat nicht rechtzeitig geantwortet. Der Versand bleibt unverändert und die Zustellung unbestätigt.',
 provider_unavailable:'Der Anbieterstatus ist derzeit nicht lesbar. Der Versand bleibt unverändert und die Zustellung unbestätigt.',
 invalid_provider_response:'Der Anbieter hat keine gültige Statusantwort geliefert. Die Zustellung bleibt unbestätigt.',
 provider_mismatch:'Die Anbieterantwort passt nicht eindeutig zur gespeicherten E-Mail und ihrem Empfänger. Keine Zustellung bestätigt.',
 record_changed:'Der zugeordnete Datensatz wurde während der Prüfung geändert oder gesperrt. Kein Anbieterergebnis ausgegeben.'
};
export async function checkEmailDelivery(env,jobId){
 let providerRequestMade=false;
 const result=(ok,code,extra={})=>({ok,code,...extra,detail:ok?extra.detail:errors[code],checkedAt:new Date().toISOString(),source:providerRequestMade?'live-provider-read':'stored-panel-state',mode:'read-only',providerRequestMade});
 if(!reference(jobId))return result(false,'not_found');
 const row=deliveryRow(env,jobId);if(!row)return result(false,'not_found');
 if(!reference(row.provider_id))return result(false,'no_provider_reference');
 if(!['sent','unknown'].includes(row.state))return result(false,'not_checkable');
 const guard=()=>{
  const current=deliveryRow(env,jobId);
  if(!current||['id','order_id','kind','state','provider_id','recipient'].some(key=>current[key]!==row[key]))throw new MailDeliveryError('record_changed',errors.record_changed,409);
 };
 try{
  const checked=await checkMailDelivery(env,row,row.recipient,{guard:()=>{guard();providerRequestMade=true;}});
  guard();
  return result(true,'checked',{providerStatus:checked.providerStatus,detail:checked.detail});
 }catch(error){
  try{guard();}catch{return result(false,'record_changed');}
  return result(false,error instanceof MailDeliveryError&&Object.hasOwn(errors,error.code)?error.code:'provider_unavailable');
 }
}
