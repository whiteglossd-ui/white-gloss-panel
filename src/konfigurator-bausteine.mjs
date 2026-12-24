// Konfigurator als Gutachter (Lars, 23.12.2026): Bausteine statt Pakete, Grundpreis nach Zustand, keine Zeiten.
// Ratgeber: empfehle() schlägt aus Zustand und Ziel Bausteine mit Begründung vor. Die Regeln stehen an den Bausteinen, Lars ändert sie im Panel.
// Diese Datei liegt byte-gleich im Panel (src/) und auf der Webseite (src/lib/), jeweils neben price-engine-v10.mjs.
// Preise der V10-Extras, Zustands-Aufschläge und Größenfaktoren kommen immer aus dem Preismodell (nur eine Preisstelle).
// Hier stehen nur die Preise der Bausteine, die es im Preismodell nicht gibt. Alles sind Daten: Lars ändert sie im Panel.
//
// Rechnung wie V10: (Bausteine + Innen-Aufschlag) × Größenfaktor + Außen + Lack, am Ende auf 9 gerundet.
// Der Kunde stellt selbst zusammen (Lars, 23.12.2026, 20:55 Uhr). Der Größenfaktor gilt für jeden Baustein in der Summe.
// Paketpreise sind nur noch der Maßstab: paketAbweichungen() zeigt, wie weit die passenden Bausteine davon entfernt sind.
import {MAX_AMOUNT_EUR,PRICE_MODEL_V10,roundToNine} from './price-engine-v10.mjs';

export const BEREICHE=Object.freeze([['innen','Innenraum'],['aussen','Außen'],['lack','Lack'],['schutz','Schutz'],['extra','Extras'],['reparatur','Reparaturen'],['partner','Partnerleistungen']]
  .map(([key,titel])=>Object.freeze({key,titel})));
const BEREICH_KEYS=Object.freeze(BEREICHE.map(item=>item.key));
/** Was der Kunde erreichen möchte. */
export const ZIELE=Object.freeze([['alltag','Sauber für den Alltag'],['wie_neu','Wie neu'],['lackglanz','Lack zum Glänzen bringen'],['schutz','Lack schützen'],['leasing','Leasingauto zurückgeben'],['verkauf','Verkauf vorbereiten']]
  .map(([key,titel])=>Object.freeze({key,titel})));
/**
 * Nur für den internen Preisabgleich (Lars, 23.12.2026): Die Bausteine eines Pakets ergeben zusammen ungefähr den Paketpreis.
 * Der Ratgeber zeigt keine Pakete, auch keine Paketnamen.
 */
export const PAKETE=Object.freeze(['classic','signature','ceramic','leasing']);
const ZIEL_KEYS=Object.freeze(ZIELE.map(item=>item.key));
const ZUSTAND=Object.freeze(['innen','aussen','lack']);
const STUFEN=Object.freeze(['leicht','mittel','stark']);
/** Sitzbezug und Sitzzustand zusammen. empfehle() leitet die Angabe selbst ab, der Kunde beantwortet nur „material“ und „sitze“. */
const SITZART=Object.freeze(['stoff','leder','alcantara'].flatMap(material=>['mittel','stark'].map(stufe=>material+'_'+stufe)));
/** Alles, was der Ratgeber über das Auto wissen kann. Eine Empfehlung nennt Angaben als „feld:stufe“, zum Beispiel „lack:stark“. */
export const ANGABEN=Object.freeze(Object.fromEntries(Object.entries({innen:STUFEN,sitze:STUFEN,material:['stoff','leder','alcantara'],tierhaare:['keine','leicht','mittel','stark'],geruch:['keine','deutlich','stark'],
  dachhimmel:['keine','leicht','flecken','stark'],aussen:STUFEN,felgen:STUFEN,lack:[...STUFEN,'unsicher'],versiegelung:['unbekannt','keine','wachs','keramik'],leasing:['nein','ja'],sitzart:SITZART}).map(([key,list])=>[key,Object.freeze([...list])])));
const ANGABEN_KEYS=Object.freeze(Object.entries(ANGABEN).flatMap(([key,list])=>list.map(stufe=>key+':'+stufe)));
/** Diese Bausteine hängen an den Pflichtfragen. Ohne sie gäbe es keinen Grundpreis. */
export const PFLICHT=Object.freeze(['innenreinigung','aussenwaesche','tierhaare','geruch','dachhimmel']);
const KENNUNG=/^[a-z0-9][a-z0-9_-]{0,39}$/;

/** Längen der Texte je Karte. Wenig Text pro Karte (Lars), Einzelheiten stehen aufklappbar in „details“. */
export const TEXT_LAENGEN=Object.freeze({label:[1,60],text:[10,160],tipp:[5,160],detail:[1,160],detailZeilen:8,weil:[5,160],empfehlungen:6});
export const STATUS=Object.freeze(['bestaetigt','vorschlag']);

/**
 * Preisarten: eigen (preisEur), rest (Paketpreis minus übrige Bausteine der Voreinstellung), extra (Preis steht im Preismodell),
 * inklusive (steckt immer in einem Baustein, den er braucht, und kostet nie extra), partner (kein Preis).
 */
export const PREISARTEN=Object.freeze(['eigen','rest','extra','inklusive','partner']);
/** Stark beanspruchtes Leder ist ein Richtwert nach Prüfung (Lars). */
const RICHTWERT_BEI_SITZE_STARK=Object.freeze(['lederpflege','lederfarbe']);
const PREIS={preisArt:'eigen',preisEur:null,preisQuelle:null,faktor:false,ab:false,richtwert:false};
const eigen=(preisEur,mehr={})=>({...PREIS,preisEur,...mehr});
const rest=(paket,mehr={})=>({...PREIS,preisArt:'rest',preisQuelle:paket,faktor:true,...mehr});
const extra=(key,mehr={})=>({...PREIS,preisArt:'extra',preisQuelle:key,...mehr});
/**
 * Regel des Ratgebers: Ziel passt (leer = jedes) und mindestens eine Angabe passt (leer = egal). Auf der Karte: „Empfohlen, weil …“.
 * Startwerte: Außen gewinnt die Stufe, die zum Zustand passt. Felgen-Demontage, Kunststoffpflege und Keramik wählt der Kunde selbst dazu.
 */
const wenn=(ziele,zustand,weil)=>({ziele:ziele?ziele.split(' '):[],zustand:zustand?zustand.split(' '):[],weil});
const inklusive=()=>({...PREIS,preisArt:'inklusive'});
const partner=()=>({...PREIS,preisArt:'partner'});
const baustein=(id,label,bereich,preis,mehr)=>({id,label,bereich,...preis,zustand:null,grundlage:false,braucht:[],enthaltenIn:[],ausschluss:[],gruppe:null,nurMaterial:[],
  regelPaket:null,pakete:[],empfehlungen:[],status:'bestaetigt',text:'',tipp:'',foto:null,...mehr,details:mehr.details.split('\n')});
const FELDER=Object.freeze(['id','label','bereich',...Object.keys(PREIS),'zustand','grundlage','braucht','enthaltenIn','ausschluss','gruppe','regelPaket','pakete','empfehlungen','status','text','tipp','details','foto']);
/** Fehlt in Freigaben von vor dem 23.12.2026, 21 Uhr. Fehlend heißt: bei jedem Sitzbezug. */
const FELDER_NEU=Object.freeze(['nurMaterial']);

function einfrieren(value){
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const key of Object.keys(value))einfrieren(value[key]);}
  return value;
}

