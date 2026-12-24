// Inhalte des Datenkerns (Etappe 2B): Aufbau und Prüfung von Leistungen, Seiten, FAQ, Öffnungszeiten, Ortsseiten und Mediathek.
// Ergebnis ist der Teil „content“ einer Freigabe. Live wirkt er nur über eine Freigabe und das V10-Gate (src/datenkern.mjs).
// Faktenwächter: Freitext behauptet keine Preise, Garantien, Bewertungszahlen, Entfernungen oder Termine außerhalb der
// Öffnungszeiten. Slogan nur exakt (Faktenblatt 1). Build-Falle: nicht in src/schema.mjs importieren.
import {MEDIA_MAX_BYTES,MEDIA_MAX_SIDE,MEDIA_TYPES,TEXT_LIMITS,WEEKDAYS} from './datenkern-inhalte-schema.mjs';
import {GARANTIE_HIGH_END} from './catalog.mjs';
import {markenKurz,markenLang} from './preismarken.mjs';
import {WEBSEITE_FRUEHER,WEBSEITE_STARTBESTAND,WEITERE_WEBSEITEN_PFADE} from './webseite-startbestand.mjs';

export const SITE_ORIGIN='https://white-gloss.de';
export const SLOGAN='No Compromise. Only Results.';

function fail(message,status){throw Object.assign(new Error(message),{status});}
function need(ok,message,status=422){if(!ok)fail(message,status);}

const sentences=text=>text.split(/(?<=[.!?])\s+|\n+/);
// Teilsatz: Satzzeichen, Gedankenstrich und Bindewörter beginnen einen neuen Teilsatz. Eine Verneinung zählt nur
// im selben Teilsatz wie der Verstoß („Termine am Samstag möglich, keine Frage“ bleibt ein Verstoß).
const clauses=sentence=>sentence.split(/,(?!\d)|:(?!\d)|[;()]|\s[-–—]\s|\b(?:und|oder|aber|sondern|jedoch|doch|sowie|außerdem|ausserdem|zudem)\b/i);
// Floskeln, die nichts verneinen.
const NOT_A_NEGATION=/\bkeine?\s+(?:frage|problem|sorge|thema|wunder)\b|\bnicht\s+nur\b|\bohne\s+frage\b/gi;
const NEGATION=/\bnicht\b|\bkein(?:e[nmrs]?)?\b|\bnie(?:mals)?\b|\bweder\b|geschlossen/i;
const negated=clause=>NEGATION.test(clause.replace(NOT_A_NEGATION,' '));
// Zahlwörter (eins … zwölf, -zehn, -zig, -hundert, -tausend), z. B. „hundertneunundsechzig“, „fünf“, „sechzig“.
const NUMBER_WORD='\\b[a-zäöüß]*(?:eins|zwei|drei|vier|fünf|fuenf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwoelf|zig|ßig|ssig|hundert|tausend)\\b';
const PRICE=/\d[\d.,]*\s*(?:€|euro\b|eur\b)|(?:€|\beur(?:o)?)\s*\d|\d\s*[,.]\s*[-–—](?!\s*\d)/i;
const PRICE_WORD=new RegExp(NUMBER_WORD+'\\s*(?:€|euro\\b|eur\\b)','i');
const DISTANCE=new RegExp('(?:\\d+(?:[,.]\\d+)?|'+NUMBER_WORD+')\\s*-?\\s*(?:km|kilometern?)\\b','i');
const RATING=new RegExp('(?:\\d+|'+NUMBER_WORD+'|\\bein)\\s*-?\\s*(?:google[- ]?)?(?:sternen?|bewertungen|rezensionen)\\b','i');
const GUARANTEE=/garantie|garantier|zusicher|zugesichert/gi;
const DURATION=new RegExp('(?:\\d+|'+NUMBER_WORD+')\\s*-?\\s*(?:jahre?n?|monate?n?)\\b','i');
// Lars, 24.12.2026, 02:00 Uhr: Bei Keramik gelten genau diese Standzeiten (Ceramic bis zu 1 Jahr, High End 3 bis 4 Jahre) und für
// High End genau diese Garantie mit allen Bedingungen (GARANTIE_HIGH_END). Jede andere Zahl oder gekürzte Garantie bleibt ein Verstoß.
const KERAMIK_STANDZEIT=/\bstandzeit (?:bis zu 1 jahr|3 bis 4 jahre)(?![a-zäöüß])/gi;
// Die Garantie und die Standzeiten, die Lars selbst beim Paket eingetragen hat (`erlaubt`), gelten wörtlich ebenso.
const ohneFreigegebenes=(text,erlaubt=[])=>{
  const rest=[...(/high end/i.test(text)?[GARANTIE_HIGH_END]:[]),...erlaubt].reduce((value,angabe)=>value.split(angabe).join(' '),text);
  return /keramik|ceramic/i.test(text)?rest.replace(KERAMIK_STANDZEIT,' '):rest;
};
const DURABLE=/haltbar|\bhält\b|\bhalten\b|schutz|schützt|standzeit|lebensdauer/i;
// Wochentage: Abkürzungen und „täglich“ werden vor dem Prüfen ausgeschrieben („Sa & So“, „Mo–Sa“, „7 Tage“).
/** @type {[RegExp,string][]} */
const DAY_WORDS=[
  [/\bsa\.?\s*(?:[-–—/&+]|und|bis)\s*so\b\.?/gi,' Wochenende '],
  [/\b(?:mo|di|mi|do|fr)\.?\s*(?:[-–—/]|bis)\s*so\b\.?/gi,' Wochenende '],
  [/\b(?:mo|di|mi|do|fr)\.?\s*(?:[-–—/]|bis)\s*sa\b\.?/gi,' Samstag '],
  [/\bsa\b\.?/gi,' Samstag '],
  [/\bt(?:ä|ae)glich\b|\bjeden\s+tag\b|\ban\s+allen\s+tagen\b|\balle\s+tage\b|\b(?:sieben|7)\s+tage\b|\b(?:24|7)\s*\/\s*7\b|\brund\s+um\s+die\s+uhr\b|\b365\s+tage\b/gi,' Wochenende ']
];
const spellOutDays=text=>DAY_WORDS.reduce((value,[pattern,replacement])=>value.replace(pattern,replacement),text);
const OFF_DAY=/wochenend|samstag|sonntag|feiertag|\bsonn-|\babends\b|feierabend/i;
const OFFER=/termin|geöffnet|geoeffnet|\boffen\b|möglich|moeglich|abhol|absprache|bring|rückgabe|rueckgabe|übergabe|uebergabe|annahme|buchbar|buchen|arbeite|für\s+(?:sie|dich|euch)\s+da\b|\d{1,2}[:.]\d{2}|\buhr\b/i;

