// Etappe 2E-4: Oberfläche „Webseite & Preise“ als eigene Seite /webseite-preise ausliefern (nur Betreiber, Schalter an).
// Testspezifikation: docs/panel-zentrale/2026-12-21-etappe-2e-testspezifikation.md (T4.1–T4.3, T4.5; Gegenproben G19–G21).
// Die Seite und ihre drei Dateien laufen durch dieselbe Sperre: Schalter aus → 404, Kunde → 404, ohne Anmeldung die übliche
// Anmeldung. Der Browser-Teil (T4.4, T4.5 im Bild) liegt in browser-tests/datenkern-ui.test.mjs und läuft nur in der CI.
// Synthetische Testdaten, keine Kundendaten, kein Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {applyDatenkernMigrations} from '../src/datenkern-migration.mjs';
import {handleDatenkernApi} from '../server/datenkern-api.mjs';
import {ownerAuth,teamAuth,mcpAuth,kiAssistantAuth,DATENKERN_STAFF_GRANT,DATENKERN_MCP_SCOPE,WORKSHOP_GRANT} from '../server/datenkern-rechte.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid',customer='kunde@example.invalid';
const PAGE='/webseite-preise';
/** Alles, was zur Seite gehört. Jede Datei geht durch dieselbe Sperre wie die Seite. */
const FILES=[PAGE,'/webseite-preise.html','/webseite-preise.js','/datenkern-ui.mjs','/datenkern-ui.css'];
/** Erkennungszeichen von Datenkern-Inhalt: UI-Code, Stile, Seitentitel, Gate-Text. */
const MARKERS=['mountDatenkernUi','dk-ui','Webseite &amp; Preise','Webseite & Preise','webseite-preise','datenkern','V10','149'];

function makeEnv({flag}={}){
  return {PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,7).toString('base64'),DB:new PanelDatabase(':memory:'),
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
function call(app,path,{cookie,method='GET'}={}){
  return app.fetch(new Request(origin+path,{method,redirect:'manual',headers:{...(cookie?{cookie}:{}),...(method==='GET'||method==='HEAD'?{}:{origin})}}));
}
/** @param {Response} response @param {string} label */
async function noDatenkernContent(response,label){
  const text=await response.text();
  for(const marker of MARKERS)assert.ok(!text.includes(marker),`${label}: kein Datenkern-Inhalt (${marker})`);
}

test('T4.1 Build: Modul, Stile, Startskript und Seite liegen in dist/client, das Server-Bündel bleibt ohne Datenkern',()=>{
  for(const [source,built] of [['src/datenkern-ui.mjs','datenkern-ui.mjs'],['src/datenkern-ui.css','datenkern-ui.css'],
    ['public/webseite-preise.js','webseite-preise.js'],['public/webseite-preise.html','webseite-preise.html']]){
    assert.ok(existsSync('dist/client/'+built),built+' ist gebaut');
    assert.equal(readFileSync('dist/client/'+built,'utf8'),readFileSync(source,'utf8'),built+' ist unverändert kopiert');
  }
  const server=readFileSync('dist/server/index.js','utf8');
  assert.equal(server.split('dk_').length-1,0,'0 × dk_ im Server-Bündel');
  assert.equal(server.split('datenkern').length-1,0,'0 × datenkern im Server-Bündel');
});

test('T4.2 Betreiber, Schalter an: Seite 200, nur Modul-Skript, kein Inline-Skript, kein Inline-Stil (CSP)',async t=>{
  const {app,owner}=await start(t,{flag:'true'});
  for(const path of [PAGE,'/webseite-preise.html']){
    const response=await call(app,path,{cookie:owner});
    assert.equal(response.status,200,path);
    assert.match(response.headers.get('content-type'),/^text\/html/);
    const policy=response.headers.get('content-security-policy');
    assert.match(policy,/script-src 'self'(;|$)/);assert.match(policy,/style-src 'self'(;|$)/);
    assert.ok(!policy.includes('unsafe-inline'),'CSP ohne unsafe-inline');
    const html=await response.text();
    assert.equal(html,readFileSync('public/webseite-preise.html','utf8'));
    const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length>0);
    for(const [,attributes,body] of scripts){
      assert.match(attributes,/\bsrc="\/[a-z0-9-]+\.(js|mjs)"/,'jedes Skript ist eine Datei: '+attributes);
      assert.equal(body.trim(),'','kein Inline-Skript');
    }
    assert.match(html,/<script type="module" src="\/webseite-preise\.js"><\/script>/,'Startskript als Modul');
    assert.match(html,/<link rel="stylesheet" href="\/datenkern-ui\.css">/,'Stile des Bereichs');
    assert.ok(!/<style\b/i.test(html),'kein <style>');
    assert.ok(!/\sstyle\s*=/i.test(html),'kein style-Attribut');
    assert.ok(!/\son[a-z]+\s*=/i.test(html),'keine Inline-Ereignisse (onclick …)');
    assert.ok(!/javascript:/i.test(html),'keine javascript:-Verweise');
    assert.match(html,/<meta name="robots" content="noindex,nofollow">/);
  }
  for(const [path,type] of [['/webseite-preise.js','text/javascript'],['/datenkern-ui.mjs','text/javascript'],['/datenkern-ui.css','text/css']]){
    const response=await call(app,path,{cookie:owner});
    assert.equal(response.status,200,path);
    assert.ok(response.headers.get('content-type').startsWith(type),path);
    assert.equal(response.headers.get('cache-control'),'no-store','nach dem Abschalten bleibt nichts im Browser-Speicher: '+path);
  }
  const role=await call(app,'/api/datenkern/rolle',{cookie:owner});
  assert.equal(role.status,200);
  assert.deepEqual(await role.json(),{rolle:'betreiber'},'Rolle kommt vom Server (nur Anzeige, D43)');
  const post=await call(app,PAGE,{cookie:owner,method:'POST'});
  // 2E-5K (D133): nur GET, auch HEAD gibt 405 (vorher „GET, HEAD“). Belegt in tests/datenkern-haertung-5k.test.mjs.
  assert.equal(post.status,405);assert.equal(post.headers.get('allow'),'GET');
});

