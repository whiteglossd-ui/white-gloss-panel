import {catalogCheckedAt, catalogPrice, catalogQuote, cities, extraIncluded, extras, findPackage, packageMinutes, packages, pickupPricing, vehicleClasses} from './catalog.mjs';

// Published Horb pickup exceptions, verified on 2026-12-07 at
// https://white-gloss.de/abholservice. Do not apply these to another workshop.
const exceptionPlaces=[
  {slug:'sulz-am-neckar',name:'Sulz am Neckar',distanceKm:12},
  {slug:'voehringen',name:'Vöhringen',distanceKm:17},
  {slug:'schopfloch',name:'Schopfloch',distanceKm:11},
];
const pickupExceptions={packages:['basis','premium'],amountCents:3000,places:exceptionPlaces.map(x=>x.name),source:'https://white-gloss.de/abholservice',checkedAt:'2026-12-07'};
const key=value=>typeof value==='string'?value.trim().toLocaleLowerCase('de'):'';
const planningMinutes=pack=>pack&&Object.hasOwn(packageMinutes,pack.id)&&Number.isSafeInteger(packageMinutes[pack.id])&&packageMinutes[pack.id]>0?packageMinutes[pack.id]:null;

// The price editor remains the only writer. A default is the repository's
// checked baseline, not a new verification of currently published prices.
export function workshopBook({prices={},version=null,updatedAt=null}={}){
  const entry=item=>({id:item.id,title:item.name,amountCents:catalogPrice(item,prices),origin:Object.hasOwn(prices,item.id)?'panel':'baseline'});
  return {catalogCheckedAt,version,updatedAt,
    packages:packages.map(item=>({...entry(item),planningMinutes:planningMinutes(item)})),
    classes:vehicleClasses.map(({id,label,factorPercent})=>({id,label,factorPercent})),
    extras:extras.filter(item=>item.requestable&&!item.retired).map(item=>({...entry(item),inspectionRequired:item.inspect})),
    pickup:{tiers:pickupPricing.tiers.map(({maxKm,amountCents})=>({maxKm,amountCents})),includedWith:findPackage(pickupPricing.freeWithPackageId)?.name,includedThroughKm:pickupPricing.freeUpToKm,exceptions:pickupExceptions},
    partnerServices:['Dellenentfernung','Smart Repair','Lackierarbeiten','Folierung','Felgenreparatur','Brandlochreparatur','Scheinwerferprüfung durch Meisterpartner'],
  };
}
const list=(...lists)=>[...new Set(lists.flatMap(items=>Array.isArray(items)?items:[]).filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean))].slice(0,40);
const unknown=(title,reason)=>({title,amountCents:null,reason});

