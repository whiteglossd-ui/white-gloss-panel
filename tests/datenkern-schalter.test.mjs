// Etappe 2E-1: Schalter PANEL_DATENKERN_ENABLED, Schema beim Start, Route /api/datenkern/* nur für den Betreiber.
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T1.1–T1.13, Gegenproben G1–G9).
// Seit dem Livegang (Lars, 22.12.2026) ist der Bereich an, wenn die Zeile fehlt oder genau 'true' ist. Jeder andere Wert ist der
// Notschalter und schaltet aus: keine dk_-Tabelle, Route 404, keine Seite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {createEntry} from '../src/datenkern.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='kunde@example.invalid';
const FLAG='PANEL_DATENKERN_ENABLED';
/** Aktuelle Fassung des Datenkern-Schemas im Panel (2E-1: 1, 2E-3: 2). Steigt mit jeder Schema-Änderung. */
const VERSION=5;
const ALTSTAND=JSON.parse(readFileSync(new URL('./fixtures/datenkern-altstand-2d.json',import.meta.url),'utf8'));
const ALTSTAND_HASH='e67a2e81b0edab5450055947db22216c91a78d47111b074929ae23a62fcf8513';

function makeEnv({flag,db=new PanelDatabase(':memory:')}={}){
  return {PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:db,
    BUCKET:{async put(){},async get(){return null;},async delete(){}},ASSETS:{fetch:async()=>new Response('asset')},
    ...(flag===undefined?{}:{[FLAG]:flag})};
}
function login(env,email){
  const raw=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').run(digest(raw),email,Date.now()+3600000,Date.now());
  return '__Host-wg-session='+raw;
}
function call(app,path,{cookie,method,body,headers={},withOrigin=true}={}){
  const verb=method??(body===undefined?'GET':'POST');
  return app.fetch(new Request(origin+path,{method:verb,
    headers:{...(withOrigin?{origin}:{}),...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'}),...headers},
    body:body===undefined?undefined:JSON.stringify(body)}));
}
async function json(response){const text=await response.text();try{return JSON.parse(text);}catch{return {text};}}
const dkObjects=env=>env.DB.sql.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name GLOB 'dk_*' ORDER BY type,name").all().map(row=>({...row}));
const columns=(env,table)=>env.DB.sql.prepare(`PRAGMA table_xinfo(${table})`).all().map(({name,type,notnull,dflt_value,pk})=>({name,type,notnull,dflt_value,pk}));
const count=(env,table)=>env.DB.sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
const version=env=>env.DB.sql.prepare('SELECT version,updated_at FROM dk_schema_version').all().map(row=>({...row}));
/** Kein Datenkern-Inhalt in einer Antwort (Preise, Freigaben, Gate). */
function noDatenkernContent(body,label){
  const text=JSON.stringify(body);
  for(const word of ['gate','live','payload','dk_','base_price','revision'])assert.ok(!text.includes(word),label+': enthält '+word);
}

async function start(t,options){
  const env=makeEnv(options);
  t.after(()=>{try{env.DB.close();}catch{}});
  const app=await createApplication(env);
  return {env,app,owner:login(env,owner),customer:login(env,customer)};
}
let referenceObjects;
/** Referenz: frisch mit Schalter angelegt. Altstand und Wiederholungsstarts müssen genau so aussehen. */
async function reference(){
  if(!referenceObjects){
    const env=makeEnv({flag:'true'});await createApplication(env);
    const objects=dkObjects(env);
    referenceObjects={objects,columns:Object.fromEntries(objects.filter(item=>item.type==='table').map(item=>[item.name,columns(env,item.name)]))};
    env.DB.close();
  }
  return referenceObjects;
}

test('T1.1 Schalter aus: keine dk_-Tabelle, Route 404, keine Seite',async t=>{
  const {env,app,owner}=await start(t,{flag:'false'});
  assert.deepEqual(dkObjects(env),[],'keine dk_-Objekte');
  for(const path of ['/api/datenkern/live','/api/datenkern','/api/datenkern/eintraege/dk_packages']){
    const response=await call(app,path,{cookie:owner});
    assert.equal(response.status,404,path);
    noDatenkernContent(await json(response),path);
  }
  const post=await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body:{expectedRevision:0,note:null,bestaetigt:[]}});
  assert.equal(post.status,404);
  assert.deepEqual(dkObjects(env),[],'auch nach Anfragen keine dk_-Objekte');
  const page=await call(app,'/webseite-preise',{cookie:owner});
  assert.equal(page.status,404,'Schalter aus: keine Seite');
  noDatenkernContent(await json(page),'/webseite-preise');
  assert.equal((await call(app,'/healthz')).status,200);
});

