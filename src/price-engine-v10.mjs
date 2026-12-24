// Preis-Engine V10 für White-Gloss: reine Funktion ohne Abhängigkeiten.
// Quelle aller Werte: docs/panel-zentrale/faktenblatt.md (Abschnitt 2). Werte sind Daten, keine Logik:
// Das Panel kann sie später ändern, ohne diese Datei anzufassen. Kundenpreise haben nie Cent.

const STAGES=Object.freeze(['leicht','mittel','stark']);
/** Zustand, den niemand online einschätzen kann: immer persönliche Begutachtung, kein Preis. */
export const EXTREME_STAGE='katastrophal';
const GUIDE_NOTE='Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.';
const MAX_NOTE='Höchstbetrag – derselbe Arbeitsgang an derselben Fläche wird nur einmal berechnet.';
const REQUEST_NOTE='Einzelne Leistungen nur nach Prüfung – nicht in der Summe.';
const FROM_NOTE='Ab-Preis – genauer Betrag nach Prüfung.';
const INSPECTION_NOTE='Kein Online-Preis – Preis nach persönlicher Prüfung des Fahrzeugs.';

function deepFreeze(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const key of Object.keys(value))deepFreeze(value[key]);}
  return value;
}

/** Preismodell V10 (Faktenblatt 21.12.2026, Preis-Matrix mit Paketen, Aufschlägen je Paket, Zusätzen und Höchstbetrag: Lars, 24.12.2026, 02:04 und 02:11 Uhr). Beträge in ganzen Euro inkl. 19 % MwSt. */
export const PRICE_MODEL_V10=deepFreeze({
  version:'V10',
  packages:{
    classic:{label:'Classic',basePriceEur:169,lackSurcharge:false,listedAsFrom:false,durations:{leicht:'ca. 3 Std.',mittel:'ca. 4 Std.',stark:'ca. 5 Std.'}},
    // Je höher das Paket, desto weniger kostet der Zustand extra: Signature und Ceramic enthalten einen Teil davon schon.
    signature:{label:'Signature',basePriceEur:379,lackSurcharge:true,listedAsFrom:false,durations:{leicht:'ca. 6 Std.',mittel:'ca. 7–8 Std.',stark:'nach Prüfung'},
      surcharges:{innen:{mittel:0,stark:60},aussen:{mittel:0,stark:50},lack:{mittel:0,stark:70}}},
    ceramic:{label:'Ceramic',basePriceEur:599,lackSurcharge:true,listedAsFrom:false,durations:null,
      surcharges:{innen:{mittel:60,stark:140},aussen:{mittel:0,stark:0},lack:{mittel:0,stark:70}}},
    // Keramik-Vollstufe: Zustand und passende Zusätze sind im Preis enthalten, nur die Fahrzeuggröße zählt.
    high_end:{label:'Ceramic High End',basePriceEur:1199,lackSurcharge:true,listedAsFrom:false,durations:null,
      surcharges:{innen:{mittel:0,stark:0},aussen:{mittel:0,stark:0},lack:{mittel:0,stark:0}}}
    // Kein eigenes Leasing-Paket: Die Leasingrückgabe läuft über Signature (Lars, 24.12.2026, 02:12 Uhr).
  },
  surcharges:{
    innen:{mittel:60,stark:140},
    aussen:{mittel:30,stark:80},
    lack:{mittel:70,stark:150}
  },
  vehicleClasses:{
    kleinwagen:{label:'Kleinwagen',factorPercent:100,priceMode:'price'},
    kompakt:{label:'Kompakt',factorPercent:100,priceMode:'price'},
    mittelklasse:{label:'Mittelklasse, Limousine, SUV, Cabrio',factorPercent:125,priceMode:'price'},
    van_transporter:{label:'Van, Transporter',factorPercent:155,priceMode:'price'},
    luxus:{label:'Luxus',factorPercent:null,priceMode:'inspection'},
    oldtimer:{label:'Oldtimer',factorPercent:null,priceMode:'inspection'}
  },
  // Zusätze sind runde Zehner. Weil Paketpreise auf 9 enden, endet auch jede Summe auf 9.
  extras:{
    tierhaare:{label:'Tierhaare',stages:{leicht:0,mittel:60,stark:100},guideStages:['stark'],includedIn:['high_end']},
    geruch:{label:'Geruch',stages:{leicht:0,deutlich:50,stark:100},guideStages:['stark'],includedIn:['high_end']},
    // „standard“ ist das normale Abwischen in der Innenreinigung.
    dachhimmel:{label:'Dachhimmel',stages:{standard:0,leicht:0,flecken:80,stark:140},guideStages:['stark'],fromStages:['stark'],includedIn:['high_end']},
    lederpflege:{label:'Lederpflege',priceEur:150,from:true,includedIn:['high_end']},
    lederfarbe:{label:'Leder-Farbauffrischung',priceEur:100,from:true},
    alcantara:{label:'Alcantara',priceEur:100,from:true,includedIn:['high_end']},
    kunststoffpflege:{label:'Kunststoffpflege',priceEur:40,includedIn:['signature','high_end']},
    felgen_ceramic:{label:'Räder abnehmen, Felgen reinigen und versiegeln',priceEur:120,from:true,includedIn:['high_end']},
    glas:{label:'Glasversiegelung',stages:{front:60,alle:130},includedIn:['high_end']},
    motorraum:{label:'Motorraumreinigung',priceEur:100,from:true,includedIn:['high_end']},
    // Kein Betrag vorgegeben (priceEur null): Preis nach Prüfung, zählt nicht in der Summe.
    klavierlack:{label:'Klavierlack innen polieren',priceEur:null,includedIn:['high_end']},
    cabrio_reinigung:{label:'Cabrioverdeck reinigen',priceEur:100,from:true,includedIn:['high_end']},
    cabrio_impraegnierung:{label:'Cabrioverdeck imprägnieren',priceEur:180,from:true},
    lederreparatur:{label:'Lederreparatur',priceEur:140,from:true},
    textilreparatur:{label:'Textilreparatur',priceEur:120,from:true},
    politur_dreistufig:{label:'Dreistufige Politur',priceEur:250,onlyFor:['ceramic']},
    // Schutzwechsel (F8): Der Betrag ist bereits die Differenz zum enthaltenen Sprühschutz bzw. Wachs.
    polymer:{label:'Polymer-Upgrade',priceEur:30,onlyFor:['classic','signature'],kind:'schutzwechsel'}
  },
  // Kein Online-Preis: Transporter + Keramik (Ceramic oder High End) + eine starke Zustandsstufe (Faktenblatt 2.7).
  noPriceRules:[{vehicleClass:'van_transporter',package:'ceramic',conditionStage:'stark'},{vehicleClass:'van_transporter',package:'high_end',conditionStage:'stark'}],
  maxAmountGroups:[['alcantara','dachhimmel']],
  // Höchstbetrag für mehrere Zusätze zusammen: Der Zustand stapelt sich nicht unbegrenzt.
  bundles:[{label:'Tierhaare, Geruch und Dachhimmel zusammen',extras:['tierhaare','geruch','dachhimmel'],maxEur:190}],
  // Endpreise enden immer auf 9, auch wenn ein Zusatz einmal kein runder Zehner ist (dann Ausgleich im Paketpreis).
  roundTotalToNine:true
});

