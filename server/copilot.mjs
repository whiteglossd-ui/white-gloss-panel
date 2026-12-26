// Copilot: Einstieg für das Panel. Schnittstelle /api/copilot (nur Lars) und eigene Seite /copilot.
import {need} from '../src/domain.mjs';
import {GEDAECHTNIS_ARTEN,PROJEKT_VORLAGEN,WERKZEUGE,archiviereProjekt,entferneVorlage,gedaechtnis,legeProjektAn,leseCp,merke,projekt,projekte,schreibe,setzeCp,setzeGedaechtnis,speichereClaude,speichereProjekt,speichereVorlage,text,verlauf,vorlagen,legeUnterchatAn,schliesseUnterchat,uebergibUnterchat,unterchats} from './copilot-speicher.mjs';
import {erneuereSchluessel,gleicheRouterAb,kosten,neuesModell,routerStand,setzeKundenWeg,speichereAnbieter,speichereAufgabe,speichereGrenzen,speichereRolle,standardRollen,testeWeg} from './copilot-router.mjs';
import {arbeitetGerade,auftraege,beende,entscheideFreigabe,freigaben,legeAuftragAn,sprich,weiter} from './copilot-ablauf.mjs';
import {brecheLaeufeAb,letzterLauf} from './copilot-lauf.mjs';
import {protokoll} from './ki-zentrale-speicher.mjs';

export {copilotSchema} from './copilot-speicher.mjs';
const PREFIX='/api/copilot';
const SEITEN=new Map([['/copilot','/copilot.html'],['/copilot.html','/copilot.html'],['/copilot.js','/copilot.js'],['/copilot-rahmen.js','/copilot-rahmen.js'],['/copilot.css','/copilot.css']]);
export const isCopilotPath=path=>path===PREFIX||path.startsWith(PREFIX+'/');
export const isCopilotSeite=path=>SEITEN.has(path);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});

