// Etappe 3: Veröffentlichte Fassung für die Webseite (server-zu-server). Protokoll white-gloss-fassung/v2.
// Etappe 7 (O-6-1): v2 trägt zusätzlich „karten“ (Erklärung und Foto je Preis-Eintrag aus dem Editor). Fotos holt die Webseite
// einzeln über /api/website/medien/:sha256, nur Karten-Fotos der Live-Fassung, nur bei offenem V10-Gate.
// Signiert mit dem Website-Schlüssel (HMAC-SHA-256 über den exakten Text, wie der Katalog-Kanal).
// Nur mit eingeschaltetem Schalter erreichbar; sonst behandelt application.mjs den Pfad wie jeden unbekannten.
// Ohne veröffentlichte Freigabe (oder bei geschlossenem V10-Gate) ist „live“ null: Die Webseite nutzt ihre eingebauten V10-Preise.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {configuration} from '../src/worker.mjs';
import {FRAGEN_PATTERN} from '../src/konfigurator-fragen.mjs';
import {KONFIGURATOR_PAGE_PATH,KONFIGURATOR_PREFIX,KONFIGURATOR_TEXT_PATTERN} from '../src/konfigurator-texte-vorlage.mjs';

export const FASSUNG_PROTOCOL='white-gloss-fassung/v2';
/** v3 (nur mit ?v=3): v2 plus „inhalte“ = Zeiten, Orte, Leistungen, Seiten, Bausteine, Ortsseiten, FAQ und Bearbeitungszeit. */
export const FASSUNG_PROTOCOL_V3='white-gloss-fassung/v3';
/** v4 (nur mit ?v=4, Lars 23.12.2026): v3 plus „bausteine“ und „fotos“, ohne jede Zeitangabe. Vertrag: docs/panel-zentrale/vertrag-v4.md. */
export const FASSUNG_PROTOCOL_V4='white-gloss-fassung/v4';
/** Kennung einer Karte: Bereich und V10-Schlüssel, wie im Editor (`preistext:<bereich>:<schlüssel>`). */
export const FASSUNG_KARTE_PATTERN=/^(?:paket|klasse|aufschlag|extra):[a-z0-9_]{1,60}$/;
const KARTE_PREFIX='preistext:';
const SHA256=/^[a-f0-9]{64}$/;
export const FASSUNG_HEADER='x-white-gloss-fassung';
const json=(value,status)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const digest=value=>createHash('sha256').update(value).digest();

/** Foto, wie es die Webseite bekommt; ohne gültige Prüfsumme null. @param {any} medium */
const fotoOf=medium=>medium&&SHA256.test(medium.sha256)?{sha256:medium.sha256,mime:medium.mime,width:medium.width,height:medium.height,alt:medium.altText}:null;

/**
 * Karten der Webseite aus dem Teil „content“ einer Freigabe. Eine Freigabe enthält nur aktive Zeilen, Entwürfe fehlen dort schon.
 * Erklärung = Text des Bausteins, Foto = erstes Bild des Bausteins. Unpassendes fehlt einfach (die Webseite behält ihren Text).
 * @param {any} content @returns {{key:string,text:string|null,foto:{sha256:string,mime:string,width:number,height:number,alt:string}|null}[]}
 */
export function fassungKarten(content){
  const contents=Array.isArray(content?.contents)?content.contents:[],media=Array.isArray(content?.media)?content.media:[];
  const byId=new Map(media.map((/** @type {any} */item)=>[item.id,item]));
  return contents.filter((/** @type {any} */item)=>item?.kind==='baustein'&&typeof item.id==='string'&&item.id.startsWith(KARTE_PREFIX)
    &&FASSUNG_KARTE_PATTERN.test(item.id.slice(KARTE_PREFIX.length)))
    .map((/** @type {any} */item)=>{
      const text=typeof item.body==='string'&&item.body.trim()?item.body.trim():null;
      return {key:item.id.slice(KARTE_PREFIX.length),text,foto:fotoOf(Array.isArray(item.mediaIds)?byId.get(item.mediaIds[0]):undefined)};
    })
    .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
}

/**
 * Etappe 7T: Seiten-, SEO- und Abschnittstexte für /konfigurator (Bausteine `konfigurator:<schlüssel>`, feste Schlüssel).
 * Nur aktive Einträge (die Freigabe enthält keine Entwürfe). Preise stehen als Platzhalter {preis:<paket>} im Text.
 * v4 nimmt zusätzlich die Texte der Fragen, Stufen und Ziele mit. v2 und v3 kennen diese Schlüssel nicht.
 * @param {any} content @param {{fragen?:boolean}} [options] @returns {{key:string,text:string}[]}
 */