function need(ok,message){if(!ok)throw new Error(message);}
const wholeEuro=(value,name)=>need(Number.isInteger(value)&&value>=0&&value<=MAX_AMOUNT_EUR,name+': Pflichtwert, nur ganze Euro ab 0.');

/** Plausibilitätsgrenze für den Größenfaktor in Prozent. Schutz gegen Tippfehler, kein Geschäftswert; Änderung nur per Code-PR. */
export const FACTOR_PERCENT_RANGE=Object.freeze([50,300]);
/** Obergrenze für jeden Einzelbetrag in Euro. Schutz gegen Tippfehler, kein Geschäftswert. */
export const MAX_AMOUNT_EUR=100000;
/**
 * Untergrenze für Paket-Grundpreise in Euro (QA Muse: 0 oder 1 € ergab 9 € Kundenpreis). Schutz gegen Tippfehler,
 * kein Geschäftswert; Änderung nur per Code-PR. Extras und Aufschläge dürfen 0 € sein (z. B. Geruch leicht).
 */
export const PACKAGE_MIN_PRICE_EUR=50;
/** Ab dieser Änderung (in Prozent, nach oben oder unten) muss Lars einen Paket-Grundpreis beim Veröffentlichen ausdrücklich bestätigen. */
export const PRICE_JUMP_PERCENT=20;
const KEY=/^[a-z0-9][a-z0-9_-]{0,39}$/;
const SURCHARGE_STAGES=['mittel','stark'];
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const label=(value,name)=>need(typeof value==='string'&&value.trim().length>0&&value.length<=120,name+': Bezeichnung fehlt.');
const flag=(value,name)=>need(typeof value==='boolean',name+': nur ja oder nein.');
function onlyKeys(object,keys,name){for(const key of Object.keys(object))need(keys.includes(key),name+': unbekanntes Feld „'+key+'“.');}
function references(list,known,name){
  need(Array.isArray(list)&&list.length>0,name+': Liste fehlt.');
  for(const key of list)need(known.includes(key),name+': unbekannter Verweis „'+key+'“.');
  need(new Set(list).size===list.length,name+': doppelter Verweis.');
}

