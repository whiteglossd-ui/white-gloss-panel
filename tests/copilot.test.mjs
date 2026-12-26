// Copilot: Projekte, Rechte, Router-Konfiguration, Budgets, Koordinator, Aufträge mit Freigabe, n8n-Takt, Claude Code und Ausfälle.
// Alles im Prozess, mit nachgebauten Modellen, nachgebautem n8n und nachgebautem Claude. Keine echten Schlüssel, keine Kosten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from './ki-zentrale-hilfe.mjs';
import {setting} from '../src/worker.mjs';
import {setzeSchalter} from '../server/ki-zentrale-speicher.mjs';
import {signiere} from '../server/ki-zentrale-n8n.mjs';
import {ANBIETER,frage,gleicheRouterAb,routerKonfig,START_MODELLE,START_ROLLEN} from '../server/copilot-router.mjs';
import {copilotSchema,projekt} from '../server/copilot-speicher.mjs';
import {claudeText,fuehreSchritt,leseJson} from '../server/copilot-ablauf.mjs';

const OR='sk-or-testschluessel-0123456789',CLAUDE='https://api.anthropic.com/v1/claude_code/routines/trig_test123/fire',TOKEN='sk-ant-oat01-testschluessel-0123456789',SECRET='n8n-geheimnis-0123456789abcdef0123456789',SHA='a'.repeat(40);
/** Antwortet wie der Router. `antworten` ist eine Liste von Texten oder Fehlerzahlen. */
function router(antworten,{modell=null}={}){
  const rufe=[];return {rufe,adapter:async(url,o={})=>{
    if(url.endsWith('/health'))return new Response('{}');
    const body=JSON.parse(o.body);rufe.push({body,auth:o.headers.Authorization});const next=antworten.shift();
    if(next===undefined)throw Error('Router aus');if(typeof next==='number')return Response.json({error:'x'},{status:next});
    const [provider,...rest]=(modell??body.model).split('/');return Response.json({choices:[{message:{content:typeof next==='string'?next:JSON.stringify(next)}}],usage:{prompt_tokens:1000,completion_tokens:500},extra_fields:{routing_info:{provider,model:rest.join('/')}}});
  }};
}
/** Der kurze Weg in n8n fragt hier dasselbe nachgebaute Modell wie der eigene Router. Den echten Workflow-Code prüft copilot-weg.test.mjs. */
async function kurzerWeg(f,brief){
  const d=JSON.parse(brief.daten);let r=null,wert=null;
  try{r=await f.env.KI_ROUTER_ADAPTER('kurz',{headers:{},body:JSON.stringify({model:'openrouter/'+d.modelle[0],messages:d.nachrichten})});wert=await r.json();}catch{/* Modell antwortet nicht */}
  const gut=r?.status===200;return {status:200,text:JSON.stringify({ok:true,id:brief.id,status:r?.status??0,modell:gut?d.modelle[0]:'',text:gut?wert.choices[0].message.content:'',ein:gut?1000:0,aus:gut?500:0,kosten:null})};
}
async function mitN8n(f,adapter=async(_url,{text})=>({status:200,text:JSON.stringify({ok:true,id:JSON.parse(text).id})})){
  const rufe=[];f.env.N8N_ADAPTER=async(url,o)=>{const brief=JSON.parse(o.text);if(brief.art==='copilot.frage')return kurzerWeg(f,brief);rufe.push({url,...brief});return adapter(url,o);};
  await f.ok(await f.post('/api/ki-zentrale/n8n/speichern',f.owner,{adresse:'https://n8n.example.invalid',webhook:'https://n8n.example.invalid/webhook/white-gloss-panel',geheimnis:SECRET}));
  await f.env.DB.prepare("INSERT INTO kz_einstellungen(schluessel,wert,geaendert_am) VALUES('n8n-test',?,'') ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert").bind(JSON.stringify({id:'x',hin:true,zurueck:true})).run();
  await f.ok(await f.post('/api/ki-zentrale/n8n/automatik',f.owner,{an:true}));return rufe;
}
const takt=async(f,auftrag,runde,github)=>{
  const brief={v:1,id:'lauf-'+auftrag+':auftrag_schritt:'+runde,zeit:Date.now(),art:'auftrag_schritt',daten:JSON.stringify({auftrag,...(github?{github}:{})})};
  const r=await f.app.fetch(new Request(f.origin+'/api/n8n/eingang',{method:'POST',headers:{'Content-Type':'application/json','x-wg-signatur':signiere(SECRET,'n8n',brief)},body:JSON.stringify(brief)})),wert=await f.ok(r);return wert.doppelt?wert:JSON.parse(wert.ergebnis);
};
const stand=async(f,id='')=>f.ok(await f.get('/api/copilot/stand?projekt='+id,f.owner)),letzte=s=>s.verlauf.at(-1);
const auftragVon=(f,schritte,titel='Text schreiben')=>router([{aktion:'auftrag',text:'Ich habe das geplant.',titel,ziel:'Ein kurzer Text',schritte}]);

