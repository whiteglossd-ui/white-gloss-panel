// Datenkern Etappe 2C: HTTP-Schnittstelle für Panel-Oberfläche (2D) und Verdrahtung (2E). Noch NICHT in server/ eingebunden.
// Regeln: Rolle nur aus der Anmeldung (server/datenkern-rechte.mjs), nie aus Text, Abfrage oder Kopfzeilen.
// KI und Mitarbeiter nur Entwürfe. Veröffentlichen, Rückgängig, Papierkorb, Zurücksetzen, Reihenfolge, Protokoll und
// Bild-Upload nur der Betreiber. Endgültiges Löschen gibt es nicht. Live wirkt nichts, solange das V10-Gate zu ist.
import {createHash} from 'node:crypto';
import {DATENKERN_TABLES,V10_LIVE_GATE,createEntry,updateEntry,moveToTrash,restoreFromTrash,reorderEntries,revertEntry,
  publishRelease,rollbackRelease,loadDraftRelease,loadPublishedRelease,loadLiveRelease,loadDeviations,loadReleaseCheck,listReleases,listTrash,listChanges} from '../src/datenkern.mjs';
import {gepflegteAngaben,textProblems} from '../src/datenkern-inhalte.mjs';
import {konfiguratorVorschau,vorschauAngaben} from './konfigurator-vorschau.mjs';
import {wieAufDerWebseite} from './website-inhalte.mjs';
import {protokollLesbar,zeileLesbar} from '../src/preismarken.mjs';
import {MEDIA_LIMITS,prepareMediaEntry} from '../src/mediathek.mjs';
import {datenkernActor,datenkernAllowed,deniedMessage,isIssuedAuth} from './datenkern-rechte.mjs';

export const DATENKERN_API_PREFIX='/api/datenkern';
/** Höchstgröße JSON-Eingabe. Längster Freitext (Seiteninhalt) hat 20 000 Zeichen. */
export const DATENKERN_JSON_MAX=256*1024;
const MULTIPART_MAX=MEDIA_LIMITS.maxBytes+64*1024;
const TEXT_MAX=20000;
/** Schlüssel, die nach einer Rolle aussehen. Werden immer abgelehnt (nicht still ignoriert), damit Fehlversuche auffallen. */
const ROLE_KEYS=new Set(['actor','actorkind','rolle','role','via','updatedby','updatedbykind','publishedby','publishedbykind','deletedby','now','candraft']);
const isRoleKey=(/** @type {string} */key)=>ROLE_KEYS.has(key.toLowerCase().replace(/[_-]/g,''));
const SEGMENT=/^[A-Za-z0-9:_-]{1,80}$/;

/**
 * 2E-3: Grenzen je Stunde (Plan 2E §2.4). Gezählt wird jeder erlaubte Versuch vor dem Lesen des Körpers; Lesen (GET) ist frei.
 * Schreiben = anlegen, ändern, Papierkorb, wiederherstellen, zurücksetzen, Reihenfolge, veröffentlichen, Rückgängig.
 * Mitarbeiter und KI teilen die kleinere Schreibgrenze. Bild-Upload und Texte prüfen haben je eine eigene Grenze.
 */
export const DATENKERN_RATE_LIMITS=Object.freeze({schreibenBetreiber:600,schreiben:120,upload:60,textPruefen:300});
/** @param {string} method @param {string[]} segments @param {any} input @param {{actor:string,actorKind:string}} who */
function rateRule(method,segments,input,who){
  if(method==='GET')return null;
  const subject=(/** @type {string} */kind)=>`datenkern-${kind}:${who.actorKind}:${who.actor}`;
  if(input==='upload')return {subject:subject('upload'),max:DATENKERN_RATE_LIMITS.upload,
    message:`Zu viele Bild-Uploads in kurzer Zeit (höchstens ${DATENKERN_RATE_LIMITS.upload} je Stunde). Nichts gespeichert. Bitte später erneut versuchen.`};
  if(segments[0]==='text-pruefen')return {subject:subject('text'),max:DATENKERN_RATE_LIMITS.textPruefen,
    message:`Zu viele Textprüfungen in kurzer Zeit (höchstens ${DATENKERN_RATE_LIMITS.textPruefen} je Stunde). Bitte später erneut versuchen.`};
  const max=who.actorKind==='betreiber'?DATENKERN_RATE_LIMITS.schreibenBetreiber:DATENKERN_RATE_LIMITS.schreiben;
  return {subject:subject('schreiben'),max,message:`Zu viele Änderungen in kurzer Zeit (höchstens ${max} je Stunde). Nichts gespeichert. Bitte später erneut versuchen.`};
}

