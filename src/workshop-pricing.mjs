import {pickupNotedOpen} from './assessment.mjs';
import {catalogCheckedAt, catalogPrice, catalogQuote, classFactor, extraIncluded, extras, findPackage, ownClassPrice, packageLineCents, packageMinutes, packages, pickupCities, pickupForPackage, vehicleClasses} from './catalog.mjs';

const key=value=>typeof value==='string'?value.trim().toLocaleLowerCase('de'):'';
const planningMinutes=pack=>pack&&Object.hasOwn(packageMinutes,pack.id)&&Number.isSafeInteger(packageMinutes[pack.id])&&packageMinutes[pack.id]>0?packageMinutes[pack.id]:null;

const ORIGIN_LABEL={panel:'Betreiberpreis',published:'Veröffentlichter Preis',baseline:'Katalogbasis'};
// The price editors remain the only writers. priceState = readServicePrices: own prices („Dienstleistungen“) win over the
// published release, which wins over the repository's checked baseline.
export function workshopBook({prices={},version=null,updatedAt=null,own=prices,published={},rules=null,revision=null}={}){
  const has=(list,item)=>Object.hasOwn(list,item.id);
  const entry=item=>({id:item.id,title:item.name,amountCents:catalogPrice(item,prices),origin:has(own,item)?'panel':has(published,item)?'published':'baseline'});
  return {catalogCheckedAt,version,updatedAt,...(revision?{revision}:{}),
    packages:packages.map(item=>({...entry(item),planningMinutes:planningMinutes(item)})),
    classes:vehicleClasses.map(item=>({id:item.id,label:item.label,factorPercent:classFactor(item,rules)})),
    extras:extras.filter(item=>item.requestable&&!item.retired).map(item=>({...entry(item),inspectionRequired:item.inspect})),
    pickup:{freePlaces:pickupCities(rules).filter(city=>city.freePickup).map(city=>city.name),otherPlaces:'Preis nach Entfernung ab Horb am Neckar, ohne festen Tarif'},
    partnerServices:['Dellenentfernung','Smart Repair','Lackierarbeiten','Folierung','Felgenreparatur','Brandlochreparatur','Scheinwerferprüfung durch Meisterpartner'],
  };
}
const list=(...lists)=>[...new Set(lists.flatMap(items=>Array.isArray(items)?items:[]).filter(x=>typeof x==='string').map(x=>x.trim()).filter(Boolean))].slice(0,40);
const unknown=(title,reason)=>({title,amountCents:null,reason});

// Preis-Konfigurator (V10): Preis aus der Anfrage übernehmen, nie mit den alten Katalogpreisen neu rechnen.
function konfiguratorProposal(source){
  const total=source.amountCents>0?source.amountCents:null,title=source.package||'Aufbereitung';
  const lines=[total===null?unknown(title,'Preis nach persönlicher Prüfung festlegen.'):{title,amountCents:total,reason:'Gesamtpreis laut Konfigurator mit Zustand, Fahrzeuggröße und Extras. Vor Freigabe prüfen.'}];
  for(const name of list(source.extras))lines.push((source.offeneExtras??[]).includes(name)?unknown(name,'Nicht in der Summe des Konfigurators. Preis nach Prüfung festlegen.'):total===null?unknown(name,'Preis nach persönlicher Prüfung festlegen.'):{title:name,amountCents:0,reason:'Im Gesamtpreis laut Konfigurator enthalten.'});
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
    const knownCity=pickupCities(priceState.rules).find(c=>c.slug===key(citySlug)||key(c.name)===key(citySlug));
    const workshop=source.workshop??source.workshopLocation??raw.workshop_location??raw.workshop;
    const note=source.note??raw.note??'';
    // Historical website intake persists the chosen Loßburg workshop and
    // unresolved pickup price as note markers, not structured properties.
    // Treat that evidence only as a blocker, never as an authorization or price.
    const needsManualPickup=source.pickupOnRequest===true||snapshot.pickupOnRequest===true||
      pickupNotedOpen(note);
    const reviewPickup=pickedUp&&(needsManualPickup||!knownCity||!pickupForPackage(pack.id,priceState.rules)||Boolean(workshop)&&!['horb','horb-am-neckar','horb am neckar'].includes(key(workshop)));
    quote=catalogQuote({packageId:pack.id,classId:vehicleClass.id,extraIds:knownExtras,...(pickedUp&&!reviewPickup?{delivery:'Abholung',citySlug:knownCity.slug}:{delivery:'Kunde bringt'})},priceState.prices,priceState.rules);
    const sourceFor=item=>ORIGIN_LABEL[book[item===pack.id?'packages':'extras'].find(x=>x.id===item)?.origin??'baseline'];
    // Alcantara und Dachhimmel: Der niedrigere Betrag entfällt, dafür ist keine Prüfung nötig.
    const sameArea=line=>line.amountCents===0&&['alcantara','dachhimmel'].includes(line.id)&&['alcantara','dachhimmel'].every(id=>knownExtras.includes(id));
    // Extras, die erst geprüft werden, zählen nicht zum bekannten Teil. Die 9er-Rundung liegt deshalb auf Paket + festen Extras.
    const fixedCents=quote.extras.filter(line=>!line.inspect||sameArea(line)).reduce((sum,line)=>sum+line.amountCents,0);
    lines.unshift({title:pack.name,amountCents:packageLineCents(pack,vehicleClass,fixedCents,priceState.prices,priceState.rules),reason:sourceFor(pack.id)+' · '+vehicleClass.label+' ('+(ownClassPrice(pack,vehicleClass,priceState.rules)===null?classFactor(vehicleClass,priceState.rules)+' %':'eigener Klassenpreis')+'), gerundet auf Endziffer 9'});
    for(const line of quote.extras){
      lines.push(sameArea(line)?{title:line.name,amountCents:0,reason:'Gleiche Fläche möglich: Von Alcantara und Dachhimmel zählt nur der höhere Betrag.'}
        :line.inspect?{...unknown(line.name,'Material oder Aufwand vor Preisfreigabe prüfen.'),referenceCents:line.amountCents}
        :{title:line.name,amountCents:line.amountCents,reason:sourceFor(line.id)+' · in jeder Fahrzeugklasse gleich'});
    }
    for(const extra of extrasById.values())if(extraIncluded(pack.id,extra.id,priceState.rules))lines.push({title:extra.name,amountCents:0,reason:'Im Paket enthalten, kein Zuschlag.'});
    if(pickedUp)lines.push(reviewPickup?unknown('Hol- und Bringservice',pickupForPackage(pack.id,priceState.rules)?'Abholort, Werkstatt und Preis prüfen.':'Im Paket nicht enthalten. Kunde bringt das Auto oder Preis für die Abholung festlegen.')
      :quote.pickupIncluded?{title:'Hol- und Bringservice',amountCents:0,reason:'Kostenlos in '+knownCity.name+'.'}
      :unknown('Hol- und Bringservice','Preis nach Entfernung ab Horb am Neckar festlegen.'));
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
      selectedExtras.some(name=>{const extra=extras.find(item=>item.id===name||item.name===name);return !pack||!extra||!extraIncluded(pack.id,extra.id,priceState.rules);}),
    pickupTimeUnconfirmed:pickedUp||!hasDelivery};
  return {lines,knownSubtotalCents,totalCents:ready?knownSubtotalCents:null,planning};
}
