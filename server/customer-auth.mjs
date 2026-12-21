import {createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';
import {authResponse,digest,sessionHash as currentSessionHash,sessionIdentity,limited,isLoopbackHttp,sessionCookie,REMEMBER_DEVICE_MS,customerReturn,customerAccountAccess} from './auth.mjs';
import {derive,inputFor} from './password-auth.mjs';
import {configuration,protect,unprotect} from '../src/worker.mjs';
import {AppError} from '../src/domain.mjs';
import {generateCustomerPassword,CUSTOMER_PASSWORD_LENGTH} from './customer-password.mjs';

const lifetime=600000;
const setupLinkLifetime=86400000;
const neutral={message:'Wenn Ihre E-Mail-Adresse berechtigt ist, erhalten Sie einen Bestätigungscode. Prüfen Sie auch den Spamordner.'};
const neutralLink={message:'Wenn Ihre E-Mail-Adresse berechtigt ist, erhalten Sie einen persönlichen Zugangslink per E-Mail. Prüfen Sie auch den Spamordner.'};
const denied=()=>authResponse({error:'Der Code ist ungültig, abgelaufen oder bereits verwendet. Bitte einen neuen Code anfordern.'},401);
const emailKey=value=>String(value??'').trim().toLowerCase();
const validEmail=email=>email.length<=180&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const cookieValue=request=>(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(isLoopbackHttp(request)?'wg-test-setup=':'__Host-wg-setup='))?.split('=')[1]??'';
const mac=(env,id,code)=>createHmac('sha256',Buffer.from(env.CONFIG_KEY,'base64')).update('customer-account:'+id+':'+code).digest('hex');
const suggestionMac=(env,setupHash,password)=>createHmac('sha256',Buffer.from(env.CONFIG_KEY,'base64')).update('customer-suggested:'+setupHash+':'+password).digest('hex');
const setupCookie=(response,value,age=600,request=null)=>{const local=isLoopbackHttp(request);response.headers.append('Set-Cookie',(local?'wg-test-setup=':'__Host-wg-setup=')+value+'; Path=/; HttpOnly; '+(local?'':'Secure; ')+'SameSite=Strict; Max-Age='+age);return response;};

export async function customerAuthSchema(env){await env.DB.batch([
 env.DB.prepare(`CREATE TABLE IF NOT EXISTS auth_customer_codes(email TEXT PRIMARY KEY,id TEXT NOT NULL,purpose TEXT NOT NULL,credential_revision TEXT,code_digest TEXT NOT NULL,payload TEXT,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,setup_hash TEXT,provider_id TEXT)`),
 env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS auth_customer_setup_hash ON auth_customer_codes(setup_hash) WHERE setup_hash IS NOT NULL'),
 env.DB.prepare('CREATE TABLE IF NOT EXISTS auth_customer_initial_sessions(session_hash TEXT PRIMARY KEY,expires_at INTEGER NOT NULL)'),
 env.DB.prepare('CREATE TABLE IF NOT EXISTS auth_customer_remembered(session_hash TEXT PRIMARY KEY,revision TEXT NOT NULL)'),
 env.DB.prepare("CREATE TABLE IF NOT EXISTS auth_customer_invites(email TEXT PRIMARY KEY,created_at INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'queued')"),
 env.DB.prepare("CREATE TABLE IF NOT EXISTS auth_customer_setup_links(receipt_id TEXT PRIMARY KEY,email TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,token_sealed TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'active',created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,setup_hash TEXT UNIQUE,grant_expires_at INTEGER)")
]);
 for(const table of ['auth_customer_codes','auth_customer_setup_links']){
  const columns=(await env.DB.prepare('PRAGMA table_info('+table+')').all()).results;
  if(!columns.some(column=>column.name==='return_to'))await env.DB.prepare("ALTER TABLE "+table+" ADD COLUMN return_to TEXT NOT NULL DEFAULT '/kunde'").run();
  // Digest of the panel-generated 7-character password offered during setup.
  if(!columns.some(column=>column.name==='suggested_digest'))await env.DB.prepare('ALTER TABLE '+table+' ADD COLUMN suggested_digest TEXT').run();
 }
 const linkColumns=(await env.DB.prepare('PRAGMA table_info(auth_customer_setup_links)').all()).results;
 if(!linkColumns.some(c=>c.name==='credential_revision'))await env.DB.prepare('ALTER TABLE auth_customer_setup_links ADD COLUMN credential_revision TEXT').run();

}

// Use the same eligibility check before issuing credentials and immediately before dispatch.
export function eligible(env,email){
 if(digest(email)===env.OWNER_EMAIL_SHA256)return false;
 const sql=env.DB.sql;
 if(sql.prepare(`SELECT 1 FROM orders WHERE synthetic=0 AND lower(trim(json_extract(data,'$.source.email')))=?
    AND json_extract(data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
    AND COALESCE(json_array_length(data,'$.documentCancellations'),0)=0 LIMIT 1`).get(email))return true;
 if(sql.prepare(`SELECT 1 FROM customers c WHERE c.synthetic=0 AND lower(trim(json_extract(c.data,'$.email')))=?
    AND NOT EXISTS(SELECT 1 FROM customer_orders l WHERE l.customer_id=c.id) LIMIT 1`).get(email))return true;
 return Boolean(sql.prepare("SELECT 1 FROM sqlite_schema WHERE name='business_portal_access'").get()&&sql.prepare(`SELECT 1 FROM business_portal_access a JOIN customers c ON c.id=a.customer_id
    WHERE a.active=1 AND c.synthetic=0 AND lower(trim(a.email))=? AND lower(trim(json_extract(c.data,'$.email')))=? LIMIT 1`).get(email,email));
}
async function rate(env,request,email,kind,now,max=10){
 const ip=(request.headers.get('x-forwarded-for')??'unknown').slice(0,80);
 const ipLimit=await limited(env,'customer-'+kind+'-ip:'+ip,now,30),emailLimit=await limited(env,'customer-'+kind+'-email:'+email,now,max);
 if(ipLimit||emailLimit)throw new AppError('Zu viele Versuche. Bitte später erneut versuchen.',429);
}

// Receipt links are generated only after a request has been stored. Their fragment never
// reaches the web server. Replaying the same receipt reuses the original bounded grant.
export async function createCustomerSetupLink(env,email,receiptId,now=Date.now(),returnTo='/kunde',revision=null){
 email=emailKey(email);
 if(typeof receiptId!=='string'||!receiptId||receiptId.length>256)throw new AppError('Versandreferenz fehlt.',400);
 if(!validEmail(email)||!eligible(env,email))return null;
 const credential=await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(email).first();
 if((credential?.revision??null)!==revision)return null;
 const token=randomBytes(32).toString('hex'),sealed=await protect(env,token);
 await env.DB.prepare("INSERT OR IGNORE INTO auth_customer_setup_links(receipt_id,email,token_hash,token_sealed,created_at,expires_at,return_to,credential_revision) VALUES(?,?,?,?,?,?,?,?)").bind(receiptId,email,digest(token),sealed,now,now+setupLinkLifetime,customerReturn(returnTo),revision).run();
 const row=await env.DB.prepare('SELECT * FROM auth_customer_setup_links WHERE receipt_id=?').bind(receiptId).first();
 if(!row||row.email!==email||row.credential_revision!==revision||row.state!=='active'||row.expires_at<=now)return null;
 const url=new URL('/auth/customer',env.PANEL_ORIGIN);url.searchParams.set('returnTo',await setupReturn(env,row));url.searchParams.set('step','link');url.hash='setup='+await unprotect(env,row.token_sealed);
 return url.href;
}
// Etappe 5 (Kundenweg, nur mit Schalter): Einladung statt vorab angelegtem Passwort. Nur der Hash wird gespeichert
// (token_sealed leer, keine entschlüsselbare Kopie); der Klartext steht einmal in der verschlüsselten Eingangsmail.
// Wie prepareCustomerPassword nur vorbereitet: Der Aufrufer schreibt Link und Mail in derselben Transaktion.
// Bestandskunden (Zugang vorhanden) oder nicht berechtigte Adressen bekommen null, also nur den Login-Link.
export async function prepareCustomerInvite(env,email,receiptId,now=Date.now(),returnTo='/kunde'){
 email=emailKey(email);
 if(typeof receiptId!=='string'||!receiptId||receiptId.length>256)throw new AppError('Versandreferenz fehlt.',400);
 if(!validEmail(email)||!eligible(env,email)||await env.DB.prepare('SELECT 1 FROM auth_customer_credentials WHERE email=?').bind(email).first())return null;
 const token=randomBytes(32).toString('hex'),tokenHash=digest(token),target=customerReturn(returnTo);
 const url=new URL('/auth/customer',env.PANEL_ORIGIN);url.searchParams.set('returnTo',target);url.searchParams.set('step','link');url.hash='setup='+token;
 return {url:url.href,tokenHash,statement:env.DB.prepare("INSERT OR IGNORE INTO auth_customer_setup_links(receipt_id,email,token_hash,token_sealed,created_at,expires_at,return_to,credential_revision) VALUES(?,?,?,'',?,?,?,NULL)").bind(receiptId,email,tokenHash,now,now+setupLinkLifetime,target)};
}
async function setupReturn(env,row){
 // Existing receipt links predate return_to. Their server-created receipt reference
 // identifies the inquiry without replacing the original token or encrypted email.
 const match=/^website-receipt-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.exec(row.receipt_id??'');
 if(match){const own=await env.DB.prepare("SELECT id FROM orders WHERE id=? AND synthetic=0 AND lower(trim(json_extract(data,'$.source.email')))=? AND json_extract(data,'$.trash.deletedAt') IS NULL").bind(match[1],row.email).first();if(own)return '/kunde#'+own.id;}
 return customerReturn(row.return_to);
}
const linkDenied=()=>authResponse({error:'Dieser Einrichtungslink ist abgelaufen oder bereits verwendet. Fordern Sie einen neuen Einrichtungslink an.'},401);
async function redeemSetupLink(env,request,input,now,inspect=false){
 const ip=(request.headers.get('x-forwarded-for')??'unknown').slice(0,80);
 if(await limited(env,'customer-link-ip:'+ip,now,30))throw new AppError('Zu viele Versuche. Bitte später erneut versuchen.',429);
 if(typeof input.token!=='string'||!(/^[a-f0-9]{64}$/).test(input.token))return linkDenied();
 const hash=digest(input.token);
 const row=await env.DB.prepare("SELECT * FROM auth_customer_setup_links WHERE token_hash=? AND (expires_at>? OR state='used')").bind(hash,now).first();
 if(!row||!eligible(env,row.email))return linkDenied();
 const credential=await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(row.email).first();
 if(credential&&(row.state==='used'||!row.credential_revision))return authResponse({login:true,email:row.email,customerReturnTo:await setupReturn(env,row),message:'Dein Zugang ist bereits eingerichtet – bitte melde dich mit deinem Passwort an.'});
 if(row.state==='used'||(credential?.revision??null)!==row.credential_revision)return linkDenied();
 if(inspect)return authResponse({login:false});
 // Reopening an unfinished setup resumes its short-lived grant. Only saving the password consumes the link.
 const until=Math.min(row.expires_at,now+lifetime);
 await env.DB.prepare("UPDATE auth_customer_setup_links SET state='verified',grant_expires_at=?,setup_hash=NULL,suggested_digest=NULL WHERE token_hash=? AND state IN ('active','verified') AND (grant_expires_at IS NULL OR grant_expires_at<=? OR state='active')").bind(until,hash,now).run();
 const current=await env.DB.prepare("SELECT grant_expires_at FROM auth_customer_setup_links WHERE token_hash=? AND state='verified' AND grant_expires_at>?").bind(hash,now).first();
 if(!current)return linkDenied();
 const raw=createHmac('sha256',Buffer.from(env.CONFIG_KEY,'base64')).update('setup-grant:'+input.token+':'+current.grant_expires_at).digest('hex');
 const updated=await env.DB.prepare("UPDATE auth_customer_setup_links SET setup_hash=? WHERE token_hash=? AND state='verified' AND grant_expires_at=?").bind(digest(raw),hash,current.grant_expires_at).run();
 if(!updated.meta.changes)return linkDenied();
 return setupCookie(authResponse({returnTo:'/auth/customer?step=password',customerReturnTo:await setupReturn(env,row),message:'E-Mail bestätigt. Wählen Sie jetzt Ihr persönliches Passwort.'}),raw,Math.ceil((current.grant_expires_at-now)/1000),request);
}
export async function handleCustomerSetupLink(env,request,now=Date.now()){
 if(request.method==='GET'||request.method==='HEAD')return customerAuthPage();
 if(request.method!=='POST')return authResponse({error:'Methode nicht erlaubt.'},405);
 return redeemSetupLink(env,request,await inputFor(env,request),now);
}

// Creates the customer account with a panel-generated 7-character password that is
// mailed to the customer (operator decision 2026-11-28). Only scrypt output is stored;
// callers seal the mail payload, so a provider retry reuses the same password.
// prepareCustomerPassword only builds the insert, so callers can commit it in the same
// transaction as the encrypted mail that carries the password.
export async function prepareCustomerPassword(env,email,now=Date.now()){
 email=emailKey(email);
 if(!validEmail(email)||!eligible(env,email)||await env.DB.prepare('SELECT 1 FROM auth_customer_credentials WHERE email=?').bind(email).first())return null;
 const password=generateCustomerPassword(),salt=randomBytes(32).toString('hex'),derived=(await derive(password,salt)).toString('hex'),revision=randomBytes(32).toString('hex');
 return {password,revision,statement:env.DB.prepare('INSERT INTO auth_customer_credentials(email,salt,derived,revision,changed_at) VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING').bind(email,salt,derived,revision,now)};
}
export async function issueCustomerPassword(env,email,now=Date.now()){
 const prepared=await prepareCustomerPassword(env,email,now);if(!prepared)return null;
 const result=await prepared.statement.run();
 return result.meta.changes?{password:prepared.password,revision:prepared.revision}:null;
}
export function customerPasswordText(env,email,password,returnTo='/kunde'){
 return 'Ihre Zugangsdaten für Ihren Kundenbereich:\n\nE-Mail: '+email+'\nPasswort: '+password+'\n\nHier anmelden:\n'+customerAccountAccess(env,returnTo).url+'\n\nDas Passwort hat 7 Zeichen (Buchstaben und Zahlen). Bitte Groß- und Kleinschreibung beachten. Ihr Kundenkonto bleibt dauerhaft nutzbar. Ein neues Passwort erhalten Sie jederzeit über „Passwort vergessen?“.';
}

// Only explicit customer self-service queues a code or replacement link. No provider call here.
export async function queueCustomerCode(env,email,purpose='setup',now=Date.now(),returnTo='/kunde'){
 email=emailKey(email);if(!validEmail(email)||!['setup','reset','setup-link','access-link'].includes(purpose)||!eligible(env,email))return false;
 const credential=await env.DB.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').bind(email).first();
 if(purpose==='access-link')purpose=credential?'reset':'new-link';
 if(purpose!=='reset'&&credential||purpose==='reset'&&!credential)return false;
 const id=randomBytes(32).toString('hex'),code=String(randomInt(0,1000000)).padStart(6,'0');
 const payload=await protect(env,code);
 const result=await env.DB.prepare(`INSERT INTO auth_customer_codes(email,id,purpose,credential_revision,code_digest,payload,state,created_at,expires_at,return_to) VALUES(?,?,?,?,?,?,'queued',?,?,?) ON CONFLICT(email) DO UPDATE SET id=excluded.id,purpose=excluded.purpose,credential_revision=excluded.credential_revision,code_digest=excluded.code_digest,payload=excluded.payload,state='queued',attempts=0,created_at=excluded.created_at,expires_at=excluded.expires_at,return_to=excluded.return_to,setup_hash=NULL,suggested_digest=NULL,provider_id=NULL WHERE auth_customer_codes.created_at<=? AND (auth_customer_codes.state<>'sending' OR auth_customer_codes.expires_at<=?)`).bind(email,id,purpose,credential?.revision??null,mac(env,id,code),payload,now,now+setupLinkLifetime,customerReturn(returnTo),now-60000,now).run();
 return result.meta.changes>0;
}

export async function deliverCustomerCodes(env,now=Date.now(),recipient=null){
 const config=await configuration(env,['resendKey']);
 if(!config.emailVerified||!config.sendApproved||!config.resendKey||!config.sender)return;
 // Legacy invitation rows remain as history, but never initiate another email.
 // Website receipts and explicitly sent offers already explain customer access.
 const rows=(await env.DB.prepare("SELECT * FROM auth_customer_codes WHERE state='queued' AND expires_at>? AND (? IS NULL OR email=?) ORDER BY created_at LIMIT 10").bind(now,recipient,recipient).all()).results;
 for(const row of rows){
  if(!eligible(env,row.email)){await env.DB.prepare("UPDATE auth_customer_codes SET state='cancelled',payload=NULL WHERE id=? AND state='queued'").bind(row.id).run();continue;}
  const code=await unprotect(env,row.payload);
  const claimed=await env.DB.prepare("UPDATE auth_customer_codes SET state='sending',payload=NULL,expires_at=? WHERE id=? AND state='queued'").bind(now+lifetime,row.id).run();if(!claimed.meta.changes)continue;
  // A crash after this claim is deliberately not retried: provider outcome is unknown.
  try{
   const issued=row.purpose==='setup-link'?await issueCustomerPassword(env,row.email,now):null;
   const link=['reset','new-link'].includes(row.purpose)?await createCustomerSetupLink(env,row.email,'self-service-'+row.id,now,row.return_to,row.credential_revision):null;
   if(['reset','new-link'].includes(row.purpose)&&!link)throw Error('Zugang wurde geändert.');
   // No await between the current record/credential check and the provider call.
   const active=eligible(env,row.email);
   const credential=env.DB.sql.prepare('SELECT revision FROM auth_customer_credentials WHERE email=?').get(row.email);
   if(!active||(row.purpose==='setup-link'?!issued||credential?.revision!==issued.revision:row.purpose!=='reset'?Boolean(credential):credential?.revision!==row.credential_revision)){await env.DB.prepare("UPDATE auth_customer_codes SET state='cancelled' WHERE id=? AND state='sending'").bind(row.id).run();continue;}
   const result=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+config.resendKey,'Content-Type':'application/json','Idempotency-Key':'wg-account-'+row.id},body:JSON.stringify({from:config.sender,to:[row.email],subject:link?'Ihr persönlicher Zugangslink':issued?'Ihre Zugangsdaten für den White-Gloss-Kundenbereich':row.purpose==='reset'?'Ihr Code für ein neues White-Gloss-Passwort':'Ihr Code für den White-Gloss-Kundenbereich',text:link?'Öffnen Sie Ihren persönlichen Link und speichern Sie Ihr neues Passwort:\n\n'+link+'\n\nDer Link ist 24 Stunden gültig.'+(row.purpose==='reset'?' Alternativ können Sie für zehn Minuten diesen Wiederherstellungscode verwenden: '+code:''):issued?'Hallo,\n\n'+customerPasswordText(env,row.email,issued.password,row.return_to)+'\n\nDamit bestätigen Sie keinen Auftrag oder Termin. Falls Sie diese Zugangsdaten nicht angefordert haben, brauchen Sie nichts zu tun.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing':'Hallo,\n\n'+(row.purpose==='reset'?'mit diesem Code können Sie ein neues Passwort festlegen:':'schön, dass Sie Ihren Kundenbereich nutzen möchten. Hier ist Ihr Bestätigungscode:')+'\n\n'+code+'\n\nÖffnen Sie '+customerAccountAccess(env,row.return_to).url+' und wählen Sie „Code eingeben“. Danach legen Sie Ihr persönliches Passwort fest. Der Code ist 10 Minuten gültig und kann einmal verwendet werden.\n\nAnschließend können Sie sich jederzeit mit Ihrer E-Mail-Adresse und Ihrem Passwort anmelden.\n\nFalls Sie diesen Code nicht angefordert haben, brauchen Sie nichts zu tun.\n\nViele Grüße\nLars Hägele\nWhite-Gloss Detailing'})});
   const data=await result.json();if(!result.ok||typeof data.id!=='string'||!data.id)throw Error('Unconfirmed delivery');
   await env.DB.prepare("UPDATE auth_customer_codes SET state='sent',provider_id=? WHERE id=? AND state='sending'").bind(data.id,row.id).run();
  }catch{await env.DB.prepare("UPDATE auth_customer_codes SET state='unknown' WHERE id=? AND state='sending'").bind(row.id).run();}
 }
}

