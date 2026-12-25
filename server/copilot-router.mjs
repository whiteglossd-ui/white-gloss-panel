// Copilot: Modell-Rollen und Verbindung zum eigenen KI-Router (Bifrost) auf demselben Server.
// Das Panel ist die einzige Stelle mit Schlüsseln und Modellen. Es schreibt dem Router eine fertige Konfiguration,
// der Router übernimmt sie von selbst. Fällt der Router aus, laufen Panel, Webseite und Konfigurator unverändert weiter.
import {createHmac,randomBytes} from 'node:crypto';
import {chmod,mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {AppError,need} from '../src/domain.mjs';
import {protect,unprotect} from '../src/worker.mjs';
import {jetzt,protokoll,zurPruefliste} from './ki-zentrale-speicher.mjs';
import {berlinTag} from './ki-zentrale-wert.mjs';
import {leseCp,projekt,projekte,setzeCp,text} from './copilot-speicher.mjs';

/** Der Router hängt /v1/chat/completions selbst an die Adresse. `eu`: Daten bleiben laut Anbieter in der EU und werden nicht gespeichert. Nur solche Anbieter dürfen Kundendaten bekommen. */
export const ANBIETER=Object.freeze({
  openrouter:{name:'OpenRouter',eu:false,adresse:'https://openrouter.ai/api',eigen:false,hinweis:'Für Aufgaben ohne Kundendaten.'},
  eurouter:{name:'EUrouter',eu:true,adresse:'https://api.eurouter.ai/api',eigen:true,hinweis:'Einziger Weg für Kundendaten. Erst nach deiner Datenschutz-Freigabe nutzen.'}
});
/** Jeder Bereich hat je Projekt einen eigenen, begrenzten Router-Schlüssel. */
export const BEREICHE=Object.freeze({copilot:{name:'Copilot',startCent:500},berichte:{name:'Texte und Berichte',startCent:200},programmierung:{name:'Schwere Aufgaben',startCent:300},foto:{name:'Fotoerkennung',startCent:200},kunde:{name:'Kundenhilfe',startCent:500}});
export const ROLLEN=Object.freeze({
  koordinator:{name:'Koordinator',bereich:'copilot',hinweis:'Plant, verteilt Aufgaben und antwortet dir.'},
  pruefer:{name:'Prüfer',bereich:'copilot',hinweis:'Prüft Ergebnisse, bevor ein Auftrag fertig ist.'},
  helfer:{name:'Helfer',bereich:'berichte',hinweis:'Günstig, für Texte und Zusammenfassungen.'},
  stark:{name:'Schwere Aufgaben',bereich:'programmierung',hinweis:'Teurer, nur wenn der Helfer nicht reicht.'},
  foto:{name:'Fotos',bereich:'foto',hinweis:'Erkennt Autos auf Bildern.',bild:true},
  kunde:{name:'Kundendaten',bereich:'kunde',hinweis:'Nur Anbieter mit EU-Verarbeitung.',eu:true}
});
/** Startliste. Preise in US-Dollar je 1 Mio. Tokens, abgelesen am 25.12.2026 bei OpenRouter und EUrouter. */
export const START_MODELLE=Object.freeze([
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
export const START_ROLLEN=Object.freeze({
  koordinator:['openrouter/anthropic/claude-sonnet-5.6','openrouter/mistralai/mistral-large-4-0'],
  pruefer:['openrouter/anthropic/claude-sonnet-5.6','openrouter/mistralai/mistral-large-4-0'],
  helfer:['openrouter/mistralai/mistral-small-2603','openrouter/anthropic/claude-haiku-5.5'],
  stark:['openrouter/anthropic/claude-opus-5.6','openrouter/anthropic/claude-sonnet-5.6'],
  foto:['openrouter/mistralai/mistral-small-2603','openrouter/anthropic/claude-haiku-5.5'],
  kunde:['eurouter/mistral-small-4','eurouter/ministral-3-14b']
});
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
export async function kosten(env,p,now=Date.now()){
  const zeilen=(await env.DB.prepare('SELECT rolle,modell,SUM(aufrufe) aufrufe,SUM(fehler) fehler,SUM(mikro) mikro FROM cp_kosten WHERE projekt=? AND tag>=? GROUP BY rolle,modell ORDER BY mikro DESC').bind(p.id,berlinTag(now).slice(0,8)+'01').all()).results,mikro=zeilen.reduce((n,z)=>n+Number(z.mikro),0);
  return {monat:berlinTag(now).slice(0,7),dollar:mikro/1e6,budgetDollar:p.budgetCent/100,warnung:p.budgetCent>0&&mikro/1e4>=p.budgetCent*0.8,zeilen:zeilen.map(z=>({rolle:ROLLEN[z.rolle]?.name??z.rolle,modell:z.modell,aufrufe:z.aufrufe,fehler:z.fehler,dollar:z.mikro/1e6}))};
}

// ---------- Aufruf ----------
function fehlertext(status){
  if(status===402)return 'Das Monatsbudget für diesen Bereich ist erreicht. Der Router hat gestoppt.';
  if(status===401||status===403)return 'Der Router lehnt den Zugang ab. Meist fehlt der Schlüssel eines Anbieters unter „Einstellungen“.';
  if(status===429)return 'Alle Modelle sind gerade ausgelastet. Bitte in einer Minute noch einmal.';
  return 'Kein Modell hat geantwortet, auch nicht die Reserve (Fehler '+status+').';
}
/**
 * Ein Modell über seine Rolle fragen. Die Rolle bestimmt Modell, Reserve, Schlüssel und Budget. Nichts davon kommt vom Aufrufer.
 * @returns {Promise<{text:string,modell:string,dollar:number}>}
 */
// maxTokens zählt auch das Nachdenken des Modells. Muse Ember brauchte im Test bis zu 2.431 Tokens, zu knapp heißt leere Antwort.
export async function frage(env,p,rolle,nachrichten,{maxTokens=1500,timeoutMs=130000,schema=null,now=Date.now()}={}){
  need(Object.hasOwn(ROLLEN,rolle),'Unbekannte Rolle.');
  const liste=new Map((await modelle(env)).map(m=>[m.id,m])),[haupt,...reserve]=(await rollen(env))[rolle];
  need(!ROLLEN[rolle].eu||[haupt,...reserve].every(id=>ANBIETER[anbieterVon(id)].eu),'Kundendaten dürfen nur an EU-Anbieter gehen.',409);
  if(await monatMikro(env,p.id,now)/1e4>=p.budgetCent)throw new AppError('Das Monatsbudget für „'+p.name+'“ ist erreicht. Unter „Projekt“ kannst du es ändern.',402);
  const schluessel=routerSchluessel(await geheimnisse(env),p.id,ROLLEN[rolle].bereich);
  let antwort,wert;
  try{
    antwort=await (env.KI_ROUTER_ADAPTER??fetch)(ROUTER+'/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+schluessel},body:JSON.stringify({model:haupt,...(reserve.length?{fallbacks:reserve}:{}),messages:nachrichten,max_tokens:maxTokens,...(schema?{response_format:{type:'json_schema',json_schema:{name:'auswahl',strict:true,schema}}}:{})}),signal:AbortSignal.timeout(timeoutMs)});
    wert=await antwort.json().catch(()=>null);
  }catch{await zaehle(env,p.id,rolle,haupt,{fehler:1},now);throw new AppError('Der KI-Router ist nicht erreichbar. Panel, Webseite und Konfigurator laufen weiter.',503);}
  const inhalt=wert?.choices?.[0]?.message?.content;
  if(!antwort.ok||typeof inhalt!=='string'||!inhalt.trim()){await zaehle(env,p.id,rolle,haupt,{fehler:1},now);throw new AppError(antwort.ok?'Das Modell hat leer geantwortet. Bitte noch einmal versuchen.':fehlertext(antwort.status),antwort.status===402?402:502);}
  const weg=wert.extra_fields?.routing_info,gemeldet=weg?.provider&&weg?.model?weg.provider+'/'+weg.model:haupt,modell=liste.has(gemeldet)?gemeldet:haupt,m=liste.get(modell);
  const ein=Number(wert.usage?.prompt_tokens)||0,aus=Number(wert.usage?.completion_tokens)||0,mikro=Math.ceil(ein*m.ein+aus*m.aus);
  await zaehle(env,p.id,rolle,modell,{ein,aus,mikro},now);
  if(p.budgetCent>0&&await monatMikro(env,p.id,now)/1e4>=p.budgetCent*0.8)await zurPruefliste(env,{schluessel:'copilot-budget:'+p.id+':'+berlinTag(now).slice(0,7),art:'technik',titel:'KI-Budget fast erreicht: '+p.name,grund:'Über 80 % des Monatsbudgets sind verbraucht. Bei 100 % stoppt der Copilot von selbst.'});
  return {text:inhalt.trim(),modell:m.name,dollar:mikro/1e6};
}
/** Stand für die Einstellungen. Schlüssel stehen nie darin, nur ob sie hinterlegt sind. */
export async function routerStand(env){
  const anbieter=await leseCp(env,'anbieter',{}),plan=await rollen(env);let laeuft=false;
  try{laeuft=(await (env.KI_ROUTER_ADAPTER??fetch)(ROUTER+'/health',{signal:AbortSignal.timeout(2500)})).ok;}catch{/* aus */}
  return {laeuft,kundenWeg:{...await kundenWeg(env),bereit:await euBereit(env)},anbieter:Object.entries(ANBIETER).map(([id,a])=>({id,name:a.name,eu:a.eu,hinweis:a.hinweis,hinterlegt:Boolean(anbieter[id])})),
    rollen:Object.entries(ROLLEN).map(([id,r])=>({id,name:r.name,hinweis:r.hinweis,modelle:plan[id],bereit:plan[id].some(m=>anbieter[anbieterVon(m)])})),
    modelle:(await modelle(env)).map(m=>({...m,eu:ANBIETER[anbieterVon(m.id)].eu})),grenzen:Object.entries(await grenzen(env)).map(([id,cent])=>({id,name:BEREICHE[id].name,cent}))};
}
