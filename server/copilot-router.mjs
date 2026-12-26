// Copilot: Modell-Rollen und die Wege zu den Modellen. Welches Modell welche Aufgabe macht, steht nur im Panel.
// Kurzer Weg: Panel, n8n, OpenRouter. Den Schlüssel hält n8n, das Panel unterschreibt jede Anfrage.
// Eigener Router (Bifrost) auf demselben Server: für Kundendaten nur über EU-Anbieter und als Ersatz, wenn n8n ausfällt.
// Fällt beides aus, laufen Panel, Webseite und Konfigurator unverändert weiter.
import {createHmac,randomBytes} from 'node:crypto';
import {chmod,mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {AppError,need} from '../src/domain.mjs';
import {protect,unprotect} from '../src/worker.mjs';
import {jetzt,protokoll,zurPruefliste} from './ki-zentrale-speicher.mjs';
import {berlinTag} from './ki-zentrale-wert.mjs';
import {frageUeberN8n,n8nWeg} from './ki-zentrale-n8n.mjs';
import {leseCp,projekt,projekte,setzeCp,text} from './copilot-speicher.mjs';

/** Der Router hängt /v1/chat/completions selbst an die Adresse. `eu`: Daten bleiben laut Anbieter in der EU und werden nicht gespeichert. Nur solche Anbieter dürfen Kundendaten bekommen. */
export const ANBIETER=Object.freeze({
  openrouter:{name:'OpenRouter',eu:false,adresse:'https://openrouter.ai/api',eigen:false,hinweis:'Für Aufgaben ohne Kundendaten.'},
  eurouter:{name:'EUrouter',eu:true,adresse:'https://api.eurouter.ai/api',eigen:true,hinweis:'Einziger Weg für Kundendaten. Erst nach deiner Datenschutz-Freigabe nutzen.'}
});
/** Jeder Bereich hat je Projekt einen eigenen, begrenzten Router-Schlüssel. */
export const BEREICHE=Object.freeze({copilot:{name:'Copilot',startCent:500},berichte:{name:'Texte und Berichte',startCent:200},programmierung:{name:'Schwere Aufgaben',startCent:300},foto:{name:'Fotoerkennung',startCent:200},kunde:{name:'Kundenhilfe',startCent:500}});
export const ROLLEN=Object.freeze({
  koordinator:{name:'Koordinator',bereich:'copilot',hinweis:'Das Hauptmodell: plant, startet Unterchats und antwortet dir.'},
  pruefer:{name:'Prüfer',bereich:'copilot',hinweis:'Kontrolliert die Ergebnisse, bevor du sie bekommst.'},
  recherche:{name:'Recherche',bereich:'copilot',hinweis:'Sucht im Netz und nennt Quellen.'},
  analyst:{name:'Analyst',bereich:'berichte',hinweis:'Günstig, für lange Texte, Tabellen und Dokumente.'},
  helfer:{name:'Helfer',bereich:'berichte',hinweis:'Günstig, für Texte und Zusammenfassungen.'},
  stark:{name:'Schwere Aufgaben',bereich:'programmierung',hinweis:'Teurer, nur wenn der Helfer nicht reicht.'},
  foto:{name:'Fotos',bereich:'foto',hinweis:'Erkennt Autos auf Bildern.',bild:true},
  kunde:{name:'Kundendaten',bereich:'kunde',hinweis:'Nur Anbieter mit EU-Verarbeitung.',eu:true}
});
/** Startliste. Preise in US-Dollar je 1 Mio. Tokens, abgelesen am 25. und 26.12.2026 bei OpenRouter und EUrouter. */
export const START_MODELLE=Object.freeze([
  {id:'openrouter/mistralai/mistral-5-flash',name:'Mistral 5 Flash',ein:0.084,aus:0.24,bild:true},
  {id:'openrouter/moonshotai/kimi-k3.2-flash',name:'Kimi K3.2 Flash',ein:0.3,aus:1.2,bild:true},
  {id:'openrouter/openai/gpt-6.1-terra',name:'GPT-6.1 Terra',ein:1,aus:5,bild:true},
  {id:'openrouter/openai/gpt-6.2-sol',name:'GPT-6.2 Sol',ein:2,aus:10,bild:true},
  {id:'openrouter/deepseek/deepseek-v4.1-flash-1214',name:'DeepSeek V4.1 Flash',ein:0.02,aus:0.1,bild:true},
  {id:'openrouter/tencent/hy4.1-flash',name:'Tencent Hy4.1 Flash',ein:0.035,aus:0.14,bild:true},
  {id:'openrouter/perplexity/sonar',name:'Perplexity Sonar',ein:1,aus:1,bild:true},
  {id:'openrouter/mistralai/mistral-small-2603',name:'Mistral Small',ein:0.15,aus:0.6,bild:true},
  {id:'openrouter/mistralai/mistral-large-4-0',name:'Mistral Large 4',ein:0.7,aus:2.1,bild:true},
  {id:'openrouter/anthropic/claude-haiku-5.5',name:'Claude Haiku 5.5',ein:0.1,aus:0.5,bild:true},
  {id:'openrouter/anthropic/claude-sonnet-5.6',name:'Claude Sonnet 5.6',ein:2,aus:10,bild:true},
  {id:'openrouter/anthropic/claude-opus-5.6',name:'Claude Opus 5.6',ein:4,aus:20,bild:true},
  {id:'openrouter/meta/muse-spark-1.3',name:'Muse Spark 1.3',ein:1.25,aus:4.25,bild:true},
  {id:'openrouter/meta/muse-ember-1.1',name:'Muse Ember 1.1',ein:0.07,aus:0.35,bild:true},
  {id:'eurouter/mistral-small-4',name:'Mistral Small 4 (EU)',ein:0.165,aus:0.66,bild:true},
  {id:'eurouter/ministral-3-14b',name:'Ministral 14B (EU)',ein:0.22,aus:0.22,bild:true}
]);
/**
 * Aufteilung nach Lars' Vorgabe vom 26.12.2026, 04:56 Uhr: Mistral, DeepSeek und Kimi für günstige Arbeit,
 * GPT als Reserve fürs Hauptmodell, Claude für Schweres und als Qualitätsprüfung. Die Reserven übernehmen von selbst.
 */
export const START_ROLLEN=Object.freeze({
  koordinator:['openrouter/mistralai/mistral-5-flash','openrouter/deepseek/deepseek-v4.1-flash-1214','openrouter/openai/gpt-6.1-terra'],
  pruefer:['openrouter/anthropic/claude-sonnet-5.6','openrouter/anthropic/claude-haiku-5.5','openrouter/openai/gpt-6.1-terra'],
  recherche:['openrouter/perplexity/sonar','openrouter/openai/gpt-6.1-terra'],
  analyst:['openrouter/moonshotai/kimi-k3.2-flash','openrouter/mistralai/mistral-5-flash'],
  helfer:['openrouter/deepseek/deepseek-v4.1-flash-1214','openrouter/moonshotai/kimi-k3.2-flash','openrouter/tencent/hy4.1-flash'],
  stark:['openrouter/anthropic/claude-opus-5.6','openrouter/openai/gpt-6.2-sol'],
  foto:['openrouter/mistralai/mistral-5-flash','openrouter/anthropic/claude-haiku-5.5'],
  kunde:['eurouter/mistral-small-4','eurouter/ministral-3-14b']
});
/** Obergrenze je Nachricht von Lars (alle Schritte zusammen), in Cent. */
export const AUFGABE_CENT=15;
const MODELL_ID=/^(openrouter|eurouter)\/[A-Za-z0-9][A-Za-z0-9._:/-]{1,120}$/;
const ROUTER='http://127.0.0.1:3190';
const anbieterVon=id=>id.slice(0,id.indexOf('/')),nameBei=id=>id.slice(id.indexOf('/')+1);

export async function modelle(env){return [...START_MODELLE,...await leseCp(env,'modelle',[])];}
export async function rollen(env){const eigen=await leseCp(env,'rollen',{});return Object.fromEntries(Object.keys(ROLLEN).map(r=>[r,Array.isArray(eigen[r])&&eigen[r].length?eigen[r]:START_ROLLEN[r]]));}
async function grenzen(env){const eigen=await leseCp(env,'grenzen',{});return Object.fromEntries(Object.entries(BEREICHE).map(([b,{startCent}])=>[b,Number.isInteger(eigen[b])?eigen[b]:startCent]));}

// ---------- Schlüssel ----------
/** Zwei Zufallswerte, verschlüsselt gespeichert. Alles andere wird daraus abgeleitet und steht nirgends sonst. */
async function geheimnisse(env){
  const da=await leseCp(env,'router',null);
  if(da){try{return JSON.parse(await unprotect(env,da.geheim));}catch{throw new AppError('Die Router-Schlüssel können nicht gelesen werden.',503);}}
  const neu={haupt:randomBytes(32).toString('hex'),krypt:randomBytes(32).toString('hex')};
  await env.DB.prepare('INSERT INTO cp_einstellungen(schluessel,wert,geaendert_am) VALUES(?,?,?) ON CONFLICT(schluessel) DO NOTHING').bind('router',JSON.stringify({geheim:await protect(env,JSON.stringify(neu))}),jetzt()).run();
  return JSON.parse(await unprotect(env,(await leseCp(env,'router')).geheim));
}
const leiteAb=(geheim,zweck)=>createHmac('sha256',geheim.haupt).update(zweck).digest('hex');
export const routerSchluessel=(geheim,projekt,bereich)=>'sk-bf-'+leiteAb(geheim,'schluessel:'+projekt+':'+bereich).slice(0,48);
/** Alle Router-Schlüssel sofort ungültig machen und neue ausgeben. Der Speicher des Routers bleibt lesbar. */
export async function erneuereSchluessel(env){
  const alt=await geheimnisse(env);await env.DB.batch([setzeCp(env,'router',{geheim:await protect(env,JSON.stringify({...alt,haupt:randomBytes(32).toString('hex')}))}),protokoll(env,'betreiber','Router-Schlüssel erneuert','router')]);
  return gleicheRouterAb(env);
}
export async function speichereAnbieter(env,{anbieter,schluessel}){
  need(Object.hasOwn(ANBIETER,anbieter),'Unbekannter Anbieter.');const roh=String(schluessel??'').trim(),alle=await leseCp(env,'anbieter',{});
  if(roh){need(roh.length>=16&&roh.length<=400&&/^[\x21-\x7e]+$/.test(roh),'Der Schlüssel ist ungültig. Bitte ohne Leerzeichen einfügen.');alle[anbieter]=await protect(env,roh);}else delete alle[anbieter];
  await env.DB.batch([setzeCp(env,'anbieter',alle),protokoll(env,'betreiber',roh?'KI-Anbieter gespeichert':'KI-Anbieter entfernt',anbieter)]);
  return gleicheRouterAb(env);
}

// ---------- Rollen und Modelle ----------
export async function speichereRolle(env,{rolle,liste}){
  need(Object.hasOwn(ROLLEN,rolle),'Unbekannte Rolle.');const alle=new Map((await modelle(env)).map(m=>[m.id,m])),wahl=[...new Set((Array.isArray(liste)?liste:[]).filter(Boolean))];
  need(wahl.length>=1&&wahl.length<=3,'Bitte ein Modell und höchstens zwei Reserven wählen.');
  for(const id of wahl){
    const m=alle.get(id);need(m,'Unbekanntes Modell.');need(!ROLLEN[rolle].bild||m.bild,m.name+' kann keine Bilder lesen.');
    need(!ROLLEN[rolle].eu||ANBIETER[anbieterVon(id)].eu,m.name+' läuft nicht über einen EU-Anbieter. Kundendaten sind dort nicht erlaubt.');
  }
  await env.DB.batch([setzeCp(env,'rollen',{...await rollen(env),[rolle]:wahl}),protokoll(env,'betreiber','Modell gewechselt','rolle:'+rolle,{modelle:wahl})]);return gleicheRouterAb(env);
}
export async function neuesModell(env,input){
  const id=String(input.id??'').trim();need(MODELL_ID.test(id),'Bitte die Modellkennung mit Anbieter eintragen, zum Beispiel openrouter/mistralai/mistral-small-2603.');
  need((await modelle(env)).every(m=>m.id!==id),'Dieses Modell gibt es schon.',409);
  // Ohne Preis könnte das Budget nicht greifen.
  need([input.ein,input.aus].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1000),'Bitte beide Preise je 1 Mio. Tokens eintragen. Ohne Preis greift kein Budget.');
  const eigene=await leseCp(env,'modelle',[]);need(eigene.length<40,'Höchstens 40 eigene Modelle.');
  await env.DB.batch([setzeCp(env,'modelle',[...eigene,{id,name:text(input.name,60,'Name'),ein:input.ein,aus:input.aus,bild:input.bild===true}]),protokoll(env,'betreiber','Modell hinzugefügt',id)]);
}
/** Grenze je Aufgabe. Ist sie erreicht, startet im selben Lauf kein weiterer Schritt. */
export async function aufgabeCent(env){const c=await leseCp(env,'aufgabe_cent',AUFGABE_CENT);return Number.isInteger(c)?c:AUFGABE_CENT;}
export async function speichereAufgabe(env,cent){need(Number.isInteger(cent)&&cent>=1&&cent<=10000,'Bitte je Aufgabe zwischen 0,01 $ und 100 $ eintragen.');await env.DB.batch([setzeCp(env,'aufgabe_cent',cent),protokoll(env,'betreiber','Grenze je Aufgabe geändert','router',{cent})]);}
/** Zurück zur empfohlenen Aufteilung. Nur Lars, mit Rückfrage auf der Seite. */
export async function standardRollen(env){await env.DB.batch([setzeCp(env,'rollen',{}),protokoll(env,'betreiber','Empfohlene Modelle übernommen','rollen')]);return gleicheRouterAb(env);}
export async function speichereGrenzen(env,input){
  const neu={};for(const b of Object.keys(BEREICHE)){need(Number.isInteger(input[b])&&input[b]>=0&&input[b]<=100000,'Bitte Beträge zwischen 0 und 1.000 $ eintragen.');neu[b]=input[b];}
  await env.DB.batch([setzeCp(env,'grenzen',neu),protokoll(env,'betreiber','Router-Budgets geändert','router',neu)]);return gleicheRouterAb(env);
}