function fail(message,status){throw Object.assign(new Error(message),{status});}
function need(ok,message,status=400){if(!ok)fail(message,status);}
const HEADERS={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{...HEADERS,...headers}});

/** Liest den Text höchstens bis max Bytes (bricht größere Anfragen ab, statt sie ganz zu laden). */
async function readLimited(request,max){
  need(Number(request.headers.get('content-length')??0)<=max,'Anfrage zu groß.',413);
  const reader=request.body?.getReader();if(!reader)return new Uint8Array(0);
  /** @type {Uint8Array[]} */ const chunks=[];let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>max){void reader.cancel();fail('Anfrage zu groß.',413);}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  return bytes;
}

/** Prüft Schlüssel: Rollen-Schlüssel und Unbekanntes werden abgelehnt. @param {Iterable<string>} keys @param {string[]} allowed */
function checkKeys(keys,allowed){
  for(const key of keys){
    need(!isRoleKey(key),'Die Rolle kommt aus der Anmeldung, nicht aus der Eingabe.');
    need(allowed.includes(key),'Unbekannte Angabe „'+key.slice(0,40)+'“.');
  }
}

/** Prüfsumme ist Pflicht: 64 Zeichen 0–9, a–f (sonst 422, nichts gespeichert). @param {unknown} value @returns {string} */
function requireHash(value){
  need(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),'Prüfsumme fehlt oder ist ungültig (64 Zeichen 0–9, a–f). Bitte neu prüfen.',422);
  return /** @type {string} */(value);
}

/** Abfrage: nur Rollen-Schlüssel ablehnen (die erlaubten Abfrage-Angaben prüft jede Route selbst). @param {Iterable<string>} keys */
function checkQueryKeys(keys){
  for(const key of keys)need(!isRoleKey(key),'Die Rolle kommt aus der Anmeldung, nicht aus der Eingabe.');
}

/** JSON-Eingabe: nur application/json, Größe begrenzt, ein Objekt, nur erlaubte Schlüssel. */
async function readJson(request,allowed){
  need(/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''),'JSON-Eingabe erforderlich.',415);
  const bytes=await readLimited(request,DATENKERN_JSON_MAX);
  let body;
  try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail('Ungültiges JSON.',400);}
  need(body!==null&&typeof body==='object'&&!Array.isArray(body),'Eingabe muss ein Objekt sein.');
  checkKeys(Object.keys(body),allowed);
  return body;
}

const MEDIA_FIELDS=['datei','kennung','dateiname','alt_text','bildunterschrift','herkunft'];
/** Bild-Upload (multipart): Felder nach Liste, Datei als Datei, Texte als Text. */
async function readUpload(request){
  const type=request.headers.get('content-type')??'';
  need(/^multipart\/form-data;/i.test(type),'Bitte das Bild als Formular-Upload senden.',415);
  const bytes=await readLimited(request,MULTIPART_MAX);
  let form;
  try{form=await new Response(bytes,{headers:{'content-type':type}}).formData();}catch{fail('Upload unvollständig oder beschädigt.',400);}
  checkKeys(form.keys(),MEDIA_FIELDS);
  /** @type {Record<string,string|null>} */ const text={};
  for(const key of MEDIA_FIELDS.slice(1)){
    const values=form.getAll(key);
    need(values.length<=1,'Angabe „'+key+'“ doppelt.');
    need(values.length===0||typeof values[0]==='string','Angabe „'+key+'“ muss Text sein.');
    text[key]=values.length?/** @type {string} */(values[0]):null;
  }
  const files=form.getAll('datei');
  need(files.length===1&&typeof files[0]!=='string','Bitte genau eine Bilddatei senden (Feld „datei“).');
  const file=/** @type {Blob} */(files[0]);
  return {bytes:new Uint8Array(await file.arrayBuffer()),text};
}