test('Nur Lars: Seite, Skript und Schnittstelle sind für alle anderen zu',async t=>{
  const f=await fixture(t);
  for(const path of ['/copilot','/copilot.js','/copilot-rahmen.js','/copilot.css','/copilot.html']){
    assert.equal((await f.get(path,f.owner)).status,200,path);assert.equal((await f.get(path,f.customer)).status,404,path);assert.notEqual((await f.get(path)).status,200,path);
  }
  assert.equal((await f.get('/api/copilot/stand')).status,401);assert.equal((await f.get('/api/copilot/stand',f.customer)).status,403);
  assert.equal((await f.post('/api/copilot/sprechen',f.customer,{projekt:'white-gloss',text:'Hallo'})).status,403);
  assert.equal((await f.post('/api/copilot/anweisung',f.owner,{text:'x'},{origin:'https://boese.example.invalid'})).status,403);
  assert.equal((await f.post('/api/copilot/unbekannt',f.owner,{})).status,404);
});

test('Projekte: White-Gloss ist angelegt, neue Projekte sind getrennt, nichts wird gelöscht',async t=>{
  const f=await fixture(t),start=await stand(f);assert.equal(start.projekt.id,'white-gloss');assert.deepEqual(start.projekt.repos,['whiteglossd-ui/glanz-buchung-meister','whiteglossd-ui/white-gloss-panel']);
  const neu=await f.ok(await f.post('/api/copilot/projekt/anlegen',f.owner,{name:'Müllers Shop',beschreibung:'',repos:'https://github.com/firma/shop.git\nfirma/app',regeln:'Nur Deutsch',werkzeuge:['claude'],budgetCent:300}));
  assert.equal(neu.projekt.id,'muellers-shop');assert.deepEqual(neu.projekt.repos,['firma/shop','firma/app']);
  await f.ok(await f.post('/api/copilot/gedaechtnis/merken',f.owner,{projekt:'muellers-shop',text:'Shop ist blau'}));
  assert.equal((await stand(f,'muellers-shop')).gedaechtnis.length,1);assert.equal((await stand(f,'white-gloss')).gedaechtnis.length,0);
  const p=neu.projekt,basis={id:p.id,name:p.name,beschreibung:'',repos:p.repos,regeln:'neu',werkzeuge:['claude'],budgetCent:300};
  await f.ok(await f.post('/api/copilot/projekt/speichern',f.owner,{...basis,version:p.version}));
  assert.equal((await f.post('/api/copilot/projekt/speichern',f.owner,{...basis,version:p.version})).status,409,'alter Stand überschreibt nichts');
  for(const kaputt of [{repos:'kein repo'},{werkzeuge:['loeschen']},{budgetCent:-1},{budgetCent:1.5},{name:''}])assert.equal((await f.post('/api/copilot/projekt/anlegen',f.owner,{name:'x',repos:'',werkzeuge:[],budgetCent:1,...kaputt})).status,400,JSON.stringify(kaputt));
  const danach=await f.ok(await f.post('/api/copilot/projekt/archiv',f.owner,{projekt:p.id,version:p.version+1}));assert.equal(danach.projekt.id,'white-gloss');
  assert.equal((await f.post('/api/copilot/projekt/archiv',f.owner,{projekt:'white-gloss',version:1})).status,409,'das letzte Projekt bleibt');
  assert.throws(()=>f.env.DB.sql.prepare('DELETE FROM cp_projekte').run(),/nicht gelöscht/);
});

