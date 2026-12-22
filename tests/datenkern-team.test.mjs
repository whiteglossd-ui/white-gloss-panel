// Etappe 2E-5: Mitarbeiter im Bereich „Webseite & Preise“. Recht datenkern.entwurf in den zentralen Einstellungen
// (server/team.mjs), Weg /api/team-work/datenkern/* mit teamAuth(who), intern auf /api/datenkern/* abgebildet.
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T5.1–T5.6; Gegenproben G22, G23).
// Dazu: Schalter aus bleibt alles wie vor 2E-5 (dunkel), Modul und Stile für Mitarbeiter nur mit Recht, die Einstellungen
// zeigen das Recht ohne Änderung an ihrer Oberfläche. Der Browser-Teil liegt in browser-tests/datenkern-ui.test.mjs (nur CI).
// Synthetische Testdaten, keine Kundendaten, kein Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {JSDOM} from 'jsdom';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createEntry} from '../src/datenkern.mjs';
import {DATENKERN_STAFF_GRANT,WORKSHOP_GRANT} from '../server/datenkern-rechte.mjs';
import * as schalter from '../server/datenkern-schalter.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='kunde@example.invalid';
const TW='/api/team-work/datenkern';
const GRANT=DATENKERN_STAFF_GRANT;
const NOW='2026-12-21T03:00:00.000Z';
const lars={actor:'betreiber',actorKind:'betreiber'};
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Innenreinigung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});
const MEDIA={id:'werkstatt',file_name:'werkstatt.jpg',mime:'image/jpeg',width:640,height:480,byte_size:1234,sha256:'a'.repeat(64),
  alt_text:'Schwarzer Kombi nach der Aufbereitung in der Werkstatt',caption:null,origin:'eigen',metadata_removed:1};
/** Erkennungszeichen von Datenkern-Inhalt (UI-Code, Stile, Gate-Text). */
const MARKERS=['mountDatenkernUi','dk-ui','V10','149'];

function makeEnv({flag}={}){
  return {PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,5).toString('base64'),DB:new PanelDatabase(':memory:'),
    BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:new StaticAssets(resolve('dist/client')),
    ...(flag===undefined?{}:{PANEL_DATENKERN_ENABLED:flag})};
}
function login(env,email){
  const raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),email,Date.now()+3600000,Date.now());
  return '__Host-wg-session='+raw;
}
async function start(t,options){
  const env=makeEnv(options);
  t.after(()=>{try{env.DB.close();}catch{}});
  const app=await createApplication(env);
  return {env,app,owner:login(env,owner),customer:login(env,customer)};
}
/** Mitarbeiterkonto mit Sitzung, direkt in der Datenbank (wie browser-tests/lauf1-workflows.test.mjs). */
function staff(env,permissions,{enabled=true}={}){
  const id=randomUUID(),raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,?,?)').run(id,'m-'+id.slice(0,8)+'@example.invalid',enabled?1:0,JSON.stringify(permissions));
  env.DB.sql.prepare('INSERT INTO team_sessions VALUES(?,?,1,?)').run(digest(raw),id,Date.now()+3600000);
  return {id,cookie:'__Host-wg-team='+raw};
}
/** @param {any} app @param {string} path */
function call(app,path,{cookie,method='GET',body,form,noOrigin=false}={}){
  /** @type {Record<string,string>} */ const headers={};
  if(cookie)headers.cookie=cookie;
  if(body!==undefined)headers['content-type']='application/json';
  if(!['GET','HEAD'].includes(method)&&!noOrigin)headers.origin=origin;
  return app.fetch(new Request(origin+path,{method,headers,redirect:'manual',body:form??(body===undefined?undefined:JSON.stringify(body))}));
}
async function json(response){return {status:response.status,data:await response.json()};}
const count=(env,sql,...args)=>env.DB.sql.prepare(sql).get(...args).n;
const permissionsOf=(env,id)=>JSON.parse(env.DB.sql.prepare('SELECT permissions FROM team_accounts WHERE id=?').get(id).permissions);
/** @param {Response} response @param {string} label */
async function noDatenkernContent(response,label){
  const text=await response.text();
  for(const marker of MARKERS)assert.ok(!text.includes(marker),`${label}: kein Datenkern-Inhalt (${marker})`);
}