test('T1.2 an, wenn die Zeile fehlt oder genau "true" ist; jeder andere Wert ist der Notschalter und schaltet aus',async t=>{
  for(const flag of [undefined,'true']){
    const {env,app,owner}=await start(t,{flag});
    assert.deepEqual(dkObjects(env),(await reference()).objects,String(flag)+': alle Tabellen angelegt');
    assert.equal((await call(app,'/api/datenkern/live',{cookie:owner})).status,200,String(flag));
  }
  for(const flag of ['false','0','aus','1','TRUE','True','',' true','true ','yes','on']){
    const {env,app,owner}=await start(t,{flag});
    assert.deepEqual(dkObjects(env),[],JSON.stringify(flag)+': keine dk_-Objekte');
    assert.equal((await call(app,'/api/datenkern/live',{cookie:owner})).status,404,JSON.stringify(flag));
  }
  for(const flag of [true,1]){
    const env=makeEnv();env[FLAG]=flag;t.after(()=>env.DB.close());
    await createApplication(env);
    assert.deepEqual(dkObjects(env),[],'gesetzt, aber nicht die Zeichenkette "true": '+String(flag));
  }
});

test('T1.3 mit Schalter: Tabellen, Startwerte, Version; zweiter Start ändert nichts',async t=>{
  const {env}=await start(t,{flag:'true'});
  const tables=dkObjects(env).filter(item=>item.type==='table').map(item=>item.name);
  for(const table of ['dk_packages','dk_vehicle_classes','dk_price_rules','dk_places','dk_opening_hours','dk_services','dk_faq','dk_media','dk_express','dk_partner','dk_empfehlungen','dk_releases','dk_change_log','dk_schema_version'])
    assert.ok(tables.includes(table),table);
  assert.ok(count(env,'dk_packages')>0&&count(env,'dk_places')>0,'Startwerte angelegt');
  assert.equal(count(env,'dk_releases'),0,'nichts veröffentlicht');
  const first=version(env);
  assert.equal(first.length,1);assert.equal(first[0].version,VERSION);
  const before={objects:dkObjects(env),log:count(env,'dk_change_log'),packages:env.DB.sql.prepare('SELECT * FROM dk_packages ORDER BY id').all()};
  await createApplication({...makeEnv({flag:'true',db:env.DB})});
  assert.deepEqual(dkObjects(env),before.objects,'Schema unverändert');
  assert.equal(count(env,'dk_change_log'),before.log,'Protokoll-Anzahl gleich');
  assert.deepEqual(env.DB.sql.prepare('SELECT * FROM dk_packages ORDER BY id').all(),before.packages,'Startwerte unverändert');
  assert.deepEqual(version(env),first,'Versionszeile unverändert');
  assert.deepEqual(dkObjects(env),(await reference()).objects,'gleich wie Referenz');
  assert.throws(()=>env.DB.sql.exec('DELETE FROM dk_schema_version'),/nie gelöscht/);
  assert.throws(()=>env.DB.sql.exec('UPDATE dk_schema_version SET version=0'),/CHECK|nie zurück/);
});

