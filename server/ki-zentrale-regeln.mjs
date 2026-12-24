// KI-Zentrale: Regeln für den Fahrzeugwert. Reine Rechenlogik ohne Datenbank, ohne Netz und ohne KI.
// Der Wert ändert keinen Kundenpreis (Lars, 24.12.2026: Start nur mit Empfehlung und Begutachtung). Ein Aufschlag lässt sich
// eintragen und im Simulator durchrechnen, `preiswirkung` kennt aber nur „aus“.
import {fahrzeugSchluessel} from '../src/konfigurator-angebot.mjs';
import {VERGLEICH} from '../src/datenkern.mjs';
import {quoteV10,roundToNine} from '../src/price-engine-v10.mjs';

export const PAKETE=Object.freeze(['classic','signature','ceramic','high_end']);
export const SICHERHEITEN=Object.freeze(['niedrig','mittel','hoch']);
export const WIRKUNGEN=Object.freeze(['normal','empfehlung','begutachtung']);
export const GRENZFAELLE=Object.freeze(['frage','begutachtung']);
const MAX_EUR=5_000_000;

const ohneAufschlag=()=>({classic:0,signature:0,ceramic:0,high_end:0});
/** Startregel aus dem Fahrzeugwert-Konzept vom 24.12.2026. Gilt, bis Lars eine eigene Fassung veröffentlicht. */
export const STARTREGEL=Object.freeze({
  schema:1,
  preiswirkung:'aus',
  stufen:[
    {id:'normal',label:'Normales Fahrzeug',abEur:0,wirkung:'normal',paket:null,aufschlagEur:ohneAufschlag()},
    {id:'hochwertig',label:'Hochwertiges Fahrzeug',abEur:50000,wirkung:'empfehlung',paket:'ceramic',aufschlagEur:ohneAufschlag()},
    {id:'sehr-hochwertig',label:'Sehr hochwertiges Fahrzeug',abEur:80000,wirkung:'empfehlung',paket:'high_end',aufschlagEur:ohneAufschlag()},
    {id:'luxus',label:'Luxusfahrzeug',abEur:120000,wirkung:'begutachtung',paket:null,aufschlagEur:ohneAufschlag()}
  ],
  sicherheitMin:'mittel',
  grenzfall:'begutachtung',
  wertGueltigTage:180,
  sonderfahrzeuge:[]
});

export class RegelFehler extends Error{constructor(message){super(message);this.status=422;}}
function need(ok,message){if(!ok)throw new RegelFehler(message);}
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const euro=value=>Number.isInteger(value)&&value>=0&&value<=MAX_EUR;
function keys(value,list,what){need(isObject(value)&&Object.keys(value).sort().join()===[...list].sort().join(),what+': Angaben fehlen oder sind unbekannt.');}
export const istTag=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

