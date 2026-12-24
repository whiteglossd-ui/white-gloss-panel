// Geprüfter Auszug aus White-Gloss/glanz-buchung-meister, src/data/site.ts und src/data/prices.ts (Preissystem V10), 22.12.2026.
export const catalogCheckedAt='2026-12-22';
function catalogNeed(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
// Fester Kundenhinweis zu allen Preisen; gilt für Angebote, Vor-Ort-Annahme und PDFs.
export const priceNote='Stellt sich der Aufwand vor Ort als höher heraus, kann sich der Preis nach Absprache mit dem Kunden noch ändern.';
// Ausdrückliches Verlangen des sofortigen Beginns samt Kenntnis vom Erlöschen des Widerrufsrechts (§ 356 Abs. 4 BGB).
export const immediateStartNotice='Ich verlange ausdrücklich, dass White Gloss vor Ablauf der Widerrufsfrist mit der Ausführung beginnt. Mir ist bekannt, dass mein Widerrufsrecht bei vollständiger Vertragserfüllung erlischt.';
// Richtwerte für die Termindauer je Paket in Minuten (White-Gloss Ceramic ca. 2 Tage).
export const packageMinutes={basis:180,premium:360,keramik:2880};
// Existing requests may store only the pre-rename display name. Never rewrite their source.
const packageLegacyNames={basis:'Basisreinigung',premium:'Reinigung & Politur',keramik:'Keramikschutz'};
export function findPackage(nameOrId){
  if(typeof nameOrId!=='string')return undefined;
  return packages.find(p=>p.id===nameOrId||p.name===nameOrId||packageLegacyNames[p.id]===nameOrId);
}
// Preis-Konfigurator (V10) der Webseite: eigene Kennungen, keine Katalogpositionen. Hier nur Namen für die Anzeige, nie Preise.
// Gleich den Bezeichnungen in src/price-engine-v10.mjs (tests/website-fassung.test.mjs, K5). Unbekannte Kennungen bleiben stehen.
const konfiguratorNames={
  packages:{classic:'White-Gloss Classic',signature:'White-Gloss Signature',ceramic:'White-Gloss Ceramic',leasing:'Leasingrückgabe',bausteine:'Eigene Zusammenstellung'},
  classes:{kleinwagen:'Kleinwagen',kompakt:'Kompakt',mittelklasse:'Mittelklasse, Limousine, SUV, Cabrio',van_transporter:'Van, Transporter',luxus:'Luxus',oldtimer:'Oldtimer'},
  extras:{tierhaare:'Tierhaare',geruch:'Geruch',dachhimmel:'Dachhimmel',lederpflege:'Lederpflege',alcantara:'Alcantara',felgen_ceramic:'Felgen (Demontage, Tiefenreinigung)',politur_dreistufig:'Dreistufige Politur',polymer:'Polymer-Upgrade',
    // Bausteine des Ratgebers (src/konfigurator-bausteine.mjs, 23.12.2026). Geänderte Namen kommen aus der Freigabe (bausteinNamen).
    innenreinigung:'Innenreinigung',innen_intensiv:'Innenraum intensiv reinigen',kunststoffpflege:'Kunststoffpflege mit Farbauffrischung',lederreinigung:'Leder-Reinigung nach Größe',lederfarbe:'Leder-Farbauffrischung',
    aussenwaesche:'Außen normal',aussen_intensiv:'Außen intensiv',kunststoff_aussen:'Kunststoff außen auffrischen',felgen_tief:'Felgen am Auto tief reinigen',
    motorraum:'Motorraum reinigen',glas:'Scheiben versiegeln',lackreinigung:'Lack tief reinigen',politur_einstufig:'Politur 1 Gang mit Versiegelung',
    politur_mehrstufig:'Lackkorrektur 2 Gänge mit Versiegelung',wachs:'Wachs',spruehversiegelung:'Sprühversiegelung',keramik_1:'Keramik bis zu 1 Jahr',keramik:'Keramik bis zu 4 Jahre',leasing:'Leasingrückgabe vorbereiten',
    lederreparatur:'Leder reparieren',textilreparatur:'Textil reparieren',dellen:'Dellen entfernen',folierung:'Autofolierung',
    lackierung:'Lackierarbeiten',scheinwerfer:'Scheinwerfer prüfen','smart-repair':'Smart Repair'}
};
// Reparaturen und Partnerleistungen stehen nie in der Summe des Konfigurators: Preis erst nach Prüfung.
export const konfiguratorOhneSumme=Object.freeze(['lederreparatur','textilreparatur','dellen','folierung','lackierung','scheinwerfer','smart-repair']);
export function konfiguratorName(kind,id){return typeof id==='string'&&Object.hasOwn(konfiguratorNames[kind],id)?konfiguratorNames[kind][id]:id;}
// Welche Katalogposition zu einer Konfigurator-Kennung gehört. Nur die Zuordnung, nie Preise; gleich der Webseite (src/data/prices.ts).
const konfiguratorCatalog={
  packages:{classic:'basis',signature:'premium',ceramic:'keramik'},
  classes:{kleinwagen:'kompakt',kompakt:'kompakt',mittelklasse:'suv',van_transporter:'transporter'},
  extras:{tierhaare:'tierhaar',geruch:'ozon',dachhimmel:'dachhimmel',lederpflege:'leder',alcantara:'alcantara',felgen_ceramic:'felgen',
    motorraum:'motor',glas:'glas',lederreparatur:'leder-repair',textilreparatur:'stoff-loch'}
};
// Katalogkennungen bleiben, wie sie sind. Ohne Gegenstück (z. B. Luxus, Leasing): undefined.
export function catalogIdFor(kind,id){
  if(typeof id!=='string')return undefined;
  if(Object.hasOwn(konfiguratorCatalog[kind],id))return konfiguratorCatalog[kind][id];
  return {packages,classes:vehicleClasses,extras}[kind].some(item=>item.id===id)?id:undefined;
}
export const vehiclePanels=['Motorhaube','Dach','Heckklappe / Kofferraum','Kotflügel vorne links','Kotflügel vorne rechts','Tür vorne links','Tür vorne rechts','Tür hinten links','Tür hinten rechts','Seitenteil hinten links','Seitenteil hinten rechts','Stoßfänger vorne','Stoßfänger hinten','Schweller links','Schweller rechts','A-Säule links','A-Säule rechts','Außenspiegel links','Außenspiegel rechts','Felgen','Scheiben','Innenraum'];
export const damageKinds=['Kratzer','Delle','Steinschlag','Lackabplatzer','Riss','Swirls / Hologramme','Ätzung / Vogelkot','Wasserflecken','Rost','Fleck / Verschmutzung','Brandloch','Sonstiges'];
export const soilingLevels=['','1 · Leicht','2 · Normal','3 · Stark','4 · Extrem'];
export const intakeChecks=[['valuablesRemoved','Wertsachen entnommen bzw. mit Kunde geklärt'],['warningLights','Warnleuchten im Kombiinstrument aktiv'],['damageKnown','Vorschäden mit dem Kunden besprochen'],['waterAvailable','Wasser vor Ort verfügbar'],['powerAvailable','Strom vor Ort verfügbar']];
// Pflichtpunkte vor dem Unterschreiben eines Protokolls. Der Client zeigt dieselben Meldungen am Schritt 2 des Assistenten,
// der Server prüft sie in /api/protocol/prepare. Speichern ohne Unterschrift und Werkstattentwürfe bleiben davon unberührt.
// Nichts davon wird vorbelegt: Verschmutzung und Haken müssen bewusst gesetzt werden. Bei „Kunde nicht vor Ort“ kann nichts
// mit dem Kunden besprochen werden, deshalb entfällt dort nur die Bestätigung „Vorschäden besprochen“.
const soilingChosen=value=>{const level=Number(value);return value!==null&&value!==''&&Number.isInteger(level)&&level>=1&&level<=4;};
export function protocolGaps(protocol){
  const p=protocol??{},checklist=p.checklist??{},gaps=[];
  if(!soilingChosen(p.soilingInside))gaps.push({step:2,field:'soilingInside',message:'Verschmutzung innen auswählen'});
  if(!soilingChosen(p.soilingOutside))gaps.push({step:2,field:'soilingOutside',message:'Verschmutzung außen auswählen'});
  if(checklist.valuablesRemoved!==true)gaps.push({step:2,field:'check-valuablesRemoved',message:'Wertsachen einzeln bestätigen'});
  if(p.customerAbsent!==true&&checklist.damageKnown!==true)gaps.push({step:2,field:'check-damageKnown',message:'Vorschäden mit dem Kunden besprechen und einzeln bestätigen'});
  return gaps;
}
export function extraIncluded(packageId,extraId){return packageId==='keramik'&&['glas','leder'].includes(extraId);}
// V10-Endpreis: ganze Euro mit Endziffer 9, nächstgelegen, Gleichstand nach oben. Gleich roundToNine der Preis-Engine (tests/catalog.test.mjs).
// Eigene Hilfsfunktion, weil diese Datei beim Bau ohne Importe in das Server-Bündel kopiert wird.
function catalogNine(cents){return Math.max(9,Math.floor((cents-400)/1000)*10+9)*100;}
// Preise und Regeln, die gelten: prices = {Kennung: Cent}, rules = {factors, places, minInteriorEur} aus der veröffentlichten Fassung
// (server/fassung-preise.mjs).
// Ohne diese Angaben gelten die Werte dieser Datei. Im Browser stehen die geltenden Werte schon in den Objekten (applyPriceState).
export function classFactor(klass,rules){return rules?.factors&&Object.hasOwn(rules.factors,klass.id)?rules.factors[klass.id]:klass.factorPercent;}
// Betrag der Paketzeile. Der Größenfaktor gilt nur für das Paket. Die Rundung liegt auf dieser Zeile, damit Paket + Extras auf 9 enden.
export function packageLineCents(pack,klass,extrasCents=0,prices=null,rules=null){
  return catalogNine(Math.round(catalogPrice(pack,prices)*classFactor(klass,rules)/100)+extrasCents)-extrasCents;
}
// Extras kosten in jeder Fahrzeugklasse gleich viel. Alcantara und Dachhimmel können dieselbe Fläche betreffen: nur der höhere Betrag zählt.
export function extraAmounts(ids,prices=null){
  const amounts=new Map(ids.map(id=>[id,catalogPrice(extras.find(e=>e.id===id),prices)]));
  if(amounts.has('alcantara')&&amounts.has('dachhimmel'))amounts.set(amounts.get('alcantara')<amounts.get('dachhimmel')?'alcantara':'dachhimmel',0);
  return amounts;
}
// Alcantara und Dachhimmel: dieselbe Fläche. Kurzer Grund für die Zeile, die dann 0 € kostet.
const sameAreaExtras=['alcantara','dachhimmel'];
export const sameAreaNote='Mit Alcantara und Dachhimmel zusammen wird dieselbe Fläche nur einmal berechnet.';
export const includedNote='Im Keramikpaket enthalten';
// Katalogbeträge der Extrazeilen. follows: nur diese Zeilen rechnen; feste Zeilen derselben Fläche zählen auf den Höchstbetrag an.
function extraTargets(state,prices,follows=_line=>true){
  const lines=state.lines.filter(line=>line.kind==='extra'&&extras.some(extra=>extra.id===line.catalogId)),moving=lines.filter(follows);
  const fixedCents=lines.filter(line=>sameAreaExtras.includes(line.catalogId)&&!follows(line)).reduce((sum,line)=>sum+(line.amountCents??0),0);
  const amounts=extraAmounts([...new Set(moving.map(line=>line.catalogId))].filter(id=>!extraIncluded(state.packageId,id)),prices);
  return new Map(moving.map(line=>{
    const cents=amounts.get(line.catalogId)??0;
    return [line.id,sameAreaExtras.includes(line.catalogId)?Math.max(0,cents-fixedCents):cents];
  }));
}
const extrasTotal=state=>state.lines.reduce((sum,line)=>sum+(line.kind==='extra'?line.amountCents??0:0),0);
// Paketpreis vor der Rundung. baseCents: Gesamtpreis laut Konfigurator, darin stecken Zustand, Größe und die dort gewählten Extras.
function packageRaw(state,prices,rules){
  if(state.baseCents>0)return state.baseCents;
  const pack=packages.find(item=>item.id===state.packageId),klass=vehicleClasses.find(item=>item.id===state.classId);
  return pack&&klass?Math.round(catalogPrice(pack,prices)*classFactor(klass,rules)/100):undefined;
}
function packageTarget(state,prices,rules){
  const raw=packageRaw(state,prices,rules),extrasCents=extrasTotal(state);
  return raw===undefined?undefined:catalogNine(raw+extrasCents)-extrasCents;
}
// Preisformular, Rechnungsentwurf und Kundenportal ändern Positionen einzeln. Damit am Ende derselbe Preis steht wie in catalogQuote,
// folgen Paket- und Extrazeilen dem Katalog: neue Zeilen immer, vorhandene nur, solange sie vor der Änderung genau auf Katalogpreis
// standen. Von Hand gesetzte Beträge und feste Zeilen (fixed, z. B. vereinbarte Angebotspreise) bleiben stehen.
// state = {packageId,classId,baseCents,lines:[{id,kind,catalogId,amountCents,fixed}]} (pricingState); amountCents null heißt: gerade
// ungültig eingetippt.
// Rückgabe: die Zeilen von after mit neuen Beträgen.
export function followCatalog(before,after,prices=null,rules=null){
  const known=new Map(before.lines.map(line=>[line.id,line])),extrasBefore=extraTargets(before,prices),packageBefore=packageTarget(before,prices,rules);
  const untouched=(line,target)=>line.fixed!==true&&(!known.has(line.id)||(known.get(line.id).amountCents===line.amountCents&&line.amountCents===target));
  const nowIncluded=line=>line.fixed!==true&&before.packageId!==after.packageId&&extraIncluded(after.packageId,line.catalogId);
  const targets=extraTargets(after,prices,line=>nowIncluded(line)||untouched(line,extrasBefore.get(line.id)));
  const lines=after.lines.map(line=>targets.has(line.id)?{...line,amountCents:targets.get(line.id)}:line);
  const packageCents=packageTarget({...after,lines},prices,rules);
  return lines.map(line=>line.kind==='package'&&line.catalogId===after.packageId&&packageCents!==undefined&&untouched(line,packageBefore)?{...line,amountCents:packageCents}:line);
}
// Paket + Extras vor der Rundung, solange die Paketzeile dem Katalog folgt. Sonst null: eigener Betrag oder kein bekanntes Paket.
export function unroundedCents(state,prices=null,rules=null){
  const line=state.lines.find(item=>item.kind==='package'),target=packageTarget(state,prices,rules);
  return line&&target!==undefined&&line.catalogId===state.packageId&&line.amountCents===target?packageRaw(state,prices,rules)+extrasTotal(state):null;
}
// Kundenportal: Was kosten gewählte Extras zusätzlich, und wie hoch ist danach der Gesamtpreis? Gleiches Ergebnis wie followCatalog, aber nur
// mit Zahlen, die der Kunde sehen darf. base = {totalCents,areaCents,unroundedCents,otherCents}: Angebotssumme (null = noch keines), schon
// gebuchter Betrag für Alcantara/Dachhimmel, Paket + Extras vor der Rundung (null = nicht neu runden), übrige Positionen abzüglich Rabatt.
export function extrasEstimate(chosen,base){
  const top=chosen.filter(item=>sameAreaExtras.includes(item.id)).reduce((best,item)=>!best||item.priceCents>best.priceCents?item:best,null);
  const amounts=chosen.map(item=>!sameAreaExtras.includes(item.id)?item.priceCents:item===top?Math.max(0,item.priceCents-base.areaCents):0);
  const extraCents=amounts.reduce((sum,cents)=>sum+cents,0);
  const totalCents=base.totalCents===null?null:base.unroundedCents===null?base.totalCents+extraCents:catalogNine(base.unroundedCents+extraCents)+base.otherCents;
  return {amounts,extraCents,totalCents};
}
// Betrag der gebuchten Alcantara- oder Dachhimmelzeile; ohne eigene Zeile (nur angefragt, im Konfigurator gewählt) der Katalogpreis.
export function sameAreaCents(lines,bookedIds,prices=null){
  const booked=lines.filter(line=>line.kind==='extra'&&sameAreaExtras.includes(line.catalogId));
  if(booked.length)return booked.reduce((sum,line)=>sum+(line.amountCents??0),0);
  return Math.max(0,...extras.filter(extra=>sameAreaExtras.includes(extra.id)&&bookedIds.has(extra.id)).map(extra=>catalogPrice(extra,prices)));
}
// Beschreibung einer Extrazeile: Eigener Text bleibt. Der feste Grund für einen kleineren Betrag kommt dazu und fällt wieder weg.
export function extraLineDescription(text,extra,packageId,amountCents,prices=null){
  const note=extraIncluded(packageId,extra.id)?includedNote:sameAreaExtras.includes(extra.id)&&amountCents<catalogPrice(extra,prices)?sameAreaNote:'';
  const own=[extra.hint,includedNote,sameAreaNote].includes(text)?'':text.replace(' · '+includedNote,'').replace(' · '+sameAreaNote,'');
  return note?(own?own+' · ':'')+note:own||extra.hint;
}
export function pickupLabel(city){return city.name+' · '+(city.freePickup?'kostenlos':'Preis nach Entfernung'+(city.km?' ('+city.km+' km)':''));}
export function catalogQuote(selection,prices=null,rules=null){
  const pack=packages.find(p=>p.id===selection.packageId),klass=vehicleClasses.find(c=>c.id===selection.classId);
  catalogNeed(pack&&klass,'Bitte Paket und Fahrzeugklasse auswählen.');
  catalogNeed(Array.isArray(selection.extraIds)&&selection.extraIds.every(id=>typeof id==='string'),'Zusatzoptionen sind ungültig.');
  const ids=[...new Set(selection.extraIds)];
  const chosen=ids.map(id=>extras.find(e=>e.id===id));
  catalogNeed(chosen.every(e=>e&&e.requestable),'Eine Zusatzoption ist unbekannt oder derzeit nicht buchbar.');
  const selectedExtras=chosen.filter(e=>!extraIncluded(pack.id,e.id));
  catalogNeed(['Kunde bringt','Abholung'].includes(selection.delivery),'Bitte Abholung oder Kunde bringt auswählen.');
  const city=selection.citySlug?(rules?pickupCities(rules):cities).find(c=>c.slug===selection.citySlug):null;
  catalogNeed(!selection.citySlug||city,'Abholort ist unbekannt.');
  let distanceKm=null,pickupCents=0,pickupOnRequest=false,pickupIncluded=false;
  if(selection.delivery==='Abholung'){
    // Wie auf der Webseite: nur die genannten Orte kostenlos, sonst Preis nach Entfernung ohne festen Tarif. Die Kilometer sind nur eine Angabe.
    distanceKm=city?city.km:selection.pickupKm===''||selection.pickupKm==null?null:Number(selection.pickupKm);
    catalogNeed(distanceKm===null||Number.isFinite(distanceKm)&&distanceKm>=0&&distanceKm<=2000,'Bitte eine gültige einfache Abholentfernung in km angeben.');
    pickupIncluded=city?.freePickup===true;
    pickupOnRequest=!pickupIncluded;
    pickupCents=pickupIncluded?0:null;
    if(pickupOnRequest&&selection.customPickupCents!==undefined&&selection.customPickupCents!==''){
      pickupCents=Number(selection.customPickupCents);
      catalogNeed(Number.isSafeInteger(pickupCents)&&pickupCents>=0,'Individuelle Abholung bitte in ganzen Centbeträgen angeben.');
    }
  }
  const amounts=extraAmounts(selectedExtras.map(e=>e.id),prices);
  const extraLines=selectedExtras.map(e=>({id:e.id,name:e.name,amountCents:amounts.get(e.id),inspect:e.inspect}));
  const extrasCents=extraLines.reduce((sum,e)=>sum+e.amountCents,0);
  const packageCents=packageLineCents(pack,klass,extrasCents,prices,rules);
  return {packageId:pack.id,packageName:pack.name,classId:klass.id,className:klass.label,packageCents,extras:extraLines,extrasCents,delivery:selection.delivery,city:city?.name??'',citySlug:city?.slug??'',distanceKm,pickupIncluded,pickupOnRequest,pickupCents,totalCents:pickupCents===null?null:packageCents+extrasCents+pickupCents,checkedAt:catalogCheckedAt};
}
export function manualCatalogSource(selection,prices=null,rules=null){
  const quote=catalogQuote(selection,prices,rules);
  // A pickup by distance without own price is recorded as "on request" with 0 € until priced.
  const pickupCents=quote.pickupCents??0;
  return {package:quote.packageName,packageId:quote.packageId,vehicleClass:quote.className,classId:quote.classId,extras:quote.extras.map(e=>e.name),extraIds:quote.extras.map(e=>e.id),delivery:quote.delivery,pickupKm:quote.distanceKm,amountCents:quote.packageCents+quote.extrasCents+pickupCents,pickupCents,pickupOnRequest:quote.pickupCents===null,...(quote.city?{city:quote.city,citySlug:quote.citySlug}:{}),catalogQuote:quote};
}
export const vehicleClasses = [
  {
    "id": "kompakt",
    "label": "Kompaktklasse",
    "hint": "Kleinwagen und Kompaktwagen bis 4,30 m",
    "factorPercent": 100
  },
  {
    "id": "suv",
    "label": "SUV / Limousine",
    "hint": "Mittelklasse, Kombi, SUV bis 5,00 m",
    "factorPercent": 125
  },
  {
    "id": "transporter",
    "label": "Transporter",
    "hint": "Vans und Nutzfahrzeuge über 5,00 m; Grenzfälle klären wir vor Auftragsannahme",
    "factorPercent": 155
  }
];

export const packages = [
  {
    "id": "basis",
    "name": "White-Gloss Classic",
    "priceCents": 16900,
    "scopeSummary": "Innen- und Außenreinigung",
    "conditionNote": "Verschmutzung und Materialzustand vor Beginn prüfen.",
    "items": [
      "Handwäsche mit pH-neutralem Shampoo",
      "Felgen- und Reifenreinigung",
      "Innenraum: saugen, entstauben, materialgerecht reinigen",
      "Scheiben innen und außen",
      "Sprühversiegelung, Haltbarkeit ca. 3 Monate"
    ]
  },
  {
    "id": "premium",
    "name": "White-Gloss Signature",
    "priceCents": 37900,
    "scopeSummary": "Tiefenreinigung & Lackpolitur – ideal zur Leasingrückgabe",
    "conditionNote": "Umfang und Eignung der Politur nach Prüfung des Lackzustands festlegen.",
    "items": [
      "Alle Leistungen des Pakets White-Gloss Classic",
      "Entfernung von Lackablagerungen mit Reinigungsknete und Eisenentferner",
      "Einstufige Lackpolitur für gleichmäßigen Glanz",
      "Tiefenreinigung von Innenraum und Textilien",
      "Wachs, Haltbarkeit ca. 6 Monate"
    ]
  },
  {
    "id": "keramik",
    "name": "White-Gloss Ceramic",
    "priceCents": 89900,
    "scopeSummary": "Alle Leistungen aus Signature inklusive mehrstufiger Lackkorrektur & Keramikversiegelung",
    "conditionNote": "Umfang der Lackkorrektur nach Lackzustand und Messwerten festlegen; Keramik ersetzt den Wachsauftrag.",
    "items": [
      "Reinigung und Innenraumpflege wie im Paket White-Gloss Signature; Keramikversiegelung ersetzt den Wachsauftrag",
      "Lackdickenmessung",
      "Mehrstufige Politur und Lackkorrektur, soweit der Lackzustand es zulässt",
      "Keramikversiegelung mit Abperleffekt und passenden Pflegehinweisen",
      "Glas- und Felgenversiegelung für Rundumschutz",
      "Lederpflege und Tiefenimprägnierung im Innenraum"
    ]
  }
];

export const extras = [
  {
    "id": "felgen",
    "name": "Felgenreinigung und Versiegelung",
    "hint": "Felgen demontiert, tiefengereinigt und versiegelt",
    "priceCents": 11900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "ozon",
    "name": "Geruchsbehandlung mit Ozon",
    "hint": "Ozonbehandlung gegen Nikotin-, Tier- und Feuchtigkeitsgerüche",
    "priceCents": 5000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "motor",
    "name": "Motorraumreinigung",
    "hint": "Schonende Nassreinigung des Motorraums mit anschließender Kunststoffpflege",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder",
    "name": "Lederpflege",
    "hint": "Tiefenreinigung und Imprägnierung aller Lederflächen",
    "priceCents": 14900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "alcantara",
    "name": "Alcantarareinigung",
    "hint": "Faserschonende Reinigung von Sitzen, Lenkrad und Dachhimmel",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "dachhimmel",
    "name": "Dachhimmelreinigung",
    "hint": "Entfernung von Flecken und Grauschleiern, soweit der Materialzustand es zulässt",
    "priceCents": 3900,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "scheinwerfer",
    "name": "Scheinwerferaufbereitung",
    "hint": "Derzeit nicht buchbar: Verfahren und Zulässigkeit müssen geklärt werden.",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": false
  },
  {
    "id": "glas",
    "name": "Scheibenversiegelung",
    "hint": "Versiegelung von Front- und Seitenscheiben für besseres Abperlen und weniger Wischergeräusche",
    "priceCents": 9900,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "keramik-ultra",
    "name": "Zusätzliche Keramikschichten",
    "hint": "Zusätzlicher Schichtaufbau, nur nach Prüfung des Lacks",
    "priceCents": 69900,
    "group": "pflege",
    "inspect": true,
    "requestable": false,
    "retired": true
  },
  {
    "id": "cabrio",
    "name": "Cabrioverdeckpflege",
    "hint": "Reinigung und Imprägnierung von Stoff- oder Vinylverdecken",
    "priceCents": 17900,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "tierhaar",
    "name": "Tierhaarentfernung",
    "hint": "Zusätzliche Entfernung von Tierhaaren aus Polstern, Teppichen und Kofferraum",
    "priceCents": 3000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder-repair",
    "name": "Lederreparatur",
    "hint": "Reparatur von Brandlöchern, Rissen und kleinen Löchern nach Materialprüfung",
    "priceCents": 13900,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "stoff-loch",
    "name": "Textilreparatur",
    "hint": "Reparatur an Sitz, Teppich oder Dachhimmel, sofern das Gewebe geeignet ist",
    "priceCents": 11900,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  }
];

// Gleiche Orte wie auf der Webseite. freePickup = Hol- und Bringservice kostenlos (Lars, 16.12.2026, für alle Pakete).
// Die Kilometer gelten bis zur Ortsmitte und dienen nur der Orientierung; null = auf der Webseite nicht angegeben.
export const cities = [
  {
    "slug": "horb-am-neckar",
    "name": "Horb am Neckar",
    "km": 0,
    "freePickup": true
  },
  {
    "slug": "sulz-am-neckar",
    "name": "Sulz am Neckar",
    "km": 12,
    "freePickup": true
  },
  {
    "slug": "empfingen",
    "name": "Empfingen",
    "km": 10,
    "freePickup": true
  },
  {
    "slug": "voehringen",
    "name": "Vöhringen",
    "km": 17,
    "freePickup": true
  },
  {
    "slug": "dornhan",
    "name": "Dornhan",
    "km": 20
  },
  {
    "slug": "dornstetten",
    "name": "Dornstetten",
    "km": 19,
    "freePickup": true
  },
  {
    "slug": "schopfloch",
    "name": "Schopfloch",
    "km": 11,
    "freePickup": true
  },
  {
    "slug": "nagold",
    "name": "Nagold",
    "km": 20
  },
  {
    "slug": "rottenburg-am-neckar",
    "name": "Rottenburg am Neckar",
    "km": 25
  },
  {
    "slug": "freudenstadt",
    "name": "Freudenstadt",
    "km": 30,
    "freePickup": true
  },
  {
    "slug": "lossburg",
    "name": "Loßburg",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "alpirsbach",
    "name": "Alpirsbach",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "baiersbronn",
    "name": "Baiersbronn",
    "km": null
  },
  {
    "slug": "oberndorf-am-neckar",
    "name": "Oberndorf am Neckar",
    "km": 30
  },
  {
    "slug": "herrenberg",
    "name": "Herrenberg",
    "km": 35
  },
  {
    "slug": "tuebingen",
    "name": "Tübingen",
    "km": 35
  },
  {
    "slug": "calw",
    "name": "Calw",
    "km": 40
  },
  {
    "slug": "balingen",
    "name": "Balingen",
    "km": 45
  },
  {
    "slug": "rottweil",
    "name": "Rottweil",
    "km": 45
  },
  {
    "slug": "boeblingen",
    "name": "Böblingen",
    "km": 50
  },
  {
    "slug": "reutlingen",
    "name": "Reutlingen",
    "km": 50
  },
  {
    "slug": "sindelfingen",
    "name": "Sindelfingen",
    "km": 52
  }
];

// Website baseline stays immutable; only browser sessions apply panel defaults to display objects.
/** Preise dieser Leistungen stehen in der Fassung „Webseite & Preise“. Alle anderen veröffentlicht der Betreiber unter „Dienstleistungen“. */
export const fassungPriceIds=Object.freeze(['basis','premium','keramik','tierhaar','ozon','dachhimmel','leder','alcantara','felgen']);
export const websiteServicePrices=Object.freeze(Object.fromEntries([...packages,...extras].map(item=>[item.id,item.priceCents])));
export function catalogPrice(item,prices=null){return prices&&Object.hasOwn(prices,item.id)?prices[item.id]:item.priceCents;}
const baseFactors=Object.freeze(Object.fromEntries(vehicleClasses.map(klass=>[klass.id,klass.factorPercent])));
const baseCities=Object.freeze(cities.map(city=>Object.freeze({...city})));
// Abholorte mit veröffentlichter Regel: kostenlos ist nur, was die Fassung als kostenlos nennt; neue Orte kommen dazu.
export function pickupCities(rules=null){
  if(!Array.isArray(rules?.places))return baseCities.map(city=>({...city}));
  const places=new Map(rules.places.map(place=>[place.slug,place]));
  const known=baseCities.map(({freePickup:_free,...city})=>({...city,...(places.has(city.slug)?{name:places.get(city.slug).name}:{}),...(places.get(city.slug)?.free===true?{freePickup:true}:{})}));
  const added=[...places.values()].filter(place=>!baseCities.some(city=>city.slug===place.slug)).map(place=>({slug:place.slug,name:place.name,km:null,...(place.free===true?{freePickup:true}:{})}));
  return [...known,...added];
}
// Abholort einer Anfrage: Kennung der Webseite, Auswahl im Panel oder Ortsname. Unbekannter Ort: undefined.
export function pickupCity(source,rules=null){
  const wanted=[source.citySlug,source.raw?.city_slug,source.catalogQuote?.citySlug,source.city].find(value=>typeof value==='string'&&value.trim())?.trim().toLocaleLowerCase('de');
  return wanted?(rules?pickupCities(rules):cities).find(city=>city.slug===wanted||city.name.toLocaleLowerCase('de')===wanted):undefined;
}
// Nur für die Anzeige im Browser: woher die Preise stammen und ab welchem Auftragswert reine Innenarbeiten kostenlos abgeholt werden
// (Entscheidung Lars, 21.12.2026). applyPriceState stellt beides auf die veröffentlichte Fassung.
const basePriceInfo=Object.freeze({stand:'Katalogstand '+catalogCheckedAt,minInteriorEur:200});
export const priceInfo={...basePriceInfo};
// Nur im Browser: Anzeigeobjekte auf die geltenden Preise, Größenfaktoren und Abholorte stellen (state.servicePrices vom Server).
export function applyPriceState(state){
  const prices=state?.prices??{};
  for(const item of [...packages,...extras])item.priceCents=Object.hasOwn(prices,item.id)?prices[item.id]:websiteServicePrices[item.id];
  for(const klass of vehicleClasses)klass.factorPercent=classFactor({id:klass.id,factorPercent:baseFactors[klass.id]},state?.rules);
  /** @type {any[]} */(cities).splice(0,cities.length,...pickupCities(state?.rules));
  Object.assign(priceInfo,basePriceInfo,state?.revision?{stand:'Veröffentlichte Fassung '+state.revision}:{},state?.rules?{minInteriorEur:state.rules.minInteriorEur}:{});
}
export function normalizeServicePrices(input){
  catalogNeed(input&&typeof input==='object'&&!Array.isArray(input),'Dienstleistungspreise fehlen.');
  const result={};
  for(const [id,value] of Object.entries(input)){
    catalogNeed([...packages,...extras].some(item=>item.id===id&&(item.requestable!==false)),'Dienstleistung ist unbekannt oder nicht buchbar.');
    catalogNeed(Number.isSafeInteger(value)&&value>=0&&value<=10000000,'Preis muss zwischen 0 und 100.000 Euro in ganzen Cent liegen.');
    result[id]=value;
  }
  return result;
}