test('Router-Konfiguration: Schlüssel je Projekt und Bereich, gesperrt ohne Anbieter, keine Inhalte in Protokollen',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'ki-router-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const f=await fixture(t);f.env.KI_ROUTER_DIR=join(dir,'ki-router');f.env.KI_ROUTER_ADAPTER=router([]).adapter;await gleicheRouterAb(f.env);
  const lies=()=>JSON.parse(readFileSync(join(dir,'ki-router','config.json'),'utf8'));
  assert.deepEqual(lies().providers,{});assert.deepEqual(lies().governance.virtual_keys,[],'ohne Anbieter gibt es keinen Zugang');
  const e=await f.ok(await f.post('/api/copilot/anbieter',f.owner,{anbieter:'openrouter',schluessel:OR}));
  assert.ok(!JSON.stringify(e).includes(OR));assert.ok(!JSON.stringify(f.env.DB.sql.prepare('SELECT * FROM cp_einstellungen').all()).includes(OR),'nur verschlüsselt gespeichert');
  const k=lies();assert.deepEqual(Object.keys(k.providers),['openrouter']);
  assert.deepEqual(k.governance.virtual_keys.map(v=>v.id),['white-gloss.copilot','white-gloss.berichte','white-gloss.programmierung','white-gloss.foto'],'Kundendaten bleiben ohne EUrouter zu');
  assert.equal(new Set(k.governance.virtual_keys.map(v=>v.value)).size,4);assert.ok(k.governance.budgets.every(b=>b.max_limit>0&&b.reset_duration==='1M'));
  assert.equal(k.client.disable_content_logging,true);assert.equal(k.client.enforce_auth_on_inference,true);assert.equal(k.governance.auth_config.is_enabled,true);
  assert.ok(k.providers.openrouter.network_config.keep_alive_timeout_in_seconds<=3);assert.equal(statSync(join(dir,'ki-router','config.json')).mode&0o777,0o644);
  const vorher=k.governance.virtual_keys[0].value;await f.ok(await f.post('/api/copilot/router/schluessel',f.owner,{}));assert.notEqual(lies().governance.virtual_keys[0].value,vorher);assert.equal(lies().encryption_key,k.encryption_key);
  assert.equal((await gleicheRouterAb(f.env)).geschrieben,false,'gleicher Stand startet den Router nicht neu');
  await f.ok(await f.post('/api/copilot/anbieter',f.owner,{anbieter:'openrouter',schluessel:''}));assert.deepEqual(lies().providers,{});
});

test('Kundendaten: nur EU-Anbieter, auch wenn jemand die Rolle umstellen will',async t=>{
  const f=await fixture(t);
  assert.ok(Object.values(ANBIETER).every(a=>!/\/v1\/?$/.test(a.adresse)),'der Router hängt /v1 selbst an');
  assert.ok(START_ROLLEN.kunde.every(id=>ANBIETER[id.split('/')[0]].eu));
  assert.equal((await f.post('/api/copilot/rolle',f.owner,{rolle:'kunde',liste:['openrouter/mistralai/mistral-small-2603']})).status,400);
  await f.env.DB.prepare("INSERT INTO cp_einstellungen VALUES('rollen',?,'')").bind(JSON.stringify({kunde:['openrouter/anthropic/claude-haiku-5.5']})).run();
  await assert.rejects(frage(f.env,await projekt(f.env,'white-gloss'),'kunde',[]),/EU-Anbieter/);
  const k=routerKonfig({geheim:{haupt:'h',krypt:'k'},anbieter:{openrouter:'a',eurouter:'b'},rollen:START_ROLLEN,modelle:START_MODELLE,projekte:[{id:'p',status:'aktiv',budgetCent:100}],grenzen:{copilot:500,berichte:200,programmierung:300,foto:200,kunde:500}});
  const kunde=k.governance.virtual_keys.find(v=>v.id==='p.kunde');assert.deepEqual(kunde.provider_configs.map(c=>c.provider),['eurouter']);
  assert.ok(k.governance.budgets.every(b=>b.max_limit<=1),'das Projektbudget deckelt jeden Bereich');
});

test('Feste Befehle gehen ohne KI und bei ausgefallenem Router',async t=>{
  const f=await fixture(t),r=router([]);f.env.KI_ROUTER_ADAPTER=r.adapter;f.env.WEB_ADAPTER=async()=>({status:503,text:''});
  for(const [text,muster] of [['Was ist offen?',/0 neue Anfragen/],['Webseite prüfen',/bitte ansehen/],['Kosten zeigen',/0,00 \$ von 10,00 \$/]]){
    const s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text}));assert.match(letzte(s).text,muster);assert.equal(letzte(s).daten.ohneKi,true);
  }
  assert.equal(r.rufe.length,0);
  const aus=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Schreib mir etwas'}));
  assert.equal(letzte(aus).daten.fehler,true);assert.match(letzte(aus).text,/Router ist nicht erreichbar/);assert.equal(aus.auftraege.length,0);
});