test('T1.4 Betreiber liest live: 200, ohne Freigabe live null (die eingebauten V10-Preise gelten), nach Veröffentlichen live = Freigabe (Gate offen seit 22.12.2026)',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const live=await call(app,'/api/datenkern/live',{cookie:owner});
  assert.equal(live.status,200);
  const body=await json(live);
  assert.equal(body.live,null,'nichts veröffentlicht');assert.equal(body.gate.open,true);
  assert.match(body.gate.reason,/169 €.*379 €.*599 €.*1\.199 €/);assert.doesNotMatch(body.gate.reason,/149|349|899/);
  const check=await json(await call(app,'/api/datenkern/freigabe-pruefung',{cookie:owner}));
  assert.ok(Array.isArray(check.abweichungen));
  const confirmed=check.abweichungen.map(item=>item.code);
  const published=await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body:{expectedRevision:0,pruefsumme:check.pruefsumme,note:'Erste Freigabe im Test',bestaetigt:confirmed}});
  assert.equal(published.status,201,JSON.stringify(await json(published.clone())));
  assert.equal((await json(published)).revision,1);
  const after=await json(await call(app,'/api/datenkern/live',{cookie:owner}));
  assert.equal(after.live.revision,1,'Gate offen: die Freigabe wirkt live');
  assert.equal(after.gate.open,true);
  // Ab 2E-4 liefert die Route die eigene Seite aus der Ablage (hier ein Platzhalter), unabhängig vom Gate.
  assert.equal(await (await call(app,'/webseite-preise',{cookie:owner})).text(),'asset','Seite aus der Ablage (2E-4)');
});

test('T1.5 Kunden-Sitzung: 403 ohne Datenkern-Inhalt, auch mit Rollenangabe',async t=>{
  const {env,app,customer}=await start(t,{flag:'true'});
  const log=count(env,'dk_change_log');
  for(const [path,options] of [['/api/datenkern/live',{}],['/api/datenkern/freigaben',{}],['/api/datenkern/live?rolle=betreiber',{}],
    ['/api/datenkern/eintraege/dk_faq',{body:{values:{question:'Frage?',answer:'Antwort.'}}}],
    ['/api/datenkern/veroeffentlichen',{body:{expectedRevision:0,note:null,bestaetigt:[]},headers:{'x-rolle':'betreiber'}}]]){
    const response=await call(app,path,{cookie:customer,...options});
    assert.equal(response.status,403,path);
    noDatenkernContent(await json(response),path);
  }
  assert.equal(count(env,'dk_change_log'),log,'nichts gespeichert');
  assert.equal(count(env,'dk_releases'),0);
});

test('T1.6 ohne Anmeldung: 401 „Bitte persönlich anmelden.“, ohne Datenkern-Inhalt',async t=>{
  for(const flag of [undefined,'true']){
    const {app}=await start(t,{flag});
    for(const method of ['GET','POST']){
      const response=await call(app,'/api/datenkern/live',{method,body:method==='POST'?{}:undefined});
      assert.equal(response.status,401,String(flag)+' '+method);
      const body=await json(response);
      assert.equal(body.error,'Bitte persönlich anmelden.');
      noDatenkernContent(body,'ohne Anmeldung');
    }
  }
});

test('T1.7 Mitarbeiter-Sitzung: kein Zugriff auf /api/datenkern/* (Mitarbeiter erst ab 2E-5 über team-work)',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const grant=await json(await call(app,'/api/team',{cookie:owner,body:{action:'create',permissions:['orders.read'],email:'staff@example.invalid'}}));
  assert.ok(grant.id,'Mitarbeiter angelegt');
  const key=randomBytes(32).toString('hex');
  env.DB.sql.prepare('INSERT INTO team_sessions VALUES(?,?,?,?)').run(digest(key),grant.id,1,Date.now()+3600000);
  const staff='__Host-wg-team='+key;
  const log=count(env,'dk_change_log');
  for(const [path,options] of [['/api/datenkern/live',{}],['/api/datenkern/eintraege/dk_faq',{body:{values:{question:'Frage?',answer:'Antwort.'}}}],
    ['/api/team-work/datenkern/live',{}]]){
    const response=await call(app,path,{cookie:staff,...options});
    assert.ok([401,403,404].includes(response.status),path+': '+response.status);
    noDatenkernContent(await json(response),path);
  }
  assert.equal(count(env,'dk_change_log'),log,'nichts gespeichert');
});