export function fassungTexte(content,{fragen=false}={}){
  const contents=Array.isArray(content?.contents)?content.contents:[];
  const bekannt=(/** @type {string} */key)=>KONFIGURATOR_TEXT_PATTERN.test(key)||(fragen&&FRAGEN_PATTERN.test(key));
  const texte=contents.filter((/** @type {any} */item)=>item?.kind==='baustein'&&typeof item.id==='string'&&item.id.startsWith(KONFIGURATOR_PREFIX)
    &&bekannt(item.id.slice(KONFIGURATOR_PREFIX.length))&&!item.id.startsWith(KONFIGURATOR_PREFIX+'seo:')
    &&typeof item.body==='string'&&item.body.trim())
    .map((/** @type {any} */item)=>({key:item.id.slice(KONFIGURATOR_PREFIX.length),text:item.body.trim()}));
  // SEO kommt aus der Seite /konfigurator (Art „seite“), nicht aus Bausteinen.
  const seite=contents.find((/** @type {any} */item)=>item?.kind==='seite'&&item.seo?.path===KONFIGURATOR_PAGE_PATH);
  for(const [key,value] of [['seo:titel',seite?.seo?.title],['seo:beschreibung',seite?.seo?.description]])
    if(typeof value==='string'&&value.trim())texte.push({key,text:value.trim()});
  return texte.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
}

/** Etappe 7T: FAQ für /konfigurator (shown_on enthält „konfigurator“), Reihenfolge wie im Panel. @param {any} content */
export function fassungFaq(content){
  const faq=Array.isArray(content?.faq)?content.faq:[];
  return faq.filter((/** @type {any} */item)=>Array.isArray(item?.shownOn)&&item.shownOn.includes(KONFIGURATOR_PAGE_PATH)
    &&typeof item.question==='string'&&item.question.trim()&&typeof item.answer==='string'&&item.answer.trim())
    .map((/** @type {any} */item)=>({frage:item.question.trim(),antwort:item.answer.trim()}));
}

/** v4: Fotos zu Fragen, Stufen und Zielen (erstes Bild des Eintrags). @param {any} content */
export function fassungFotos(content){
  const list=(/** @type {any} */value)=>Array.isArray(value)?value:[],byId=new Map(list(content?.media).map(item=>[item.id,item]));
  return list(content?.contents).filter(item=>item?.kind==='baustein'&&String(item.id).startsWith(KONFIGURATOR_PREFIX)&&FRAGEN_PATTERN.test(item.id.slice(KONFIGURATOR_PREFIX.length)))
    .map(item=>({key:item.id.slice(KONFIGURATOR_PREFIX.length),foto:fotoOf(byId.get(list(item.mediaIds)[0]))})).filter(item=>item.foto)
    .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
}

/**
 * v4: Bausteine einer Freigabe in Anzeigereihenfolge, Foto wie bei den Karten. Freigaben von vor dem 23.12.2026 haben noch keine: Dann null,
 * und die Webseite nimmt ihre eingebauten.
 * @param {any} release
 */
export function fassungBausteine(release){
  if(!Array.isArray(release?.bausteine))return null;
  const byId=new Map((release.content?.media??[]).map((/** @type {any} */item)=>[item.id,item]));
  return release.bausteine.map((/** @type {any} */item)=>({...item,foto:item.foto?fotoOf(byId.get(item.foto.id)):null}));
}

/** v4: Preismodell ohne Zeitangaben (Lars, 23.12.2026: keine Zeiten im Konfigurator). @param {any} model */
export const ohneZeiten=model=>({...model,packages:Object.fromEntries(Object.entries(model.packages).map(([key,pkg])=>[key,{...pkg,durations:null}]))});

/**
 * Baut den Text, den die Webseite prüft. Gate zu schlägt jede Freigabe.
 * @param {{release:any,gateOpen:boolean,issuedAt:string,inhalte?:any,v4?:boolean}} input mit „inhalte“ = Vertrag v3, dazu „v4“ = Vertrag v4; v2 und v3 bleiben Byte für Byte wie bisher
 */
export function fassungBody({release,gateOpen,issuedAt,inhalte=null,v4=false}){
  if(v4)return fassungBodyV4({release,gateOpen,issuedAt,inhalte});
  const live=gateOpen&&release?{revision:release.revision,payloadHash:release.payloadHash,publishedAt:release.publishedAt,priceModel:release.priceModel,karten:fassungKarten(release.content),texte:fassungTexte(release.content),faq:fassungFaq(release.content),
    ...(inhalte?{inhalte}:{})}:null;
  return JSON.stringify({protocol:inhalte?FASSUNG_PROTOCOL_V3:FASSUNG_PROTOCOL,issuedAt,gate:{open:gateOpen===true},live});
}

/** @param {{release:any,gateOpen:boolean,issuedAt:string,inhalte:any}} input */
function fassungBodyV4({release,gateOpen,issuedAt,inhalte}){
  const {dauer:_dauer,...ohneDauer}=inhalte??{};
  const live=gateOpen&&release?{revision:release.revision,payloadHash:release.payloadHash,publishedAt:release.publishedAt,priceModel:ohneZeiten(release.priceModel),bausteine:fassungBausteine(release),
    karten:fassungKarten(release.content),texte:fassungTexte(release.content,{fragen:true}),fotos:fassungFotos(release.content),faq:fassungFaq(release.content),inhalte:ohneDauer}:null;
  return JSON.stringify({protocol:FASSUNG_PROTOCOL_V4,issuedAt,gate:{open:gateOpen===true},live});
}