// Preis-Konfigurator (V10): Preis aus der Anfrage übernehmen, nie mit den alten Katalogpreisen neu rechnen.
function konfiguratorProposal(source){
  const total=source.amountCents>0?source.amountCents:null,title=source.package||'Aufbereitung';
  const lines=[total===null?unknown(title,'Preis nach persönlicher Prüfung festlegen.'):{title,amountCents:total,reason:'Gesamtpreis laut Konfigurator mit Zustand, Fahrzeuggröße und Extras. Vor Freigabe prüfen.'}];
  for(const name of list(source.extras))lines.push(total===null?unknown(name,'Preis nach persönlicher Prüfung festlegen.'):{title:name,amountCents:0,reason:'Im Gesamtpreis laut Konfigurator enthalten.'});
  // Der Konfigurator schickt nur einen Ort mit, wenn die Abholung dort kostenlos ist.
  if(source.pickupRequested===true)lines.push(source.city?{title:'Hol- und Bringservice',amountCents:source.pickupCents??0,reason:'Kostenlos in '+source.city+' laut Konfigurator.'}:unknown('Hol- und Bringservice','Abholort und Preis nach Entfernung klären.'));
  const ready=lines.every(line=>line.amountCents!==null),knownSubtotalCents=lines.reduce((sum,line)=>sum+(line.amountCents??0),0);
  const baseMinutes=planningMinutes(findPackage(source.package));
  return {lines,knownSubtotalCents,totalCents:ready?knownSubtotalCents:null,planning:{baseMinutes,source:baseMinutes===null?null:'package-catalog',
    additionalWorkTimeUnconfirmed:true,pickupTimeUnconfirmed:source.pickupRequested===true}};
}
export function workshopPriceProposal(source={},priceState={}){
  if(source.requestKind==='konfigurator')return konfiguratorProposal(source);
  const raw=source.raw??{},snapshot=source.catalogQuote??{};
  const pack=findPackage(source.packageId??raw.package_id??snapshot.packageId??source.package);
  const knownClass=source.classId??raw.class_id??snapshot.classId??source.vehicleClass;
  const vehicleClass=vehicleClasses.find(c=>c.id===knownClass||c.label===knownClass);
  const selectedExtras=list(source.extraIds,raw.extra_ids,source.extras,Array.isArray(snapshot.extras)?snapshot.extras.map(e=>e?.id):null);
  const requested=list(source.requestedServices,raw.requested_services);
  const pickedUp=source.pickupRequested===true||raw.pickup_requested===true||source.delivery==='Abholung'||snapshot.delivery==='Abholung'||source.pickupCents>0;
  const hasDelivery=pickedUp||source.delivery==='Kunde bringt'||snapshot.delivery==='Kunde bringt'||source.pickupRequested===false||raw.pickup_requested===false;
  const lines=[];
  const book=workshopBook(priceState);
  const knownExtras=[],extrasById=new Map();
  for(const name of selectedExtras){
    const extra=extras.find(e=>e.id===name||e.name===name);
    if(!extra?.requestable||extra.retired){lines.push(unknown(name,'Für diese Leistung ist kein freigegebener Katalogpreis hinterlegt.'));continue;}
    if(!extrasById.has(extra.id)){extrasById.set(extra.id,extra);knownExtras.push(extra.id);}
  }
  for(const name of requested){
    if(name==='Fahrzeugaufbereitung'&&pack)continue;
    const partner=book.partnerServices.some(service=>service.toLocaleLowerCase('de')===name.toLocaleLowerCase('de'));
    lines.push(unknown(name,partner?'Partnerpreis einholen und Leistungsumfang bestätigen.':'Leistungsumfang und Preis manuell klären.'));
  }
  if(!pack&&!requested.length)lines.push(unknown('Aufbereitung','Paket oder Leistungsumfang auswählen.'));
  if(pack&&!vehicleClass)lines.unshift(unknown(pack.name,'Fahrzeugklasse bestätigen.'));

  let quote=null;
  if(pack&&vehicleClass){
    // Use the ordinary quote engine for all monetary values. Never carry a historic
    // custom pickup amount into a new suggestion, or guess an unknown place.
    const citySlug=source.citySlug||raw.city_slug||snapshot.citySlug||source.city;
    const distance=source.pickupKm??raw.pickup_distance_km??snapshot.distanceKm;
    const knownCity=cities.find(c=>c.slug===key(citySlug)||key(c.name)===key(citySlug));
    const exception=exceptionPlaces.find(c=>c.slug===key(citySlug)||key(c.name)===key(citySlug));
    const workshop=source.workshop??source.workshopLocation??raw.workshop_location??raw.workshop;
    const note=source.note??raw.note??'';
    // Historical website intake persists the chosen Loßburg workshop and
    // unresolved pickup price as note markers, not structured properties.
    // Treat that evidence only as a blocker, never as an authorization or price.
    const needsManualPickup=source.pickupOnRequest===true||snapshot.pickupOnRequest===true||
      /^Standort: Lo(?:ß|ss)burg\b/im.test(note)||/^Abholung auf Anfrage\b/im.test(note);
    const reviewPickup=pickedUp&&(needsManualPickup||!knownCity&&!exception||Boolean(workshop)&&!['horb','horb-am-neckar','horb am neckar'].includes(key(workshop)));
    const specialPickup=pickedUp&&!reviewPickup&&exception&&pickupExceptions.packages.includes(pack.id)?pickupExceptions.amountCents:null;
    try{
      quote=catalogQuote({packageId:pack.id,classId:vehicleClass.id,extraIds:knownExtras,delivery:pickedUp&&!reviewPickup?'Abholung':'Kunde bringt',...(pickedUp&&!reviewPickup?{citySlug:knownCity?.slug,pickupKm:distance??exception?.distanceKm}:{})},priceState.prices);
    }catch{
      // Invalid inherited location data must not prevent a price for the work itself.
      quote=catalogQuote({packageId:pack.id,classId:vehicleClass.id,extraIds:knownExtras,delivery:'Kunde bringt'},priceState.prices);
      if(pickedUp)lines.push(unknown('Hol- und Bringservice','Abholentfernung und Preis prüfen.'));
    }
    const sourceFor=item=>book[item===pack.id?'packages':'extras'].find(x=>x.id===item)?.origin==='panel'?'Betreiberpreis':'Katalogbasis';
    const reason=item=>sourceFor(item)+' · '+vehicleClass.label+' ('+vehicleClass.factorPercent+' %)';
    lines.unshift({title:pack.name,amountCents:quote.packageCents,reason:reason(pack.id)});
    for(const line of quote.extras){
      lines.push(line.inspect
        ?{...unknown(line.name,'Material oder Aufwand vor Preisfreigabe prüfen.'),referenceCents:line.amountCents}
        :{title:line.name,amountCents:line.amountCents,reason:reason(line.id)});
    }
    for(const extra of extrasById.values())if(extraIncluded(pack.id,extra.id))lines.push({title:extra.name,amountCents:0,reason:'Im Paket enthalten, kein Zuschlag.'});
    if(pickedUp&&!lines.some(line=>line.title==='Hol- und Bringservice')){
      lines.push(reviewPickup||quote.pickupCents===null
        ?unknown('Hol- und Bringservice','Abholort, Werkstatt und Preis prüfen.')
        :{title:'Hol- und Bringservice',amountCents:specialPickup??quote.pickupCents,reason:specialPickup!==null?'Veröffentlichter Ortsfestpreis für Classic oder Signature ab Horb.':quote.pickupIncluded?'Im Paket enthalten.':'Berechnung nach Katalog ('+quote.distanceKm+' km).'});
    }
  }else{
    for(const extra of extrasById.values())lines.push(unknown(extra.name,'Paket, Fahrzeugklasse und Eignung prüfen.'));
    if(pickedUp)lines.push(unknown('Hol- und Bringservice','Abholort, Werkstatt und Preis prüfen.'));
  }
  if(!hasDelivery)lines.push(unknown('Übergabe','Selbstanlieferung oder Abholung klären.'));
  const ready=Boolean(quote)&&lines.every(line=>line.amountCents!==null);
  const knownSubtotalCents=lines.reduce((sum,line)=>sum+(line.amountCents??0),0);
  // Catalog duration equals the existing appointment form's planning block.
  // Never reuse client-submitted duration or infer timing for partner services.
  const baseMinutes=planningMinutes(pack),planning={baseMinutes,source:baseMinutes===null?null:'package-catalog',
    additionalWorkTimeUnconfirmed:requested.some(name=>!(name==='Fahrzeugaufbereitung'&&pack))||
      selectedExtras.some(name=>{const extra=extras.find(item=>item.id===name||item.name===name);return !pack||!extra||!extraIncluded(pack.id,extra.id);}),
    pickupTimeUnconfirmed:pickedUp||!hasDelivery};
  return {lines,knownSubtotalCents,totalCents:ready?knownSubtotalCents:null,planning};
}