test('Koordinator: Regeln und Gedächtnis gehen mit, Personendaten nicht, Merksätze brauchen dein Ja',async t=>{
  const f=await fixture(t),r=router([{aktion:'antwort',text:'Gemacht wird das so.',merken:'Texte immer kurz'},{aktion:'werkzeug',name:'offen'},{aktion:'antwort',text:'Nichts offen.'}]);f.env.KI_ROUTER_ADAPTER=r.adapter;
  await f.ok(await f.post('/api/copilot/anweisung',f.owner,{text:'Frag lieber nach'}));await f.ok(await f.post('/api/copilot/gedaechtnis/merken',f.owner,{projekt:'white-gloss',text:'Lars mag Listen'}));
  const s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Antworte erika@example.invalid, 0170 1234567, FDS AB 123'}));
  const gesendet=JSON.stringify(r.rufe[0].body);for(const muster of ['erika@','1234567','AB 123'])assert.ok(!gesendet.includes(muster),muster);
  for(const muster of ['Frag lieber nach','Lars mag Listen','Preise, Pakete, Adressen'])assert.ok(gesendet.includes(muster),muster);
  assert.ok(!s.verlauf[0].text.includes('erika@'));assert.equal(letzte(s).text,'Gemacht wird das so.');assert.ok(letzte(s).daten.dollar>0);
  const vorschlag=s.gedaechtnis.find(g=>g.text==='Texte immer kurz');assert.equal(vorschlag.status,'offen');
  const w=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Gibt es etwas Neues?'}));assert.equal(letzte(w).text,'Nichts offen.');
  assert.ok(!JSON.stringify(r.rufe[1].body).includes('Texte immer kurz'),'unbestätigt gilt nicht');assert.ok(JSON.stringify(r.rufe[2].body).includes('0 neue Anfragen'));
  assert.deepEqual(leseJson('```json\n{"a":1}\n```'),{a:1});assert.equal(leseJson('kein json'),null);
});

test('Budget: Bei 80 % kommt ein Hinweis, bei 100 % stoppt das Panel vor dem Router',async t=>{
  const f=await fixture(t),r=router(Array(5).fill('Antwort'));f.env.KI_ROUTER_ADAPTER=r.adapter;const p={...await projekt(f.env,'white-gloss'),budgetCent:1};
  await f.ok(await f.post('/api/copilot/rolle',f.owner,{rolle:'stark',liste:['openrouter/openai/gpt-6.2-sol']}));
  await frage(f.env,p,'stark',[{role:'user',content:'x'}]);// 1000 × 2 $ + 500 × 10 $ je Mio. = 0,7 Cent
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM kz_pruefliste WHERE titel LIKE 'KI-Budget%'").first()).n,0);
  await frage(f.env,p,'stark',[{role:'user',content:'x'}]);
  assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM kz_pruefliste WHERE titel LIKE 'KI-Budget%'").first()).n,1);
  await assert.rejects(frage(f.env,p,'stark',[{role:'user',content:'x'}]),/Monatsbudget für „White-Gloss“/);assert.equal(r.rufe.length,2);
  // Die Grenze je Bereich hält das Panel selbst, sonst gälte sie auf dem Weg über n8n nicht.
  await f.ok(await f.post('/api/copilot/grenzen',f.owner,{grenzen:{copilot:500,berichte:200,programmierung:1,foto:200,kunde:500}}));
  await assert.rejects(frage(f.env,await projekt(f.env,'white-gloss'),'stark',[{role:'user',content:'x'}]),/Monatsbudget für „Schwere Aufgaben“/);assert.equal(r.rufe.length,2);
  f.env.KI_ROUTER_ADAPTER=router([402]).adapter;await assert.rejects(frage(f.env,await projekt(f.env,'white-gloss'),'helfer',[]),/Router hat gestoppt/);
  f.env.KI_ROUTER_ADAPTER=router(['ok'],{modell:START_ROLLEN.helfer[1]}).adapter;assert.equal((await frage(f.env,await projekt(f.env,'white-gloss'),'helfer',[])).modell,START_MODELLE.find(m=>m.id===START_ROLLEN.helfer[1]).name,'die Reserve wird richtig abgerechnet');
});

