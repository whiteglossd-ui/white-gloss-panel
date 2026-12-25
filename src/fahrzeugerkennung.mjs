// Fahrzeug finden: Marke, Modell und Baujahr → Eintrag der Fahrzeugliste mit Größe, Verdeck und Begutachtung (Lars, 25.12.2026).
// Byte-gleich in white-gloss-panel und glanz-buchung-meister, läuft im Browser und auf dem Server. Die Liste kommt immer von außen:
// aus der veröffentlichten Fassung des Panels oder als eingebauter Stand (fahrzeugliste.mjs). Hier steht keine Größe und kein Preis.
import {fahrzeugSchluessel,nurBegutachtung} from './konfigurator-angebot.mjs';

/** Andere Schreibweisen je Marke, klein geschrieben. @type {Readonly<Record<string,readonly string[]>>} */
export const MARKEN_NAMEN=Object.freeze({
  'Alfa Romeo':['alfa'],BMW:['bmw alpina','alpina'],Chevrolet:['chevy','daewoo'],DS:['ds automobiles'],Fiat:['abarth'],GWM:['ora','great wall'],
  'Land Rover':['landrover','range rover','rover range'],'Mercedes-Benz':['mercedes','mercedes benz','benz','mb','daimler','mercedes amg','amg'],MG:['mg motor','mg roewe'],
  Mini:['bmw mini','austin','mini cooper','austin mini'],Opel:['vauxhall'],Rover:['mg rover'],SsangYong:['ssang yong','kgm','kg mobility'],
  Volkswagen:['vw','volkswagen vw','vw nutzfahrzeuge','volkswagen nutzfahrzeuge']
});
/** Marken, die in der leeren Auswahl oben stehen. Danach folgen alle anderen von A bis Z. */
export const MARKEN_OBEN=Object.freeze(['Volkswagen','Mercedes-Benz','Audi','BMW','Opel','Ford','Skoda','Seat']);
const MARKE_NACH_NAME=new Map(Object.entries(MARKEN_NAMEN).flatMap(([marke,namen])=>[marke,...namen].map(name=>[fahrzeugSchluessel(name),marke])));
/** „vw“ → „Volkswagen“. Unbekannte Marken bleiben, wie sie sind. @param {string} marke */
export const markeOffiziell=marke=>MARKE_NACH_NAME.get(fahrzeugSchluessel(marke))??marke.trim();

