// Datenkern Etappe 2E-1: Schalter, Schema beim Start, Route /api/datenkern/* nur für den Betreiber.
// Seit dem Livegang (Lars, 22.12.2026) ist der Bereich an. PANEL_DATENKERN_ENABLED bleibt als Notschalter: Jeder Wert außer
// 'true' (z. B. 'false') schaltet aus. Dann wird kein Datenkern-Modul geladen, keine Tabelle angelegt und die Route
// antwortet 404. Deshalb hier keine statischen Importe, nur import() nach der Schalter-Prüfung.
// Ein Fehler im Datenkern-Start hält das Panel nicht an: nur der Datenkern antwortet dann 503.
// Rückweg: Schalter auf 'false' und Dienstneustart. Die dk_-Tabellen bleiben (additiv, nichts löschen).

export const DATENKERN_FLAG='PANEL_DATENKERN_ENABLED';
const PREFIX='/api/datenkern';
/**
 * 2E-3: Server-Grenze für den Bild-Upload (server/application.mjs requestBodyLimit): 25 MB Bild plus Formular-Rahmen.
 * Nur dieser eine Pfad, alle anderen Datenkern-Pfade bleiben bei 16 MB.
 */
export const DATENKERN_UPLOAD_BYTES=26*1024*1024;
const UPLOAD_PATH=/^\/api\/datenkern\/medien(?:\?|$)/;

/** @param {string} path Pfad mit Abfrage (wie incoming.url) */
export function isDatenkernUploadPath(path){
  return UPLOAD_PATH.test(path);
}

/** An, wenn die Zeile fehlt oder genau 'true' ist. Jeder andere Wert ('false', 'TRUE', '1', leer) schaltet aus. @param {any} env */
export function datenkernEnabled(env){
  const flag=env?.[DATENKERN_FLAG];
  return flag===undefined||flag==='true';
}

/** @param {string} pathname */
export function isDatenkernPath(pathname){
  return pathname===PREFIX||pathname.startsWith(PREFIX+'/');
}

/**
 * 2E-4: Die eigene Seite /webseite-preise und ihre Dateien (Pfad → Datei in dist/client). Alle laufen durch dieselbe Sperre
 * (datenkernPage), nie durch die öffentliche Auslieferung von Skripten und Stilen.
 */
const PAGE_FILES=new Map([['/webseite-preise','/webseite-preise.html'],['/webseite-preise.html','/webseite-preise.html'],
  ['/webseite-preise.js','/webseite-preise.js'],['/datenkern-ui.mjs','/datenkern-ui.mjs'],['/datenkern-ui.css','/datenkern-ui.css']]);

/** @param {string} pathname */
export function isDatenkernPagePath(pathname){
  return PAGE_FILES.has(pathname);
}

/**
 * 2E-5: Mitarbeiterrecht für „Webseite & Preise“. Gleicher Name wie DATENKERN_STAFF_GRANT in server/datenkern-rechte.mjs
 * (Test prüft Gleichheit). Es steht hier, damit server/team.mjs es kennt, ohne ein Datenkern-Modul zu laden (dunkel).
 */
export const DATENKERN_TEAM_GRANT='datenkern.ansehen';
/** Name bis 23.12.2026. Gespeicherte Zugänge werden beim Lesen umbenannt (server/team.mjs), das Recht bleibt „nur ansehen“. */
export const DATENKERN_TEAM_GRANT_ALT='datenkern.entwurf';
/** Bezeichnung des Häkchens in den Einstellungen (Lars und Mitarbeiter mit team.manage). */
// B-6 (Lars 22.12.2026): Mitarbeiter sehen nur. Ändern und Veröffentlichen macht nur Lars.
export const DATENKERN_TEAM_LABEL='Webseite & Preise · nur ansehen, ändern und veröffentlichen nur der Betreiber';
const TEAM_PREFIX='/api/team-work/datenkern';
/** 2E-5: Oberfläche und Stile für Mitarbeiter (Pfad → Datei in dist/client), dieselben Dateien wie für Lars. */
const TEAM_FILES=new Map([['/api/team-work/datenkern-ui.mjs','/datenkern-ui.mjs'],['/api/team-work/datenkern-ui.css','/datenkern-ui.css']]);

/** Mitarbeiter-Weg (2E-5): Schnittstelle unter /api/team-work/datenkern und die zwei Dateien. @param {string} pathname */
export function isDatenkernTeamPath(pathname){
  return pathname===TEAM_PREFIX||pathname.startsWith(TEAM_PREFIX+'/')||TEAM_FILES.has(pathname);
}

/** @typedef {{state:'aus'}|{state:'an'}|{state:'fehler',reason:string}} DatenkernStatus */

