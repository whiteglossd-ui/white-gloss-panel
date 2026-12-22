// Etappe 2E-5K: Härtung aus der unabhängigen Gegenprüfung von PR #115 (nur niedrige Punkte, keine neuen Funktionen).
// 1. Pfad: %2f, %2e%2e, doppelt kodiert, „\“ und Ähnliches werden vor jeder Dekodierung abgelehnt, auch auf dem Mitarbeiter-Weg.
//    Die geprüften Abschnitte sind dekodiert gleich roh: Auch eine spätere manuelle Dekodierung öffnet keinen Weg.
// 2. Recht datenkern.entwurf bei Schalter aus und Wiedereinschalten: Verhalten belegt und im Dienstprotokoll gezählt.
// 3. HEAD auf Seite und Dateien von „Webseite & Preise“: 405 (nur GET), wie schon auf dem Mitarbeiter-Weg.
// Synthetische Testdaten, keine Kundendaten, kein Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createEntry} from '../src/datenkern.mjs';
import {DATENKERN_STAFF_GRANT} from '../server/datenkern-rechte.mjs';
import * as api from '../server/datenkern-api.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='kunde@example.invalid';
const TW='/api/team-work/datenkern',DK='/api/datenkern';
const GRANT=DATENKERN_STAFF_GRANT;
const NOW='2026-12-21T03:00:00.000Z';
const lars={actor:'betreiber',actorKind:'betreiber'};
const faq=(id,values={})=>({id,question:'Wie lange dauert eine Innenreinigung?',answer:'Das hängt vom Zustand ab. Wir sagen es dir nach der Prüfung.',shown_on:[],...values});
/** Seite und Dateien von „Webseite & Preise“ für Lars (2E-4). */
const PAGE_FILES=['/webseite-preise','/webseite-preise.html','/webseite-preise.js','/datenkern-ui.mjs','/datenkern-ui.css'];
/** Feindliche Pfadteile hinter /api/datenkern bzw. /api/team-work/datenkern (so, wie sie nach dem URL-Parser ankommen). */
const HOSTILE=[
  '/eintraege/dk_faq%2F..%2Fdk_media',
  '/eintraege/dk_faq%2f%2e%2e%2fdk_media',
  '/eintraege/%2e%2e%2fdk_media',
  '/eintraege/dk_faq/%252e%252e',
  '/eintraege/dk_faq%252F..%252Fdk_media',
  '/eintraege/dk_faq%5c..%5cdk_media',
  '/eintraege/dk_faq%00',
  '/eintraege/%E0%A4%A',
  '/eintraege/dk_f%61q',
  '/eintraege/dk_faq/t%C3%A4',
];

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
function staff(env,permissions){
  const id=randomUUID(),raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,1,?)').run(id,'m-'+id.slice(0,8)+'@example.invalid',JSON.stringify(permissions));
  env.DB.sql.prepare('INSERT INTO team_sessions VALUES(?,?,1,?)').run(digest(raw),id,Date.now()+3600000);
  return {id,cookie:'__Host-wg-team='+raw};
}
/** Neue Sitzung für ein vorhandenes Konto (wie nach der Anmeldung). */
function signIn(env,id){
  const raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO team_sessions VALUES(?,?,?,?)').run(digest(raw),id,revisionOf(env,id),Date.now()+3600000);
  return '__Host-wg-team='+raw;
}
/** @param {any} app @param {string} path */
function call(app,path,{cookie,method='GET',body}={}){
  /** @type {Record<string,string>} */ const headers={};
  if(cookie)headers.cookie=cookie;
  if(body!==undefined)headers['content-type']='application/json';
  if(!['GET','HEAD'].includes(method))headers.origin=origin;
  return app.fetch(new Request(origin+path,{method,headers,redirect:'manual',body:body===undefined?undefined:JSON.stringify(body)}));
}
async function json(response){return {status:response.status,data:await response.json()};}
const count=(env,sql,...args)=>env.DB.sql.prepare(sql).get(...args).n;
const revisionOf=(env,id)=>env.DB.sql.prepare('SELECT revision FROM team_accounts WHERE id=?').get(id).revision;
/** Zeilenzahl aller Datenkern-Tabellen: Ein Pfad-Trick darf keine davon ändern. */
const snapshot=env=>env.DB.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'dk\\_%' ESCAPE '\\' ORDER BY name").all()
  .map(({name})=>[name,count(env,`SELECT COUNT(*) AS n FROM "${name}"`)]);