/** Kleinschreibung ohne Akzente; Leerzeichen, Punkte und Striche sind gleich. „ID.3“, „ID 3“ und „id-3“ passen zusammen. @param {string} text */
export const normal=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[\s\-_.:/'’`]+/g,' ').trim();

/**
 * Beginnt der Text mit diesem Namen? Ergebnis: der Rest dahinter, sonst null. Verglichen wird wortweise: „T-Roc“, „T Roc“ und „troc“ sind
 * gleich, „A3“ passt aber nicht auf „A35“. @param {string} text @param {string} schluessel @returns {string|null}
 */
function restNach(text,schluessel){
  const worte=text.split(' ');
  let kopf='';
  for(let i=0;i<worte.length&&kopf.length<schluessel.length;i+=1){
    kopf+=fahrzeugSchluessel(worte[i]);
    if(kopf===schluessel)return worte.slice(i+1).join(' ');
  }
  return null;
}

/** @typedef {{schluessel:string,suche:string,titel:string,eintrag:any}} Name */
/** @typedef {{name:string,suche:string[],modelle:Name[]}} Marke */
/** @type {WeakMap<readonly any[],Marke[]>} */ const VERZEICHNIS=new WeakMap();
/** Einmal je Liste gerechnet, erst beim ersten Gebrauch. @param {readonly any[]} liste @returns {Marke[]} */
function verzeichnis(liste){
  let marken=VERZEICHNIS.get(liste);
  if(!marken){
    /** @type {Map<string,Marke>} */ const nach=new Map();
    for(const eintrag of liste){
      const name=markeOffiziell(eintrag.marke),schluessel=fahrzeugSchluessel(name);
      let marke=nach.get(schluessel);
      // Der längste Name zuerst: „Alfa Romeo“ vor „Alfa“.
      if(!marke)nach.set(schluessel,marke={name,suche:[name,...(MARKEN_NAMEN[name]??[])].map(fahrzeugSchluessel).sort((x,y)=>y.length-x.length),modelle:[]});
      for(const titel of [eintrag.modell,...eintrag.namen])marke.modelle.push({schluessel:fahrzeugSchluessel(titel),suche:normal(titel),titel,eintrag});
    }
    marken=[...nach.values()].sort((x,y)=>x.name.localeCompare(y.name,'de'));
    // „Transit Connect“ vor „Transit“.
    for(const marke of marken)marke.modelle.sort((x,y)=>y.schluessel.length-x.schluessel.length);
    VERZEICHNIS.set(liste,marken);
  }
  return marken;
}
/** Marke nach Name oder Schreibweise. Erst der ganze Name, dann der Anfang: „VW Golf“ im Feld Marke ist trotzdem ein Volkswagen. @param {readonly any[]} liste @param {string} marke */
function markeVon(liste,marke){
  const ganz=fahrzeugSchluessel(marke),alle=verzeichnis(liste);
  if(!ganz)return null;
  return alle.find(x=>x.suche.includes(ganz))??alle.find(x=>x.suche.some(name=>restNach(normal(marke),name)!==null))??null;
}

/** BMW, Mercedes und Mini schreibt man oft nach dem Motor: „320d“, „C 220 d“, „Cooper S Countryman“. @param {string} marke @param {string} modell */
function motorName(marke,modell){
  if(marke==='BMW'){
    const m=/^m?([1-8])\d\d(?: ?[a-z]{1,3})?\b/.exec(modell)??/^([1-8]) ?er\b/.exec(modell);
    if(m)return m[1]+'er'+modell.slice(m[0].length);
  }
  if(marke==='Mercedes-Benz'){
    const m=/^(cla|cle|clk|cls|clc|cl|gla|glb|glc|glk|gle|gls|gl|ml|slk|slc|sl|eqa|eqb|eqc|eqe|eqs|[abcegrsv]) ?\d{2,3}(?: ?(?:de|d|e|cdi|cgi|k))?\b/.exec(modell);
    if(m)return (m[1].length===1?m[1]+' klasse':m[1])+modell.slice(m[0].length);
  }
  if(marke==='Mini')return modell.replace(/^(?:john cooper works|jcw|cooper|one)(?: (?:s|d|sd|se|e|works))?(?: all4)? (?=countryman|clubman|paceman|aceman|cabrio|roadster|coupe)/,'');
  return modell;
}

/** Liegt das Jahr im Bereich? Ein Jahr Spielraum, weil Baujahr und Erstzulassung oft auseinanderliegen. @param {any} eintrag @param {number} jahr */
const passtJahr=(eintrag,jahr)=>(eintrag.von===null||jahr>=eintrag.von-1)&&(eintrag.bis===null||jahr<=eintrag.bis+1);
/** Abstand des Jahrs zum Bereich, innen 0. @param {any} eintrag @param {number} jahr */
const jahrAbstand=(eintrag,jahr)=>Math.max((eintrag.von??0)-jahr,jahr-(eintrag.bis??9999),0);
/** Gültiges vierstelliges Jahr oder null. @param {unknown} wert */
const jahrVon=wert=>/^\d{4}$/.test(String(wert??'').trim())?Number(wert):null;
/** Von gleich gut passenden Einträgen der für dieses Baujahr. Ohne Baujahr der neueste. @template T @param {T[]} treffer @param {number|null} jahr @param {(x:T)=>any} eintrag */
const nachJahr=(treffer,jahr,eintrag)=>treffer.reduce((bester,x)=>{
  const a=eintrag(bester),b=eintrag(x);
  return jahr===null?((b.bis??9999)>(a.bis??9999)?x:bester):jahrAbstand(b,jahr)<jahrAbstand(a,jahr)?x:bester;
});

/** „X5 M-Paket“ ist ein X5 mit Ausstattung und kein X5 M. @param {Name} name @param {string} rest */
const nurPaket=(name,rest)=>/ m$/.test(name.suche)&&/^(?:paket|sport|sportpaket)\b/.test(rest);
/** Längster Modellname am Anfang des Textes: wie geschrieben oder als Motorname. @param {Marke} marke @param {string} text @param {number|null} jahr */
function findeName(marke,text,jahr){
  const motor=motorName(marke.name,text);
  // „Cooper S Countryman“ ist ein Countryman, „E 53“ aber ein eigener Eintrag und nicht nur eine E-Klasse.
  for(const versuch of new Set(marke.name==='Mini'?[motor,text]:[text,motor])){
    const treffer=marke.modelle.flatMap(name=>{const rest=restNach(versuch,name.schluessel);return rest===null||nurPaket(name,rest)?[]:[{name,rest}];});
    if(treffer.length)return nachJahr(treffer.filter(x=>x.name.schluessel.length===treffer[0].name.schluessel.length),jahr,x=>x.name.eintrag);
  }
  return null;
}

const CABRIO=/\b(cabrio|cabriolet|convertible|roadster|spider|spyder|twintop|twin top|targa)\b/;
/** Steht im Modell, dass es ein Cabrio ist? Auch bei Autos, die nicht in der Liste stehen: Das Verdeck braucht eigene Zusätze. @param {string} modell */
export const nenntCabrio=modell=>CABRIO.test(normal(modell));
const KOMBI=/\b(variant|kombi|combi|avant|allroad|alltrack|touring|sports? ?tourer|sporttourer|sportswagon|sportswagen|sportwagon|t modell|estate|caravan|turnier|grandtour|shooting ?brake|station ?wagon|wagon|break|scout|sw|cw|sportcombi|sportbrake|weekend|multiwagon|mcv|vario)\b|^tourer\b/;
/** „ST“ ist nur bei Seat und Cupra ein Kombi. @param {string} marke @param {string} rest */
const istKombi=(marke,rest)=>KOMBI.test(rest)||(/^(?:Seat|Cupra)$/.test(marke)&&/\b(?:st|sportstourer)\b/.test(rest));

/** @param {string} a @param {string} b */
function abstand(a,b){
  let zeile=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i+=1){
    const neu=[i];
    for(let j=1;j<=b.length;j+=1)neu[j]=Math.min(zeile[j]+1,neu[j-1]+1,zeile[j-1]+(a[i-1]===b[j-1]?0:1));
    zeile=neu;
  }
  return zeile[b.length];
}
/** Nächster Name bei einem Tippfehler. Kurze Namen und Zahlen nie: „A3“ ist kein vertipptes „A4“. @template T @param {string} text @param {T[]} liste @param {(x:T)=>string} name @returns {T|null} */
function aehnlich(text,liste,name){
  if(text.length<4)return null;
  /** @type {T|null} */ let bester=null;
  let wert=text.length>=7?3:2.5;
  for(const x of liste){
    const n=name(x);
    if(n.length<4||/\d/.test(n))continue;
    // Vertauschte Buchstaben („Glof“) zählen in diesem Maß als zwei Schritte.
    const d=abstand(text,n);
    if(d<wert){wert=d;bester=x;}
  }
  return bester;
}
/** Vorschlag bei einem Tippfehler. Die Seite fragt nach, sie übernimmt nichts von allein. @param {readonly any[]} liste @param {string} marke @param {string} modell */
function vorschlagFuer(liste,marke,modell){
  const bekannt=markeVon(liste,marke)??aehnlich(normal(marke),verzeichnis(liste).flatMap(v=>v.suche.map(suche=>({suche,v}))),x=>x.suche)?.v??null;
  if(!bekannt)return null;
  const text=normal(modell);
  if(findeName(bekannt,text,null))return {marke:bekannt.name,modell:modell.trim()};
  const treffer=aehnlich(text.split(' ')[0],bekannt.modelle,m=>m.suche);
  return treffer?{marke:bekannt.name,modell:[treffer.titel,...modell.trim().split(/\s+/).slice(1)].join(' ')}:null;
}