/**
 * Eingebauter Stand. Lars hat alle Beträge am 23.12.2026, 21:15 Uhr, vorläufig freigegeben und passt sie im Panel an.
 * status vorschlag = Preis ohne Freigabe, etwa bei einem später ergänzten Baustein. Beträge für die Kompaktklasse, guter Zustand:
 * - Innenreinigung 89: „Innen stark einzeln 229 €“ minus Innen-Aufschlag stark 140. Intensiv +60, zusammen 149.
 * - Außen normal 39, Außen intensiv 89 (ersetzt normal), Politur 1 Gang +129, Lackkorrektur 2 Gänge +249: Vorschläge von Lars, 20:55 Uhr.
 * - Sprühversiegelung 39: Vorschlag, hergeleitet aus Classic 169 − 89 − 39 = 41, auf 9 gerundet. Polymer einzeln 69: 39 + bisheriger Aufpreis 30.
 * - Keramik bis zu 1 Jahr 649 (Vorschlag) und bis zu 4 Jahre 899 (bisheriger Paketpreis): Gesamtpreis mit Außen intensiv und 2-Stufen-Politur.
 *   Bei beiden ist die normale Innenreinigung dabei (Lars, 24.12.2026, 0:13 Uhr). Intensiv, Kunststoff- und Leder-Pflege, Leder-Farbe und Tierhaare extra.
 *   Schlechter Lack ist der Zustands-Aufschlag: mittel 75, stark 150 mit 3 Stufen als Richtwert.
 * - Leasing = Rest von Leasingrückgabe: 349 − 89 − 89 = 171.
 * - Dachhimmel: Standard steckt in der Innenreinigung, Flecken 39 und stark ab 79 sind Vorschläge von Lars (Preismodell).
 * - Leder-Pflege ab 149, Leder-Farbauffrischung ab 99 (Vorschlag), Kunststoffpflege innen 39 (Vorschlag), alles von Lars.
 * - Kunststoff außen 39: Vorschlag, gleich wie innen. Von Lars kam dafür kein Betrag.
 * - Motorraum 99, Scheiben 99, Leder-Reparatur 139, Textil-Reparatur 119: bestehende Ab-Preise der Webseite.
 */
