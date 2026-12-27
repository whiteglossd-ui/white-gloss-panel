// Etappe 3: Veröffentlichte Fassung für die Webseite (server-zu-server). Protokoll white-gloss-fassung/v2.
// Etappe 7 (O-6-1): v2 trägt zusätzlich „karten“ (Erklärung und Foto je Preis-Eintrag aus dem Editor). Fotos holt die Webseite
// einzeln über /api/website/medien/:sha256, nur Karten-Fotos der Live-Fassung, nur bei offenem V10-Gate.
// Signiert mit dem Website-Schlüssel (HMAC-SHA-256 über den exakten Text, wie der Katalog-Kanal).
// Nur mit eingeschaltetem Schalter erreichbar; sonst behandelt application.mjs den Pfad wie jeden unbekannten.
// Ohne veröffentlichte Freigabe (oder bei geschlossenem V10-Gate) ist „live“ null: Die Webseite nutzt ihre eingebauten V10-Preise.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {configuration} from '../src/worker.mjs';
import {fahrzeugliste} from '../src/fahrzeugliste.mjs';
import {ANGEBOT_V10,fahrzeugSchluessel,nurBegutachtung} from '../src/konfigurator-angebot.mjs';
import {FRAGEN_PATTERN} from '../src/konfigurator-fragen.mjs';
import {KONFIGURATOR_PAGE_PATH,KONFIGURATOR_PREFIX,KONFIGURATOR_TEXT_PATTERN,NUR_V5,NUR_V6} from '../src/konfigurator-texte-vorlage.mjs';

export const FASSUNG_PROTOCOL='white-gloss-fassung/v2';
/** v3 (nur mit ?v=3): v2 plus „inhalte“ = Zeiten, Orte, Leistungen, Seiten, Bausteine, Ortsseiten, FAQ und Bearbeitungszeit. */
export const FASSUNG_PROTOCOL_V3='white-gloss-fassung/v3';
/** v4 (nur mit ?v=4, Lars 23.12.2026): v3 plus „bausteine“ und „fotos“, ohne jede Zeitangabe. Vertrag: docs/panel-zentrale/vertrag-v4.md. */
export const FASSUNG_PROTOCOL_V4='white-gloss-fassung/v4';
/** v5 (nur mit ?v=5, Lars 24.12.2026): wie v4, aber mit Paketen statt Bausteinen und dem ganzen Preismodell. Vertrag: docs/panel-zentrale/vertrag-v5.md. */
export const FASSUNG_PROTOCOL_V5='white-gloss-fassung/v5';
/** v6 (nur mit ?v=6, Lars 24.12.2026, 13:57 Uhr): v5 plus Fahrzeugzuordnung und Klassenpreise. Vertrag: docs/panel-zentrale/vertrag-v6.md. */
export const FASSUNG_PROTOCOL_V6='white-gloss-fassung/v6';
/** v7 (nur mit ?v=7, Lars 25.12.2026): v6 plus ganze Fahrzeugliste mit Baujahren und die Grenze „Begutachtung ab Neupreis“. Vertrag: docs/panel-zentrale/vertrag-v7.md. */
export const FASSUNG_PROTOCOL_V7='white-gloss-fassung/v7';
/** Kennung einer Karte: Bereich und V10-Schlüssel, wie im Editor (`preistext:<bereich>:<schlüssel>`). */
export const FASSUNG_KARTE_PATTERN=/^(?:paket|klasse|aufschlag|extra):[a-z0-9_]{1,60}$/;
/** v5 kennt dazu Karten zu Express und Partnerleistungen. */
export const FASSUNG_KARTE_PATTERN_V5=/^(?:paket|klasse|aufschlag|extra|express|partner):[a-z0-9_-]{1,60}$/;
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
 * @param {any} content @param {{angebot?:boolean}} [options] angebot = v5 @returns {{key:string,text:string|null,foto:{sha256:string,mime:string,width:number,height:number,alt:string}|null}[]}
 */
export function fassungKarten(content,{angebot=false}={}){
  const muster=angebot?FASSUNG_KARTE_PATTERN_V5:FASSUNG_KARTE_PATTERN;
  const contents=Array.isArray(content?.contents)?content.contents:[],media=Array.isArray(content?.media)?content.media:[];
  const byId=new Map(media.map((/** @type {any} */item)=>[item.id,item]));
  return contents.filter((/** @type {any} */item)=>item?.kind==='baustein'&&typeof item.id==='string'&&item.id.startsWith(KARTE_PREFIX)
    &&muster.test(item.id.slice(KARTE_PREFIX.length)))
    .map((/** @type {any} */item)=>{
      const text=typeof item.body==='string'&&item.body.trim()?item.body.trim():null;
      return {key:item.id.slice(KARTE_PREFIX.length),text,foto:fotoOf(Array.isArray(item.mediaIds)?byId.get(item.mediaIds[0]):undefined)};
    })
    .sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
}