test('Auftrag: startet erst nach Freigabe, n8n gibt den Takt, jede Kennung wirkt einmal',async t=>{
  const f=await fixture(t),rufe=await mitN8n(f),plan=auftragVon(f,[{wer:'helfer',titel:'Schreiben',anweisung:'Schreibe'},{wer:'pruefung',titel:'Prüfen',anweisung:'Prüfe'}]);f.env.KI_ROUTER_ADAPTER=plan.adapter;
  let s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Schreib einen Text'}));
  const a=s.auftraege[0];assert.equal(a.status,'vorschlag');assert.equal(a.kennung,'KI-1');assert.equal(s.freigaben.length,1);
  assert.deepEqual(await takt(f,a.id,0),{tun:'ende'},'ohne Freigabe läuft nichts');assert.equal(plan.rufe.length,1);
  f.env.KI_ROUTER_ADAPTER=router(['Der fertige Text.',{ok:true,urteil:'Passt.'}]).adapter;
  s=await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));assert.equal(s.auftraege[0].status,'laeuft');
  const ereignis=rufe.at(-1);assert.equal(ereignis.url,'https://n8n.example.invalid/webhook/ki-copilot');assert.equal(ereignis.art,'copilot.auftrag');assert.deepEqual(JSON.parse(ereignis.daten),{auftrag:a.id});
  assert.deepEqual(await takt(f,a.id,1),{tun:'weiter'});assert.equal((await takt(f,a.id,1)).doppelt,true);
  assert.deepEqual(await takt(f,a.id,2),{tun:'weiter'});assert.deepEqual(await takt(f,a.id,3),{tun:'ende'});
  s=await stand(f);assert.equal(s.auftraege[0].status,'fertig');assert.equal(s.auftraege[0].schritte[0].ergebnis,'Der fertige Text.');assert.match(letzte(s).text,/KI-1 .*ist fertig/);
});

test('Prüfer sagt nein: Auftrag stoppt mit Grund und gilt nicht als fertig; Ablehnen startet nichts',async t=>{
  const f=await fixture(t);await mitN8n(f);f.env.KI_ROUTER_ADAPTER=auftragVon(f,[{wer:'pruefung',titel:'Prüfen',anweisung:'Prüfe'}]).adapter;
  let s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Prüf das bitte'}));const a=s.auftraege[0];
  await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));f.env.KI_ROUTER_ADAPTER=router([{ok:false,urteil:'Preis fehlt.'}]).adapter;
  assert.deepEqual(await takt(f,a.id,1),{tun:'ende'});s=await stand(f);assert.equal(s.auftraege[0].status,'fehler');assert.match(s.auftraege[0].hinweis,/Preis fehlt/);
  assert.equal((await f.post('/api/copilot/freigabe',f.owner,{id:'gibtsnicht',ja:true})).status,404);
  f.env.KI_ROUTER_ADAPTER=auftragVon(f,[{wer:'helfer',titel:'Text',anweisung:'x'}]).adapter;s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Noch einer'}));
  const f2=s.freigaben[0];s=await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:f2.id,ja:false}));assert.equal(s.auftraege[0].status,'abgelehnt');assert.equal((await f.post('/api/copilot/freigabe',f.owner,{id:f2.id,ja:true})).status,409);
});

