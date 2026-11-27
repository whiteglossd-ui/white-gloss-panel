// Elektronische Widerrufsfunktion (§ 356a BGB): zweistufig, ohne Skript, mit Eingangsbestätigung per E-Mail.
// Erklärungen werden nur angefügt, nie geändert oder gelöscht (Trigger). Die Bestätigung geht über denselben
// freigegebenen Versandweg wie die Anfragebestätigung, mit festem Wiederholungsschlüssel gegen Doppelversand.
import {randomUUID} from 'node:crypto';
import {AppError,need,text} from '../src/domain.mjs';
import {getOrder,configuration,protect,unprotect} from '../src/worker.mjs';
import {digest,limited} from './auth.mjs';
import {isTrashedOrder} from '../src/order-trash.mjs';
import {recordOperationIssue} from '../src/record-compat.mjs';
import {COMPANY} from '../src/company.mjs';
import {portalNotice} from './chat.mjs';

export const STATEMENT='Hiermit widerrufe ich den von mir abgeschlossenen Vertrag über die Fahrzeugaufbereitung.';
const BASE='/api/portal/widerruf';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTRACT=['Angenommen','Termin verbindlich','In Arbeit','Erledigt','Bezahlt'];
const SAFE_RETRY_MS=23*3600000,LEASE_MS=60000;
const normal=value=>String(value??'').trim().toLowerCase();
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const berlin=ms=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'long',timeStyle:'medium'}).format(new Date(ms));
const isContract=o=>!o.synthetic&&!isTrashedOrder(o)&&(Boolean(o.acceptance)||CONTRACT.includes(o.status));

export async function withdrawalSchema(env){
  await env.DB.batch([
    "CREATE TABLE IF NOT EXISTS portal_withdrawals(id TEXT PRIMARY KEY,order_id TEXT NOT NULL,wg TEXT NOT NULL,customer_email TEXT NOT NULL,customer_name TEXT NOT NULL,contact_email TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',statement TEXT NOT NULL,received_at INTEGER NOT NULL,content_hash TEXT NOT NULL)",
    'CREATE UNIQUE INDEX IF NOT EXISTS portal_withdrawals_order ON portal_withdrawals(order_id)',
    "CREATE TRIGGER IF NOT EXISTS no_portal_withdrawal_delete BEFORE DELETE ON portal_withdrawals BEGIN SELECT RAISE(ABORT,'Widerrufserklärungen werden nicht gelöscht'); END",
    "CREATE TRIGGER IF NOT EXISTS no_portal_withdrawal_update BEFORE UPDATE ON portal_withdrawals BEGIN SELECT RAISE(ABORT,'Widerrufserklärungen werden nicht geändert'); END",
    "CREATE TABLE IF NOT EXISTS portal_withdrawal_receipts(withdrawal_id TEXT PRIMARY KEY,recipient TEXT NOT NULL,payload TEXT,state TEXT NOT NULL DEFAULT 'queued',detail TEXT NOT NULL DEFAULT '',provider_id TEXT,first_attempt_at INTEGER,next_attempt_at INTEGER NOT NULL,lease_until INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL)",
    'CREATE TABLE IF NOT EXISTS portal_withdrawal_reviews(withdrawal_id TEXT PRIMARY KEY REFERENCES portal_withdrawals(id),reviewed_at TEXT NOT NULL,actor TEXT NOT NULL)',
    "CREATE TRIGGER IF NOT EXISTS no_portal_withdrawal_review_delete BEFORE DELETE ON portal_withdrawal_reviews BEGIN SELECT RAISE(ABORT,'Widerrufsprüfungen werden nicht gelöscht'); END",
    "CREATE TRIGGER IF NOT EXISTS no_portal_withdrawal_review_update BEFORE UPDATE ON portal_withdrawal_reviews BEGIN SELECT RAISE(ABORT,'Widerrufsprüfungen werden nicht geändert'); END"
  ].map(sql=>env.DB.prepare(sql)));
}

export function receiptText(w){
  return 'Hallo '+w.name+',\n\nwir bestätigen den Eingang Ihrer Widerrufserklärung.\n\nInhalt Ihrer Erklärung:\n'+STATEMENT+'\nAuftrag: '+w.wg+'\nName: '+w.name+'\nE-Mail für diese Bestätigung: '+w.contactEmail+(w.note?'\nIhre Mitteilung: '+w.note:'')+'\n\nEingang: '+berlin(w.receivedAt)+' (Ortszeit Deutschland), '+new Date(w.receivedAt).toISOString()+' (UTC)\n\nDiese E-Mail bestätigt nur den Eingang Ihrer Erklärung. Wir prüfen sie und melden uns bei Ihnen. Bitte bewahren Sie diese E-Mail auf.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing';
}