async function verify(env,request,input,now){
 const email=emailKey(input.email);await rate(env,request,email,'verify',now,20);
 if(!validEmail(email)||!/^\d{6}$/.test(input.code??''))return denied();
 const attempted=await env.DB.prepare("UPDATE auth_customer_codes SET attempts=attempts+1 WHERE email=? AND purpose IN ('setup','reset') AND state='sent' AND attempts<5 AND expires_at>?").bind(email,now).run();if(!attempted.meta.changes)return denied();
 const row=await env.DB.prepare('SELECT * FROM auth_customer_codes WHERE email=?').bind(email).first();
 if(row.state!=='sent'||!timingSafeEqual(Buffer.from(row.code_digest,'hex'),Buffer.from(mac(env,row.id,input.code),'hex')))return denied();
 const raw=randomBytes(32).toString('hex');
 const result=await env.DB.prepare("UPDATE auth_customer_codes SET state='verified',setup_hash=?,expires_at=? WHERE id=? AND purpose IN ('setup','reset') AND state='sent' AND attempts<=5 AND expires_at>? AND code_digest=?").bind(digest(raw),now+lifetime,row.id,now,mac(env,row.id,input.code)).run();
 if(!result.meta.changes)return denied();
 return setupCookie(authResponse({returnTo:'/auth/customer?step=password',customerReturnTo:customerReturn(row.return_to),message:'E-Mail bestätigt. Wählen Sie jetzt Ihr Passwort.'}),raw,600,request);
}

