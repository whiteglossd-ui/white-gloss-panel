// Inhalte des Datenkerns (Etappe 2B): Aufbau und Prüfung von Leistungen, Seiten, FAQ, Öffnungszeiten, Ortsseiten und Mediathek.
// Ergebnis ist der Teil „content“ einer Freigabe. Live wirkt er nur über eine Freigabe und das V10-Gate (src/datenkern.mjs).
// Faktenwächter: Freitext behauptet keine Preise, Garantien, Bewertungszahlen, Entfernungen oder Termine außerhalb der
// Öffnungszeiten. Slogan nur exakt (Faktenblatt 1). Build-Falle: nicht in src/schema.mjs importieren.
import {MEDIA_MAX_BYTES,MEDIA_MAX_SIDE,MEDIA_TYPES,TEXT_LIMITS,WEEKDAYS} from './datenkern-inhalte-schema.mjs';

export const SITE_ORIGIN='https://white-gloss.de';
export const SLOGAN='No Compromise. Only Results.';

function fail(message,status){throw Object.assign(new Error(message),{status});}
function need(ok,message,status=422){if(!ok)fail(message,status);}

const sentences=text=>text.split(/(?<=[.!?])\s+|\n+/);
const NEGATION=/geschlossen|\bnicht\b|\bkein/i;

/**
 * Regeln für öffentlichen Freitext: [Kennung, Prüfung (true = Verstoß), Meldung].
 * Preise stehen nie im Text, damit es nur eine Quelle gibt (Preis-Datenkern) und alte Preise nicht stehen bleiben.
 */
/** @type {[string,(text:string)=>boolean,string][]} */
const RULES=[
  ['preis',text=>/\d[\d.,]*\s*(?:€|euro\b|eur\b)|(?:€|\beuro?\b)\s*\d/i.test(text),
    'Preise nicht im Freitext. Preise kommen nur aus dem Preis-Datenkern (live gelten bis zum V10-Gesamtlivegang die bisherigen Preise).'],
  ['garantie',text=>[...text.matchAll(/garantie|garantier/gi)].some(match=>!/(?:keine|kein|nicht)\s+$/i.test(text.slice(0,match.index))),
    'Keine Garantien oder Garantiezeiten behaupten (Faktenblatt 2.7).'],
  ['nachzahlung',text=>sentences(text).some(sentence=>/\b(?:ohne|null|keine)\s+nachzahlung/i.test(sentence)&&!/keine\s+garantie|nicht\s+garantier/i.test(sentence)),
    'Keine Zusage „ohne Nachzahlung“ bei Leasing (Faktenblatt 2.7).'],
  ['bewertung',text=>/\d+[,.]\d\s*(?:\/\s*5|von\s*5|sterne)|\d+\s*(?:google[- ]?)?(?:bewertungen|rezensionen|sterne)/i.test(text),
    'Bewertungen nicht im Text festschreiben, nur aus der Live-Quelle anzeigen.'],
  ['entfernung',text=>/\d+\s*km\b/i.test(text),'Keine Entfernungsangaben. Die Abholung richtet sich nach der Ortsliste (alte km-Regel gilt nicht).'],
  ['termine',text=>sentences(text).some(sentence=>!NEGATION.test(sentence)&&(
    (/wochenend|samstag|sonntag|feiertag/i.test(sentence)&&/termin|geöffnet|geoeffnet|\boffen\b|möglich|moeglich|abhol|absprache/i.test(sentence))||
    (/au(?:ß|ss)erhalb/i.test(sentence)&&/öffnungszeit|oeffnungszeit|werkstattzeit|zeiten/i.test(sentence)))),
    'Keine Termine außerhalb der Öffnungszeiten oder am Wochenende behaupten (offener Punkt O7).'],
  ['slogan',text=>/no\s*compromise|only\s*results?\b/i.test(text.split(SLOGAN).join(' ')),'Slogan nur exakt „No Compromise. Only Results.“ (Singular, Faktenblatt 1).']
];
export const PUBLIC_TEXT_RULES=Object.freeze(RULES.map(rule=>Object.freeze(rule)));

/** Prüft öffentlichen Freitext. Ergebnis: Liste der Verstöße (leer = in Ordnung). @param {unknown} text @returns {string[]} */
export function checkPublicText(text){
  const value=String(text??'');
  return PUBLIC_TEXT_RULES.filter(([,broken])=>broken(value)).map(([,,message])=>message);
}