export async function copilotSeite(env,request,{isOwner}){
  if(!isOwner)return json({error:'Seite nicht gefunden.'},404);
  if(request.method!=='GET')return json({error:'Nur GET erlaubt.'},405);
  const ziel=new URL(request.url);ziel.pathname=SEITEN.get(ziel.pathname)??'';ziel.search='';return env.ASSETS.fetch(new Request(ziel));
}
/** Alles, was die Seite für ein Projekt braucht, in einem Abruf. */
async function stand(env,id,rohChat=''){
  const alle=await projekte(env),p=alle.find(x=>x.id===id&&x.status==='aktiv')??alle.find(x=>x.status==='aktiv');need(p,'Es gibt kein aktives Projekt.',409);
  // Ein fremder oder geschlossener Unterchat fällt auf den Hauptchat zurück.
  const offeneChats=(await unterchats(env,p.id)).filter(c=>c.status==='offen'),chat=offeneChats.some(c=>c.id===rohChat)?String(rohChat):'';
  const [merkt,muster,gespraech,liste,offen,geld,lauf]=await Promise.all([gedaechtnis(env,p.id),vorlagen(env,p.id),verlauf(env,p.id,60,chat),auftraege(env,p.id),freigaben(env,p.id),kosten(env,p),letzterLauf(env,p.id)]);
  return {projekte:alle.map(({id:kennung,name,status})=>({id:kennung,name,status})),projekt:p,gedaechtnis:merkt,arten:GEDAECHTNIS_ARTEN,vorlagen:muster,verlauf:gespraech,auftraege:liste,freigaben:offen,kosten:geld,werkzeuge:WERKZEUGE,projektVorlagen:PROJEKT_VORLAGEN,arbeitet:arbeitetGerade(p.id),lauf,chat,unterchats:offeneChats.map(({id:kennung,titel})=>({id:kennung,titel}))};
}
const einstellungen=async env=>({...await routerStand(env),anweisung:await leseCp(env,'anweisung','')});
/** @type {Record<string,(env:any,input:any)=>Promise<any>>} */
const SCHREIBEN={
  sprechen:async(env,i)=>{await sprich(env,i);return stand(env,i.projekt,i.chat);},
  'unterchat/anlegen':async(env,i)=>{
    const p=await projekt(env,i.projekt);need(!arbeitetGerade(p.id),'Der Copilot antwortet gerade noch.',409);
    const c=await legeUnterchatAn(env,p.id,i.titel);if(String(i.text??'').trim())await sprich(env,{projekt:p.id,chat:c.id,text:i.text,anhaenge:undefined});
    return stand(env,p.id,c.id);
  },
  'unterchat/schliessen':async(env,i)=>{const p=await projekt(env,i.projekt);await schliesseUnterchat(env,p.id,i.chat);return stand(env,p.id);},
  'unterchat/uebergeben':async(env,i)=>{const p=await projekt(env,i.projekt);await uebergibUnterchat(env,p.id,i.chat);return stand(env,p.id);},
  /** Direkter Programmierauftrag ohne KI-Planung: ein Schritt für Claude Code, danach die Freigabe. */
  'auftrag/claude':async(env,i)=>{
    const p=await projekt(env,i.projekt),a=await legeAuftragAn(env,p,{titel:i.titel,ziel:i.titel,schritte:[{wer:'claude',titel:i.titel,anweisung:i.text,repo:i.repo}]});
    await schreibe(env,p.id,'copilot','Auftrag '+a.kennung+' ist vorbereitet. Er startet erst mit deiner Freigabe.',{auftrag:a.id,ohneKi:true});return stand(env,p.id);},
  'auftrag/weiter':async(env,i)=>{const a=await weiter(env,i);return stand(env,a.projekt);},
  'auftrag/beenden':async(env,i)=>{const a=await beende(env,i);return stand(env,a.projekt);},
  freigabe:async(env,i)=>{const a=await entscheideFreigabe(env,i);return stand(env,a.projekt);},
  'projekt/anlegen':async(env,i)=>{const p=await legeProjektAn(env,i);await gleicheRouterAb(env);return stand(env,p.id);},
  'projekt/speichern':async(env,i)=>{const p=await speichereProjekt(env,i);await gleicheRouterAb(env);return stand(env,p.id);},
  'projekt/archiv':async(env,i)=>{await archiviereProjekt(env,i);await gleicheRouterAb(env);return stand(env,null);},
  'projekt/claude':async(env,i)=>{const p=await speichereClaude(env,i);return stand(env,p.id);},
  'gedaechtnis/merken':async(env,i)=>{const p=await projekt(env,i.projekt);await merke(env,{projekt:p.id,text:i.text,art:i.art});return stand(env,p.id);},
  'gedaechtnis/entscheiden':async(env,i)=>{const p=await projekt(env,i.projekt);await setzeGedaechtnis(env,{...i,projekt:p.id});return stand(env,p.id);},
  'vorlage/speichern':async(env,i)=>{const p=await projekt(env,i.projekt);await speichereVorlage(env,{...i,projekt:p.id});return stand(env,p.id);},
  'vorlage/entfernen':async(env,i)=>{const p=await projekt(env,i.projekt);await entferneVorlage(env,{...i,projekt:p.id});return stand(env,p.id);},
  anbieter:async(env,i)=>{await speichereAnbieter(env,i);return einstellungen(env);},
  rolle:async(env,i)=>{await speichereRolle(env,i);return einstellungen(env);},
  modell:async(env,i)=>{await neuesModell(env,i);return einstellungen(env);},
  grenzen:async(env,i)=>{await speichereGrenzen(env,i.grenzen??{});if(i.aufgabeCent!==undefined)await speichereAufgabe(env,i.aufgabeCent);return einstellungen(env);},
  'rollen/standard':async env=>{await standardRollen(env);return einstellungen(env);},
  kundenweg:async(env,i)=>{await setzeKundenWeg(env,i);return einstellungen(env);},
  anweisung:async(env,i)=>{await env.DB.batch([setzeCp(env,'anweisung',text(i.text,2000,'Anweisung',{leer:true})),protokoll(env,'betreiber','Koordinator-Anweisung geändert','copilot')]);return einstellungen(env);},
  'router/schluessel':async env=>{await erneuereSchluessel(env);return einstellungen(env);},
  test:async env=>{await testeWeg(env);return einstellungen(env);}
};
/** @param {any} env @param {Request} request @param {{isOwner:boolean}} who */
export async function handleCopilot(env,request,{isOwner}){
  need(isOwner,'Nur für den Betreiber.',403);const url=new URL(request.url),name=url.pathname.slice(PREFIX.length+1);
  if(request.method==='GET'){
    if(name==='stand')return json(await stand(env,url.searchParams.get('projekt'),url.searchParams.get('chat')??''));
    // Der Live-Stand: welche KI gerade arbeitet. Klein und schnell, die Seite fragt ihn oft ab.
    if(name==='lauf'){const p=await projekt(env,url.searchParams.get('projekt'));return json({arbeitet:arbeitetGerade(p.id),lauf:await letzterLauf(env,p.id)});}
    need(name==='einstellungen','Funktion nicht gefunden.',404);return json(await einstellungen(env));
  }
  need(request.method==='POST','Nur GET oder POST erlaubt.',405);need(Object.hasOwn(SCHREIBEN,name),'Funktion nicht gefunden.',404);
  need(request.headers.get('origin')===env.PANEL_ORIGIN,'Ungültiger Ursprung.',403);need(request.headers.get('content-type')?.startsWith('application/json'),'JSON erforderlich.',415);
  // Nur eine Nachricht mit Anhang darf groß sein.
  const roh=await request.text();need(roh.length<=(name==='sprechen'?12_000_000:40000),'Anfrage zu groß.',413);let input;try{input=JSON.parse(roh);}catch{input=null;}
  need(input&&typeof input==='object'&&!Array.isArray(input),'Ungültige Eingabe.');return json(await SCHREIBEN[name](env,input));
}
/** Beim Start: Der Router bekommt den aktuellen Stand. Ein Fehler hier hält das Panel nie auf. */
export async function copilotStart(env){await brecheLaeufeAb(env).catch(()=>null);try{await gleicheRouterAb(env);}catch(error){console.warn('Copilot: Router-Konfiguration nicht geschrieben ('+(error?.code??error?.name??'Fehler')+').');}}
