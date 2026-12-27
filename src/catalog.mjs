// Geprüfter Auszug aus White-Gloss/glanz-buchung-meister, src/data/site.ts und src/data/prices.ts (Preissystem V10), 22.12.2026.
// Ceramic 599 €, High End 1.199 € und ihre Leistungen: Lars, 24.12.2026.
export const catalogCheckedAt='2026-12-24';
function catalogNeed(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
// Fester Kundenhinweis zu allen Preisen; gilt für Angebote, Vor-Ort-Annahme und PDFs.
export const priceNote='Stellt sich der Aufwand vor Ort als höher heraus, kann sich der Preis nach Absprache mit dem Kunden noch ändern.';
// Ausdrückliches Verlangen des sofortigen Beginns samt Kenntnis vom Erlöschen des Widerrufsrechts (§ 356 Abs. 4 BGB).
export const immediateStartNotice='Ich verlange ausdrücklich, dass White Gloss vor Ablauf der Widerrufsfrist mit der Ausführung beginnt. Mir ist bekannt, dass mein Widerrufsrecht bei vollständiger Vertragserfüllung erlischt.';
// Garantie für High End, Wortlaut nach Lars (24.12.2026, 02:00 Uhr). Der Faktenwächter lässt nur genau diesen Text zu.
export const GARANTIE_HIGH_END='3 Jahre Garantie auf die Schutzleistung der Keramik, mit jährlicher Kontrolle und Pflege bei White-Gloss. Lässt die Schutzleistung nach, bessern wir nach. Ausgenommen sind Schäden durch Unfall, Steinschlag und falsche Pflege.';
// Richtwerte für die Termindauer je Paket in Minuten (White-Gloss Ceramic ca. 2 Tage). Nur für den Kalender im Panel, nie für Kunden.
// High End: noch keine Angabe von Lars, deshalb zunächst wie Ceramic. Im Termin änderbar.
export const packageMinutes={basis:180,premium:360,keramik:2880,highend:2880};
// Existing requests may store only the pre-rename display name. Never rewrite their source.
const packageLegacyNames={basis:'Basisreinigung',premium:'Reinigung & Politur',keramik:'Keramikschutz'};
export function findPackage(nameOrId){
  if(typeof nameOrId!=='string')return undefined;
  return packages.find(p=>p.id===nameOrId||p.name===nameOrId||packageLegacyNames[p.id]===nameOrId);
}
// Klassennamen seit 24.12.2026 einheitlich (Lars). Aufträge von davor tragen noch den alten Namen und finden damit weiter ihre Klasse.
const classLegacyNames={kompakt:['Kompaktklasse','Kleinwagen'],suv:['SUV / Limousine','Mittelklasse, Limousine, SUV, Cabrio'],transporter:['Transporter','Van, Transporter']};
export function findVehicleClass(nameOrId){
  if(typeof nameOrId!=='string')return undefined;
  return vehicleClasses.find(item=>item.id===nameOrId||item.label===nameOrId||classLegacyNames[item.id]?.includes(nameOrId));
}
// Preis-Konfigurator (V10) der Webseite: eigene Kennungen, keine Katalogpositionen. Hier nur Namen für die Anzeige, nie Preise.
// Gleich den Bezeichnungen in src/price-engine-v10.mjs (tests/website-fassung.test.mjs, K5); Kleinwagen heißen nach außen „Kompakt“ und kosten dasselbe. Unbekannte Kennungen bleiben stehen.
const konfiguratorNames={
  packages:{classic:'White-Gloss Classic',signature:'White-Gloss Signature',ceramic:'White-Gloss Ceramic',high_end:'White-Gloss Ceramic High End',leasing:'Leasingrückgabe',bausteine:'Eigene Zusammenstellung'},
  classes:{kleinwagen:'Kompakt',kompakt:'Kompakt',mittelklasse:'SUV-Limousine',van_transporter:'Van-Transporter',luxus:'Luxus',oldtimer:'Oldtimer'},
  extras:{tierhaare:'Tierhaare',geruch:'Geruch',dachhimmel:'Dachhimmel',lederpflege:'Lederpflege',alcantara:'Alcantara',felgen_ceramic:'Räder abnehmen, Felgen reinigen und versiegeln',klavierlack:'Klavierlack innen polieren',cabrio_reinigung:'Cabrioverdeck reinigen',cabrio_impraegnierung:'Cabrioverdeck imprägnieren',politur_dreistufig:'Dreistufige Politur',polymer:'Polymer-Upgrade',
    // Bausteine des Ratgebers vom 23.12.2026. Es gibt sie nicht mehr, Anfragen aus dieser Zeit behalten damit lesbare Namen.
    innenreinigung:'Innenreinigung',innen_intensiv:'Innenraum intensiv reinigen',kunststoffpflege:'Kunststoffpflege',lederreinigung:'Leder-Reinigung nach Größe',lederfarbe:'Leder-Farbauffrischung',
    aussenwaesche:'Außen normal',aussen_intensiv:'Außen intensiv',kunststoff_aussen:'Kunststoff außen auffrischen',felgen_tief:'Felgen am Auto tief reinigen',
    motorraum:'Motorraumreinigung',glas:'Glasversiegelung',lackreinigung:'Lack tief reinigen',politur_einstufig:'Politur 1 Gang mit Versiegelung',
    politur_mehrstufig:'Lackkorrektur 2 Gänge mit Versiegelung',wachs:'Wachs',spruehversiegelung:'Sprühversiegelung',keramik_1:'Keramik bis zu 1 Jahr',keramik:'Keramik 3–4 Jahre',leasing:'Leasingrückgabe vorbereiten',
    lederreparatur:'Lederreparatur',textilreparatur:'Textilreparatur',dellen:'Dellen entfernen',hagel:'Hagelschaden',folierung:'Autofolierung',
    lackierung:'Lackierarbeiten',scheinwerfer:'Scheinwerfer prüfen','smart-repair':'Smart Repair'}
};
// Partnerleistungen stehen nie in der Summe des Konfigurators: Preis erst nach Prüfung.
export const konfiguratorOhneSumme=Object.freeze(['dellen','hagel','folierung','lackierung','scheinwerfer','smart-repair']);
// Klavierlack hat keinen festen Preis, in High End ist er enthalten. Reparaturen zählen seit 24.12.2026 mit; nur in den Anfragen ohne Paket
// („bausteine“, 23.12.2026) standen sie neben der Summe.
export function konfiguratorOffen(id,packageId){
  return konfiguratorOhneSumme.includes(id)||(id==='klavierlack'&&packageId!=='high_end')||(packageId==='bausteine'&&['lederreparatur','textilreparatur'].includes(id));
}
export function konfiguratorName(kind,id){return typeof id==='string'&&Object.hasOwn(konfiguratorNames[kind],id)?konfiguratorNames[kind][id]:id;}
// Welche Katalogposition zu einer Konfigurator-Kennung gehört. Nur die Zuordnung, nie Preise; gleich der Webseite (src/data/prices.ts).
const konfiguratorCatalog={
  packages:{classic:'basis',signature:'premium',ceramic:'keramik',high_end:'highend'},
  classes:{kleinwagen:'kompakt',kompakt:'kompakt',mittelklasse:'suv',van_transporter:'transporter'},
  extras:{tierhaare:'tierhaar',geruch:'ozon',dachhimmel:'dachhimmel',lederpflege:'leder',alcantara:'alcantara',felgen_ceramic:'felgen',kunststoffpflege:'kunststoff',lederfarbe:'leder-farbe',cabrio_reinigung:'cabrio-reinigung',cabrio_impraegnierung:'cabrio',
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
// Wasser, Strom und Verschmutzung fragt das Protokoll seit dem 26.12.2026 nicht mehr ab (Lars). Gespeicherte und unterschriebene Protokolle bleiben lesbar.
export const intakeChecks=[['valuablesRemoved','Wertsachen entnommen bzw. mit Kunde geklärt'],['warningLights','Warnleuchten im Kombiinstrument aktiv'],['damageKnown','Vorschäden mit dem Kunden besprochen']];
export const retiredIntakeChecks=[['waterAvailable','Wasser vor Ort verfügbar'],['powerAvailable','Strom vor Ort verfügbar']];
// Lars, Preis-Matrix vom 24.12.2026: In welchen Paketen ein Extra schon enthalten ist. Gleich „includedIn“ im Preismodell.
const baseIncluded=Object.freeze({felgen:['highend'],ozon:['highend'],leder:['highend'],alcantara:['highend'],dachhimmel:['highend'],glas:['highend'],tierhaar:['highend'],motor:['highend'],'cabrio-reinigung':['highend'],kunststoff:['premium','highend']});
// Lars, 24.12.2026, 02:11 Uhr: Hol- und Bringservice ab Signature, in den genannten Orten kostenlos. Classic wird gebracht; holt Lars doch ab, trägt er den Preis selbst ein.
const baseHolBring=Object.freeze(['premium','keramik','highend']);
// Was gerade gilt. Der Server übergibt die Regeln der veröffentlichten Fassung (rules), im Browser setzt applyPriceState sie hier ein.
const current={included:/** @type {Record<string,readonly string[]>} */(baseIncluded),roundTotalToNine:true,holBring:/** @type {readonly string[]} */(baseHolBring),classPrices:/** @type {Record<string,Record<string,number>>} */({})};
// Gibt es zu diesem Paket den Hol- und Bringservice?
export function pickupForPackage(packageId,rules=null){return (rules?.holBring??current.holBring).includes(packageId);}
export function extraIncluded(packageId,extraId,rules=null){
  const included={...current.included,...rules?.included};
  return Object.hasOwn(included,extraId)&&included[extraId].includes(packageId);
}
// Endet auch die Summe aus Paket und Extras auf 9? Der Paketpreis tut es immer.
const totalToNine=rules=>rules?.roundTotalToNine??current.roundTotalToNine;
// V10-Paketpreis: ganze Euro mit Endziffer 9, nächstgelegen, Gleichstand nach oben. Gleich roundToNine der Preis-Engine (tests/catalog.test.mjs).
// Eigene Hilfsfunktion, weil diese Datei beim Bau ohne Importe in das Server-Bündel kopiert wird.
function catalogNine(cents){return Math.max(9,Math.floor((cents-400)/1000)*10+9)*100;}
// Preise und Regeln, die gelten: prices = {Kennung: Cent}, rules = {factors, classPrices, included, roundTotalToNine, holBring, places, minInteriorEur} aus der veröffentlichten Fassung
// (server/fassung-preise.mjs).
// Ohne diese Angaben gelten die Werte dieser Datei. Im Browser stehen die geltenden Werte schon in den Objekten (applyPriceState).
export function classFactor(klass,rules){return rules?.factors&&Object.hasOwn(rules.factors,klass.id)?rules.factors[klass.id]:klass.factorPercent;}
// Paketpreis je Fahrzeugklasse auf 9: eigener Klassenpreis der Fassung (classPrices), sonst Grundpreis × Größenfaktor. Gleich quoteV10.
export function ownClassPrice(pack,klass,rules=null){const own=(rules?rules.classPrices:current.classPrices)?.[pack.id];return own&&Object.hasOwn(own,klass.id)?own[klass.id]:null;}
const packageBaseCents=(pack,klass,prices,rules)=>catalogNine(ownClassPrice(pack,klass,rules)??Math.round(catalogPrice(pack,prices)*classFactor(klass,rules)/100));
// Betrag der Paketzeile: Grundpreis nach Fahrzeuggröße, auf 9 gerundet. Extras kommen genau dazu. Ist roundTotalToNine gesetzt, gleicht
// diese Zeile aus, damit auch die Summe auf 9 endet.
export function packageLineCents(pack,klass,extrasCents=0,prices=null,rules=null){
  const cents=packageBaseCents(pack,klass,prices,rules);
  return totalToNine(rules)?catalogNine(cents+extrasCents)-extrasCents:cents;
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
export const includedNote='Im Paket enthalten';
// Katalogbeträge der Extrazeilen. follows: nur diese Zeilen rechnen; feste Zeilen derselben Fläche zählen auf den Höchstbetrag an.
function extraTargets(state,prices,rules,follows=_line=>true){
  const lines=state.lines.filter(line=>line.kind==='extra'&&extras.some(extra=>extra.id===line.catalogId)),moving=lines.filter(follows);
  const fixedCents=lines.filter(line=>sameAreaExtras.includes(line.catalogId)&&!follows(line)).reduce((sum,line)=>sum+(line.amountCents??0),0);
  const amounts=extraAmounts([...new Set(moving.map(line=>line.catalogId))].filter(id=>!extraIncluded(state.packageId,id,rules)),prices);
  return new Map(moving.map(line=>{
    const cents=amounts.get(line.catalogId)??0;
    return [line.id,sameAreaExtras.includes(line.catalogId)?Math.max(0,cents-fixedCents):cents];
  }));
}
const extrasTotal=state=>state.lines.reduce((sum,line)=>sum+(line.kind==='extra'?line.amountCents??0:0),0);
// Paketpreis ohne Extras. baseCents: Gesamtpreis laut Konfigurator, darin stecken Zustand, Größe und die dort gewählten Extras.
function packageRaw(state,prices,rules){
  if(state.baseCents>0)return state.baseCents;
  const pack=packages.find(item=>item.id===state.packageId),klass=vehicleClasses.find(item=>item.id===state.classId);
  return pack&&klass?packageBaseCents(pack,klass,prices,rules):undefined;
}
function packageTarget(state,prices,rules){
  const raw=packageRaw(state,prices,rules),extrasCents=extrasTotal(state);
  return raw===undefined||!totalToNine(rules)?raw:catalogNine(raw+extrasCents)-extrasCents;
}
// Preisformular, Rechnungsentwurf und Kundenportal ändern Positionen einzeln. Damit am Ende derselbe Preis steht wie in catalogQuote,
// folgen Paket- und Extrazeilen dem Katalog: neue Zeilen immer, vorhandene nur, solange sie vor der Änderung genau auf Katalogpreis
// standen. Von Hand gesetzte Beträge und feste Zeilen (fixed, z. B. vereinbarte Angebotspreise) bleiben stehen.
// state = {packageId,classId,baseCents,lines:[{id,kind,catalogId,amountCents,fixed}]} (pricingState); amountCents null heißt: gerade
// ungültig eingetippt.
// Rückgabe: die Zeilen von after mit neuen Beträgen.
export function followCatalog(before,after,prices=null,rules=null){
  const known=new Map(before.lines.map(line=>[line.id,line])),extrasBefore=extraTargets(before,prices,rules),packageBefore=packageTarget(before,prices,rules);
  const untouched=(line,target)=>line.fixed!==true&&(!known.has(line.id)||(known.get(line.id).amountCents===line.amountCents&&line.amountCents===target));
  const nowIncluded=line=>line.fixed!==true&&before.packageId!==after.packageId&&extraIncluded(after.packageId,line.catalogId,rules);
  const targets=extraTargets(after,prices,rules,line=>nowIncluded(line)||untouched(line,extrasBefore.get(line.id)));
  const lines=after.lines.map(line=>targets.has(line.id)?{...line,amountCents:targets.get(line.id)}:line);
  const packageCents=packageTarget({...after,lines},prices,rules);
  return lines.map(line=>line.kind==='package'&&line.catalogId===after.packageId&&packageCents!==undefined&&untouched(line,packageBefore)?{...line,amountCents:packageCents}:line);
}
// Paket + Extras vor der Rundung der Summe, solange die Paketzeile dem Katalog folgt. Sonst null: Summe wird nicht gerundet, eigener Betrag
// oder kein bekanntes Paket.
export function unroundedCents(state,prices=null,rules=null){
  const line=state.lines.find(item=>item.kind==='package'),target=packageTarget(state,prices,rules);
  return totalToNine(rules)&&line&&target!==undefined&&line.catalogId===state.packageId&&line.amountCents===target?packageRaw(state,prices,rules)+extrasTotal(state):null;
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
export function extraLineDescription(text,extra,packageId,amountCents,prices=null,rules=null){
  const note=extraIncluded(packageId,extra.id,rules)?includedNote:sameAreaExtras.includes(extra.id)&&amountCents<catalogPrice(extra,prices)?sameAreaNote:'';
  const own=[extra.hint,includedNote,'Im Keramikpaket enthalten',sameAreaNote].includes(text)?'':text.replace(' · '+includedNote,'').replace(' · Im Keramikpaket enthalten','').replace(' · '+sameAreaNote,'');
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
  const selectedExtras=chosen.filter(e=>!extraIncluded(pack.id,e.id,rules));
  catalogNeed(['Kunde bringt','Abholung'].includes(selection.delivery),'Bitte Abholung oder Kunde bringt auswählen.');
  const city=selection.citySlug?(rules?pickupCities(rules):cities).find(c=>c.slug===selection.citySlug):null;
  catalogNeed(!selection.citySlug||city,'Abholort ist unbekannt.');
  let distanceKm=null,pickupCents=0,pickupOnRequest=false,pickupIncluded=false;
  if(selection.delivery==='Abholung'){
    // Wie auf der Webseite: nur die genannten Orte und nur ab Signature kostenlos, sonst Preis nach Entfernung ohne festen Tarif. Die Kilometer sind nur eine Angabe.
    distanceKm=city?city.km:selection.pickupKm===''||selection.pickupKm==null?null:Number(selection.pickupKm);
    catalogNeed(distanceKm===null||Number.isFinite(distanceKm)&&distanceKm>=0&&distanceKm<=2000,'Bitte eine gültige einfache Abholentfernung in km angeben.');
    pickupIncluded=city?.freePickup===true&&pickupForPackage(pack.id,rules);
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
    "label": "Kompakt",
    "hint": "Kleinwagen und Kompaktwagen bis 4,30 m",
    "factorPercent": 100
  },
  {
    "id": "suv",
    "label": "SUV-Limousine",
    "hint": "Mittelklasse, Kombi, Cabrio und SUV bis 5,00 m",
    "factorPercent": 125
  },
  {
    "id": "transporter",
    "label": "Van-Transporter",
    "hint": "Vans und Transporter, zum Beispiel VW Touran, Caddy und VW Bus; Grenzfälle klären wir vor Auftragsannahme",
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
    "priceCents": 59900,
    "scopeSummary": "Innen- und Außenreinigung, 2-Stufen-Politur & Keramikversiegelung des Lacks",
    "conditionNote": "Umfang der Lackkorrektur nach Lackzustand und Messwerten festlegen; Keramik ersetzt den Wachsauftrag.",
    "items": [
      "Außenreinigung und Entfernung von Lackablagerungen",
      "Reinigung des Innenraums wie im Paket White-Gloss Signature",
      "Lackdickenmessung",
      "2-Stufen-Politur, soweit der Lackzustand es zulässt",
      "Keramikversiegelung des Lacks, Standzeit bis zu 1 Jahr"
    ]
  },
  {
    "id": "highend",
    "name": "White-Gloss Ceramic High End",
    "priceCents": 119900,
    "scopeSummary": "Alles in einem Paket: Keramik auf Lack, Felgen und Glas, dazu Innenraum intensiv",
    "conditionNote": "Zustand und Zusätze sind im Preis enthalten, nur die Fahrzeuggröße zählt. Umfang der Lackkorrektur nach Messwerten festlegen.",
    "items": [
      "Reinigung und 2-Stufen-Politur wie im Paket White-Gloss Ceramic",
      "Keramikversiegelung in der höchsten Stufe, Standzeit 3 bis 4 Jahre",
      "Räder demontieren und reinigen, Felgenversiegelung",
      "Glasversiegelung",
      "Intensivreinigung und Pflege von Leder und Sitzen",
      "Kunststoffpflege",
      "Tierhaarentfernung und Dachhimmelreinigung",
      "Geruchsbehandlung",
      "Klavierlack im Innenraum polieren",
      GARANTIE_HIGH_END
    ]
  }
];

export const extras = [
  {
    "id": "felgen",
    "name": "Felgenreinigung und Versiegelung",
    "hint": "Felgen demontiert, tiefengereinigt und versiegelt",
    "priceCents": 12000,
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
    "priceCents": 10000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder",
    "name": "Lederpflege",
    "hint": "Tiefenreinigung und Imprägnierung aller Lederflächen",
    "priceCents": 15000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "alcantara",
    "name": "Alcantarareinigung",
    "hint": "Faserschonende Reinigung von Sitzen, Lenkrad und Dachhimmel",
    "priceCents": 10000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "dachhimmel",
    "name": "Dachhimmelreinigung",
    "hint": "Entfernung von Flecken und Grauschleiern, soweit der Materialzustand es zulässt",
    "priceCents": 8000,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "kunststoff",
    "name": "Kunststoffpflege",
    "hint": "Reinigung und Pflege der Kunststoffteile im Innenraum",
    "priceCents": 4000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder-farbe",
    "name": "Leder-Farbauffrischung",
    "hint": "Farbauffrischung abgegriffener Lederflächen nach Materialprüfung",
    "priceCents": 10000,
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
    "hint": "Versiegelung der Frontscheibe für besseres Abperlen und weniger Wischergeräusche; alle Scheiben nach Preisliste",
    "priceCents": 6000,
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
    "hint": "Imprägnierung von Stoff- oder Vinylverdecken",
    "priceCents": 18000,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "cabrio-reinigung",
    "name": "Cabrioverdeckreinigung",
    "hint": "Reinigung von Stoff- oder Vinylverdecken",
    "priceCents": 10000,
    "group": "pflege",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "tierhaar",
    "name": "Tierhaarentfernung",
    "hint": "Zusätzliche Entfernung von Tierhaaren aus Polstern, Teppichen und Kofferraum",
    "priceCents": 6000,
    "group": "pflege",
    "inspect": false,
    "requestable": true
  },
  {
    "id": "leder-repair",
    "name": "Lederreparatur",
    "hint": "Reparatur von Brandlöchern, Rissen und kleinen Löchern nach Materialprüfung",
    "priceCents": 14000,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  },
  {
    "id": "stoff-loch",
    "name": "Textilreparatur",
    "hint": "Reparatur an Sitz, Teppich oder Dachhimmel, sofern das Gewebe geeignet ist",
    "priceCents": 12000,
    "group": "reparatur",
    "inspect": true,
    "requestable": true
  }
];

// Gleiche Orte wie auf der Webseite. freePickup = Hol- und Bringservice kostenlos (18 Orte: Lars, 26.12.2026; seit 24.12.2026 ab Signature, siehe pickupForPackage).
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
    "km": null,
    "freePickup": true
  },
  {
    "slug": "bad-rippoldsau-schapbach",
    "name": "Bad Rippoldsau-Schapbach",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "eutingen-im-gaeu",
    "name": "Eutingen im Gäu",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "glatten",
    "name": "Glatten",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "groembach",
    "name": "Grömbach",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "pfalzgrafenweiler",
    "name": "Pfalzgrafenweiler",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "seewald",
    "name": "Seewald",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "waldachtal",
    "name": "Waldachtal",
    "km": null,
    "freePickup": true
  },
  {
    "slug": "woernersberg",
    "name": "Wörnersberg",
    "km": null,
    "freePickup": true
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
export const fassungPriceIds=Object.freeze(['basis','premium','keramik','highend','tierhaar','ozon','dachhimmel','leder','leder-farbe','kunststoff','alcantara','glas','felgen','motor','cabrio','cabrio-reinigung','leder-repair','stoff-loch']);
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
  Object.assign(current,{included:{...baseIncluded,...state?.rules?.included},roundTotalToNine:state?.rules?.roundTotalToNine??true,holBring:state?.rules?.holBring??baseHolBring,classPrices:state?.rules?.classPrices??{}});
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