const tableOf=(/** @type {string} */table)=>{need(Object.hasOwn(DATENKERN_TABLES,table),'Unbekannte Datenkern-Tabelle.');return table;};
/** Zeilen ohne Papierkorb. Für KI und Mitarbeiter ohne Bearbeiter-Kennungen (Datensparsamkeit). */
async function entries(db,table,who){
  const rows=(await db.prepare(`SELECT * FROM ${tableOf(table)} WHERE deleted_at IS NULL ORDER BY sort_order,id`).all()).results.map(zeileLesbar);
  if(who.actorKind==='betreiber')return rows;
  return rows.map(({updated_by:_by,deleted_by:_deletedBy,deleted_at:_at,...rest})=>rest);
}

/**
 * Routen: [Methode, Pfadteile (:name = Platzhalter), Aktion (Rechte), erlaubte Eingabe-Schlüssel oder 'upload', Ausführung].
 * @type {[string,string[],import('./datenkern-rechte.mjs').DatenkernAction,string[]|'upload'|null,(ctx:any)=>Promise<Response>][]}
 */
const ROUTES=[
  ['GET',['vorschau'],'lesen',null,async({db,url})=>{
    const stand=url.searchParams.get('stand')??'vorschau';
    need(stand==='vorschau'||stand==='freigabe','Stand nur „vorschau“ oder „freigabe“.');
    const inhalt=await loadDraftRelease(db,{scope:stand}),basis=await loadPublishedRelease(db).catch(()=>null);
    return reply({stand,...inhalt,wieWebseite:wieAufDerWebseite(inhalt,basis)});
  }],
  // Paketkarten wie auf der Webseite, gerechnet aus dem Arbeitsstand. Wirkt nie live.
  ['GET',['konfigurator-vorschau'],'lesen',null,async({db,url})=>{
    const stand=url.searchParams.get('stand')??'vorschau';
    need(stand==='vorschau'||stand==='freigabe','Stand nur „vorschau“ oder „freigabe“.');
    const inhalt=await loadDraftRelease(db,{scope:stand});
    return reply({stand,...konfiguratorVorschau(inhalt,vorschauAngaben(url.searchParams,inhalt.priceModel))});
  }],
  // 2E-4: Rolle der Sitzung für die Anzeige (D43). Sie kommt nur aus der Anmeldung; Rechte prüft jede Route selbst.
  ['GET',['rolle'],'lesen',null,async({who})=>reply({rolle:who.actorKind})],
  ['GET',['freigabe'],'lesen',null,async({db})=>reply(await loadPublishedRelease(db))],
  ['GET',['live'],'lesen',null,async({db})=>reply({live:await loadLiveRelease(db),gate:V10_LIVE_GATE})],
  ['GET',['freigaben'],'freigaben',null,async({db})=>reply(await listReleases(db))],
  // Abweichungen vom Faktenblatt, die Lars vor dem Veröffentlichen (oder Rückgängig auf ?freigabe=N) einzeln bestätigt.
  ['GET',['abweichungen'],'freigaben',null,async({db,url})=>{
    const raw=url.searchParams.get('freigabe');
    need(raw===null||/^[1-9]\d{0,8}$/.test(raw),'Freigabe-Nummer ungültig.');
    return reply({abweichungen:await loadDeviations(db,{toRevision:raw===null?null:Number(raw)})});
  }],
  // 2E-2: Stand, Prüfsumme, Basis und Abweichungen aus einem Abruf. Der Dialog lädt das beim Öffnen und sendet die Prüfsumme zurück.
  ['GET',['freigabe-pruefung'],'freigaben',null,async({db,url})=>{
    const raw=url.searchParams.get('freigabe');
    need(raw===null||/^[1-9]\d{0,8}$/.test(raw),'Freigabe-Nummer ungültig.');
    const check=/** @type {{stand:any,basisStand:any}} */(await loadReleaseCheck(db,{toRevision:raw===null?null:Number(raw)}));
    return reply({...check,wieWebseite:wieAufDerWebseite(check.stand,check.basisStand)});
  }],
  ['GET',['papierkorb'],'papierkorb',null,async({db})=>reply(await listTrash(db))],
  ['GET',['protokoll'],'protokoll',null,async({db,url})=>{
    const entity=url.searchParams.get('entity'),id=url.searchParams.get('id');
    if(entity===null)return reply((await listChanges(db)).map(protokollLesbar));
    need(entity==='dk_releases'||Object.hasOwn(DATENKERN_TABLES,entity),'Unbekannte Datenkern-Tabelle.');
    need(typeof id==='string'&&SEGMENT.test(id),'Kennung fehlt.');
    return reply((await listChanges(db,{entity,entityId:id})).map(protokollLesbar));
  }],
  ['GET',['eintraege',':table'],'lesen',null,async({db,params,who})=>reply(await entries(db,params.table,who))],
  ['POST',['text-pruefen'],'lesen',['text'],async({db,body})=>{
    need(typeof body.text==='string'&&body.text.length<=TEXT_MAX,'Text fehlt (höchstens 20 000 Zeichen).');
    const problems=textProblems(body.text,gepflegteAngaben((await loadDraftRelease(db,{scope:'freigabe'}).catch(()=>null))?.angebot));
    return reply({problems,ok:problems.length===0});
  }],
  ['POST',['eintraege',':table'],'entwurf',['values'],async({db,params,body,who,now})=>{
    need(tableOf(params.table)!=='dk_media','Bilder nur über den Upload (Metadaten werden dort entfernt).');
    need(body.values!==null&&typeof body.values==='object'&&!Array.isArray(body.values),'Werte fehlen.');
    const version=await createEntry(db,{table:params.table,values:body.values,actor:who.actor,actorKind:who.actorKind,now});
    return reply({tabelle:params.table,kennung:body.values.id,version,status:body.values.status??'entwurf'},201);
  }],
  ['PATCH',['eintraege',':table',':id'],'entwurf',['version','changes'],async({db,params,body,who,now})=>{
    need(body.changes!==null&&typeof body.changes==='object'&&!Array.isArray(body.changes),'Änderungen fehlen.');
    return reply({version:await updateEntry(db,{table:tableOf(params.table),id:params.id,version:body.version,changes:body.changes,actor:who.actor,actorKind:who.actorKind,now})});
  }],
  ['POST',['eintraege',':table',':id','papierkorb'],'papierkorb',['version'],async({db,params,body,who,now})=>
    reply({version:await moveToTrash(db,{table:tableOf(params.table),id:params.id,version:body.version,actor:who.actor,actorKind:who.actorKind,now})})],
  ['POST',['eintraege',':table',':id','wiederherstellen'],'wiederherstellen',['version'],async({db,params,body,who,now})=>
    reply({version:await restoreFromTrash(db,{table:tableOf(params.table),id:params.id,version:body.version,actor:who.actor,actorKind:who.actorKind,now})})],
  ['POST',['eintraege',':table',':id','zuruecksetzen'],'zuruecksetzen',['version','toVersion'],async({db,params,body,who,now})=>
    reply({version:await revertEntry(db,{table:tableOf(params.table),id:params.id,version:body.version,toVersion:body.toVersion,actor:who.actor,actorKind:who.actorKind,now})})],
  ['POST',['reihenfolge',':table'],'reihenfolge',['order'],async({db,params,body,who,now})=>
    reply({versions:await reorderEntries(db,{table:tableOf(params.table),order:body.order,actor:who.actor,actorKind:who.actorKind,now})})],
  // Veröffentlichen und Rückgängig nur mit der Prüfsumme aus GET /freigabe-pruefung (2E-2): gespeichert wird genau der gezeigte Stand.
  ['POST',['veroeffentlichen'],'veroeffentlichen',['expectedRevision','pruefsumme','note','bestaetigt'],async({db,body,who,now})=>
    reply(await publishRelease(db,{expectedRevision:body.expectedRevision,expectedHash:requireHash(body.pruefsumme),note:body.note??null,confirmed:body.bestaetigt??[],actor:who.actor,actorKind:who.actorKind,now}),201)],
  ['POST',['rueckgaengig'],'rueckgaengig',['toRevision','expectedRevision','pruefsumme','note','bestaetigt'],async({db,body,who,now})=>
    reply(await rollbackRelease(db,{toRevision:body.toRevision,expectedRevision:body.expectedRevision,expectedHash:requireHash(body.pruefsumme),note:body.note??null,confirmed:body.bestaetigt??[],actor:who.actor,actorKind:who.actorKind,now}),201)],
  // Etappe 6: Bilddatei für die Vorschau im Editor „Preise, Texte & Fotos“. Nur angemeldet (lesen), nur bereinigte Dateien aus der
  // eigenen Ablage, Prüfsumme vor dem Ausliefern geprüft. Kein öffentlicher Weg: die Webseite bekommt Fotos nur über eine Fassung.
  ['GET',['medien',':id'],'lesen',null,async({db,params,mediaStore})=>{
    const row=/** @type {{sha256:string,mime:string}|null} */(await db.prepare('SELECT sha256,mime FROM dk_media WHERE id=? AND deleted_at IS NULL').bind(params.id).first());
    if(!row)return reply({error:'Foto nicht gefunden.'},404);
    if(!mediaStore||typeof mediaStore.get!=='function')return reply({error:'Bildablage ist noch nicht eingerichtet.'},503);
    const file=await mediaStore.get(row.sha256);
    if(!file||createHash('sha256').update(file.bytes).digest('hex')!==row.sha256)return reply({error:'Bilddatei fehlt oder Prüfung fehlgeschlagen.'},503);
    // B-4 (Antigravity): Die Kopfzeilen müssen die zentrale Absicherung überstehen. Sie behält nur eine CSP, die mit „sandbox“
    // beginnt, und setzt Cache-Control immer auf no-store. Deshalb hier genau das: was gesetzt ist, gilt auch.
    return new Response(file.bytes,{status:200,headers:{'content-type':row.mime,'cache-control':'no-store','x-content-type-options':'nosniff',
      'content-security-policy':"sandbox; default-src 'none'"}});
  }],
  ['POST',['medien'],'bild_hochladen','upload',async({db,upload,who,now,mediaStore})=>{
    const {text}=upload;
    // prepareMediaEntry ist Pflicht: nur eigene Bilder, Metadaten (EXIF mit GPS, XMP …) weg, Alt-Text geprüft.
    const prepared=await prepareMediaEntry(upload.bytes,{id:text.kennung??undefined,fileName:text.dateiname??undefined,altText:text.alt_text??undefined,
      caption:text.bildunterschrift||null,origin:text.herkunft??undefined});
    // 2E-3: Gleiches Bild (gleiche Prüfsumme nach dem Bereinigen) nur einmal. Auch ein Eintrag im Papierkorb zählt.
    const same=await db.prepare('SELECT id,deleted_at FROM dk_media WHERE sha256=? ORDER BY deleted_at IS NOT NULL,id LIMIT 1').bind(prepared.values.sha256).first();
    if(same)fail(same.deleted_at===null
      ?'Dieses Bild ist schon in der Mediathek (Kennung „'+same.id+'“). Nichts gespeichert.'
      :'Dieses Bild liegt im Papierkorb (Kennung „'+same.id+'“). Bitte dort wiederherstellen. Nichts gespeichert.',409);
    // Erst die bereinigte Datei ablegen (Name = Prüfsumme, außerhalb des Repos), dann den Eintrag anlegen.
    // Scheitert der Eintrag, bleibt höchstens eine unbenutzte bereinigte Datei liegen, nie ein Eintrag ohne Datei.
    await mediaStore.put(prepared.values.sha256,prepared.bytes,prepared.values.mime);
    const version=await createEntry(db,{table:'dk_media',values:prepared.values,actor:who.actor,actorKind:who.actorKind,now});
    const removed=[...new Set(prepared.removed.map(item=>item.kind))];
    return reply({kennung:prepared.values.id,sha256:prepared.values.sha256,version,status:'entwurf',removed,gpsRemoved:prepared.removed.some(item=>item.gps===true),kept:prepared.kept},201);
  }]
];