/**
 * Marke, Name und Eintrag zu diesen Angaben. Steht die Bauform erst hinter der Ausführung („Golf 7 Variant“) und ist sie ein eigenes Modell,
 * gilt dieser Eintrag. @param {readonly any[]} liste @param {string} marke @param {string} modell @param {number|null} jahr
 */
function findeAuto(liste,marke,modell,jahr){
  const m=markeVon(liste,marke);
  let text=normal(modell);
  if(!m||!text)return null;
  // „VW Golf“ im Feld Modell: Die Marke zählt nicht mit, außer sie gehört zum Namen („Range Rover Sport“).
  const ohneMarke=m.suche.map(name=>restNach(text,name)).find(rest=>rest);
  if(ohneMarke&&(findeName(m,ohneMarke,jahr)||!findeName(m,text,jahr)))text=ohneMarke;
  const treffer=findeName(m,text,jahr);
  if(!treffer)return null;
  const {name,rest}=treffer;
  let {eintrag}=name,{aufbau,verdeck}=eintrag;
  // „Golf 7 Variant“ und „A4 2.0 Cabrio“: Bauform hinter der Ausführung. Steht sie als eigenes Modell in der Liste, gilt dieser Eintrag.
  const cabrio=!verdeck&&(CABRIO.test(rest)||(/\bcc\b/.test(rest)&&['Peugeot','Renault','Ford'].includes(m.name))),kombi=!cabrio&&istKombi(m.name,rest);
  if((cabrio||kombi)&&aufbau!=='begutachtung'){
    const kopf=normal(eintrag.modell)+' ',eigene=[...new Set(m.modelle.map(x=>x.eintrag))].filter(x=>normal(x.modell).startsWith(kopf)&&(cabrio?x.verdeck:!x.verdeck&&istKombi(m.name,normal(x.modell).slice(kopf.length))));
    if(eigene.length){eintrag=nachJahr(eigene,jahr,x=>x);({aufbau,verdeck}=eintrag);}
    else if(cabrio)verdeck=true;
    else if(aufbau==='kleinwagen'||aufbau==='kompakt')aufbau='mittelklasse';
  }
  return {m,name,rest,eintrag,aufbau,verdeck,cabrio,kombi};
}

