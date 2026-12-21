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
    dachhimmel:{label:'Dachhimmel',stages:{leicht:39,flecken:79,stark:139},guideStages:['stark'],fromStages:['stark']},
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
const wholeEuro=(value,name)=>need(Number.isInteger(value)&&value>=0,name+': Pflichtwert, nur ganze Euro ab 0.');

/** Prüft ein Preismodell (z. B. aus der Panel-Datenbank) und gibt es unverändert zurück. */
export function validatePriceModel(model){
  need(model&&typeof model==='object','Preismodell fehlt.');
  for(const [key,pkg] of Object.entries(model.packages||{}))wholeEuro(pkg.basePriceEur,'Grundpreis '+key);
  need(Object.keys(model.packages||{}).length>0,'Preismodell ohne Pakete.');
  for(const area of ['innen','aussen','lack'])for(const stage of ['mittel','stark'])wholeEuro(model.surcharges?.[area]?.[stage],'Aufschlag '+area+' '+stage);
  for(const [key,vehicle] of Object.entries(model.vehicleClasses||{})){
    need(['price','inspection'].includes(vehicle.priceMode),'Preismodus '+key+' ist unbekannt.');
    if(vehicle.priceMode==='price')need(Number.isInteger(vehicle.factorPercent)&&vehicle.factorPercent>0,'Faktor '+key+' muss eine ganze Prozentzahl sein.');
  }
  for(const [key,extra] of Object.entries(model.extras||{})){
    if(extra.stages)for(const [stage,value] of Object.entries(extra.stages))wholeEuro(value,'Extra '+key+' '+stage);
    else wholeEuro(extra.priceEur,'Extra '+key);
  }
  return model;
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
  const noPrice=vehicle.priceMode==='inspection'||(model.noPriceRules||[]).some(rule=>rule.vehicleClass===input.vehicleClass&&rule.package===input.package&&conditions.includes(rule.conditionStage));
  if(noPrice)return {status:'inspection',totalEur:null,rawCents:null,lines:[],guideValue:false,fromPrice:false,maxAmount:false,notes:[INSPECTION_NOTE]};

  const lines=[];
  const innenEur=innen==='leicht'?0:model.surcharges.innen[innen];
  const factored=(pkg.basePriceEur+innenEur)*vehicle.factorPercent;
  lines.push({key:'paket',label:pkg.label,amountCents:pkg.basePriceEur*vehicle.factorPercent,withFactor:true});
  if(innenEur)lines.push({key:'innen',label:'Innen '+innen,amountCents:innenEur*vehicle.factorPercent,withFactor:true});
  let flat=0;
  if(aussen!=='leicht'){const value=model.surcharges.aussen[aussen];flat+=value;lines.push({key:'aussen',label:'Außen '+aussen,amountCents:value*100,withFactor:false});}
  if(lack!=='leicht'){const value=model.surcharges.lack[lack];flat+=value;lines.push({key:'lack',label:'Lack '+lack,amountCents:value*100,withFactor:false});}
  let fromPrice=false;
  for(const {key,extra,stage} of selected){
    const included=(extra.includedIn||[]).includes(input.package);
    const value=included?0:(stage?extra.stages[stage]:extra.priceEur);
    flat+=value;
    if(!included&&(extra.from||(stage&&(extra.fromStages||[]).includes(stage))))fromPrice=true;
    lines.push({key,label:extra.label+(stage?' '+stage:''),amountCents:value*100,withFactor:false,included,kind:extra.kind||'extra'});
  }
  const chosen=new Set(selected.map(item=>item.key));
  const maxAmount=(model.maxAmountGroups||[]).some(group=>group.every(key=>chosen.has(key)));
  const rawCents=factored+flat*100;
  const notes=[];
  if(guideValue)notes.push(GUIDE_NOTE);
  if(fromPrice)notes.push(FROM_NOTE);
  if(maxAmount)notes.push(MAX_NOTE);
  return {status:'price',totalEur:roundToNine(rawCents),rawCents,lines,guideValue,fromPrice,maxAmount,notes};
}
