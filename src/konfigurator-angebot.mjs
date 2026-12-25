// Angebot des Konfigurators: Pakete mit Umfang, Zusätze, Express, Partner, Ziele, Empfehlungen, Fahrzeuge und Hol- und Bringservice (Vertrag v7, live.angebot).
// Byte-gleich in white-gloss-panel und glanz-buchung-meister. Keine Importe, damit die Datei überall läuft.
// Preise der Pakete und Zusätze stehen nicht hier, sondern nur im Preismodell (price-engine-v10.mjs). Hier stehen die Texte, die Regeln
// und die beiden Listen mit eigenen Preisen: Express und Partner.
// Das Panel pflegt alle Werte. ANGEBOT_V10 ist der Startwert und gilt auf der Webseite, solange nichts veröffentlicht ist.

const LEASING_GRENZE='Auch nach der Aufbereitung kann bei der Leasingrückgabe eine Nachzahlung anfallen.';

/** Felder, nach denen eine Empfehlung fragen kann, mit ihren Antworten. „innen“ ist die höhere Stufe aus Innenraum und Sitzen. */
export const ANGEBOT_FELDER=Object.freeze({
  ziel:Object.freeze(['alltag','lackglanz','schutz','wie_neu','verkauf','leasing']),
  innen:Object.freeze(['leicht','mittel','stark']),
  aussen:Object.freeze(['leicht','mittel','stark']),
  lack:Object.freeze(['leicht','mittel','stark','unsicher']),
  tierhaare:Object.freeze(['keine','leicht','mittel','stark']),
  geruch:Object.freeze(['keine','leicht','deutlich','stark']),
  dachhimmel:Object.freeze(['keine','leicht','flecken','stark'])
});
/** Fahrzeugklassen des Preismodells je Express-Preis. Luxus und Oldtimer bekommen keinen Express-Preis. */
export const EXPRESS_KLASSEN=Object.freeze({kleinwagen:'kompakt',kompakt:'kompakt',mittelklasse:'suv',van_transporter:'transporter'});
/** Aufbau eines Fahrzeugs in `angebot.fahrzeuge`. „begutachtung“: kein Festpreis, persönliche Begutachtung. */
export const FAHRZEUG_AUFBAUTEN=Object.freeze(['kleinwagen','kompakt','mittelklasse','limousine','suv','cabrio','van','begutachtung']);
const MAX_FAHRZEUGE=2000;
const FAHRZEUG_FELDER=['id','marke','modell','aufbau'],FAHRZEUG_FELDER_V7=[...FAHRZEUG_FELDER,'von','bis','namen','verdeck','oben','wertEur'];
const GROESSEN=['kompakt','suv','transporter'];
const MAX_EUR=100000;
/** Höchster Neupreis eines Fahrzeugs in Euro. */
export const MAX_WERT_EUR=10000000;