/**
 * Das Auto zu diesen Angaben. „erkannt“: Größe steht fest. „begutachtung“: kein Festpreis. „unbekannt“: Die Seite fragt einmal nach der Fahrzeugart.
 * Das Baujahr entscheidet nur zwischen mehreren Einträgen mit gleichem Namen. Es macht ein bekanntes Auto nie unbekannt.
 * @param {readonly any[]} liste @param {string} marke @param {string} modell @param {{baujahr?:string|number|null,abEur?:number}} [optionen]
 */
export function erkenneFahrzeug(liste,marke,modell,{baujahr=null,abEur}={}){
  if(!normal(modell)||!normal(marke))return {art:'unbekannt',vorschlag:null};
  const auto=findeAuto(liste,marke,modell,jahrVon(baujahr));
  if(!auto)return {art:'unbekannt',vorschlag:vorschlagFuer(liste,marke,modell)};
  const {m,eintrag,aufbau,verdeck}=auto;
  if(nurBegutachtung(eintrag,abEur))return {art:'begutachtung',name:eintrag.modell,marke:m.name,verdeck};
  return aufbau==='cabrio'?{art:'erkannt',aufbau:'mittelklasse',verdeck:true,name:eintrag.modell,marke:m.name}:{art:'erkannt',aufbau,verdeck,name:eintrag.modell,marke:m.name};
}

