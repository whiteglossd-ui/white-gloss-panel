import {createHash,randomBytes} from 'node:crypto';
import {need} from '../src/domain.mjs';
import {protect,unprotect} from '../src/worker.mjs';
import {digest,sessionHash,authResponse} from './auth.mjs';
import {inputFor} from './password-auth.mjs';
import {googleWebClient} from './calendar-oauth.mjs';

const scope='https://mail.google.com/',callback='/auth/mailbox/callback';
const prefix='google-oauth:';
export const usesMailboxOAuth=row=>Boolean(row?.password?.startsWith(prefix));
export function mailboxOAuthSchema(env){
  env.DB.sql.exec('CREATE TABLE IF NOT EXISTS mailbox_oauth_states(hash TEXT PRIMARY KEY,session TEXT NOT NULL,verifier TEXT NOT NULL,expires INTEGER NOT NULL)');
}
async function exchange(env,params){
  const client=await googleWebClient(env);
  const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),body:new URLSearchParams({...params,client_id:client.id,client_secret:client.secret})});
  const data=await r.json().catch(()=>null);
  need(r.ok&&typeof data?.access_token==='string'&&data.access_token,'Google hat den Postfachzugang nicht bestätigt.',502);
  return data;
}
export function googleMailboxSettings(row){
  return row.imap_host==='imap.gmail.com'&&row.smtp_host==='smtp.gmail.com'&&row.imap_port===993&&row.smtp_port===465&&Boolean(row.imap_secure)&&Boolean(row.smtp_secure)&&row.username===row.email;
}
export async function oauthCredentials(env,row){
  need(googleMailboxSettings(row),'Google-Postfach benötigt die Google-Server mit TLS.',409);
  const credential=JSON.parse(await unprotect(env,row.password.slice(prefix.length)));
  need(credential.email===row.email,'Postfachadresse stimmt nicht mit der Freigabe überein.',409);
  const data=await exchange(env,{grant_type:'refresh_token',refresh_token:credential.refresh});
  return {accessToken:data.access_token};
}
export async function mailboxOAuth(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  const url=new URL(request.url),db=env.DB.sql,session=sessionHash(request);
  if(url.pathname==='/auth/mailbox/start'){
    need(request.method==='POST','Methode nicht erlaubt.',405);await inputFor(env,request);
    const client=await googleWebClient(env),state=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
    db.prepare('DELETE FROM mailbox_oauth_states WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO mailbox_oauth_states VALUES(?,?,?,?)').run(digest(state),session,await protect(env,verifier),Date.now()+600000);
    const destination=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    destination.search=new URLSearchParams({client_id:client.id,response_type:'code',redirect_uri:env.PANEL_ORIGIN+callback,scope,access_type:'offline',prompt:'consent select_account',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
    return authResponse({authorizationUrl:destination.href});
  }
  need(request.method==='GET','Methode nicht erlaubt.',405);
  const state=url.searchParams.get('state');need(/^[a-f0-9]{64}$/.test(state||''),'Ungültige Freigabe.',403);
  const pending=db.prepare('DELETE FROM mailbox_oauth_states WHERE hash=? AND session=? AND expires>? RETURNING verifier').get(digest(state),session,Date.now());
  need(pending,'Freigabe abgelaufen oder bereits verwendet.',403);
  const code=url.searchParams.get('code');need(code&&!url.searchParams.has('error'),'Postfachfreigabe abgebrochen.',409);
  const data=await exchange(env,{grant_type:'authorization_code',code,code_verifier:await unprotect(env,pending.verifier),redirect_uri:env.PANEL_ORIGIN+callback});
  need(data.refresh_token&&String(data.scope).split(' ').includes(scope),'Dauerhafte IMAP-/SMTP-Freigabe fehlt.',409);
  const profile=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile',{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+data.access_token}});
  const email=String((await profile.json().catch(()=>null))?.emailAddress||'').trim().toLowerCase();
  need(profile.ok&&email.length<=320&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Google-Postfachadresse konnte nicht bestätigt werden.',502);
  const credential=prefix+await protect(env,JSON.stringify({email,refresh:data.refresh_token}));
  const saved=db.prepare(`INSERT INTO mailbox_accounts(email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,updated_at)
    VALUES(?,?,'imap.gmail.com',993,1,'smtp.gmail.com',465,1,?,?,?)
    ON CONFLICT(email) DO UPDATE SET password=excluded.password,updated_at=excluded.updated_at WHERE mailbox_accounts.password LIKE 'google-oauth:%'`).run(email,email,email,credential,new Date().toISOString());
  need(saved.changes,'Diese Adresse ist bereits per Passwort angebunden.',409);
  return Response.redirect(env.PANEL_ORIGIN+'/#postfach-einstellungen',303);
}