/** Startwerte nach den Vorgaben von Lars vom 24.12.2026 (01:54 bis 02:12 Uhr). */
export const ANGEBOT_V10={
  pakete:[
    {id:'classic',titel:'Classic',text:'Gründliche Reinigung innen und außen für den Alltag.',
      enthalten:['Handwäsche','Innenraum saugen und reinigen','Felgen, Reifen und Scheiben reinigen','Sprühversiegelung','Ohne Politur: Kratzer und Spuren im Lack bleiben'],standzeit:null,garantie:null},
    {id:'signature',titel:'Signature',text:'Tiefenreinigung innen und eine Politur für den Lack.',
      enthalten:['Alles aus Classic','Flugrost, Teer und Harz vom Lack lösen','Einstufige Politur','Tiefenreinigung von Innenraum und Textilien','Kunststoffpflege','Wachs'],standzeit:null,garantie:null},
    {id:'ceramic',titel:'Ceramic',text:'Politur und Keramikversiegelung für den Lack.',
      enthalten:['Reinigung außen und innen','Flugrost, Teer, Harz und alten Schutz vom Lack lösen','Lackdicke messen','Zweistufige Politur, soweit der Lack es zulässt','Keramikversiegelung auf dem Lack'],
      standzeit:'Standzeit bis zu 1 Jahr',garantie:null},
    {id:'high_end',titel:'Ceramic High End',text:'Unser größtes Paket: starke Keramik, Räder, Glas und Innenraum in einem.',
      enthalten:['Alles aus Ceramic, dein Zustand kostet nichts extra','Keramikversiegelung in der höchsten Stufe','Räder abnehmen, reinigen und Felgen versiegeln','Scheiben versiegeln','Leder oder Sitze intensiv reinigen und pflegen','Kunststoffe pflegen',
        'Klavierlack im Innenraum polieren','Tierhaare, Gerüche und Dachhimmel','Oberflächen im Motorraum reinigen, beim Cabrio auch das Verdeck','Nicht dabei: Reparaturen und Imprägnierung des Verdecks'],
      standzeit:'Standzeit 3 bis 4 Jahre',
      garantie:'3 Jahre Garantie auf die Schutzleistung der Keramik, mit jährlicher Kontrolle und Pflege bei White-Gloss. Lässt die Schutzleistung nach, bessern wir nach. Ausgenommen sind Schäden durch Unfall, Steinschlag und falsche Pflege.'}
  ],
  // Titel gleich den Bezeichnungen im Preismodell. Zusätze, die hier fehlen, gibt es nur im Panel.
  extras:[
    {id:'tierhaare',titel:'Tierhaare',text:'Haare aus Polstern, Teppichen und Kofferraum holen.'},
    {id:'geruch',titel:'Geruch',text:'Ozonbehandlung gegen Gerüche im Innenraum.'},
    {id:'dachhimmel',titel:'Dachhimmel',text:'Flecken und Grauschleier entfernen, soweit das Material es zulässt.'},
    {id:'lederpflege',titel:'Lederpflege',text:'Leder tief reinigen und imprägnieren.'},
    {id:'lederfarbe',titel:'Leder-Farbauffrischung',text:'Frischt die vorhandene Farbe auf. Kein neuer Farbton.'},
    {id:'alcantara',titel:'Alcantara',text:'Schonende Reinigung der Alcantara-Flächen.'},
    {id:'kunststoffpflege',titel:'Kunststoffpflege',text:'Kunststoffe im Innenraum pflegen.'},
    {id:'felgen_ceramic',titel:'Räder abnehmen, Felgen reinigen und versiegeln',text:'Felgen innen und außen tief reinigen, danach versiegeln.'},
    {id:'glas',titel:'Glasversiegelung',text:'Regen perlt besser ab.'},
    {id:'motorraum',titel:'Motorraumreinigung',text:'Schonende Reinigung mit anschließender Kunststoffpflege.'},
    {id:'klavierlack',titel:'Klavierlack innen polieren',text:'Feine Kratzer auf glänzenden Zierteilen. Den Preis nennen wir, wenn wir die Teile gesehen haben.'},
    {id:'cabrio_reinigung',titel:'Cabrioverdeck reinigen',text:'Stoffverdeck schonend reinigen.'},
    {id:'cabrio_impraegnierung',titel:'Cabrioverdeck imprägnieren',text:'Damit Regen vom Stoff abperlt. Vorher muss das Verdeck sauber sein.'},
    {id:'lederreparatur',titel:'Lederreparatur',text:'Risse, Brandlöcher und kleine Löcher. Ob es geht, sehen wir am Auto.'},
    {id:'textilreparatur',titel:'Textilreparatur',text:'Sitz, Teppich oder Dachhimmel, wenn das Gewebe geeignet ist.'}
  ],
  // Express: nur normaler Zustand, das Auto wird gebracht, spontan per WhatsApp, keine Termingarantie (Lars, 02:11 Uhr).
  express:[
    {id:'aussen',label:'Außen waschen',preise:{kompakt:39,suv:49,transporter:59},text:'Wir waschen dein Auto von außen.'},
    {id:'innen',label:'Innen-Schnellreinigung',preise:{kompakt:49,suv:59,transporter:69},text:'Schnelle Reinigung innen, ohne Shampoonieren.'},
    {id:'komplett',label:'Express komplett',preise:{kompakt:79,suv:99,transporter:119},text:'Außen waschen und innen schnell reinigen.'}
  ],
  // Partnerleistungen: preisEur null = nur auf Anfrage nach der Prüfung.
  partner:[
    {id:'dellen',label:'Dellenentfernung',text:'Unser Partnerbetrieb prüft, ob sich die Delle ohne Lackieren drücken lässt.',preisEur:null},
    {id:'hagel',label:'Hagelschaden',text:'Unser Partnerbetrieb prüft, ob sich die Hageldellen ohne Lackieren herausdrücken lassen.',preisEur:null},
    {id:'folierung',label:'Autofolierung',text:'Ein Partner-Folierer übernimmt die Arbeit. Farbe, Folie und Umfang stimmen wir vorher ab.',preisEur:null},
    {id:'lackierung',label:'Lackierarbeiten',text:'Ein Meisterbetrieb lackiert, wenn eine Politur nicht reicht.',preisEur:null},
    {id:'smart-repair',label:'Smart Repair',text:'Kleine Schäden punktuell ausbessern. Ob es geht, prüfen wir am Auto.',preisEur:null},
    {id:'scheinwerfer',label:'Scheinwerfer prüfen und austauschen',text:'Ein Meisterbetrieb prüft matte Scheinwerfer und tauscht sie bei Bedarf aus.',preisEur:null}
  ],
  // Wortlaut von Lars (Gesamtauftrag vom 26.12.2026). Die Leasingrückgabe bleibt vorerst sachlich, ohne Zusage zur Nachzahlung.
  ziele:[
    {id:'alltag',titel:'Sauber für den Alltag',text:'Ein gepflegtes Auto, in dem du dich wieder wohlfühlst. Innen und außen gründlich gereinigt.'},
    {id:'lackglanz',titel:'Mehr Glanz',text:'Tiefer Glanz, spürbar glatter Lack und ein Innenraum wie frisch übergeben. Politur und Wachsschutz für den besonderen Auftritt.'},
    {id:'schutz',titel:'Lack mit Keramik schützen',text:'Glanz, der bleibt. Lack poliert, versiegelt und vor Alltag, Wetter und Schmutz geschützt.'},
    {id:'wie_neu',titel:'Rundum wie neu',text:'Unser Rundum-Erlebnis: Keramik, Innenraum, Räder und Glas in Perfektion. Für alle, die keine Kompromisse wollen.'},
    {id:'verkauf',titel:'Verkauf vorbereiten',text:'Zeig dein Auto von seiner besten Seite. Gepflegt, glänzend und bereit, Käufer zu überzeugen.'},
    {id:'leasing',titel:'Leasingrückgabe',text:'Wir prüfen dein Auto vor der Rückgabe. '+LEASING_GRENZE}
  ],
  // Die erste passende Regel gewinnt. Alle Felder einer Regel müssen passen, eine Regel ohne Bedingung passt immer.
  empfehlungen:[
    {id:'leasing',paket:'signature',wenn:{ziel:['leasing']},titel:'Empfehlung für deine Leasingrückgabe',text:'Tiefenreinigung, Politur und Wachs, dazu die Prüfung vor der Rückgabe. Das kann eine Nachzahlung verringern. '+LEASING_GRENZE},
    {id:'wie-neu',paket:'high_end',wenn:{ziel:['wie_neu']},titel:'Unsere Empfehlung',text:'Weil du alles auf einmal willst. Hier kostet dein Zustand nichts extra.'},
    {id:'schutz',paket:'ceramic',wenn:{ziel:['schutz']},titel:'Unsere Empfehlung',text:'Weil wir deinen Lack erst polieren und dann mit Keramik versiegeln.'},
    {id:'lackglanz',paket:'signature',wenn:{ziel:['lackglanz']},titel:'Unsere Empfehlung',text:'Weil die Politur deinem Lack mehr Glanz gibt.'},
    {id:'verkauf-lack',paket:'signature',wenn:{ziel:['verkauf'],lack:['mittel','stark']},titel:'Unsere Empfehlung',text:'Weil dein Lack Spuren hat, die ein Käufer sofort sieht.'},
    {id:'verkauf-innen',paket:'signature',wenn:{ziel:['verkauf'],innen:['mittel','stark']},titel:'Unsere Empfehlung',text:'Weil dein Innenraum eine Tiefenreinigung braucht, bevor ein Käufer einsteigt.'},
    {id:'standard',paket:'classic',wenn:{},titel:'Unsere Empfehlung',text:'Weil eine gründliche Reinigung innen und außen für dein Ziel reicht.'}
  ],
  // Hol- und Bringservice erst ab Signature, in den kostenlosen Orten ohne Aufpreis (Lars, 02:11 Uhr).
  holBring:{pakete:['signature','ceramic','high_end'],text:'Ab Signature holen wir dein Auto ab und bringen es zurück, in unseren neun Orten kostenlos. Weiter weg nennen wir den Preis nach Entfernung. Classic und Express bringst du zu uns.'},
  // Kein Festpreis: Diese Marken, Autos ab diesem Alter und Modelle ab diesem Neupreis begutachten wir persönlich.
  // Grenze 100.000 € statt einer festen Regel für alle Sportwagen (Lars, 25.12.2026, 19:24 Uhr).
  begutachtung:{luxusMarken:['aston martin','bentley','bugatti','ferrari','koenigsegg','lamborghini','maserati','maybach','mclaren','pagani','rolls royce'],oldtimerJahre:30,abEur:100000},
  // Marke, Modell, Baujahre und Größe. Leer heißt: Es gilt die eingebaute Liste (fahrzeugliste.mjs). Das Panel liefert immer seine ganze Liste.
  fahrzeuge:[],
  // Hinweis auf das größere Paket, wenn es für dieses Auto höchstens so viel mehr kostet.
  upgradeBisEur:100
};