test('Claude Code: Auftrag hin, Pull Request beobachten, rote Prüfungen stoppen, veröffentlicht wird nur der freigegebene Stand',async t=>{
  const f=await fixture(t);await mitN8n(f);const gesendet=[];f.env.CLAUDE_ADAPTER=async(url,o)=>{gesendet.push({url,...o});return {status:200,text:JSON.stringify({claude_code_session_url:'https://claude.ai/code/session_test'})};};
  const repo='whiteglossd-ui/white-gloss-panel',auftrag={projekt:'white-gloss',repo,titel:'Knopf größer',text:'Mach den Knopf größer'};
  let s=await f.ok(await f.post('/api/copilot/auftrag/claude',f.owner,auftrag));const a=s.auftraege[0],start=s.freigaben[0].id;
  assert.equal((await f.post('/api/copilot/freigabe',f.owner,{id:start,ja:true})).status,409,'erst verbinden');
  assert.equal((await f.post('/api/copilot/projekt/claude',f.owner,{projekt:'white-gloss',adresse:'https://boese.example.invalid/fire',token:TOKEN})).status,400);
  s=await f.ok(await f.post('/api/copilot/projekt/claude',f.owner,{projekt:'white-gloss',adresse:CLAUDE,token:TOKEN}));assert.equal(s.projekt.claudeBereit,true);
  assert.ok(!JSON.stringify(s).includes(TOKEN));assert.ok(!JSON.stringify(f.env.DB.sql.prepare('SELECT * FROM cp_projekte').all()).includes(TOKEN));
  await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:start,ja:true}));
  assert.equal((await takt(f,a.id,1)).tun,'github');assert.equal(gesendet.length,1);assert.equal(gesendet[0].headers.Authorization,'Bearer '+TOKEN);assert.match(JSON.parse(gesendet[0].text).text,/\[KI-1\][\s\S]*nicht zusammen/);
  const pr={nr:7,url:'https://github.com/'+repo+'/pull/7',sha:SHA,titel:'[KI-1] Knopf größer',eigen:true,erstellt:new Date().toISOString(),pruefungen:'laeuft'};
  assert.equal((await takt(f,a.id,'alt',{...pr,pruefungen:'gruen',erstellt:'2026-01-01T00:00:00Z'})).tun,'github','alter Pull Request zählt nicht');
  assert.equal((await takt(f,a.id,2,{...pr,pruefungen:'gruen',eigen:false})).tun,'github','fremder Fork zählt nicht');
  assert.equal((await takt(f,a.id,3,{...pr,titel:'Etwas anderes'})).tun,'github');assert.equal((await takt(f,a.id,4,pr)).tun,'github');assert.equal((await stand(f)).freigaben.length,0);
  assert.equal((await takt(f,a.id,5,{...pr,pruefungen:'rot'})).tun,'ende');s=await stand(f);assert.equal(s.auftraege[0].status,'fehler');assert.match(s.auftraege[0].hinweis,/rot/);
  await f.ok(await f.post('/api/copilot/auftrag/weiter',f.owner,{id:a.id}));assert.equal((await takt(f,a.id,6,{...pr,pruefungen:'gruen'})).tun,'ende');assert.equal(gesendet.length,1,'Claude wird nicht doppelt gestartet');
  s=await stand(f);assert.equal(s.auftraege[0].status,'wartet');assert.equal(s.freigaben[0].art,'veroeffentlichen');
  await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));
  const anders='b'.repeat(40);assert.equal((await takt(f,a.id,7,{...pr,sha:anders,pruefungen:'gruen'})).tun,'ende','neuer Stand braucht neue Freigabe');
  s=await stand(f);await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));
  assert.deepEqual(await takt(f,a.id,8,{...pr,sha:anders,pruefungen:'gruen'}),{tun:'merge',repo,pr:7,sha:anders,kennung:'KI-1',sekunden:20});
  for(const runde of ['8b','8c','8d','8e'])assert.equal((await takt(f,a.id,runde,{...pr,sha:anders,pruefungen:'gruen'})).tun,'merge');
  assert.equal((await takt(f,a.id,'8f',{...pr,sha:anders,pruefungen:'gruen'})).tun,'ende','nach fünf Versuchen stoppt es mit Grund');assert.match((await stand(f)).auftraege[0].hinweis,/führt den Pull Request nicht zusammen/);await f.ok(await f.post('/api/copilot/auftrag/weiter',f.owner,{id:a.id}));
  assert.equal((await takt(f,a.id,9,{...pr,sha:anders,zusammengefuehrt:true})).tun,'weiter');assert.equal((await takt(f,a.id,10)).tun,'ende');assert.equal((await stand(f)).auftraege[0].status,'fertig');
  assert.equal((await f.post('/api/copilot/auftrag/claude',f.owner,{...auftrag,repo:'fremd/repo'})).status,409);
  assert.ok(!claudeText({regeln:''},{nr:1,ziel:'z'},{repo,anweisung:'x'}).includes('sk-'));
});