// ---------- Kunden-KI der Webseite ----------
/** Aus = wie bisher Google. An = nur noch EU-Weg, ohne Rückfall auf Google. Umschalten darf nur Lars, nach Vertrag und Datenschutztext. */
export async function kundenWeg(env){const w=await leseCp(env,'kundenweg',null);return {an:w?.an===true,projekt:String(w?.projekt??'')};}
const euBereit=async env=>{const da=await leseCp(env,'anbieter',{});return (await rollen(env)).kunde.some(id=>ANBIETER[anbieterVon(id)].eu&&Boolean(da[anbieterVon(id)]));};
export async function setzeKundenWeg(env,{an,projekt:id,bestaetigt}){
  need(typeof an==='boolean','Bitte an oder aus wählen.');
  if(an){need(await euBereit(env),'Bitte zuerst den Schlüssel von EUrouter eintragen.',409);need(bestaetigt===true,'Bitte erst bestätigen, dass Vertrag und Datenschutztext fertig sind.',409);await projekt(env,id);}
  await env.DB.batch([setzeCp(env,'kundenweg',{an,projekt:an?id:''}),protokoll(env,'betreiber',an?'Kunden-KI auf EU-Weg umgestellt':'Kunden-KI zurück auf Google gestellt','kundenweg')]);
}
/** Eine Kundenfrage über den EU-Weg. Fehler gehen nach oben, der Aufrufer macht dann ohne KI weiter. */
export async function frageKunde(env,{anweisung,content,schema}){
  const w=await kundenWeg(env);need(w.an,'Der EU-Weg ist aus.',409);
  const teile=content.map(t=>t.type==='input_image'?{type:'image_url',image_url:{url:t.image_url}}:{type:'text',text:t.text});
  return (await frage(env,await projekt(env,w.projekt),'kunde',[{role:'system',content:anweisung+' Antworte nur mit JSON nach diesem Schema: '+JSON.stringify(schema)},{role:'user',content:teile}],{maxTokens:400,timeoutMs:8000,schema})).text;
}