/** Prüft eine Regel-Fassung vollständig und gibt sie unverändert zurück. @param {any} regel */
export function pruefeRegel(regel){
  keys(regel,Object.keys(STARTREGEL),'Regel');
  need(regel.schema===1,'Diese Regel-Fassung ist unbekannt.');
  need(regel.preiswirkung==='aus','Ein Aufschlag auf Kundenpreise ist nicht freigegeben. Der Wert wirkt nur auf Empfehlung und Begutachtung.');
  need(Array.isArray(regel.stufen)&&regel.stufen.length>=2&&regel.stufen.length<=8,'Bitte 2 bis 8 Wertstufen anlegen.');
  const ids=new Set();
  regel.stufen.forEach((stufe,index)=>{
    keys(stufe,['id','label','abEur','wirkung','paket','aufschlagEur'],'Wertstufe '+(index+1));
    need(typeof stufe.id==='string'&&/^[a-z0-9][a-z0-9-]{0,39}$/.test(stufe.id)&&!ids.has(stufe.id),'Wertstufe '+(index+1)+': Kennung fehlt oder ist doppelt.');ids.add(stufe.id);
    need(isText(stufe.label,60),'Wertstufe '+(index+1)+': Name fehlt.');
    need(euro(stufe.abEur)&&(index===0?stufe.abEur===0:stufe.abEur>regel.stufen[index-1].abEur),'„'+stufe.label+'“: Die Grenzen müssen bei 0 € beginnen und aufsteigen.');
    need(WIRKUNGEN.includes(stufe.wirkung),'„'+stufe.label+'“: Wirkung ist unbekannt.');
    need(stufe.wirkung==='empfehlung'?PAKETE.includes(stufe.paket):stufe.paket===null,'„'+stufe.label+'“: Ein Paket gehört nur zu einer Empfehlung.');
    keys(stufe.aufschlagEur,PAKETE,'„'+stufe.label+'“: Aufschlag');
    need(PAKETE.every(paket=>euro(stufe.aufschlagEur[paket])&&stufe.aufschlagEur[paket]<=500),'„'+stufe.label+'“: Aufschlag bitte zwischen 0 und 500 €.');
  });
  need(SICHERHEITEN.includes(regel.sicherheitMin),'Mindest-Sicherheit ist unbekannt.');
  need(GRENZFAELLE.includes(regel.grenzfall),'Regel für Grenzfälle ist unbekannt.');
  need(Number.isInteger(regel.wertGueltigTage)&&regel.wertGueltigTage>=1&&regel.wertGueltigTage<=730,'Gültigkeit bitte zwischen 1 und 730 Tagen.');
  need(Array.isArray(regel.sonderfahrzeuge)&&regel.sonderfahrzeuge.length<=300,'Höchstens 300 Sonderfahrzeuge.');
  const sonder=new Set();
  for(const item of regel.sonderfahrzeuge){
    keys(item,['id','marke','modell','baujahrVon','baujahrBis','wertVonEur','wertBisEur','sicherheit','stand','quelle','begutachtung','notiz'],'Sonderfahrzeug');
    need(typeof item.id==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(item.id)&&!sonder.has(item.id),'Sonderfahrzeug: Kennung fehlt oder ist doppelt.');sonder.add(item.id);
    const name='„'+item.marke+' '+item.modell+'“';
    need(isText(item.marke,60)&&isText(item.modell,60),'Sonderfahrzeug: Marke und Modell angeben.');
    for(const jahr of [item.baujahrVon,item.baujahrBis])need(jahr===null||Number.isInteger(jahr)&&jahr>=1900&&jahr<=2100,name+': Baujahr ist ungültig.');
    need(item.baujahrVon===null||item.baujahrBis===null||item.baujahrVon<=item.baujahrBis,name+': Baujahre sind vertauscht.');
    const mitWert=item.wertVonEur!==null||item.wertBisEur!==null;
    if(mitWert)need(euro(item.wertVonEur)&&euro(item.wertBisEur)&&item.wertVonEur<=item.wertBisEur&&SICHERHEITEN.includes(item.sicherheit)&&istTag(item.stand)&&isText(item.quelle,120),name+': Zum Wert gehören Spanne, Sicherheit, Datum und Quelle.');
    else need(item.sicherheit===null&&item.stand===null&&item.quelle===null,name+': Ohne Wert bitte keine Quelle eintragen.');
    need(typeof item.begutachtung==='boolean'&&(mitWert||item.begutachtung),name+': Bitte einen Wert oder „immer begutachten“ angeben.');
    need(typeof item.notiz==='string'&&item.notiz.length<=300,name+': Notiz ist zu lang.');
  }
  return regel;
}

/** Fahrzeug aus Marke, Modell und Baujahr, ohne Personenbezug. @param {any} input */
export function pruefeFahrzeug(input){
  const kurz=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,60):'';
  const jahr=Number(input?.baujahr);
  return {marke:kurz(input?.marke),modell:kurz(input?.modell),baujahr:Number.isInteger(jahr)&&jahr>=1900&&jahr<=2100?jahr:null};
}
export const wertSchluessel=fahrzeug=>[fahrzeugSchluessel(fahrzeug.marke),fahrzeugSchluessel(fahrzeug.modell),fahrzeug.baujahr??'ohne'].join('|');

/** Passender eigener Eintrag. Der genauere (engere Baujahre) gewinnt. @param {any} regel @param {any} fahrzeug */
export function sonderfahrzeug(regel,fahrzeug){
  const marke=fahrzeugSchluessel(fahrzeug.marke),modell=fahrzeugSchluessel(fahrzeug.modell);
  if(!marke||!modell)return null;
  const spanne=item=>(item.baujahrBis??2100)-(item.baujahrVon??1900);
  return regel.sonderfahrzeuge.filter(item=>fahrzeugSchluessel(item.marke)===marke&&fahrzeugSchluessel(item.modell)===modell
    &&((item.baujahrVon===null&&item.baujahrBis===null)||fahrzeug.baujahr!==null&&(item.baujahrVon===null||fahrzeug.baujahr>=item.baujahrVon)&&(item.baujahrBis===null||fahrzeug.baujahr<=item.baujahrBis)))
    .sort((a,b)=>spanne(a)-spanne(b)||a.id.localeCompare(b.id))[0]??null;
}

/** Geprüfte Wertspanne oder null. Ein Wertdienst darf nie ein anderes Format liefern. @param {any} wert */
export function pruefeWert(wert){
  if(!isObject(wert)||!euro(wert.vonEur)||!euro(wert.bisEur)||wert.vonEur>wert.bisEur||wert.bisEur===0)return null;
  if(!SICHERHEITEN.includes(wert.sicherheit)||!isText(wert.quelle,120)||!istTag(wert.stand))return null;
  return {vonEur:wert.vonEur,bisEur:wert.bisEur,sicherheit:wert.sicherheit,quelle:wert.quelle.trim(),stand:wert.stand};
}