/** Bauformen, die zum Grundmodell gehören: „Astra Limousine“ ist der Astra ohne Kombi und ohne Verdeck. */
const GRUNDFORM=/\b(schragheck|fliessheck|stufenheck|limousine|sportback|coupe|liftback|fastback|hatchback|[345] ?turer|spaceback)\b/;
const grundform=(/** @type {string} */text)=>GRUNDFORM.test(text.replace(/ß/g,'ss'));
const PKW=['kleinwagen','kompakt','mittelklasse','limousine'];
/** Was der Preis unterscheidet: Preisklasse, Verdeck und persönliche Begutachtung. @param {any} eintrag @param {number} [abEur] */
const preisArt=(eintrag,abEur)=>nurBegutachtung(eintrag,abEur)?'begutachtung':(({kleinwagen:'kompakt',kompakt:'kompakt',van:'van'})[/** @type {'van'} */(eintrag.aufbau)]??'mittel')+(eintrag.verdeck||eintrag.aufbau==='cabrio'?'+verdeck':'');
/**
 * Ausführungen, wenn ein Modellname allein nicht reicht (Lars, 25.12.2026, 23:19 Uhr): Den Astra gibt es als Schrägheck und als Kombi, und beide
 * haben eine andere Größe. Die Antworten kommen nur aus der Liste: Modelle, deren Name mit dem Grundmodell beginnt („Astra Sports Tourer“),
 * und Kombi-Namen am Grundmodell selbst („Passat Variant“). Trägt Lars im Panel ein solches Modell ein, erscheint die Frage von allein.
 * Leer heißt: Es gibt nichts zu fragen. `gewaehlt` steht erst, wenn die Ausführung aus der Eingabe hervorgeht.
 * @param {readonly any[]} liste @param {string} marke @param {string} modell @param {{baujahr?:string|number|null,abEur?:number}} [optionen]
 * @returns {{modell:string,wahl:{modell:string,hinweis:string}[],gewaehlt:string|null}|null}
 */