function need(ok,message){if(!ok)throw Object.assign(new Error('Angebot: '+message),{status:422});}
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const isText=(value,max=600)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
const euro=value=>Number.isInteger(value)&&value>0&&value<=MAX_EUR;
function keys(value,list,what){need(isObject(value)&&Object.keys(value).sort().join()===[...list].sort().join(),what+' hat unbekannte oder fehlende Angaben.');}
function liste(value,what,max=60){
  need(Array.isArray(value)&&value.length<=max,what+': Liste fehlt oder ist zu lang.');
  const ids=new Set();
  for(const item of value){need(isObject(item)&&typeof item.id==='string'&&/^[a-z0-9][a-z0-9_-]{0,59}$/.test(item.id)&&!ids.has(item.id),what+': Kennung fehlt, ist ungültig oder doppelt.');ids.add(item.id);}
  return ids;
}

/** Schreibweise für den Vergleich von Marke und Modell: klein, ohne Akzente, nur Buchstaben und Ziffern. @param {unknown} value */
export const fahrzeugSchluessel=value=>String(value??'').toLowerCase().replace(/ß/g,'ss').normalize('NFD').replace(/[^a-z0-9]/g,'');

/**
 * Prüft ein Angebot vollständig. Mit Preismodell auch, ob es alle genannten Pakete und Zusätze dort gibt.
 * @param {any} angebot @param {any} [model] Preismodell desselben Stands
 */