/** Konsole während fn mitschreiben. @param {()=>Promise<any>} fn */
async function capture(fn){
  const lines=[],original={info:console.info,warn:console.warn,log:console.log};
  for(const key of Object.keys(original))console[key]=(...args)=>lines.push(args.join(' '));
  try{return {result:await fn(),lines};}finally{Object.assign(console,original);}
}

test('5K.1 Pfadteile: geprüft vor jeder Dekodierung, dekodiert gleich roh',()=>{
  assert.equal(typeof api.datenkernPathSegments,'function','eine Prüfstelle für Pfadteile (exportiert, damit sie getestet ist)');
  assert.deepEqual(api.datenkernPathSegments(''),[]);
  assert.deepEqual(api.datenkernPathSegments('/eintraege/dk_faq/mitarbeiter-entwurf'),['eintraege','dk_faq','mitarbeiter-entwurf']);
  for(const raw of HOSTILE){
    const pathname=new URL(origin+DK+raw).pathname.slice(DK.length);
    assert.throws(()=>api.datenkernPathSegments(pathname),error=>error.status===400&&error.message==='Ungültiger Pfad.',raw);
  }
  for(const raw of ['/..','/.','/eintraege/..','/eintraege\\dk_faq','/eintraege/dk_faq%2F','/%','/eintraege/%zz'])
    assert.throws(()=>api.datenkernPathSegments(raw),error=>error.status===400,'auch ohne URL-Parser: '+raw);
  // Eigenschaft: Was durchkommt, ändert sich durch decodeURIComponent nicht und enthält weder „/“ noch „.“-Abschnitte.
  for(const raw of ['/eintraege/dk_faq','/eintraege/dk_faq/a-b_c:1','/vorschau','/text-pruefen','/freigabe/pruefen']){
    for(const part of api.datenkernPathSegments(raw)){
      assert.equal(decodeURIComponent(part),part,raw);
      assert.ok(!part.includes('/')&&part!=='.'&&part!=='..',raw);
    }
  }
});

test('5K.1 Pfad-Tricks über die echte Anwendung: Lars und Mitarbeiter bekommen 400, nichts gelesen, nichts geschrieben',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  await createEntry(env.DB,{table:'dk_faq',values:faq('pfad'),...lars,now:NOW});
  const m=staff(env,[GRANT]);
  const before=snapshot(env);
  for(const raw of HOSTILE){
    for(const [label,base,cookie] of [['Lars',DK,owner],['Mitarbeiter',TW,m.cookie]]){
      for(const [method,body] of [['GET'],['POST',{values:faq('pfad-neu')}],['PATCH',{version:1,changes:{answer:'Geänderte Antwort über einen Pfad-Trick.'}}]]){
        const result=await json(await call(app,base+raw,{cookie,method,body}));
        assert.deepEqual(result,{status:400,data:{error:'Ungültiger Pfad.'}},`${label} ${method} ${raw}`);
      }
    }
  }
  assert.deepEqual(snapshot(env),before,'nichts geschrieben');
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='pfad-neu'"),0);
  // Reine Punkt-Abschnitte (auch %2e%2e) löst schon der URL-Parser auf, bevor ein Recht geprüft wird. Danach gelten die Rechte
  // des Ziels: Der Mitarbeiter landet nie auf dem Betreiber-Weg und nie in Betreiber-Listen.
  for(const raw of ['/%2e%2e/%2e%2e/datenkern/protokoll','/eintraege/%2e%2e/protokoll','/eintraege/dk_faq/%2E%2e/%2e%2E/papierkorb']){
    const response=await call(app,TW+raw,{cookie:m.cookie});
    assert.ok([401,403,404].includes(response.status),`Mitarbeiter ${raw}: ${response.status}`);
    assert.ok(!(await response.text()).includes('"pfad"'),`Mitarbeiter ${raw}: kein Inhalt`);
  }
  assert.deepEqual(snapshot(env),before);
});