const page=(title,body,status=200)=>new Response('<!doctype html><html lang="de" data-area="customer"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+esc(title)+' · White Gloss</title><script src="/theme.js"></script><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/kunde.css"><link rel="stylesheet" href="/surface.css"><link rel="stylesheet" href="/withdrawal.css"></head><body class="portal-page"><main class="portal-withdrawal-page"><h1>'+esc(title)+'</h1>'+body+'<p><a href="/kunde">Zurück zum Kundenportal</a></p></main></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});

async function ownContracts(env,email){
  const rows=(await env.DB.prepare("SELECT id,wg,status,data FROM orders WHERE synthetic=0 AND lower(trim(json_extract(data,'$.source.email')))=? ORDER BY updated_at DESC LIMIT 100").bind(email).all()).results;
  return rows.map(r=>({...JSON.parse(r.data),id:r.id,wg:r.wg,status:r.status})).filter(isContract);
}
async function ownContract(env,email,orderId){
  need(UUID.test(orderId),'Bitte einen Auftrag auswählen.');
  const o=await getOrder(env,orderId);
  need(!o.synthetic&&!isTrashedOrder(o)&&normal(o.source?.email)===email,'Dieser Auftrag gehört zu einem anderen Kundenkonto.',403);
  need(isContract(o),'Für diesen Auftrag besteht noch kein Vertrag, den Sie hier widerrufen können.',409);
  return o;
}
async function readForm(request,url){
  need(request.headers.get('origin')===url.origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'),'Formulareingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<6000,'Anfrage zu groß.',413);
  const p=new URLSearchParams(raw),f={orderId:String(p.get('orderId')??''),name:text(p.get('name'),180),contactEmail:normal(p.get('contactEmail')),note:text(p.get('note'),500)};
  need(UUID.test(f.orderId),'Bitte einen Auftrag auswählen.');
  need(f.name.length>=2,'Bitte geben Sie Ihren Namen an.');
  need(EMAIL.test(f.contactEmail)&&f.contactEmail.length<=254,'Bitte geben Sie eine gültige E-Mail-Adresse für die Bestätigung an.');
  return f;
}
const hidden=f=>['orderId','name','contactEmail','note'].map(k=>'<input type="hidden" name="'+k+'" value="'+esc(f[k])+'">').join('');

function formPage(orders,email,name){
  if(!orders.length)return page('Vertrag widerrufen','<p>Zu Ihrem Konto gibt es keinen Vertrag, den Sie hier widerrufen können. Bitte melden Sie sich bei uns: '+esc(COMPANY.phone)+' · '+esc(COMPANY.email)+'.</p>');
  const list=orders.map((o,i)=>'<label><input type="radio" name="orderId" value="'+esc(o.id)+'" required'+(orders.length===1&&i===0?' checked':'')+'> '+esc(o.wg)+' · '+esc(o.source?.vehicle??'')+' · '+esc(o.status)+'</label>').join('<br>');
  return page('Vertrag widerrufen','<p>Schritt 1 von 2: Wählen Sie den Vertrag und prüfen Sie Ihre Angaben.</p><form method="post" action="'+BASE+'/pruefen"><fieldset><legend>Vertrag</legend>'+list+'</fieldset><p><label>Ihr Name<br><input name="name" required maxlength="180" autocomplete="name" value="'+esc(name)+'"></label></p><p><label>E-Mail für die Eingangsbestätigung<br><input type="email" name="contactEmail" required maxlength="254" autocomplete="email" value="'+esc(email)+'"></label></p><p><label>Mitteilung (freiwillig)<br><textarea name="note" maxlength="500" rows="3"></textarea></label></p><p>Ihre Erklärung: <strong>'+esc(STATEMENT)+'</strong></p><button type="submit">Weiter zur Prüfung</button></form>');
}
function reviewPage(f,order){
  return page('Widerruf prüfen und bestätigen','<p>Schritt 2 von 2: Bitte prüfen Sie Ihre Angaben. Der Widerruf wird erst mit dem Klick auf „Widerruf bestätigen“ abgeschickt.</p><dl><dt>Vertrag</dt><dd>'+esc(order.wg)+' · '+esc(order.source?.vehicle??'')+'</dd><dt>Name</dt><dd>'+esc(f.name)+'</dd><dt>E-Mail für die Bestätigung</dt><dd>'+esc(f.contactEmail)+'</dd>'+(f.note?'<dt>Mitteilung</dt><dd>'+esc(f.note)+'</dd>':'')+'<dt>Erklärung</dt><dd>'+esc(STATEMENT)+'</dd></dl><form method="post" action="'+BASE+'/bestaetigen">'+hidden(f)+'<button type="submit">Widerruf bestätigen</button></form><p><a href="'+BASE+'">Angaben ändern</a></p>');
}
const STATE_TEXT={queued:'Die Bestätigungs-E-Mail wird vorbereitet und versendet.',pending:'Der Versand der Bestätigungs-E-Mail läuft. Eine Zustellung ist noch nicht bestätigt.',sent:'Die Bestätigungs-E-Mail wurde vom Versanddienst angenommen. Ob sie bei Ihnen eingegangen ist, ist noch nicht bestätigt.',unknown:'Der Versand der Bestätigungs-E-Mail ist noch nicht eindeutig bestätigt. Ihr Widerruf ist gespeichert.',failed:'Die Bestätigungs-E-Mail konnte noch nicht versendet werden. Ihr Widerruf ist gespeichert; wir klären das mit Ihnen.'};
async function receiptPage(env,w){
  const r=await env.DB.prepare('SELECT state FROM portal_withdrawal_receipts WHERE withdrawal_id=?').bind(w.id).first();
  return page('Widerruf eingegangen','<p>Ihr Widerruf ist bei uns eingegangen und gespeichert.</p><dl><dt>Eingang</dt><dd>'+esc(berlin(w.received_at))+' (Ortszeit Deutschland), '+esc(new Date(w.received_at).toISOString())+' (UTC)</dd><dt>Vertrag</dt><dd>'+esc(w.wg)+'</dd><dt>Name</dt><dd>'+esc(w.customer_name)+'</dd><dt>Erklärung</dt><dd>'+esc(w.statement)+'</dd></dl><p>'+esc(STATE_TEXT[r?.state]??STATE_TEXT.unknown)+' Bestätigung an: '+esc(w.contact_email)+'</p><p>Bitte speichern oder drucken Sie diese Seite als Nachweis.</p>');
}
const see=(url,id)=>Response.redirect(new URL(BASE+'/eingang?id='+id,url.origin),303);

export async function handleWithdrawal(env,request,identity,isOwner){
  const url=new URL(request.url),path=url.pathname,now=Date.now();
  if(path!==BASE&&!path.startsWith(BASE+'/'))return null;
  try{
    need(!isOwner,'Betreibervorschau: Den Widerruf löst nur der Kunde selbst aus.',403);
    const email=normal(identity);
    if(request.method==='GET'&&path===BASE){
      const orders=await ownContracts(env,email);
      return formPage(orders,email,orders.find(o=>o.source?.name)?.source.name??'');
    }
    if(request.method==='GET'&&path===BASE+'/eingang'){
      const id=url.searchParams.get('id')??'';need(UUID.test(id),'Widerruf nicht gefunden.',404);
      const w=await env.DB.prepare('SELECT * FROM portal_withdrawals WHERE id=?').bind(id).first();
      need(w&&w.customer_email===email,'Widerruf nicht gefunden.',404);
      return await receiptPage(env,w);
    }
    need(request.method==='POST'&&[BASE+'/pruefen',BASE+'/bestaetigen'].includes(path),'Funktion nicht gefunden.',404);
    need(!await limited(env,'withdrawal:'+email,now,10),'Zu viele Anfragen in kurzer Zeit. Bitte später erneut versuchen.',429);
    const f=await readForm(request,url),order=await ownContract(env,email,f.orderId);
    if(path===BASE+'/pruefen')return reviewPage(f,order);
    const existing=await env.DB.prepare('SELECT id FROM portal_withdrawals WHERE order_id=?').bind(order.id).first();
    if(existing)return see(url,existing.id);
    const id=randomUUID(),hash=digest(JSON.stringify([id,order.id,order.wg,f.name,f.contactEmail,f.note,STATEMENT,now]));
    try{
      await env.DB.batch([
        env.DB.prepare('INSERT INTO portal_withdrawals(id,order_id,wg,customer_email,customer_name,contact_email,note,statement,received_at,content_hash) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,order.id,order.wg,email,f.name,f.contactEmail,f.note,STATEMENT,now,hash),
        env.DB.prepare('INSERT INTO portal_withdrawal_receipts(withdrawal_id,recipient,next_attempt_at,created_at) VALUES(?,?,?,?)').bind(id,f.contactEmail,now,now)
      ]);
    }catch(error){
      const again=await env.DB.prepare('SELECT id FROM portal_withdrawals WHERE order_id=?').bind(order.id).first();
      if(again)return see(url,again.id);
      throw error;
    }
    await portalNotice(env,order.id,'Vertragswiderruf über das Kundenportal eingegangen ('+berlin(now)+'). Bitte umgehend prüfen.',now).catch(()=>null);
    await deliverWithdrawalReceipts(env,now,id).catch(()=>null);
    return see(url,id);
  }catch(error){
    if(error instanceof AppError)return page('Hinweis','<p role="alert">'+esc(error.message)+'</p><p><a href="'+BASE+'">Zurück zum Widerruf</a></p>',error.status??400);
    throw error;
  }
}

async function settle(env,id,state,detail,next,providerId=null){
  await env.DB.prepare('UPDATE portal_withdrawal_receipts SET state=?,detail=?,provider_id=COALESCE(?,provider_id),lease_until=0,next_attempt_at=? WHERE withdrawal_id=?').bind(state,detail,providerId,next,id).run();
}
async function buildPayload(env,row,config){
  const w=await env.DB.prepare('SELECT * FROM portal_withdrawals WHERE id=?').bind(row.withdrawal_id).first();
  need(w&&normal(w.contact_email)===row.recipient,'Empfänger passt nicht zur Erklärung.',409);
  need(!recordOperationIssue(await getOrder(env,w.order_id),'customer-communication'),'Kundenakte ist gesperrt.',409);
  return {from:config.sender,to:[row.recipient],subject:'Eingangsbestätigung Ihres Widerrufs · White Gloss '+w.wg,text:receiptText({wg:w.wg,name:w.customer_name,contactEmail:w.contact_email,note:w.note,receivedAt:w.received_at})};
}
export async function deliverWithdrawalReceipts(env,now=Date.now(),onlyId=null){
  const config=await configuration(env,['resendKey']);
  if(!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender)return;
  const rows=(await env.DB.prepare("SELECT * FROM portal_withdrawal_receipts WHERE state IN ('queued','unknown','pending','failed') AND next_attempt_at<=? AND lease_until<=? AND (? IS NULL OR withdrawal_id=?) ORDER BY created_at LIMIT 10").bind(now,now,onlyId,onlyId).all()).results;
  for(const row of rows){
    if(row.first_attempt_at!==null&&now-row.first_attempt_at>=SAFE_RETRY_MS){await settle(env,row.withdrawal_id,'unknown','Anbieterergebnis unbestätigt; sichere Wiederholungsfrist abgelaufen. Keine neue E-Mail ausgelöst. Bitte beim Anbieter lesend klären.',now+SAFE_RETRY_MS*1000);continue;}
    const claim=await env.DB.prepare("UPDATE portal_withdrawal_receipts SET lease_until=?,attempts=attempts+1,state='pending' WHERE withdrawal_id=? AND lease_until<=? AND next_attempt_at<=? AND state IN ('queued','unknown','pending','failed')").bind(now+LEASE_MS,row.withdrawal_id,now,now).run();
    if(!claim.meta.changes)continue;
    try{
      let encrypted=row.payload;
      if(!encrypted){encrypted=await protect(env,JSON.stringify(await buildPayload(env,row,config)));await env.DB.prepare('UPDATE portal_withdrawal_receipts SET payload=? WHERE withdrawal_id=? AND payload IS NULL').bind(encrypted,row.withdrawal_id).run();}
      const payload=JSON.parse(await unprotect(env,encrypted));
      await env.DB.prepare('UPDATE portal_withdrawal_receipts SET first_attempt_at=COALESCE(first_attempt_at,?) WHERE withdrawal_id=?').bind(now,row.withdrawal_id).run();
      const response=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'withdrawal-receipt-'+row.withdrawal_id},body:JSON.stringify(payload)});
      const remote=await response.json().catch(()=>null);
      if(response.ok&&typeof remote?.id==='string'&&remote.id.length>0&&remote.id.length<=256){await settle(env,row.withdrawal_id,'sent','Vom Versanddienst angenommen; die tatsächliche Zustellung ist noch nicht bestätigt.',now+SAFE_RETRY_MS+1,remote.id);continue;}
      if(response.ok||response.status===429||response.status>=500){await settle(env,row.withdrawal_id,'unknown','Anbieterannahme nicht eindeutig bestätigt; Wiederholung mit demselben Schlüssel vorgemerkt.',now+60000);continue;}
      await settle(env,row.withdrawal_id,'failed','Der Versanddienst hat die E-Mail nicht angenommen (HTTP '+response.status+'). Widerruf bleibt gespeichert.',now+SAFE_RETRY_MS+1);
    }catch(error){
      const blocked=error?.status===409;
      await settle(env,row.withdrawal_id,blocked?'failed':'unknown',blocked?'Versand gesperrt: Kundenakte oder Empfänger wurde verändert. Widerruf bleibt gespeichert.':'Versandergebnis unklar. Widerruf gespeichert; sichere Wiederholung mit demselben Schlüssel vorgemerkt.',blocked?now+SAFE_RETRY_MS+1:now+60000);
    }
  }
}