export function validateAngebot(angebot,model=null){
  // Freigaben von vor v6 kennen „fahrzeuge“ noch nicht. Sie bleiben gültig, die Liste gilt dann als leer.
  keys(angebot,['pakete','extras','express','partner','ziele','empfehlungen','holBring','begutachtung','upgradeBisEur',...(isObject(angebot)&&Object.hasOwn(angebot,'fahrzeuge')?['fahrzeuge']:[])],'Der Stand');
  const pakete=liste(angebot.pakete,'Pakete');
  need(pakete.size>0,'Mindestens ein Paket muss sichtbar sein.');
  for(const item of angebot.pakete){
    const was='Paket „'+item.id+'“';
    keys(item,['id','titel','text','enthalten','standzeit','garantie'],was);
    need(isText(item.titel,120)&&(item.text===null||isText(item.text)),was+': Name oder Text fehlt oder ist zu lang.');
    need(Array.isArray(item.enthalten)&&item.enthalten.length<=30&&item.enthalten.every(punkt=>isText(punkt,200)),was+': Liste „Enthalten“ ist ungültig (höchstens 30 Punkte mit je 200 Zeichen).');
    for(const feld of ['standzeit','garantie'])need(item[feld]===null||isText(item[feld]),was+': '+(feld==='garantie'?'Garantie':'Standzeit')+' ist leer oder zu lang.');
    need(!model||Object.hasOwn(model.packages,item.id),was+' gibt es im Preismodell nicht.');
  }
  for(const [name,was] of [['extras','Zusätze'],['ziele','Ziele']]){
    liste(angebot[name],was);
    for(const item of angebot[name]){keys(item,['id','titel','text'],was+' „'+item.id+'“');need(isText(item.titel,120)&&(item.text===null||isText(item.text)),was+' „'+item.id+'“: Name oder Text fehlt oder ist zu lang.');}
  }
  for(const item of angebot.extras)need(!model||Object.hasOwn(model.extras,item.id),'Zusatz „'+item.id+'“ gibt es im Preismodell nicht.');
  for(const item of angebot.ziele)need(ANGEBOT_FELDER.ziel.includes(item.id),'Ziel „'+item.id+'“ kennt der Konfigurator nicht.');
  liste(angebot.express,'Express');
  for(const item of angebot.express){
    keys(item,['id','label','preise','text'],'Express „'+item.id+'“');keys(item.preise,GROESSEN,'Express „'+item.id+'“, Preise');
    need(isText(item.label,120)&&(item.text===null||isText(item.text)),'Express „'+item.id+'“: Name oder Text fehlt oder ist zu lang.');
    need(GROESSEN.every(groesse=>euro(item.preise[groesse])),'Express „'+item.label+'“: Preise nur in ganzen Euro ab 1.');
  }
  liste(angebot.partner,'Partner');
  for(const item of angebot.partner){
    keys(item,['id','label','text','preisEur'],'Partner „'+item.id+'“');
    need(isText(item.label,120)&&(item.text===null||isText(item.text)),'Partner „'+item.id+'“: Name oder Text fehlt oder ist zu lang.');
    need(item.preisEur===null||euro(item.preisEur),'Partner „'+item.label+'“: Preis nur in ganzen Euro ab 1, leer = auf Anfrage.');
  }
  liste(angebot.empfehlungen,'Empfehlungen');
  for(const item of angebot.empfehlungen){
    const was='Empfehlung „'+item.id+'“';
    keys(item,['id','paket','wenn','titel','text'],was);
    need(isText(item.titel,120)&&isText(item.text),was+': Überschrift oder Text fehlt oder ist zu lang.');
    need(pakete.has(item.paket),was+': Das Paket „'+item.paket+'“ ist nicht sichtbar.');
    need(isObject(item.wenn),was+': Bedingung ist ungültig.');
    for(const [feld,werte] of Object.entries(item.wenn))
      need(Object.hasOwn(ANGEBOT_FELDER,feld)&&Array.isArray(werte)&&werte.length>0&&new Set(werte).size===werte.length&&werte.every(wert=>ANGEBOT_FELDER[feld].includes(wert)),was+': Bedingung „'+feld+'“ ist ungültig.');
  }
  keys(angebot.holBring,['pakete','text'],'Hol- und Bringservice');
  need(Array.isArray(angebot.holBring.pakete)&&new Set(angebot.holBring.pakete).size===angebot.holBring.pakete.length&&angebot.holBring.pakete.every(id=>typeof id==='string'&&(!model||Object.hasOwn(model.packages,id))),'Hol- und Bringservice: Ein Paket ist unbekannt oder doppelt.');
  need(angebot.holBring.text===null||isText(angebot.holBring.text),'Hol- und Bringservice: Text ist leer oder zu lang.');
  // Freigaben von vor v7 kennen weder die Preisgrenze noch Baujahre und Neupreise je Fahrzeug. Auch sie bleiben gültig.
  const mitGrenze=isObject(angebot.begutachtung)&&Object.hasOwn(angebot.begutachtung,'abEur');
  keys(angebot.begutachtung,['luxusMarken','oldtimerJahre',...(mitGrenze?['abEur']:[])],'Begutachtung');
  need(!mitGrenze||(Number.isInteger(angebot.begutachtung.abEur)&&angebot.begutachtung.abEur>=10000&&angebot.begutachtung.abEur<=MAX_WERT_EUR),'Begutachtung ab Neupreis: bitte ganze Euro zwischen 10.000 und 10.000.000.');
  need(Array.isArray(angebot.begutachtung.luxusMarken)&&angebot.begutachtung.luxusMarken.length<=100&&angebot.begutachtung.luxusMarken.every(marke=>isText(marke,60)&&marke===marke.trim().toLowerCase()),'Luxusmarken bitte klein geschrieben, je höchstens 60 Zeichen.');
  need(Number.isInteger(angebot.begutachtung.oldtimerJahre)&&angebot.begutachtung.oldtimerJahre>=10&&angebot.begutachtung.oldtimerJahre<=100,'Oldtimer: Alter bitte zwischen 10 und 100 Jahren.');
  /** @type {Map<string,any[]>} */ const modelle=new Map();
  liste(angebot.fahrzeuge??[],'Fahrzeuge',MAX_FAHRZEUGE);
  for(const item of angebot.fahrzeuge??[]){
    const v7=isObject(item)&&Object.hasOwn(item,'von'),name='Fahrzeug „'+item.marke+' '+item.modell+'“';
    keys(item,v7?FAHRZEUG_FELDER_V7:FAHRZEUG_FELDER,'Fahrzeug „'+item.id+'“');
    const schluessel=fahrzeugSchluessel(item.marke)+' '+fahrzeugSchluessel(item.modell);
    need(isText(item.marke,60)&&isText(item.modell,60)&&/^\S+ \S+$/.test(schluessel),'Fahrzeug „'+item.id+'“: Marke oder Modell fehlt oder ist zu lang.');
    need(FAHRZEUG_AUFBAUTEN.includes(item.aufbau),name+': Diese Größe gibt es nicht.');
    if(v7){
      need([item.von,item.bis].every(jahr=>jahr===null||(Number.isInteger(jahr)&&jahr>=1900&&jahr<=2100)),name+': Baujahre bitte vierstellig zwischen 1900 und 2100, leer = offen.');
      need(item.von===null||item.bis===null||item.von<=item.bis,name+': „Gebaut ab“ liegt nach „Gebaut bis“.');
      need(Array.isArray(item.namen)&&item.namen.length<=30&&item.namen.every((/** @type {unknown} */weiterer)=>isText(weiterer,60)&&fahrzeugSchluessel(weiterer)!==''),name+': höchstens 30 weitere Namen mit je 60 Zeichen.');
      need(typeof item.verdeck==='boolean'&&typeof item.oben==='boolean',name+': Verdeck und „oben zeigen“ brauchen Ja oder Nein.');
      need(item.wertEur===null||(Number.isInteger(item.wertEur)&&item.wertEur>=1&&item.wertEur<=MAX_WERT_EUR),name+': Neupreis bitte in ganzen Euro, leer = normaler Preis.');
    }
    // Dasselbe Modell darf mehrmals vorkommen, wenn sich die Baujahre nicht überschneiden (Ford Puma: früher Kleinwagen, heute SUV).
    const gleiche=modelle.get(schluessel)??[];
    need(!gleiche.some(anderes=>(anderes.von??0)<=(item.bis??9999)&&(item.von??0)<=(anderes.bis??9999)),name+' steht für dieselben Baujahre doppelt in der Liste.');
    modelle.set(schluessel,[...gleiche,item]);
  }
  need(Number.isInteger(angebot.upgradeBisEur)&&angebot.upgradeBisEur>=0&&angebot.upgradeBisEur<=MAX_EUR,'Hinweis auf das größere Paket: bitte ganze Euro ab 0.');
  return angebot;
}