export const BAUSTEINE=einfrieren([
  baustein('innenreinigung','Innenreinigung','innen',eigen(89,{faktor:true}),{zustand:'innen',grundlage:true,enthaltenIn:['keramik_1','keramik'],pakete:['classic','signature','ceramic','leasing'],
    empfehlungen:[wenn('','innen:mittel innen:stark sitze:mittel sitze:stark','dein Innenraum sichtbar verschmutzt ist'),
      wenn('','','ein sauberer Innenraum die Grundlage ist')],
    text:'Wir saugen, entstauben und reinigen deinen Innenraum passend zum Material.',tipp:'Nimm lose Sachen vorher heraus.',
    details:'Sitze, Teppiche und Fußräume saugen\nArmaturen und Verkleidungen reinigen\nDachhimmel Standard inklusive\nLeder-Reinigung nach Größe inklusive, wenn du Ledersitze hast\nScheiben innen reinigen'}),
  baustein('innen_intensiv','Innenraum intensiv reinigen','innen',eigen(60,{faktor:true}),{braucht:['innenreinigung'],pakete:['signature'],
    empfehlungen:[wenn('','sitzart:stoff_mittel sitzart:stoff_stark','deine Stoffsitze Flecken haben'),
      wenn('wie_neu','','dein Innenraum wieder wie neu wirken soll'),
      wenn('verkauf','','du das Auto verkaufen möchtest')],status:'bestaetigt',
    text:'Tiefenreinigung von Teppichen, Stoffsitzen und Textilien.',tipp:'Lohnt sich, wenn der Schmutz schon im Gewebe sitzt.',
    details:'Textilien nass reinigen\nFlecken behandeln, soweit das Material es zulässt\nLederflächen gehören zur Leder-Reinigung und werden nie doppelt berechnet'}),
  baustein('kunststoffpflege','Kunststoffpflege mit Farbauffrischung','innen',eigen(39,{faktor:true}),{braucht:['innenreinigung'],status:'bestaetigt',
    text:'Pflege für Armaturen und Verkleidungen, dazu frischen wir die Farbe auf.',tipp:'Sinnvoll, wenn Kunststoffe matt oder ausgeblichen wirken.',
    details:'Kunststoffe gründlich reinigen\nFarbe auffrischen, soweit das Material es zulässt\nPflege auftragen'}),
  baustein('tierhaare','Tierhaare entfernen','innen',extra('tierhaare',{faktor:true}),{grundlage:true,braucht:['innenreinigung'],empfehlungen:[wenn('','tierhaare:leicht tierhaare:mittel tierhaare:stark','du Tierhaare angegeben hast')],
    text:'Wir lösen Tierhaare aus Polstern, Teppichen und Kofferraum.',tipp:'Der Preis richtet sich nach der Menge der Haare.',
    details:'Feste Haare lösen und absaugen\nKofferraum und Fußräume inklusive'}),
  baustein('geruch','Geruch entfernen','innen',extra('geruch',{faktor:true}),{grundlage:true,braucht:['innenreinigung'],empfehlungen:[wenn('','geruch:deutlich geruch:stark','der Geruch nach dem Lüften bleibt')],
    text:'Wir suchen die Ursache und behandeln den Geruch, bei Bedarf mit Ozon.',tipp:'Erst reinigen, dann behandeln: Ozon ersetzt keine Reinigung.',
    details:'Ursache des Geruchs prüfen\nBetroffene Materialien reinigen\nOzonbehandlung, wenn sie sinnvoll ist'}),
  baustein('dachhimmel','Dachhimmel reinigen','innen',extra('dachhimmel',{faktor:true}),{empfehlungen:[wenn('','dachhimmel:flecken dachhimmel:stark','dein Dachhimmel mehr als die normale Reinigung braucht')],status:'bestaetigt',
    text:'Dachhimmel Standard ist in der Innenreinigung dabei. Flecken und starker Schmutz kosten einen Aufschlag.',tipp:'Zusammen mit Alcantara zählt nur der höhere Betrag.',
    details:'Material vorher prüfen\nFlächen schonend reinigen'}),
  baustein('lederreinigung','Leder-Reinigung nach Größe','innen',inklusive(),{braucht:['innenreinigung'],nurMaterial:['leder'],pakete:['ceramic'],empfehlungen:[wenn('','material:leder','deine Sitze aus Leder sind')],
    text:'In der Innenreinigung enthalten. Der Preis richtet sich nach Fahrzeuggröße und Zustand der Sitze.',tipp:'Die Leder-Pflege ist ein eigener Schritt nach der Reinigung.',
    details:'Lederflächen schonend reinigen\nNähte und Falten mitreinigen'}),
  baustein('lederpflege','Leder-Pflege','innen',extra('lederpflege',{faktor:true,ab:true}),{braucht:['lederreinigung'],nurMaterial:['leder'],
    empfehlungen:[wenn('','sitzart:leder_stark','dein Leder stark beansprucht ist'),wenn('','sitzart:leder_mittel','dein Leder Gebrauchsspuren zeigt')],
    text:'Pflege und Imprägnierung nach der Leder-Reinigung, separat wählbar.',tipp:'Die Leder-Reinigung davor ist in der Innenreinigung enthalten.',
    details:'Pflege auf das gereinigte Leder auftragen\nLeder imprägnieren\nStark beanspruchtes Leder prüfen wir vorher am Auto'}),
  baustein('lederfarbe','Leder-Farbauffrischung','innen',eigen(99,{faktor:true,ab:true}),{braucht:['lederreinigung'],nurMaterial:['leder'],status:'bestaetigt',
    empfehlungen:[wenn('wie_neu verkauf','sitzart:leder_stark','die Farbe bei starker Abnutzung oft nachlässt')],
    text:'Wir frischen die vorhandene Farbe der Sitzflächen auf. Wie weit das gelingt, hängt vom Zustand ab.',tipp:'Schick uns ein Foto der Sitze. Größere Flächen prüfen wir vorher.',
    details:'Gereinigtes Leder vorbereiten\nVorhandene Farbe der Sitzflächen auffrischen, keine neue Farbe\nGrößere Flächen und starke Abnutzung nach Prüfung und Foto'}),
  baustein('alcantara','Alcantara reinigen','innen',extra('alcantara',{faktor:true}),{empfehlungen:[wenn('','sitzart:alcantara_mittel sitzart:alcantara_stark','deine Alcantara-Sitze Flecken haben'),wenn('wie_neu','material:alcantara','deine Sitze aus Alcantara sind')],
    text:'Faserschonende Reinigung von Sitzen, Lenkrad und Dachhimmel aus Alcantara.',tipp:'Zusammen mit dem Dachhimmel zählt nur der höhere Betrag.',
    details:'Fasern schonend reinigen\nOberfläche wieder aufrichten'}),
  baustein('aussenwaesche','Außen normal','aussen',eigen(39,{faktor:true}),{zustand:'aussen',grundlage:true,enthaltenIn:['aussen_intensiv'],gruppe:'aussen',pakete:['classic'],status:'bestaetigt',
    empfehlungen:[wenn('','','dein Auto außen eine gründliche Wäsche bekommt')],
    text:'Handwäsche mit Felgen, Reifen, Scheiben und Türeinstiegen.',tipp:'Bei Teer, Harz oder Flugrost ist „Außen intensiv“ die bessere Stufe.',
    details:'Vorwäsche\nHandwäsche\nFelgen und Reifen reinigen\nScheiben außen reinigen\nTüreinstiege reinigen\nSchonend trocknen'}),
  baustein('aussen_intensiv','Außen intensiv','aussen',eigen(89,{faktor:true}),{zustand:'aussen',grundlage:true,enthaltenIn:['keramik_1','keramik'],gruppe:'aussen',pakete:['signature','ceramic','leasing'],status:'bestaetigt',
    empfehlungen:[wenn('','aussen:mittel aussen:stark felgen:mittel felgen:stark','Schmutz oder Bremsstaub fest sitzt'),
      wenn('wie_neu lackglanz verkauf leasing','','eine normale Wäsche nicht alle Ablagerungen löst')],
    text:'Alles aus „Außen normal“, dazu lösen wir Insekten, Teer und Flugrost.',tipp:'Die Grundlage für jede Politur. Die normale Wäsche ist enthalten.',
    details:'Alles aus „Außen normal“\nInsekten, Teer und Flugrost chemisch lösen\nLack mit Reinigungsknete glätten\nFelgen intensiv reinigen\nTürfalze reinigen\nKunststoffe außen pflegen'}),
  baustein('felgen_ceramic','Felgen abnehmen und tief reinigen','aussen',extra('felgen_ceramic',{faktor:true}),{
    text:'Wir nehmen die Felgen ab und reinigen sie innen und außen.',tipp:'Nur als Extra: Die Felgenreinigung am Auto ist in jeder Außenstufe dabei.',
    details:'Räder abnehmen\nFelgen innen und außen tief reinigen'}),
  baustein('kunststoff_aussen','Kunststoff außen auffrischen','aussen',eigen(39,{faktor:true}),{status:'bestaetigt',
    text:'Farbauffrischung für ausgeblichene Kunststoffteile außen.',tipp:'Die normale Kunststoffpflege steckt schon in „Außen intensiv“.',
    details:'Kunststoffe reinigen\nFarbe auffrischen, soweit das Material es zulässt'}),
  baustein('politur_einstufig','Politur 1 Gang mit Versiegelung','lack',eigen(129,{faktor:true}),{zustand:'lack',braucht:['aussen_intensiv'],enthaltenIn:['keramik_1','keramik'],gruppe:'politur',pakete:['signature'],status:'bestaetigt',
    empfehlungen:[wenn('wie_neu lackglanz','lack:mittel','dein Lack Kratzer oder Waschspuren zeigt'),wenn('schutz','lack:mittel','feine Kratzer vor dem Schutz aus dem Lack sollten'),
      wenn('wie_neu lackglanz','','du mehr Glanz möchtest')],
    text:'Ein Poliergang gegen leichte Waschspuren. Wachs oder Polymer ist danach dabei.',tipp:'Reicht oft bei feinen Waschspuren.',
    details:'Empfindliche Teile abkleben\nLackdicke messen\nLack in einem Gang polieren\nMit Wachs oder Polymer versiegeln'}),
  baustein('politur_mehrstufig','Lackkorrektur 2 Gänge mit Versiegelung','lack',eigen(249,{faktor:true}),{zustand:'lack',braucht:['aussen_intensiv'],enthaltenIn:['keramik_1','keramik'],gruppe:'politur',status:'bestaetigt',
    empfehlungen:[wenn('wie_neu lackglanz schutz','lack:stark','ein Poliergang bei deinem Lack nicht reicht')],
    text:'Erst die Korrektur, dann das Hochglanz-Finish. Die Versiegelung ist dabei.',tipp:'Wie weit die Korrektur geht, zeigt die Prüfung am Auto.',
    details:'Empfindliche Teile abkleben\nLackdicke messen\nKratzer und Hologramme auspolieren, soweit der Lack es zulässt\nHochglanz-Finish\nMit Wachs oder Polymer versiegeln'}),
  baustein('spruehversiegelung','Sprühversiegelung','schutz',eigen(39,{faktor:true}),{braucht:['aussenwaesche'],enthaltenIn:['politur_einstufig','politur_mehrstufig'],gruppe:'schutz',pakete:['classic'],status:'bestaetigt',
    empfehlungen:[wenn('alltag verkauf','','der Lack nach der Wäsche einen Grundschutz bekommt')],
    text:'Einfacher Schutz und Glanz nach der Wäsche.',tipp:'Nach jeder Politur ist eine Versiegelung schon enthalten.',details:'Versiegelung aufsprühen\nGleichmäßig verteilen und nachwischen'}),
  baustein('polymer','Polymer-Versiegelung','schutz',eigen(69,{faktor:true}),{braucht:['aussenwaesche'],enthaltenIn:['politur_einstufig','politur_mehrstufig'],gruppe:'schutz',status:'bestaetigt',
    empfehlungen:[wenn('schutz','','du deinen Lack schützen möchtest')],
    text:'Polymer-Schutz statt Sprühversiegelung.',tipp:'Nach jeder Politur ist eine Versiegelung schon enthalten.',details:'Lack vorbereiten\nPolymer-Schutz auftragen'}),
  baustein('keramik_1','Keramik bis zu 1 Jahr','schutz',eigen(649,{faktor:true,ab:true}),{zustand:'lack',braucht:['innenreinigung','aussen_intensiv'],gruppe:'schutz',regelPaket:'ceramic',status:'bestaetigt',
    text:'Keramik, 2-Stufen-Politur immer inklusive. Standzeit bis zu 1 Jahr, je nach Pflege. Keine Garantie.',tipp:'Pflege: von Hand waschen und Vogelkot schnell entfernen.',
    details:'Außenreinigung\nFlugrost, Teer und Harz entfernen\nLackdicke messen\n2-Stufen-Politur, bei sehr schlechtem Lack 3 Stufen\nLack entfetten\nKeramik auftragen\nInnenreinigung mit Dachhimmel Standard'}),
  baustein('keramik','Keramik 3–4 Jahre','schutz',eigen(899,{faktor:true,ab:true}),{zustand:'lack',braucht:['innenreinigung','aussen_intensiv'],gruppe:'schutz',regelPaket:'ceramic',pakete:['ceramic'],status:'bestaetigt',
    text:'Keramik, 2-Stufen-Politur immer inklusive. Standzeit bis zu 4 Jahre, je nach Pflege. Keine Garantie.',tipp:'Pflege: von Hand waschen und Vogelkot schnell entfernen.',
    details:'Außenreinigung\nFlugrost, Teer und Harz entfernen\nLackdicke messen\n2-Stufen-Politur, bei sehr schlechtem Lack 3 Stufen\nLack entfetten\nKeramik auftragen\nGlas und Felgen versiegeln\nInnenreinigung mit Dachhimmel Standard'}),
  baustein('glas','Scheiben versiegeln','schutz',eigen(99,{faktor:true,ab:true}),{enthaltenIn:['keramik'],
    text:'Versiegelung von Front- und Seitenscheiben. Regen perlt besser ab.',tipp:'Bei der Keramik 3–4 Jahre ist die Glasversiegelung schon enthalten.',
    details:'Scheiben gründlich reinigen\nVersiegelung auftragen'}),
  baustein('motorraum','Motorraum reinigen','extra',eigen(99,{faktor:true,ab:true}),{
    text:'Schonende Reinigung des Motorraums mit anschließender Kunststoffpflege.',tipp:'Wir sehen uns den Motorraum vorher an.',
    details:'Empfindliche Teile schützen\nMotorraum schonend reinigen\nKunststoffe pflegen'}),
  baustein('leasing','Leasingrückgabe vorbereiten','extra',rest('leasing',{ab:true}),{braucht:['innenreinigung','aussen_intensiv'],pakete:['leasing'],empfehlungen:[wenn('leasing','','du das Auto zurückgibst')],
    text:'Wir prüfen dein Auto vor der Rückgabe und sagen dir, was sich lohnt.',tipp:'Frag früh vor dem Rückgabetermin an.',
    details:'Auto vor der Rückgabe prüfen\nMängel gemeinsam durchgehen\nNur sinnvolle Arbeiten auswählen\nAuch nach der Aufbereitung kann eine Nachzahlung anfallen'}),
  baustein('lederreparatur','Leder reparieren','reparatur',eigen(139,{ab:true,richtwert:true}),{
    text:'Risse, Löcher und Abschürfungen im Leder.',tipp:'Schick uns nach der Anfrage ein Foto der Stelle.',details:'Schaden prüfen\nVorgehen und Preis mit dir abstimmen'}),
  baustein('textilreparatur','Textil reparieren','reparatur',eigen(119,{ab:true,richtwert:true}),{
    text:'Brandlöcher und kleine Schäden in Stoff und Teppich.',tipp:'Schick uns nach der Anfrage ein Foto der Stelle.',details:'Schaden prüfen\nVorgehen und Preis mit dir abstimmen'}),
  baustein('dellen','Dellen entfernen','partner',partner(),{text:'Macht unser Partnerbetrieb. Den Preis bekommst du nach der Prüfung.',tipp:'Fotos der Delle helfen bei der Einschätzung.',details:'Ausführung durch einen Meisterbetrieb\nEigener Preis, nicht in der Summe'}),
  baustein('folierung','Autofolierung','partner',partner(),{text:'Macht unser Partnerbetrieb. Den Preis bekommst du nach der Prüfung.',tipp:'Sag uns, welche Flächen du folieren möchtest.',details:'Ausführung durch einen Meisterbetrieb\nEigener Preis, nicht in der Summe'}),
  baustein('lackierung','Lackierarbeiten','partner',partner(),{text:'Macht unser Partnerbetrieb. Den Preis bekommst du nach der Prüfung.',tipp:'Sinnvoll, wenn eine Politur den Schaden nicht mehr behebt.',details:'Ausführung durch einen Meisterbetrieb\nEigener Preis, nicht in der Summe'}),
  baustein('scheinwerfer','Scheinwerfer prüfen','partner',partner(),{text:'Nur nach Prüfung, über unseren Meisterpartner. Den Preis bekommst du nach der Prüfung.',tipp:'Schick uns ein Foto der Scheinwerfer.',details:'Scheinwerfer prüfen\nAustausch über den Meisterpartner, wenn nötig\nEigener Preis, nicht in der Summe'}),
  baustein('smart-repair','Smart Repair','partner',partner(),{text:'Macht unser Partnerbetrieb. Den Preis bekommst du nach der Prüfung.',tipp:'Für kleine Schäden an einer Stelle.',details:'Ausführung durch einen Meisterbetrieb\nEigener Preis, nicht in der Summe'})
]);