/** Textfeld prüfen: Länge (ohne Leerzeichen am Rand) und Faktenwächter. */
function field(where,name,value,key,{optional=false}={}){
  if(optional&&value===null)return;
  const [min,max]=TEXT_LIMITS[/** @type {keyof typeof TEXT_LIMITS} */(key)];
  need(typeof value==='string'&&value.trim().length>=min&&value.trim().length<=max,`${where}, ${name}: ${min}–${max} Zeichen.`);
  const problems=checkPublicText(value);
  need(problems.length===0,`${where}, ${name}: ${problems[0]}`);
}

const PATH=/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/;
const validPath=(/** @type {unknown} */value)=>typeof value==='string'&&value.length<=120&&PATH.test(value);
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const validDate=(/** @type {unknown} */value)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().startsWith(value);
const keywordKey=(/** @type {string} */value)=>value.toLowerCase().replace(/\s+/g,' ').trim();
const isIdList=(/** @type {unknown} */value)=>Array.isArray(value)&&value.every(item=>typeof item==='string'&&item.length>0)&&new Set(value).size===value.length;
const inRange=(/** @type {unknown} */value,/** @type {number} */min,/** @type {number} */max)=>Number.isInteger(value)&&/** @type {number} */(value)>=min&&/** @type {number} */(value)<=max;

/**
 * Prüft einen Mediathek-Eintrag (Freigabe-Form). Ergebnis: Liste der Verstöße.
 * Nur Lars' eigene Bilder, Alt-Text Pflicht, Metadaten entfernt, Dateiname passend zum Format.
 * @param {any} item @returns {string[]}
 */
export function mediaProblems(item){
  const where=`Bild „${item?.id}“`;
  /** @type {string[]} */ const problems=[];
  const add=(/** @type {boolean} */ok,/** @type {string} */message)=>{if(!ok)problems.push(`${where}: ${message}`);};
  const extensions=Object.hasOwn(MEDIA_TYPES,item.mime)?MEDIA_TYPES[/** @type {keyof typeof MEDIA_TYPES} */(item.mime)]:[];
  add(extensions.length>0,'nur JPEG oder PNG.');
  add(typeof item.fileName==='string'&&/^[a-z0-9][a-z0-9-]{0,99}\.[a-z]+$/.test(item.fileName)&&extensions.includes(item.fileName.split('.').pop()),
    'Dateiname nur a–z, 0–9 und „-“, Endung passend zum Format (.jpg oder .png).');
  const [altMin,altMax]=TEXT_LIMITS.altText;
  add(typeof item.altText==='string'&&item.altText.trim().length>=altMin&&item.altText.trim().length<=altMax,`Alt-Text ist Pflicht (${altMin}–${altMax} Zeichen) und beschreibt, was zu sehen ist.`);
  add(item.caption===null||(typeof item.caption==='string'&&item.caption.trim().length>=TEXT_LIMITS.caption[0]&&item.caption.trim().length<=TEXT_LIMITS.caption[1]),'Bildunterschrift höchstens 300 Zeichen.');
  add(item.origin==='eigen','nur eigene Bilder von White-Gloss (Lars). Keine fremden Bilder, Stock- oder KI-Bilder.');
  add(item.metadataRemoved===true,'Metadaten (EXIF mit GPS, XMP, Kommentare) müssen entfernt sein.');
  add(inRange(item.width,1,MEDIA_MAX_SIDE)&&inRange(item.height,1,MEDIA_MAX_SIDE),'Bildmaße ungültig.');
  add(inRange(item.byteSize,1,MEDIA_MAX_BYTES),'Dateigröße ungültig (höchstens 25 MB).');
  add(typeof item.sha256==='string'&&/^[0-9a-f]{64}$/.test(item.sha256),'Prüfsumme ungültig.');
  for(const [name,value] of [['Alt-Text',item.altText],['Bildunterschrift',item.caption]])
    for(const problem of value===null||value===undefined?[]:checkPublicText(value))problems.push(`${where}, ${name}: ${problem}`);
  return problems;
}

