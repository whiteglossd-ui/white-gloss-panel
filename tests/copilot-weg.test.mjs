// Copilot, kurzer Weg: Panel, n8n, OpenRouter. Der Code aus der gesicherten Workflow-Datei läuft hier wirklich, nur OpenRouter ist nachgebaut.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fixture} from './ki-zentrale-hilfe.mjs';
import {signiere} from '../server/ki-zentrale-n8n.mjs';
import {setzeSchalter} from '../server/ki-zentrale-speicher.mjs';
import {frage,START_MODELLE,START_ROLLEN,testeWeg} from '../server/copilot-router.mjs';
import {projekt} from '../server/copilot-speicher.mjs';
import {fuehreSchritt} from '../server/copilot-ablauf.mjs';

const SECRET='n8n-geheimnis-0123456789abcdef0123456789',OR='sk-or-testschluessel-0123456789',TERRA='openai/gpt-6.1-terra',SOL='openai/gpt-6.2-sol',FLASH='deepseek/deepseek-v4.1-flash-1214';
/** Liest die Knoten aus der Workflow-Datei. Das n8n-SDK ist durch Funktionen ersetzt, die nur sammeln. */
const KNOTEN=(()=>{
  const quelle=readFileSync(new URL('../docs/ki-zentrale/n8n-copilot-openrouter.workflow.js',import.meta.url),'utf8').replace(/^import .*$/m,'').replace('export default workflow','workflow');
  const alle={},kette=new Proxy(function(){},{get:()=>kette,apply:()=>kette}),sammle=k=>{alle[k.config.name]=k;return kette;};
  vm.runInNewContext(quelle,{workflow:kette,node:sammle,trigger:sammle,ifElse:sammle,newCredential:(name,id)=>({name,id}),expr:text=>'='+text});return alle;
})();
const lauf=(name,eingang,pruefen)=>JSON.parse(JSON.stringify(vm.runInNewContext('(()=>{'+KNOTEN[name].config.parameters.jsCode+'})()',{$input:{first:()=>({json:eingang})},$:()=>({first:()=>({json:pruefen})}),Date,JSON,Math,Number,String,Array})[0].json));
const antwort=(model,content,extra={})=>({statusCode:200,body:{model,choices:[{message:{content},finish_reason:'stop'}],usage:{prompt_tokens:100,completion_tokens:50,cost:0.0003},...extra}});
const fehler=(code,message='x')=>({statusCode:code,body:{error:{code,message}}});
/** n8n mit eingerichtetem Geheimnis. `openrouter` bekommt die Anfrage und liefert die Antwort des Anbieters. */
async function aufbau(t,openrouter,{schluessel=SECRET}={}){
  const f=await fixture(t),anfragen=[],router=[];
  await f.ok(await f.post('/api/ki-zentrale/n8n/speichern',f.owner,{adresse:'https://n8n.example.invalid',webhook:'https://n8n.example.invalid/webhook/white-gloss-panel',geheimnis:SECRET}));
  f.env.N8N_ADAPTER=async(url,{text,headers})=>{
    assert.equal(url,'https://n8n.example.invalid/webhook/copilot-openrouter');const p=lauf('Prüfen',{body:JSON.parse(text),headers});
    if(createHmac('sha256',schluessel).update(p.text).digest('hex')!==p.signatur||p.frisch!==true)return {status:401,text:'{"ok":false}'};
    anfragen.push(p);return {status:200,text:JSON.stringify(lauf('Antwort kürzen',await openrouter(p.anfrage,anfragen.length),p))};
  };
  f.env.KI_ROUTER_ADAPTER=async(url,o)=>{if(url.endsWith('/health'))return new Response('{}');router.push(JSON.parse(o.body));return Response.json({choices:[{message:{content:'Vom eigenen Router'}}],usage:{prompt_tokens:1,completion_tokens:1}});};
  // Eigene Auswahl wie über „Modell wechseln“, damit die Tests nicht an der Voreinstellung hängen.
  for(const [rolle,liste] of Object.entries({koordinator:[TERRA,SOL,FLASH],helfer:[FLASH,TERRA]}))await f.ok(await f.post('/api/copilot/rolle',f.owner,{rolle,liste:liste.map(x=>'openrouter/'+x)}));
  return {f,anfragen,router,p:await projekt(f.env,'white-gloss'),zeilen:async()=>(await f.env.DB.prepare('SELECT rolle,modell,aufrufe,fehler,mikro FROM cp_kosten ORDER BY rowid').all()).results.map(z=>({...z}))};
}
const FRAGE=[{role:'user',content:'Hallo'}];
const auftragAn=async(f,brief,geheimnis=SECRET)=>f.app.fetch(new Request(f.origin+'/api/n8n/eingang',{method:'POST',headers:{'Content-Type':'application/json','x-wg-signatur':signiere(geheimnis,'n8n',brief)},body:JSON.stringify(brief)}));