test('n8n fällt aus: Auftrag zeigt es, läuft von Hand weiter und hält die White-Gloss Automatik nicht auf',async t=>{
  const f=await fixture(t),rufe=await mitN8n(f,async(url,{text})=>url.endsWith('/ki-copilot')?{status:404,text:''}:{status:200,text:JSON.stringify({ok:true,id:JSON.parse(text).id})});
  f.env.KI_ROUTER_ADAPTER=auftragVon(f,[{wer:'helfer',titel:'Text',anweisung:'x'}]).adapter;let s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Bitte schreiben'}));const a=s.auftraege[0];
  s=await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));assert.match(s.auftraege[0].hinweis,/Workflow nicht gefunden.*Ohne n8n weiter/);
  f.env.DB.sql.prepare("INSERT INTO kz_n8n_ausgang(id,schluessel,typ,daten,erstellt_am) VALUES('zweites-ereignis','woche:x','woche.bericht','{}','2999')").run();f.env.DB.sql.prepare("UPDATE kz_n8n_ausgang SET naechster=0").run();
  const {sendeWarteschlange}=await import('../server/ki-zentrale-n8n.mjs');await sendeWarteschlange(f.env);assert.equal(rufe.at(-1).art,'woche.bericht');assert.equal(f.env.DB.sql.prepare("SELECT status FROM kz_n8n_ausgang WHERE id='zweites-ereignis'").get().status,'gesendet');
  f.env.KI_ROUTER_ADAPTER=router(['Text']).adapter;s=await f.ok(await f.post('/api/copilot/auftrag/weiter',f.owner,{id:a.id,ohneN8n:true}));assert.equal(s.auftraege[0].schritte[0].status,'fertig');
  s=await f.ok(await f.post('/api/copilot/auftrag/weiter',f.owner,{id:a.id,ohneN8n:true}));assert.equal(s.auftraege[0].status,'fertig');
});

test('Zwei Takte gleichzeitig führen einen Schritt nur einmal aus',async t=>{
  const f=await fixture(t);await mitN8n(f);f.env.KI_ROUTER_ADAPTER=auftragVon(f,[{wer:'helfer',titel:'Text',anweisung:'x'}]).adapter;
  const s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Bitte'})),id=s.auftraege[0].id;await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));
  const r=router(['Text','Text']);f.env.KI_ROUTER_ADAPTER=r.adapter;const [eins,zwei]=await Promise.all([fuehreSchritt(f.env,id),fuehreSchritt(f.env,id)]);
  assert.equal(eins.tun,'weiter');assert.equal(zwei.tun,'warten');assert.equal(r.rufe.length,1);
});