/** Startwerte für Inhalte: nur belegte Fakten (Faktenblatt 1, workshop-hours.ts). Keine Texte für Leistungen, FAQ oder Orte. */
export function contentSeedRows(){
  /** @type {{table:string,values:Record<string,any>}[]} */
  const rows=[];
  const names={mo:'Montag',di:'Dienstag',mi:'Mittwoch',do:'Donnerstag',fr:'Freitag',sa:'Samstag',so:'Sonntag'};
  // Mo–Fr 09:00–17:00, telefonisch erreichbar. Sa/So geschlossen; Telefon am Wochenende ist nicht belegt (null = keine Angabe).
  WEEKDAYS.forEach((day,index)=>{
    const open=index<5;
    rows.push({table:'dk_opening_hours',values:{id:day,label:names[/** @type {keyof typeof names} */(day)],closed:open?0:1,opens:open?'09:00':null,closes:open?'17:00':null,phone_reachable:open?1:null,note:null,sort_order:index*10}});
  });
  // Feiertage 2026/27 laut Faktenblatt: geschlossen, telefonisch tagsüber erreichbar.
  ['2026-12-24','2026-12-25','2026-12-26','2026-12-31','2027-01-01'].forEach((date,index)=>
    rows.push({table:'dk_opening_hours',values:{id:date,label:'Feiertage 2026/27',closed:1,opens:null,closes:null,phone_reachable:1,note:'Telefonisch tagsüber erreichbar.',sort_order:100+index*10}}));
  rows.push({table:'dk_contents',values:{id:'slogan',kind:'baustein',title:'Slogan',body:SLOGAN,media_ids:'[]',sort_order:0}});
  return rows;
}

const SEO_COLUMNS=['path','seo_title','seo_description','canonical_path','schema_type','focus_keyword','llms_summary'];
/** @param {any} row */
function seoOf(row){
  if(row.path===null)return null;
  return {path:row.path,title:row.seo_title,description:row.seo_description,canonicalPath:row.canonical_path,canonical:SITE_ORIGIN+(row.canonical_path??row.path),
    schemaType:row.schema_type,focusKeyword:row.focus_keyword,llmsSummary:row.llms_summary};
}
const ids=(/** @type {string} */value)=>JSON.parse(value);

/**
 * Baut aus den Zeilen eines Stands den Teil „content“ und prüft ihn vollständig.
 * @param {(table:string)=>any[]} take Zeilen einer Tabelle im gewählten Stand (ohne Papierkorb)
 * @param {{priceModel:any,pickup:any}} context Preismodell und Abholung desselben Stands (für Verweise)
 */
export function buildContent(take,context){
  const services=take('dk_services').map(row=>({id:row.id,label:row.label,summary:row.summary,body:row.body,packageId:row.package_id,mediaIds:ids(row.media_ids),seo:seoOf(row)}));
  const contents=take('dk_contents').map(row=>{
    if(row.kind==='baustein')need(SEO_COLUMNS.every(column=>row[column]===null),`Baustein „${row.id}“: keine Seiten- oder SEO-Felder (Pfad, Titel, Beschreibung).`);
    return {id:row.id,kind:row.kind,title:row.title,body:row.body,mediaIds:ids(row.media_ids),seo:seoOf(row)};
  });
  const faq=take('dk_faq').map(row=>({id:row.id,question:row.question,answer:row.answer,shownOn:ids(row.shown_on)}));
  const hours=take('dk_opening_hours');
  for(const row of hours)need(WEEKDAYS.includes(row.id)||/^\d{4}-\d{2}-\d{2}$/.test(row.id),`Öffnungszeiten „${row.id}“: Kennung ist weder Tag der Woche (mo–so) noch Datum (JJJJ-MM-TT).`);
  const entry=(/** @type {any} */row)=>({label:row.label,closed:row.closed===1,opens:row.opens,closes:row.closes,phoneReachable:row.phone_reachable===null?null:row.phone_reachable===1,note:row.note});
  const week=WEEKDAYS.map(day=>{
    const row=hours.find(item=>item.id===day);
    need(row,`Öffnungszeiten: Woche unvollständig, es fehlt „${day}“. Geschlossene Tage bitte als „geschlossen“ führen.`);
    return {day,...entry(row)};
  });
  const specialDays=hours.filter(row=>!WEEKDAYS.includes(row.id)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>({date:row.id,...entry(row)}));
  const locationPages=take('dk_location_pages').map(row=>({id:row.id,placeId:row.place_id,name:row.name,intro:row.intro,body:row.body,mediaIds:ids(row.media_ids),seo:seoOf(row)}));
  const media=take('dk_media').map(row=>({id:row.id,fileName:row.file_name,mime:row.mime,width:row.width,height:row.height,byteSize:row.byte_size,sha256:row.sha256,
    altText:row.alt_text,caption:row.caption,origin:row.origin,metadataRemoved:row.metadata_removed===1}));
  return validateContent({services,contents,faq,openingHours:{week,specialDays},locationPages,media},context);
}

/**
 * Prüft den Teil „content“ einer Freigabe: Texte, Faktenwächter, SEO, Verweise auf Pakete, Orte, Bilder und Seiten.
 * @param {any} content @param {{priceModel:any,pickup:any}} context
 */
