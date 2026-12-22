// Etappe 3: Veröffentlichte Fassung für die Webseite (server-zu-server). Protokoll white-gloss-fassung/v1.
// Signiert mit dem Website-Schlüssel (HMAC-SHA-256 über den exakten Text, wie der Katalog-Kanal).
// Nur mit eingeschaltetem Schalter erreichbar; sonst behandelt application.mjs den Pfad wie jeden unbekannten.
// Solange das V10-Gate zu ist, ist „live“ immer null: Die Webseite bleibt bei ihren Live-Preisen 149/349/899 €.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {configuration} from '../src/worker.mjs';

export const FASSUNG_PROTOCOL='white-gloss-fassung/v1';
export const FASSUNG_HEADER='x-white-gloss-fassung';
const json=(value,status)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const digest=value=>createHash('sha256').update(value).digest();

/**
 * Baut den Text, den die Webseite prüft. Gate zu schlägt jede Freigabe.
 * @param {{release:any,gateOpen:boolean,issuedAt:string}} input
 */
export function fassungBody({release,gateOpen,issuedAt}){
  const live=gateOpen&&release?{revision:release.revision,payloadHash:release.payloadHash,publishedAt:release.publishedAt,priceModel:release.priceModel}:null;
  return JSON.stringify({protocol:FASSUNG_PROTOCOL,issuedAt,gate:{open:gateOpen===true},live});
}

/** @param {string} raw @param {string} secret */
export function signFassung(raw,secret){
  if(typeof secret!=='string'||secret.length<32)throw new Error('Website-Schlüssel fehlt oder ist zu kurz.');
  return createHmac('sha256',secret).update(raw).digest('hex');
}

/** @param {any} env @param {Request} request */
export async function handleWebsiteFassung(env,request){
  if(request.method!=='GET')return json({error:'Nur GET erlaubt.'},405);
  // Ein Browser kennt den Website-Schlüssel nicht und hat hier nichts zu suchen.
  if(request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Nur Serverzugriff erlaubt.'},403);
  const config=await configuration(env,['hubKey']),expected=String(config.hubKey??''),match=/^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get('authorization')??'');
  if(expected.length<32)return json({error:'Website-Verbindung ist nicht konfiguriert.'},503);
  if(!match||!timingSafeEqual(digest(expected),digest(match[1])))return json({error:'Website-Zugang ungültig.'},401);
  // Fehlerzustand beim Start: keine Fassung ausliefern, die Webseite behält ihre letzte gültige Lesekopie.
  if(env.datenkernStatus?.state!=='an')return json({error:'Die Panel-Zentrale ist gerade nicht bereit.'},503);
  const {V10_LIVE_GATE,loadLiveRelease}=await import('../src/datenkern.mjs');
  const release=await loadLiveRelease(env.DB);
  const raw=fassungBody({release,gateOpen:V10_LIVE_GATE.open,issuedAt:new Date().toISOString()});
  return new Response(raw,{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',[FASSUNG_HEADER]:signFassung(raw,expected)}});
}