/** Sitzungen (Browser) brauchen den eigenen Ursprung bei jeder Änderung. Token-Zugänge (KI) haben keinen Browser-Ursprung. */
function checkOrigin(request,who,origin){
  if(request.method==='GET')return;
  if(who.via!=='owner_session'&&who.via!=='team_session')return;
  need(typeof origin==='string'&&origin.length>0&&request.headers.get('origin')===origin,'Ungültiger Ursprung.',403);
}

/**
 * 2E-5K: Pfad hinter /api/datenkern → Abschnitte. Geprüft wird roh, vor jeder Dekodierung: Pfadteile sind nie prozentkodiert.
 * „%“ (also %2f, %2e%2e, doppelt kodiert, kaputte Folgen), „\“ und Punkt-Abschnitte geben 400, statt dekodiert zu werden.
 * Jeder Abschnitt, der durchkommt, ist dekodiert gleich roh. Auch eine spätere manuelle Dekodierung öffnet so keinen Weg.
 * Leere Abschnitte („//“) fallen wie bisher weg.
 * @param {string} rest Pfad hinter dem Präfix, roh aus new URL(...).pathname
 * @returns {string[]}
 */
export function datenkernPathSegments(rest){
  need(typeof rest==='string'&&!/[%\\]/.test(rest),'Ungültiger Pfad.');
  const segments=rest.split('/').filter(Boolean);
  need(segments.every(part=>part!=='.'&&part!=='..'&&SEGMENT.test(part)),'Ungültiger Pfad.');
  return segments;
}

