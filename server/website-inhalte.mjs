// Vertrag v3 für die Webseite: alle öffentlichen Inhalte der Live-Freigabe, nicht nur der Konfigurator.
// Quelle ist allein der Teil „content“/„pickup“/„priceModel“ einer Freigabe. Entwürfe stehen dort nie drin.
// geaendert=true nur, wenn Lars den Eintrag gegenüber dem Startbestand wirklich bearbeitet hat. Die Webseite übernimmt nur
// solche Einträge. Alles andere behält dort Zeichen für Zeichen seinen eingebauten Text.
import {fahrzeugliste} from '../src/fahrzeugliste.mjs';
import {contentSeedRows} from '../src/datenkern-inhalte.mjs';
import {ABSCHNITTE,FRAGEN} from '../src/konfigurator-fragen.mjs';
import {FREE_PICKUP_PLACES,orteAufHeutigenStand} from '../src/datenkern.mjs';
import {KONFIGURATOR_PREFIX} from '../src/konfigurator-texte-vorlage.mjs';
import {WEBSEITE_STARTBESTAND,aufHeutigenStand} from '../src/webseite-startbestand.mjs';

const EDITOR_PREFIX='preistext:';
const SHA256=/^[a-f0-9]{64}$/;
const DAUER_PAKETE=['classic','signature','ceramic','leasing'],DAUER_STUFEN=['leicht','mittel','stark'];
const list=(/** @type {any} */value)=>Array.isArray(value)?value:[];
const trimmed=(/** @type {unknown} */value)=>typeof value==='string'&&value.trim()?value.trim():null;

const seoOf=(/** @type {any} */seo)=>seo?{path:seo.path,title:seo.title,description:seo.description,canonicalPath:seo.canonicalPath??null,
  schemaType:seo.schemaType,focusKeyword:seo.focusKeyword,llmsSummary:seo.llmsSummary??null}:null;
/** Gleicher Inhalt unabhängig von der Reihenfolge der Felder. @param {any} value @returns {string} */
const stable=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
  ?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:a>b?1:0)):item);

/** Öffnungszeiten des Startbestands in der Form einer Freigabe. */
function seedHours(){
  const rows=contentSeedRows().filter(row=>row.table==='dk_opening_hours').map(row=>row.values);
  const entry=(/** @type {any} */row)=>({label:row.label,closed:row.closed===1,opens:row.opens,closes:row.closes,phoneReachable:row.phone_reachable===null?null:row.phone_reachable===1,note:row.note});
  const isDate=(/** @type {any} */row)=>/^\d{4}-/.test(row.id);
  return {week:rows.filter(row=>!isDate(row)).map(row=>({day:row.id,...entry(row)})),specialDays:rows.filter(isDate).map(row=>({date:row.id,...entry(row)}))};
}

/**
 * Bearbeitungszeit je Paket und Zustand aus dem Preismodell (Pflege beim Paket). „nach Prüfung“ und leer → null:
 * Die Webseite sagt dann selbst, dass es auf den Zustand ankommt. Es wird nie eine Zeit erfunden.
 * @param {any} priceModel
 */
export function fassungDauer(priceModel){
  return Object.fromEntries(DAUER_PAKETE.map(id=>[id,Object.fromEntries(DAUER_STUFEN.map(stage=>{
    const value=trimmed(priceModel?.packages?.[id]?.durations?.[stage]);
    return [stage,value&&!/^nach pr(?:ü|ue)fung$/i.test(value)&&value.length<=80&&!/[\r\n]/.test(value)?value:null];
  }))]));
}

/** Bereichsnamen wie im Unterschied der Oberfläche. */
const BEREICHE=/** @type {const} */([['Leistungen','leistungen','services'],['Inhalte','seiten','contents'],['Ortsseiten','ortsseiten','locationPages'],['FAQ','faq','faq']]);
/**
 * Einträge, deren Kommen oder Gehen zwischen zwei Ständen auf der Webseite nichts ändert, weil sie genau dem heutigen
 * Webseitentext entsprechen. Der Veröffentlichen-Dialog lässt sie weg, damit Lars nur seine echten Änderungen prüft.
 * @param {any} stand @param {any} [basis] @returns {Record<string,string[]>}
 */
