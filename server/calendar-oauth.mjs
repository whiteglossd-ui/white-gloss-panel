import {randomBytes,createHash} from 'node:crypto';
import {settings,setting,protect,unprotect} from '../src/worker.mjs';
import {AppError,need} from '../src/domain.mjs';
import {digest} from './auth.mjs';
const calendarScopes=['openid','email','https://www.googleapis.com/auth/calendar.calendars.readonly','https://www.googleapis.com/auth/calendar.events.owned','https://www.googleapis.com/auth/calendar.calendarlist.readonly','https://www.googleapis.com/auth/calendar.events.readonly'];
export const calendarRedirectUri=env=>env.PANEL_ORIGIN+'/auth/calendar/callback';
export async function googleWebClient(env,{legacy=false}={}){
  if(!legacy){
    const row=await env.DB.prepare("SELECT value FROM settings WHERE key='mailboxGoogleClient'").first();
    if(row)return JSON.parse(await unprotect(env,JSON.parse(row.value)));
  }
  if(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET)return {id:env.GOOGLE_CLIENT_ID,secret:env.GOOGLE_CLIENT_SECRET};
  const config=await settings(env);need(config.googleClientId&&config.googleClientSecret,'Google-Webclient ist noch nicht eingerichtet.',409);
  return {id:config.googleClientId,secret:await unprotect(env,config.googleClientSecret)};
}
const accountTable='CREATE TABLE IF NOT EXISTS calendar_google_accounts(subject TEXT PRIMARY KEY,email TEXT NOT NULL,token TEXT NOT NULL,refresh TEXT NOT NULL,expires INTEGER NOT NULL,client TEXT)';
export async function calendarOAuthSchema(env){
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS calendar_oauth_states(hash TEXT PRIMARY KEY,owner_hash TEXT NOT NULL,verifier TEXT NOT NULL,expires_at INTEGER NOT NULL)').run();
  await env.DB.prepare(accountTable).run();
  if(!(await env.DB.prepare("SELECT name FROM pragma_table_info('calendar_google_accounts') WHERE name='last_error'").first()))
    await env.DB.prepare('ALTER TABLE calendar_google_accounts ADD COLUMN last_error TEXT').run();
  if(!(await env.DB.prepare("SELECT name FROM pragma_table_info('calendar_google_accounts') WHERE name='last_checked_at'").first()))
    await env.DB.prepare('ALTER TABLE calendar_google_accounts ADD COLUMN last_checked_at TEXT').run();
  const old=await settings(env);
  if(old.calendarOAuth&&old.calendarSubject&&old.calendarRefreshToken&&old.calendarToken)
    await env.DB.prepare('INSERT OR IGNORE INTO calendar_google_accounts(subject,email,token,refresh,expires,client) VALUES(?,?,?,?,?,?)')
      .bind(old.calendarSubject,old.calendarAccount,old.calendarToken,old.calendarRefreshToken,old.calendarExpiresAt||0,old.calendarGrantClient??null).run();
}
const writeSettings=(env,entries)=>entries.map(([key,value])=>env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,JSON.stringify(value)));
const activeSettings=row=>[['calendarToken',row.token],['calendarRefreshToken',row.refresh],['calendarGrantClient',row.client],['calendarExpiresAt',row.expires],['calendarAccount',row.email],['calendarSubject',row.subject],['calendarVerified',false],['calendarOAuth',true],['calendarReadApproved',true],['calendarProvider','Google']];
export async function disconnectCalendarAccount(env,subject){
  const current=await settings(env);
  need(await env.DB.prepare('SELECT subject FROM calendar_google_accounts WHERE subject=?').bind(subject).first(),'Google-Konto fehlt.',404);
  const next=current.calendarSubject===subject?await env.DB.prepare('SELECT * FROM calendar_google_accounts WHERE subject<>? ORDER BY email LIMIT 1').bind(subject).first():null;
  const changes=[env.DB.prepare('DELETE FROM calendar_google_accounts WHERE subject=?').bind(subject)];
  changes.push(env.DB.prepare('UPDATE calendar_sources SET enabled=0,auto_sync=0,revision=revision+1 WHERE account_subject=?').bind(subject));
  if(current.calendarSubject===subject){
    if(next)changes.push(...writeSettings(env,[...activeSettings(next),['calendarId',null],['calendarSyncApproved',false]]));
    else changes.push(...writeSettings(env,[['calendarToken',null],['calendarRefreshToken',null],['calendarGrantClient',null],['calendarAccount',null],['calendarSubject',null],['calendarOAuth',false],['calendarVerified',false],['calendarReadApproved',false],['calendarSyncApproved',false],['calendarId',null]]));
  }
  await env.DB.batch(changes);
}
export async function selectWorkCalendar(env,subject,calendarId){
  const row=await env.DB.prepare('SELECT * FROM calendar_google_accounts WHERE subject=?').bind(subject).first();
  need(row,'Google-Konto fehlt.',404);
  await env.DB.batch(writeSettings(env,[...activeSettings(row),['calendarId',calendarId],['calendarSyncApproved',false]]));
}
export async function calendarAuthorize(env,email,now=Date.now()){
  need(digest(email)===env.OWNER_EMAIL_SHA256,'Nur der Betreiber darf den Kalender verbinden.',403);
  const client=await googleWebClient(env);
  const state=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
  await env.DB.prepare('INSERT INTO calendar_oauth_states VALUES(?,?,?,?)').bind(digest(state),digest(email),await protect(env,JSON.stringify({verifier,client})),now+600000).run();
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  for(const [key,value] of Object.entries({client_id:client.id,redirect_uri:calendarRedirectUri(env),response_type:'code',scope:calendarScopes.join(' '),access_type:'offline',prompt:'select_account consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}))url.searchParams.set(key,value);
  return Response.redirect(url,303);
}
async function exchange(env,params,pinned){const client=pinned??await googleWebClient(env,{legacy:true});const result=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...params,client_id:client.id,client_secret:client.secret})});if([401,403].includes(result.status))throw Object.assign(new AppError('Google-Kalender benötigt eine erneute Autorisierung (HTTP '+result.status+'). Google-Leserechte fehlen oder der Zugang wurde widerrufen.',502),{providerStatus:result.status});const data=await result.json();
  if(!result.ok&&data.error==='invalid_grant')throw new AppError('Google-Kalender: Freigabe abgelaufen oder widerrufen. Bitte das betroffene Konto erneut verbinden.',409);
  if(!result.ok&&['invalid_client','unauthorized_client'].includes(data.error))throw new AppError('Google-Kalender: OAuth-Webclient abgelehnt. Bitte Client-ID und Secret prüfen und erneut verbinden.',409);
  need(result.ok&&typeof data.access_token==='string'&&Number.isFinite(data.expires_in)&&data.expires_in>0,'Google hat keinen verwendbaren Kalenderzugang bestätigt.',502);return data;}
