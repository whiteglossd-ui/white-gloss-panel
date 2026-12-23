// Preis-Engine V10 für White-Gloss: reine Funktion ohne Abhängigkeiten.
// Quelle aller Werte: docs/panel-zentrale/faktenblatt.md (Abschnitt 2). Werte sind Daten, keine Logik:
// Das Panel kann sie später ändern, ohne diese Datei anzufassen. Kundenpreise haben nie Cent.

const STAGES=Object.freeze(['leicht','mittel','stark']);
const GUIDE_NOTE='Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.';
const MAX_NOTE='Höchstbetrag – derselbe Arbeitsgang an derselben Fläche wird nur einmal berechnet.';
const FROM_NOTE='Ab-Preis – genauer Betrag nach Prüfung.';
const INSPECTION_NOTE='Kein Online-Preis – Preis nach persönlicher Prüfung des Fahrzeugs.';

function deepFreeze(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const key of Object.keys(value))deepFreeze(value[key]);}
  return value;
}

/** Preismodell V10 (Stand Faktenblatt 21.12.2026). Beträge in ganzen Euro inkl. 19 % MwSt. */
export const PRICE_MODEL_V10=deepFreeze({
  version:'V10',
  packages:{
    classic:{label:'Classic',basePriceEur:169,lackSurcharge:false,listedAsFrom:false,durations:{leicht:'ca. 3 Std.',mittel:'ca. 4 Std.',stark:'ca. 5 Std.'}},
    signature:{label:'Signature',basePriceEur:379,lackSurcharge:true,listedAsFrom:false,durations:{leicht:'ca. 6 Std.',mittel:'ca. 7–8 Std.',stark:'nach Prüfung'}},
    ceramic:{label:'Ceramic',basePriceEur:899,lackSurcharge:true,listedAsFrom:false,durations:{leicht:'ca. 2 Tage',mittel:'ca. 2–3 Tage',stark:'nach Prüfung'}},
    // Eigener Wert (Entscheidung F7): nie aus Signature ableiten. Dauer offen (O1).
    leasing:{label:'Leasingrückgabe',basePriceEur:349,lackSurcharge:false,listedAsFrom:true,durations:null}
  },
  surcharges:{
    innen:{mittel:60,stark:140},
    aussen:{mittel:30,stark:80},
    lack:{mittel:75,stark:150}
  },
  vehicleClasses:{
    kleinwagen:{label:'Kleinwagen',factorPercent:100,priceMode:'price'},
    kompakt:{label:'Kompakt',factorPercent:100,priceMode:'price'},
    mittelklasse:{label:'Mittelklasse, Limousine, SUV, Cabrio',factorPercent:125,priceMode:'price'},
    van_transporter:{label:'Van, Transporter',factorPercent:155,priceMode:'price'},
    luxus:{label:'Luxus',factorPercent:null,priceMode:'inspection'},
    oldtimer:{label:'Oldtimer',factorPercent:null,priceMode:'inspection'}
  },
  extras:{
    tierhaare:{label:'Tierhaare',stages:{leicht:30,mittel:60,stark:99},guideStages:['stark']},
    geruch:{label:'Geruch',stages:{leicht:0,deutlich:50,stark:99},guideStages:['stark']},
    // Lars, 23.12.2026, 20:53 Uhr: Standard ist in der Innenreinigung dabei. 39 und 79 sind Vorschläge, bis er sie bestätigt.
    dachhimmel:{label:'Dachhimmel',stages:{leicht:0,flecken:39,stark:79},guideStages:['stark'],fromStages:['stark']},
    lederpflege:{label:'Lederpflege',priceEur:149,includedIn:['ceramic']},
    alcantara:{label:'Alcantara',priceEur:99,from:true},
    felgen_ceramic:{label:'Felgen (Demontage, Tiefenreinigung)',priceEur:119,from:true,onlyFor:['ceramic']},
    politur_dreistufig:{label:'Dreistufige Politur',priceEur:250,onlyFor:['ceramic']},
    // Schutzwechsel (F8): Der Betrag ist bereits die Differenz zum enthaltenen Sprühschutz bzw. Wachs.
    polymer:{label:'Polymer-Upgrade',priceEur:30,onlyFor:['classic','signature'],kind:'schutzwechsel'}
  },
  // Kein Online-Preis: Transporter + Ceramic + eine starke Zustandsstufe (Faktenblatt 2.7).
  noPriceRules:[{vehicleClass:'van_transporter',package:'ceramic',conditionStage:'stark'}],
  maxAmountGroups:[['alcantara','dachhimmel']]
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

/**
 * Prüft ein Preismodell (z. B. aus dem Datenkern) vollständig und gibt es unverändert zurück.
 * Lehnt unbekannte Felder, Stufen, Regelarten und Verweise ab, damit ein Tippfehler nie still wirkt.
 */
export function validatePriceModel(model){
  need(isObject(model),'Preismodell fehlt.');
  onlyKeys(model,['version','packages','surcharges','vehicleClasses','extras','noPriceRules','maxAmountGroups'],'Preismodell');
  label(model.version,'Preismodell-Version');
  need(isObject(model.packages)&&Object.keys(model.packages).length>0,'Preismodell ohne Pakete.');
  for(const [key,pkg] of Object.entries(model.packages)){
    const name='Paket '+key;
    need(KEY.test(key)&&isObject(pkg),name+': Kennung oder Angaben ungültig.');
    onlyKeys(pkg,['label','basePriceEur','lackSurcharge','listedAsFrom','durations'],name);
    label(pkg.label,name);wholeEuro(pkg.basePriceEur,'Grundpreis '+key);
    need(pkg.basePriceEur>=PACKAGE_MIN_PRICE_EUR,'Grundpreis '+key+': mindestens '+PACKAGE_MIN_PRICE_EUR+' € (Schutz gegen Tippfehler).');
    flag(pkg.lackSurcharge,'Lackaufschlag '+key);flag(pkg.listedAsFrom,'Ab-Preis '+key);
    need(pkg.durations===null||isObject(pkg.durations),'Dauer '+key+': fehlt oder ungültig.');
    for(const [stage,value] of Object.entries(pkg.durations||{})){need(STAGES.includes(stage),'Dauer '+key+': unbekannte Stufe „'+stage+'“.');label(value,'Dauer '+key+' '+stage);}
  }
  const packageKeys=Object.keys(model.packages);
  need(isObject(model.surcharges),'Aufschläge fehlen.');
  onlyKeys(model.surcharges,['innen','aussen','lack'],'Aufschläge');
  for(const area of ['innen','aussen','lack']){
    need(isObject(model.surcharges[area]),'Aufschlag '+area+' fehlt.');
    onlyKeys(model.surcharges[area],SURCHARGE_STAGES,'Aufschlag '+area);
    for(const stage of SURCHARGE_STAGES)wholeEuro(model.surcharges[area][stage],'Aufschlag '+area+' '+stage);
  }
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
      wholeEuro(extra.priceEur,name);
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
  return model;
}

/**
 * Starke Preisänderungen gegenüber einem Vergleichsstand (letzte Freigabe, sonst Faktenblatt-Werte V10).
 * Ergebnis: Abweichungen, die Lars beim Veröffentlichen einzeln bestätigen muss.
 * - Pakete: neu (kein Vergleichswert), entfernt (immer) oder Grundpreis über 20 % geändert.
 * - Extras (Einzelpreis und jede Stufe), Aufschläge und Größenfaktoren (2E-2K): über 20 % geändert, von 0 bzw. ohne Preis
 *   auf mehr als 0, auf 0 bzw. entfernt, oder Wechsel zwischen Preis und „nach Prüfung“. Kleine Änderungen brauchen kein Häkchen.
 * Kennungen: preis:<paket>, preis:extra:<extra>[:<stufe>], preis:aufschlag:<bereich>:<stufe>, preis:faktor:<klasse>.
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
  for(const [area,stages] of Object.entries(model?.surcharges??{}))
    for(const [stage,amount] of Object.entries(stages??{}))points.set('preis:aufschlag:'+area+':'+stage,{name:'Aufschlag '+area+' '+stage,unit:'€',value:amount});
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

const stageRank=stage=>STAGES.indexOf(stage);
function conditionStage(value,label){
  if(value===undefined||value===null)return 'leicht';
  need(STAGES.includes(value),'Unbekannte Stufe „'+value+'“ bei '+label+'.');
  return value;
}

/**
 * Berechnet einen V10-Preis. Formel: (Grundpreis + Innenaufschlag) × Faktor + Außen + Lack + Extras.
 * Rechnet intern in Cent, gibt den Kundenpreis in ganzen Euro zurück.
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
  need(pkg.lackSurcharge||lack==='leicht','Lackaufschlag gibt es nur bei Signature und Ceramic, nicht bei '+pkg.label+'.');

  const extras=input.extras||{};
  const selected=[];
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
    selected.push({key,extra,stage});
  }

  const conditions=[innen,aussen,lack];
  const guideValue=conditions.includes('stark')||selected.some(item=>item.stage&&(item.extra.guideStages||[]).includes(item.stage));
  // Gegenprüfung Grok 22.12.2026: Ein Extra auf „stark“ (Tierhaare, Geruch, Dachhimmel) zählt für die Regel wie starke Verschmutzung.
  const stages=[...conditions,...selected.flatMap(item=>item.stage?[item.stage]:[])];
  const noPrice=vehicle.priceMode==='inspection'||(model.noPriceRules||[]).some(rule=>rule.vehicleClass===input.vehicleClass&&rule.package===input.package&&stages.includes(rule.conditionStage));
  if(noPrice)return {status:'inspection',totalEur:null,rawCents:null,lines:[],guideValue:false,fromPrice:false,maxAmount:false,notes:[INSPECTION_NOTE]};

  /** @type {{key:string,label:string,amountCents:number,withFactor:boolean,included?:boolean,kind?:string,maxAmount?:boolean}[]} */
  const lines=[];
  const innenEur=innen==='leicht'?0:model.surcharges.innen[innen];
  const factored=(pkg.basePriceEur+innenEur)*vehicle.factorPercent;
  lines.push({key:'paket',label:pkg.label,amountCents:pkg.basePriceEur*vehicle.factorPercent,withFactor:true});
  if(innenEur)lines.push({key:'innen',label:'Innen '+innen,amountCents:innenEur*vehicle.factorPercent,withFactor:true});
  let flat=0;
  if(aussen!=='leicht'){const value=model.surcharges.aussen[aussen];flat+=value;lines.push({key:'aussen',label:'Außen '+aussen,amountCents:value*100,withFactor:false});}
  if(lack!=='leicht'){const value=model.surcharges.lack[lack];flat+=value;lines.push({key:'lack',label:'Lack '+lack,amountCents:value*100,withFactor:false});}
  // Paket als „ab“-Preis gelistet (Leasing, F7): Der Kundenpreis bleibt ein Ab-Preis.
  let fromPrice=pkg.listedAsFrom===true;
  for(const {key,extra,stage} of selected){
    const included=(extra.includedIn||[]).includes(input.package);
    const value=included?0:(stage?extra.stages[stage]:extra.priceEur);
    flat+=value;
    if(!included&&(extra.from||(stage&&(extra.fromStages||[]).includes(stage))))fromPrice=true;
    lines.push({key,label:extra.label+(stage?' '+stage:''),amountCents:value*100,withFactor:false,included,kind:extra.kind||'extra'});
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
  const rawCents=factored+flat*100;
  const notes=[];
  if(guideValue)notes.push(GUIDE_NOTE);
  if(fromPrice)notes.push(FROM_NOTE);
  if(maxAmount)notes.push(MAX_NOTE);
  return {status:'price',totalEur:roundToNine(rawCents),rawCents,lines,guideValue,fromPrice,maxAmount,notes};
}