test('T1.8 Betreiber-Änderung ohne oder mit fremdem Origin: 403, nichts gespeichert',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const log=count(env,'dk_change_log');
  const body={expectedRevision:0,note:null,bestaetigt:[]};
  assert.equal((await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body,withOrigin:false})).status,403);
  assert.equal((await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body,withOrigin:false,headers:{origin:'https://fremd.example.invalid'}})).status,403);
  assert.equal(count(env,'dk_releases'),0);
  assert.equal(count(env,'dk_change_log'),log);
  assert.equal((await call(app,'/api/datenkern/live',{cookie:owner,withOrigin:false})).status,200,'Lesen ohne Origin bleibt möglich');
});

test('T1.9 Rollenangabe im JSON oder in der Abfrage: 400, nichts gespeichert',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  const log=count(env,'dk_change_log'),faq=count(env,'dk_faq');
  const values={question:'Wie lange dauert eine Aufbereitung?',answer:'Das hängt vom Zustand ab.'};
  for(const [path,body] of [
    ['/api/datenkern/eintraege/dk_faq',{values,rolle:'betreiber'}],
    ['/api/datenkern/eintraege/dk_faq',{values,role:'ki'}],
    ['/api/datenkern/eintraege/dk_faq?rolle=betreiber',{values}],
    ['/api/datenkern/eintraege/dk_faq?actorKind=ki',{values}],
    ['/api/datenkern/live?role=betreiber',undefined],
    ['/api/datenkern/veroeffentlichen?Rolle=betreiber',{expectedRevision:0,note:null,bestaetigt:[]}]]){
    const response=await call(app,path,{cookie:owner,body});
    assert.equal(response.status,400,path+' '+JSON.stringify(body));
    assert.match((await json(response)).error,/Rolle kommt aus der Anmeldung/,path);
  }
  assert.equal(count(env,'dk_change_log'),log,'Protokoll unverändert');
  assert.equal(count(env,'dk_faq'),faq,'nichts angelegt');
  assert.equal(count(env,'dk_releases'),0,'nichts veröffentlicht');
});

test('T1.10 Migration Altstand (Schema 83f1ab7): Spalte nachgerüstet, Trigger neu, Version gesetzt, Freigabe unverändert',async t=>{
  const env=makeEnv({flag:'true'});t.after(()=>env.DB.close());
  for(const statement of ALTSTAND.statements)env.DB.sql.exec(statement);
  assert.ok(!columns(env,'dk_releases').some(column=>column.name==='confirmed_json'),'Altstand ohne confirmed_json');
  const releaseBefore={...env.DB.sql.prepare('SELECT revision,payload_json,payload_hash,published_at FROM dk_releases').get()};
  assert.equal(releaseBefore.payload_hash,ALTSTAND_HASH);
  const logBefore=env.DB.sql.prepare('SELECT * FROM dk_change_log ORDER BY id').all();
  const app=await createApplication(env);
  const ref=await reference();
  // Spalte vorhanden, alte Zeile hat [], Freigabe unverändert
  assert.deepEqual(columns(env,'dk_releases'),ref.columns.dk_releases,'Spalten wie frisch angelegt');
  const releaseAfter=env.DB.sql.prepare('SELECT revision,payload_json,payload_hash,published_at,confirmed_json FROM dk_releases').get();
  assert.equal(releaseAfter.confirmed_json,'[]');
  assert.deepEqual({...releaseAfter,confirmed_json:undefined},{...releaseBefore,confirmed_json:undefined},'Freigabe und Prüfsumme unverändert');
  // Trigger, Sichten, Indizes tragen den neuen Inhalt (nicht still der alte)
  const now=dkObjects(env);
  for(const item of ref.objects.filter(item=>item.type!=='table'))
    assert.equal(now.find(other=>other.type===item.type&&other.name===item.name)?.sql,item.sql,item.type+' '+item.name);
  assert.deepEqual(now.filter(item=>item.type!=='table').map(item=>item.name),ref.objects.filter(item=>item.type!=='table').map(item=>item.name),'keine alten Objekte übrig');
  for(const table of ref.objects.filter(item=>item.type==='table'))assert.deepEqual(columns(env,table.name),ref.columns[table.name],table.name);
  assert.deepEqual(version(env).map(row=>row.version),[VERSION]);
  // Altes Protokoll bleibt vollständig erhalten (Startwerte kommen nicht doppelt)
  assert.deepEqual(env.DB.sql.prepare('SELECT * FROM dk_change_log ORDER BY id').all().slice(0,logBefore.length),logBefore);
  // Fotos-Sperre aus 2K greift auf der nachgerüsteten Datenbank
  const values={id:'werkstatt',file_name:'werkstatt.jpg',mime:'image/jpeg',width:640,height:480,byte_size:1234,sha256:'a'.repeat(64),
    alt_text:'Schwarzer Kombi nach der Aufbereitung in der Werkstatt',caption:null,origin:'eigen',metadata_removed:1};
  assert.equal(await createEntry(env.DB,{table:'dk_media',values,actor:'betreiber',actorKind:'betreiber',now:'2026-12-21T12:00:00.000Z'}),1);
  assert.throws(()=>env.DB.sql.prepare("UPDATE dk_media SET alt_text='Umgangen über die Datenbank direkt',version=2,updated_at=?,updated_by='ki',updated_by_kind='ki' WHERE id='werkstatt'").run('2026-12-21T12:01:00.000Z'),/Fotos ändert nur Lars/);
  // Bestehende Freigabe ist über die Route lesbar. Gate offen (Lars 22.12.2026): sie wirkt live, unverändert.
  const owner=login(env,'owner@example.invalid');
  const releases=await json(await call(app,'/api/datenkern/freigaben',{cookie:owner}));
  assert.equal(JSON.stringify(releases).includes(ALTSTAND_HASH),true,'Freigabe 1 mit unveränderter Prüfsumme');
  assert.equal((await json(await call(app,'/api/datenkern/live',{cookie:owner}))).live.revision,1);
});