export function validateContent(content,{priceModel,pickup}){
  need(content&&typeof content==='object'&&Object.keys(content).sort().join()==='contents,faq,locationPages,media,openingHours,services','Inhalte haben ein unbekanntes Format.');
  for(const list of ['services','contents','faq','locationPages','media'])need(Array.isArray(content[list]),'Inhalte: Liste „'+list+'“ fehlt.');
  const unique=(/** @type {any[]} */items,/** @type {string} */what)=>{const seen=new Set();for(const item of items){need(typeof item.id==='string'&&!seen.has(item.id),what+' „'+item.id+'“ ist doppelt.');seen.add(item.id);}};

  /** @type {Map<string,string>} */ const hashes=new Map();
  unique(content.media,'Bild');
  for(const item of content.media){
    const problems=mediaProblems(item);
    need(problems.length===0,problems[0]);
    need(!hashes.has(item.sha256),`Bild „${item.id}“: Dieses Bild ist schon in der Mediathek („${hashes.get(item.sha256)}“).`,409);
    hashes.set(item.sha256,item.id);
  }
  const mediaIds=new Set(content.media.map((/** @type {any} */item)=>item.id));
  const checkMedia=(/** @type {string} */where,/** @type {unknown} */list)=>{
    need(isIdList(list),`${where}: Bilderliste ungültig.`);
    for(const id of /** @type {string[]} */(list))need(mediaIds.has(id),`${where}: Bild „${id}“ gibt es in diesem Stand nicht.`);
  };

  /** @type {{where:string,seo:any,allowed:string[]}[]} */ const pages=[];
  unique(content.services,'Leistung');
  for(const item of content.services){
    const where=`Leistung „${item.id}“`;
    field(where,'Bezeichnung',item.label,'title');field(where,'Kurztext',item.summary,'summary');field(where,'Text',item.body,'body');
    need(item.packageId===null||Object.hasOwn(priceModel.packages,item.packageId),`${where}: Paket „${item.packageId}“ gibt es in diesem Stand nicht.`);
    checkMedia(where,item.mediaIds);
    pages.push({where,seo:item.seo,allowed:['Service']});
  }
  unique(content.contents,'Inhalt');
  for(const item of content.contents){
    need(item.kind==='seite'||item.kind==='baustein',`Inhalt „${item.id}“: unbekannte Art.`);
    const where=`${item.kind==='seite'?'Seite':'Baustein'} „${item.id}“`;
    field(where,'Titel',item.title,'title');field(where,'Text',item.body,'body');
    checkMedia(where,item.mediaIds);
    if(item.id==='slogan')need(item.kind==='baustein'&&item.body===SLOGAN,`Slogan: nur exakt „${SLOGAN}“ (Faktenblatt 1).`);
    if(item.kind==='baustein'){need(item.seo===null,`${where}: keine Seiten- oder SEO-Felder (Pfad, Titel, Beschreibung).`);continue;}
    need(item.seo,`${where}: Pfad und SEO-Felder sind Pflicht.`);
    pages.push({where,seo:item.seo,allowed:['WebPage','FAQPage','AutomotiveBusiness']});
  }
  const places=new Set(pickup.places.map((/** @type {any} */place)=>place.id));
  unique(content.locationPages,'Ortsseite');
  for(const item of content.locationPages){
    const where=`Ortsseite „${item.id}“`;
    need(item.placeId===null||places.has(item.placeId),`${where}: Abholort „${item.placeId}“ gibt es in diesem Stand nicht.`);
    field(where,'Name',item.name,'title');field(where,'Einleitung',item.intro,'summary');field(where,'Text',item.body,'body');
    checkMedia(where,item.mediaIds);
    pages.push({where,seo:item.seo,allowed:['Service','WebPage']});
  }

  /** @type {Map<string,string>} */ const paths=new Map();
  /** @type {Map<string,string>} */ const keywords=new Map();
  for(const {where,seo,allowed} of pages){
    need(seo&&typeof seo==='object',`${where}: SEO-Felder fehlen.`);
    need(validPath(seo.path),`${where}: Pfad „${seo.path}“ ungültig (beginnt mit „/“, nur a–z, 0–9 und „-“, kein „/“ am Ende).`);
    need(!paths.has(seo.path),`${where}: Pfad „${seo.path}“ ist doppelt (schon bei ${paths.get(seo.path)}).`);
    paths.set(seo.path,where);
    field(where,'SEO-Titel',seo.title,'seoTitle');field(where,'SEO-Beschreibung',seo.description,'seoDescription');
    need(allowed.includes(seo.schemaType),`${where}: Schema-Typ „${seo.schemaType}“ hier nicht erlaubt (erlaubt: ${allowed.join(', ')}).`);
    need(seo.schemaType!=='AutomotiveBusiness'||seo.path==='/',`${where}: AutomotiveBusiness nur auf der Startseite „/“.`);
    field(where,'Fokus-Suchbegriff',seo.focusKeyword,'focusKeyword');
    const keyword=keywordKey(seo.focusKeyword);
    need(!keywords.has(keyword),`${where}: Fokus-Suchbegriff „${seo.focusKeyword}“ ist schon bei ${keywords.get(keyword)} vergeben (eine Suchabsicht pro Seite).`);
    keywords.set(keyword,where);
    field(where,'llms-Zusammenfassung',seo.llmsSummary,'llmsSummary',{optional:true});
    need(seo.canonicalPath===null||validPath(seo.canonicalPath),`${where}: Canonical „${seo.canonicalPath}“ ungültig.`);
    need(seo.canonical===SITE_ORIGIN+(seo.canonicalPath??seo.path),`${where}: Canonical-Adresse passt nicht zum Pfad.`);
  }
  for(const {where,seo} of pages)if(seo.canonicalPath!==null&&seo.canonicalPath!==seo.path){
    const target=pages.find(page=>page.seo.path===seo.canonicalPath);
    need(target,`${where}: Canonical „${seo.canonicalPath}“ zeigt auf keine Seite in diesem Stand.`);
    need(target.seo.canonicalPath===null||target.seo.canonicalPath===target.seo.path,`${where}: Canonical „${seo.canonicalPath}“ zeigt auf eine Seite, die selbst weiterverweist.`);
  }

  /** @type {Map<string,number>} */ const faqPerPage=new Map();
  unique(content.faq,'FAQ');
  for(const item of content.faq){
    const where=`FAQ „${item.id}“`;
    field(where,'Frage',item.question,'question');
    need(item.question.trim().endsWith('?'),`${where}: Die Frage endet mit „?“.`);
    field(where,'Antwort',item.answer,'answer');
    need(Array.isArray(item.shownOn)&&item.shownOn.every((/** @type {unknown} */path)=>typeof path==='string')&&new Set(item.shownOn).size===item.shownOn.length,`${where}: Seitenliste ungültig.`);
    for(const path of item.shownOn){
      need(paths.has(path),`${where}: Seite „${path}“ gibt es in diesem Stand nicht.`);
      faqPerPage.set(path,(faqPerPage.get(path)||0)+1);
    }
  }
  for(const {where,seo} of pages)need(seo.schemaType!=='FAQPage'||(faqPerPage.get(seo.path)||0)>0,`${where}: Schema FAQPage nur mit mindestens einer FAQ auf dieser Seite.`);

  const hours=content.openingHours;
  need(hours&&Array.isArray(hours.week)&&Array.isArray(hours.specialDays),'Öffnungszeiten fehlen.');
  need(hours.week.map((/** @type {any} */day)=>day.day).join()===WEEKDAYS.join(),'Öffnungszeiten: Woche unvollständig oder falsch sortiert.');
  const checkDay=(/** @type {string} */id,/** @type {any} */day)=>{
    const where=`Öffnungszeiten „${id}“`;
    field(where,'Bezeichnung',day.label,'title');
    need(typeof day.closed==='boolean',`${where}: geöffnet oder geschlossen fehlt.`);
    if(day.closed)need(day.opens===null&&day.closes===null,`${where}: geschlossen heißt ohne Uhrzeit.`);
    else need(TIME.test(day.opens)&&TIME.test(day.closes)&&day.opens<day.closes,`${where}: Uhrzeit von und bis im Format HH:MM, Beginn vor Ende.`);
    need(day.phoneReachable===null||typeof day.phoneReachable==='boolean',`${where}: Telefon erreichbar: ja, nein oder keine Angabe.`);
    field(where,'Notiz',day.note,'hoursNote',{optional:true});
  };
  for(const day of hours.week)checkDay(day.day,day);
  const dates=new Set();
  for(const day of hours.specialDays){
    need(validDate(day.date),`Öffnungszeiten „${day.date}“: Datum gibt es nicht.`);
    need(!dates.has(day.date),`Öffnungszeiten „${day.date}“: Datum doppelt.`);
    dates.add(day.date);
    checkDay(day.date,day);
  }
  return content;
}