/** Aufschläge für innen, außen und Lack, je mittel und stark. */
function surchargeTable(table,name){
  need(isObject(table),name+': Angaben ungültig.');
  onlyKeys(table,['innen','aussen','lack'],name);
  for(const area of ['innen','aussen','lack']){
    need(isObject(table[area]),name+' '+area+' fehlt.');
    onlyKeys(table[area],SURCHARGE_STAGES,name+' '+area);
    for(const stage of SURCHARGE_STAGES)wholeEuro(table[area][stage],name+' '+area+' '+stage);
  }
}

/**
 * Prüft ein Preismodell (z. B. aus dem Datenkern) vollständig und gibt es unverändert zurück.
 * Lehnt unbekannte Felder, Stufen, Regelarten und Verweise ab, damit ein Tippfehler nie still wirkt.
 */
export function validatePriceModel(model){
  need(isObject(model),'Preismodell fehlt.');
  onlyKeys(model,['version','packages','surcharges','vehicleClasses','extras','noPriceRules','maxAmountGroups','bundles','roundTotalToNine'],'Preismodell');
  label(model.version,'Preismodell-Version');
  need(isObject(model.packages)&&Object.keys(model.packages).length>0,'Preismodell ohne Pakete.');
  for(const [key,pkg] of Object.entries(model.packages)){
    const name='Paket '+key;
    need(KEY.test(key)&&isObject(pkg),name+': Kennung oder Angaben ungültig.');
    onlyKeys(pkg,['label','basePriceEur','classPricesEur','lackSurcharge','listedAsFrom','durations','surcharges'],name);
    label(pkg.label,name);wholeEuro(pkg.basePriceEur,'Grundpreis '+key);
    need(pkg.basePriceEur>=PACKAGE_MIN_PRICE_EUR,'Grundpreis '+key+': mindestens '+PACKAGE_MIN_PRICE_EUR+' € (Schutz gegen Tippfehler).');
    flag(pkg.lackSurcharge,'Lackaufschlag '+key);flag(pkg.listedAsFrom,'Ab-Preis '+key);
    if(pkg.surcharges!==undefined)surchargeTable(pkg.surcharges,'Aufschlag '+key);
    need(pkg.durations===null||isObject(pkg.durations),'Dauer '+key+': fehlt oder ungültig.');
    for(const [stage,value] of Object.entries(pkg.durations||{})){need(STAGES.includes(stage),'Dauer '+key+': unbekannte Stufe „'+stage+'“.');label(value,'Dauer '+key+' '+stage);}
  }
  const packageKeys=Object.keys(model.packages);
  need(isObject(model.surcharges),'Aufschläge fehlen.');
  surchargeTable(model.surcharges,'Aufschlag');
  need(isObject(model.vehicleClasses)&&Object.keys(model.vehicleClasses).length>0,'Preismodell ohne Fahrzeugklassen.');
  const [minFactor,maxFactor]=FACTOR_PERCENT_RANGE;
  for(const [key,vehicle] of Object.entries(model.vehicleClasses)){
    need(KEY.test(key)&&isObject(vehicle),'Fahrzeugklasse '+key+': Kennung oder Angaben ungültig.');
    onlyKeys(vehicle,['label','factorPercent','priceMode'],'Fahrzeugklasse '+key);
    label(vehicle.label,'Fahrzeugklasse '+key);
    need(['price','inspection'].includes(vehicle.priceMode),'Preismodus '+key+' ist unbekannt.');
    if(vehicle.priceMode==='price')need(Number.isInteger(vehicle.factorPercent)&&vehicle.factorPercent>=minFactor&&vehicle.factorPercent<=maxFactor,'Faktor '+key+' muss eine ganze Prozentzahl von '+minFactor+' bis '+maxFactor+' sein.');
    else need(vehicle.factorPercent===null,'Fahrzeugklasse '+key+': Bei „nach Prüfung“ gibt es keinen Faktor.');
  }
  for(const [key,pkg] of Object.entries(model.packages)){
    if(pkg.classPricesEur===undefined)continue;
    need(isObject(pkg.classPricesEur),'Klassenpreise '+key+': Angaben ungültig.');
    for(const [id,value] of Object.entries(pkg.classPricesEur)){
      const vehicle=Object.hasOwn(model.vehicleClasses,id)?model.vehicleClasses[id]:null,name='Klassenpreis '+pkg.label+' „'+(vehicle?.label??id)+'“';
      need(vehicle,name+': Diese Fahrzeugklasse gibt es nicht.');
      need(vehicle.priceMode==='price',name+': Diese Klasse hat keinen Online-Preis.');
      need(vehicle.factorPercent!==100,name+': Hier gilt der Grundpreis.');
      wholeEuro(value,name);need(value>=PACKAGE_MIN_PRICE_EUR,name+': mindestens '+PACKAGE_MIN_PRICE_EUR+' € (Schutz gegen Tippfehler).');
    }
  }
  need(isObject(model.extras),'Extras fehlen.');
  for(const [key,extra] of Object.entries(model.extras)){
    const name='Extra '+key;
    need(KEY.test(key)&&isObject(extra),name+': Kennung oder Angaben ungültig.');
    onlyKeys(extra,['label','stages','guideStages','fromStages','priceEur','from','onlyFor','includedIn','kind'],name);
    label(extra.label,name);
    need(extra.kind===undefined||extra.kind==='extra'||extra.kind==='schutzwechsel',name+': unbekannte Regelart „'+extra.kind+'“.');
    if(extra.stages!==undefined){
      need(isObject(extra.stages)&&Object.keys(extra.stages).length>0,name+': Stufen fehlen.');
      need(extra.priceEur===undefined&&extra.from===undefined,name+': Stufen und Einzelpreis zugleich.');
      for(const [stage,value] of Object.entries(extra.stages)){need(KEY.test(stage),name+': Stufe „'+stage+'“ ungültig.');wholeEuro(value,name+' '+stage);}
      for(const field of ['guideStages','fromStages'])if(extra[field]!==undefined)references(extra[field],Object.keys(extra.stages),name+' '+field);
    }else{
      if(extra.priceEur===null)need(extra.from===undefined,name+': „nach Prüfung“ und Ab-Preis zugleich.');
      else wholeEuro(extra.priceEur,name);
      need(extra.guideStages===undefined&&extra.fromStages===undefined,name+': Richtwert- und Ab-Stufen nur bei Stufen.');
      if(extra.from!==undefined)flag(extra.from,name+' Ab-Preis');
    }
    if(extra.onlyFor!==undefined)references(extra.onlyFor,packageKeys,name+' nur für');
    if(extra.includedIn!==undefined)references(extra.includedIn,packageKeys,name+' enthalten in');
  }
  need(Array.isArray(model.noPriceRules),'Kein-Preis-Regeln fehlen.');
  for(const rule of model.noPriceRules){
    need(isObject(rule),'Kein-Preis-Regel ungültig.');
    onlyKeys(rule,['vehicleClass','package','conditionStage'],'Kein-Preis-Regel');
    need(Object.hasOwn(model.vehicleClasses,rule.vehicleClass),'Kein-Preis-Regel: unbekannte Fahrzeugklasse „'+rule.vehicleClass+'“.');
    need(Object.hasOwn(model.packages,rule.package),'Kein-Preis-Regel: unbekanntes Paket „'+rule.package+'“.');
    need(SURCHARGE_STAGES.includes(rule.conditionStage),'Kein-Preis-Regel: unbekannte Stufe „'+rule.conditionStage+'“.');
  }
  need(Array.isArray(model.maxAmountGroups),'Höchstbetrag-Gruppen fehlen.');
  for(const group of model.maxAmountGroups){references(group,Object.keys(model.extras),'Höchstbetrag-Gruppe');need(group.length>=2,'Höchstbetrag-Gruppe braucht mindestens zwei Extras.');}
  need(model.bundles===undefined||Array.isArray(model.bundles),'Höchstbeträge ungültig.');
  for(const bundle of model.bundles||[]){
    need(isObject(bundle),'Höchstbetrag ungültig.');
    onlyKeys(bundle,['label','extras','maxEur'],'Höchstbetrag');
    label(bundle.label,'Höchstbetrag');references(bundle.extras,Object.keys(model.extras),'Höchstbetrag „'+bundle.label+'“');
    need(bundle.extras.length>=2,'Höchstbetrag braucht mindestens zwei Extras.');wholeEuro(bundle.maxEur,'Höchstbetrag „'+bundle.label+'“');
  }
  if(model.roundTotalToNine!==undefined)flag(model.roundTotalToNine,'Summe auf 9 runden');
  return model;
}