test('T1.11 unbekannte (neuere) Version: Datenkern 503, Rest des Panels läuft, nichts geschrieben',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await createApplication(makeEnv({flag:'true',db}));
  db.sql.exec(`UPDATE dk_schema_version SET version=${VERSION+1}`);
  const env=makeEnv({flag:'true',db});
  const before={objects:dkObjects(env),log:count(env,'dk_change_log'),version:version(env)};
  const app=await createApplication(env);
  const owner=login(env,'owner@example.invalid');
  const response=await call(app,'/api/datenkern/live',{cookie:owner});
  assert.equal(response.status,503);
  const body=await json(response);
  assert.match(body.error,new RegExp(`Unbekannte Datenkern-Version ${VERSION+1} \\(dieser Stand kennt bis ${VERSION}\\)`),'eigene Versionsprüfung, nicht erst die Selbstkontrolle');
  noDatenkernContent({error:body.error.replace(/Version/g,'')},'503');
  assert.equal((await call(app,'/healthz')).status,200,'Panel läuft');
  assert.equal((await call(app,'/api/team',{cookie:owner})).status,200,'andere Betreiber-Routen laufen');
  assert.deepEqual(dkObjects(env),before.objects,'Schema unverändert');
  assert.equal(count(env,'dk_change_log'),before.log,'nichts geschrieben');
  assert.deepEqual(version(env),before.version,'Version nicht zurückgesetzt');
  assert.equal((await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body:{expectedRevision:0,note:null,bestaetigt:[]}})).status,503);
  assert.equal(count(env,'dk_releases'),0);
});

test('T1.12 Selbstkontrolle: fehlender Datenkern-Trigger nach dem Start, Route 503 mit klarer Meldung',async t=>{
  for(const broken of ['DROP TRIGGER dk_media_update_guard','DROP TRIGGER dk_change_log_guard','DROP VIEW dk_trash','DROP INDEX dk_media_sha256']){
    const db=new PanelDatabase(':memory:');t.after(()=>db.close());
    await createApplication(makeEnv({flag:'true',db}));
    db.sql.exec(broken);
    const env=makeEnv({flag:'true',db});
    const app=await createApplication(env);
    const owner=login(env,'owner@example.invalid');
    const response=await call(app,'/api/datenkern/live',{cookie:owner});
    assert.equal(response.status,503,broken);
    const body=await json(response);
    assert.match(body.error,/Selbstkontrolle/,broken);
    assert.match(body.error,new RegExp(broken.split(' ').pop()),broken+': Meldung nennt das fehlende Objekt');
    assert.equal((await call(app,'/healthz')).status,200);
    assert.ok(!dkObjects(env).some(item=>item.name===broken.split(' ').pop()),'kein stilles Reparieren');
  }
});