// ---------- Konfiguration für den Router ----------
/** Reine Funktion: aus dem Panel-Stand wird die vollständige Router-Konfiguration. Was hier fehlt, sperrt der Router. */
export function routerKonfig({geheim,anbieter,rollen:plan,modelle:liste,projekte:alle,grenzen:grenze}){
  const preis=new Map(liste.map(m=>[m.id,m])),aktiv=Object.keys(anbieter).filter(a=>Object.hasOwn(ANBIETER,a)),genutzt=new Set(),virtual_keys=[],budgets=[];
  for(const p of alle.filter(p=>p.status==='aktiv'))for(const bereich of Object.keys(BEREICHE)){
    const ids=[...new Set(Object.entries(ROLLEN).filter(([,r])=>r.bereich===bereich).flatMap(([r])=>plan[r]))].filter(id=>preis.has(id)&&aktiv.includes(anbieterVon(id)));if(!ids.length)continue;
    const cent=Math.min(grenze[bereich],p.budgetCent);if(cent<=0)continue;
    ids.forEach(id=>genutzt.add(id));const id=p.id+'.'+bereich;
    virtual_keys.push({id,name:id,value:routerSchluessel(geheim,p.id,bereich),is_active:true,calendar_aligned:true,provider_configs:[...new Set(ids.map(anbieterVon))].map(a=>({provider:a,allowed_models:ids.filter(m=>anbieterVon(m)===a).map(nameBei),key_ids:['*'],weight:1}))});
    budgets.push({id:'budget.'+id,max_limit:cent/100,reset_duration:'1M',virtual_key_id:id});
  }
  const sqlite=path=>({enabled:true,type:'sqlite',config:{path:'/app/data/'+path}});
  return {$schema:'https://www.getbifrost.ai/schema',source_of_truth:'config.json',encryption_key:geheim.krypt,
    // Keine Texte in den Protokollen, nur Zahlen. Preise und Modellwerte kommen aus eigenen Dateien, nicht aus dem Internet.
    client:{enable_logging:true,disable_content_logging:true,log_retention_days:30,enforce_auth_on_inference:true,initial_pool_size:20,max_request_body_size_mb:20,allowed_origins:['http://localhost']},
    framework:{pricing:{pricing_url:'file:///zugang/preise.json',model_parameters_url:'file:///zugang/parameter.json',mcp_library_sync_interval:0,live_models_sync_interval:0}},
    config_store:sqlite('config.db'),logs_store:sqlite('logs.db'),
    providers:Object.fromEntries(aktiv.map(a=>[a,{keys:[{id:'schluessel-'+a,name:a,value:anbieter[a],models:['*'],weight:1}],
      // Verbindungen früh schließen: Sonst trifft nach einer Pause eine tote Verbindung und der Aufruf scheitert mit 502.
      network_config:{base_url:ANBIETER[a].adresse,default_request_timeout_in_seconds:60,max_retries:2,keep_alive_timeout_in_seconds:3},...(ANBIETER[a].eigen?{custom_provider_config:{base_provider_type:'openai'}}:{})}])),
    governance:{auth_config:{is_enabled:true,admin_username:'panel',admin_password:leiteAb(geheim,'verwaltung'),disable_auth_on_inference:false},virtual_keys,budgets,
      pricing_overrides:[...genutzt].map((id,i)=>({id:'preis-'+(i+1),name:id,scope_kind:'provider',provider_id:anbieterVon(id),match_type:'exact',pattern:nameBei(id),request_types:['chat_completion'],pricing_patch:JSON.stringify({input_cost_per_token:preis.get(id).ein/1e6,output_cost_per_token:preis.get(id).aus/1e6})}))}};
}
const ordner=env=>env.KI_ROUTER_DIR??(env.PANEL_DATA_DIR?resolve(env.PANEL_DATA_DIR,'ki-router'):null);
async function schreibeDatei(dir,name,inhalt){
  const ziel=resolve(dir,name);if(await readFile(ziel,'utf8').catch(()=>null)===inhalt)return false;
  // Der Router läuft unter einem anderen Benutzer. Lesbar ist die Datei nur für ihn: Der Ordner darüber ist für alle anderen gesperrt.
  await writeFile(ziel+'.neu',inhalt,{mode:0o644});await chmod(ziel+'.neu',0o644);await rename(ziel+'.neu',ziel);return true;
}
/** Schreibt die Router-Konfiguration, wenn sich etwas geändert hat. Der Router startet sich dann selbst neu. */
export async function gleicheRouterAb(env){
  const dir=ordner(env);if(!dir)return {geschrieben:false};
  const roh=await leseCp(env,'anbieter',{}),anbieter={};for(const [a,wert] of Object.entries(roh)){try{anbieter[a]=await unprotect(env,wert);}catch{throw new AppError('Der Schlüssel für '+(ANBIETER[a]?.name??a)+' kann nicht gelesen werden. Bitte neu eingeben.',503);}}
  const konfig=routerKonfig({geheim:await geheimnisse(env),anbieter,rollen:await rollen(env),modelle:await modelle(env),projekte:await projekte(env),grenzen:await grenzen(env)});
  await mkdir(dir,{recursive:true,mode:0o755});await chmod(dir,0o755);
  await schreibeDatei(dir,'preise.json',JSON.stringify({'openai/platzhalter':{provider:'openai',mode:'chat',base_model:'platzhalter',input_cost_per_token:1e-6,output_cost_per_token:1e-6}}));
  await schreibeDatei(dir,'parameter.json',JSON.stringify({platzhalter:{mode:'chat',max_output_tokens:4096}}));
  return {geschrieben:await schreibeDatei(dir,'config.json',JSON.stringify(konfig,null,1))};
}