/**
 * Beim Panel-Start: Migration, Selbstkontrolle, Startwerte. Nie ein Wurf nach außen.
 * @param {any} env
 * @returns {Promise<DatenkernStatus>}
 */
export async function startDatenkern(env){
  if(!datenkernEnabled(env))return Object.freeze({state:'aus'});
  /** @type {any} */ let reference=null;
  // 2E-2K: Die Meldung sagt nur „nichts geändert“, wenn wirklich nichts geschrieben wurde (Fehler vor oder in der Migration,
  // die in einer Transaktion läuft). Danach nennt sie ehrlich, was schon angelegt ist.
  /** @type {'migration'|'pruefung'|'startwerte'} */ let phase='migration';
  /** @type {{result:string,version:number}|null} */ let migration=null;
  try{
    const now=new Date().toISOString();
    const [{applyDatenkernMigrations,checkDatenkernSchema},{aktualisiereKonfigurator,seedDatenkern,seedKonfigurator,seedKonfiguratorTexte,seedWebseite},{PanelDatabase}]=await Promise.all([
      import('../src/datenkern-migration.mjs'),import('../src/datenkern.mjs'),import('./storage.mjs')]);
    migration=await applyDatenkernMigrations(env.DB,{now});
    phase='pruefung';
    reference=new PanelDatabase(':memory:');
    await applyDatenkernMigrations(reference,{now});
    const problems=await checkDatenkernSchema(env.DB,reference);
    if(problems.length>0)return failed('self_check_failed','Selbstkontrolle: '+problems.slice(0,5).join(', ')+'.'+schemaNote(migration,' '));
    phase='startwerte';
    await seedDatenkern(env.DB,{now});
    // Etappe 7T: Konfigurator-Texte aus dem Textpaket #125 nur als Entwürfe (Lars prüft und veröffentlicht).
    await seedKonfiguratorTexte(env.DB,{now});
    // Heutige Webseitentexte zum Bearbeiten. Passt etwas nicht zum Bestand, bleibt der Bestand und das Dienstprotokoll nennt den Grund.
    const webseite=await seedWebseite(env.DB,{now});
    if(webseite.grund)console.warn(JSON.stringify({component:'datenkern',event:'website_seed_skipped',note:webseite.grund}));
    // Bausteine, Fragen und Ziele des Konfigurators (23.12.2026).
    const konfigurator=await seedKonfigurator(env.DB,{now});
    if(konfigurator.grund)console.warn(JSON.stringify({component:'datenkern',event:'konfigurator_seed_skipped',note:konfigurator.grund}));
    // Bausteine vom Abend des 23.12.2026 einmalig übernehmen. Eigene Änderungen von Lars bleiben.
    const umstellung=await aktualisiereKonfigurator(env.DB,{now});
    if(umstellung.geaendert)console.info(JSON.stringify({component:'datenkern',event:'konfigurator_updated',count:umstellung.geaendert}));
    if(umstellung.grund)console.warn(JSON.stringify({component:'datenkern',event:'konfigurator_update_skipped',note:umstellung.grund}));
    await countStaffGrants(env);
    return Object.freeze({state:'an'});
  }catch(error){
    const message=String(/** @type {any} */(error)?.message??error);
    const code=/** @type {any} */(error)?.code;
    if(code==='DATENKERN_VERSION')return failed('version_unknown',message);
    if(code==='DATENKERN_UNBEKANNT')return failed('unknown_objects',message);
    if(code==='DATENKERN_TABELLE')return failed('incompatible_tables',message);
    if(phase==='migration')return failed('start_failed','Start abgebrochen, nichts geändert.',message);
    return failed('start_failed',`Start abgebrochen bei ${phase==='pruefung'?'der Selbstkontrolle':'den Startwerten'}.${schemaNote(migration,' ')} Startwerte nicht angelegt (ein Schritt, nichts halb).`,message);
  }finally{
    reference?.close();
  }
}

/**
 * 2E-5K: Beim Einschalten zählt das Dienstprotokoll, wie viele Mitarbeiterzugänge das Recht datenkern.ansehen ab jetzt nutzen
 * können. Ein bei Schalter aus gespeichertes Recht (D120) wirkt nach dem Wiedereinschalten sofort, ohne dass Lars etwas tut.
 * Die Zahl macht das sichtbar, bevor jemand es merkt. Nur die Anzahl, keine Adresse, keine Kennung. Dieselbe Regel wie die
 * Route (teamAuth/datenkernActor): aktiv, mit Recht, ohne Werkstatt. Ein Fehler hier stoppt den Start nie.
 * @param {any} env
 */