test('T1.13 Fehler im Datenkern-Start: Panel startet trotzdem, nur der Datenkern ist aus (503)',async t=>{
  const warnings=[];t.mock.method(console,'warn',(...args)=>warnings.push(args.join(' ')));
  const env=makeEnv({flag:'true'});t.after(()=>env.DB.close());
  env.DB.sql.exec('CREATE TABLE dk_media(id TEXT PRIMARY KEY)');
  const app=await createApplication(env);
  const owner=login(env,'owner@example.invalid');
  assert.equal((await call(app,'/healthz')).status,200);
  assert.equal((await call(app,'/api/team',{cookie:owner})).status,200,'Panel läuft');
  const response=await call(app,'/api/datenkern/live',{cookie:owner});
  assert.equal(response.status,503);
  assert.match((await json(response)).error,/Datenkern/);
  assert.deepEqual(dkObjects(env).map(item=>item.name),['dk_media'],'nichts halb angelegt (eine Transaktion)');
  assert.ok(warnings.some(line=>line.includes('"component":"datenkern"')&&line.includes('incompatible_tables')&&line.includes('dk_media')),'Start-Fehler wird mit Tabellenname gemeldet');
  assert.ok(!warnings.join('\n').includes(owner.split('=')[1]),'keine Sitzung im Protokoll');
});

test('Codex #123: vorhandene dk_-Tabelle mit anderem Aufbau → klare Meldung, keine Version, nach dem Aufräumen startet der Datenkern',async t=>{
  t.mock.method(console,'warn',()=>{});
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  const ref=await reference();
  // Alle Spalten sind da, nur die Prüfregeln fehlen. Vorher: Version wurde geschrieben, danach scheiterte die Selbstkontrolle bei jedem Start.
  db.sql.exec('CREATE TABLE dk_faq('+ref.columns.dk_faq.map(column=>column.name+' '+column.type+(column.pk?' PRIMARY KEY':'')).join(',')+')');
  const first=makeEnv({flag:'true',db});
  await createApplication(first);
  assert.equal(first.datenkernStatus.state,'fehler');
  assert.match(first.datenkernStatus.reason,/Tabelle dk_faq/);
  assert.match(first.datenkernStatus.reason,/nichts geändert/i);
  assert.deepEqual(dkObjects(first).map(item=>item.name),['dk_faq'],'nichts angelegt, keine Version geschrieben');
  db.sql.exec('ALTER TABLE dk_faq RENAME TO alt_faq');
  const second=makeEnv({flag:'true',db});
  await createApplication(second);
  assert.equal(second.datenkernStatus.state,'an','nach dem Aufräumen startet der Datenkern normal');
  assert.deepEqual(version(second).map(row=>row.version),[VERSION]);
});