const antwort=value=>value===null||value===undefined||value===false||value===''?'keine':value;
/**
 * Empfehlung für diese Angaben: die erste passende Regel, sonst null. Die Webseite rechnet nichts, sie liest nur die Regeln.
 * @param {any} angebot @param {Record<string,any>} angaben Antworten nach ANGEBOT_FELDER; leer = „keine“
 */
export function empfehle(angebot,angaben){
  return angebot.empfehlungen.find(regel=>Object.entries(regel.wenn).every(([feld,werte])=>werte.includes(antwort(angaben[feld]))))??null;
}
/** Express gibt es nur bei normalem Zustand: innen und außen leicht, Lack nicht stark, keine Tierhaare, kein Geruch, sauberer Dachhimmel. @param {Record<string,any>} angaben */
export function expressMoeglich(angaben){
  return ['innen','aussen','lack'].every(feld=>['leicht','keine',...(feld==='lack'?['mittel','unsicher']:[])].includes(antwort(angaben[feld])))
    &&['tierhaare','geruch','dachhimmel'].every(feld=>antwort(angaben[feld])==='keine');
}
/** Express-Preis für eine Fahrzeugklasse des Preismodells, ohne Preis (Luxus, Oldtimer) null. @param {any} eintrag @param {string} klasse */
export function expressPreis(eintrag,klasse){
  return Object.hasOwn(EXPRESS_KLASSEN,klasse)?eintrag.preise[EXPRESS_KLASSEN[klasse]]:null;
}
/** Gibt es Hol- und Bringservice für dieses Paket? @param {any} angebot @param {string} paket */
export const holBringMoeglich=(angebot,paket)=>angebot.holBring.pakete.includes(paket);
/** Braucht dieses Fahrzeug eine persönliche Begutachtung? Fest eingestellt oder Neupreis ab der Grenze. @param {any} eintrag @param {number|undefined} abEur */
export const nurBegutachtung=(eintrag,abEur)=>eintrag.aufbau==='begutachtung'||(eintrag.wertEur!=null&&abEur!=null&&eintrag.wertEur>=abEur);