async function countStaffGrants(env){
  try{
    const {teamAuth,datenkernActor}=await import('./datenkern-rechte.mjs');
    const rows=env.DB.sql.prepare('SELECT id,enabled,permissions FROM team_accounts').all();
    let count=0;
    for(const row of rows){
      /** @type {unknown} */ let permissions=null;
      try{permissions=JSON.parse(row.permissions);}catch{continue;}
      if(datenkernActor(teamAuth({id:row.id,enabled:row.enabled===1,permissions})))count+=1;
    }
    console.info(JSON.stringify({component:'datenkern',event:'staff_grants_active',count,
      note:'Mitarbeiterzugänge mit Recht datenkern.ansehen wirken ab jetzt. Prüfen und bei Bedarf in den Einstellungen abwählen.'}));
  }catch(error){
    console.warn(JSON.stringify({component:'datenkern',event:'staff_grants_unknown',detail:String(/** @type {any} */(error)?.message??error).slice(0,200)}));
  }
}

/** Was die Migration geschrieben hat, in Worten (leer, wenn nichts). @param {{result:string,version:number}|null} migration @param {string} prefix */
function schemaNote(migration,prefix){
  if(migration?.result==='neu')return prefix+`Schema ist angelegt (Version ${migration.version}).`;
  if(migration?.result==='nachgeruestet')return prefix+`Schema ist nachgerüstet (Version ${migration.version}).`;
  if(migration?.result==='aktualisiert')return prefix+`Schema ist aktualisiert (Version ${migration.version}).`;
  if(migration)return prefix+`Schema war schon aktuell (Version ${migration.version}).`;
  return '';
}

/** @param {string} event @param {string} reason @param {string} [detail] @returns {DatenkernStatus} */
function failed(event,reason,detail){
  console.warn(JSON.stringify({component:'datenkern',event,reason,...(detail?{detail:detail.slice(0,300)}:{})}));
  return Object.freeze({state:'fehler',reason});
}

/** @param {any} body @param {number} status @param {Record<string,string>} [headers] */
function reply(body,status,headers={}){
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
}

/**
 * 2E-6: Zeigt das Panel-Menü den Eintrag „Webseite & Preise“? Nur bei eingeschaltetem Bereich und gestartetem Datenkern.
 * Im Fehlerzustand ja: Die Seite lädt und nennt dort den Grund (503), wie datenkernPage. Den Betreiber prüft die Route:
 * /api/state bekommt nur er (application.mjs sperrt alle anderen Sitzungen vorher mit 403).
 * @param {any} env
 */
export function datenkernMenuVisible(env){
  /** @type {DatenkernStatus} */ const status=env?.datenkernStatus??{state:'aus'};
  return datenkernEnabled(env)&&status.state!=='aus';
}

/**
 * Seite /webseite-preise und ihre Dateien (2E-4). Wird in application.mjs nach der Anmeldung aufgerufen; ohne Sitzung greift
 * vorher die übliche Anmeldung. Schalter aus → 404 für alle. Kunde oder andere Sitzung → 404 ohne Inhalt. Betreiber → Datei.
 * Im Fehlerzustand lädt die Seite trotzdem: Die Schnittstelle nennt dort den Grund (503), damit Lars ihn sieht.
 * 2E-5K: Nur GET. HEAD gibt 405 wie auf dem Mitarbeiter-Weg (vorher wie GET); erst nach der Sperre, also kein Hinweis für andere.
 * @param {any} env @param {Request} request @param {{isOwner:boolean}} options
 */
export async function datenkernPage(env,request,{isOwner}){
  /** @type {DatenkernStatus} */ const status=env.datenkernStatus??{state:'aus'};
  const target=new URL(request.url),file=PAGE_FILES.get(target.pathname);
  if(!file||!datenkernEnabled(env)||status.state==='aus'||isOwner!==true)return reply({error:'Nicht gefunden.'},404);
  if(request.method!=='GET')return reply({error:'Nur GET erlaubt.'},405,{Allow:'GET'});
  target.pathname=file;target.search='';
  return env.ASSETS.fetch(new Request(target));
}

/**
 * Route /api/datenkern/*. Wird in application.mjs nach der Anmeldung (401 ohne Sitzung) und vor der Kunden-Sperre aufgerufen.
 * Die Rolle kommt nur aus der Anmeldung: isOwner → ownerAuth(). Mitarbeiter und KI haben hier keinen Weg (ab 2E-5 eigener Pfad).
 * @param {any} env @param {Request} request @param {{isOwner:boolean}} options
 */