/**
 * Starke Preisänderungen gegenüber einem Vergleichsstand (letzte Freigabe, sonst Faktenblatt-Werte V10).
 * Ergebnis: Abweichungen, die Lars beim Veröffentlichen einzeln bestätigen muss.
 * - Pakete: neu (kein Vergleichswert), entfernt (immer) oder Grundpreis über 20 % geändert.
 * - Extras (Einzelpreis und jede Stufe), Aufschläge und Größenfaktoren (2E-2K): über 20 % geändert, von 0 bzw. ohne Preis
 *   auf mehr als 0, auf 0 bzw. entfernt, oder Wechsel zwischen Preis und „nach Prüfung“. Kleine Änderungen brauchen kein Häkchen.
 * Kennungen: preis:<paket>, preis:klasse:<paket>:<klasse>, preis:extra:<extra>[:<stufe>], preis:aufschlag:<bereich>:<stufe>, preis:aufschlag:<paket>:<bereich>:<stufe>, preis:hoechstbetrag:<nummer>, preis:faktor:<klasse>.
 * @param {any} model @param {any} [reference]
 * @returns {{code:string,area:'preise',text:string}[]}
 */
export function priceDeviations(model,reference=PRICE_MODEL_V10){
  /** @type {{code:string,area:'preise',text:string}[]} */ const result=[];
  const before=reference?.packages??{},after=model?.packages??{};
  for(const [key,pkg] of Object.entries(after)){
    const old=before[key];
    if(!old){result.push({code:'preis:'+key,area:'preise',text:'Neues Paket „'+pkg.label+'“ mit Grundpreis '+pkg.basePriceEur+' € (kein Vergleichswert).'});continue;}
    if(old.basePriceEur===pkg.basePriceEur)continue;
    const percent=jumpPercent(old.basePriceEur,pkg.basePriceEur);
    if(Math.abs(percent)<=PRICE_JUMP_PERCENT)continue;
    result.push({code:'preis:'+key,area:'preise',text:'Paket „'+pkg.label+'“: Grundpreis '+old.basePriceEur+' € → '+pkg.basePriceEur+' € ('+percentText(percent)+'), starke Änderung (über '+PRICE_JUMP_PERCENT+' %).'});
  }
  for(const [key,old] of Object.entries(before))
    if(!Object.hasOwn(after,key))result.push({code:'preis:'+key,area:'preise',text:'Paket „'+old.label+'“ (Grundpreis '+old.basePriceEur+' €) wird entfernt.'});
  const oldPoints=pricePoints(reference),newPoints=pricePoints(model);
  for(const code of new Set([...newPoints.keys(),...oldPoints.keys()])){
    const old=oldPoints.get(code),now=newPoints.get(code);
    const reason=strongChange(old?.value??null,now?.value??null);
    if(!reason)continue;
    const point=/** @type {{name:string,unit:string,value:number|null}} */(now??old);
    result.push({code,area:'preise',text:point.name+': '+pointText(old,point.unit)+' → '+pointText(now,point.unit)+' ('+reason+').'});
  }
  return result;
}