export function ausfuehrungen(liste,marke,modell,{baujahr=null,abEur}={}){
  const jahr=jahrVon(baujahr),auto=findeAuto(liste,marke,modell,jahr);
  if(!auto)return null;
  const {m}=auto,eintraege=[...new Set(m.modelle.map(x=>x.eintrag))];
  /** Name des Eintrags, der mit diesem Grundmodell beginnt. @param {any} x @param {string} grund */
  const unterName=(x,grund)=>normal(x.modell)===grund?null:[x.modell,...x.namen].find(name=>normal(name).startsWith(grund+' '))??null;
  /** @param {any} eintrag */
  const familie=eintrag=>{
    const grund=normal(eintrag.modell);
    // „Range Rover Evoque Cabrio“ gehört zum Evoque und nicht noch einmal zum Range Rover.
    const kinder=eintraege.flatMap(x=>{const titel=unterName(x,grund);return titel===null?[]:[{titel,x}];});
    const direkt=kinder.filter(k=>!kinder.some(o=>o.x!==k.x&&normal(k.titel).startsWith(normal(o.titel)+' ')));
    /** @type {Map<string,{titel:string,x:any}[]>} */ const nachTitel=new Map();
    for(const k of direkt)nachTitel.set(normal(k.titel),[...nachTitel.get(normal(k.titel))??[],k]);
    const andere=[...nachTitel.values()].map(gleiche=>nachJahr(gleiche,jahr,k=>k.x)).filter(k=>k.x===auto.eintrag||jahr===null||passtJahr(k.x,jahr));
    // Der Kombi steht nur als weiterer Name am Grundmodell. Mehrere Schreibweisen („Passat Kombi“) sind dieselbe Antwort.
    const kombiName=!PKW.includes(eintrag.aufbau)||eintrag.verdeck?undefined:eintrag.namen.find((/** @type {string} */name)=>normal(name).startsWith(grund+' ')&&istKombi(m.name,normal(name).slice(grund.length+1)));
    return {eintrag,grund,andere,kombiName:andere.some(k=>istKombi(m.name,normal(k.titel).slice(grund.length+1)))?undefined:kombiName};
  };
  let f=familie(auto.eintrag);
  if(!f.andere.length&&!f.kombiName){
    // Die Eingabe nennt schon die Ausführung („Golf Variant“): Ihr Grundmodell liefert die übrigen Antworten.
    const eltern=eintraege.filter(x=>unterName(auto.eintrag,normal(x.modell))!==null).sort((x,y)=>normal(y.modell).length-normal(x.modell).length);
    if(!eltern.length)return null;
    f=familie(nachJahr(eltern.filter(x=>normal(x.modell)===normal(eltern[0].modell)),jahr,x=>x));
  }
  const {eintrag,grund,andere,kombiName}=f,arten=new Set([eintrag,...andere.map(k=>k.x)].map(x=>preisArt(x,abEur)));
  if(arten.size===1&&(!kombiName||arten.has('begutachtung')))return null;
  /** @param {string} titel */ const kombi=titel=>istKombi(m.name,normal(titel).slice(grund.length+1));
  const formen=eintrag.namen.filter((/** @type {string} */name)=>normal(name).startsWith(grund+' ')&&grundform(normal(name).slice(grund.length+1))).map((/** @type {string} */name)=>name.slice(eintrag.modell.length).trim());
  // Der Hinweis darf keinen Kombi ausschließen, den es in der Auswahl nicht gibt.
  const klein=eintrag.aufbau==='kleinwagen'||eintrag.aufbau==='kompakt',mitKombi=Boolean(kombiName)||andere.some(k=>kombi(k.titel));
  const grundHinweis=!PKW.includes(eintrag.aufbau)||eintrag.verdeck?'':formen.length>1?formen.join(', '):klein?'Schrägheck, Limousine oder Coupé':mitKombi?'Limousine oder Coupé':'Jede andere Ausführung';
  const wahl=[{modell:eintrag.modell,hinweis:grundHinweis},
    ...(kombiName?[{modell:kombiName,hinweis:'Kombi'}]:[]),
    ...andere.map(({titel,x})=>({modell:titel,hinweis:x.verdeck?'Cabrio':kombi(titel)?'Kombi':''}))];
  let gewaehlt=null;
  if(auto.eintrag!==eintrag)gewaehlt=andere.find(k=>k.x===auto.eintrag)?.titel??null;
  else{
    const name=normal(auto.name.titel),ende=(/** @type {string} */text)=>text.startsWith(grund+' ')?text.slice(grund.length+1):'';
    // „Golf 8 GTI“: Die Ausführung steht erst nach der Baureihe.
    const sonder=name!==grund?name:eintrag.namen.map((/** @type {string} */x)=>normal(x)).find((/** @type {string} */x)=>ende(x)&&(' '+auto.rest+' ').includes(' '+ende(x)+' '));
    if(kombiName&&(auto.kombi||istKombi(m.name,ende(sonder??''))))gewaehlt=kombiName;
    // Den Golf GTI gibt es nur als Schrägheck, den Golf R auch als „Golf R Variant“: Dann bleibt die Frage offen.
    else if(auto.cabrio||auto.kombi||grundform(auto.rest)||(sonder&&!andere.some(k=>[k.x.modell,...k.x.namen].some(x=>normal(x).startsWith(sonder+' ')))))gewaehlt=eintrag.modell;
  }
  return {modell:eintrag.modell,wahl,gewaehlt};
}

/** @param {string} text @param {string} name */
const passtZu=(text,name)=>normal(name).startsWith(text)||normal(name).split(' ').some(wort=>wort.startsWith(text))||(fahrzeugSchluessel(text)!==''&&fahrzeugSchluessel(name).startsWith(fahrzeugSchluessel(text)));
/** Alle Marken der Liste von A bis Z. @param {readonly any[]} liste */
export const marken=liste=>verzeichnis(liste).map(x=>x.name);
/**
 * Marken zur Auswahl: leer = alle, die häufigen zuerst, sonst die Treffer. „vw“ und „mercedes“ finden auch die Kurznamen.
 * Mit Baujahr nur Marken, von denen es in diesem Jahr ein Modell gibt. @param {readonly any[]} liste @param {string} eingabe @param {string} [baujahr]
 */