test('5K.1 Mitarbeiter-Weg: Abbildung auf /api/datenkern nur aus geprüften Teilen, Abfrage bleibt erhalten',async t=>{
  const {env,app}=await start(t,{flag:'true'});
  await createEntry(env.DB,{table:'dk_faq',values:faq('abfrage'),...lars,now:NOW});
  const m=staff(env,[GRANT]);
  assert.deepEqual(await json(await call(app,TW+'/rolle',{cookie:m.cookie})),{status:200,data:{rolle:'mitarbeiter'}});
  assert.deepEqual(await json(await call(app,TW+'//rolle',{cookie:m.cookie})),{status:200,data:{rolle:'mitarbeiter'}},'leere Abschnitte wie bisher');
  const list=await json(await call(app,TW+'/eintraege/dk_faq',{cookie:m.cookie}));
  assert.equal(list.status,200);assert.ok(JSON.stringify(list.data).includes('"abfrage"'));
  assert.equal((await json(await call(app,TW+'/vorschau?stand=freigabe',{cookie:m.cookie}))).data.stand,'freigabe','Abfrage geht mit durch');
  assert.deepEqual(await json(await call(app,TW+'/vorschau?stand=unsinn',{cookie:m.cookie})),{status:400,data:{error:'Stand nur „vorschau“ oder „freigabe“.'}});
  // Rollen-Schlüssel in der Abfrage werden auch auf dem Mitarbeiter-Weg abgelehnt (die Abfrage geht mit durch).
  assert.equal((await call(app,TW+'/eintraege/dk_faq?rolle=betreiber',{cookie:m.cookie})).status,400);
  // Ohne Recht bleibt es 403, auch mit Pfad-Trick (erst das Recht, dann der Pfad, D124).
  const plain=staff(env,['orders.read']);
  assert.equal((await call(app,TW+HOSTILE[0],{cookie:plain.cookie})).status,403);
});

test('5K.2 Schalter aus und wieder an: gespeichertes Recht wirkt sofort wieder, sichtbar, gezählt und entziehbar',async t=>{
  const env=makeEnv({flag:'true'});
  t.after(()=>{try{env.DB.close();}catch{}});
  const first=await createApplication(env);
  const ownerCookie=login(env,owner);
  // Schalter an: Lars vergibt das Recht. Der Mitarbeiter legt einen Entwurf an.
  const m=staff(env,['orders.read']);
  assert.equal((await call(first,'/api/team',{cookie:ownerCookie,method:'POST',body:{action:'update',id:m.id,enabled:true,revision:revisionOf(env,m.id),permissions:['orders.read',GRANT]}})).status,200);
  const other=staff(env,['orders.read']);// zweiter Zugang ohne Recht
  const cookie=signIn(env,m.id);
  // B-6 (Lars 22.12.2026): Das Recht erlaubt nur noch Ansehen. Ein Entwurf vom Mitarbeiter wird abgelehnt.
  assert.equal((await call(first,TW+'/eintraege/dk_faq',{cookie,method:'POST',body:{values:faq('vor-dem-aus')}})).status,403);
  assert.equal((await call(first,TW+'/rolle',{cookie})).status,200,'Recht wirkt (Ansehen)');
  // Schalter aus (Neustart): Recht wirkt nicht, die Sitzung nennt es nicht, Lars sieht kein Häkchen.
  env.PANEL_DATENKERN_ENABLED='false';
  const {result:off,lines:offLines}=await capture(()=>createApplication(env));
  assert.equal((await call(off,TW+'/rolle',{cookie})).status,404);
  assert.deepEqual((await json(await call(off,'/api/team-work/session',{cookie}))).data.permissions,['orders.read']);
  assert.ok(!Object.hasOwn((await json(await call(off,'/api/team',{cookie:ownerCookie}))).data.grants,GRANT));
  assert.ok(!offLines.some(line=>line.includes('staff_grants')),'Schalter aus: keine Zählung');
  // Schalter wieder an (Neustart), ohne dass Lars etwas speichert: Das Recht wirkt SOFORT wieder, mit der alten Sitzung.
  env.PANEL_DATENKERN_ENABLED='true';
  const {result:on,lines}=await capture(()=>createApplication(env));
  const notice=lines.map(line=>{try{return JSON.parse(line);}catch{return null;}}).find(item=>item?.event==='staff_grants_active');
  assert.deepEqual(notice,{component:'datenkern',event:'staff_grants_active',count:1,
    note:'Mitarbeiterzugänge mit Recht datenkern.entwurf wirken ab jetzt. Prüfen und bei Bedarf in den Einstellungen abwählen.'},
  'Dienstprotokoll zählt beim Einschalten, wie viele Zugänge das Recht sofort haben (nur Anzahl, keine Adresse, keine Kennung)');
  assert.ok(!lines.join('\n').includes('@')&&!lines.join('\n').includes(m.id),'keine Adresse und keine Kennung im Protokoll');
  assert.deepEqual(await json(await call(on,TW+'/rolle',{cookie})),{status:200,data:{rolle:'mitarbeiter'}},'sofort aktiv (dokumentiert)');
  assert.ok((await json(await call(on,'/api/team-work/session',{cookie}))).data.permissions.includes(GRANT));
  // Sichtbar: Lars sieht das Häkchen am Zugang gesetzt und kann es abwählen. Speichern beendet die Sitzungen.
  const settings=await json(await call(on,'/api/team',{cookie:ownerCookie}));
  assert.ok(Object.hasOwn(settings.data.grants,GRANT));
  assert.ok(settings.data.accounts.find(item=>item.id===m.id).permissions.includes(GRANT),'Häkchen gesetzt');
  assert.ok(!settings.data.accounts.find(item=>item.id===other.id).permissions.includes(GRANT));
  assert.equal((await call(on,'/api/team',{cookie:ownerCookie,method:'POST',body:{action:'update',id:m.id,enabled:true,revision:revisionOf(env,m.id),permissions:['orders.read']}})).status,200);
  assert.equal((await call(on,TW+'/rolle',{cookie})).status,401,'Sitzung beendet');
  assert.equal((await call(on,TW+'/rolle',{cookie:signIn(env,m.id)})).status,403,'neu angemeldet: ohne Recht');
  assert.equal(count(env,"SELECT COUNT(*) AS n FROM dk_faq WHERE id='vor-dem-aus'"),0,'kein Entwurf vom Mitarbeiter (B-6)');
});