/**
 * Etappe 7T: Seiten-, SEO- und Abschnittstexte für /konfigurator (Bausteine `konfigurator:<schlüssel>`, feste Schlüssel).
 * Nur aktive Einträge (die Freigabe enthält keine Entwürfe). Preise stehen als Platzhalter {preis:<paket>} im Text.
 * v4 nimmt zusätzlich die Texte der Fragen, Stufen und Ziele mit, v5 dazu Paketauswahl, Express und „So funktioniert der Preisrechner“. v6 dazu die Erklärung der Aufpreise und neue Antworten. Ältere kennen diese Schlüssel nicht.
 * @param {any} content @param {{fragen?:boolean,rechner?:boolean,v6?:boolean}} [options] @returns {{key:string,text:string}[]}
 */
export function fassungTexte(content,{fragen=false,rechner=false,v6=false}={}){
  const contents=Array.isArray(content?.contents)?content.contents:[];
  const bekannt=(/** @type {string} */key)=>(v6||!NUR_V6.test(key))&&(KONFIGURATOR_TEXT_PATTERN.test(key)&&(rechner||!NUR_V5.test(key))||(fragen&&FRAGEN_PATTERN.test(key)));
  const texte=contents.filter((/** @type {any} */item)=>item?.kind==='baustein'&&typeof item.id==='string'&&item.id.startsWith(KONFIGURATOR_PREFIX)
    &&bekannt(item.id.slice(KONFIGURATOR_PREFIX.length))&&!item.id.startsWith(KONFIGURATOR_PREFIX+'seo:')
    &&typeof item.body==='string'&&item.body.trim())
    .map((/** @type {any} */item)=>({key:item.id.slice(KONFIGURATOR_PREFIX.length),text:holBringText(item.body.trim())}));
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

/** Extras mit Stufen, die eine Webseite vor v5 abfragen kann, je mit ihren Stufen. */
const FRUEHERE_STUFEN={tierhaare:['leicht','mittel','stark'],geruch:['leicht','deutlich','stark'],dachhimmel:['leicht','flecken','stark']};
/**
 * v2 bis v4: Preismodell in der Form vor dem 24.12.2026. Eine ältere Webseite lehnt unbekannte Felder und Pakete sonst ab und verliert
 * damit alle Texte aus dem Panel. Weggelassen wird nur, was sie nicht rechnen kann: High End, Aufschläge je Paket, Höchstbetrag und Zusätze
 * ohne Preis. Ein Modell ohne diese Angaben bleibt unverändert.
 * @param {any} model
 */
export function frueheresPreismodell(model){
  const {bundles:_bundles,roundTotalToNine:_runden,...rest}=model,ohne=(/** @type {string[]} */list)=>list.filter(id=>id!=='high_end');
  /** @type {Record<string,any>} */ const packages={},extras={};
  for(const [id,{surcharges:_eigene,classPricesEur:_klassen,...pkg}] of Object.entries(/** @type {Record<string,any>} */(model.packages)))if(id!=='high_end')packages[id]=pkg;
  for(const [id,extra] of Object.entries(/** @type {Record<string,any>} */(model.extras))){
    const next={...extra};
    if(extra.priceEur===null||(extra.stages&&!Object.hasOwn(FRUEHERE_STUFEN,id)))continue;
    if(extra.stages)next.stages=Object.fromEntries(Object.entries(extra.stages).filter(([stage])=>FRUEHERE_STUFEN[/** @type {keyof typeof FRUEHERE_STUFEN} */(id)].includes(stage)));
    for(const field of ['onlyFor','includedIn'])if(extra[field]){next[field]=ohne(extra[field]);if(!next[field].length)delete next[field];}
    if(extra.onlyFor&&!next.onlyFor)continue;
    extras[id]=next;
  }
  // Das eigene Leasing-Paket gibt es nicht mehr (Leasingrückgabe = Signature). Eine ältere Webseite verlangt es und bekommt den Signature-Preis.
  if(!packages.leasing&&packages.signature)packages.leasing={label:'Leasingrückgabe',basePriceEur:packages.signature.basePriceEur,lackSurcharge:false,listedAsFrom:true,durations:null};
  return {...rest,packages,extras,noPriceRules:model.noPriceRules.filter((/** @type {any} */rule)=>rule.package!=='high_end')};
}

/** v5: Preismodell ohne Klassenpreise. Eine Webseite vor v6 kennt das Feld nicht und lehnt sonst den ganzen Stand ab. @param {any} model */
export const ohneKlassenpreise=model=>({...model,packages:Object.fromEntries(Object.entries(model.packages).map(([key,{classPricesEur:_klassen,...pkg}])=>[key,pkg]))});

/**
 * v5: Angebot ohne Fahrzeugzuordnung und ohne die Antwort „leicht“ beim Geruch. Eine Empfehlung, die nur dafür gilt, entfällt dort.
 * @param {any} angebot
 */
export function angebotV5(angebot){
  if(!angebot)return null;
  const {fahrzeuge:_fahrzeuge,...rest}=angebot,{abEur:_abEur,...begutachtung}=angebot.begutachtung;
  return {...rest,begutachtung,empfehlungen:angebot.empfehlungen.flatMap((/** @type {any} */regel)=>{
    if(!regel.wenn.geruch?.includes('leicht'))return [regel];
    const geruch=regel.wenn.geruch.filter((/** @type {string} */wert)=>wert!=='leicht');
    return geruch.length?[{...regel,wenn:{...regel.wenn,geruch}}]:[];
  })};
}

/** ab v4: Preismodell ohne Zeitangaben (Lars, 23.12.2026: keine Zeiten im Konfigurator). @param {any} model */
export const ohneZeiten=model=>({...model,packages:Object.fromEntries(Object.entries(model.packages).map(([key,pkg])=>[key,{...pkg,durations:null}]))});

/**
 * Baut den Text, den die Webseite prüft. Gate zu schlägt jede Freigabe.
 * @param {{release:any,gateOpen:boolean,issuedAt:string,inhalte?:any,version?:number}} input mit „inhalte“ = Vertrag v3, ab version 4 = Vertrag v4 bis v7
 */
export function fassungBody({release,gateOpen,issuedAt,inhalte=null,version=0}){
  if(version>=4)return fassungBodyV4({release,gateOpen,issuedAt,inhalte,version});
  const live=gateOpen&&release?{revision:release.revision,payloadHash:release.payloadHash,publishedAt:release.publishedAt,priceModel:frueheresPreismodell(release.priceModel),karten:fassungKarten(release.content),texte:fassungTexte(release.content),faq:fassungFaq(release.content),
    ...(inhalte?{inhalte}:{})}:null;
  return JSON.stringify({protocol:inhalte?FASSUNG_PROTOCOL_V3:FASSUNG_PROTOCOL,issuedAt,gate:{open:gateOpen===true},live});
}

/** So viele Fahrzeuge nimmt eine Webseite mit Vertrag v6 höchstens an. */
const V6_FAHRZEUGE=300;
/**
 * v6: Eine Webseite vor v7 kennt weder Baujahre noch die Preisgrenze und lehnt beides ab. Sie bekommt deshalb nur, was von der eingebauten Liste
 * abweicht, in der alten Form (Marke, Modell, Größe). Autos über der Preisgrenze stehen dort als „Begutachtung“. Touran und Caddy sind immer dabei.
 * @param {any} angebot
 */
export function angebotV6(angebot){
  if(!angebot)return null;
  const {abEur:_abEur,...begutachtung}=angebot.begutachtung,start=new Map(fahrzeugliste().map(item=>[item.id,JSON.stringify(item)]));
  /** @type {Map<string,{id:string,marke:string,modell:string,aufbau:string}>} */ const autos=new Map();
  // Die jüngste Bauzeit steht hinten und gewinnt, wenn ein Modell mehrmals vorkommt.
  const liste=[...(angebot.fahrzeuge??[])].sort((a,b)=>(a.von??0)-(b.von??0));
  for(const item of liste){
    if(Object.hasOwn(item,'namen')&&start.get(item.id)===JSON.stringify(item)&&!['Touran','Caddy'].includes(item.modell))continue;
    autos.set(fahrzeugSchluessel(item.marke)+'|'+fahrzeugSchluessel(item.modell),{id:item.id,marke:item.marke,modell:item.modell,aufbau:nurBegutachtung(item,angebot.begutachtung.abEur)?'begutachtung':item.aufbau});
  }
  return {...angebot,begutachtung,fahrzeuge:[...autos.values()].slice(0,V6_FAHRZEUGE)};
}
/** v7: Das Feld „fahrzeuge“ ist immer da, auch bei einer Freigabe von vor v6. @param {any} angebot */
const angebotV7=angebot=>angebot?{...angebot,fahrzeuge:angebot.fahrzeuge??[]}:null;

/**
 * Eingebaute Sätze der Ziele bis zum 26.12.2026. Steht in einer Freigabe noch einer davon, hat Lars ihn nie geändert. Dann gilt sofort der
 * heutige Wortlaut, wie bei den Texten der Seiten (webseite-startbestand-frueher.json). Eigene Sätze von Lars bleiben.
 * @type {Record<string,string[]>}
 */
export const ZIELE_FRUEHER={
  alltag:['Innen und außen gründlich sauber.'],
  lackglanz:['Innen tief gereinigt, Lack poliert und mit Wachs geschützt.'],
  schutz:['Lack polieren und danach versiegeln.'],
  wie_neu:['Alles in einem: Keramik, Innenraum, Räder und Glas.'],
  verkauf:['Ein gepflegter Eindruck für den Käufer.']
};
/** Eingebauter Satz zum Hol- und Bringservice, solange es neun kostenlose Orte waren (bis 26.12.2026). */
export const HOLBRING_FRUEHER=['Ab Signature holen wir dein Auto ab und bringen es zurück, in unseren neun Orten kostenlos. Weiter weg nennen wir den Preis nach Entfernung. Classic und Express bringst du zu uns.'];
const holBringText=(/** @type {string} */text)=>HOLBRING_FRUEHER.includes(text)?ANGEBOT_V10.holBring.text:text;
/** @param {any} angebot */
export function zieleAufHeutigenStand(angebot){
  if(!angebot)return angebot;
  const heute=new Map(ANGEBOT_V10.ziele.map((/** @type {any} */item)=>[item.id,item.text]));
  return {...angebot,...(angebot.holBring?{holBring:{...angebot.holBring,text:holBringText(angebot.holBring.text)}}:{}),ziele:angebot.ziele.map((/** @type {any} */item)=>ZIELE_FRUEHER[item.id]?.includes(item.text)?{...item,text:heute.get(item.id)}:item)};
}

/** v4 meldet „bausteine: null“ (die Webseite nimmt dann ihre eingebauten), v5 kennt keine Bausteine mehr und bekommt das Angebot (Pakete, Express, Partner, Ziele, Empfehlungen) dazu, v6 zusätzlich Fahrzeuge und Klassenpreise. @param {{release:any,gateOpen:boolean,issuedAt:string,inhalte:any,version:number}} input */
function fassungBodyV4({release,gateOpen,issuedAt,inhalte,version}){
  const angebot=zieleAufHeutigenStand(release?.angebot);
  const {dauer:_dauer,...ohneDauer}=inhalte??{},v5=version>=5,v6=version>=6,ohneZiele=(/** @type {{key:string}} */item)=>!v5||!item.key.startsWith('ziel:');
  const live=gateOpen&&release?{revision:release.revision,payloadHash:release.payloadHash,publishedAt:release.publishedAt,priceModel:ohneZeiten(v6?release.priceModel:v5?ohneKlassenpreise(release.priceModel):frueheresPreismodell(release.priceModel)),...(v5?{}:{bausteine:null}),
    ...(v5?{angebot:version>=7?angebotV7(angebot):v6?angebotV6(angebot):angebotV5(angebot)}:{}),
    karten:fassungKarten(release.content,{angebot:v5}),texte:fassungTexte(release.content,{fragen:true,rechner:v5,v6}).filter(ohneZiele),fotos:fassungFotos(release.content),faq:fassungFaq(release.content),inhalte:ohneDauer}:null;
  return JSON.stringify({protocol:version>=7?FASSUNG_PROTOCOL_V7:v6?FASSUNG_PROTOCOL_V6:v5?FASSUNG_PROTOCOL_V5:FASSUNG_PROTOCOL_V4,issuedAt,gate:{open:gateOpen===true},live});
}

/** Alle Bilder, die eine Freigabe wirklich zeigt (Karten, Fragen, Seiten, Leistungen, Ortsseiten). @param {any} content @returns {any[]} */
export function fassungBilder(content){
  const list=(/** @type {any} */value)=>Array.isArray(value)?value:[];
  const media=new Map(list(content?.media).map(item=>[item.id,item]));
  const used=new Set([...list(content?.services),...list(content?.contents),...list(content?.locationPages)].flatMap(item=>list(item?.mediaIds)));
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
  const v=new URL(request.url).searchParams.get('v')??'',version=['3','4','5','6','7'].includes(v)?Number(v):0;
  const inhalte=version?(await import('./website-inhalte.mjs')).fassungInhalte(release??{content:{},pickup:{},priceModel:{}}):null;
  const raw=fassungBody({release,gateOpen:V10_LIVE_GATE.open,issuedAt:new Date().toISOString(),inhalte,version});
  return new Response(raw,{status:200,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',[FASSUNG_HEADER]:signFassung(raw,expected)}});
}

/**
 * Ein Foto der Live-Fassung als Bytes, nur wenn es dort in einer Karte, Seite, Leistung, Ortsseite oder Frage steckt. Alles andere: 404. Prüfsumme der Bytes muss stimmen, sonst 503.
 * @param {{release:any,sha256:string,store:{get:(sha256:string)=>Promise<{bytes:Uint8Array}|null>}}} input
 */
export async function websiteMediumResponse({release,sha256,store}){
  const foto=release?fassungBilder(release.content).find(item=>item.sha256===sha256):undefined;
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
