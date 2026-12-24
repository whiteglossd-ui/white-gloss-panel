// KI-Zentrale: austauschbarer Wertdienst im Schattenmodus. Reihenfolge: eigener Eintrag, Zwischenspeicher, dann Dienst.
// Es ist kein Anbieter beauftragt: Ohne `env.WERT_ADAPTER` gibt es nur eigene Einträge aus dem Panel.
// Ein Ausfall, eine Zeitüberschreitung oder eine falsche Antwort hält nie eine Anfrage auf und wird nie geraten.
import {pruefeWert,sonderfahrzeug,wertSchluessel} from './ki-zentrale-regeln.mjs';
import {BUDGET_START,leseEinstellung,leseSchalter} from './ki-zentrale-speicher.mjs';

const ZEITGRENZE=4000,PAUSE=3600_000,FEHLER_BIS_PAUSE=3;
const berlin=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'});
export const berlinTag=(now=Date.now())=>berlin.format(new Date(now));
/** Fehlerfolge je laufendem Programm. Nach drei Ausfällen pausiert der Dienst eine Stunde. @type {WeakMap<object,{fehler:number,bis:number}>} */
const pausen=new WeakMap();

/** Verbrauch zählen, auch bei Fehlern: Ein fehlgeschlagener Abruf kann trotzdem Geld kosten. */
export const zaehleKosten=(env,dienst,{fehler=0,cent=0,now=Date.now()}={})=>env.DB.prepare('INSERT INTO kz_kosten(tag,dienst,aufrufe,fehler,cent) VALUES(?,?,1,?,?) ON CONFLICT(tag,dienst) DO UPDATE SET aufrufe=aufrufe+1,fehler=fehler+excluded.fehler,cent=cent+excluded.cent').bind(berlinTag(now),dienst,fehler,cent).run();
export async function budgetFrei(env,dienst,now=Date.now()){
  const budget={...BUDGET_START,...await leseEinstellung(env,'budget',{})},tag=berlinTag(now);
  const heute=await env.DB.prepare('SELECT COALESCE(SUM(aufrufe),0) n FROM kz_kosten WHERE tag=? AND dienst=?').bind(tag,dienst).first();
  const monat=await env.DB.prepare('SELECT COALESCE(SUM(cent),0) n FROM kz_kosten WHERE tag>=?').bind(tag.slice(0,8)+'01').first();
  return Number(heute.n)<budget.aufrufeTag&&Number(monat.n)<budget.centMonat;
}
async function mitZeitgrenze(aufruf,ms){
  const abbruch=new AbortController();let timer;
  const grenze=new Promise((_,reject)=>{timer=setTimeout(()=>{abbruch.abort();reject(new Error('Zeitüberschreitung'));},ms);});
  try{return await Promise.race([aufruf(abbruch.signal),grenze]);}finally{clearTimeout(timer);}
}
/**
 * @param {any} env @param {any} fahrzeug @param {any} regel @param {{now?:number}} [options]
 * @returns {Promise<{status:'eigen'|'speicher'|'dienst'|'aus'|'kein_dienst'|'budget'|'pause'|'ausfall'|'unbekannt',wert:any}>}
 */
export async function holeWert(env,fahrzeug,regel,{now=Date.now()}={}){
  const ohne=status=>({status,wert:null});
  if(!fahrzeug.marke||!fahrzeug.modell)return ohne('unbekannt');
  const eigen=sonderfahrzeug(regel,fahrzeug);
  if(eigen&&eigen.wertVonEur!==null)return {status:'eigen',wert:pruefeWert({vonEur:eigen.wertVonEur,bisEur:eigen.wertBisEur,sicherheit:eigen.sicherheit,quelle:eigen.quelle,stand:eigen.stand})};
  if(!(await leseSchalter(env)).wertdienst)return ohne('aus');
  const adapter=env.WERT_ADAPTER;if(!adapter)return ohne('kein_dienst');
  const schluessel=adapter.id+'|'+wertSchluessel(fahrzeug),alt=await env.DB.prepare('SELECT wert,geholt_am FROM kz_wert_speicher WHERE schluessel=?').bind(schluessel).first();
  if(alt&&now-Date.parse(alt.geholt_am)<regel.wertGueltigTage*86400000){const wert=pruefeWert(JSON.parse(alt.wert));if(wert)return {status:'speicher',wert};}
  const pause=pausen.get(adapter);if(pause&&pause.fehler>=FEHLER_BIS_PAUSE&&pause.bis>now)return ohne('pause');
  if(!await budgetFrei(env,adapter.id,now))return ohne('budget');
  let roh=null,fehler=0;
  // Nur Marke, Modell und Baujahr gehen hinaus, nie Name, Kennzeichen oder Fahrgestellnummer.
  try{roh=await mitZeitgrenze(signal=>adapter.lookup({marke:fahrzeug.marke,modell:fahrzeug.modell,baujahr:fahrzeug.baujahr},{signal}),adapter.timeoutMs??ZEITGRENZE);}catch{fehler=1;}
  await zaehleKosten(env,adapter.id,{fehler,cent:Number.isInteger(adapter.centJeAufruf)?adapter.centJeAufruf:0,now});
  if(fehler){pausen.set(adapter,{fehler:(pause?.fehler??0)+1,bis:now+PAUSE});return ohne('ausfall');}
  pausen.delete(adapter);
  const wert=pruefeWert(roh);if(!wert)return ohne('unbekannt');
  await env.DB.prepare('INSERT INTO kz_wert_speicher(schluessel,wert,geholt_am) VALUES(?,?,?) ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert,geholt_am=excluded.geholt_am').bind(schluessel,JSON.stringify(wert),new Date(now).toISOString()).run();
  return {status:'dienst',wert};
}