function need(ok,message){if(!ok)throw new Error(message);}
const isObject=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const euro=value=>Number.isInteger(value)&&value>=0&&value<=MAX_AMOUNT_EUR;
const nurFelder=(object,keys,name)=>{for(const key of Object.keys(object))need(keys.includes(key),name+': unbekanntes Feld „'+key+'“.');for(const key of keys)need(Object.hasOwn(object,key),name+': Feld „'+key+'“ fehlt.');};
const auswahlAus=(list,known,name)=>{need(Array.isArray(list)&&list.every(item=>known.includes(item))&&new Set(list).size===list.length,name+': unbekannter oder doppelter Verweis.');};

/**
 * Eigene Preise in ganzen Euro für die Kompaktklasse, Reste schon ausgerechnet. Extras und Partner fehlen hier.
 * @param {any} model @param {any} liste @returns {Map<string,{eur:number,faktor:boolean,ab:boolean,richtwert:boolean}>}
 */
export function bausteinPreise(model=PRICE_MODEL_V10,liste=BAUSTEINE){
  /** @type {Map<string,{eur:number,faktor:boolean,ab:boolean,richtwert:boolean}>} */ const preise=new Map();
  const offen=new Set();
  const preisVon=(/** @type {any} */item)=>{
    const bekannt=preise.get(item.id);
    if(bekannt)return bekannt;
    const {ab,richtwert,preisQuelle:paket}=item;
    if(item.preisArt==='eigen'){const wert={eur:item.preisEur,faktor:item.faktor,ab,richtwert};preise.set(item.id,wert);return wert;}
    need(!offen.has(item.id),'Baustein „'+item.label+'“: Zwei Rest-Preise hängen voneinander ab.');offen.add(item.id);
    const teile=liste.filter((/** @type {any} */other)=>other.pakete.includes(paket)),dabei=teile.map((/** @type {any} */other)=>other.id);
    let eur=model.packages[paket].basePriceEur;
    for(const other of teile){
      if(other.id===item.id||other.enthaltenIn.some((/** @type {string} */id)=>dabei.includes(id)))continue;
      const teil=other.preisArt==='extra'?null:preisVon(other);
      need(teil&&teil.faktor,'Voreinstellung „'+model.packages[paket].label+'“: „'+other.label+'“ braucht einen Preis mit Größenfaktor, sonst stimmt der Paketpreis nicht für jede Klasse.');
      eur-=/** @type {any} */(teil).eur;
    }
    need(eur>0,'Baustein „'+item.label+'“: Für das Paket „'+model.packages[paket].label+'“ bleibt kein Betrag übrig. Bitte Paketpreis oder Bausteine anpassen.');
    offen.delete(item.id);
    const wert={eur,faktor:true,ab,richtwert};preise.set(item.id,wert);return wert;
  };
  for(const item of liste)if(['eigen','rest'].includes(item.preisArt))preisVon(item);
  return preise;
}

/**
 * Prüft eine Liste vollständig gegen das Preismodell und gibt sie unverändert zurück. Ein Tippfehler wirkt nie still.
 * @param {any} liste @param {any} [model]
 */