const jumpPercent=(/** @type {number} */old,/** @type {number} */now)=>Math.round((now-old)/old*1000)/10;
const percentText=(/** @type {number} */percent)=>(percent>0?'+':'−')+Math.abs(percent).toLocaleString('de-DE')+' %';
/** Anzeige eines Preis-Punkts: fehlt → „—“, kein Faktor → „nach Prüfung“. @param {{value:number|null}|undefined} point @param {string} unit */
const pointText=(point,unit)=>!point?'—':point.value===null?'nach Prüfung':point.value+' '+unit;

/** Grund für ein Häkchen oder null. null bzw. fehlend = kein Preis. @param {number|null} old @param {number|null} now */
function strongChange(old,now){
  if(old===now)return null;
  if(old===null)return /** @type {number} */(now)>0?'neu mit Preis':null;
  if(now===null)return 'Preis entfällt';
  if(old===0)return 'von 0 auf mehr als 0';
  if(now===0)return 'auf 0';
  const percent=jumpPercent(old,now);
  return Math.abs(percent)>PRICE_JUMP_PERCENT?percentText(percent)+', starke Änderung (über '+PRICE_JUMP_PERCENT+' %)':null;
}

/**
 * Alle Preis-Punkte außer Paket-Grundpreisen: Extras (Einzelpreis oder je Stufe), Aufschläge, Größenfaktoren.
 * @param {any} model @returns {Map<string,{name:string,unit:string,value:number|null}>}
 */