test('Workflow: kein offener Eingang, kein Schlüssel im Text, nur OpenRouter als Ziel',()=>{
  const roh=readFileSync(new URL('../docs/ki-zentrale/n8n-copilot-openrouter.workflow.js',import.meta.url),'utf8');assert.doesNotMatch(roh,/sk-or-|Bearer|hstgr/);
  assert.deepEqual([...roh.matchAll(/https:\/\/[^'"/]+/g)].map(m=>m[0]),['https://openrouter.ai']);
  assert.equal(KNOTEN['OpenRouter fragen'].config.parameters.nodeCredentialType,'openRouterApi');assert.equal(KNOTEN['Abgelehnt'].config.parameters.options.responseCode,401);
  assert.match(roh,/onTrue\(fragen\.to\(kuerzen\.to\(antwort\)\)\)\.onFalse\(abgelehnt\)/,'ohne gültige Signatur wird OpenRouter nie gefragt');
  const gut={v:1,id:'a',zeit:Date.now(),art:'copilot.frage',daten:JSON.stringify({modelle:[TERRA],nachrichten:FRAGE,maxTokens:100,sekunden:10,denken:'low'})},ungueltig={frisch:false,anfrage:null,text:'ungueltig'};
  assert.equal(lauf('Prüfen',{body:gut,headers:{}}).frisch,true);assert.equal(lauf('Prüfen',{body:{...gut,zeit:gut.zeit-301000},headers:{}}).frisch,false,'alter Brief');
  for(const kaputt of [{},{message:'Hallo',rolle:'helfer'},{...gut,art:'copilot.auftrag'},{...gut,daten:'kein json'},...[{modelle:[]},{modelle:['https://boese.example']},{modelle:Array(4).fill(TERRA)},{maxTokens:900000},{sekunden:900},{denken:'max'},{nachrichten:'x'}].map(x=>({...gut,daten:JSON.stringify({...JSON.parse(gut.daten),...x})}))]){
    const p=lauf('Prüfen',{body:kaputt,headers:{}});assert.deepEqual({frisch:p.frisch,anfrage:p.anfrage,text:p.text},ungueltig,JSON.stringify(kaputt).slice(0,80));
  }
});

test('Kurzer Weg: richtige Modelle in Reihenfolge, echte Kosten, kein zweiter Schlüssel im Panel nötig',async t=>{
  const a=await aufbau(t,({models})=>antwort(models[0],' Bereit. ')),r=await frage(a.f.env,a.p,'koordinator',FRAGE,{maxTokens:4000,timeoutMs:70000});
  assert.deepEqual(r,{text:'Bereit.',modell:'GPT-6.1 Terra',dollar:0.0003,weg:'n8n',quellen:[]});assert.equal(a.router.length,0);
  const [{anfrage,zeitlimit}]=a.anfragen;assert.deepEqual(anfrage,{models:[TERRA,SOL,FLASH],messages:FRAGE,max_tokens:4000,reasoning:{effort:'medium'},provider:{data_collection:'deny'}});assert.ok(zeitlimit<=49000&&zeitlimit>=45000,'Zeit für die Reserve bleibt übrig');
  await frage(a.f.env,a.p,'helfer',FRAGE);assert.deepEqual([a.anfragen[1].anfrage.models,a.anfragen[1].anfrage.reasoning.effort],[[FLASH,TERRA],'low']);
  assert.deepEqual(await a.zeilen(),[{rolle:'koordinator',modell:'openrouter/'+TERRA,aufrufe:1,fehler:0,mikro:300},{rolle:'helfer',modell:'openrouter/'+FLASH,aufrufe:1,fehler:0,mikro:300}]);
  const e=await a.f.ok(await a.f.get('/api/copilot/einstellungen',a.f.owner));assert.deepEqual(e.weg,{bereit:true,grund:'',test:null});assert.equal(e.anbieter.find(x=>x.id==='openrouter').ueberN8n,true);
  assert.deepEqual(e.rollen.filter(x=>!x.bereit).map(x=>x.id),['kunde'],'Kundendaten bleiben zu');assert.ok(!JSON.stringify(e).includes(SECRET));
});

test('Quellen: nur echte Fundstellen der Websuche, höchstens fünf, nie aus dem Text',async t=>{
  const fund=url=>({type:'url_citation',url_citation:{url}}),a=await aufbau(t,()=>({statusCode:200,body:{model:'perplexity/sonar',choices:[{message:{content:'{"ok":true,"urteil":"Belegt."}',annotations:[fund('https://a.example/1'),fund('https://a.example/1'),fund('http://b.example/2'),fund('javascript:alert(1)'),fund(null),null,...Array.from({length:6},(_,i)=>fund('https://c.example/'+i))]}}],usage:{cost:0.006}}}));
  assert.deepEqual((await frage(a.f.env,a.p,'pruefer',FRAGE)).quellen,['https://a.example/1','https://c.example/0','https://c.example/1']);
  assert.deepEqual((await aufbau(t,()=>antwort('perplexity/sonar','x')).then(b=>frage(b.f.env,b.p,'pruefer',FRAGE))).quellen,[]);
});

test('Reserve: OpenRouter wechselt selbst, bei Fehler der ganzen Anfrage fragt das Panel die letzte Reserve',async t=>{
  const selbst=await aufbau(t,()=>antwort(SOL+'-2026-12-01','Ja'));assert.equal((await frage(selbst.f.env,selbst.p,'koordinator',FRAGE)).modell,'GPT-6.2 Sol');assert.equal(selbst.anfragen.length,1);
  for(const erste of [fehler(400,'x is not a valid model ID'),fehler(402,'Insufficient credits'),fehler(429),{error:{message:'timeout'}},antwort(TERRA,'')]){
    const a=await aufbau(t,({models},nr)=>nr===1?erste:antwort(models[0],'Reserve hier')),r=await frage(a.f.env,a.p,'koordinator',FRAGE);
    assert.equal(r.modell,'DeepSeek V4.1 Flash');assert.deepEqual(a.anfragen.map(x=>x.anfrage.models),[[TERRA,SOL,FLASH],[FLASH]]);assert.equal((await a.zeilen())[0].fehler,1,'der Fehlversuch steht in den Zahlen');
  }
  const leer=await aufbau(t,({models},nr)=>nr===1?antwort(TERRA,''):antwort(models[0],'Da'));await frage(leer.f.env,leer.p,'koordinator',FRAGE);assert.equal((await leer.zeilen()).reduce((n,z)=>n+z.mikro,0),600,'auch eine leere Antwort kostet und zählt');
  for(const [code,text,versuche] of [[401,/Zugang „OpenRouter account“ prüfen/,1],[402,/Guthaben bei OpenRouter reicht nicht/,2],[503,/Kein Modell hat geantwortet/,2]]){
    const a=await aufbau(t,()=>fehler(code));await assert.rejects(frage(a.f.env,a.p,'koordinator',FRAGE),text);assert.equal(a.anfragen.length,versuche,code+'');assert.equal(a.router.length,0);
  }
});

test('n8n weg oder Geheimnis falsch: klare Meldung, mit eigenem Schlüssel springt der Router ein, Not-Aus sperrt den Weg',async t=>{
  const falsch=await aufbau(t,()=>antwort(TERRA,'x'),{schluessel:'ein-anderes-geheimnis'});await assert.rejects(frage(falsch.f.env,falsch.p,'koordinator',FRAGE),/Geheimnis stimmt nicht überein.*laufen weiter/);assert.equal(falsch.anfragen.length,0);
  const a=await aufbau(t,()=>antwort(TERRA,'x'));a.f.env.N8N_ADAPTER=async()=>{throw Object.assign(Error('weg'),{code:'ECONNREFUSED'});};
  await assert.rejects(frage(a.f.env,a.p,'koordinator',FRAGE),error=>error.status===503&&/n8n ist nicht erreichbar/.test(error.message));assert.equal(a.router.length,0,'ohne eigenen Schlüssel fragt niemand den Router');
  a.f.env.N8N_ADAPTER=async()=>({status:200,text:'<html>'});await assert.rejects(frage(a.f.env,a.p,'koordinator',FRAGE),/nicht vom White-Gloss-Workflow/);
  await a.f.ok(await a.f.post('/api/copilot/anbieter',a.f.owner,{anbieter:'openrouter',schluessel:OR}));const r=await frage(a.f.env,a.p,'koordinator',FRAGE);assert.deepEqual([r.text,r.weg],['Vom eigenen Router','router']);
  const aus=await aufbau(t,()=>antwort(TERRA,'x'));await setzeSchalter(aus.f.env,'n8nNotAus',true);await frage(aus.f.env,aus.p,'koordinator',FRAGE);assert.equal(aus.anfragen.length,0);assert.equal(aus.router.length,1);
  aus.f.env.KI_ROUTER_ADAPTER=async()=>Response.json({error:'x'},{status:401});await assert.rejects(frage(aus.f.env,aus.p,'koordinator',FRAGE),/Not-Aus für n8n ist an.*eigenen Schlüssel/);
  assert.match((await aus.f.ok(await aus.f.get('/api/copilot/einstellungen',aus.f.owner))).weg.grund,/Not-Aus/);
});

test('Voreinstellung: Lars\' Aufteilung, jede Rolle mit Reserve, Kundendaten nur in der EU',()=>{
  const namen=rolle=>START_ROLLEN[rolle].map(id=>START_MODELLE.find(m=>m.id===id).name);
  assert.deepEqual(Object.fromEntries(Object.keys(START_ROLLEN).map(r=>[r,namen(r)])),{koordinator:['Mistral 5 Flash','DeepSeek V4.1 Flash','GPT-6.1 Terra'],pruefer:['Claude Sonnet 5.6','Claude Haiku 5.5','GPT-6.1 Terra'],recherche:['Perplexity Sonar','GPT-6.1 Terra'],analyst:['Kimi K3.2 Flash','Mistral 5 Flash'],helfer:['DeepSeek V4.1 Flash','Kimi K3.2 Flash','Tencent Hy4.1 Flash'],stark:['Claude Opus 5.6','GPT-6.2 Sol'],foto:['Mistral 5 Flash','Claude Haiku 5.5'],kunde:['Mistral Small 4 (EU)','Ministral 14B (EU)']});
  assert.ok(Object.values(START_ROLLEN).every(liste=>liste.length<=3),'n8n nimmt höchstens drei Modelle');
  assert.ok(START_ROLLEN.foto.every(id=>START_MODELLE.find(m=>m.id===id).bild));
});

test('Kundendaten und andere Anbieter gehen nie über n8n',async t=>{
  const a=await aufbau(t,()=>antwort(TERRA,'x'));await frage(a.f.env,a.p,'kunde',FRAGE);
  await a.f.ok(await a.f.post('/api/copilot/rolle',a.f.owner,{rolle:'helfer',liste:[START_ROLLEN.helfer[0],'eurouter/mistral-small-4']}));await frage(a.f.env,a.p,'helfer',FRAGE);
  assert.equal(a.anfragen.length,0);assert.ok(a.router[0].model.startsWith('eurouter/'));assert.equal(a.router.length,2);
});

test('Verbindungstest: fester Satz, einmal je Minute, für Lars per Knopf und für n8n signiert, Fehler stehen klar da',async t=>{
  const a=await aufbau(t,({models})=>antwort(models[0],'Bereit.')),{f}=a;
  assert.equal((await f.post('/api/copilot/test',f.customer,{})).status,403);const e=await f.ok(await f.post('/api/copilot/test',f.owner,{}));
  assert.deepEqual([e.weg.test.ok,e.weg.test.modell,e.weg.test.weg,e.weg.test.dollar],[true,'GPT-6.1 Terra','n8n',0.0003]);assert.deepEqual(a.anfragen[0].anfrage.messages,[{role:'user',content:'Verbindungstest. Antworte nur mit dem Wort: Bereit.'}]);
  await f.env.DB.prepare("INSERT INTO kz_einstellungen(schluessel,wert,geaendert_am) VALUES('n8n-test',?,'') ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert").bind(JSON.stringify({id:'x',hin:true,zurueck:true})).run();await f.ok(await f.post('/api/ki-zentrale/n8n/automatik',f.owner,{an:true}));
  const brief=id=>({v:1,id,zeit:Date.now(),art:'copilot_test',daten:'{}'}),wert=await f.ok(await auftragAn(f,brief('test-lauf-1')));
  assert.equal(JSON.parse(wert.ergebnis).modell,'GPT-6.1 Terra');assert.equal(a.anfragen.length,1,'innerhalb einer Minute kostet ein zweiter Test nichts');
  assert.equal((await auftragAn(f,brief('test-lauf-2'),'falsch'.repeat(8))).status,401);
  const kaputt=await aufbau(t,()=>fehler(401)),t2=await testeWeg(kaputt.f.env);assert.equal(t2.ok,false);assert.match(t2.fehler,/OpenRouter lehnt den Schlüssel ab/);
});

test('Auftrag beenden: stoppt sofort, schließt Freigaben und lebt nicht wieder auf, wenn ein Modell noch schreibt',async t=>{
  let frei;const wartet=new Promise(resolve=>{frei=resolve;}),a=await aufbau(t,async({models},nr)=>{if(nr===1)return antwort(models[0],JSON.stringify({aktion:'auftrag',text:'Geplant.',titel:'Text',ziel:'Text',schritte:[{wer:'helfer',titel:'Schreiben',anweisung:'x'}]}));await wartet;return antwort(models[0],'Zu spät');}),{f}=a;
  let s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Bitte schreiben'}));const id=s.auftraege[0].id;assert.equal(s.freigaben.length,1);
  s=await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));assert.equal(s.auftraege[0].status,'wartet','die Automatik ist aus, der Auftrag wartet sichtbar');
  await f.env.DB.prepare("UPDATE cp_auftraege SET status='laeuft'").run();const lauf=fuehreSchritt(f.env,id);while(a.anfragen.length<2)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal((await f.post('/api/copilot/auftrag/beenden',f.customer,{id})).status,403);s=await f.ok(await f.post('/api/copilot/auftrag/beenden',f.owner,{id}));assert.equal(s.auftraege[0].status,'abgelehnt');assert.equal(s.auftraege[0].hinweis,'Von dir beendet.');
  frei();assert.deepEqual(await lauf,{tun:'ende'});assert.deepEqual(await fuehreSchritt(f.env,id),{tun:'ende'});
  s=await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner));assert.equal(s.auftraege[0].status,'abgelehnt');assert.equal((await f.post('/api/copilot/auftrag/beenden',f.owner,{id})).status,409);
});