test('T5.1 Mitarbeiter ohne datenkern.entwurf: 403 auf /api/team-work/datenkern/*, nichts geschrieben',async t=>{
  const {env,app}=await start(t,{flag:'true'});
  await createEntry(env.DB,{table:'dk_faq',values:faq('t51'),...lars,now:NOW});
  const plain=staff(env,['orders.read','appointments.read']);
  // Werkstattzugang mit dem Recht (an der Einstellungs-Prüfung vorbei gespeichert): ebenfalls kein Zugriff.
  const workshop=staff(env,[WORKSHOP_GRANT,'orders.read',GRANT]);
  const before=count(env,'SELECT COUNT(*) AS n FROM dk_change_log');
  for(const [label,who] of [['ohne Recht',plain],['Werkstatt',workshop]]){
    for(const [method,path,body] of [['GET','/rolle'],['GET','/vorschau'],['GET','/eintraege/dk_faq'],['GET','/live'],
      ['POST','/eintraege/dk_faq',{values:faq('t51-neu')}],['PATCH','/eintraege/dk_faq/t51',{version:1,changes:{answer:'Geänderte Antwort ohne Recht.'}}],
      ['POST','/text-pruefen',{text:'Kurzer Text.'}]]){
      const result=await json(await call(app,TW+path,{cookie:who.cookie,method,body}));
      assert.equal(result.status,403,`${label}: ${method} ${path}`);
      assert.match(result.data.error,/nicht freigegeben/,`${label}: ${method} ${path}`);
      assert.ok(!JSON.stringify(result.data).includes('@'),'keine E-Mail in der Antwort');
    }
  }
  assert.equal(count(env,'SELECT COUNT(*) AS n FROM dk_change_log'),before,'nichts geschrieben');
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='t51-neu'"),0);
});