export function pruefeBausteine(liste,model=PRICE_MODEL_V10){
  need(Array.isArray(liste)&&liste.length>0,'Bausteine: Liste fehlt oder ist leer.');
  const ids=liste.map(item=>item?.id);
  need(new Set(ids).size===ids.length,'Bausteine: Kennung doppelt.');
  for(const id of PFLICHT)need(ids.includes(id),'Der Baustein „'+id+'“ darf nicht fehlen, weil eine Pflichtfrage daran hängt.');
  for(const item of liste){
    const name='Baustein „'+(item?.label||item?.id)+'“';
    need(isObject(item)&&KENNUNG.test(item.id),name+': Kennung ungültig.');
    nurFelder(item,[...FELDER,...FELDER_NEU.filter(key=>Object.hasOwn(item,key))],name);
    for(const key of /** @type {const} */(['label','text','tipp'])){const [min,max]=TEXT_LAENGEN[key];need(typeof item[key]==='string'&&item[key].trim().length>=min&&item[key].length<=max,name+', '+key+': '+min+' bis '+max+' Zeichen.');}
    need(Array.isArray(item.details)&&item.details.length<=TEXT_LAENGEN.detailZeilen&&item.details.every((/** @type {any} */line)=>typeof line==='string'&&line.trim().length>0&&line.length<=TEXT_LAENGEN.detail[1]),name+', Details: höchstens '+TEXT_LAENGEN.detailZeilen+' Zeilen mit je '+TEXT_LAENGEN.detail[1]+' Zeichen.');
    need(BEREICH_KEYS.includes(item.bereich),name+': unbekannter Bereich.');
    need(PREISARTEN.includes(item.preisArt),name+': unbekannte Preisart.');
    for(const key of ['faktor','ab','richtwert','grundlage'])need(typeof item[key]==='boolean',name+' '+key+': nur ja oder nein.');
    if(item.preisArt==='eigen')need(euro(item.preisEur)&&item.preisEur>0,name+': Preis nur in ganzen Euro ab 1.');
    else need(item.preisEur===null,name+': Bei dieser Preisart steht kein eigener Preis.');
    if(item.preisArt==='rest')need(item.faktor&&PAKETE.includes(item.preisQuelle)&&Object.hasOwn(model.packages,item.preisQuelle)&&Array.isArray(item.pakete)&&item.pakete.includes(item.preisQuelle),name+': Der Rest-Preis braucht ein Paket, in dem der Baustein steckt.');
    else if(item.preisArt==='extra')need(typeof item.preisQuelle==='string'&&Object.hasOwn(model.extras,item.preisQuelle)&&!item.richtwert,name+': Den Preis „'+item.preisQuelle+'“ gibt es im Preismodell nicht, oder Angaben dazu stehen doppelt.');
    else need(item.preisQuelle===null,name+': Bei dieser Preisart gibt es keine Preisquelle.');
    need(item.preisArt!=='inklusive'||(!item.faktor&&!item.ab&&!item.richtwert&&item.zustand===null&&Array.isArray(item.braucht)&&item.braucht.length>0&&item.bereich!=='reparatur'),name+': „Inklusive“ braucht einen Baustein, in dem er steckt, und nennt keinen eigenen Preis.');
    need((item.preisArt==='partner')===(item.bereich==='partner'),name+': Partnerleistungen haben nie einen eigenen Preis und stehen immer im Bereich Partner.');
    need(item.bereich!=='reparatur'||item.richtwert,name+': Reparaturen sind immer ein Richtwert nach Prüfung.');
    need(item.bereich!=='reparatur'||item.preisArt==='eigen',name+': Reparaturen brauchen einen eigenen Ab-Preis.');
    need(item.zustand===null||(ZUSTAND.includes(item.zustand)&&['eigen','rest'].includes(item.preisArt)),name+': Zustand ungültig.');
    need(STATUS.includes(item.status),name+': Status ist bestätigt oder Vorschlag.');
    for(const key of ['braucht','enthaltenIn','ausschluss']){auswahlAus(item[key],ids,name+' '+key);need(!item[key].includes(item.id),name+': verweist auf sich selbst.');}
    need(item.gruppe===null||KENNUNG.test(item.gruppe),name+': Gruppe ungültig.');
    auswahlAus(item.nurMaterial??[],ANGABEN.material,name+', nur bei diesem Sitzbezug');
    need(item.regelPaket===null||Object.hasOwn(model.packages,item.regelPaket),name+': unbekanntes Paket.');
    auswahlAus(item.pakete,PAKETE,name+' Voreinstellung');
    need(Array.isArray(item.empfehlungen)&&item.empfehlungen.length<=TEXT_LAENGEN.empfehlungen,name+': höchstens '+TEXT_LAENGEN.empfehlungen+' Empfehlungen.');
    for(const regel of item.empfehlungen){
      need(isObject(regel),name+': Empfehlung ungültig.');nurFelder(regel,['ziele','zustand','weil'],name+', Empfehlung');
      auswahlAus(regel.ziele,ZIEL_KEYS,name+', Empfehlung, Ziele');auswahlAus(regel.zustand,ANGABEN_KEYS,name+', Empfehlung, Zustand');
      const [min,max]=TEXT_LAENGEN.weil;
      need(typeof regel.weil==='string'&&regel.weil.trim().length>=min&&regel.weil.length<=max&&!/[.!?]\s*$/.test(regel.weil),name+', Begründung: '+min+' bis '+max+' Zeichen, ohne Punkt am Ende. Auf der Karte steht „Empfohlen, weil …“ davor.');
    }
    need(item.empfehlungen.length===0||!['reparatur','partner'].includes(item.bereich),name+': Reparaturen und Partnerleistungen empfiehlt der Ratgeber nicht von selbst.');
    need(item.foto===null||isObject(item.foto),name+': Foto ungültig.');
  }
  const byId=new Map(liste.map(item=>[item.id,item]));
  const zirkel=(/** @type {string} */id,/** @type {string[]} */pfad)=>{need(!pfad.includes(id),'Bausteine: „braucht“ dreht sich im Kreis ('+[...pfad,id].join(', ')+').');for(const next of byId.get(id).braucht)zirkel(next,[...pfad,id]);};
  for(const id of ids)zirkel(id,[]);
  const extras=liste.filter(item=>item.preisArt==='extra').map(item=>item.preisQuelle);
  need(new Set(extras).size===extras.length,'Bausteine: Ein Preis aus dem Preismodell hängt an zwei Bausteinen.');
  for(const paket of PAKETE){
    const teile=liste.filter(item=>item.pakete.includes(paket)),dabei=new Set(teile.map(item=>item.id));
    for(const item of teile){
      for(const id of item.braucht)need(erfuellt(byId.get(id),byId,dabei),'Voreinstellung '+paket+': „'+item.label+'“ braucht „'+byId.get(id).label+'“.');
      for(const id of item.ausschluss)need(!dabei.has(id),'Voreinstellung '+paket+': „'+item.label+'“ und „'+byId.get(id).label+'“ gehen nicht zusammen.');
      need(!mitStufen(item,model)&&item.preisArt!=='partner'&&item.bereich!=='reparatur','Voreinstellung '+paket+': „'+item.label+'“ hängt vom Zustand oder einer Prüfung ab.');
      need(!item.gruppe||teile.filter(other=>other.gruppe===item.gruppe).length===1,'Voreinstellung '+paket+': zwei Bausteine derselben Gruppe.');
    }
  }
  bausteinPreise(model,liste);
  return liste;
}

/** Passt der Baustein zum Sitzbezug? Ohne Angabe: ja. @param {any} item @param {string|null|undefined} material */
export const passtZumMaterial=(item,material)=>!material||!item.nurMaterial?.length||item.nurMaterial.includes(material);
/** @param {string|null|undefined} material */
const materialPruefen=material=>need(!material||ANGABEN.material.includes(material),'Unbekannter Sitzbezug „'+material+'“.');

/**
 * Ist „braucht“ erfüllt? Ja, wenn der Baustein gewählt ist oder aus derselben Gruppe eine Stufe, in der er enthalten ist:
 * „Außen intensiv“ ersetzt „Außen normal“, umgekehrt nicht. @param {any} item gebrauchter Baustein @param {any} byId @param {Set<string>} dabei
 */
