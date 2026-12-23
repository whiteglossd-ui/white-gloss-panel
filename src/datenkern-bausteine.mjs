// Bausteine des Konfigurators im Datenkern (Lars, 23.12.2026): Zeilen aus dk_bausteine ↔ Liste, mit der rechne() arbeitet.
// Nur hier wird übersetzt. Regeln und Rechnung stehen in src/konfigurator-bausteine.mjs, byte-gleich auf der Webseite.
// Ergebnis ist der Teil „bausteine“ einer Freigabe. Ältere Freigaben haben ihn nicht und bleiben gültig.
import {BAUSTEINE,bausteinPreise,paketAbweichungen,pruefeBausteine} from './konfigurator-bausteine.mjs';
import {PRICE_JUMP_PERCENT} from './price-engine-v10.mjs';
import {textProblems} from './datenkern-inhalte.mjs';

function need(ok,message,status=422){if(!ok)throw Object.assign(new Error(message),{status});}
const bit=(/** @type {boolean} */value)=>value?1:0;
const parse=(/** @type {string} */value)=>JSON.parse(value);

/** Spalten mit derselben Bedeutung wie das Feld im Rechenmodul. */
const GLEICH=/** @type {const} */(['label','bereich','zustand','gruppe','text','tipp']);
const LISTEN=/** @type {const} */([['braucht','braucht'],['enthalten_in','enthaltenIn'],['ausschluss','ausschluss'],['nur_material','nurMaterial'],['pakete','pakete'],['empfehlungen','empfehlungen'],['details','details']]);
const JA_NEIN=/** @type {const} */(['faktor','ab','richtwert','grundlage']);

/**
 * „Inklusive“ (steckt immer in einem anderen Baustein) liegt in der Datenbank als preis_art „partner“ in einem anderen Bereich als „Partner“:
 * beide haben keinen Betrag. Die Prüfregel der Tabelle kennt nur vier Preisarten und ließe sich nur mit einem Umbau der Tabelle ändern.
 */
const ohneBetrag=(/** @type {{preis_art:string,bereich:string}} */row)=>row.preis_art==='partner'&&row.bereich!=='partner'?'inklusive':row.preis_art;

/** Startwerte: der eingebaute Stand, Reihenfolge = Anzeige. @param {readonly any[]} [liste] */
export function bausteinSeedRows(liste=BAUSTEINE){
  return liste.map((item,index)=>({table:'dk_bausteine',values:{id:item.id,...Object.fromEntries(GLEICH.map(key=>[key,item[key]])),
    preis_art:item.preisArt==='inklusive'?'partner':item.preisArt,preis_eur:item.preisEur,preis_quelle:item.preisQuelle,regel_paket:item.regelPaket,...Object.fromEntries(JA_NEIN.map(key=>[key,bit(item[key])])),
    ...Object.fromEntries(LISTEN.map(([column,key])=>[column,JSON.stringify(item[key]??[])])),bestaetigt:bit(item.status==='bestaetigt'),media_ids:'[]',sort_order:(index+1)*10}}));
}

/**
 * Zeilen eines Stands → Liste. Ohne Zeilen null: Dann gelten auf der Webseite die eingebauten Bausteine.
 * Liegt ein Extra im Papierkorb oder ist es nicht aktiv, fehlt auch sein Baustein: Ohne Preis wird nichts angeboten.
 * Verweise „enthalten in“ und „geht nicht zusammen mit“ auf fehlende Bausteine fallen weg, „braucht“ dagegen ist ein Fehler.
 * @param {any[]} rows @param {any} model
 */
export function bausteineAus(rows,model){
  const dabei=rows.filter(row=>row.preis_art!=='extra'||Object.hasOwn(model.extras,row.preis_quelle)),ids=new Set(dabei.map(row=>row.id));
  if(dabei.length===0)return null;
  return dabei.map(row=>{
    const listen=/** @type {Record<string,any>} */(Object.fromEntries(LISTEN.map(([column,key])=>[key,parse(row[column])])));
    for(const key of ['enthaltenIn','ausschluss'])listen[key]=listen[key].filter((/** @type {string} */id)=>ids.has(id));
    const foto=parse(row.media_ids)[0]??null;
    return {id:row.id,label:row.label,bereich:row.bereich,preisArt:ohneBetrag(row),preisEur:row.preis_eur,preisQuelle:row.preis_quelle,faktor:row.faktor===1,ab:row.ab===1,richtwert:row.richtwert===1,
      zustand:row.zustand,grundlage:row.grundlage===1,braucht:listen.braucht,enthaltenIn:listen.enthaltenIn,ausschluss:listen.ausschluss,gruppe:row.gruppe,nurMaterial:listen.nurMaterial,regelPaket:row.regel_paket,
      pakete:listen.pakete,empfehlungen:listen.empfehlungen,status:row.bestaetigt===1?'bestaetigt':'vorschlag',text:row.text,tipp:row.tipp,details:listen.details,foto:foto?{id:foto}:null};
  });
}