test('T5.2 Mitarbeiter mit Recht: Entwurf 201, Status entwurf, Protokoll mitarbeiter; Ursprung und Stundengrenze wie bei Lars',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const m=staff(env,[GRANT]);
  assert.deepEqual(await json(await call(app,TW+'/rolle',{cookie:m.cookie})),{status:200,data:{rolle:'mitarbeiter'}},'Rolle aus der Mitarbeiter-Anmeldung');
  const created=await json(await call(app,TW+'/eintraege/dk_faq',{cookie:m.cookie,method:'POST',body:{values:faq('t52')}}));
  assert.deepEqual(created,{status:201,data:{tabelle:'dk_faq',kennung:'t52',version:1,status:'entwurf'}});
  const row=env.DB.sql.prepare("SELECT status,updated_by,updated_by_kind FROM dk_faq WHERE id='t52'").get();
  assert.deepEqual({...row},{status:'entwurf',updated_by:'mitarbeiter:'+m.id,updated_by_kind:'mitarbeiter'});
  const changed=await json(await call(app,TW+'/eintraege/dk_faq/t52',{cookie:m.cookie,method:'PATCH',body:{version:1,changes:{answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung vor Ort.'}}}));
  assert.deepEqual(changed,{status:200,data:{version:2}},'eigenen Entwurf ändern');
  const list=await json(await call(app,TW+'/eintraege/dk_faq',{cookie:m.cookie}));
  assert.equal(list.status,200);assert.ok(JSON.stringify(list.data).includes('"t52"'),'Mitarbeiter liest den Entwurf');
  // Protokoll: Lars sieht „mitarbeiter“ mit der Kontokennung, nie die E-Mail.
  const log=await json(await call(app,'/api/datenkern/protokoll?entity=dk_faq&id=t52',{cookie:owner}));
  assert.equal(log.status,200);
  assert.deepEqual(log.data.map(entry=>[entry.action,entry.actor,entry.actor_kind]),[['anlegen','mitarbeiter:'+m.id,'mitarbeiter'],['aendern','mitarbeiter:'+m.id,'mitarbeiter']]);
  assert.ok(!JSON.stringify(log.data).includes('@'),'keine E-Mail im Protokoll');
  // Ursprung: Schreiben ohne eigenen Ursprung wird abgelehnt (Sitzung im Browser).
  assert.equal((await call(app,TW+'/eintraege/dk_faq',{cookie:m.cookie,method:'POST',body:{values:faq('t52-fremd')},noOrigin:true})).status,403);
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='t52-fremd'"),0);
  // Stundengrenze: eigener Zähler je Mitarbeiter, Grenze 120 (Plan §2.4). Zwei Schreibversuche gezählt, dann voll → 429.
  const subject=digest('datenkern-schreiben:mitarbeiter:mitarbeiter:'+m.id);
  assert.equal(env.DB.sql.prepare('SELECT count FROM auth_rates WHERE subject=?').get(subject).count,2,'Grenze gezählt');
  env.DB.sql.prepare('UPDATE auth_rates SET count=120 WHERE subject=?').run(subject);
  const limited=await json(await call(app,TW+'/eintraege/dk_faq',{cookie:m.cookie,method:'POST',body:{values:faq('t52-zuviel')}}));
  assert.equal(limited.status,429);assert.match(limited.data.error,/höchstens 120 je Stunde/);
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='t52-zuviel'"),0);
});

test('T5.3 Mitarbeiter mit Recht: Veröffentlichen, Papierkorb, Foto ändern, Samstag öffnen → 403; nichts geändert',async t=>{
  const {env,app}=await start(t,{flag:'true'});
  const m=staff(env,[GRANT]);
  await createEntry(env.DB,{table:'dk_faq',values:faq('t53'),...lars,now:NOW});
  await createEntry(env.DB,{table:'dk_media',values:MEDIA,...lars,now:NOW});
  const before={log:count(env,'SELECT COUNT(*) AS n FROM dk_change_log'),releases:count(env,'SELECT COUNT(*) AS n FROM dk_releases'),
    faq:{...env.DB.sql.prepare("SELECT status,version FROM dk_faq WHERE id='t53'").get()},media:{...env.DB.sql.prepare("SELECT alt_text,version FROM dk_media WHERE id='werkstatt'").get()},
    sa:{...env.DB.sql.prepare("SELECT closed,opens,closes,version FROM dk_opening_hours WHERE id='sa'").get()},hours:count(env,'SELECT COUNT(*) AS n FROM dk_opening_hours')};
  const hash='0'.repeat(64);
  const cases=[
    ['POST','/veroeffentlichen',{expectedRevision:0,note:null,pruefsumme:hash,bestaetigt:[]},/nur der Betreiber/],
    ['POST','/rueckgaengig',{toRevision:1,expectedRevision:1,pruefsumme:hash,note:null,bestaetigt:[]},/nur der Betreiber/],
    ['POST','/eintraege/dk_faq/t53/papierkorb',{version:1},/nur der Betreiber/],
    ['POST','/eintraege/dk_faq/t53/wiederherstellen',{version:1},/nur der Betreiber/],
    ['POST','/eintraege/dk_faq/t53/zuruecksetzen',{version:1,toVersion:1},/nur der Betreiber/],
    ['POST','/reihenfolge/dk_faq',{order:['t53']},/nur der Betreiber/],
    ['GET','/papierkorb',undefined,/nur der Betreiber/],['GET','/protokoll',undefined,/nur der Betreiber/],
    ['GET','/freigaben',undefined,/nur der Betreiber/],['GET','/abweichungen',undefined,/nur der Betreiber/],
    ['GET','/freigabe-pruefung',undefined,/nur der Betreiber/],
    ['PATCH','/eintraege/dk_media/werkstatt',{version:1,changes:{alt_text:'Neuer Alt-Text für das Werkstattfoto'}},/Fotos ändert nur Lars/],
    // Samstag öffnen: der Wochentag ist freigegeben (nur Entwürfe änderbar), ein neuer Samstag-Termin ist eine Abweichung (2K).
    ['PATCH','/eintraege/dk_opening_hours/sa',{version:before.sa.version,changes:{closed:false,opens:'09:00',closes:'13:00'}},/nie Status oder freigegebene Einträge/],
    ['POST','/eintraege/dk_opening_hours',{values:{id:'2027-01-02',label:'Samstag (Testdaten)',closed:false,opens:'09:00',closes:'13:00'}},/Samstag.*nur Lars/]
  ];
  for(const [method,path,body,message] of cases){
    const result=await json(await call(app,TW+path,{cookie:m.cookie,method,body}));
    assert.equal(result.status,403,`${method} ${path}: ${JSON.stringify(result.data)}`);
    assert.match(result.data.error,message,`${method} ${path}`);
  }
  const form=new FormData();form.set('kennung','bild');form.set('alt_text','Beispielbild aus dem Test');
  form.set('datei',new Blob([Buffer.from([0xFF,0xD8,0xFF,0xD9])],{type:'image/jpeg'}),'bild.jpg');
  assert.equal((await call(app,TW+'/medien',{cookie:m.cookie,method:'POST',form})).status,403,'Bild-Upload nur Lars');
  assert.equal((await call(app,TW+'/eintraege/dk_faq/t53',{cookie:m.cookie,method:'DELETE'})).status,405,'endgültig löschen gibt es nicht');
  assert.deepEqual({log:count(env,'SELECT COUNT(*) AS n FROM dk_change_log'),releases:count(env,'SELECT COUNT(*) AS n FROM dk_releases'),
    faq:{...env.DB.sql.prepare("SELECT status,version FROM dk_faq WHERE id='t53'").get()},media:{...env.DB.sql.prepare("SELECT alt_text,version FROM dk_media WHERE id='werkstatt'").get()},
    sa:{...env.DB.sql.prepare("SELECT closed,opens,closes,version FROM dk_opening_hours WHERE id='sa'").get()},hours:count(env,'SELECT COUNT(*) AS n FROM dk_opening_hours')},before,'nichts geändert, nichts veröffentlicht');
});

test('T5.4 datenkern.entwurf zusammen mit workshop.operate: abgelehnt beim Anlegen und Ändern',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const both=[WORKSHOP_GRANT,'orders.read',GRANT];
  const message='Werkstattzugänge dürfen keine erweiterten Rechte erhalten.';
  assert.deepEqual(await json(await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'create',email:'werkstatt@example.invalid',permissions:both}})),{status:403,data:{error:message}});
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM team_accounts WHERE email='werkstatt@example.invalid'"),0);
  const shop=await json(await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'create',email:'werkstatt@example.invalid',permissions:[WORKSHOP_GRANT,'orders.read']}}));
  assert.equal(shop.status,200);
  assert.deepEqual(await json(await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'update',id:shop.data.id,enabled:true,revision:1,permissions:both}})),{status:403,data:{error:message}});
  assert.deepEqual(permissionsOf(env,shop.data.id),['orders.read',WORKSHOP_GRANT],'Werkstattzugang unverändert');
  // Ohne Werkstattrecht vergibt Lars das Recht.
  const office=await json(await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'create',email:'buero@example.invalid',permissions:['orders.read',GRANT]}}));
  assert.equal(office.status,200);assert.deepEqual(permissionsOf(env,office.data.id),[GRANT,'orders.read']);
});