const erfuellt=(item,byId,dabei)=>dabei.has(item.id)||Boolean(item.gruppe)&&item.enthaltenIn.some((/** @type {string} */id)=>dabei.has(id)&&byId.get(id)?.gruppe===item.gruppe);

/**
 * Auswahl in Ordnung bringen: „dazu“ wählt einen Baustein (nimmt Grundlagen mit, tauscht in seiner Gruppe), „ohne“ wählt ihn ab
 * (samt allem, was ihn braucht). material: Was nicht zum Sitzbezug passt, fällt weg. Zuletzt gewählt gewinnt, die Reihenfolge ist fest. Mehrfach angewendet bleibt das Ergebnis gleich.
 * @param {readonly string[]} auswahl @param {{dazu?:string,ohne?:string,material?:string|null}} [aenderung] @param {any} [liste] @returns {string[]}
 */
export function ergaenze(auswahl,{dazu,ohne,material}={},liste=BAUSTEINE){
  materialPruefen(material);
  const byId=new Map(liste.map((/** @type {any} */item)=>[item.id,item]));
  const holen=(/** @type {string} */id)=>{const item=byId.get(id);need(item,'Unbekannter Baustein „'+id+'“.');return item;};
  /** @type {Set<string>} */ const next=new Set();
  const haengtAn=(/** @type {any} */other,/** @type {string} */weg)=>other.braucht.some((/** @type {string} */id)=>(id===weg||holen(id).enthaltenIn.includes(weg))&&!erfuellt(holen(id),byId,next));
  const entfernen=(/** @type {string} */weg)=>{
    if(!next.delete(weg))return;
    for(const other of liste)if(next.has(other.id)&&haengtAn(other,weg))entfernen(other.id);
  };
  const waehlen=(/** @type {string} */id)=>{
    const item=holen(id);
    if(next.has(id))return;
    // Erst dazu, dann tauschen: Was nur „Außen normal“ braucht, bleibt beim Wechsel auf „Außen intensiv“ gewählt.
    next.add(id);
    for(const other of liste)if(other.id!==id&&next.has(other.id)&&((item.gruppe&&other.gruppe===item.gruppe)||item.ausschluss.includes(other.id)||other.ausschluss.includes(id)))entfernen(other.id);
    for(const noetig of item.braucht)if(!erfuellt(holen(noetig),byId,next))waehlen(noetig);
  };
  auswahl.forEach(waehlen);
  if(dazu!==undefined)waehlen(dazu);
  if(ohne!==undefined){holen(ohne);entfernen(ohne);}
  for(const item of liste)if(!passtZumMaterial(item,material))entfernen(item.id);
  return liste.map((/** @type {any} */item)=>item.id).filter((/** @type {string} */id)=>next.has(id));
}

/** Hängt der Preis des Bausteins an einer Zustandsstufe (Tierhaare, Geruch, Dachhimmel)? @param {any} item @param {any} model */
const mitStufen=(item,model)=>item.preisArt==='extra'&&Boolean(model.extras[item.preisQuelle]?.stages);

/**
 * Voreinstellung eines Pakets übernehmen. Was am Zustand hängt (Tierhaare, Geruch, Dachhimmel), bleibt wie vom Kunden gewählt.
 * @param {string} paket @param {readonly string[]} [auswahl] @param {any} [model] @param {any} [liste] @returns {string[]}
 */
export function voreinstellung(paket,auswahl=[],model=PRICE_MODEL_V10,liste=BAUSTEINE){
  need(PAKETE.includes(paket),'Unbekannte Voreinstellung.');
  return liste.filter((/** @type {any} */item)=>item.pakete.includes(paket)||(auswahl.includes(item.id)&&mitStufen(item,model))).map((/** @type {any} */item)=>item.id);
}

/** Voreinstellungen des eingebauten Stands. Für eine Fassung aus dem Panel: voreinstellung(paket, auswahl, model, liste). */
export const VOREINSTELLUNGEN=Object.freeze(Object.fromEntries(PAKETE.map(paket=>[paket,Object.freeze(voreinstellung(paket))])));

/**
 * Ratgeber: Empfehlungen aus Zustand und Ziel, mit Begründung. Das Ergebnis ist eine gültige Auswahl für rechne(), Grundlagen sind dabei.
 * Je Baustein gilt die erste passende Regel. Passen zwei Bausteine derselben Gruppe, gewinnt der spätere in der Liste (die gründlichere Arbeit).
 * Der Kunde kann danach alles ab- und dazuwählen (ergaenze).
 * @param {{ziele:readonly string[],zustand?:Record<string,string|null|undefined>}} angaben @param {any} [liste] @returns {{id:string,weil:string}[]}
 */
export function empfehle({ziele,zustand={}},liste=BAUSTEINE){
  auswahlAus(ziele,ZIEL_KEYS,'Ziele');
  const angaben=new Set();
  for(const [key,stufe] of Object.entries(zustand)){
    if(stufe===undefined||stufe===null||stufe==='')continue;
    need(ANGABEN_KEYS.includes(key+':'+stufe),'Unbekannte Angabe „'+key+': '+stufe+'“.');
    angaben.add(key+':'+stufe);
  }
  const sitzart=zustand.material+'_'+zustand.sitze;
  if(SITZART.includes(sitzart))angaben.add('sitzart:'+sitzart);
  const passt=(/** @type {any} */regel)=>(regel.ziele.length===0||regel.ziele.some((/** @type {string} */ziel)=>ziele.includes(ziel)))&&(regel.zustand.length===0||regel.zustand.some((/** @type {string} */key)=>angaben.has(key)));
  /** @type {Map<string,string>} */ const gruende=new Map();
  for(const item of liste){const regel=passtZumMaterial(item,zustand.material)?item.empfehlungen.find(passt):null;if(regel)gruende.set(item.id,regel.weil);}
  /** @type {string[]} */ let auswahl=[];
  for(const id of gruende.keys())auswahl=ergaenze(auswahl,{dazu:id},liste);
  return auswahl.map(id=>{
    const fuer=liste.find((/** @type {any} */item)=>auswahl.includes(item.id)&&item.braucht.includes(id));
    return {id,weil:gruende.get(id)??'es die Grundlage für „'+(fuer?.label??'')+'“ ist'};
  });
}

const rang=stufe=>STUFEN.indexOf(stufe);
const hoeher=(a,b)=>rang(b)>rang(a)?b:a;
function stufeVon(value,name){
  if(value===undefined||value===null||value==='')return 'leicht';
  need(STUFEN.includes(value),'Unbekannte Stufe „'+value+'“ bei '+name+'.');
  return value;
}
/** Stufe eines Extras. Gewählt, aber im Zustand nicht angegeben: die günstigste bezahlte Stufe. */
function extraStufe(quelle,value,label){
  if(value){need(typeof value==='string'&&Object.hasOwn(quelle.stages,value),'„'+label+'“: unbekannte Stufe „'+value+'“.');return value;}
  const bezahlt=Object.entries(quelle.stages).filter(([,eur])=>eur>0).sort((a,b)=>a[1]-b[1]);
  return (bezahlt[0]??Object.entries(quelle.stages)[0])[0];
}
export const HINWEISE=Object.freeze({
  pruefung:'Kein Online-Preis – Preis nach persönlicher Prüfung des Fahrzeugs.',
  richtwert:'Richtwert – verbindlicher Preis nach Prüfung des Fahrzeugs.',
  hoechstbetrag:'Höchstbetrag – derselbe Arbeitsgang an derselben Fläche wird nur einmal berechnet.',
  ab:'Ab-Preis – genauer Betrag nach Prüfung.',
  reparatur:'Reparaturen sind nicht in der Summe. Den Preis nennen wir nach der Prüfung.',
  partner:'Partnerleistungen haben einen eigenen Preis und sind nicht in der Summe.'
});

