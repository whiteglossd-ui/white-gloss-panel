import {createHash,randomBytes} from 'node:crypto';
import {need} from '../src/domain.mjs';
import {protect,unprotect} from '../src/worker.mjs';
import {digest,sessionHash,authResponse} from './auth.mjs';
import {inputFor} from './password-auth.mjs';
import {googleWebClient,calendarRedirectUri} from './calendar-oauth.mjs';
import {gmailHistorySchema} from './gmail-history.mjs';
import {mailboxPolicySchema} from './mailbox-policy.mjs';

const scope='https://mail.google.com/',callback='/auth/mailbox/callback';
const mailboxRedirectUri=env=>env.PANEL_ORIGIN+callback;
const prefix='google-oauth:';
export const usesMailboxOAuth=row=>Boolean(row?.password?.startsWith(prefix));
export const disconnectedGoogleMailbox=row=>row?.password===prefix+'disconnected';
export function disconnectGoogleMailbox(env,accountId){
  const changed=env.DB.sql.prepare(`UPDATE mailbox_accounts SET password=?,sync_approved=0,imap_verified_at=NULL,smtp_verified_at=NULL,
    last_sync_error=NULL,updated_at=? WHERE id=? AND password LIKE 'google-oauth:%'`).run(prefix+'disconnected',new Date().toISOString(),accountId);
  need(changed.changes===1,'Google-Postfach nicht gefunden.',404);
  // Keep the local evidence and avoid revoking Google's shared client grant,
  // which may also cover the separately configured calendar.
  return {ok:true,message:'Google-Zugang aus dem Panel entfernt. Gespeicherte Nachrichten bleiben erhalten.'};
}
export function mailboxOAuthSchema(env){
  env.DB.sql.exec('CREATE TABLE IF NOT EXISTS mailbox_oauth_states(hash TEXT PRIMARY KEY,session TEXT NOT NULL,verifier TEXT NOT NULL,expires INTEGER NOT NULL)');
  gmailHistorySchema(env);
  mailboxPolicySchema(env);
}
async function configuredMailboxClient(env){
  const row=env.DB.sql.prepare("SELECT value FROM settings WHERE key='mailboxGoogleClient'").get();
  return row?JSON.parse(await unprotect(env,JSON.parse(row.value))):null;
}
async function exchange(env,params,pinned){
  const client=pinned??await googleWebClient(env,{legacy:true});
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),body:new URLSearchParams({...params,client_id:client.id,client_secret:client.secret})});
  const data=await r.json().catch(()=>null);
  need(r.ok&&typeof data?.access_token==='string'&&data.access_token,'Google hat den Postfachzugang nicht bestätigt.',502);
  return data;
}
export function googleMailboxSettings(row){
  return row.imap_host==='imap.gmail.com'&&row.smtp_host==='smtp.gmail.com'&&row.imap_port===993&&row.smtp_port===465&&Boolean(row.imap_secure)&&Boolean(row.smtp_secure)&&row.username===row.email;
}
export async function oauthCredentials(env,row){
  need(!disconnectedGoogleMailbox(row),'Google-Postfach ist getrennt. Bitte erneut verbinden.',409);
  need(googleMailboxSettings(row),'Google-Postfach benötigt die Google-Server mit TLS.',409);
  const credential=JSON.parse(await unprotect(env,row.password.slice(prefix.length)));
  need(credential.email===row.email,'Postfachadresse stimmt nicht mit der Freigabe überein.',409);
  const data=await exchange(env,{grant_type:'refresh_token',refresh_token:credential.refresh},credential.client);
  return {accessToken:data.access_token};
}
export async function mailboxOAuth(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  const url=new URL(request.url),redirectUri=mailboxRedirectUri(env);
  if(url.pathname==='/api/mailbox/oauth-redirect-uri'){
    need(request.method==='GET','Methode nicht erlaubt.',405);
    return authResponse({redirectUri,calendarRedirectUri:calendarRedirectUri(env)});
  }
  const db=env.DB.sql,session=sessionHash(request);
  if(url.pathname==='/api/mailbox/oauth-client'){
    need(request.method==='POST','Methode nicht erlaubt.',405);
    const input=await inputFor(env,request);
    const id=String(input.clientId??'').trim(),secret=String(input.clientSecret??'').trim();
    need(/^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id)&&secret.length>=10&&secret.length<=512,'Bitte Client-ID und Client-Secret eines Google-Webclients eingeben.');
    const encrypted=await protect(env,JSON.stringify({id,secret}));
    db.prepare("INSERT INTO settings(key,value) VALUES('mailboxGoogleClient',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(encrypted));
    return authResponse({ok:true});
  }
  if(url.pathname==='/auth/mailbox/start'){
    need(request.method==='POST','Methode nicht erlaubt.',405);const input=await inputFor(env,request);
    const email=String(input.email??'').trim().toLowerCase();
    need(!email||/^[a-z0-9._%+-]{1,64}@gmail\.com$/.test(email),'Gmail-Adresse ungültig.');
    if(email)need(!db.prepare('SELECT 1 FROM mailbox_accounts WHERE lower(email)=?').get(email),'Dieses Postfach besteht bereits. Verbindungen im Postfach prüfen.',409);
    let reconnect='';
    if(input.reconnectAccountId!==undefined){
      need(!email&&Number.isSafeInteger(input.reconnectAccountId)&&input.reconnectAccountId>0,'Postfach für die erneute Freigabe ist ungültig.');
      const current=db.prepare('SELECT email,password FROM mailbox_accounts WHERE id=?').get(input.reconnectAccountId);
      need(usesMailboxOAuth(current),'Google-Postfach nicht gefunden.',404);reconnect=current.email;
    }
    const pinned=await configuredMailboxClient(env),client=pinned??await googleWebClient(env),state=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
    db.prepare('DELETE FROM mailbox_oauth_states WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO mailbox_oauth_states VALUES(?,?,?,?)').run(digest(state),session,await protect(env,JSON.stringify({verifier,email,reconnect,client:pinned,gmailHistory:!email&&!reconnect&&input.gmailHistory===true})),Date.now()+600000);
    const destination=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    destination.search=new URLSearchParams({client_id:client.id,response_type:'code',redirect_uri:redirectUri,scope,access_type:'offline',prompt:'select_account consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
    return authResponse({authorizationUrl:destination.href});
  }
  need(request.method==='GET','Methode nicht erlaubt.',405);
  const state=url.searchParams.get('state');need(/^[a-f0-9]{64}$/.test(state||''),'Ungültige Freigabe.',403);
  const pending=db.prepare('DELETE FROM mailbox_oauth_states WHERE hash=? AND session=? AND expires>? RETURNING verifier').get(digest(state),session,Date.now());
  need(pending,'Freigabe abgelaufen oder bereits verwendet.',403);
  const code=url.searchParams.get('code');need(code&&!url.searchParams.has('error'),'Postfachfreigabe abgebrochen.',409);
  const stored=await unprotect(env,pending.verifier);
  const grant=stored.startsWith('{')?JSON.parse(stored):{verifier:stored,email:''};
  const data=await exchange(env,{grant_type:'authorization_code',code,code_verifier:grant.verifier,redirect_uri:redirectUri},grant.client);
  need(data.refresh_token&&String(data.scope).split(' ').includes(scope),'Dauerhafte IMAP-/SMTP-Freigabe fehlt.',409);
  const profile=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile',{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+data.access_token}});
  const email=String((await profile.json().catch(()=>null))?.emailAddress||'').trim().toLowerCase();
  need(profile.ok&&email.length<=320&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Google-Postfachadresse konnte nicht bestätigt werden.',502);
  need(!(grant.email||grant.reconnect)||email===(grant.email||grant.reconnect),'Das ausgewählte Google-Konto stimmt nicht mit dem angeforderten Postfach überein.',409);
  const credential=prefix+await protect(env,JSON.stringify({email,refresh:data.refresh_token,client:grant.client}));
  const existing=db.prepare(`SELECT a.id,h.account_id AS history_enabled FROM mailbox_accounts a
    LEFT JOIN mailbox_gmail_history h ON h.account_id=a.id WHERE a.email=?`).get(email);
  need(!grant.gmailHistory||!existing||existing.history_enabled,'Dieses Postfach ist bereits angebunden. Ein bestehender IMAP-Import wird nicht durch Gmail-API ersetzt.',409);
  const saved=db.prepare(`INSERT INTO mailbox_accounts(email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,updated_at)
    VALUES(?,?,'imap.gmail.com',993,1,'smtp.gmail.com',465,1,?,?,?)
    ON CONFLICT(email) DO UPDATE SET password=excluded.password,updated_at=excluded.updated_at WHERE mailbox_accounts.password LIKE 'google-oauth:%' AND ?=0`).run(email,email,email,credential,new Date().toISOString(),Number(Boolean(grant.email)));
  need(saved.changes,'Diese Adresse ist bereits per Passwort angebunden.',409);
  if(grant.gmailHistory){
    db.prepare(`INSERT OR IGNORE INTO mailbox_gmail_history(account_id) SELECT id FROM mailbox_accounts WHERE email=?`).run(email);
    db.prepare(`INSERT OR IGNORE INTO mailbox_automation_policy(account_id,ai_sort,receipt_scan,private_mode) SELECT id,0,0,1 FROM mailbox_accounts WHERE email=?`).run(email);
  }
  if(grant.email){
    const row=db.prepare('SELECT id FROM mailbox_accounts WHERE email=?').get(email);
    const {checkMailbox}=await import('./mailbox.mjs');
    // Each check persists its own status. Serialize because verification uses an account revision.
    let verified=false;
    try{await checkMailbox(env,'imap',row.id);verified=true;}catch{/* The settings show the outstanding check. */}
    if(verified)db.prepare('UPDATE mailbox_accounts SET sync_approved=1 WHERE id=? AND password=? AND imap_verified_at IS NOT NULL').run(row.id,credential);
    try{await checkMailbox(env,'smtp',row.id);}catch{/* Incoming mail can still sync. */}
  }
  return Response.redirect(env.PANEL_ORIGIN+'/#postfach-einstellungen',303);
}