// ---------- Kosten ----------
const zaehle=(env,projekt,rolle,modell,{fehler=0,ein=0,aus=0,mikro=0},now)=>env.DB.prepare('INSERT INTO cp_kosten(tag,projekt,rolle,modell,aufrufe,fehler,eingabe,ausgabe,mikro) VALUES(?,?,?,?,1,?,?,?,?) ON CONFLICT(tag,projekt,rolle,modell) DO UPDATE SET aufrufe=aufrufe+1,fehler=fehler+excluded.fehler,eingabe=eingabe+excluded.eingabe,ausgabe=ausgabe+excluded.ausgabe,mikro=mikro+excluded.mikro').bind(berlinTag(now),projekt,rolle,modell,fehler,ein,aus,mikro).run();
export async function monatMikro(env,projekt,now=Date.now()){return Number((await env.DB.prepare('SELECT COALESCE(SUM(mikro),0) n FROM cp_kosten WHERE projekt=? AND tag>=?').bind(projekt,berlinTag(now).slice(0,8)+'01').first()).n);}
async function bereichMikro(env,projekt,bereich,now){
  const teile=Object.keys(ROLLEN).filter(rolle=>ROLLEN[rolle].bereich===bereich);
  return Number((await env.DB.prepare('SELECT COALESCE(SUM(mikro),0) n FROM cp_kosten WHERE projekt=? AND tag>=? AND rolle IN ('+teile.map(()=>'?').join(',')+')').bind(projekt,berlinTag(now).slice(0,8)+'01',...teile).first()).n);
}
export async function kosten(env,p,now=Date.now()){
  const zeilen=(await env.DB.prepare('SELECT rolle,modell,SUM(aufrufe) aufrufe,SUM(fehler) fehler,SUM(mikro) mikro FROM cp_kosten WHERE projekt=? AND tag>=? GROUP BY rolle,modell ORDER BY mikro DESC').bind(p.id,berlinTag(now).slice(0,8)+'01').all()).results,mikro=zeilen.reduce((n,z)=>n+Number(z.mikro),0);
  return {monat:berlinTag(now).slice(0,7),dollar:mikro/1e6,budgetDollar:p.budgetCent/100,warnung:p.budgetCent>0&&mikro/1e4>=p.budgetCent*0.8,zeilen:zeilen.map(z=>({rolle:ROLLEN[z.rolle]?.name??z.rolle,modell:z.modell,aufrufe:z.aufrufe,fehler:z.fehler,dollar:z.mikro/1e6}))};
}

