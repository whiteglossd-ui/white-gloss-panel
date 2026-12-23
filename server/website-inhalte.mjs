// Vertrag v3 für die Webseite: alle öffentlichen Inhalte der Live-Freigabe, nicht nur der Konfigurator.
// Quelle ist allein der Teil „content“/„pickup“/„priceModel“ einer Freigabe. Entwürfe stehen dort nie drin.
// geaendert=true nur, wenn Lars den Eintrag gegenüber dem Startbestand wirklich bearbeitet hat. Die Webseite übernimmt nur
// solche Einträge. Alles andere behält dort Zeichen für Zeichen seinen eingebauten Text.
import {contentSeedRows} from '../src/datenkern-inhalte.mjs';
import {FREE_PICKUP_PLACES} from '../src/datenkern.mjs';
import {KONFIGURATOR_PREFIX} from '../src/konfigurator-texte-vorlage.mjs';
import {WEBSEITE_STARTBESTAND} from '../src/webseite-startbestand.mjs';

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

/**
 * Alle Inhalte einer Freigabe für die Webseite (Teil „inhalte“ im Vertrag v3).
 * @param {{content:any,pickup:any,priceModel:any}} release
 * @param {typeof WEBSEITE_STARTBESTAND} [start]
 */
export function fassungInhalte(release,start=WEBSEITE_STARTBESTAND){
  const content=release?.content??{},media=new Map(list(content.media).map(item=>[item.id,item]));
  const bilder=(/** @type {any} */ids)=>list(ids).map(id=>media.get(id)).filter(item=>item&&SHA256.test(item.sha256))
    .map(item=>({sha256:item.sha256,mime:item.mime,width:item.width,height:item.height,alt:item.altText}));
  /** Vergleicht mit dem Startbestand. Ein Bild gehört nie zum Startbestand, zählt also als Änderung. */
  const mark=(/** @type {any} */entry,/** @type {readonly any[]} */known)=>{
    const {bilder:photos,...own}=entry,before=known.find(item=>item.id===entry.id);
    return {...entry,geaendert:!before||(photos?.length??0)>0||stable(own)!==stable({...before,...(own.seo!==undefined?{seo:seoOf(before.seo)}:{})})};
  };
  const hours={week:list(content.openingHours?.week),specialDays:list(content.openingHours?.specialDays)};
  const abholorte=list(release?.pickup?.places).filter(place=>place.pickupMode==='kostenlos').map(place=>({id:place.id,label:place.name}));
  const freeOrder=(/** @type {any[]} */items)=>stable([...items].sort((a,b)=>a.id<b.id?-1:1));
  const contents=list(content.contents);
  return {
    oeffnungszeiten:{geaendert:stable(hours)!==stable(seedHours()),...hours},
    abholorte:{geaendert:freeOrder(abholorte)!==freeOrder(FREE_PICKUP_PLACES.map(([id,label])=>({id,label}))),orte:abholorte},
    leistungen:list(content.services).map(item=>mark({id:item.id,label:item.label,summary:item.summary,body:item.body,packageId:item.packageId??null,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)},start.leistungen)),
    seiten:contents.filter(item=>item.kind==='seite').map(item=>mark({id:item.id,title:item.title,body:item.body,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)},start.seiten)),
    // Karten- und Konfigurator-Texte gehen schon über „karten“ und „texte“. Der Slogan ist fest.
    bausteine:contents.filter(item=>item.kind==='baustein'&&!item.id.startsWith(EDITOR_PREFIX)&&!item.id.startsWith(KONFIGURATOR_PREFIX))
      .map(item=>item.id==='slogan'?{id:item.id,title:item.title,body:item.body,geaendert:false}:mark({id:item.id,title:item.title,body:item.body},start.bausteine)),
    ortsseiten:list(content.locationPages).map(item=>mark({id:item.id,placeId:item.placeId??null,name:item.name,intro:item.intro,body:item.body,bilder:bilder(item.mediaIds),seo:seoOf(item.seo)},start.ortsseiten)),
    faq:list(content.faq).map(item=>mark({id:item.id,frage:item.question,antwort:item.answer,seiten:list(item.shownOn)},start.faq)),
    dauer:fassungDauer(release?.priceModel)
  };
}