export function markenAuswahl(liste,eingabe,baujahr=''){
  const text=normal(eingabe),jahr=jahrVon(baujahr);
  let alle=verzeichnis(liste);
  if(jahr!==null){const passend=alle.filter(x=>x.modelle.some(m=>passtJahr(m.eintrag,jahr)));if(passend.length)alle=passend;}
  const namen=alle.map(x=>x.name);
  if(!text)return [...MARKEN_OBEN.filter(name=>namen.includes(name)),...namen.filter(name=>!MARKEN_OBEN.includes(name))];
  // Der Anfang des Namens zählt zuerst: „s“ zeigt Saab und Seat vor „Aston Martin“.
  return namen.filter(name=>passtZu(text,name)||(MARKEN_NAMEN[name]??[]).some(x=>normal(x).startsWith(text))).sort((x,y)=>Number(normal(y).startsWith(text))-Number(normal(x).startsWith(text)));
}
/** Namen ohne Doppelte, gleiche Schreibweisen zählen einmal. @param {string[]} namen */
const einmalig=namen=>{const gesehen=new Set();return namen.filter(name=>{const key=fahrzeugSchluessel(name);return !gesehen.has(key)&&Boolean(gesehen.add(key));});};
/**
 * Modelle einer Marke zur Auswahl: leer = die häufigen zuerst, dann A bis Z. Beim Tippen auch Ausführungen wie „GTI“ oder „M3“.
 * Mit Baujahr nur Modelle aus diesem Jahr. @param {readonly any[]} liste @param {string} marke @param {string} eingabe @param {string} [baujahr]
 */
export function modelleAuswahl(liste,marke,eingabe,baujahr=''){
  const text=normal(eingabe),jahr=jahrVon(baujahr);
  let alle=markeVon(liste,marke)?.modelle??[];
  if(jahr!==null){const passend=alle.filter(x=>passtJahr(x.eintrag,jahr));if(passend.length)alle=passend;}
  const nachName=(/** @type {Name} */x,/** @type {Name} */y)=>x.titel.localeCompare(y.titel,'de',{numeric:true}),haupt=(/** @type {Name} */x)=>x.titel===x.eintrag.modell;
  if(!text)return einmalig(alle.filter(haupt).sort((x,y)=>Number(y.eintrag.oben)-Number(x.eintrag.oben)||nachName(x,y)).map(x=>x.titel));
  return einmalig(alle.filter(x=>passtZu(text,x.titel)).sort((x,y)=>Number(haupt(y))-Number(haupt(x))||nachName(x,y)).map(x=>x.titel));
}
/** Baujahre dieses Modells, das neueste zuerst. Unbekannte Autos bekommen alle Jahre. @param {readonly any[]} liste @param {string} marke @param {string} modell @param {number} heute */
export function jahreAuswahl(liste,marke,modell,heute){
  const m=markeVon(liste,marke),text=normal(modell),treffer=m&&text?findeName(m,text,null):null;
  const gleiche=treffer?m.modelle.filter(x=>x.schluessel===treffer.name.schluessel).map(x=>x.eintrag):[];
  const jahre=[];
  for(let jahr=heute;jahr>=1950;jahr-=1)if(!gleiche.length||gleiche.some(x=>(x.von===null||jahr>=x.von)&&(x.bis===null||jahr<=x.bis+1)))jahre.push(String(jahr));
  return jahre;
}

