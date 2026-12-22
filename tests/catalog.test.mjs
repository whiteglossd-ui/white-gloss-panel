import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogQuote,manualCatalogSource,packageLineCents,extraAmounts,pickupLabel,packages,extras,vehicleClasses,cities} from '../src/catalog.mjs';
import {roundToNine} from '../src/price-engine-v10.mjs';
const selection=(data={})=>({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Kunde bringt',...data});
const total=data=>catalogQuote(selection(data)).totalCents/100;
test('V10: Paketpreise je Fahrzeugklasse wie auf der Webseite, ganze Euro mit Endziffer 9',()=>{
  const prices=Object.fromEntries(packages.map(pack=>[pack.id,vehicleClasses.map(klass=>total({packageId:pack.id,classId:klass.id}))]));
  assert.deepEqual(prices,{basis:[169,209,259],premium:[379,469,589],keramik:[899,1119,1389]});
});
test('V10: Rundung im Katalog ist genau roundToNine der Preis-Engine',()=>{
  const probe=(cents,extrasCents)=>packageLineCents({id:'probe',priceCents:cents},{factorPercent:100},extrasCents)+extrasCents;
  for(let cents=1;cents<=200000;cents+=7)assert.equal(probe(cents,0),roundToNine(cents)*100,String(cents));
  // Gleichstand (…4,00) geht nach oben, kleinster Preis ist 9 €.
  for(const cents of [1,899,900,1399,1400,1401,17399,17400,17401,89900,90400])assert.equal(probe(cents,0),roundToNine(cents)*100,String(cents));
  for(const pack of packages)for(const klass of vehicleClasses)for(const extrasCents of [0,3000,3900,9900,24800]){
    const raw=Math.round(pack.priceCents*klass.factorPercent/100)+extrasCents;
    assert.equal(packageLineCents(pack,klass,extrasCents)+extrasCents,roundToNine(raw)*100,[pack.id,klass.id,extrasCents].join(' '));
  }
});
test('V10: Extras ohne Größenfaktor, die Rundung liegt auf der Paketzeile',()=>{
  const q=catalogQuote(selection({classId:'suv',extraIds:['ozon','tierhaar'],delivery:'Abholung',citySlug:'freudenstadt'}));
  assert.deepEqual(q.extras.map(e=>[e.id,e.amountCents]),[['ozon',5000],['tierhaar',3000]]);
  assert.equal(q.extrasCents,8000);assert.equal(q.packageCents,20900);assert.equal(q.totalCents,28900);
  assert.equal(q.packageCents+q.extrasCents+q.pickupCents,q.totalCents);
  const signature=catalogQuote(selection({packageId:'premium',classId:'suv',extraIds:['glas']}));
  assert.equal(signature.packageCents,47000);assert.equal(signature.totalCents,56900,'473,75 + 99 = 572,75 → 569');
});
test('V10: Alcantara und Dachhimmel zählen nur einmal, der höhere Betrag gilt',()=>{
  const q=catalogQuote(selection({extraIds:['dachhimmel','alcantara']}));
  assert.deepEqual(q.extras.map(e=>[e.id,e.amountCents]),[['dachhimmel',0],['alcantara',9900]]);assert.equal(q.extrasCents,9900);
  assert.deepEqual([...extraAmounts(['alcantara','dachhimmel'],{dachhimmel:13900})],[['alcantara',0],['dachhimmel',13900]]);
  assert.deepEqual([...extraAmounts(['dachhimmel'])],[['dachhimmel',3900]]);
});
test('Extras kosten so viel wie auf der Webseite',()=>{
  assert.deepEqual(Object.fromEntries(extras.map(e=>[e.id,e.priceCents/100])),{felgen:119,ozon:50,motor:99,leder:149,alcantara:99,dachhimmel:39,scheinwerfer:99,glas:99,'keramik-ultra':699,cabrio:179,tierhaar:30,'leder-repair':139,'stoff-loch':119});
});
test('included Keramik options never cause double charges',()=>{
  const q=catalogQuote(selection({packageId:'keramik',extraIds:['glas','leder','ozon','ozon'],delivery:'Abholung',citySlug:'lossburg'}));
  assert.equal(q.totalCents,94900);assert.equal(q.pickupIncluded,true);assert.deepEqual(q.extras.map(e=>e.id),['ozon']);
});
test('Hol- und Bringservice: neun Orte kostenlos, alle anderen nach Entfernung, für jedes Paket gleich',()=>{
  assert.deepEqual(cities.filter(city=>city.freePickup).map(city=>city.slug).sort(),['alpirsbach','dornstetten','empfingen','freudenstadt','horb-am-neckar','lossburg','schopfloch','sulz-am-neckar','voehringen']);
  assert.equal(cities.length,22);
  for(const pack of packages)for(const city of cities){
    const q=catalogQuote(selection({packageId:pack.id,delivery:'Abholung',citySlug:city.slug})),label=pack.id+' '+city.slug;
    assert.equal(q.pickupIncluded,city.freePickup===true,label);assert.equal(q.pickupOnRequest,city.freePickup!==true,label);
    assert.equal(q.pickupCents,city.freePickup?0:null,label);assert.equal(q.totalCents,city.freePickup?pack.priceCents:null,label);
    assert.equal(q.city,city.name);assert.equal(q.distanceKm,city.km);
  }
  assert.equal(pickupLabel(cities.find(city=>city.slug==='lossburg')),'Loßburg · kostenlos');
  assert.equal(pickupLabel(cities.find(city=>city.slug==='calw')),'Calw · Preis nach Entfernung (40 km)');
  assert.equal(pickupLabel(cities.find(city=>city.slug==='baiersbronn')),'Baiersbronn · Preis nach Entfernung');
});
test('eine Kilometerzahl allein ergibt keinen Preis; der eigene Abholpreis kommt vom Betreiber',()=>{
  for(const km of [0,3,10,50,80])assert.equal(catalogQuote(selection({delivery:'Abholung',pickupKm:km})).totalCents,null,String(km));
  const onRequest=manualCatalogSource(selection({delivery:'Abholung',pickupKm:50.1}));assert.equal(onRequest.pickupOnRequest,true);assert.equal(onRequest.pickupCents,0);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',pickupKm:''})).pickupOnRequest,true);assert.throws(()=>manualCatalogSource(selection({delivery:'Abholung',pickupKm:-1})),/Abholentfernung/);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',pickupKm:80,customPickupCents:9500})).amountCents,26400);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',citySlug:'nagold',customPickupCents:6000})).amountCents,22900);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',citySlug:'sulz-am-neckar',customPickupCents:6000})).amountCents,16900,'kostenloser Ort bleibt kostenlos');
  assert.equal(catalogQuote(selection({delivery:'Abholung',pickupKm:''})).pickupOnRequest,true);assert.throws(()=>catalogQuote(selection({delivery:'Abholung',pickupKm:'abc'})),/entfernung/i);
  assert.throws(()=>catalogQuote(selection({delivery:'Abholung',pickupKm:100,customPickupCents:99.5})),/ganzen Cent/);
});
test('unavailable or unknown catalogue selections are rejected',()=>{
  assert.throws(()=>catalogQuote(selection({extraIds:['scheinwerfer']})),/nicht buchbar/);
  assert.throws(()=>catalogQuote(selection({packageId:'unknown'})),/Paket/);
  assert.throws(()=>catalogQuote(selection({extraIds:['unknown']})),/unbekannt/);
  assert.throws(()=>catalogQuote(selection({citySlug:'unknown',delivery:'Abholung'})),/Abholort/);
});
test('kein Paket verspricht noch einen Abholradius',()=>{
  assert.doesNotMatch(JSON.stringify(packages),/\d+ km|includesPickup/);
});