test('T4.2 Startskript: holt die Rolle vom Server und bindet mountDatenkernUi ein, ohne Inline-Stil',()=>{
  const source=readFileSync('public/webseite-preise.js','utf8');
  assert.match(source,/from '\/datenkern-ui\.mjs'/);
  assert.match(source,/createDatenkernClient\(/);assert.match(source,/mountDatenkernUi\(/);
  assert.match(source,/\.get\('\/rolle'\)/,'Rolle vom Server');
  assert.ok(!/localStorage|sessionStorage|location\.(search|hash)|URLSearchParams/.test(source),'Rolle nie aus Browser-Speicher oder Adresse');
  assert.ok(!/\.style\b|setAttribute\('style'|cssText/.test(source),'kein Inline-Stil (CSP style-src self)');
  assert.ok(!/\beval\(|new Function|innerHTML/.test(source),'kein eval, kein innerHTML im Startskript');
});

test('T4.2 Rolle für die Anzeige: genau die Art der Anmeldung, nie aus der Anfrage',async t=>{
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  await applyDatenkernMigrations(db,{now:'2026-12-21T01:00:00.000Z'});
  const ask=async(auth,query='')=>{const response=await handleDatenkernApi(new Request(origin+'/api/datenkern/rolle'+query),{db,auth,origin});return {status:response.status,body:await response.json()};};
  assert.deepEqual(await ask(ownerAuth()),{status:200,body:{rolle:'betreiber'}});
  assert.deepEqual(await ask(teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]})),{status:200,body:{rolle:'mitarbeiter'}});
  assert.deepEqual(await ask(mcpAuth({id:'g1',scope:DATENKERN_MCP_SCOPE})),{status:200,body:{rolle:'ki'}});
  assert.deepEqual(await ask(kiAssistantAuth()),{status:200,body:{rolle:'ki'}});
  assert.equal((await ask(teamAuth({id:'m2',enabled:true,permissions:[]}))).status,403,'ohne Recht keine Rolle');
  assert.equal((await ask(teamAuth({id:'m3',enabled:true,permissions:[DATENKERN_STAFF_GRANT,WORKSHOP_GRANT]}))).status,403,'Werkstattzugang ohne Datenkern');
  assert.equal((await ask(teamAuth({id:'m4',enabled:false,permissions:[DATENKERN_STAFF_GRANT]}))).status,403,'deaktiviert');
  assert.equal((await ask(teamAuth({id:'m1',enabled:true,permissions:[DATENKERN_STAFF_GRANT]}),'?rolle=betreiber')).status,400,'Rollenangabe in der Abfrage wird abgelehnt');
  assert.equal((await ask({via:'owner_session'})).status,401,'selbst gebaute Anmeldung zählt nicht');
});

test('T4.3 Schalter aus: Seite und Dateien 404 ohne Datenkern-Inhalt, auch für den Betreiber',async t=>{
  for(const flag of ['false','','TRUE','1']){
    const {app,owner,customer}=await start(t,{flag});
    for(const path of FILES)for(const cookie of [owner,customer]){
      const response=await call(app,path,{cookie});
      assert.equal(response.status,404,`${flag} ${path}`);
      await noDatenkernContent(response,`${flag} ${path}`);
    }
    assert.equal((await call(app,'/api/datenkern/rolle',{cookie:owner})).status,404);
  }
});

test('T4.3 Kunde: Seite und Dateien 404 ohne Datenkern-Inhalt; ohne Anmeldung die übliche Anmeldung',async t=>{
  const {app,customer}=await start(t,{flag:'true'});
  for(const path of FILES){
    const response=await call(app,path,{cookie:customer});
    assert.equal(response.status,404,'Kunde '+path);
    await noDatenkernContent(response,'Kunde '+path);
    const anonymous=await call(app,path);
    assert.equal(anonymous.status,303,'ohne Anmeldung '+path);
    assert.equal(new URL(anonymous.headers.get('location')).pathname,'/auth/login','übliche Anmeldung');
    await noDatenkernContent(anonymous,'ohne Anmeldung '+path);
    const head=await call(app,path,{method:'HEAD'});
    assert.equal(head.status,401,'HEAD ohne Anmeldung '+path);
  }
  const role=await call(app,'/api/datenkern/rolle',{cookie:customer});
  assert.equal(role.status,403);await noDatenkernContent(role,'Kunde Rolle');
});

test('T4.3 Datenkern im Fehlerzustand: Seite lädt, die Daten-Schnittstelle meldet 503 mit Grund',async t=>{
  const {env,app,owner}=await start(t,{flag:'true'});
  env.datenkernStatus=Object.freeze({state:'fehler',reason:'Selbstkontrolle: Testgrund.'});
  assert.equal((await call(app,PAGE,{cookie:owner})).status,200,'Lars sieht die Seite und dort den Grund');
  const role=await call(app,'/api/datenkern/rolle',{cookie:owner});
  assert.equal(role.status,503);assert.match((await role.json()).error,/Testgrund/);
});

// 2E-6 (Lars-Freigabe 21.12.2026): Der Menüpunkt in public/app.js ist jetzt gewollt (T6.1/T6.2 in tests/datenkern-menue.test.mjs).
// Startseite, Service Worker und Manifeste bleiben ohne Verweis; app.js nennt nur den einen Verweis und lädt nichts vom Datenkern.
test('T4.5 → 2E-6 Startseite, Service Worker, Manifeste ohne Verweis; app.js nur mit dem einen Verweis hinter dem Schalter',()=>{
  const app=readFileSync('public/app.js','utf8');
  assert.equal(app.split('href="/webseite-preise"').length-1,1,'app.js: genau ein Verweis auf die Seite');
  assert.equal(app.split('Pakete &amp; Texte').length-1,1,'app.js: genau eine Beschriftung');
  assert.match(app,/state\.datenkern===true/,'app.js: nur wenn der Server den Bereich meldet');
  for(const word of ['datenkern-ui','/api/datenkern','/api/team-work/datenkern','webseite-preise.js'])assert.ok(!app.includes(word),`app.js: ${word}`);
  for(const file of ['public/index.html','public/sw.js','public/manifest.webmanifest','public/panel.webmanifest']){
    const source=readFileSync(file,'utf8');
    for(const word of ['webseite-preise','datenkern','Webseite & Preise','Webseite &amp; Preise'])assert.ok(!source.includes(word),`${file}: ${word}`);
  }
  const page=readFileSync('public/webseite-preise.html','utf8');
  assert.ok(!page.includes('/app.js'),'die eigene Seite lädt nicht das Panel-Menü');
  // Lars, 25.12.2026: mobil steht die Navigation unten, auch auf den eigenen Seiten. Es sind einfache Verweise, keine Panel-Logik.
  assert.ok(!page.includes('mobile-dock'),'nicht die Leiste des Panels');
  assert.match(page,/<nav class="dk-leiste"/);
});