test('Seite: Open WebUI im Panel-Rahmen, nur diese Origin darf gerahmt werden',async t=>{
  const html=readFileSync(new URL('../public/copilot.html',import.meta.url),'utf8'),css=readFileSync(new URL('../public/copilot.css',import.meta.url),'utf8');
  assert.match(html,/<header class="wg-kopf">.*Zurück zum Panel.*<\/header>/s);const leiste=html.slice(html.indexOf('<nav class="dk-leiste"'));
  assert.deepEqual([...leiste.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/','/#calendar','/#orders','/#mailbox','/copilot']);assert.doesNotMatch(html,/style="|<script>/);
  assert.match(html,/<iframe[^>]+src="https:\/\/copilot\.white-gloss\.de\/\?model=white-gloss-copilot"[^>]+allow="microphone; clipboard-write; fullscreen"/);
  assert.match(html,/href="https:\/\/copilot\.white-gloss\.de\/\?model=white-gloss-copilot"[^>]+target="_blank"[^>]+rel="noopener noreferrer">Vollbild öffnen/);
  assert.match(html,/id="cp-status"[^>]*>Copilot wird geladen/);assert.match(html,/id="cp-hinweis" hidden/);
  for(const [,size] of css.matchAll(/font-size:(\d+)px/g))assert.ok(Number(size)>=14);assert.doesNotMatch(css,/background-clip:\s*text|box-shadow|blur\(/);
  const f=await fixture(t);f.env.ASSETS={fetch:async()=>new Response('<p>',{headers:{'content-type':'text/html'}})};
  for(const path of ['/copilot','/copilot.html']){
    const r=await f.get(path,f.owner);
    assert.match(r.headers.get('content-security-policy'),/frame-src https:\/\/copilot\.white-gloss\.de/);
    assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.match(r.headers.get('permissions-policy'),/microphone=\(self "https:\/\/copilot\.white-gloss\.de"\)/);
    assert.match(r.headers.get('permissions-policy'),/clipboard-write=\(self "https:\/\/copilot\.white-gloss\.de"\)/);
    assert.equal(r.headers.get('x-frame-options'),'DENY');
  }
  assert.doesNotMatch((await f.get('/',f.owner)).headers.get('content-security-policy'),/copilot\.white-gloss\.de/);
  assert.match((await f.get('/ki-zentrale',f.owner)).headers.get('permissions-policy'),/microphone=\(\)/);
  const login=await f.get('/copilot');assert.equal(login.status,303);assert.match(login.headers.get('location'),/returnTo=%2Fcopilot/);
});

test('Projektbeschreibung nennt die Branche, alte Startzeile wird ergänzt, eigener Text von Lars bleibt',async t=>{
  const f=await fixture(t),lies=async()=>(await projekt(f.env,'white-gloss')).beschreibung,setze=(wert,version)=>f.env.DB.prepare("UPDATE cp_projekte SET beschreibung=?,version=? WHERE id='white-gloss'").bind(wert,version).run();
  assert.match(await lies(),/Fahrzeugaufbereitung/);
  await setze('Webseite, Konfigurator und Panel',1);await copilotSchema(f.env);assert.match(await lies(),/Fahrzeugaufbereitung/);
  await setze('Webseite, Konfigurator und Panel',2);await copilotSchema(f.env);assert.equal(await lies(),'Webseite, Konfigurator und Panel');
});

test('Kunden-KI: EU-Weg ist aus, braucht Schlüssel und Bestätigung, fällt nie auf Google zurück',async t=>{
  const f=await fixture(t),hub='h'.repeat(40);await setting(f.env,'hubKey',await f.protect(hub));
  const web=daten=>f.app.fetch(new Request(f.origin+'/api/website/ki',{method:'POST',headers:{authorization:'Bearer '+hub,'Content-Type':'application/json'},body:JSON.stringify(daten)})),fragen=async frage=>(await (await web({art:'frage',frage,liste:[{id:'a',frage:'Was kostet Classic?'},{id:'b',frage:'Holt ihr mein Auto ab?'}]})).json()).id;
  let google=0;f.env.ASSISTANT_ADAPTERS={analyze:async()=>{google++;return {output:[{content:[{type:'output_text',text:'{"id":"a"}'}]}]};}};
  await f.ok(await f.post('/api/assistant/settings',f.owner,{apiKey:'test-schluessel-ohne-wert',model:'test',dataApproved:true}));await f.env.DB.prepare("UPDATE assistant_settings SET verified_at='2026-12-24',data_approved=1").run();await setzeSchalter(f.env,'externeKi',true);
  const r=router([{id:'b'},500]);f.env.KI_ROUTER_ADAPTER=r.adapter;
  assert.equal(await fragen('Preis?'),'a');assert.equal(google,1,'ohne Umstellung bleibt alles wie bisher');assert.equal(r.rufe.length,0);
  const um=(daten,wer=f.owner)=>f.post('/api/copilot/kundenweg',wer,daten),an={an:true,projekt:'white-gloss',bestaetigt:true};
  assert.equal((await um(an,f.customer)).status,403);assert.equal((await um(an)).status,409,'ohne EUrouter-Schlüssel');
  await f.ok(await f.post('/api/copilot/anbieter',f.owner,{anbieter:'openrouter',schluessel:OR}));assert.equal((await um(an)).status,409,'OpenRouter zählt nicht');
  await f.ok(await f.post('/api/copilot/anbieter',f.owner,{anbieter:'eurouter',schluessel:'eu-testschluessel-0123456789'}));assert.equal((await um({...an,bestaetigt:false})).status,409,'ohne Bestätigung');
  const e=await f.ok(await um(an));assert.deepEqual(e.kundenWeg,{an:true,projekt:'white-gloss',bereit:true});
  assert.equal(await fragen('Holt ihr ab? Mail a@b.de'),'b');const [ruf]=r.rufe;
  assert.ok([ruf.body.model,...ruf.body.fallbacks].every(m=>m.startsWith('eurouter/')));assert.ok(!JSON.stringify(ruf.body).includes('a@b.de'));assert.equal(ruf.body.response_format.type,'json_schema');
  assert.equal(await fragen('Router antwortet mit Fehler'),null);assert.equal(await fragen('Router ist weg'),null);assert.equal(google,1,'bei Störung geht nichts zu Google');
  await f.ok(await um({an:false}));assert.equal(await fragen('Preis?'),'a');assert.equal(google,2);
});