/** Alle Bilder, die eine Freigabe wirklich zeigt (Karten, Seiten, Leistungen, Ortsseiten, Bausteine). @param {any} content @param {any} [bausteine] @returns {any[]} */
export function fassungBilder(content,bausteine=null){
  const list=(/** @type {any} */value)=>Array.isArray(value)?value:[];
  const media=new Map(list(content?.media).map(item=>[item.id,item]));
  const used=new Set([...list(content?.services),...list(content?.contents),...list(content?.locationPages)].flatMap(item=>list(item?.mediaIds)));
  for(const item of list(bausteine))if(item?.foto)used.add(item.foto.id);
  return [...used].map(id=>media.get(id)).filter(item=>item&&SHA256.test(item.sha256));
}

/** @param {string} raw @param {string} secret */
export function signFassung(raw,secret){
  if(typeof secret!=='string'||secret.length<32)throw new Error('Website-Schlüssel fehlt oder ist zu kurz.');
  return createHmac('sha256',secret).update(raw).digest('hex');
}

/**
 * Gemeinsame Sperre für die Website-Routen: nur GET, nur Server mit Website-Schlüssel, Datenkern bereit (außer `datenkern:false`).
 * @param {any} env @param {Request} request @param {{datenkern?:boolean}} [options] @returns {Promise<{expected:string}|Response>}
 */
export async function websiteAccess(env,request,{datenkern=true}={}){
  if(request.method!=='GET')return json({error:'Nur GET erlaubt.'},405);
  // Ein Browser kennt den Website-Schlüssel nicht und hat hier nichts zu suchen.
  if(request.headers.has('origin')||request.headers.has('sec-fetch-site'))return json({error:'Nur Serverzugriff erlaubt.'},403);
  const config=await configuration(env,['hubKey']),expected=String(config.hubKey??''),match=/^Bearer[ \t]+(\S+)[ \t]*$/i.exec(request.headers.get('authorization')??'');
  if(expected.length<32)return json({error:'Website-Verbindung ist nicht konfiguriert.'},503);
  if(!match||!timingSafeEqual(digest(expected),digest(match[1])))return json({error:'Website-Zugang ungültig.'},401);
  // Fehlerzustand beim Start: nichts ausliefern, die Webseite behält ihre letzte gültige Lesekopie.
  if(datenkern&&env.datenkernStatus?.state!=='an')return json({error:'Die Panel-Zentrale ist gerade nicht bereit.'},503);
  return {expected};
}

/** @param {any} env @param {Request} request */
export async function handleWebsiteFassung(env,request){
  const access=await websiteAccess(env,request);
  if(access instanceof Response)return access;
  const {expected}=access;
  const {V10_LIVE_GATE,loadLiveRelease}=await import('../src/datenkern.mjs');
  const release=await loadLiveRelease(env.DB);
  const v=new URL(request.url).searchParams.get('v'),v4=v==='4';
  const inhalte=v==='3'||v4?(await import('./website-inhalte.mjs')).fassungInhalte(release??{content:{},pickup:{},priceModel:{}}):null;
  const raw=fassungBody({release,gateOpen:V10_LIVE_GATE.open,issuedAt:new Date().toISOString(),inhalte,v4});
  return new Response(raw,{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',[FASSUNG_HEADER]:signFassung(raw,expected)}});
}

/**
 * Ein Foto der Live-Fassung als Bytes, nur wenn es dort in einer Karte, Seite, Leistung, Ortsseite oder einem Baustein steckt. Alles andere: 404. Prüfsumme der Bytes muss stimmen, sonst 503.
 * @param {{release:any,sha256:string,store:{get:(sha256:string)=>Promise<{bytes:Uint8Array}|null>}}} input
 */
export async function websiteMediumResponse({release,sha256,store}){
  const foto=release?fassungBilder(release.content,release.bausteine).find(item=>item.sha256===sha256):undefined;
  if(!foto)return json({error:'Bild nicht gefunden.'},404);
  const file=await store.get(sha256);
  if(!file)return json({error:'Bild ist gerade nicht verfügbar.'},503);
  const bytes=Buffer.from(file.bytes);
  if(createHash('sha256').update(bytes).digest('hex')!==sha256)return json({error:'Bild ist gerade nicht verfügbar.'},503);
  return new Response(bytes,{status:200,headers:{'Content-Type':foto.mime,'Content-Length':String(bytes.byteLength),'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'",'Cross-Origin-Resource-Policy':'same-origin'}});
}

/** @param {any} env @param {Request} request @param {string} sha256 */
export async function handleWebsiteMedium(env,request,sha256){
  const access=await websiteAccess(env,request);
  if(access instanceof Response)return access;
  if(!SHA256.test(sha256))return json({error:'Bild nicht gefunden.'},404);
  const [{loadLiveRelease},{createMediaStore}]=await Promise.all([import('../src/datenkern.mjs'),import('./datenkern-ablage.mjs')]);
  // Gate zu: loadLiveRelease ist null, also 404. Entwürfe sind nie in einer Freigabe.
  return websiteMediumResponse({release:await loadLiveRelease(env.DB),sha256,store:createMediaStore(env.DB,env.BUCKET)});
}
