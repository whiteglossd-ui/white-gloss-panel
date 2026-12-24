// Konfigurator-Vorschau im Panel (Lars, 24.12.2026, 02:12 Uhr): dieselben Karten, Preise und Empfehlungen wie auf der Webseite, aber aus dem
// Arbeitsstand. Gerechnet wird mit demselben Rechenmodul und denselben Regeln. Nur lesen, live wirkt hier nichts.
import {ANGEBOT_FELDER,empfehle,expressMoeglich,expressPreis,holBringMoeglich} from '../src/konfigurator-angebot.mjs';
import {VERGLEICH} from '../src/datenkern.mjs';
import {EXTREME_STAGE,quoteV10} from '../src/price-engine-v10.mjs';

const ZUSTAND=['innen','aussen','lack'],AUTOMATISCH=['tierhaare','geruch','dachhimmel'];
/** Erlaubte Angaben. „katastrophal“ gibt es bei Innen, Außen und Lack. */
const ERLAUBT=Object.freeze({...ANGEBOT_FELDER,...Object.fromEntries(ZUSTAND.map(feld=>[feld,[...ANGEBOT_FELDER[/** @type {'innen'|'aussen'|'lack'} */(feld)],EXTREME_STAGE]]))});
export const VORSCHAU_START=Object.freeze({klasse:'kompakt',ziel:'alltag',innen:'leicht',aussen:'leicht',lack:'leicht',tierhaare:'keine',geruch:'keine',dachhimmel:'keine'});

function need(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}

/** Angaben aus der Abfrage, Fehlendes mit dem Startwert. @param {URLSearchParams} query @param {any} priceModel @returns {Record<string,string>} */
export function vorschauAngaben(query,priceModel){
  /** @type {Record<string,string>} */ const angaben={...VORSCHAU_START};
  for(const feld of Object.keys(VORSCHAU_START)){const wert=query.get(feld);if(wert!==null)angaben[feld]=wert;}
  need(Object.hasOwn(priceModel.vehicleClasses,angaben.klasse),'Fahrzeugklasse gibt es in diesem Stand nicht.');
  for(const [feld,werte] of Object.entries(ERLAUBT))need(werte.includes(angaben[feld]),'Angabe „'+feld+'“ ist ungültig.');
  return angaben;
}

/**
 * Alle Paketpreise auf einen Blick: je Fahrzeugklasse und Zustand der Preis jedes gezeigten Pakets, null = persönliche Begutachtung.
 * Kleinwagen rechnen wie „Kompakt“ und stehen nicht extra da.
 * „stark“ rechnet mit Tierhaaren, Geruch und Dachhimmel. @param {{priceModel:any,angebot:any}} stand
 */
export function preisUebersicht({priceModel,angebot}){
  const klassen=Object.entries(priceModel.vehicleClasses).filter(([id,klasse])=>klasse.priceMode==='price'&&id!=='kleinwagen');
  return {pakete:angebot.pakete.map((/** @type {any} */paket)=>paket.titel),klassen:klassen.map(([id,klasse])=>({id,label:klasse.label,zeilen:VERGLEICH.map(({name,extras,...zustand})=>({zustand:name,
    preise:angebot.pakete.map((/** @type {any} */paket)=>quoteV10({package:paket.id,vehicleClass:id,innen:zustand.innen,aussen:zustand.aussen,lack:priceModel.packages[paket.id].lackSurcharge?zustand.lack:'leicht',
      extras:Object.fromEntries(Object.entries(extras).filter(([key,stufe])=>Object.hasOwn(priceModel.extras[key]?.stages??{},stufe)))},priceModel).totalEur)}))}))};
}

/**
 * Karten der Paketauswahl für ein Auto. @param {{priceModel:any,angebot:any,content:any}} stand @param {Record<string,string>} angaben
 */
export function konfiguratorVorschau({priceModel,angebot,content},angaben){
  const text=(/** @type {string} */key)=>content.contents.find((/** @type {any} */item)=>item.id==='konfigurator:abschnitt:'+key)?.body??null;
  const extras=Object.fromEntries(AUTOMATISCH.filter(key=>angaben[key]!=='keine'&&Object.hasOwn(priceModel.extras[key]?.stages??{},angaben[key])).map(key=>[key,angaben[key]]));
  const lack=angaben.lack==='unsicher'?'leicht':angaben.lack;
  const empfehlung=empfehle(angebot,angaben);
  const pakete=angebot.pakete.map((/** @type {any} */paket)=>{
    const quote=quoteV10({package:paket.id,vehicleClass:angaben.klasse,innen:angaben.innen,aussen:angaben.aussen,lack:priceModel.packages[paket.id].lackSurcharge||lack===EXTREME_STAGE?lack:'leicht',extras},priceModel);
    return {...paket,preisEur:quote.totalEur,richtwert:quote.guideValue,holBring:holBringMoeglich(angebot,paket.id),empfohlen:empfehlung?.paket===paket.id?{titel:empfehlung.titel,text:empfehlung.text}:null,
      zeilen:quote.customerLines.map(({label,eur,included,onRequest})=>({label,eur,enthalten:included,anfrage:onRequest}))};
  });
  const moeglich=expressMoeglich(angaben);
  const karten=angebot.express.map((/** @type {any} */item)=>({id:item.id,label:item.label,text:item.text,preisEur:expressPreis(item,angaben.klasse)})).filter((/** @type {any} */item)=>item.preisEur!==null);
  return {angaben,ueberschrift:text('paketwahl:titel'),erklaerung:[text('paketwahl:text'),text('paketwahl:preis')].filter(Boolean).join(' '),pakete,holBring:angebot.holBring.text,
    express:{moeglich:moeglich&&karten.length>0,karten:moeglich?karten:[],titel:text('express:titel'),text:moeglich?text('express:text'):text('express:stark'),bedingungen:text('express:tipp')},partner:angebot.partner,uebersicht:preisUebersicht({priceModel,angebot})};
}