/**
 * Regeln für öffentlichen Freitext: [Kennung, Prüfung (true = Verstoß), Meldung].
 * Preise stehen nie im Text, damit es nur eine Quelle gibt (Preis-Datenkern) und alte Preise nicht stehen bleiben.
 * Korrektur-Etappe (QA Muse): Schreibweisen ohne Ziffern (Zahlwörter, „169,-“, „EUR169“), Synonyme
 * („zugesichert“, Haltbarkeit in Jahren), Abkürzungen („Sa & So“, „täglich“) und Verneinung nur im selben Teilsatz.
 */
/** @type {[string,(text:string,erlaubt?:string[])=>boolean,string][]} */
const RULES=[
  ['preis',text=>PRICE.test(text)||PRICE_WORD.test(text),'Preise nicht im Freitext. Preise kommen nur aus dem Preis-Datenkern (live gelten bis zum V10-Gesamtlivegang die bisherigen Preise).'],
  ['garantie',(value,erlaubt)=>{const text=ohneFreigegebenes(value,erlaubt);return [...text.matchAll(GUARANTEE)].some(match=>!/(?:keine|kein|nicht|ohne)\s+$/i.test(text.slice(0,match.index)))||
    sentences(text).some(sentence=>clauses(sentence).some(clause=>DURATION.test(clause)&&DURABLE.test(clause)&&!negated(clause)));},
    'Keine Garantien oder Garantiezeiten behaupten (Faktenblatt 2.7).'],
  ['nachzahlung',text=>sentences(text).some(sentence=>/nachzahlung|nachforderung|nachberechnung/i.test(sentence)&&
    /\bohne\b|\bkein(?:e[nmrs]?)?\b|\bnull\b|\bnichts\b|\b0\s*(?:€|euro|eur)|ausgeschlossen|garantiert/i.test(sentence)&&
    !/kein(?:e[nmrs]?)?\s+garantie|nicht\s+garantier|ohne\s+garantie|nicht\s+ausgeschlossen|nicht\s+aus(?:zu)?schlie(?:ß|ss)en/i.test(sentence)),
    'Keine Zusage „ohne Nachzahlung“ bei Leasing (Faktenblatt 2.7).'],
  ['bewertung',text=>/\d+[,.]\d\s*(?:\/\s*5|von\s*(?:5|fünf|fuenf))/i.test(text)||RATING.test(text),'Bewertungen nicht im Text festschreiben, nur aus der Live-Quelle anzeigen.'],
  ['entfernung',text=>DISTANCE.test(text),'Keine Entfernungsangaben. Die Abholung richtet sich nach der Ortsliste (alte km-Regel gilt nicht).'],
  ['termine',text=>sentences(spellOutDays(text)).some(sentence=>clauses(sentence).some(clause=>!negated(clause)&&(
    (OFF_DAY.test(clause)&&OFFER.test(clause))||
    (/au(?:ß|ss)erhalb/i.test(clause)&&/öffnungszeit|oeffnungszeit|werkstattzeit|zeiten/i.test(clause))))),
    'Keine Termine außerhalb der Öffnungszeiten oder am Wochenende behaupten (offener Punkt O7).'],
  ['slogan',text=>/no[\s\-–—_.]*compromise|only[\s\-–—_.]*results?\b/i.test(text.split(SLOGAN).join(' ')),'Slogan nur exakt „No Compromise. Only Results.“ (Singular, Faktenblatt 1).']
];
export const PUBLIC_TEXT_RULES=Object.freeze(RULES.map(rule=>Object.freeze(rule)));

