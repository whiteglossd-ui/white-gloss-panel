import {randomBytes,timingSafeEqual} from 'node:crypto';
import {need,transition} from '../src/domain.mjs';
import {assertRecordOperation} from '../src/record-compat.mjs';
import {authResponse,digest,limited} from './auth.mjs';
import {listTeamBank,classifyBank} from './bank-accounting.mjs';
import {derive,inputFor} from './password-auth.mjs';
import {WORKSHOP_GRANT,workshopSchema,workshopToday,handleWorkshop,workshopVisible} from './workshop.mjs';
// 2E-5: Nur der Schalter (ohne statische Importe), damit bei ausgeschaltetem Bereich kein Datenkern-Modul geladen wird.
import {datenkernEnabled,DATENKERN_TEAM_GRANT,DATENKERN_TEAM_GRANT_ALT,DATENKERN_TEAM_LABEL,isDatenkernTeamPath,datenkernTeamRoute} from './datenkern-schalter.mjs';

import {PARTNER_GRANT,PARTNER_PFAD,handlePartner} from './ki-zentrale-partner.mjs';

const grants={
  'orders.read':'Aufträge ansehen','orders.note':'Auftragsnotizen hinzufügen',
  [WORKSHOP_GRANT]:'Werkstatt · nur zugewiesene Aufträge bearbeiten',
  'customers.read':'Kundenkontakte ansehen','appointments.read':'Auftragstermine ansehen',
  'team.manage':'Adminrecht · Mitarbeiter verwalten','bank.assign':'Kontorecht · Bankumsätze ansehen und zuordnen',
  [PARTNER_GRANT]:'Partner · nur zugeteilte Partneraufträge sehen und bearbeiten',
  // 2E-5: nur mit Schalter an angeboten (offered), nie zusammen mit workshop.operate (permissions), weiter nur wer es hat (managerAccess).
  [DATENKERN_TEAM_GRANT]:DATENKERN_TEAM_LABEL
};
/** Rechte, die die Einstellungen gerade anbieten. Schalter aus: wie vor 2E-5. @param {any} env */
const offered=env=>datenkernEnabled(env)?grants:Object.fromEntries(Object.entries(grants).filter(([grant])=>grant!==DATENKERN_TEAM_GRANT));
const token=()=>randomBytes(32).toString('hex');
const cookie='__Host-wg-team';
const duration=8*3600000;
const accountFields='id,email,enabled,permissions,revision';
export function teamSchema(env){
  env.DB.sql.exec(`CREATE TABLE IF NOT EXISTS team_accounts(
    id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,enabled INTEGER NOT NULL,permissions TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,salt TEXT,derived TEXT,activation TEXT,activation_until INTEGER);
    CREATE TABLE IF NOT EXISTS team_sessions(hash TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES team_accounts(id),revision INTEGER NOT NULL,expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS team_session_account ON team_sessions(account_id)`);
  workshopSchema(env);
}
/** Umbenanntes Recht (datenkern.entwurf → datenkern.ansehen) beim Lesen übersetzen. Beim nächsten Speichern steht der neue Name da. */
const currentGrants=list=>[...new Set(list.map(grant=>grant===DATENKERN_TEAM_GRANT_ALT?DATENKERN_TEAM_GRANT:grant))];
function account(row){return {id:row.id,email:row.email,enabled:Boolean(row.enabled),permissions:currentGrants(JSON.parse(row.permissions)),revision:row.revision};}
/** @param {any} input @param {Record<string,string>} [known] Rechte, gegen die geprüft wird (Standard: alle bekannten). */
function permissions(input,known=grants){
  need(Array.isArray(input)&&input.every(p=>Object.hasOwn(known,p)),'Ungültige Berechtigung.');
  need(!input.includes('orders.note')||input.includes('orders.read'),'Notizen benötigen Leserechte für Aufträge.');
  if(input.includes(WORKSHOP_GRANT))need(input.every(grant=>[WORKSHOP_GRANT,'orders.read','orders.note','appointments.read'].includes(grant)),'Werkstattzugänge dürfen keine erweiterten Rechte erhalten.',403);
  if(input.includes(PARTNER_GRANT))need(input.length===1,'Partnerzugänge sehen nur ihre zugeteilten Aufträge und dürfen keine weiteren Rechte erhalten.',403);
  return JSON.stringify([...new Set(input)].sort());
}
export async function administerTeam(env,request,isOwner){
  need(isOwner,'Nur für den Betreiber.',403);
  return manageAccounts(env,request,false);
}
function managerAccess(env,request,delegated){
  const available=offered(env);
  if(!delegated)return {allowed:available,who:null};
  const who=session(env,request);
  need(who.permissions.includes('team.manage'),'Mitarbeiterverwaltung nicht freigegeben.',403);
  // Kontorecht gibt nur weiter, wer es selbst hat. B-3 (Antigravity, Lars 22.12.2026): Das Datenkern-Recht vergibt und entzieht
  // nur Lars selbst, nie ein Mitarbeiter mit Verwaltungsrecht. Wer es trägt, ist damit auch für Mitarbeiter-Verwalter nicht änderbar.
  const allowed=Object.fromEntries(Object.entries(available).filter(([grant])=>grant!=='team.manage'&&grant!==DATENKERN_TEAM_GRANT&&(grant!=='bank.assign'||who.permissions.includes(grant))));
  return {allowed,who};
}
function mayManage(person,access){
  return !access.who||person.id!==access.who.id&&person.permissions.every(grant=>Object.hasOwn(access.allowed,grant));
}
async function manageAccounts(env,request,delegated){
  const db=env.DB.sql,access=managerAccess(env,request,delegated);
  if(request.method==='GET'){
    const accounts=db.prepare('SELECT '+accountFields+' FROM team_accounts ORDER BY email').all().map(account);
    return authResponse({grants:access.allowed,accounts:accounts.map(person=>({...person,editable:mayManage(person,access)}))});
  }
  need(request.method==='POST','Methode nicht erlaubt.',405);
  const data=await inputFor(env,request);
  let rules=permissions(data.permissions,offered(env));
  const current=managerAccess(env,request,delegated);
  need(data.permissions.every(grant=>Object.hasOwn(current.allowed,grant)),'Diese Berechtigung kann hier nicht vergeben werden.',403);
  if(data.action==='create'){
    const email=String(data.email||'').trim().toLowerCase();
    need(email.length<=180&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&digest(email)!==env.OWNER_EMAIL_SHA256,'Gültige Mitarbeiteradresse eingeben.');
    const raw=token(),id=crypto.randomUUID();
    const result=db.prepare('INSERT INTO team_accounts(id,email,enabled,permissions,activation,activation_until) VALUES(?,?,1,?,?,?) ON CONFLICT(email) DO NOTHING').run(id,email,rules,digest(raw),Date.now()+86400000);
    need(result.changes,'Diese Adresse ist bereits vergeben.',409);
    return authResponse({id,activationUrl:env.PANEL_ORIGIN+'/mitarbeiter#einrichten='+raw});
  }
  need(['update','reset'].includes(data.action)&&typeof data.enabled==='boolean'&&typeof data.id==='string'&&Number.isSafeInteger(data.revision),'Ungültige Änderung.');
  const previous=db.prepare('SELECT '+accountFields+' FROM team_accounts WHERE id=?').get(data.id);
  if(previous)need(mayManage(account(previous),current),'Dieser Zugang wird vom Betreiber verwaltet.',403);
  // 2E-5: Ein Recht, das gerade nicht angeboten wird (Schalter aus), bleibt beim Speichern erhalten (Rückweg ohne Verlust).
  // Ausnahme Werkstattzugang: Er bekommt nie erweiterte Rechte, das verborgene Recht fällt dann weg.
  const hidden=previous&&!data.permissions.includes(WORKSHOP_GRANT)?account(previous).permissions.filter(grant=>Object.hasOwn(grants,grant)&&!Object.hasOwn(current.allowed,grant)):[];
  if(hidden.length)rules=permissions([...data.permissions,...hidden]);
  const raw=data.action==='reset'?token():'';
  const reset=raw?',salt=NULL,derived=NULL,activation=?,activation_until=?':'';
  const result=db.prepare('UPDATE team_accounts SET enabled=?,permissions=?,revision=revision+1'+reset+' WHERE id=? AND revision=?')
    .run(Number(data.enabled),rules,...(raw?[digest(raw),Date.now()+86400000]:[]),data.id,data.revision);
  need(result.changes,'Zugang wurde geändert. Bitte neu laden.',409);
  db.prepare('DELETE FROM team_sessions WHERE account_id=?').run(data.id);
  return authResponse(raw?{activationUrl:env.PANEL_ORIGIN+'/mitarbeiter#einrichten='+raw}:{ok:true});
}
function cookieHash(request){
  const value=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
  return value&&/^[a-f0-9]{64}$/.test(value)?digest(value):'';
}
function session(env,request){
  const row=env.DB.sql.prepare('SELECT a.* FROM team_accounts a JOIN team_sessions s ON a.id=s.account_id WHERE s.hash=? AND s.expires>? AND s.revision=a.revision AND a.enabled=1').get(cookieHash(request),Date.now());
  need(row,'Bitte im Mitarbeiterzugang anmelden.',401);return account(row);
}
export function hasWorkshopSession(env,request){
  if(!cookieHash(request))return false;
  try{return session(env,request).permissions.includes(WORKSHOP_GRANT);}catch{return false;}
}
async function authenticate(env,request,activate){
  const data=await inputFor(env,request),email=String(data.email||'').trim().toLowerCase(),now=Date.now(),db=env.DB.sql;
  need(email.length<=180&&typeof data.password==='string'&&data.password.length<=128&&data.password.length>0,'Anmeldedaten prüfen.',400);
  const blocked=await limited(env,'team-ip:'+(request.headers.get('x-forwarded-for')||'unknown').slice(0,80),now,30);
  need(!await limited(env,'team-email:'+email,now,12)&&!blocked,'Zu viele Anmeldeversuche.',429);
  const row=db.prepare('SELECT * FROM team_accounts WHERE email=? AND enabled=1').get(email);
  if(activate){
    need(row&&typeof data.token==='string'&&data.token.length===64&&digest(data.token)===row.activation&&row.activation_until>now,'Einrichtungslink ungültig oder abgelaufen.',403);
    need(Array.from(data.password).length>=15,'Mindestens 15 Zeichen eingeben.');
    const salt=token(),hash=await derive(data.password,salt);
    need(db.prepare('UPDATE team_accounts SET salt=?,derived=?,activation=NULL,activation_until=NULL WHERE id=? AND enabled=1 AND revision=? AND activation=? AND activation_until>?').run(salt,hash.toString('hex'),row.id,row.revision,row.activation,Date.now()).changes,'Einrichtungslink ungültig.',409);
  }else{
    const key=await derive(data.password,row?.salt||'00'.repeat(32));
    need(row?.derived&&timingSafeEqual(key,Buffer.from(row.derived,'hex')),'Anmeldedaten prüfen.',401);
  }
  const raw=token();
  db.prepare('DELETE FROM team_sessions WHERE expires<=?').run(now);
  need(db.prepare('INSERT INTO team_sessions SELECT ?,id,revision,? FROM team_accounts WHERE id=? AND enabled=1 AND revision=?').run(digest(raw),now+duration,row.id,row.revision).changes,'Bitte erneut anmelden.',409);
  const response=authResponse({ok:true});response.headers.set('Set-Cookie',cookie+'='+raw+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+duration/1000);return response;
}
const visibleOrder="synthetic=0 AND json_extract(data,'$.trash.deletedAt') IS NULL";
const lists={
  orders:"SELECT id,wg AS title,status AS detail,version FROM orders WHERE "+visibleOrder+" ORDER BY updated_at DESC,id",
  customers:"SELECT id,COALESCE(NULLIF(json_extract(data,'$.name'),''),json_extract(data,'$.company')) AS title, json_extract(data,'$.email') AS email,json_extract(data,'$.phone') AS phone FROM customers WHERE synthetic=0 ORDER BY title,id",
  appointments:"SELECT a.order_id AS id,o.wg AS title,a.start,a.end FROM appointments a JOIN orders o ON o.id=a.order_id WHERE o."+visibleOrder+" AND a.end>=? ORDER BY a.start,a.order_id"
};
export async function handleTeam(env,request){
  const url=new URL(request.url),path=url.pathname,db=env.DB.sql;
  if(path==='/mitarbeiter'){need(request.method==='GET','Methode nicht erlaubt.',405);return env.ASSETS.fetch(new Request(new URL('/team.html',env.PANEL_ORIGIN)));}
  if(path==='/api/team-login'||path==='/api/team-activate'){
    need(request.method==='POST','Methode nicht erlaubt.',405);return authenticate(env,request,path.endsWith('activate'));
  }
  const who=session(env,request);
  // 2E-5: „Webseite & Preise“ für Mitarbeiter, nur mit Schalter an. Schalter aus: wie jeder unbekannte Bereich (404).
  if(datenkernEnabled(env)&&isDatenkernTeamPath(path))return datenkernTeamRoute(env,request,who);
  if(path===PARTNER_PFAD)return handlePartner(env,request,who);
  const workshop=who.permissions.includes(WORKSHOP_GRANT);
  const workspace=path.match(/^\/api\/team-work\/shop\/([a-z0-9-]+)(?:\/(intake|return|status|photo)(?:\/([a-z0-9-]+))?)?$/i);
  if(workspace)return handleWorkshop(env,request,()=>session(env,request),workspace);
  if(path==='/api/team-work/team')return manageAccounts(env,request,true);
  if(path==='/api/team-work/bank'||path==='/api/team-work/bank/classify'){
    const authorize=()=>{
      const member=session(env,request);need(member.permissions.includes('bank.assign'),'Kontorecht fehlt.',403);
      return 'staff:'+member.id;
    };
    authorize();
    if(path.endsWith('/classify')){need(request.method==='POST','Methode nicht erlaubt.',405);return classifyBank(env,request,authorize);}
    need(request.method==='GET','Methode nicht erlaubt.',405);return authResponse(await listTeamBank(env));
  }
  if(path==='/api/team-work/logout'){
    need(request.method==='POST','Methode nicht erlaubt.',405);await inputFor(env,request);
    db.prepare('DELETE FROM team_sessions WHERE hash=?').run(cookieHash(request));
    const r=authResponse({ok:true});r.headers.set('Set-Cookie',cookie+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');return r;
  }
  if(path==='/api/team-work/session'&&request.method==='GET')return authResponse({email:who.email,permissions:who.permissions.filter(grant=>grant!==DATENKERN_TEAM_GRANT||datenkernEnabled(env))});
  if(path==='/api/team-work/today'){
    need(request.method==='GET','Methode nicht erlaubt.',405);
    const ordersAllowed=who.permissions.includes('orders.read')||workshop,appointmentsAllowed=who.permissions.includes('appointments.read');
    need(ordersAllowed||appointmentsAllowed,'Tagesansicht nicht freigegeben.',403);
    const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}),now=Date.now(),day=format.format(now);
    const orders=workshop?workshopToday(env,who):ordersAllowed?db.prepare(`SELECT id,wg AS title,status AS detail,version FROM orders WHERE ${visibleOrder}
      AND status IN ('Termin verbindlich','In Arbeit') AND COALESCE(json_extract(data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
      ORDER BY updated_at DESC,id LIMIT 50`).all():[];
    const appointments=appointmentsAllowed?db.prepare(`SELECT a.order_id AS id,o.wg AS title,a.start,a.end FROM appointments a JOIN orders o ON o.id=a.order_id
      WHERE o.synthetic=0 AND json_extract(o.data,'$.trash.deletedAt') IS NULL AND COALESCE(json_extract(o.data,'$.recordsRestriction.status'),'') NOT IN ('blocked','anonymized')
      AND (? IS NULL OR json_extract(o.data,'$.workshop.assignedTo')=?)
      AND a.start<? AND a.end>? ORDER BY a.start,a.order_id`).all(workshop?who.id:null,who.id,new Date(now+86400000).toISOString(),new Date(now-86400000).toISOString())
      .filter(row=>[row.start,row.end].every(value=>Number.isFinite(Date.parse(value)))&&format.format(new Date(row.start))<=day&&format.format(new Date(row.end))>=day).slice(0,50):[];
    return authResponse({day,orders,appointments});
  }
  if(path==='/api/team-work/orders/note'){
    need(request.method==='POST','Methode nicht erlaubt.',405);
    need(who.permissions.includes('orders.note'),'Aktion nicht freigegeben.',403);
    const input=await inputFor(env,request);need(typeof input.id==='string'&&Number.isSafeInteger(input.version)&&typeof input.note==='string'&&input.note.trim()&&input.note.length<=2000,'Notiz und Auftragsversion prüfen.');
    const row=db.prepare('SELECT id,wg,status,version,data FROM orders WHERE id=? AND '+visibleOrder).get(input.id);
    need(row,'Auftrag nicht gefunden.',404);const order={...JSON.parse(row.data),id:row.id,wg:row.wg,status:row.status,version:row.version};
    if(workshop)need(order.workshop?.assignedTo===who.id,'Auftrag nicht gefunden.',404);
    assertRecordOperation(order,'note');
    const now=new Date().toISOString(),next=transition(order,'note',{note:input.note},now,'staff');
    need(session(env,request).permissions.includes('orders.note'),'Aktion nicht freigegeben.',403);
    const result=db.prepare('UPDATE orders SET data=?,version=version+1,updated_at=?,actor=?,action=? WHERE id=? AND version=? AND '+visibleOrder).run(JSON.stringify(next),now,'staff:'+who.id,'note',order.id,input.version);
    need(result.changes,'Auftrag wurde geändert. Bitte neu laden.',409);return authResponse({ok:true});
  }
  const module=path.slice('/api/team-work/'.length);need(Object.hasOwn(lists,module),'Bereich nicht gefunden.',404);
  need(request.method==='GET','Methode nicht erlaubt.',405);need(who.permissions.includes(module+'.read'),'Bereich nicht freigegeben.',403);
  const offset=Number(url.searchParams.get('offset')||0);need(Number.isSafeInteger(offset)&&offset>=0,'Ungültige Seite.');
  if(workshop&&module==='orders'){
    const items=db.prepare(`SELECT id,wg AS title,status AS detail,version FROM orders WHERE ${workshopVisible} AND json_extract(data,'$.workshop.assignedTo')=? ORDER BY updated_at DESC,id LIMIT 51 OFFSET ?`).all(who.id,offset);
    return authResponse({items:items.slice(0,50),next:items.length>50?offset+50:null});
  }
  if(workshop&&module==='appointments'){
    const items=db.prepare(`SELECT a.order_id AS id,o.wg AS title,a.start,a.end FROM appointments a JOIN orders o ON o.id=a.order_id
      WHERE o.id IN (SELECT id FROM orders WHERE ${workshopVisible} AND json_extract(data,'$.workshop.assignedTo')=?) AND a.end>=? ORDER BY a.start,a.order_id LIMIT 51 OFFSET ?`).all(who.id,new Date().toISOString(),offset);
    return authResponse({items:items.slice(0,50),next:items.length>50?offset+50:null});
  }
  const items=db.prepare(lists[module]+' LIMIT 51 OFFSET ?').all(...(module==='appointments'?[new Date().toISOString()]:[]),offset);
  return authResponse({items:items.slice(0,50),next:items.length>50?offset+50:null});
}