async function setupGrant(env,request,now){
 const raw=cookieValue(request);if(!/^[a-f0-9]{64}$/.test(raw))return null;
 const setupHash=digest(raw),code=await env.DB.prepare("SELECT * FROM auth_customer_codes WHERE setup_hash=? AND state='verified' AND expires_at>?").bind(setupHash,now).first();
 const link=code?null:await env.DB.prepare("SELECT * FROM auth_customer_setup_links WHERE setup_hash=? AND state='verified' AND grant_expires_at>?").bind(setupHash,now).first();
 const row=code??(link?{...link,id:link.receipt_id,purpose:link.credential_revision?'reset':'setup'}:null);
 return row?{row,link,setupHash}:null;
}
// Offers a fresh 7-character password for the verified setup grant. Only its HMAC is stored;
// a later save accepts exactly this short password, while self-chosen ones keep 15+ characters.
async function suggest(env,request,now){
 const grant=await setupGrant(env,request,now);if(!grant)return denied();
 await rate(env,request,grant.row.email,'suggest',now,30);
 const password=generateCustomerPassword(),value=suggestionMac(env,grant.setupHash,password);
 const result=grant.link?await env.DB.prepare("UPDATE auth_customer_setup_links SET suggested_digest=? WHERE receipt_id=? AND setup_hash=? AND state='verified' AND grant_expires_at>?").bind(value,grant.link.receipt_id,grant.setupHash,now).run():await env.DB.prepare("UPDATE auth_customer_codes SET suggested_digest=? WHERE id=? AND setup_hash=? AND state='verified' AND expires_at>?").bind(value,grant.row.id,grant.setupHash,now).run();
 if(!result.meta.changes)return denied();
 return authResponse({password,length:CUSTOMER_PASSWORD_LENGTH});
}
function acceptedPassword(env,row,setupHash,password){
 if(typeof password!=='string'||password.length>128)return false;
 if(Array.from(password).length>=15)return true;
 if(typeof row.suggested_digest!=='string'||!/^[a-f0-9]{64}$/.test(row.suggested_digest))return false;
 return timingSafeEqual(Buffer.from(row.suggested_digest,'hex'),Buffer.from(suggestionMac(env,setupHash,password),'hex'));
}