export async function datenkernRoute(env,request,{isOwner}){
  /** @type {DatenkernStatus} */ const status=env.datenkernStatus??{state:'aus'};
  if(!datenkernEnabled(env)||status.state==='aus')return reply({error:'Nicht gefunden.'},404);
  if(isOwner!==true)return reply({error:'Nur für den Betreiber.'},403);
  if(status.state!=='an')return reply({error:'Datenkern ist gerade nicht verfügbar. '+(status.state==='fehler'?status.reason:'')+' Bitte Lars bzw. die Entwicklung informieren.'},503);
  const [{handleDatenkernApi},{ownerAuth},{createMediaStore},{limited}]=await Promise.all([
    import('./datenkern-api.mjs'),import('./datenkern-rechte.mjs'),import('./datenkern-ablage.mjs'),import('./auth.mjs')]);
  // 2E-3: Bildablage im privaten Speicher und Ratenbegrenzung je Stunde (Zähler in auth_rates, wie bei den Anmeldungen).
  const response=await handleDatenkernApi(request,{db:env.DB,auth:ownerAuth(),origin:env.PANEL_ORIGIN,
    mediaStore:createMediaStore(env.DB,env.BUCKET),limit:(subject,max)=>limited(env,subject,Date.now(),max)});
  return response??reply({error:'Nicht gefunden.'},404);
}

/**
 * Mitarbeiter-Weg /api/team-work/datenkern/* (2E-5). Wird in server/team.mjs nach der Mitarbeiter-Anmeldung aufgerufen
 * (ohne gültige Sitzung vorher 401). Die Rolle kommt nur aus dem Konto: teamAuth(who), nie ownerAuth(). Ohne Recht
 * datenkern.ansehen, mit Werkstattrecht oder gesperrt: 403. Der Pfad wird intern auf /api/datenkern/* abgebildet; dort gelten
 * dieselben Regeln wie für Lars (Ursprung, Stundengrenze, nur Entwürfe). Keine Bildablage: Bilder lädt nur Lars hoch.
 * @param {any} env @param {Request} request @param {{id?:unknown,enabled?:unknown,permissions?:unknown}} who Konto aus team.mjs
 */
export async function datenkernTeamRoute(env,request,who){
  /** @type {DatenkernStatus} */ const status=env.datenkernStatus??{state:'aus'};
  const url=new URL(request.url);
  if(!datenkernEnabled(env)||status.state==='aus'||!isDatenkernTeamPath(url.pathname))return reply({error:'Bereich nicht gefunden.'},404);
  const {teamAuth,datenkernActor}=await import('./datenkern-rechte.mjs');
  const auth=teamAuth({id:who?.id,enabled:who?.enabled,permissions:who?.permissions});
  if(!datenkernActor(auth))return reply({error:'Webseite & Preise ist für diesen Zugang nicht freigegeben. Das Recht vergibt Lars in den Einstellungen.'},403);
  const file=TEAM_FILES.get(url.pathname);
  if(file){
    // Auch im Fehlerzustand: Die Oberfläche lädt und zeigt den Grund aus der Schnittstelle (503).
    if(request.method!=='GET')return reply({error:'Nur GET erlaubt.'},405,{Allow:'GET'});
    return env.ASSETS.fetch(new Request(new URL(file,url)));
  }
  if(status.state!=='an')return reply({error:'Datenkern ist gerade nicht verfügbar. '+(status.state==='fehler'?status.reason:'')+' Bitte Lars informieren.'},503);
  const [{handleDatenkernApi,datenkernPathSegments},{limited},{createMediaStore}]=await Promise.all([import('./datenkern-api.mjs'),import('./auth.mjs'),import('./datenkern-ablage.mjs')]);
  // 2E-5K: Der interne Pfad entsteht nur aus geprüften Abschnitten (roh, vor jeder Dekodierung), nie durch erneutes Parsen.
  /** @type {string[]} */ let segments;
  try{segments=datenkernPathSegments(url.pathname.slice(TEAM_PREFIX.length));}catch{return reply({error:'Ungültiger Pfad.'},400);}
  url.pathname='/api/datenkern'+segments.map(part=>'/'+part).join('');
  const body=['GET','HEAD'].includes(request.method)?undefined:request.body;
  /** @type {RequestInit & {duplex?:'half'}} */ const init={method:request.method,headers:request.headers,body,...(body?{duplex:'half'}:{})};
  // Etappe 6: Mitarbeiter sehen Fotos in der Vorschau (nur lesen). Hochladen bleibt Lars vorbehalten (Recht bild_hochladen, kein put).
  const store=createMediaStore(env.DB,env.BUCKET);
  const response=await handleDatenkernApi(new Request(url,init),{db:env.DB,auth,origin:env.PANEL_ORIGIN,mediaStore:{get:store.get},
    limit:(subject,max)=>limited(env,subject,Date.now(),max)});
  return response??reply({error:'Nicht gefunden.'},404);
}
