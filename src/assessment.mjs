import {catalogQuote, packages, findPackage, findVehicleClass, extras, catalogIdFor, pickupCity} from './catalog.mjs';

function assessmentNeed(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
function assessmentCents(value){assessmentNeed(Number.isSafeInteger(value)&&value>=0&&value<=100000000,'Jede Position benötigt einen ganzen, nicht negativen Centbetrag.');return value;}
export function needsPickup(order){
  const source=order.source??{},quote=order.assessment??order.offer;
  return Boolean(source.pickupRequested||source.pickupCents>0||source.delivery==='Abholung'||quote?.pickupCents>0||quote?.lines?.some(line=>line.kind==='pickup'));
}
// Abholung nach Entfernung hat noch keinen Preis. 0 € steht dann nur als Platzhalter, die Zeile trägt priceOpen, bis der Betrieb einen Betrag
// einträgt oder „Abholung kostenlos“ wählt. Vorher geht kein Angebot an den Kunden (transition in src/domain.mjs).
export const pickupOpenNote='Der Abholpreis ist noch offen. Trage ihn bei der Abholung ein oder wähle „Abholung kostenlos“. Bringt der Kunde das Fahrzeug selbst: Abholzeile entfernen und beim Termin „Kunde bringt“ wählen.';
export function pickupPriceOpen(quote){return Boolean(quote?.lines?.some(line=>line.kind==='pickup'&&line.priceOpen===true));}
// Ältere Webseiten-Anfragen nennen einen offenen Abholpreis nur im Hinweistext.
export function pickupNotedOpen(note){return /^Standort: Lo(?:ß|ss)burg\b/im.test(note)||/^Abholung auf Anfrage\b/im.test(note);}
export function normalizeAssessment(input){
  // Keine Pflichtangaben: auch ein leeres Angebot darf gespeichert werden.
  const inputLines=input.lines??[];assessmentNeed(Array.isArray(inputLines)&&inputLines.length<=40,'Höchstens 40 Leistungspositionen angeben.');
  const ids=new Set();let pickups=0;
  const lines=inputLines.map(line=>{
    assessmentNeed(line&&typeof line==='object','Leistungsposition ungültig.');
    const id=String(line.id??'');assessmentNeed(/^[a-zA-Z0-9_-]{1,80}$/.test(id)&&!ids.has(id),'Positionskennung fehlt oder ist doppelt.');ids.add(id);
    assessmentNeed(['package','extra','pickup','custom'].includes(line.kind),'Positionsart ungültig.');
    if(line.kind==='pickup')assessmentNeed(++pickups<=1,'Abholung darf nur einmal berechnet werden.');
    const title=String(line.title??'').trim()||'Leistung';assessmentNeed(title.length<=180,'Leistungsnamen dürfen höchstens 180 Zeichen haben.');
    const description=String(line.description??'').trim();assessmentNeed(description.length<=1000,'Leistungsbeschreibung ist zu lang.');
    const catalogId=String(line.catalogId??'');if(catalogId)assessmentNeed(line.kind==='package'?packages.some(p=>p.id===catalogId):line.kind==='extra'&&extras.some(e=>e.id===catalogId),'Katalogposition ist unbekannt.');
    return {id,kind:line.kind,...(catalogId?{catalogId}:{}),title,description,amountCents:assessmentCents(line.amountCents),...(line.kind==='pickup'&&line.priceOpen===true&&line.amountCents===0?{priceOpen:true}:{})};
  });
  const subtotalCents=assessmentCents(lines.reduce((sum,line)=>sum+line.amountCents,0));
  const discountCents=assessmentCents(input.discountCents??0);assessmentNeed(discountCents<=subtotalCents,'Der Rabatt darf nicht höher als die Summe der Leistungen sein.');
  const totalCents=subtotalCents-discountCents;
  const pickupCents=lines.find(line=>line.kind==='pickup')?.amountCents??0;
  // The server calculates all totals; contradictory client values are rejected.
  for(const [key,value] of Object.entries({totalCents,pickupCents}))if(input[key]!==undefined)assessmentNeed(input[key]===value,'Positionssumme stimmt nicht mit dem Gesamtpreis überein.');
  return {condition:String(input.condition??'').trim().slice(0,2000),lines,subtotalCents,discountCents,totalCents,pickupCents,pricesReviewed:input.pricesReviewed===true,services:lines.map(line=>line.title+(line.description?' — '+line.description:'')).join('\n')};
}
// Preisstand eines Auftrags für followCatalog: Paket, Fahrzeugklasse und beim Konfigurator dessen Gesamtpreis statt des Katalogpreises.
export function pricingState(source,lines){
  const raw=source.raw??source,klass=source.classId??raw.class_id??source.catalogQuote?.classId;
  return {packageId:lines.find(line=>line.kind==='package')?.catalogId,classId:catalogIdFor('classes',klass)??findVehicleClass(source.vehicleClass)?.id,
    ...(source.requestKind==='konfigurator'?{baseCents:(source.amountCents??0)-(source.pickupCents??0)}:{}),lines};
}
/** Leistung ohne eigenen Preis, weil sie im Gesamtpreis steckt. „Nicht enthalten“ und „Nicht in der Summe“ zählen nicht. */
export const lineIncluded=line=>line.kind==='extra'&&line.amountCents===0&&/enthalten/i.test(line.description??'')&&!/nicht (?:enthalten|in der summe)/i.test(line.description??'');
/** Preis einer Zeile für die Anzeige. Null Euro steht nie nackt da, sondern als „Enthalten“, „Kostenlos“, „Preis offen“ oder „Nach Prüfung“. */
export function linePriceLabel(line,format){
  if(line.amountCents)return format(line.amountCents);
  if(line.priceOpen===true)return 'Preis offen';
  if(line.kind==='pickup')return 'Kostenlos';
  if(/nicht in der summe|preis nach prüfung/i.test(line.description??''))return 'Nach Prüfung';
  return lineIncluded({...line,amountCents:0})?'Enthalten':format(0);
}
export function pickupSeedLine(description,cents,open){return {id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description,amountCents:assessmentCents(cents??0),...(open&&!cents?{priceOpen:true}:{})};}
// Preis-Konfigurator (V10): Der Server der Webseite hat den Gesamtpreis gerechnet (Zustand, Größe, Extras). Er steht in der Paketzeile;
// die Extras stehen mit 0 € daneben, damit nichts doppelt zählt.
// Reparaturen und Partnerleistungen (offeneExtras) sind nicht in der Summe und stehen ausdrücklich so da. Alles bleibt im Preisformular änderbar.
function konfiguratorSeed(source,rules){
  const packageId=findPackage(source.package)?.id,extraNames=Array.isArray(source.extras)?source.extras:[],offen=source.offeneExtras??[];
  const lines=[{id:'package',kind:'package',...(packageId?{catalogId:packageId}:{}),title:source.package||'Fahrzeugaufbereitung',
    description:source.amountCents>0?'Gesamtpreis laut Konfigurator'+(source.vehicleClass?' · '+source.vehicleClass:''):'Preis nach Prüfung des Fahrzeugs',amountCents:assessmentCents(source.amountCents??0)}];
  extraNames.forEach((name,index)=>lines.push({id:'extra-'+index,kind:'extra',title:String(name),description:offen.includes(name)?'Nicht in der Summe · Preis nach Prüfung':source.amountCents>0?'Im Gesamtpreis laut Konfigurator enthalten':'Preis nach Prüfung des Fahrzeugs',amountCents:0}));
  // Der Konfigurator schickt nur einen Ort mit, wenn die Abholung dort kostenlos ist.
  if(source.pickupRequested)lines.push(pickupSeedLine(source.address||pickupCity(source,rules)?.name||source.city||'',source.pickupCents,!source.city));
  return {lines,condition:'',pricesReviewed:false,reconciliationRequired:false};
}
// prices und rules: geltende Preise und Regeln (readServicePrices). Im Browser stehen sie schon im Katalog.
export function assessmentSeed(source,prices=null,rules=null){
  if(source.requestKind==='konfigurator')return konfiguratorSeed(source,rules);
  const raw=source.raw??source;
  const packageId=source.packageId??raw.package_id??findPackage(source.package)?.id;
  const classId=source.classId??raw.class_id??findVehicleClass(source.vehicleClass)?.id;
  const extraIds=source.extraIds??raw.extra_ids??(source.extras??[]).map(name=>extras.find(e=>e.id===name||e.name===name)?.id).filter(Boolean);
  const pickedUp=source.pickupCents>0||source.delivery==='Abholung'||raw.pickup_requested===true||source.pickupRequested===true;
  let quote=source.catalogQuote;
  if(!quote&&packageId&&classId)try{quote=catalogQuote({packageId,classId,extraIds,delivery:pickedUp?'Abholung':'Kunde bringt',citySlug:source.citySlug??raw.city_slug,pickupKm:source.pickupKm??raw.pickup_distance_km,customPickupCents:source.pickupCents>0?source.pickupCents:''},prices,rules);}catch{/* Historical input remains visible even when today's catalogue cannot price it. */}
  const sourceTotal=assessmentCents(source.amountCents??0),pickup=assessmentCents(source.pickupCents??0);
  assessmentNeed(sourceTotal>=pickup,'Der ursprüngliche Gesamtpreis ist niedriger als die Abholung. Bitte Quelldaten prüfen.');
  // Eine Abholung nach Entfernung hat noch keinen Preis (null) und steht in der Anfrage mit 0 €.
  const matched=quote&&quote.packageCents+quote.extrasCents===sourceTotal-pickup&&(quote.pickupCents??0)===pickup;
  const lines=[{id:'package',kind:'package',...(packageId?{catalogId:packageId}:{}),title:quote?.packageName??source.package??'Fahrzeugaufbereitung',description:'',amountCents:matched?quote.packageCents:sourceTotal-pickup}];
  const requestedExtras=quote?.extras??(source.extras??[]).map((name,index)=>({id:String(index),name:extras.find(e=>e.id===name)?.name??String(name)}));
  for(const extra of requestedExtras)lines.push({id:'extra-'+extra.id,kind:'extra',...(extras.some(e=>e.id===extra.id)?{catalogId:extra.id}:{}),title:extra.name,description:'',amountCents:matched?extra.amountCents:0});
  // Nur ein genannter Ort ist kostenlos. Von Hand angelegt: Dort steht 0 € nur, wenn der Betrieb es so eingetragen hat.
  const open=source.catalogQuote?source.catalogQuote.pickupCents===null:pickupNotedOpen(source.note??raw.note??'')||pickupCity(source,rules)?.freePickup!==true;
  if(pickedUp||quote?.delivery==='Abholung')lines.push(pickupSeedLine(source.address??'',pickup,open));
  return {lines,condition:'',pricesReviewed:false,reconciliationRequired:!matched&&requestedExtras.length>0};
}
// Entwurf ohne Einzelpositionen (nur ein Gesamtbetrag, z. B. von der KI): Dann sagt die Anfrage, ob der Abholpreis noch fehlt.
export function pickupPriceMissing(quote,source){
  if(quote?.lines||quote?.pickupCents>0)return pickupPriceOpen(quote);
  try{return pickupPriceOpen(assessmentSeed(source??{}));}catch{return false;}
}
// Wie pickupPriceMissing, aber mit dem ganzen Auftrag: Wer die Abholzeile entfernt, hat den gewünschten Abholpreis noch nicht geklärt
// (Codex-Befund zu PR #125). Geklärt ist es ohne Zeile nur, wenn der Betrieb beim Termin „Kunde bringt“ gewählt hat oder dem
// Kunden schon ein Angebot ohne Abholzeile vorliegt.
export function orderPickupOpen(order,quote=order.assessment){
  const withoutPickup=item=>Boolean(item?.lines)&&!item.lines.some(line=>line.kind==='pickup');
  if(!withoutPickup(quote))return pickupPriceMissing(quote,order.source);
  if(order.appointment?.manualDelivery&&order.appointment.delivery==='Kunde bringt')return false;
  if(withoutPickup(order.offer))return false;
  return pickupPriceMissing(null,order.source);
}