test('Prüfer im Auftrag: Urteil ohne lose Suchnummern, echte Fundstellen darunter',async t=>{
  const a=await aufbau(t,({models},nr)=>nr===1?antwort(models[0],JSON.stringify({aktion:'auftrag',text:'Geplant.',titel:'Fakt',ziel:'Fakt prüfen',schritte:[{wer:'pruefung',titel:'Prüfen',anweisung:'x'}]})):{statusCode:200,body:{model:'perplexity/sonar',choices:[{message:{content:'{"ok":true,"urteil":"Stimmt[1][12]. Belegt[3]."}',annotations:[{type:'url_citation',url_citation:{url:'https://quelle.example/lack'}}]}}],usage:{cost:0.006}}}),{f}=a;
  let s=await f.ok(await f.post('/api/copilot/sprechen',f.owner,{projekt:'white-gloss',text:'Bitte prüfen'}));await f.ok(await f.post('/api/copilot/freigabe',f.owner,{id:s.freigaben[0].id,ja:true}));
  await f.env.DB.prepare("UPDATE cp_auftraege SET status='laeuft'").run();while((await fuehreSchritt(f.env,s.auftraege[0].id)).tun==='weiter');
  s=await f.ok(await f.get('/api/copilot/stand?projekt=white-gloss',f.owner));assert.match(JSON.stringify(s),/Stimmt\. Belegt\.\\nQuellen: https:\/\/quelle\.example\/lack/);
});