export function wieAufDerWebseite(stand,basis=null){
  const gleich=(/** @type {any} */release)=>{
    const inhalte=/** @type {any} */(fassungInhalte(release));
    return new Map(BEREICHE.map(([label,teil,quelle])=>[label,{alle:new Set(list(release?.content?.[quelle]).map(item=>item.id)),gleich:new Set(inhalte[teil].filter((/** @type {any} */item)=>!item.geaendert).map((/** @type {any} */item)=>item.id))}]));
  };
  const releases=[stand,basis].filter(Boolean),staende=releases.map(gleich);
  /** @type {Record<string,string[]>} */ const result=Object.fromEntries(BEREICHE.map(([label,teil])=>[label,WEBSEITE_STARTBESTAND[teil].map(item=>item.id)
    .filter(id=>staende.every(map=>{const teilstand=map.get(label);return !teilstand?.alle.has(id)||teilstand.gleich.has(id);}))]));
  // Konfigurator: Texte und Fotos der Fragen, die genau dem eingebauten Stand der Webseite entsprechen.
  const start=new Map([...FRAGEN.map(([key,,text])=>/** @type {[string,string]} */([KONFIGURATOR_PREFIX+key,text])),...ABSCHNITTE.map(([id,,text])=>/** @type {[string,string]} */([id,text]))]);
  const anders=(/** @type {any} */release)=>new Set(list(release.content?.contents).filter(item=>start.has(item.id)&&(item.body!==start.get(item.id)||list(item.mediaIds).length>0)).map(item=>item.id));
  const geaendert=releases.map(anders);
  // Fahrzeuge, die genau der eingebauten Liste der Webseite entsprechen. Sonst stünden beim ersten Veröffentlichen über tausend Autos im Dialog.
  const fahrzeuge=releases.map(release=>new Map(list(release.angebot?.fahrzeuge).map(item=>[item.id,JSON.stringify(item)])));
  result.Fahrzeuge=fahrzeugliste().filter(item=>fahrzeuge.every(map=>!map.has(item.id)||map.get(item.id)===JSON.stringify(item))).map(item=>item.id);
  result.Inhalte.push(...[...start.keys()].filter(id=>!geaendert.some(set=>set.has(id))));
  return result;
}

/**
 * Alle Inhalte einer Freigabe für die Webseite (Teil „inhalte“ im Vertrag v3).
 * @param {{content:any,pickup:any,priceModel:any}} release
 * @param {typeof WEBSEITE_STARTBESTAND} [start]
 */
export function fassungInhalte(release,start=WEBSEITE_STARTBESTAND){
  const content=release?.content??{},media=new Map(list(content.media).map(item=>[item.id,item]));
  const bilder=(/** @type {any} */ids)=>list(ids).map(id=>media.get(id)).filter(item=>item&&SHA256.test(item.sha256))
    .map(item=>({sha256:item.sha256,mime:item.mime,width:item.width,height:item.height,alt:item.altText}));
  /**
   * Vergleicht mit dem Startbestand. Ein Bild gehört nie zum Startbestand, zählt also als Änderung. Felder einer älteren Freigabe,
   * die noch einen früheren eingebauten Text tragen, gelten als unbearbeitet und gehen mit dem heutigen Text hinaus.
   */
  const mark=(/** @type {'leistungen'|'seiten'|'bausteine'|'ortsseiten'|'faq'} */teil,/** @type {any} */eintrag)=>{
    const known=/** @type {readonly any[]} */(start[teil]),entry=aufHeutigenStand(teil,eintrag,known);
    const {bilder:photos,...own}=entry,before=known.find(item=>item.id===entry.id);
    return {...entry,geaendert:!before||(photos?.length??0)>0||stable(own)!==stable({...before,...(own.seo!==undefined?{seo:seoOf(before.seo)}:{})})};
  };
  const hours={week:list(content.openingHours?.week),specialDays:list(content.openingHours?.specialDays)};
  const abholorte=orteAufHeutigenStand(list(release?.pickup?.places)).filter(place=>place.pickupMode==='kostenlos').map(place=>({id:place.id,label:place.name}));
  const freeOrder=(/** @type {any[]} */items)=>stable([...items].sort((a,b)=>a.id<b.id?-1:1));
  const contents=list(content.contents);
  return {
    oeffnungszeiten:{geaendert:stable(hours)!==stable(seedHours()),...hours},
    abholorte:{geaendert:freeOrder(abholorte)!==freeOrder(FREE_PICKUP_PLACES.map(([id,label])=>({id,label}))),orte:abholorte},
    leistungen:list(content.services).map(item=>mark('leistungen',{id:item.id,label:item.label,summary:item.summary,body:item.body,packageId:item.packageId??null,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)})),
    seiten:contents.filter(item=>item.kind==='seite').map(item=>mark('seiten',{id:item.id,title:item.title,body:item.body,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)})),
    // Karten- und Konfigurator-Texte gehen schon über „karten“ und „texte“. Der Slogan ist fest.
    bausteine:contents.filter(item=>item.kind==='baustein'&&!item.id.startsWith(EDITOR_PREFIX)&&!item.id.startsWith(KONFIGURATOR_PREFIX))
      .map(item=>item.id==='slogan'?{id:item.id,title:item.title,body:item.body,geaendert:false}:mark('bausteine',{id:item.id,title:item.title,body:item.body})),
    ortsseiten:list(content.locationPages).map(item=>mark('ortsseiten',{id:item.id,placeId:item.placeId??null,name:item.name,intro:item.intro,body:item.body,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)})),
    faq:list(content.faq).map(item=>mark('faq',{id:item.id,frage:item.question,antwort:item.answer,seiten:list(item.shownOn)})),
    dauer:fassungDauer(release?.priceModel)
  };
}