test('5K.2 Zählung beim Einschalten: nur aktive Zugänge mit Recht, nie Werkstatt; ohne Zugänge 0',async t=>{
  const env=makeEnv({flag:'true'});
  t.after(()=>{try{env.DB.close();}catch{}});
  const {lines:empty}=await capture(()=>createApplication(env));
  assert.ok(empty.some(line=>line.includes('"event":"staff_grants_active"')&&line.includes('"count":0')),'ohne Zugänge: 0');
  staff(env,[GRANT]);staff(env,['orders.read',GRANT]);staff(env,['orders.read']);staff(env,['workshop.operate',GRANT]);
  const off=staff(env,[GRANT]);env.DB.sql.prepare('UPDATE team_accounts SET enabled=0 WHERE id=?').run(off.id);
  env.DB.sql.prepare("INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,1,'kein json')").run(randomUUID(),'kaputt@example.invalid');
  const {lines}=await capture(()=>createApplication(env));
  const notice=lines.map(line=>{try{return JSON.parse(line);}catch{return null;}}).find(item=>item?.event==='staff_grants_active');
  assert.equal(notice?.count,2,'zwei aktive Zugänge mit Recht (Werkstatt, gesperrt und unlesbar zählen nicht)');
});

test('5K.3 HEAD auf Seite und Dateien von „Webseite & Preise“: 405 (nur GET), ohne Inhalt; GET unverändert',async t=>{
  const {env,app,owner,customer}=await start(t,{flag:'true'});
  for(const path of PAGE_FILES){
    const head=await call(app,path,{cookie:owner,method:'HEAD'});
    assert.equal(head.status,405,'Lars HEAD '+path);
    assert.equal(head.headers.get('allow'),'GET','Allow '+path);
    assert.equal(head.headers.get('cache-control'),'no-store');
    const text=await head.text();
    for(const marker of ['mountDatenkernUi','dk-ui','V10','149'])assert.ok(!text.includes(marker),`HEAD ${path}: kein Datenkern-Inhalt`);
    const post=await call(app,path,{cookie:owner,method:'POST',body:{}});
    assert.equal(post.status,405);assert.equal(post.headers.get('allow'),'GET','POST '+path);
    assert.equal((await call(app,path,{cookie:owner})).status,200,'GET bleibt '+path);
    // Wer die Seite nicht sehen darf, bekommt weiter 404 (Kunde) bzw. die Anmeldung, nie einen Hinweis auf die Methode.
    assert.equal((await call(app,path,{cookie:customer,method:'HEAD'})).status,404,'Kunde HEAD '+path);
  }
  // Mitarbeiter-Weg: schon in 2E-5 nur GET. Bleibt so.
  const m=staff(env,[GRANT]);
  for(const path of ['/api/team-work/datenkern-ui.mjs','/api/team-work/datenkern-ui.css']){
    const head=await call(app,path,{cookie:m.cookie,method:'HEAD'});
    assert.equal(head.status,405,'Mitarbeiter HEAD '+path);assert.equal(head.headers.get('allow'),'GET');
  }
  // Schnittstelle: HEAD ist keine erlaubte Methode (wie bisher).
  assert.equal((await call(app,DK+'/vorschau',{cookie:owner,method:'HEAD'})).status,405);
  assert.equal((await call(app,TW+'/vorschau',{cookie:m.cookie,method:'HEAD'})).status,405);
});