function pricePoints(model){
  /** @type {Map<string,{name:string,unit:string,value:number|null}>} */ const points=new Map();
  for(const [key,extra] of Object.entries(model?.extras??{})){
    if(extra.stages)for(const [stage,amount] of Object.entries(extra.stages))points.set('preis:extra:'+key+':'+stage,{name:'Extra „'+extra.label+'“ '+stage,unit:'€',value:amount});
    else points.set('preis:extra:'+key,{name:'Extra „'+extra.label+'“',unit:'€',value:extra.priceEur});
  }
  for(const [key,pkg] of Object.entries(model?.packages??{}))
    for(const [id,amount] of Object.entries(pkg.classPricesEur??{}))points.set('preis:klasse:'+key+':'+id,{name:'Klassenpreis '+pkg.label+' „'+(model?.vehicleClasses?.[id]?.label??id)+'“',unit:'€',value:amount});
  for(const [area,stages] of Object.entries(model?.surcharges??{}))
    for(const [stage,amount] of Object.entries(stages??{}))points.set('preis:aufschlag:'+area+':'+stage,{name:'Aufschlag '+area+' '+stage,unit:'€',value:amount});
  for(const [key,pkg] of Object.entries(model?.packages??{}))
    for(const [area,stages] of Object.entries(pkg.surcharges??{}))
      for(const [stage,amount] of Object.entries(stages??{}))points.set('preis:aufschlag:'+key+':'+area+':'+stage,{name:'Aufschlag '+pkg.label+' '+area+' '+stage,unit:'€',value:amount});
  (model?.bundles??[]).forEach((bundle,index)=>points.set('preis:hoechstbetrag:'+(index+1),{name:'Höchstbetrag „'+bundle.label+'“',unit:'€',value:bundle.maxEur}));
  for(const [key,vehicle] of Object.entries(model?.vehicleClasses??{}))
    points.set('preis:faktor:'+key,{name:'Größenfaktor „'+vehicle.label+'“',unit:'%',value:vehicle.priceMode==='price'?vehicle.factorPercent:null});
  return points;
}

/**
 * Rundet einen Betrag in Cent auf die nächstgelegene ganze Euro-Zahl mit Endziffer 9.
 * Gleichstand geht nach oben (Faktenblatt 2.6).
 * @param {number} cents
 */
export function roundToNine(cents){
  need(Number.isInteger(cents)&&cents>=0,'Betrag muss als ganze Cent-Zahl ab 0 vorliegen.');
  const tens=Math.floor(cents/1000)*10;
  let best=null;
  for(const candidate of [tens-1,tens+9,tens+19]){
    if(candidate<9)continue;
    const distance=Math.abs(cents-candidate*100);
    if(best===null||distance<best.distance||(distance===best.distance&&candidate>best.euro))best={euro:candidate,distance};
  }
  return best.euro;
}

/**
 * Paketpreis für eine Fahrzeugklasse in Cent, vor der Rundung: der eigene Klassenpreis des Pakets, sonst Grundpreis × Größenfaktor.
 * @param {any} pkg @param {string} vehicleClass @param {any} model
 */
const classCents=(pkg,vehicleClass,model)=>pkg.classPricesEur&&Object.hasOwn(pkg.classPricesEur,vehicleClass)?pkg.classPricesEur[vehicleClass]*100:pkg.basePriceEur*model.vehicleClasses[vehicleClass].factorPercent;

const stageRank=stage=>stage===EXTREME_STAGE?STAGES.length:STAGES.indexOf(stage);
function conditionStage(value,label){
  if(value===undefined||value===null)return 'leicht';
  need(STAGES.includes(value)||value===EXTREME_STAGE,'Unbekannte Stufe „'+value+'“ bei '+label+'.');
  return value;
}

/**
 * Berechnet einen V10-Preis. Formel: Grundpreis × Größenfaktor + Aufschläge für den Zustand + Zusätze (Lars, 24.12.2026: Der
 * Faktor gilt nur für den Grundpreis). Steht am Paket ein eigener Klassenpreis (classPricesEur), ersetzt er Grundpreis × Faktor. Aufschläge stehen je Paket im Modell, sonst gelten die allgemeinen.
 * Der Paketpreis nach Größe endet auf 9, Aufschläge und Zusätze kommen mit ihrem genauen Betrag dazu, bei runden Zehnern endet auch die Summe auf 9. `customerLines` sind die
 * Zeilen für den Kunden, ihre Summe ist genau `totalEur`. `rawCents` ist die Summe vor jeder Rundung.
 * @param {{package:string,vehicleClass:string,innen?:string,aussen?:string,lack?:string,sitzflecken?:string,extras?:Record<string,string|boolean>}} input
 * @param {any} [model]
 */