export async function calendarCallback(env,request,email,now=Date.now()){
  need(email&&digest(email)===env.OWNER_EMAIL_SHA256,'Bitte zuerst als Betreiber anmelden.',403);
  const url=new URL(request.url),state=url.searchParams.get('state');need(/^[a-f0-9]{64}$/.test(state??''),'OAuth-Zustand ungültig.',403);
  const record=await env.DB.prepare('DELETE FROM calendar_oauth_states WHERE hash=? AND owner_hash=? AND expires_at>? RETURNING verifier').bind(digest(state),digest(email),now).first();need(record,'OAuth-Freigabe abgelaufen oder bereits verwendet.',403);
  need(!url.searchParams.has('error')&&url.searchParams.get('code'),'Google-Freigabe wurde nicht abgeschlossen.',409);
  const stored=await unprotect(env,record.verifier);
  const grant=stored.startsWith('{')?JSON.parse(stored):{verifier:stored,client:await googleWebClient(env,{legacy:true})};
  const data=await exchange(env,{grant_type:'authorization_code',code:url.searchParams.get('code'),redirect_uri:calendarRedirectUri(env),code_verifier:grant.verifier},grant.client);
  const granted=new Set(String(data.scope??'').split(' '));need(calendarScopes.slice(2).every(scope=>granted.has(scope)),'Bitte die benötigten Kalenderrechte freigeben.',409);
  const identityResponse=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+data.access_token}});const identity=await identityResponse.json();need(identityResponse.ok&&identity.email_verified===true&&identity.sub&&typeof identity.email==='string'&&identity.email.includes('@'),'Google hat keine verifizierte Kontoadresse bestätigt.',403);
  const config=await settings(env),old=await env.DB.prepare('SELECT * FROM calendar_google_accounts WHERE subject=?').bind(identity.sub).first();
  const pinned=await protect(env,JSON.stringify(grant.client));
  const sameClient=old?.client&&JSON.parse(await unprotect(env,old.client)).id===grant.client.id;
  const refresh=data.refresh_token?await protect(env,data.refresh_token):sameClient?old.refresh:null;
  need(refresh,'Bitte den dauerhaften Kalenderzugriff für dieses Konto erneut freigeben.',409);
  const row={subject:identity.sub,email:identity.email.trim().toLowerCase(),token:await protect(env,data.access_token),refresh,expires:now+data.expires_in*1000,client:pinned};
  const upsert=env.DB.prepare('INSERT INTO calendar_google_accounts(subject,email,token,refresh,expires,client,last_error,last_checked_at) VALUES(?,?,?,?,?,?,NULL,?) ON CONFLICT(subject) DO UPDATE SET email=excluded.email,token=excluded.token,refresh=excluded.refresh,expires=excluded.expires,client=excluded.client,last_error=NULL,last_checked_at=excluded.last_checked_at').bind(row.subject,row.email,row.token,row.refresh,row.expires,row.client,new Date(now).toISOString());
  await env.DB.batch([upsert,...(!config.calendarOAuth||config.calendarSubject===row.subject?writeSettings(env,activeSettings(row)):[])]);
  return Response.redirect(env.PANEL_ORIGIN+'/?kalenderkonto='+encodeURIComponent(row.subject)+'#settings-kalender',303);
}
let calendarRefreshing=new WeakMap();
const pendingAccounts=new WeakMap();
async function accountToken(env,subject,now){
  const row=await env.DB.prepare('SELECT * FROM calendar_google_accounts WHERE subject=?').bind(subject).first();
  need(row,'Dieses Google-Konto bitte erneut verbinden.',409);
  if(row.expires>now+60000)return unprotect(env,row.token);
  let jobs=pendingAccounts.get(env.DB);if(!jobs){jobs=new Map();pendingAccounts.set(env.DB,jobs);}
  if(jobs.has(subject))return jobs.get(subject);
  const refresh=async()=>{
    const result=await exchange(env,{grant_type:'refresh_token',refresh_token:await unprotect(env,row.refresh)},row.client?JSON.parse(await unprotect(env,row.client)):null);
    const changed=await env.DB.prepare('UPDATE calendar_google_accounts SET token=?,expires=?,refresh=? WHERE subject=? AND token=? AND refresh=?')
      .bind(await protect(env,result.access_token),now+result.expires_in*1000,result.refresh_token?await protect(env,result.refresh_token):row.refresh,subject,row.token,row.refresh).run();
    need(changed.meta.changes,'Kalenderverbindung wurde zwischenzeitlich geändert.',409);
    return result.access_token;
  };
  const job=refresh().finally(()=>jobs.delete(subject));jobs.set(subject,job);return job;
}
export async function calendarAccessToken(env,now=Date.now(),{diagnostic=false,subject=null}={}){
  if(subject)return accountToken(env,subject,now);
  const config=await settings(env);need(config.calendarOAuth&&config.calendarRefreshToken,'Dauerhafter Google-Kalenderzugang fehlt.',409);
  if(config.calendarSubject&&(await env.DB.prepare('SELECT 1 FROM calendar_google_accounts WHERE subject=?').bind(config.calendarSubject).first()))return accountToken(env,config.calendarSubject,now);
  if(config.calendarExpiresAt>now+60000)return unprotect(env,config.calendarToken);
  if(!calendarRefreshing.has(env.DB))calendarRefreshing.set(env.DB,(async()=>{try{const data=await exchange(env,{grant_type:'refresh_token',refresh_token:await unprotect(env,config.calendarRefreshToken)},config.calendarGrantClient?JSON.parse(await unprotect(env,config.calendarGrantClient)):null);const statements=[env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('calendarToken',JSON.stringify(await protect(env,data.access_token))),env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('calendarExpiresAt',JSON.stringify(now+data.expires_in*1000))];if(data.refresh_token)statements.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind('calendarRefreshToken',JSON.stringify(await protect(env,data.refresh_token))));await env.DB.batch(statements);return data.access_token;}catch(error){if(!diagnostic)await setting(env,'calendarVerified',false);throw error instanceof AppError?error:new AppError('Kalenderzugang muss erneut verbunden werden.',502);}finally{calendarRefreshing.delete(env.DB);}})());
  return calendarRefreshing.get(env.DB);
}