function match(segments){
  /** @type {{route:typeof ROUTES[number],params:Record<string,string>}[]} */ const found=[];
  for(const route of ROUTES){
    const pattern=route[1];
    if(pattern.length!==segments.length)continue;
    /** @type {Record<string,string>} */ const params={};
    if(pattern.every((part,index)=>part.startsWith(':')?(params[part.slice(1)]=segments[index],true):part===segments[index]))found.push({route,params});
  }
  return found;
}

/**
 * Bearbeitet Anfragen unter /api/datenkern. Andere Pfade: null (gehören nicht hierher).
 * @param {Request} request
 * @param {{db:any,auth:any,origin?:string,mediaStore?:{put?:(sha256:string,bytes:Uint8Array,mime:string)=>Promise<unknown>,get?:(sha256:string)=>Promise<{bytes:Uint8Array}|null>},limit?:(subject:string,max:number)=>Promise<boolean>,now?:string}} options
 * auth: nur aus ownerAuth/teamAuth/mcpAuth/kiAssistantAuth (serverseitige Anmeldung). origin: eigener Panel-Ursprung.
 * mediaStore: Ablage außerhalb des Repos (ab 2E). Fehlt sie, wird kein Bild angenommen.
 * limit: Zähler je Stunde (true = Grenze überschritten). Die Panel-Route gibt ihn immer mit (2E-3); ohne ihn keine Begrenzung.
 * @returns {Promise<Response|null>}
 */