const stufeVon=(regel,eur)=>regel.stufen.reduce((treffer,stufe)=>eur>=stufe.abEur?stufe:treffer,regel.stufen[0]);
const geld=eur=>eur.toLocaleString('de-DE')+' €';
/**
 * Feste Grenzlogik. Eine Spanne über eine Grenze oder eine geringe Sicherheit wird nie geraten, sondern führt zu Frage oder Begutachtung.
 * `aufschlagEur` ist immer 0: Der Wert ändert keinen Preis.
 * @param {any} regel @param {{fahrzeug:any,wert:any,persoenlich?:boolean,heute?:Date}} eingabe persoenlich = der Konfigurator verlangt schon eine Begutachtung
 */
export function bewerteFahrzeug(regel,{fahrzeug,wert,persoenlich=false,heute=new Date()}){
  const ergebnis=(art,grund,rest={})=>({ergebnis:art,grund,stufe:null,paket:null,aufschlagEur:0,...rest});
  if(!fahrzeug.marke||!fahrzeug.modell)return ergebnis('frage','Marke oder Modell fehlt.');
  const eintrag=sonderfahrzeug(regel,fahrzeug);
  if(persoenlich)return ergebnis('begutachtung','Fahrzeugart ohne Festpreis (Luxus oder Oldtimer).');
  if(eintrag?.begutachtung)return ergebnis('begutachtung','Eigener Eintrag: '+(eintrag.notiz.trim()||'immer begutachten')+'.');
  const spanne=pruefeWert(wert);
  if(!spanne)return ergebnis('ohne_wert','Kein belegter Wert vorhanden. Es gilt der normale Preis.');
  if((heute.getTime()-Date.parse(spanne.stand))/86400000>regel.wertGueltigTage)return ergebnis(regel.grenzfall,'Der Wert vom '+spanne.stand.split('-').reverse().join('.')+' ist zu alt.');
  const unten=stufeVon(regel,spanne.vonEur),oben=stufeVon(regel,spanne.bisEur);
  if(SICHERHEITEN.indexOf(spanne.sicherheit)<SICHERHEITEN.indexOf(regel.sicherheitMin))return ergebnis(regel.grenzfall,'Die Wertangabe ist zu unsicher ('+spanne.sicherheit+').');
  if(unten.id!==oben.id){
    // Gleiche Folge auf beiden Seiten der Grenze: nichts zu entscheiden.
    if(unten.wirkung==='normal'&&oben.wirkung==='normal')return ergebnis('normal','Beide Wertstufen haben dieselbe Folge.',{stufe:unten.id});
    return ergebnis(regel.grenzfall,'Die Wertspanne '+geld(spanne.vonEur)+' bis '+geld(spanne.bisEur)+' liegt über der Grenze von '+geld(oben.abEur)+'.');
  }
  return ergebnis(unten.wirkung,'Wert '+geld(spanne.vonEur)+' bis '+geld(spanne.bisEur)+' liegt in „'+unten.label+'“.',{stufe:unten.id,paket:unten.paket});
}

/** Beispiele für Vorschau und Tests. Die Werte sind erfundene Testwerte, keine Marktpreise. */
export const BEISPIELE=Object.freeze([
  {name:'VW Golf',fahrzeug:{marke:'VW',modell:'Golf',baujahr:2019},klasse:'kompakt',wert:[14000,18000,'hoch']},
  {name:'VW Golf GTI',fahrzeug:{marke:'VW',modell:'Golf GTI',baujahr:2022},klasse:'kompakt',wert:[27000,33000,'hoch']},
  {name:'VW Touran',fahrzeug:{marke:'VW',modell:'Touran',baujahr:2020},klasse:'van_transporter',wert:[21000,26000,'hoch']},
  {name:'VW Caddy',fahrzeug:{marke:'VW',modell:'Caddy',baujahr:2021},klasse:'van_transporter',wert:[23000,29000,'hoch']},
  {name:'Mazda MX-5',fahrzeug:{marke:'Mazda',modell:'MX-5',baujahr:2021},klasse:'mittelklasse',wert:[22000,27000,'hoch']},
  {name:'Grenzfall',fahrzeug:{marke:'BMW',modell:'X5',baujahr:2021},klasse:'mittelklasse',wert:[46000,54000,'hoch']},
  {name:'Unsicherer Wert',fahrzeug:{marke:'Audi',modell:'A6',baujahr:2020},klasse:'mittelklasse',wert:[30000,38000,'niedrig']},
  {name:'Sehr hochwertig',fahrzeug:{marke:'BMW',modell:'M5',baujahr:2023},klasse:'mittelklasse',wert:[86000,98000,'hoch']},
  {name:'Porsche 911',fahrzeug:{marke:'Porsche',modell:'911',baujahr:2022},klasse:'mittelklasse',wert:[125000,150000,'hoch'],persoenlich:true},
  {name:'Bentley',fahrzeug:{marke:'Bentley',modell:'Continental GT',baujahr:2021},klasse:'mittelklasse',wert:[160000,190000,'mittel'],persoenlich:true},
  {name:'Oldtimer',fahrzeug:{marke:'Mercedes-Benz',modell:'280 SL',baujahr:1969},klasse:'mittelklasse',wert:null,persoenlich:true},
  {name:'Ohne Wert',fahrzeug:{marke:'Skoda',modell:'Octavia',baujahr:2018},klasse:'mittelklasse',wert:null}
]);