/**
 * Prüft öffentlichen Freitext. Ergebnis: Liste der Verstöße (leer = in Ordnung).
 * @param {unknown} text @param {string[]} [erlaubt] Garantie und Standzeiten aus den Paketen (gepflegteAngaben) @returns {string[]}
 */
export function checkPublicText(text,erlaubt=[]){
  const value=String(text??'');
  return PUBLIC_TEXT_RULES.filter(([,broken])=>broken(value,erlaubt)).map(([,,message])=>message);
}

const EINHEIT='(?:minuten?|min\\.?|stunden?|std\\.?|h|tagen?|tage|tag|werktagen?|werktage|werktag|wochen?)';
const ZEIT=new RegExp('\\b(?:\\d+(?:[.,]\\d+)?|eine?r?|zwei|drei|vier|fünf|sechs|sieben|acht|halbe[rn]?|halben)\\s*-?\\s*'+EINHEIT+'(?![a-zäöüß])','i');
/** Lars, 23.12.2026: „Keine Zeiten anzeigen, nirgends im Konfigurator.“ @param {unknown} text */
export const nenntDauer=text=>ZEIT.test(String(text??''));
export const ZEIT_MELDUNG='Keine Zeitangaben im Konfigurator (deine Vorgabe vom 23.12.2026).';

/** Texte, die genau so auf der Webseite stehen oder bis zum letzten Abgleich standen (z. B. mit der Sternezahl in der Google-Beschreibung). */
const HEUTIGE_TEXTE=new Set();
{const sammeln=(/** @type {any} */value)=>{if(typeof value==='string')HEUTIGE_TEXTE.add(value.trim());else if(value&&typeof value==='object')Object.values(value).forEach(sammeln);};sammeln(WEBSEITE_STARTBESTAND);sammeln(WEBSEITE_FRUEHER);}
/**
 * Wie checkPublicText, lässt aber den unveränderten heutigen Webseitentext gelten: Sonst könnte Lars bei einer Seite nicht die
 * Einleitung ändern, weil ihre alte Google-Beschreibung eine Regel verletzt. Jede neue Fassung eines Texts wird voll geprüft.
 * @param {unknown} text @param {string[]} [erlaubt] @returns {string[]}
 */
export const textProblems=(text,erlaubt=[])=>HEUTIGE_TEXTE.has(String(text??'').trim())?[]:checkPublicText(text,erlaubt);
/** Garantie und Standzeiten, die Lars beim Paket pflegt. Nur dieser Wortlaut darf auch in anderen Texten stehen. @param {any} angebot @returns {string[]} */
export const gepflegteAngaben=angebot=>(angebot?.pakete??[]).flatMap((/** @type {any} */item)=>[item.garantie,item.standzeit]).filter((/** @type {unknown} */value)=>typeof value==='string'&&value.trim().length>0);

/** Öffnungszeiten laut Faktenblatt (Mo–Fr 09:00–17:00; Sa/So und Feiertage geschlossen). Änderung nur per Code-PR mit Faktenblatt. */
export const WORKSHOP_HOURS=Object.freeze({openDays:Object.freeze(['mo','di','mi','do','fr']),opens:'09:00',closes:'17:00'});
const DAY_NAMES=Object.freeze({mo:'Montag',di:'Dienstag',mi:'Mittwoch',do:'Donnerstag',fr:'Freitag',sa:'Samstag',so:'Sonntag'});
const germanDate=(/** @type {string} */value)=>value.split('-').reverse().join('.');