/**
 * Rechnet Zustand und Bausteine. Zeiten gibt es hier bewusst nicht.
 * lack: leicht, mittel, stark oder unsicher (ohne Aufschlag, dafür Richtwert). Die höhere Stufe aus Innenraum und Sitzen sowie aus
 * Außen und Felgen zählt nur einmal. Ein Zustand zählt nur, wenn ein Baustein daran hängt, auch wenn der Baustein selbst enthalten ist. tierhaare, geruch, dachhimmel: Stufe wie im
 * Preismodell oder leer.
 * material: Sitzbezug. Bausteine, die nicht dazu passen, zählen nicht (nurMaterial).
 * Beträge der Zeilen sind ganze Euro für dieses Auto. grundpreis.eur + alle Bausteine + rundungEur = totalEur, immer genau.
 * pruefung: Reparaturen, gewählt, aber nie in der Summe. offen: Zeilen in der Summe, die wir erst am Auto festlegen (Richtwert oder „ab“).
 * paketKey: nur für den internen Preisabgleich, nie anzeigen. Paket, dessen Bausteine vollständig in der Auswahl stecken, sonst null.
 * status „leer“: nichts gewählt, was einen Preis hat.
 * @param {{fahrzeug:string,innen?:string,sitze?:string,aussen?:string,felgen?:string,lack?:string,tierhaare?:string,geruch?:string,dachhimmel?:string,material?:string,bausteine:readonly string[]}} input
 * @param {any} [model] @param {any} [liste]
 */
export function rechne(input,model=PRICE_MODEL_V10,liste=BAUSTEINE){
  need(isObject(input)&&Array.isArray(input.bausteine),'Eingabe fehlt.');
  need(typeof input.fahrzeug==='string'&&Object.hasOwn(model.vehicleClasses,input.fahrzeug),'Unbekannte Fahrzeugklasse „'+input.fahrzeug+'“.');
  const vehicle=model.vehicleClasses[input.fahrzeug];
  const unsicher=input.lack==='unsicher';
  const zustand={innen:hoeher(stufeVon(input.innen,'Innenraum'),stufeVon(input.sitze,'Sitze')),
    aussen:hoeher(stufeVon(input.aussen,'Außen'),stufeVon(input.felgen,'Felgen')),lack:unsicher?'leicht':stufeVon(input.lack,'Lack')};

  const byId=new Map(liste.map((/** @type {any} */item)=>[item.id,item])),dabei=new Set(input.bausteine);
  for(const id of input.bausteine)need(byId.has(id),'Unbekannter Baustein „'+id+'“.');
  materialPruefen(input.material);
  need(dabei.size===input.bausteine.length,'Ein Baustein ist doppelt gewählt.');
  for(const id of input.bausteine)if(!passtZumMaterial(byId.get(id),input.material))dabei.delete(id);
  // Reihenfolge der Liste, nicht der Klicks: So steht die Aufschlüsselung immer gleich da.
  const gewaehlt=liste.filter((/** @type {any} */item)=>dabei.has(item.id));
  for(const item of gewaehlt){
    need(item.preisArt!=='extra'||Object.hasOwn(model.extras,item.preisQuelle),'„'+item.label+'“ hat keinen Preis im Preismodell.');
    for(const id of item.braucht)need(erfuellt(byId.get(id),byId,dabei),'„'+item.label+'“ braucht „'+byId.get(id).label+'“.');
    for(const id of item.ausschluss)need(!dabei.has(id),'„'+item.label+'“ und „'+byId.get(id).label+'“ gehen nicht zusammen.');
    need(!item.gruppe||gewaehlt.filter((/** @type {any} */other)=>other.gruppe===item.gruppe).length===1,'„'+item.label+'“: nur einer aus dieser Gruppe.');
  }
  const stufeFuer=(/** @type {any} */item)=>mitStufen(item,model)?extraStufe(model.extras[item.preisQuelle],/** @type {any} */(input)[item.preisQuelle],item.label):null;
  const partner=gewaehlt.filter((/** @type {any} */item)=>item.preisArt==='partner').map((/** @type {any} */item)=>({id:item.id,label:item.label}));
  const preise=bausteinPreise(model,liste);
  const reparaturen=gewaehlt.filter((/** @type {any} */item)=>item.preisArt!=='partner'&&item.bereich==='reparatur');
  const eigene=gewaehlt.filter((/** @type {any} */item)=>item.preisArt!=='partner'&&item.bereich!=='reparatur');
  const pruefung=reparaturen.map((/** @type {any} */item)=>({id:item.id,label:item.label,eur:/** @type {any} */(preise.get(item.id)).eur}));
  const paketKey=['ceramic','leasing','signature','classic'].find(paket=>{const teile=liste.filter((/** @type {any} */item)=>item.pakete.includes(paket)&&!item.enthaltenIn.some((/** @type {string} */id)=>dabei.has(id)));
    return teile.length>0&&teile.every((/** @type {any} */item)=>dabei.has(item.id));})??null;
  const nurInnen=eigene.length>0&&eigene.every((/** @type {any} */item)=>item.bereich==='innen');
  const zusatz=[...(reparaturen.length?[HINWEISE.reparatur]:[]),...(partner.length?[HINWEISE.partner]:[])];
  const leer={totalEur:null,rawCents:null,grundpreis:{eur:null,zeilen:[]},bausteine:[],rundungEur:0,richtwert:false,ab:false,hoechstbetrag:false,pruefung,offen:[],partner,paketKey,nurInnen};
  if(eigene.length===0)return {status:'leer',...leer,hinweise:zusatz};

  const stufen=[...new Set(eigene.map((/** @type {any} */item)=>item.zustand).filter(Boolean))].map(key=>zustand[/** @type {'innen'} */(key)]).concat(eigene.map(stufeFuer).filter(Boolean));
  const gesperrt=eigene.some((/** @type {any} */item)=>item.regelPaket&&(model.noPriceRules||[]).some((/** @type {any} */rule)=>rule.vehicleClass===input.fahrzeug&&rule.package===item.regelPaket&&stufen.includes(rule.conditionStage)));
  if(vehicle.priceMode==='inspection'||gesperrt)return {status:'inspection',...leer,hinweise:[HINWEISE.pruefung,...zusatz]};

  /** @type {{id:string,label:string,stufe:string|null,grundpreis:boolean,cents:number,inklusive:boolean,imHoechstbetrag:boolean,richtwert:boolean,ab:boolean,extra:string|null}[]} */
  const zeilen=[];
  const zeile=(/** @type {any} */werte)=>zeilen.push({stufe:null,inklusive:false,imHoechstbetrag:false,richtwert:false,ab:false,extra:null,...werte});
  const lederPruefen=(/** @type {any} */item)=>RICHTWERT_BEI_SITZE_STARK.includes(item.id)&&input.sitze==='stark';
  const aufschlagFertig=new Set(),dreiStufen=eigene.some((/** @type {any} */item)=>item.regelPaket==='ceramic');
  for(const item of eigene){
    const inklusive=item.enthaltenIn.some((/** @type {string} */id)=>dabei.has(id)),basis={id:item.id,label:item.label,grundpreis:item.grundlage,inklusive};
    if(item.preisArt==='inklusive'){zeile({...basis,cents:0,inklusive:true});continue;}
    if(item.preisArt==='extra'){
      const quelle=model.extras[item.preisQuelle],stufe=stufeFuer(item),eur=stufe?quelle.stages[stufe]:quelle.priceEur;
      zeile({...basis,stufe,extra:item.preisQuelle,cents:inklusive?0:eur*(item.faktor?vehicle.factorPercent:100),
        richtwert:!inklusive&&Boolean((stufe&&(quelle.guideStages||[]).includes(stufe))||lederPruefen(item)),
        ab:!inklusive&&Boolean(item.ab||quelle.from||(stufe&&(quelle.fromStages||[]).includes(stufe)))});
      continue;
    }
    const preis=/** @type {any} */(preise.get(item.id));
    zeile({...basis,cents:inklusive?0:preis.eur*(preis.faktor?vehicle.factorPercent:100),richtwert:!inklusive&&(preis.richtwert||lederPruefen(item)),ab:!inklusive&&preis.ab});
    // Zustands-Aufschlag je Bereich nur einmal, auch wenn zwei Bausteine daran hängen. Nur Innen läuft mit dem Größenfaktor (V10).
    if(!item.zustand||aufschlagFertig.has(item.zustand))continue;
    aufschlagFertig.add(item.zustand);
    const stufe=zustand[/** @type {'innen'|'aussen'|'lack'} */(item.zustand)];
    if(stufe==='leicht')continue;
    zeile({id:'zustand:'+item.zustand,label:{innen:'Zustand Innenraum',aussen:'Zustand Außen',lack:dreiStufen&&stufe==='stark'?'Zustand Lack, 3-Stufen-Politur':'Zustand Lack'}[/** @type {'innen'} */(item.zustand)],stufe,grundpreis:true,
      cents:model.surcharges[item.zustand][stufe]*(item.zustand==='innen'?vehicle.factorPercent:100),richtwert:stufe==='stark'});
  }
  // Was ein gewählter Baustein schon mitbringt, steht als „inklusive“ dabei. Innenarbeiten nur, wenn der Innenraum gewählt ist.
  const innenDabei=eigene.some((/** @type {any} */item)=>item.zustand==='innen');
  for(const item of liste)
    if(!dabei.has(item.id)&&!item.gruppe&&item.preisArt!=='inklusive'&&(item.bereich!=='innen'||innenDabei)&&item.enthaltenIn.some((/** @type {string} */id)=>dabei.has(id)))
      zeile({id:item.id,label:item.label,grundpreis:false,cents:0,inklusive:true});
  // Höchstbetrag: gleicher Arbeitsgang an gleicher Fläche nur einmal. Es zählt der höhere Betrag, die andere Zeile steht mit 0 da.
  for(const group of model.maxAmountGroups||[]){
    const members=zeilen.filter(line=>line.extra!==null&&group.includes(line.extra)&&!line.inklusive);
    if(members.length<2)continue;
    const top=members.reduce((best,line)=>line.cents>best.cents?line:best);
    for(const line of members)if(line!==top){line.cents=0;line.imHoechstbetrag=true;}
  }
  const rawCents=zeilen.reduce((sum,line)=>sum+line.cents,0),totalEur=roundToNine(rawCents);
  // Starker Lack bleibt auch ohne Politur ein Richtwert (Gegenprüfung 22.12.2026), „unsicher“ nur bei einer Lackarbeit.
  const lackArbeit=eigene.some((/** @type {any} */item)=>item.zustand==='lack');
  const lackOffen=lackArbeit&&unsicher||!lackArbeit&&zustand.lack==='stark'&&eigene.some((/** @type {any} */item)=>item.zustand==='aussen');
  const richtwert=zeilen.some(line=>line.richtwert)||lackOffen,ab=zeilen.some(line=>line.ab),hoechstbetrag=zeilen.some(line=>line.imHoechstbetrag);
  const fertig=zeilen.map(({cents,extra:_extra,grundpreis,...line})=>({grundpreis,zeile:{...line,eur:Math.round(cents/100)}}));
  const grundZeilen=fertig.filter(item=>item.grundpreis).map(({zeile:{id,...line}})=>({key:id,...line})),bausteinZeilen=fertig.filter(item=>!item.grundpreis).map(item=>item.zeile);
  const summe=(/** @type {{eur:number}[]} */list)=>list.reduce((sum,line)=>sum+line.eur,0);
  return {status:'price',totalEur,rawCents,grundpreis:{eur:summe(grundZeilen),zeilen:grundZeilen},bausteine:bausteinZeilen,rundungEur:totalEur-summe(grundZeilen)-summe(bausteinZeilen),
    richtwert,ab,hoechstbetrag,partner,paketKey,nurInnen,
    pruefung,offen:[...zeilen.filter(line=>line.richtwert||line.ab).map(line=>({id:line.id,label:line.label})),...(lackOffen?[{id:'zustand:lack',label:'Zustand Lack'}]:[])],
    hinweise:[...(richtwert?[HINWEISE.richtwert]:[]),...(ab?[HINWEISE.ab]:[]),...(hoechstbetrag?[HINWEISE.hoechstbetrag]:[]),...zusatz]};
}