export async function initialPasswordGrant(env,request,now=Date.now()){
 const hash=currentSessionHash(request);
 const row=await env.DB.prepare(`SELECT s.email, p.revision AS credential_revision, m.session_hash AS remembered
  FROM auth_customer_initial_sessions i JOIN auth_sessions s ON s.hash=i.session_hash
  JOIN auth_customer_sessions p ON p.session_hash=s.hash
  JOIN auth_customer_credentials c ON c.email=s.email AND c.revision=p.revision
  LEFT JOIN auth_customer_remembered m ON m.session_hash=s.hash AND m.revision=p.revision
  WHERE i.session_hash=? AND i.expires_at>? AND s.expires_at>?`).bind(hash,now,now).first();
 return row?{row:{...row,purpose:'reset'},setupHash:hash}:null;
}
async function save(env,request,input,now,initial=false){
 const grant=initial?await initialPasswordGrant(env,request,now):await setupGrant(env,request,now);if(!grant)return denied();
 const {row,link,setupHash}=grant;
 if(initial&&await sessionIdentity(env,request,now)!==row.email)return denied();
 await rate(env,request,row.email,'save',now);
 if(typeof input.password!=='string'||input.password!==input.confirmation||!acceptedPassword(env,row,setupHash,input.password))return authResponse({error:'Bitte das vorgeschlagene Passwort übernehmen oder zweimal dasselbe eigene Passwort mit 15 bis 128 Zeichen eingeben.'},400);
 if(!eligible(env,row.email))return denied();
 const returnTo=await setupReturn(env,row);
 const salt=randomBytes(32).toString('hex'),derived=(await derive(input.password,salt)).toString('hex'),revision=randomBytes(32).toString('hex');
 const guard=initial?"EXISTS(SELECT 1 FROM auth_customer_initial_sessions i JOIN auth_sessions s ON i.session_hash=s.hash WHERE s.email=? AND s.hash=? AND i.expires_at>?)":link?"EXISTS(SELECT 1 FROM auth_customer_setup_links WHERE receipt_id=? AND setup_hash=? AND state='verified' AND grant_expires_at>?)":"EXISTS(SELECT 1 FROM auth_customer_codes WHERE id=? AND setup_hash=? AND state='verified' AND expires_at>?)";
 const mutation=row.purpose==='setup'?env.DB.prepare('INSERT INTO auth_customer_credentials SELECT ?,?,?,?,? WHERE '+guard+' ON CONFLICT(email) DO NOTHING').bind(row.email,salt,derived,revision,now,row.id,setupHash,now):env.DB.prepare('UPDATE auth_customer_credentials SET salt=?,derived=?,revision=?,changed_at=? WHERE email=? AND revision=? AND '+guard).bind(salt,derived,revision,now,row.email,row.credential_revision,initial?row.email:row.id,setupHash,now);
 const current='EXISTS(SELECT 1 FROM auth_customer_credentials WHERE email=? AND revision=?)';
 const sessionToken=randomBytes(32).toString('hex'),sessionHash=digest(sessionToken),remember=initial?Boolean(row.remembered):input.remember===true;
 const result=await env.DB.batch([
  mutation,
  env.DB.prepare("UPDATE auth_customer_codes SET state='used',setup_hash=NULL,suggested_digest=NULL,payload=NULL WHERE email=? AND "+current).bind(row.email,row.email,revision),
  env.DB.prepare("UPDATE auth_customer_setup_links SET state='used',setup_hash=NULL,suggested_digest=NULL WHERE email=? AND "+current).bind(row.email,row.email,revision),
  env.DB.prepare('DELETE FROM auth_sessions WHERE email=? AND '+current).bind(row.email,row.email,revision),
  env.DB.prepare('UPDATE auth_tokens SET consumed=1 WHERE email=? AND '+current).bind(row.email,row.email,revision),
  // The grant becomes a fresh, revision-bound session only in the winning password
  // transaction. Neither the setup cookie nor an incoming session token is reused.
  env.DB.prepare('INSERT INTO auth_sessions SELECT ?,?,?,? WHERE '+current).bind(sessionHash,row.email,now+(remember?REMEMBER_DEVICE_MS:86400000),now,row.email,revision),
  env.DB.prepare('INSERT INTO auth_customer_sessions SELECT ?,? WHERE EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(sessionHash,revision,sessionHash),
  ...(remember?[env.DB.prepare('INSERT INTO auth_customer_remembered SELECT ?,? WHERE EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(sessionHash,revision,sessionHash)]:[])
 ]);
 if(!result[0].meta.changes)return authResponse({error:'Der Zugang wurde inzwischen geändert. Bitte einen neuen Code anfordern.'},409);
 return setupCookie(sessionCookie(authResponse({returnTo,message:'Ihr Passwort ist gespeichert. Ihr Kundenbereich wird geöffnet.'}),sessionToken,remember,request),'',0,request);
}

async function login(env,request,input,now){
 const email=emailKey(input.email),password=input.password;
 if(!validEmail(email)||typeof password!=='string'||!password||password.length>128)return authResponse({error:'E-Mail-Adresse oder Passwort stimmen nicht.'},401);
 await rate(env,request,email,'login',now);
 const row=digest(email)!==env.OWNER_EMAIL_SHA256?await env.DB.prepare('SELECT * FROM auth_customer_credentials WHERE email=?').bind(email).first():null;
 const key=await derive(password,row?.salt??'00'.repeat(32));
 if(!row||!/^[a-f0-9]{128}$/.test(row.derived)||!timingSafeEqual(key,Buffer.from(row.derived,'hex')))return authResponse({error:'E-Mail-Adresse oder Passwort stimmen nicht.'},401);
 const raw=randomBytes(32).toString('hex'),hash=digest(raw),remember=input.remember===true;
 const result=await env.DB.batch([
  env.DB.prepare('INSERT INTO auth_sessions SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM auth_customer_credentials WHERE email=? AND revision=?)').bind(hash,email,now+(remember?REMEMBER_DEVICE_MS:86400000),now,email,row.revision),
  env.DB.prepare('INSERT INTO auth_customer_sessions SELECT ?,? WHERE EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(hash,row.revision,hash),
  env.DB.prepare('DELETE FROM auth_customer_initial_sessions WHERE expires_at<=?').bind(now),
  ...(password.length===CUSTOMER_PASSWORD_LENGTH?[env.DB.prepare('INSERT INTO auth_customer_initial_sessions SELECT ?,? WHERE EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(hash,now+lifetime,hash)]:[]),
  ...(remember?[env.DB.prepare('INSERT INTO auth_customer_remembered SELECT ?,? WHERE EXISTS(SELECT 1 FROM auth_sessions WHERE hash=?)').bind(hash,row.revision,hash)]:[])
 ]);
 if(!result[0].meta.changes)return authResponse({error:'Bitte erneut anmelden.'},409);
 return sessionCookie(authResponse({returnTo:customerReturn(input.returnTo)}),raw,remember,request);
}

export async function customerAuth(env,request,now=Date.now()){
 const action=new URL(request.url).pathname.split('/').at(-1);
 if(action==='link')return handleCustomerSetupLink(env,request,now);
 const input=await inputFor(env,request);
 if(action==='link-status')return redeemSetupLink(env,request,input,now,true);
 if(action==='request'){
  const email=emailKey(input.email);if(!validEmail(email))return authResponse({error:'Bitte eine gültige E-Mail-Adresse eingeben.'},400);
  await rate(env,request,email,'request',now,5);
  if(input.purpose==='access-link'){
   if(await queueCustomerCode(env,email,'access-link',now,input.returnTo))void deliverCustomerCodes(env,now,email).catch(()=>{});
   return authResponse(neutralLink);
  }
  const purpose=input.purpose==='setup-link'?'setup-link':input.purpose==='reset'?'reset':'setup';
  await queueCustomerCode(env,email,purpose,now,input.returnTo);return authResponse(purpose==='setup-link'?{message:'Wenn Ihre E-Mail-Adresse berechtigt ist, erhalten Sie Zugangsdaten per E-Mail.'}:neutral);
 }
 if(action==='verify')return verify(env,request,input,now);
 if(action==='initial-password')return save(env,request,input,now,true);
 if(action==='password')return save(env,request,input,now);
 if(action==='suggest')return suggest(env,request,now);
 if(action==='login')return login(env,request,input,now);
 return authResponse({error:'Nicht gefunden.'},404);
}

export function customerAuthPage(){return new Response(`<!doctype html><html lang="de" data-area="customer"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mein White Gloss · Kundenkonto</title><script src="/theme.js"></script><link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/customer-auth.css"><link rel="stylesheet" href="/surface.css"><main class="appoff card customer-access"><span class="brandmark">WG</span><p class="customer-access-eyebrow">MEIN WHITE GLOSS</p><h1 id="customer-auth-title" tabindex="-1">Willkommen zurück</h1><p id="customer-auth-description">Ihre Aufträge, Dokumente und Nachrichten an einem Ort.</p><div id="customer-auth-content"></div><p id="customer-auth-message" role="status" aria-live="polite"></p><noscript>Bitte JavaScript aktivieren, um sich sicher anzumelden.</noscript><footer><a href="https://white-gloss.de">Zur Website</a> · <a href="/auth/login">Betreiberzugang</a></footer></main><script type="module" src="/customer-auth.js"></script></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}