// ---------- Aufruf ----------
function fehlertext(status){
  if(status===402)return 'Das Monatsbudget für diesen Bereich ist erreicht. Der Router hat gestoppt.';
  if(status===401||status===403)return 'Der Router lehnt den Zugang ab. Meist fehlt der Schlüssel eines Anbieters unter „Modelle & Kosten“.';
  if(status===429)return 'Alle Modelle sind gerade ausgelastet. Bitte in einer Minute noch einmal.';
  return 'Kein Modell hat geantwortet, auch nicht die Reserve (Fehler '+status+').';
}
const LEER='Das Modell hat leer geantwortet. Bitte noch einmal versuchen.';
/** Was OpenRouter über n8n meldet, in klaren Worten. */
function fehlertextN8n(status){
  if(status===200)return LEER;
  if(status===401)return 'OpenRouter lehnt den Schlüssel ab. Bitte in n8n den Zugang „OpenRouter account“ prüfen.';
  if(status===402)return 'Das Guthaben bei OpenRouter reicht nicht. Aufladen unter openrouter.ai/settings/credits.';
  if(status===0)return 'OpenRouter hat nicht rechtzeitig geantwortet. Bitte noch einmal versuchen.';
  return fehlertext(status);
}
/** Wie lange ein Modell nachdenken soll. Schreiben und Erkennen braucht wenig, Planen und Prüfen mehr. */
const DENKEN=Object.freeze({helfer:'low',analyst:'low',recherche:'low',foto:'low'});
/** Kurzer Weg nur für OpenRouter und nie für Kundendaten: Die bleiben auf dem eigenen Router mit EU-Anbietern. */
const darfUeberN8n=(rolle,ids)=>!ROLLEN[rolle].eu&&ids.every(id=>anbieterVon(id)==='openrouter');
/** Welches Modell der Liste geantwortet hat. OpenRouter hängt manchmal ein Datum an. */
const gemeldetesModell=(ids,name)=>ids.find(id=>nameBei(id)===name)??ids.find(id=>name.startsWith(nameBei(id)))??ids[0];
/**
 * Fragt über n8n. Fällt ein Modell aus, nimmt OpenRouter von selbst das nächste der Liste. Scheitert die ganze Anfrage
 * (falsche Kennung, zu wenig Guthaben für das große Modell, leere Antwort), fragt das Panel noch einmal nur die letzte Reserve.
 * `erreicht:false` heißt: n8n selbst war nicht da.
 */