export function quoteV10(input,model=PRICE_MODEL_V10){
  need(input&&typeof input==='object','Eingabe fehlt.');
  const pkg=model.packages[input.package];
  need(pkg,'Unbekanntes Paket „'+input.package+'“.');
  // Auch ohne vorherige Modellprüfung nie ein Paketpreis unter der Untergrenze (sonst 9 € Kundenpreis).
  need(Number.isInteger(pkg.basePriceEur)&&pkg.basePriceEur>=PACKAGE_MIN_PRICE_EUR,'Grundpreis '+input.package+': mindestens '+PACKAGE_MIN_PRICE_EUR+' € (Schutz gegen Tippfehler).');
  const vehicle=model.vehicleClasses[input.vehicleClass];
  need(vehicle,'Unbekannte Fahrzeugklasse „'+input.vehicleClass+'“.');
  const innenRaw=conditionStage(input.innen,'Innen');
  const seats=conditionStage(input.sitzflecken,'Sitzflecken');
  const innen=stageRank(seats)>stageRank(innenRaw)?seats:innenRaw;
  const aussen=conditionStage(input.aussen,'Außen');
  const lack=conditionStage(input.lack,'Lack');
  need(pkg.lackSurcharge||lack==='leicht'||lack===EXTREME_STAGE,'Lackaufschlag gibt es bei '+pkg.label+' nicht.');

  const extras=input.extras||{};
  const angaben=[];
  for(const [key,choice] of Object.entries(extras)){
    if(choice===false||choice===undefined||choice===null)continue;
    const extra=model.extras[key];
    need(extra,'Unbekanntes Extra „'+key+'“.');
    need(!extra.onlyFor||extra.onlyFor.includes(input.package),extra.label+' ist bei '+pkg.label+' nicht verfügbar.');
    /** @type {string|null} */
    let stage=null;
    if(extra.stages){
      need(typeof choice==='string','Extra '+extra.label+' braucht eine Stufe.');
      stage=String(choice);
      need(Object.hasOwn(extra.stages,stage),'Unbekannte Stufe „'+stage+'“ bei '+extra.label+'.');
    }else need(choice===true,'Extra '+extra.label+' ist nur an oder aus.');
    angaben.push({key,extra,stage});
  }
  // Eine Stufe mit 0 € ist kein Zusatz: keine Zeile, kein Betrag, auch nicht als „enthalten“ (Lars, 24.12.2026, 08:52 Uhr: geringe
  // Verschmutzung nicht auflisten). Steht im Modell ein Betrag über 0 €, erscheint sie wieder.
  const selected=angaben.filter(({extra,stage})=>!(stage&&extra.stages[stage]===0));

  const conditions=[innen,aussen,lack];
  const guideValue=conditions.includes('stark')||selected.some(item=>item.stage&&(item.extra.guideStages||[]).includes(item.stage));
  // Gegenprüfung Grok 22.12.2026: Ein Extra auf „stark“ (Tierhaare, Geruch, Dachhimmel) zählt für die Regel wie starke Verschmutzung.
  const stages=[...conditions,...angaben.flatMap(item=>item.stage?[item.stage]:[])];
  const noPrice=vehicle.priceMode==='inspection'||conditions.includes(EXTREME_STAGE)||(model.noPriceRules||[]).some(rule=>rule.vehicleClass===input.vehicleClass&&rule.package===input.package&&stages.includes(rule.conditionStage));
  if(noPrice)return {status:'inspection',totalEur:null,rawCents:null,lines:[],customerLines:[],guideValue:false,fromPrice:false,maxAmount:false,notes:[INSPECTION_NOTE]};

  /** @type {{key:string,label:string,amountCents:number,withFactor:boolean,included?:boolean,onRequest?:boolean,kind?:string,maxAmount?:boolean}[]} */
  const lines=[];
  const table=pkg.surcharges||model.surcharges;
  const paketCents=classCents(pkg,input.vehicleClass,model);
  lines.push({key:'paket',label:pkg.label,amountCents:paketCents,withFactor:true});
  let flat=0;
  for(const [key,name,stage] of [['innen','Innen',innen],['aussen','Außen',aussen],['lack','Lack',lack]]){
    if(stage==='leicht')continue;
    const value=table[key][stage];
    flat+=value;
    // Kostet der Zustand allgemein extra, in diesem Paket aber nicht, ist er enthalten.
    lines.push({key,label:name+' '+stage,amountCents:value*100,withFactor:false,...(value===0&&model.surcharges[key][stage]>0?{included:true}:{})});
  }
  // Paket als „ab“-Preis gelistet (Leasing, F7): Der Kundenpreis bleibt ein Ab-Preis.
  let fromPrice=pkg.listedAsFrom===true;
  for(const {key,extra,stage} of selected){
    const included=(extra.includedIn||[]).includes(input.package);
    const price=stage?extra.stages[stage]:extra.priceEur;
    const onRequest=!included&&price===null;
    const value=included||onRequest?0:price;
    flat+=value;
    if(!included&&(extra.from||(stage&&(extra.fromStages||[]).includes(stage))))fromPrice=true;
    lines.push({key,label:extra.label+(stage?' '+stage:''),amountCents:value*100,withFactor:false,included,...(onRequest?{onRequest}:{}),kind:extra.kind||'extra'});
  }
  const chosen=new Set(selected.map(item=>item.key));
  const maxAmount=(model.maxAmountGroups||[]).some(group=>group.every(key=>chosen.has(key)));
  // Höchstbetrag (Faktenblatt 2.5, Gegenprüfung 22.12.2026): Derselbe Arbeitsgang an derselben Fläche wird nur einmal
  // berechnet. Online zählt je Gruppe nur der höchste Betrag, die übrigen Zeilen stehen mit 0 € und maxAmount:true da.
  for(const group of model.maxAmountGroups||[]){
    const members=lines.filter(line=>group.includes(line.key)&&!line.included);
    if(members.length<2)continue;
    const top=members.reduce((best,line)=>line.amountCents>best.amountCents?line:best);
    for(const line of members){if(line===top)continue;flat-=line.amountCents/100;line.amountCents=0;line.maxAmount=true;}
  }
  /** @type {{key:string,label:string,eur:number,included:boolean,maxAmount:boolean,guide:boolean,from:boolean,onRequest:boolean}[]} */
  const customerLines=lines.filter(line=>line.key!=='paket').map(line=>{
    const item=selected.find(entry=>entry.key===line.key);
    const included=line.included===true;
    return {key:line.key,label:line.label,eur:line.amountCents/100,included,maxAmount:line.maxAmount===true,
      guide:!included&&(item?Boolean(item.stage&&(item.extra.guideStages||[]).includes(item.stage)):line.label.endsWith(' stark')),
      from:!included&&Boolean(item&&(item.extra.from||(item.stage&&(item.extra.fromStages||[]).includes(item.stage)))),onRequest:line.onRequest===true};
  });
  // Höchstbetrag mehrerer Zusätze: Was darüber liegt, zieht eine eigene, benannte Zeile wieder ab.
  (model.bundles||[]).forEach((bundle,index)=>{
    const over=customerLines.filter(line=>bundle.extras.includes(line.key)).reduce((sum,line)=>sum+line.eur,0)-bundle.maxEur;
    if(over<=0)return;
    const key='hoechstbetrag_'+(index+1),label=bundle.label+': höchstens '+bundle.maxEur+' €';
    flat-=over;
    lines.push({key,label,amountCents:-over*100,withFactor:false,kind:'hoechstbetrag'});
    customerLines.push({key,label,eur:-over,included:false,maxAmount:false,guide:false,from:false,onRequest:false});
  });
  const rawCents=paketCents+flat*100;
  const exactEur=roundToNine(paketCents)+flat;
  const totalEur=model.roundTotalToNine===true?roundToNine(exactEur*100):exactEur;
  customerLines.unshift({key:'paket',label:pkg.label,eur:totalEur-flat,included:false,maxAmount:false,guide:false,from:pkg.listedAsFrom===true,onRequest:false});
  const notes=[];
  if(guideValue)notes.push(GUIDE_NOTE);
  if(fromPrice)notes.push(FROM_NOTE);
  if(maxAmount)notes.push(MAX_NOTE);
  if(customerLines.some(line=>line.onRequest))notes.push(REQUEST_NOTE);
  return {status:'price',totalEur,rawCents,lines,customerLines,guideValue,fromPrice,maxAmount,notes};
}