export async function verifySelectedCalendar(env,config,{diagnostic=false}={}){
  need(config.calendarId&&config.calendarProvider==='Google','Bitte einen Google-Arbeitskalender auswählen.',409);
  const token=await calendarAccessToken(env,Date.now(),{diagnostic,subject:config.calendarSubject});
  const url=new URL('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(config.calendarId));
  url.searchParams.set('fields','id,timeZone');
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(15000)});
  need(response.ok,'Kalender-Verbindung fehlgeschlagen: HTTP '+response.status,502);
  const data=await response.json();
  need(data.id&&typeof data.timeZone==='string'&&(config.calendarId==='primary'||data.id===config.calendarId),'Google hat den gewählten Kalender nicht bestätigt.',502);
  if(!diagnostic){
    const changed=await env.DB.prepare(`INSERT INTO settings(key,value) SELECT 'calendarVerified','true'
      WHERE (SELECT value FROM settings WHERE key='calendarOAuth')='true'
      AND (SELECT value FROM settings WHERE key='calendarId')=?
      AND (SELECT value FROM settings WHERE key='calendarSubject') IS ?
      AND (SELECT value FROM settings WHERE key='calendarRefreshToken')=?
      ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
      .bind(JSON.stringify(config.calendarId),config.calendarSubject===undefined?null:JSON.stringify(config.calendarSubject),JSON.stringify(config.calendarRefreshToken)).run();
    need(changed.meta.changes,'Kalenderauswahl wurde während der Prüfung geändert.',409);
  }
  return {ok:true,message:'Lesender Zugriff auf den Arbeitskalender bestätigt.'};
}