test('T5.5 Deaktiviertes Konto mit Recht: Weg zu (401, Sitzung beendet), Routenfunktion 403, nichts geschrieben',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const m=staff(env,[GRANT]);
  assert.equal((await call(app,TW+'/rolle',{cookie:m.cookie})).status,200,'vorher offen');
  assert.equal((await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'update',id:m.id,enabled:false,revision:1,permissions:[GRANT]}})).status,200,'Lars sperrt den Zugang');
  for(const [method,path,body] of [['GET','/rolle'],['POST','/eintraege/dk_faq',{values:faq('t55')}]])
    assert.equal((await call(app,TW+path,{cookie:m.cookie,method,body})).status,401,`${method} ${path}: Sitzung beendet`);
  // Gesperrt, aber Sitzung noch da (direkt in der Datenbank gesperrt, gleiche Revision): ebenfalls zu.
  const n=staff(env,[GRANT]);env.DB.sql.prepare('UPDATE team_accounts SET enabled=0 WHERE id=?').run(n.id);
  assert.equal((await call(app,TW+'/rolle',{cookie:n.cookie})).status,401);
  // Die Routenfunktion selbst lehnt ein gesperrtes Konto mit 403 ab (Spezifikation T5.5).
  for(const [method,path,body] of [['GET','/rolle'],['POST','/eintraege/dk_faq',{values:faq('t55')}]]){
    const request=new Request(origin+TW+path,{method,headers:{origin,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const response=await schalter.datenkernTeamRoute(env,request,{id:n.id,enabled:false,permissions:[GRANT]});
    assert.equal(response.status,403,`${method} ${path}`);
  }
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='t55'"),0);
});

test('T5.6 Mitarbeiter mit team.manage vergibt datenkern.entwurf nur, wenn er es selbst hat',async t=>{
  const {env,app}=await start(t,{flag:'true'});
  const lead=staff(env,['team.manage']),leadDk=staff(env,['team.manage',GRANT]),holder=staff(env,[GRANT]);
  const team='/api/team-work/team';
  const view=await json(await call(app,team,{cookie:lead.cookie}));
  assert.equal(view.status,200);
  assert.ok(!Object.hasOwn(view.data.grants,GRANT),'ohne eigenes Recht nicht angeboten');
  assert.equal(view.data.accounts.find(a=>a.id===holder.id).editable,false,'Konto mit dem Recht verwaltet nur Lars');
  const create={action:'create',email:'neu@example.invalid'};
  assert.deepEqual(await json(await call(app,team,{cookie:lead.cookie,method:'POST',body:{...create,permissions:[GRANT]}})),{status:403,data:{error:'Diese Berechtigung kann hier nicht vergeben werden.'}});
  assert.equal((await call(app,team,{cookie:lead.cookie,method:'POST',body:{action:'update',id:holder.id,enabled:true,revision:1,permissions:[]}})).status,403,'Recht entziehen darf er auch nicht');
  assert.deepEqual(permissionsOf(env,holder.id),[GRANT]);
  // B-3 (Antigravity, Lars 22.12.2026): Auch mit eigenem Recht weder angeboten noch vergebbar oder entziehbar. Das macht nur Lars.
  const own=await json(await call(app,team,{cookie:leadDk.cookie}));
  assert.ok(!Object.hasOwn(own.data.grants,GRANT),'auch mit eigenem Recht nicht angeboten');
  assert.equal(own.data.accounts.find(a=>a.id===holder.id).editable,false,'Konto mit dem Recht verwaltet nur Lars');
  assert.deepEqual(await json(await call(app,team,{cookie:leadDk.cookie,method:'POST',body:{...create,permissions:[GRANT]}})),{status:403,data:{error:'Diese Berechtigung kann hier nicht vergeben werden.'}});
  assert.equal((await call(app,team,{cookie:leadDk.cookie,method:'POST',body:{action:'update',id:holder.id,enabled:true,revision:1,permissions:[]}})).status,403,'Recht entziehen auch nicht');
  assert.deepEqual(permissionsOf(env,holder.id),[GRANT]);
  // Bestehende Regeln bleiben: team.manage nicht weitergeben, Werkstatt ohne erweiterte Rechte.
  assert.equal((await call(app,team,{cookie:leadDk.cookie,method:'POST',body:{action:'create',email:'zwei@example.invalid',permissions:['team.manage',GRANT]}})).status,403);
  assert.equal((await call(app,team,{cookie:leadDk.cookie,method:'POST',body:{action:'create',email:'drei@example.invalid',permissions:[WORKSHOP_GRANT,GRANT]}})).status,403);
});

for(const flag of [undefined,'false','TRUE'])test(`Schalter ${flag??'nicht gesetzt'}: Recht unsichtbar, Weg und Dateien wie vor 2E-5, gespeichertes Recht bleibt`,async t=>{
  const {env,app,owner}=await start(t,{flag});
  const settings=await json(await call(app,'/api/team',{cookie:owner}));
  assert.equal(settings.status,200);
  assert.ok(!Object.hasOwn(settings.data.grants,GRANT)&&!JSON.stringify(settings.data.grants).includes('Webseite'),'nicht angeboten');
  assert.deepEqual(await json(await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'create',email:'neu@example.invalid',permissions:[GRANT]}})),{status:400,data:{error:'Ungültige Berechtigung.'}},'wie vor 2E-5');
  // Recht aus einer Zeit mit Schalter an: wirkt nicht und wird nicht gezeigt.
  const m=staff(env,['orders.read',GRANT]);
  assert.deepEqual((await json(await call(app,'/api/team-work/session',{cookie:m.cookie}))).data.permissions,['orders.read'],'Sitzung nennt das Recht nicht');
  for(const [method,path] of [['GET',TW],['GET',TW+'/rolle'],['GET',TW+'/eintraege/dk_faq'],['POST',TW+'/eintraege/dk_faq'],
    ['GET','/api/team-work/datenkern-ui.mjs'],['GET','/api/team-work/datenkern-ui.css']]){
    const response=await call(app,path,{cookie:m.cookie,method,body:method==='POST'?{values:faq('aus')}:undefined});
    assert.equal(response.status,404,`${method} ${path}`);
    assert.deepEqual(await response.json(),{error:'Bereich nicht gefunden.'},'gleiche Antwort wie für jeden unbekannten Bereich');
  }
  assert.equal((await call(app,TW+'/rolle')).status,401,'ohne Anmeldung wie bisher');
  // Lars speichert den Zugang mit Schalter aus: Das verborgene Recht bleibt (Rückweg ohne Verlust).
  assert.equal((await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'update',id:m.id,enabled:true,revision:1,permissions:['orders.read','appointments.read']}})).status,200);
  assert.deepEqual(permissionsOf(env,m.id),['appointments.read',GRANT,'orders.read']);
  // Macht er daraus einen Werkstattzugang, gilt die Werkstatt-Regel: das verborgene Recht fällt weg, keine verwirrende Ablehnung.
  assert.equal((await call(app,'/api/team',{cookie:owner,method:'POST',body:{action:'update',id:m.id,enabled:true,revision:2,permissions:[WORKSHOP_GRANT,'orders.read']}})).status,200);
  assert.deepEqual(permissionsOf(env,m.id),['orders.read',WORKSHOP_GRANT]);
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'dk\\_%' ESCAPE '\\'"),0,'keine Datenkern-Tabelle angelegt');
});