test('T1.14 Rückweg: Schalter aus und Neustart, Route 404, Daten bleiben; wieder an, alles wie vorher',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  const on=makeEnv({flag:'true',db});
  let app=await createApplication(on);
  let owner=login(on,'owner@example.invalid');
  const check=await json(await call(app,'/api/datenkern/freigabe-pruefung',{cookie:owner}));
  assert.equal((await call(app,'/api/datenkern/veroeffentlichen',{cookie:owner,body:{expectedRevision:0,pruefsumme:check.pruefsumme,note:'Vor dem Abschalten',bestaetigt:check.abweichungen.map(item=>item.code)}})).status,201);
  const snapshot=()=>({objects:dkObjects(on),log:count(on,'dk_change_log'),releases:db.sql.prepare('SELECT * FROM dk_releases').all(),version:version(on)});
  const before=snapshot();
  for(const flag of ['false','0']){
    const off=makeEnv({flag,db});
    app=await createApplication(off);owner=login(off,'owner@example.invalid');
    assert.equal((await call(app,'/api/datenkern/live',{cookie:owner})).status,404,'aus: '+String(flag));
    assert.equal((await call(app,'/healthz')).status,200);
    assert.deepEqual(snapshot(),before,'aus: Tabellen und Daten bleiben unverändert (nichts gelöscht)');
  }
  const again=makeEnv({flag:'true',db});
  app=await createApplication(again);owner=login(again,'owner@example.invalid');
  assert.deepEqual(snapshot(),before,'wieder an: keine doppelten Startwerte, gleiche Version');
  const releases=await json(await call(app,'/api/datenkern/freigaben',{cookie:owner}));
  assert.ok(JSON.stringify(releases).includes('Vor dem Abschalten'),'Freigabe von vorher sichtbar');
});

test('2E-1 Gleichzeitiger Start (Panel und Wartungsdienst): frisch und Altstand enden gleich',async t=>{
  const {applyDatenkernMigrations,DATENKERN_SCHEMA_VERSION}=await import('../src/datenkern-migration.mjs');
  assert.equal(DATENKERN_SCHEMA_VERSION,VERSION);
  const ref=await reference();
  for(const altstand of [false,true]){
    const dir=mkdtempSync(join(tmpdir(),'wg-datenkern-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=join(dir,'panel.sqlite');
    if(altstand){const seed=new PanelDatabase(file);for(const statement of ALTSTAND.statements)seed.sql.exec(statement);seed.close();}
    const first=new PanelDatabase(file),second=new PanelDatabase(file);
    t.after(()=>{first.close();second.close();});
    const results=await Promise.allSettled([applyDatenkernMigrations(first,{now:'2026-12-21T12:00:00.000Z'}),applyDatenkernMigrations(second,{now:'2026-12-21T12:00:00.000Z'})]);
    assert.deepEqual(results.map(result=>result.status),['fulfilled','fulfilled'],String(altstand)+' '+results.map(result=>result.reason?.message).join(' | '));
    const env={DB:first};
    assert.deepEqual(version(env).map(row=>row.version),[VERSION]);
    assert.deepEqual(dkObjects(env).filter(item=>item.type!=='table').map(item=>[item.name,item.sql]),ref.objects.filter(item=>item.type!=='table').map(item=>[item.name,item.sql]));
  }
});

test('2E-1 Quelltext: application.mjs lädt nur den Schalter; der Schalter lädt den Datenkern erst nach seiner Prüfung',()=>{
  const application=readFileSync('server/application.mjs','utf8'),schalter=readFileSync('server/datenkern-schalter.mjs','utf8');
  const imports=[...application.matchAll(/^import .* from '([^']+)';$/gm)].map(match=>match[1]).filter(path=>/datenkern|mediathek/.test(path));
  assert.deepEqual(imports,['./datenkern-schalter.mjs']);
  assert.ok(!/^import /m.test(schalter),'keine statischen Importe im Schalter (dunkel = nichts geladen)');
  assert.match(schalter,/if\(!datenkernEnabled\(env\)\)return Object\.freeze\(\{state:'aus'\}\);/);
  // Ab 2E-4: Die Oberfläche ist eine Browser-Datei. Der Schalter nennt sie nur in seiner Sperre (Pfadliste), lädt sie nie.
  assert.ok(!application.includes('datenkern-ui'),'application.mjs kennt die Oberfläche nicht');
  assert.ok(!/import\([^)]*datenkern-ui/.test(schalter),'der Server lädt die Oberfläche nie');
  assert.deepEqual(readFileSync('scripts/build.mjs','utf8').split('\n').filter(line=>line.includes('datenkern')),
    ["copyFileSync('src/datenkern-ui.mjs','dist/client/datenkern-ui.mjs');","copyFileSync('src/datenkern-ui.css','dist/client/datenkern-ui.css');"],'nur Browser-Dateien, nicht im Server-Bündel');
});