/**
 * Preis eines Bausteins auf seiner Karte, für das Auto des Kunden (mit Größenfaktor, ganze Euro). null = kein eigener Preis.
 * Bei Stufen gilt die angegebene, sonst die günstigste bezahlte mit „ab“. sitze: Sitzzustand, macht stark beanspruchtes Leder zum Richtwert.
 * @param {string} id @param {{fahrzeug:string,stufe?:string|null,sitze?:string|null}} auto @param {any} [model] @param {any} [liste]
 */
export function kartenPreis(id,{fahrzeug,stufe=null,sitze=null},model=PRICE_MODEL_V10,liste=BAUSTEINE){
  const item=liste.find((/** @type {any} */entry)=>entry.id===id),vehicle=model.vehicleClasses[fahrzeug];
  need(item&&vehicle,'Unbekannter Baustein oder unbekannte Fahrzeugklasse.');
  if(['partner','inklusive'].includes(item.preisArt)||vehicle.priceMode==='inspection')return null;
  const lederPruefen=RICHTWERT_BEI_SITZE_STARK.includes(id)&&sitze==='stark';
  const mitFaktor=(/** @type {number} */eur)=>Math.round(eur*(item.faktor?vehicle.factorPercent:100)/100);
  if(item.preisArt!=='extra'){
    const {eur,ab,richtwert}=/** @type {any} */(bausteinPreise(model,liste).get(id));
    return {eur:mitFaktor(eur),ab,richtwert:richtwert||lederPruefen};
  }
  const quelle=model.extras[item.preisQuelle];
  if(!quelle)return null;
  if(!quelle.stages)return {eur:mitFaktor(quelle.priceEur),ab:item.ab||quelle.from===true,richtwert:lederPruefen};
  const gilt=extraStufe(quelle,stufe,item.label);
  return {eur:mitFaktor(quelle.stages[gilt]),ab:item.ab||!stufe||(quelle.fromStages||[]).includes(gilt),richtwert:(quelle.guideStages||[]).includes(gilt)};
}

/**
 * Weicht die Summe einer Voreinstellung vom Paketpreis ab (Größenfaktor 1, guter Zustand)? Leer = alles passt. Kleine Abweichungen sind
 * gewollt: Die Bausteine treffen die Paketpreise nur ungefähr (Lars, 23.12.2026, 20:55 Uhr).
 * @param {any} [model] @param {any} [liste] @returns {{paket:string,label:string,paketEur:number,summeEur:number}[]}
 */
export function paketAbweichungen(model=PRICE_MODEL_V10,liste=BAUSTEINE){
  const preise=bausteinPreise(model,liste);
  return PAKETE.filter(paket=>Object.hasOwn(model.packages,paket)).flatMap(paket=>{
    const teile=liste.filter((/** @type {any} */item)=>item.pakete.includes(paket)),dabei=teile.map((/** @type {any} */item)=>item.id);
    if(!teile.length)return [];
    const summeEur=teile.filter((/** @type {any} */item)=>!item.enthaltenIn.some((/** @type {string} */id)=>dabei.includes(id)))
      .reduce((/** @type {number} */sum,/** @type {any} */item)=>sum+(preise.get(item.id)?.eur??model.extras[item.preisQuelle]?.priceEur??0),0);
    const paketEur=model.packages[paket].basePriceEur;
    return summeEur===paketEur?[]:[{paket,label:model.packages[paket].label,paketEur,summeEur}];
  });
}