async function frageKurz(env,ids,rolle,nachrichten,{maxTokens,ende},verbucht){
  let status=0;
  for(const wahl of ids.length>1?[ids,[ids.at(-1)]]:[ids]){
    // Der erste Versuch lässt Zeit für die Reserve übrig.
    const rest=ende-Date.now(),sekunden=Math.min(130,Math.floor(rest*(wahl.length>1?0.7:1)/1000));if(sekunden<5)break;
    const r=await frageUeberN8n(env,{modelle:wahl.map(nameBei),nachrichten,maxTokens,sekunden,denken:DENKEN[rolle]??'medium'},(sekunden+5)*1000);
    if(!r.ok||!Number.isInteger(r.antwort.status))return {erreicht:false,grund:r.fehler??'Der Workflow in n8n antwortet anders als erwartet.'};
    const a=r.antwort,modell=gemeldetesModell(wahl,String(a.modell??'')),text=String(a.text??'').trim();status=a.status;
    const gut=status===200&&text!=='',dollar=await verbucht(modell,{fehler:gut?0:1,ein:Number(a.ein)||0,aus:Number(a.aus)||0,kosten:Number.isFinite(a.kosten)?a.kosten:null});
    // Quellen kommen aus der Websuche des Modells, nicht aus seinem Text.
    if(gut)return {erreicht:true,text,modell,dollar,quellen:(Array.isArray(a.quellen)?a.quellen:[]).filter(q=>typeof q==='string'&&/^https:\/\/[^\s"'<>]{4,300}$/.test(q)).slice(0,5)};
    // Ein falscher Schlüssel gilt für alle Modelle.
    if(status===401)break;
  }
  return {erreicht:true,fehler:fehlertextN8n(status),status};
}
/** Fragt über den eigenen Router auf dem Server. */
async function frageRouter(env,p,ids,rolle,nachrichten,{maxTokens,ende,schema},verbucht){
  const schluessel=routerSchluessel(await geheimnisse(env),p.id,ROLLEN[rolle].bereich),[haupt,...reserve]=ids;let antwort,wert;
  try{
    antwort=await (env.KI_ROUTER_ADAPTER??fetch)(ROUTER+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+schluessel},body:JSON.stringify({model:haupt,...(reserve.length?{fallbacks:reserve}:{}),messages:nachrichten,max_tokens:maxTokens,...(schema?{response_format:{type:'json_schema',json_schema:{name:'auswahl',strict:true,schema}}}:{})}),signal:AbortSignal.timeout(Math.max(1000,ende-Date.now()))});
    wert=await antwort.json().catch(()=>null);
  }catch{await verbucht(haupt,{fehler:1});return {fehler:'Der KI-Router ist nicht erreichbar. Panel, Webseite und Konfigurator laufen weiter.',status:503};}
  const inhalt=wert?.choices?.[0]?.message?.content;
  if(!antwort.ok||typeof inhalt!=='string'||!inhalt.trim()){await verbucht(haupt,{fehler:1});return {fehler:antwort.ok?LEER:fehlertext(antwort.status),status:antwort.status};}
  const weg=wert.extra_fields?.routing_info,gemeldet=weg?.provider&&weg?.model?weg.provider+'/'+weg.model:haupt,modell=ids.includes(gemeldet)?gemeldet:haupt;
  return {text:inhalt.trim(),modell,dollar:await verbucht(modell,{ein:Number(wert.usage?.prompt_tokens)||0,aus:Number(wert.usage?.completion_tokens)||0})};
}
/**
 * Ein Modell über seine Rolle fragen. Die Rolle bestimmt Modell, Reserve, Weg und Budget. Nichts davon kommt vom Aufrufer.
 * @returns {Promise<{text:string,modell:string,dollar:number,weg:string,quellen:string[]}>}
 */
// maxTokens zählt auch das Nachdenken des Modells. Muse Ember brauchte im Test bis zu 2.431 Tokens, zu knapp heißt leere Antwort.
export async function frage(env,p,rolle,nachrichten,{maxTokens=1500,timeoutMs=130000,schema=null,now=Date.now()}={}){
  need(Object.hasOwn(ROLLEN,rolle),'Unbekannte Rolle.');
  const liste=new Map((await modelle(env)).map(m=>[m.id,m])),ids=(await rollen(env))[rolle],bereich=ROLLEN[rolle].bereich;
  need(!ROLLEN[rolle].eu||ids.every(id=>ANBIETER[anbieterVon(id)].eu),'Kundendaten dürfen nur an EU-Anbieter gehen.',409);
  if(await monatMikro(env,p.id,now)/1e4>=p.budgetCent)throw new AppError('Das Monatsbudget für „'+p.name+'“ ist erreicht. Unter „Projekt“ kannst du es ändern.',402);
  if(await bereichMikro(env,p.id,bereich,now)/1e4>=(await grenzen(env))[bereich])throw new AppError('Das Monatsbudget für „'+BEREICHE[bereich].name+'“ ist erreicht. Unter „Modelle & Kosten“ kannst du es ändern.',402);
  /** Zählt jeden Versuch. OpenRouter nennt die echten Kosten, sonst rechnet das Panel mit den Preisen der Liste. */
  const verbucht=async(modell,{fehler=0,ein=0,aus=0,kosten:echt=null})=>{
    const m=liste.get(modell),mikro=Math.max(0,Math.ceil(echt===null?ein*m.ein+aus*m.aus:echt*1e6-1e-6));
    await zaehle(env,p.id,rolle,modell,{fehler,ein,aus,mikro},now);return mikro/1e6;
  };
  const ende=Date.now()+timeoutMs,optionen={maxTokens,ende,schema},kurz=!schema&&darfUeberN8n(rolle,ids)?await n8nWeg(env):null;let r=null,weg='router';
  if(kurz?.bereit){
    weg='n8n';r=await frageKurz(env,ids,rolle,nachrichten,optionen,verbucht);
    if(!r.erreicht){
      // n8n ist weg: Mit einem eigenen Schlüssel im Panel springt der Router ein. Sonst klar sagen, was fehlt.
      if((await leseCp(env,'anbieter',{})).openrouter&&ende-Date.now()>5000){weg='router';r=null;}
      else{await verbucht(ids[0],{fehler:1});r={fehler:r.grund+' Panel, Webseite und Konfigurator laufen weiter.',status:503};}
    }
  }
  r??=await frageRouter(env,p,ids,rolle,nachrichten,optionen,verbucht);
  if(kurz&&!kurz.bereit&&(r.status===401||r.status===403))r.fehler=kurz.grund+' Ohne n8n braucht der Copilot einen eigenen Schlüssel unter „Modelle & Kosten“.';
  if(r.fehler)throw new AppError(r.fehler,r.status===402||r.status===503?r.status:502);
  if(p.budgetCent>0&&await monatMikro(env,p.id,now)/1e4>=p.budgetCent*0.8)await zurPruefliste(env,{schluessel:'copilot-budget:'+p.id+':'+berlinTag(now).slice(0,7),art:'technik',titel:'KI-Budget fast erreicht: '+p.name,grund:'Über 80 % des Monatsbudgets sind verbraucht. Bei 100 % stoppt der Copilot von selbst.'});
  return {text:r.text,modell:liste.get(r.modell).name,dollar:r.dollar,weg,quellen:r.quellen??[]};
}
const TESTPAUSE=60_000;
/** Prüft den ganzen Weg mit einem festen Satz ohne Daten. Höchstens einmal je Minute, kostet deutlich unter einem Cent. */
export async function testeWeg(env){
  const alt=await leseCp(env,'wegtest',null);if(alt&&Date.now()-Date.parse(alt.zeit)<TESTPAUSE)return alt;
  const p=(await projekte(env)).find(x=>x.status==='aktiv');need(p,'Es gibt kein aktives Projekt.',409);
  const start=Date.now();let e;
  try{const r=await frage(env,p,'koordinator',[{role:'user',content:'Verbindungstest. Antworte nur mit dem Wort: Bereit.'}],{maxTokens:1200,timeoutMs:60000});e={ok:true,modell:r.modell,weg:r.weg,dollar:r.dollar,fehler:''};}
  catch(error){e={ok:false,modell:'',weg:'',dollar:0,fehler:error instanceof AppError?error.message:'Der Test ist fehlgeschlagen.'};}
  const ergebnis={zeit:jetzt(),sekunden:Math.round((Date.now()-start)/100)/10,...e};await setzeCp(env,'wegtest',ergebnis).run();return ergebnis;
}
/** Stand für die Einstellungen. Schlüssel stehen nie darin, nur ob sie hinterlegt sind. */
export async function routerStand(env){
  const anbieter=await leseCp(env,'anbieter',{}),plan=await rollen(env),weg=await n8nWeg(env);let laeuft=false;
  try{laeuft=(await (env.KI_ROUTER_ADAPTER??fetch)(ROUTER+'/health',{signal:AbortSignal.timeout(2500)})).ok;}catch{/* aus */}
  return {laeuft,weg:{...weg,test:await leseCp(env,'wegtest',null)},kundenWeg:{...await kundenWeg(env),bereit:await euBereit(env)},anbieter:Object.entries(ANBIETER).map(([id,a])=>({id,name:a.name,eu:a.eu,hinweis:a.hinweis,hinterlegt:Boolean(anbieter[id]),ueberN8n:id==='openrouter'&&weg.bereit})),
    rollen:Object.entries(ROLLEN).map(([id,r])=>({id,name:r.name,hinweis:r.hinweis,modelle:plan[id],bereit:weg.bereit&&darfUeberN8n(id,plan[id])||plan[id].some(m=>anbieter[anbieterVon(m)])})),
    modelle:(await modelle(env)).map(m=>({...m,eu:ANBIETER[anbieterVon(m.id)].eu})),grenzen:Object.entries(await grenzen(env)).map(([id,cent])=>({id,name:BEREICHE[id].name,cent})),aufgabeCent:await aufgabeCent(env),
    eigeneRollen:Object.keys(await leseCp(env,'rollen',{})).length>0};
}