/** Beginnt eine Wortfolge mit einer Marke? Der längste Name gewinnt („Alfa Romeo“ vor „Alfa“). @param {readonly any[]} liste @param {string[]} worte */
export function leseMarke(liste,worte){
  for(let n=Math.min(3,worte.length);n>0;n-=1){
    const schluessel=fahrzeugSchluessel(worte.slice(0,n).join(' ')),bekannt=schluessel&&verzeichnis(liste).find(v=>v.suche.includes(schluessel));
    if(bekannt)return {name:bekannt.name,worte:n};
  }
  return null;
}
/** Zusätze, die zum Modell gehören: Bauform, Ausführung und Generation. */
const MODELLZUSATZ=/^(gti|gtd|gte|gts|gt|r|rs|st|sw|cc|m|amg|variant|kombi|combi|avant|allroad|alltrack|touring|tourer|sports|sportback|sportsvan|cabrio|cabriolet|roadster|spider|spyder|targa|coupe|limousine|plus|sport|cross|maxi|life|tourneo|active|gran|grand|turnier|caravan|estate|t|klasse|e|hybrid|electric|[1-9]|i{1,3}|iv|v|vi{1,3})$/;
/** Modell am Anfang einer Wortfolge. Ohne Marke zählt nur ein Name, den es bei genau einer Marke gibt und der kein Zahlen- oder Kurzname ist. @param {readonly any[]} liste @param {string|null} marke @param {string[]} worte */
export function sucheModell(liste,marke,worte){
  const treffer=verzeichnis(liste).filter(v=>marke===null||v.name===marke).flatMap(v=>{
    for(const m of v.modelle){
      if(marke===null&&(m.suche.length<4||/^[\d\s]+$/.test(m.suche)))continue;
      // Wortzahl aus dem Rest: So bleibt die Schreibweise des Kunden erhalten.
      for(let n=Math.min(4,worte.length);n>0;n-=1){
        const kopf=normal(worte.slice(0,n).join(' '));
        if(restNach(kopf,m.schluessel)===''||(marke!==null&&restNach(motorName(v.name,kopf),m.schluessel)===''))return [{marke:v.name,n}];
      }
    }
    return [];
  });
  if(treffer.length===0||new Set(treffer.map(x=>x.marke)).size>1)return null;
  let {n}=treffer[0];
  while(n<worte.length&&MODELLZUSATZ.test(normal(worte[n])))n+=1;
  return {marke:treffer[0].marke,modell:worte.slice(0,n).join(' '),worte:n};
}

const AUFBAU_ZEICHEN=/** @type {Readonly<Record<string,string>>} */(Object.freeze({kleinwagen:'k',kompakt:'c',mittelklasse:'m',limousine:'l',suv:'s',cabrio:'o',van:'v',begutachtung:'b'}));
const ZEICHEN_AUFBAU=Object.fromEntries(Object.entries(AUFBAU_ZEICHEN).map(([aufbau,zeichen])=>[zeichen,aufbau]));
/**
 * Liste als kurzer Text für die Übertragung an den Browser, rund ein Viertel so groß wie JSON. Eine Zeile je Marke, Einträge mit Tabulator:
 * Größe, Verdeck und „oben“, dann mit „;“ Baujahre, Neupreis und Namen. @param {readonly any[]} liste
 */
export function packeFahrzeuge(liste){
  /** @type {Map<string,string[]>} */ const zeilen=new Map();
  for(const x of liste){
    const zeile=zeilen.get(x.marke)??[];
    zeile.push([AUFBAU_ZEICHEN[x.aufbau]+(x.verdeck?'d':'')+(x.oben?'h':''),x.von??'',x.bis??'',x.wertEur??'',[x.modell,...x.namen].map(name=>name.replace(/[\t\n|]/g,' ')).join('|')].join(';'));
    zeilen.set(x.marke,zeile);
  }
  return [...zeilen].map(([marke,zeile])=>[marke.replace(/[\t\n]/g,' '),...zeile].join('\t')).join('\n');
}
/** Gegenstück zu `packeFahrzeuge`. Die Kennungen fehlen, zum Erkennen braucht sie niemand. @param {string} text @returns {any[]} */
export function entpackeFahrzeuge(text){
  const zahl=(/** @type {string} */wert)=>wert===''?null:Number(wert);
  return text===''?[]:text.split('\n').flatMap(zeile=>{
    const [marke,...eintraege]=zeile.split('\t');
    return eintraege.map(eintrag=>{
      const [art,von,bis,wertEur,...rest]=eintrag.split(';'),[modell,...namen]=rest.join(';').split('|');
      return {id:'',marke,modell,aufbau:ZEICHEN_AUFBAU[art[0]],von:zahl(von),bis:zahl(bis),namen,verdeck:art.includes('d'),oben:art.includes('h'),wertEur:zahl(wertEur)};
    });
  });
}