/**
 * Abweichungen der Öffnungszeiten vom Faktenblatt: Wochenende oder Feiertag geöffnet, Mo–Fr vor 09:00 oder nach 17:00.
 * Weniger (geschlossen, kürzer) ist keine Abweichung. KI und Mitarbeiter legen solche Abweichungen nie an; Lars nur mit
 * ausdrücklicher Bestätigung je Abweichung beim Veröffentlichen.
 * @param {{week?:any[],specialDays?:any[]}} openingHours
 * @returns {{code:string,area:'oeffnungszeiten',text:string}[]}
 */
export function openingHoursDeviations(openingHours){
  /** @type {{code:string,area:'oeffnungszeiten',text:string}[]} */ const result=[];
  for(const entry of openingHours?.week??[]){
    if(entry.closed)continue;
    const name=DAY_NAMES[entry.day]??entry.day,times=entry.opens+'–'+entry.closes;
    if(!WORKSHOP_HOURS.openDays.includes(entry.day))
      result.push({code:'oeffnungszeiten:'+entry.day,area:'oeffnungszeiten',text:name+' steht auf geöffnet ('+times+'). Faktenblatt: Sa/So geschlossen, keine Wochenendtermine (O7 offen).'});
    else if(entry.opens<WORKSHOP_HOURS.opens||entry.closes>WORKSHOP_HOURS.closes)
      result.push({code:'oeffnungszeiten:'+entry.day,area:'oeffnungszeiten',text:name+' '+times+' liegt außerhalb von 09:00–17:00 (Faktenblatt, O7 offen).'});
  }
  for(const entry of openingHours?.specialDays??[]){
    if(entry.closed)continue;
    result.push({code:'oeffnungszeiten:'+entry.date,area:'oeffnungszeiten',
      text:'Feiertag '+germanDate(entry.date)+(entry.label?' ('+entry.label+')':'')+' steht auf geöffnet ('+entry.opens+'–'+entry.closes+'). Faktenblatt: an Feiertagen geschlossen.'});
  }
  return result;
}

/** Textfeld prüfen: Länge (ohne Leerzeichen am Rand) und Faktenwächter. */
function textField(where,name,value,key,{optional=false,marken=false,erlaubt=/** @type {string[]} */([])}={}){
  if(optional&&value===null)return;
  const [min,max]=TEXT_LIMITS[/** @type {keyof typeof TEXT_LIMITS} */(key)];
  // Google-Texte zählen mit eingesetztem Preis: {preis:classic} steht später als „169 €“ da.
  const length=typeof value==='string'?(marken?markenKurz(value):value).trim().length:-1;
  need(length>=min&&length<=max,`${where}, ${name}: ${min}–${max} Zeichen${marken?' (Platzhalter zählen als Preis)':''}.`);
  const problems=textProblems(value,erlaubt);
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
  return {path:row.path,title:markenLang(row.seo_title),description:markenLang(row.seo_description),canonicalPath:row.canonical_path,canonical:SITE_ORIGIN+(row.canonical_path??row.path),
    schemaType:row.schema_type,focusKeyword:row.focus_keyword,llmsSummary:row.llms_summary};
}
const ids=(/** @type {string} */value)=>JSON.parse(value);

/**
 * Baut aus den Zeilen eines Stands den Teil „content“ und prüft ihn vollständig.
 * @param {(table:string)=>any[]} take Zeilen einer Tabelle im gewählten Stand (ohne Papierkorb)
 * @param {{priceModel:any,pickup:any,angebot?:any}} context Preismodell und Abholung desselben Stands (für Verweise)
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
 * @param {any} content @param {{priceModel:any,pickup:any,angebot?:any}} context
 */
export function validateContent(content,{priceModel,pickup,angebot=null}){
  const erlaubt=gepflegteAngaben(angebot);
  const field=(/** @type {string} */where,/** @type {string} */name,/** @type {any} */value,/** @type {string} */key,/** @type {{optional?:boolean,marken?:boolean}} */options={})=>textField(where,name,value,key,{...options,erlaubt});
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
    pages.push({where,seo:item.seo,allowed:['Service','WebPage']});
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
    field(where,'SEO-Titel',seo.title,'seoTitle',{marken:true});field(where,'SEO-Beschreibung',seo.description,'seoDescription',{marken:true});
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
      need(paths.has(path)||WEITERE_WEBSEITEN_PFADE.includes(path),`${where}: Seite „${path}“ gibt es in diesem Stand nicht.`);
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