/** Paketpreise eines Preismodells je Zustand (leicht, mittel, stark). null = persönliche Begutachtung. @param {any} model @param {string} klasse */
export function paketPreise(model,klasse){
  return VERGLEICH.map(({name,extras,...zustand})=>({zustand:name,preise:Object.fromEntries(PAKETE.filter(paket=>model.packages[paket]).map(paket=>[paket,quoteV10({package:paket,vehicleClass:klasse,innen:zustand.innen,aussen:zustand.aussen,
    lack:model.packages[paket].lackSurcharge?zustand.lack:'leicht',extras:Object.fromEntries(Object.entries(extras).filter(([key,stufe])=>Object.hasOwn(model.extras[key]?.stages??{},stufe)))},model).totalEur]))}));
}
/** Preis mit Aufschlag, wieder auf 9 gerundet. Nur im Simulator. */
export const mitAufschlag=(preisEur,aufschlagEur)=>preisEur===null||!aufschlagEur?preisEur:roundToNine((preisEur+aufschlagEur)*100);

/**
 * Rechnet eine Regel-Fassung gegen die geltenden Preise durch, ohne etwas zu speichern.
 * `heute` bleibt der Kundenpreis. `probe` zeigt, was ein Aufschlag bewirken würde.
 * @param {any} regel @param {any} model
 */
export function simuliere(regel,model,heute=new Date()){
  pruefeRegel(regel);
  const tag=heute.toISOString().slice(0,10),konflikte=[],aufschlaege=regel.stufen.some(stufe=>PAKETE.some(paket=>stufe.aufschlagEur[paket]>0));
  const klassen=Object.entries(model.vehicleClasses).filter(([,klasse])=>klasse.priceMode==='price').map(([id])=>id);
  if(aufschlaege)for(const stufe of regel.stufen)for(const klasse of klassen)for(const {zustand,preise} of paketPreise(model,klasse)){
    const reihe=PAKETE.filter(paket=>typeof preise[paket]==='number').map(paket=>({paket,preis:mitAufschlag(preise[paket],stufe.aufschlagEur[paket])}));
    for(let i=1;i<reihe.length;i++)if(reihe[i].preis<=reihe[i-1].preis)konflikte.push(stufe.label+', '+model.vehicleClasses[klasse].label+', '+zustand+': '+reihe[i-1].paket+' wäre nicht mehr günstiger als '+reihe[i].paket+'.');
  }
  const beispiele=BEISPIELE.map(beispiel=>{
    const wert=beispiel.wert?{vonEur:beispiel.wert[0],bisEur:beispiel.wert[1],sicherheit:beispiel.wert[2],quelle:'Testwert',stand:tag}:null;
    const ergebnis=bewerteFahrzeug(regel,{fahrzeug:beispiel.fahrzeug,wert,persoenlich:beispiel.persoenlich,heute});
    const stufe=regel.stufen.find(item=>item.id===ergebnis.stufe);
    const klasse=beispiel.klasse,leicht=Object.hasOwn(model.vehicleClasses,klasse)?paketPreise(model,klasse)[0].preise:{};
    return {name:beispiel.name,baujahr:beispiel.fahrzeug.baujahr,klasse:model.vehicleClasses[klasse]?.label??klasse,wert,ergebnis:ergebnis.ergebnis,grund:ergebnis.grund,paket:ergebnis.paket,
      preise:PAKETE.map(paket=>({paket,heute:beispiel.persoenlich?null:leicht[paket]??null,probe:beispiel.persoenlich?null:mitAufschlag(leicht[paket]??null,stufe?.aufschlagEur[paket]??0)}))};
  });
  return {beispiele,konflikte:konflikte.slice(0,20),konflikteAnzahl:konflikte.length,aufschlaege,preiswirkung:'aus'};
}