export async function handleDatenkernApi(request,{db,auth,origin,mediaStore,limit,now}){
  const url=new URL(request.url);
  if(url.pathname!==DATENKERN_API_PREFIX&&!url.pathname.startsWith(DATENKERN_API_PREFIX+'/'))return null;
  try{
    const who=datenkernActor(auth);
    // Angemeldet, aber ohne Datenkern-Recht (Kunde, Werkstatt, Mitarbeiter ohne Freigabe): 403. Gar nicht angemeldet: 401.
    if(!who)return isIssuedAuth(auth)?reply({error:deniedMessage(null,'lesen')},403):reply({error:'Bitte anmelden.'},401);
    const segments=datenkernPathSegments(url.pathname.slice(DATENKERN_API_PREFIX.length));
    // Auch in der Abfrage: Rollen-Schlüssel werden abgelehnt, nicht still ignoriert (2E-1, T1.9). Kopfzeilen liest die API nie.
    checkQueryKeys(url.searchParams.keys());
    if(request.method==='DELETE')return reply({error:'Endgültig löschen gibt es nicht. Einträge kommen in den Papierkorb (nur Betreiber).'},405,{Allow:'GET, POST, PATCH'});
    const found=match(segments);
    if(found.length===0)return reply({error:'Unbekannter Datenkern-Pfad.'},404);
    const hit=found.find(item=>item.route[0]===request.method);
    if(!hit)return reply({error:'Methode nicht erlaubt.'},405,{Allow:[...new Set(found.map(item=>item.route[0]))].join(', ')});
    const [,,action,input,run]=hit.route;
    if(!datenkernAllowed(who,action))return reply({error:deniedMessage(who,action)},403);
    checkOrigin(request,who,origin);
    const rule=limit?rateRule(request.method,segments,input,who):null;
    if(rule&&await limit(rule.subject,rule.max))return reply({error:rule.message},429);
    const context={db,url,who,params:hit.params,now:now??new Date().toISOString(),mediaStore,body:null,upload:null};
    if(input==='upload'){
      if(!mediaStore||typeof mediaStore.put!=='function')return reply({error:'Bildablage ist noch nicht eingerichtet. Nichts gespeichert.'},503);
      context.upload=await readUpload(request);
    }else if(input)context.body=await readJson(request,input);
    return await run(context);
  }catch(error){
    const status=Number(error?.status);
    if(Number.isInteger(status)&&status>=400&&status<500)return reply({error:String(error.message)},status);
    console.error(JSON.stringify({component:'datenkern',event:'api_failed',method:request.method,path:url.pathname.slice(0,120)}));
    return reply({error:'Interner Fehler. Nichts bestätigt.'},500);
  }
}