const EINHEIT='(?:minuten?|min\\.?|stunden?|std\\.?|h|tagen?|tage|tag|werktagen?|werktage|werktag|wochen?)';
const ZEIT=new RegExp('\\b(?:\\d+(?:[.,]\\d+)?|eine?r?|zwei|drei|vier|fünf|sechs|sieben|acht|halbe[rn]?|halben)\\s*-?\\s*'+EINHEIT+'(?![a-zäöüß])','i');
/** Lars, 23.12.2026: „Keine Zeiten anzeigen, nirgends im Konfigurator.“ @param {unknown} text */
export const nenntDauer=text=>ZEIT.test(String(text??''));
export const ZEIT_MELDUNG='Keine Zeitangaben im Konfigurator (deine Vorgabe vom 23.12.2026).';

/** Öffentliche Texte und Fotos der Bausteine prüfen, dazu die Regeln des Rechenmoduls. @param {any} liste @param {{priceModel:any,content:any}} stand */
export function validateBausteine(liste,{priceModel,content}){
  try{pruefeBausteine(liste,priceModel);}catch(error){need(false,/** @type {Error} */(error).message);}
  const media=new Set(content.media.map((/** @type {any} */item)=>item.id));
  for(const item of liste){
    const where='Baustein „'+item.label+'“';
    for(const [name,value] of [['Name',item.label],['Text',item.text],['Tipp',item.tipp],...item.details.map((/** @type {string} */line)=>['Details',line]),...item.empfehlungen.map((/** @type {{weil:string}} */regel)=>['Begründung',regel.weil])]){
      const problems=textProblems(value);
      need(problems.length===0,`${where}, ${name}: ${problems[0]}`);
      need(!nenntDauer(value),`${where}, ${name}: ${ZEIT_MELDUNG}`);
    }
    need(item.foto===null||media.has(item.foto.id),`${where}: Bild „${item.foto?.id}“ gibt es in diesem Stand nicht.`);
  }
  return liste;
}

/** Gleiche Schwelle wie priceDeviations. Eigene Fassung, weil die Preis-Engine byte-gleich mit der Webseite bleibt. @param {number|null} old @param {number|null} now */
function sprung(old,now){
  if(old===now)return null;
  if(old===null)return 'neu mit Preis';
  if(now===null)return 'Preis entfällt';
  const percent=Math.round((now-old)/old*1000)/10;
  return Math.abs(percent)>PRICE_JUMP_PERCENT?(percent>0?'+':'−')+Math.abs(percent).toLocaleString('de-DE')+' %, starke Änderung (über '+PRICE_JUMP_PERCENT+' %)':null;
}

/** Pakete sind seit dem Ratgeber nur noch interner Abgleich: Erst ab dieser Lücke fragt der Veröffentlichen-Dialog nach. */
const PAKET_TOLERANZ_PROZENT=10;

/**
 * Preis-Abweichungen der Bausteine, die Lars beim Veröffentlichen einzeln bestätigt: starke Änderung eines eigenen Preises gegenüber der
 * letzten Freigabe (sonst dem eingebauten Stand), neuer oder entfallener eigener Preis, Voreinstellung deutlich neben dem Paketpreis.
 * @param {any} liste @param {any} model @param {any} [vorher] @returns {{code:string,area:'preise',text:string}[]}
 */
export function bausteinDeviations(liste,model,vorher=null){
  if(!liste)return [];
  const eigene=(/** @type {readonly any[]} */list)=>new Map(list.filter(item=>item.preisArt==='eigen').map(item=>[item.id,item]));
  const alt=eigene(vorher??BAUSTEINE),neu=eigene(liste);
  /** @type {{code:string,area:'preise',text:string}[]} */ const result=[];
  for(const id of new Set([...neu.keys(),...alt.keys()])){
    const old=alt.get(id)?.preisEur??null,now=neu.get(id)?.preisEur??null,grund=sprung(old,now);
    if(grund)result.push({code:'preis:baustein:'+id,area:'preise',text:'Baustein „'+(neu.get(id)??alt.get(id)).label+'“: '+(old===null?'—':old+' €')+' → '+(now===null?'—':now+' €')+' ('+grund+').'});
  }
  for(const item of paketAbweichungen(model,liste))if(Math.abs(item.summeEur-item.paketEur)*100>item.paketEur*PAKET_TOLERANZ_PROZENT)result.push({code:'preis:voreinstellung:'+item.paket,area:'preise',text:'Bausteine von „'+item.label+'“ ergeben '+item.summeEur+' €, das Paket kostet '+item.paketEur+' €.'});
  return result;
}

/** Preise für die Anzeige im Panel: eigene und aus Paketen abgeleitete Beträge der Kompaktklasse. @param {any} liste @param {any} model @returns {Record<string,number>} */
export function bausteinBetraege(liste,model){
  if(!liste)return {};
  return Object.fromEntries([...bausteinPreise(model,liste)].map(([id,preis])=>[id,preis.eur]));
}

/** Unverändert gegenüber dem eingebauten Stand (Foto zählt als Änderung). @param {any} item */
export function wieEingebaut(item){
  const start=BAUSTEINE.find((/** @type {any} */other)=>other.id===item.id);
  return Boolean(start)&&JSON.stringify(item)===JSON.stringify({...start});
}
