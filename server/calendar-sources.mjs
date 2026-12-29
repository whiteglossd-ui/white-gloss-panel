// Separate read-only calendar cache. External events never update orders or the business write calendar.
import {randomUUID} from 'node:crypto';
import {AppError,need,text,berlinISO} from '../src/domain.mjs';
import {settings} from '../src/worker.mjs';
import {calendarAccessToken,calendarOAuthSchema,disconnectCalendarAccount,selectWorkCalendar} from './calendar-oauth.mjs';

const ROOT='/api/calendar-sources',UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const COLORS=['blue','green','orange','purple','red','teal'],MAX_EVENTS=5000;
const json=value=>Response.json(value,{headers:{'Cache-Control':'no-store'}});
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const instant=value=>typeof value==='string'&&day(value.slice(0,10))&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value));

export async function calendarSourcesSchema(env){
  await calendarOAuthSchema(env);
  await env.DB.batch([
    `CREATE TABLE IF NOT EXISTS calendar_sources(id TEXT PRIMARY KEY,provider_id TEXT NOT NULL UNIQUE,name TEXT NOT NULL,color TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,auto_sync INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,sync_token TEXT,window_start TEXT,window_end TEXT,full_sync_at TEXT,last_attempt_at TEXT,last_success_at TEXT,last_error TEXT,sync_lock TEXT,sync_started_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS calendar_cached_events(source_id TEXT NOT NULL REFERENCES calendar_sources(id),event_id TEXT NOT NULL,title TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL,all_day INTEGER NOT NULL,event_timezone TEXT,PRIMARY KEY(source_id,event_id))`,
    `CREATE TABLE IF NOT EXISTS calendar_event_files(source_id TEXT NOT NULL,event_id TEXT NOT NULL,files TEXT NOT NULL,PRIMARY KEY(source_id,event_id),FOREIGN KEY(source_id,event_id) REFERENCES calendar_cached_events(source_id,event_id) ON DELETE CASCADE)`,
    'CREATE INDEX IF NOT EXISTS calendar_cached_events_start ON calendar_cached_events(start)'
  ].map(sql=>env.DB.prepare(sql)));
  if(!(await env.DB.prepare("SELECT name FROM pragma_table_info('calendar_sources') WHERE name='account_subject'").first()))
    await env.DB.prepare('ALTER TABLE calendar_sources ADD COLUMN account_subject TEXT').run();
  // Alte IDs und Cache-Verweise erhalten. Mehrere Konten können denselben Kalender freigeben.
  if(!(await env.DB.prepare("SELECT name FROM pragma_table_info('calendar_sources') WHERE name='google_id'").first()))
    await env.DB.prepare('ALTER TABLE calendar_sources ADD COLUMN google_id TEXT').run();
  const prior=await settings(env);
  if(prior.calendarSubject)await env.DB.prepare('UPDATE calendar_sources SET account_subject=? WHERE account_subject IS NULL').bind(prior.calendarSubject).run();
}
async function input(request){
  need(request.headers.get('origin')===new URL(request.url).origin,'Ungültiger Ursprung.',403);
  need(request.headers.get('content-type')?.startsWith('application/json'),'JSON-Eingabe erforderlich.',415);
  const raw=await request.text();need(raw.length<8000,'Anfrage zu groß.',413);
  let value;try{value=JSON.parse(raw);}catch{throw new AppError('Ungültige Eingabe.');}
  need(value&&typeof value==='object'&&!Array.isArray(value),'Ungültige Eingabe.');return value;
}
async function accountEmail(env,subject){
  if(!subject)return '';
  return (await env.DB.prepare('SELECT email FROM calendar_google_accounts WHERE subject=?').bind(subject).first())?.email??'';
}
async function rememberAccountAccess(env,subject,error){
  if(!subject)return;
  await env.DB.prepare('UPDATE calendar_google_accounts SET last_error=?,last_checked_at=? WHERE subject=?').bind(error,new Date().toISOString(),subject).run();
}
function permissionMessage(email){
  return (email?email+': ':'')+'Google-Leserechte fehlen oder sind abgelaufen. Bitte dieses Google-Konto neu verbinden.';
}
async function google(env,path,params={},subject=null){
  const saved=await settings(env);need(subject||(saved.calendarOAuth&&saved.calendarReadApproved===true),'Google erneut verbinden und die Leserechte für zusätzliche Kalender freigeben.',409);
  const account=subject||saved.calendarSubject||null,email=await accountEmail(env,account);
  let token;
  try{token=await calendarAccessToken(env,Date.now(),{subject:account});}
  catch(error){
    const message=error instanceof AppError?error.message:permissionMessage(email);
    await rememberAccountAccess(env,account,/Leserechte|Autorisierung|Freigabe|verbinden/i.test(message)?permissionMessage(email):message);
    throw error instanceof AppError?error:new AppError(permissionMessage(email),409);
  }
  const url=new URL('https://www.googleapis.com/calendar/v3/'+path);
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'manual',signal:AbortSignal.timeout(15000)});
  if(response.status===410){const error=new AppError('Der Kalenderabgleich muss neu aufgebaut werden.',409);error.name='CalendarSyncExpired';throw error;}
  if(response.status===401||response.status===403){
    const message=permissionMessage(email);
    await rememberAccountAccess(env,account,message);
    throw new AppError(message,409);
  }
  need(response.status!==404,'Dieser Kalender ist nicht mehr freigegeben oder wurde entfernt.',409);
  need(response.ok,'Google-Kalender ist derzeit nicht erreichbar. Der bisherige Stand bleibt erhalten.',502);
  const raw=await response.text();need(raw.length<=4000000,'Google-Kalenderantwort ist zu groß.',502);
  let data;try{data=JSON.parse(raw);}catch{throw new AppError('Google-Kalenderantwort konnte nicht gelesen werden.',502);}
  need(data&&typeof data==='object'&&!Array.isArray(data),'Google-Kalenderantwort ist ungültig.',502);return data;
}
function calendarView(item){
  need(typeof item.id==='string'&&item.id.length>0&&item.id.length<=1000&&['reader','writer','owner'].includes(item.accessRole),'Dieser Kalender hat keine ausreichende Lesefreigabe.',409);
  return {providerId:item.id,name:text(item.summaryOverride||item.summary||'Google-Kalender',180),primary:item.primary===true,writable:item.accessRole==='owner'};
}
async function available(env,subject){
  const items=[],seen=new Set();let pageToken='';
  do{
    need(!seen.has(pageToken)&&seen.size<10,'Kalenderliste ist unvollständig. Bitte die Google-Freigaben prüfen.',502);seen.add(pageToken);
    const data=await google(env,'users/me/calendarList',{maxResults:250,...(pageToken?{pageToken}:{})},subject);need(Array.isArray(data.items),'Kalenderliste ist unvollständig.',502);
    for(const item of data.items){if(item.deleted||!['reader','writer','owner'].includes(item.accessRole))continue;items.push(calendarView(item));need(items.length<=500,'Zu viele Kalender für eine sichere Auswahl.',413);}
    pageToken=data.nextPageToken??'';need(typeof pageToken==='string'&&pageToken.length<10000,'Google-Paginierung ist ungültig.',502);
  }while(pageToken);
  await rememberAccountAccess(env,subject,null);
  return {items};
}
function sourceView(row){return {id:row.id,subject:row.account_subject,account:row.account_email,providerId:row.google_id??row.provider_id,name:row.name,color:row.color,enabled:row.enabled===1,autoSync:row.auto_sync===1,lastAttemptAt:row.last_attempt_at,lastSuccessAt:row.last_success_at,error:row.last_error,syncing:Boolean(row.sync_lock),windowStart:row.window_start,windowEnd:row.window_end};}
async function snapshot(env,params){
  const saved=await settings(env),sources=(await env.DB.prepare('SELECT s.*,g.email account_email FROM calendar_sources s LEFT JOIN calendar_google_accounts g ON g.subject=s.account_subject ORDER BY g.email,s.created_at,s.id').all()).results;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),from=params.get('from')||today;need(day(from),'Das Startdatum ist ungültig.');const to=params.get('to')||new Date(Date.parse(from+'T12:00:00Z')+31*86400000).toISOString().slice(0,10);
  need(day(from)&&day(to)&&to>from&&Date.parse(to)-Date.parse(from)<=366*86400000,'Bitte einen Zeitraum von höchstens 366 Tagen auswählen.');
  const fromInstant=berlinISO(from+'T00:00'),toInstant=berlinISO(to+'T00:00');
  const rows=(await env.DB.prepare('SELECT e.*,f.files,s.name source_name,s.color source_color FROM calendar_cached_events e LEFT JOIN calendar_event_files f USING(source_id,event_id) JOIN calendar_sources s ON s.id=e.source_id WHERE s.enabled=1 AND ((e.all_day=1 AND e.start<? AND e.end>?) OR (e.all_day=0 AND e.start<? AND e.end>?)) ORDER BY e.start,e.event_id LIMIT 1001').bind(to,from,toInstant,fromInstant).all()).results;
  const names=new Map(sources.map(s=>[s.id,s.account_email]));
  return {sources:sources.map(sourceView),events:rows.slice(0,1000).map(row=>({id:row.source_id+':'+row.event_id,sourceId:row.source_id,sourceName:[names.get(row.source_id),row.source_name].filter(Boolean).join(' · '),color:row.source_color,title:row.title,start:row.start,end:row.end,allDay:row.all_day===1,timeZone:row.event_timezone,...(row.files&&row.files!=='[]'?{files:JSON.parse(row.files)}:{})})),hasMore:rows.length>1000,range:{from,to},connection:{accounts:(await env.DB.prepare('SELECT subject,email,last_error AS lastError FROM calendar_google_accounts ORDER BY email').all()).results.map(account=>({subject:account.subject,email:account.email,lastError:account.lastError||null,needsReconnect:Boolean(account.lastError)})),activeSubject:saved.calendarSubject??null,activeCalendar:saved.calendarId??null,oauthConnected:saved.calendarOAuth===true,readApproved:saved.calendarReadApproved===true},timezone:'Europe/Berlin',cadenceMinutes:15,source:'stored-calendar-cache',retrievedAt:new Date().toISOString()};
}
async function saveSource(env,value){
  need(COLORS.includes(value.color),'Bitte eine Kalenderfarbe auswählen.');
  const old=value.id?await env.DB.prepare('SELECT * FROM calendar_sources WHERE id=?').bind(value.id).first():null;need(!value.id||old,'Kalenderquelle nicht gefunden.',404);
  const account=old?.account_subject||value.subject||(await settings(env)).calendarSubject||null;
  let providerId=old?.google_id??old?.provider_id;
  if(!old){
    providerId=text(value.providerId,1000);need(providerId,'Bitte einen Google-Kalender auswählen.');
    const selected=calendarView(await google(env,'users/me/calendarList/'+encodeURIComponent(providerId),{},account));need(selected.providerId===providerId,'Google hat einen anderen Kalender zurückgegeben.',502);
    need(!await env.DB.prepare('SELECT id FROM calendar_sources WHERE COALESCE(google_id,provider_id)=? AND account_subject IS ?').bind(providerId,account).first(),'Dieser Kalender ist bereits eingebunden.',409);
  }
  const name=text(value.name,180);need(name,'Kalendername fehlt.');const id=old?.id??randomUUID(),at=new Date().toISOString();
  const key=old?.provider_id??JSON.stringify([account,providerId]);
  const saved=await env.DB.prepare(`INSERT INTO calendar_sources(id,provider_id,name,color,enabled,auto_sync,created_at,updated_at,account_subject,google_id)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,enabled=excluded.enabled,auto_sync=excluded.auto_sync,revision=revision+1,updated_at=excluded.updated_at ON CONFLICT(provider_id) DO NOTHING`)
    .bind(id,key,name,value.color,value.enabled===undefined?old?.enabled??1:value.enabled===false?0:1,value.autoSync===undefined?old?.auto_sync??1:value.autoSync===false?0:1,at,at,account,providerId).run();
  need(saved.meta.changes,'Dieser Kalender ist bereits eingebunden.',409);return {ok:true,id};
}
function driveAttachments(item){
  if(!Array.isArray(item.attachments))return [];
  return item.attachments.slice(0,25).flatMap(file=>{
    let url;try{url=new URL(file.fileUrl);}catch{return [];}
    if(url.protocol!=='https:'||!['drive.google.com','docs.google.com'].includes(url.hostname))return [];
    const id=file.fileId||/\/d\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname)?.[1]||url.searchParams.get('id');
    if(!/^[A-Za-z0-9_-]{10,180}$/.test(id??''))return [];
    const key=url.searchParams.get('resourcekey');
    return [{id,name:text(file.title,200)||'Datei',...(key&&/^[A-Za-z0-9_-]{1,180}$/.test(key)?{key}:{})}];
  });
}
function eventView(item,windowStart,windowEnd){
  need(typeof item.id==='string'&&item.id.length>0&&item.id.length<=1024,'Google-Terminreferenz ist ungültig.',502);
  if(item.status==='cancelled'||item.extendedProperties?.private?.whiteGlossOrder)return {id:item.id,deleted:true};
  const allDay=Boolean(item.start?.date),start=allDay?item.start.date:item.start?.dateTime,end=allDay?item.end?.date:item.end?.dateTime;
  need(allDay?day(start)&&day(end):instant(start)&&instant(end),'Ein Google-Termin hat keine sicher lesbare Zeit.',502);
  // Keep all-day dates as dates; never shift them by the browser's timezone.
  const startMs=Date.parse(start),endMs=Date.parse(end);need(endMs>startMs,'Ein Google-Termin hat eine ungültige Dauer.',502);
  if(startMs>=Date.parse(windowEnd)||endMs<=Date.parse(windowStart))return {id:item.id,deleted:true};
  const timeZone=text(item.start?.timeZone,100)||null;
  return {id:item.id,files:driveAttachments(item),title:text(item.summary,500)||'Privater Termin',start:allDay?start:new Date(start).toISOString(),end:allDay?end:new Date(end).toISOString(),allDay,timeZone};
}
async function readEvents(env,source,full,now){
  const start=full?new Date(+now-31*86400000).toISOString():source.window_start,end=full?new Date(+now+366*86400000).toISOString():source.window_end;
  let pageToken='',nextSyncToken='';const pages=new Set(),events=new Map();
  do{
    need(!pages.has(pageToken)&&pages.size<10,'Kalenderbestand ist zu groß oder unvollständig. Der bisherige Stand bleibt erhalten.',502);pages.add(pageToken);
    const params={singleEvents:'true',showDeleted:'true',maxResults:500,...(full?{timeMin:start,timeMax:end}:{syncToken:source.sync_token}),...(pageToken?{pageToken}:{})};
    const data=await google(env,'calendars/'+encodeURIComponent(source.google_id??source.provider_id)+'/events',params,source.account_subject);need(Array.isArray(data.items),'Google-Terminliste ist unvollständig.',502);
    for(const item of data.items){const event=eventView(item,start,end);events.set(event.id,event);need(events.size<=MAX_EVENTS,'Kalenderbestand ist zu groß. Der bisherige Stand bleibt erhalten.',413);}
    pageToken=data.nextPageToken??'';need(typeof pageToken==='string'&&pageToken.length<10000,'Google-Paginierung ist ungültig.',502);
    if(!pageToken){nextSyncToken=data.nextSyncToken;need(typeof nextSyncToken==='string'&&nextSyncToken.length>0&&nextSyncToken.length<10000,'Google hat den vollständigen Synchronisationsstand nicht bestätigt.',502);}
  }while(pageToken);
  return {events:[...events.values()],start,end,nextSyncToken,full};
}
export async function syncCalendarSource(env,id,now=new Date()){
  need(UUID.test(id??''),'Kalenderquelle nicht gefunden.',404);
  const source=await env.DB.prepare('SELECT * FROM calendar_sources WHERE id=?').bind(id).first();need(source&&source.enabled===1,'Kalenderquelle ist nicht aktiv.',409);
  const claim=randomUUID(),at=new Date(now).toISOString(),stale=new Date(+now-10*60000).toISOString();
  const claimed=await env.DB.prepare('UPDATE calendar_sources SET sync_lock=?,sync_started_at=?,last_attempt_at=? WHERE id=? AND enabled=1 AND revision=? AND (sync_lock IS NULL OR sync_started_at<?)').bind(claim,at,at,id,source.revision,stale).run();need(claimed.meta.changes,'Dieser Kalender wird bereits synchronisiert.',409);
  try{
    let result;const oldCache=await env.DB.prepare('SELECT 1 FROM calendar_cached_events e LEFT JOIN calendar_event_files f USING(source_id,event_id) WHERE e.source_id=? AND f.source_id IS NULL LIMIT 1').bind(id).first();const full=Boolean(oldCache)||!source.sync_token||!source.window_start||!source.window_end||Date.parse(source.full_sync_at??'')<+now-30*86400000;
    try{result=await readEvents(env,source,full,now);}catch(error){if(error.name!=='CalendarSyncExpired'||full)throw error;result=await readEvents(env,source,true,now);}
    const current=await env.DB.prepare('SELECT * FROM calendar_sources WHERE id=? AND revision=? AND sync_lock=? AND enabled=1').bind(id,source.revision,claim).first();need(current,'Kalenderquelle wurde während des Abrufs geändert; bitte erneut synchronisieren.',409);
    const guard='EXISTS(SELECT 1 FROM calendar_sources WHERE id=? AND revision=? AND sync_lock=? AND enabled=1)',guardArgs=[id,source.revision,claim],statements=[];
    if(result.full)statements.push(env.DB.prepare('DELETE FROM calendar_cached_events WHERE source_id=? AND '+guard).bind(id,...guardArgs));
    for(const event of result.events){
      if(event.deleted)statements.push(env.DB.prepare('DELETE FROM calendar_cached_events WHERE source_id=? AND event_id=? AND '+guard).bind(id,event.id,...guardArgs));
      else statements.push(env.DB.prepare('INSERT INTO calendar_cached_events(source_id,event_id,title,start,end,all_day,event_timezone) SELECT ?,?,?,?,?,?,? WHERE '+guard+' ON CONFLICT(source_id,event_id) DO UPDATE SET title=excluded.title,start=excluded.start,end=excluded.end,all_day=excluded.all_day,event_timezone=excluded.event_timezone').bind(id,event.id,event.title,event.start,event.end,event.allDay?1:0,event.timeZone,...guardArgs));
      if(!event.deleted)statements.push(env.DB.prepare('INSERT INTO calendar_event_files(source_id,event_id,files) SELECT ?,?,? WHERE '+guard+' ON CONFLICT(source_id,event_id) DO UPDATE SET files=excluded.files').bind(id,event.id,JSON.stringify(event.files),...guardArgs));
    }
    // Enforce the cache bound before committing the new delta, including unchanged entries.
    const currentIds=new Set(result.full?[]:(await env.DB.prepare('SELECT event_id FROM calendar_cached_events WHERE source_id=?').bind(id).all()).results.map(row=>row.event_id));for(const event of result.events){if(event.deleted)currentIds.delete(event.id);else currentIds.add(event.id);}need(currentIds.size<=MAX_EVENTS,'Kalenderbestand ist zu groß. Der bisherige Stand bleibt erhalten.',413);
    statements.push(env.DB.prepare('UPDATE calendar_sources SET sync_token=?,window_start=?,window_end=?,full_sync_at=?,last_success_at=?,last_error=NULL,sync_lock=NULL,sync_started_at=NULL WHERE id=? AND revision=? AND sync_lock=? AND enabled=1').bind(result.nextSyncToken,result.start,result.end,result.full?at:source.full_sync_at,at,...guardArgs));
    const committed=await env.DB.batch(statements);need(committed.at(-1)?.meta.changes,'Kalenderquelle wurde während des Abrufs geändert; bitte erneut synchronisieren.',409);return {ok:true};
  }catch(error){
    const message=error instanceof AppError?error.message:'Kalenderabgleich fehlgeschlagen. Der bisherige Stand bleibt erhalten.';
    await env.DB.prepare('UPDATE calendar_sources SET last_error=? WHERE id=? AND revision=? AND sync_lock=?').bind(message,id,source.revision,claim).run();throw new AppError(message,error instanceof AppError?error.status:502);
  }finally{await env.DB.prepare('UPDATE calendar_sources SET sync_lock=NULL,sync_started_at=NULL WHERE id=? AND sync_lock=?').bind(id,claim).run();}
}
export async function calendarSourcesBackground(env,now=new Date()){
  const sources=(await env.DB.prepare('SELECT id FROM calendar_sources WHERE enabled=1 AND auto_sync=1 AND (last_attempt_at IS NULL OR last_attempt_at<=?) ORDER BY COALESCE(last_attempt_at,\'\'),id LIMIT 8').bind(new Date(+now-15*60000).toISOString()).all()).results;
  const errors=[];for(const source of sources){try{await syncCalendarSource(env,source.id,now);}catch(error){errors.push(error.message);}}return {checked:sources.length,errors};
}
export async function handleCalendarSources(env,request,isOwner){
  const url=new URL(request.url);if(url.pathname!==ROOT&&!url.pathname.startsWith(ROOT+'/'))return null;need(isOwner,'Nur für den Betreiber vorgesehen.',403);
  need(url.searchParams.get('test')!=='true','Externe Kalender werden im Testbereich nicht abgerufen.',409);
  if(request.method==='GET'&&url.pathname===ROOT)return json(await snapshot(env,url.searchParams));
  if(request.method==='POST'){
    const value=await input(request);
    if(url.pathname===ROOT+'/available'&&value.all===true){
      const accounts=(await env.DB.prepare('SELECT subject,email FROM calendar_google_accounts ORDER BY email').all()).results;
      const lists=await Promise.all(accounts.map(async account=>{
        try{
          const {items}=await available(env,account.subject);
          return {items:items.map(item=>({...item,subject:account.subject,account:account.email}))};
        }catch(error){
          const message=error instanceof AppError?error.message:permissionMessage(account.email);
          await rememberAccountAccess(env,account.subject,message);
          return {items:[],unavailable:account.email,error:message,subject:account.subject};
        }
      }));
      return json({items:lists.flatMap(list=>list.items),unavailable:lists.map(list=>list.unavailable).filter(Boolean),accountErrors:lists.filter(list=>list.error).map(list=>({subject:list.subject,email:list.unavailable,error:list.error}))});
    }
    if(url.pathname===ROOT+'/available')return json(await available(env,value.subject));
    if(url.pathname===ROOT+'/disconnect'){
      need(typeof value.subject==='string'&&value.subject,'Google-Konto fehlt.');
      await disconnectCalendarAccount(env,value.subject);return json({ok:true});
    }
    if(url.pathname===ROOT+'/work-calendar'){
      const calendar=await google(env,'users/me/calendarList/'+encodeURIComponent(value.calendarId),{},value.subject);
      need(calendar.id===value.calendarId&&calendar.accessRole==='owner','Für den Arbeitskalender sind eigene Schreibrechte erforderlich.',409);
      await selectWorkCalendar(env,value.subject,value.calendarId);return json({ok:true});
    }
    if(url.pathname===ROOT+'/source')return json(await saveSource(env,value));
    if(url.pathname===ROOT+'/sync')return json(await syncCalendarSource(env,value.id));
  }
  return new Response('Nicht gefunden',{status:404});
}