test('Mitarbeiter-Dateien: Modul und Stile nur mit Recht über /api/team-work/; Betreiber-Seite bleibt für Mitarbeiter zu',async t=>{
  const {env,app,customer}=await start(t,{flag:'true'});
  const m=staff(env,[GRANT]),plain=staff(env,['orders.read']),shop=staff(env,[WORKSHOP_GRANT,'orders.read',GRANT]);
  for(const [file,type] of [['datenkern-ui.mjs',/^text\/javascript/],['datenkern-ui.css',/^text\/css/]]){
    const path='/api/team-work/'+file,response=await call(app,path,{cookie:m.cookie});
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('content-type'),type);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.match(response.headers.get('content-security-policy'),/script-src 'self'(;|$)/);
    assert.equal(await response.text(),readFileSync('dist/client/'+file,'utf8'),'dieselbe Datei wie für Lars');
    for(const [label,who] of [['ohne Recht',plain],['Werkstatt',shop]]){
      const denied=await call(app,path,{cookie:who.cookie});
      assert.equal(denied.status,403,`${label} ${path}`);await noDatenkernContent(denied,`${label} ${path}`);
    }
    for(const [label,cookie] of [['ohne Anmeldung',undefined],['Kunde',customer]]){
      const denied=await call(app,path,{cookie});
      assert.equal(denied.status,401,`${label} ${path}`);await noDatenkernContent(denied,`${label} ${path}`);
    }
    assert.equal((await call(app,path,{cookie:m.cookie,method:'POST',body:{}})).status,405,'nur GET');
  }
  for(const path of ['/webseite-preise','/webseite-preise.js','/datenkern-ui.mjs','/datenkern-ui.css']){
    const response=await call(app,path,{cookie:m.cookie});
    assert.equal(response.status,303,path+': übliche Anmeldung');
    assert.equal(new URL(response.headers.get('location')).pathname,'/auth/login');
  }
  // Fehlerzustand: Mitarbeiter mit Recht sehen den Grund (503), ohne Recht weiter 403 (kein Hinweis auf den Zustand).
  env.datenkernStatus=Object.freeze({state:'fehler',reason:'Selbstkontrolle: Testgrund.'});
  const broken=await json(await call(app,TW+'/rolle',{cookie:m.cookie}));
  assert.equal(broken.status,503);assert.match(broken.data.error,/Testgrund/);
  assert.equal((await call(app,'/api/team-work/datenkern-ui.mjs',{cookie:m.cookie})).status,200,'Oberfläche lädt und zeigt den Grund');
  assert.equal((await call(app,TW+'/rolle',{cookie:plain.cookie})).status,403);
});

test('Einstellungen zeigen das Recht ohne Änderung an ihrer Oberfläche (Schalter an: Häkchen „Webseite & Preise“)',async t=>{
  const dom=new JSDOM('<!doctype html><body></body>',{url:origin+'/'});t.after(()=>dom.window.close());
  const saved={document:globalThis.document,fetch:globalThis.fetch};
  t.after(()=>{globalThis.document=saved.document;globalThis.fetch=saved.fetch;});
  globalThis.document=dom.window.document;
  // Die gebaute Datei (dist/client) bringt ihre gebauten Nachbarn mit (catalog.mjs, handover.mjs); sie ist eine Kopie der Quelle.
  assert.equal(readFileSync('dist/client/team.js','utf8'),readFileSync('public/team.js','utf8'));
  const {mountAccessSettings}=await import('../dist/client/team.js');
  for(const flag of ['true',undefined]){
    const {app,owner}=await start(t,{flag});
    // Die echte Anwendung beantwortet die Einstellungen; nur die Anmeldung des Betreibers kommt dazu.
    globalThis.fetch=(path,init={})=>app.fetch(new Request(origin+path,{method:init.method??'GET',body:init.body,
      headers:{...init.headers,cookie:owner,...(init.method==='POST'?{origin}:{})}}));
    const root=dom.window.document.createElement('div');dom.window.document.body.replaceChildren(root);
    await mountAccessSettings(root,'/api/team');
    const boxes=[...root.querySelectorAll('form:not([data-id]) input[name="permission"]')];
    const box=boxes.find(input=>input.value===GRANT);
    if(flag==='true'){
      assert.ok(box,'Häkchen für das neue Recht');
      assert.match(box.closest('label').textContent,/^Webseite & Preise · /);
      assert.match(box.closest('label').textContent,/Entwürfe/);
      assert.equal(box.checked,false,'nicht vorausgewählt');
      for(const profile of ['werkstatt','buero','partner']){
        const select=root.querySelector('form:not([data-id]) select[name="profile"]');select.value=profile;
        select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
        assert.equal(box.checked,false,'kein Rollenprofil setzt das Recht: '+profile);
      }
    }else assert.equal(box,undefined,'Schalter aus: kein Häkchen');
  }
  // Keine Oberflächenänderung nötig: Die Einstellungen zeigen genau die Rechte, die der Server anbietet.
  const source=readFileSync('public/team.js','utf8');
  assert.match(source,/Object\.entries\(grants\)\.map/);
  assert.ok(!/profiles=\{[^\n]*datenkern/.test(source),'kein Rollenprofil enthält das Recht');
});

test('2E-5 Quelltext: Einstellungen laden nur den Schalter; der Einstieg lädt die Oberfläche erst beim Öffnen; Startseite unberührt',()=>{
  assert.equal(schalter.DATENKERN_TEAM_GRANT,DATENKERN_STAFF_GRANT,'gleiches Recht in Einstellungen und Datenkern');
  const team=readFileSync('server/team.mjs','utf8');
  const imports=[...team.matchAll(/^import .* from '([^']+)';$/gm)].map(match=>match[1]).filter(path=>/datenkern|mediathek/.test(path));
  assert.deepEqual(imports,['./datenkern-schalter.mjs'],'kein Datenkern-Modul beim Start (dunkel)');
  assert.ok(!/import\(/.test(team),'team.mjs lädt nichts nach');
  const client=readFileSync('public/team.js','utf8');
  assert.ok(!/^import .*datenkern/m.test(client),'kein statischer Import der Oberfläche');
  assert.match(client,/import\('\/api\/team-work\/datenkern-ui\.mjs'\)/,'Modul erst beim Öffnen');
  assert.match(client,/base:'\/api\/team-work\/datenkern'/,'Client spricht nur den Mitarbeiter-Weg');
  assert.ok(!client.includes("'/api/datenkern"),'nie der Betreiber-Weg');
  for(const file of ['public/team.html','public/index.html','public/sw.js'])
    assert.ok(!readFileSync(file,'utf8').includes('datenkern'),file+' unverändert ohne Datenkern');
  // 2E-6: app.js (nur Betreiber) zeigt den Menüpunkt bei state.datenkern, spricht aber nie den Mitarbeiter- oder Betreiber-Weg an.
  const app=readFileSync('public/app.js','utf8');
  for(const word of ['/api/team-work/datenkern','/api/datenkern','datenkern-ui','datenkern.entwurf'])assert.ok(!app.includes(word),'public/app.js: '+word);
});
