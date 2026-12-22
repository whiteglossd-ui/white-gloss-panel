import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogQuote,manualCatalogSource,packageLineCents,extraAmounts,followCatalog,extrasEstimate,unroundedCents,extraIncluded,catalogIdFor,pickupLabel,packages,extras,vehicleClasses,cities} from '../src/catalog.mjs';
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
// Positionen eines Formulars: [Kennung im Katalog, Betrag in Euro]. Die erste ohne Betrag „null“ ist das Paket.
const state=(packageId,classId,packageEur,extraLines=[])=>({packageId,classId,lines:[{id:'package',kind:'package',catalogId:packageId,amountCents:packageEur*100},
  ...extraLines.map(([id,eur])=>({id:'extra-'+id,kind:'extra',catalogId:id,amountCents:eur*100}))]});
const euros=lines=>lines.map(line=>line.amountCents/100);
const sum=lines=>euros(lines).reduce((total,value)=>total+value,0);
test('V10: Paketzeile folgt den Extras, damit Paket + Extras denselben Preis ergeben wie catalogQuote',()=>{
  const before=state('basis','kompakt',169),after=state('basis','kompakt',169,[['dachhimmel',39]]);
  const lines=followCatalog(before,after);
  assert.deepEqual(euros(lines),[170,39]);assert.equal(sum(lines),209,'169 + 39 = 208 → 209');
  // Hin und zurück: ohne das Extra gilt wieder der Paketpreis.
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',170,[['dachhimmel',39]]),state('basis','kompakt',170))),[169]);
  // Jede Kombination einzeln hinzugefügt endet beim Betrag des Katalogs.
  for(const pack of packages)for(const klass of vehicleClasses){
    const ids=extras.filter(extra=>extra.requestable).map(extra=>extra.id);
    let current=state(pack.id,klass.id,packageLineCents(pack,klass)/100);
    for(const [index,id] of ids.entries()){
      const next={...current,lines:[...current.lines,{id:'extra-'+id,kind:'extra',catalogId:id,amountCents:0}]};
      current={...next,lines:followCatalog(current,next)};
      assert.equal(sum(current.lines)*100,catalogQuote(selection({packageId:pack.id,classId:klass.id,extraIds:ids.slice(0,index+1)})).totalCents,[pack.id,klass.id,id].join(' '));
    }
  }
});
test('V10: Alcantara und Dachhimmel im Formular: nur der höhere Betrag, der andere kommt beim Entfernen zurück',()=>{
  const roof=state('basis','kompakt',170,[['dachhimmel',39]]);
  const both=followCatalog(roof,state('basis','kompakt',170,[['dachhimmel',39],['alcantara',99]]));
  assert.deepEqual(euros(both),[170,0,99]);assert.equal(sum(both),269);
  assert.deepEqual(euros(followCatalog({...roof,lines:both},{...roof,lines:both.filter(line=>line.catalogId!=='alcantara')})),[170,39]);
  // Ein von Hand gesetzter Betrag bleibt; das neue Extra zählt nur noch mit dem Unterschied zum höheren Betrag.
  const strong=state('basis','kompakt',169,[['dachhimmel',139]]);
  assert.deepEqual(euros(followCatalog(strong,state('basis','kompakt',169,[['dachhimmel',139],['alcantara',99]]))).slice(1),[139,0]);
  const light=state('basis','kompakt',169,[['dachhimmel',45]]);
  assert.deepEqual(euros(followCatalog(light,state('basis','kompakt',169,[['dachhimmel',45],['alcantara',99]]))).slice(1),[45,54]);
});
test('von Hand gesetzte Beträge überschreibt das Formular nie; Klasse und Paket wirken nur auf Katalogpreise',()=>{
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',200),state('basis','kompakt',200,[['dachhimmel',39]]))),[200,39],'Paketpreis von Hand');
  // Extra von Hand auf 45 € geändert: Das Paket stand auf Katalogpreis und rundet neu, 169 + 45 = 214 → 219.
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',170,[['dachhimmel',39]]),state('basis','kompakt',170,[['dachhimmel',45]]))),[174,45]);
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',170,[['dachhimmel',39]]),state('basis','suv',170,[['dachhimmel',39]]))),[210,39],'211,25 + 39 = 250,25 → 249');
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',200),state('basis','suv',200))),[200]);
  // Ceramic enthält Scheibenversiegelung und Lederpflege: beim Wechsel 0 €, beim Wechsel zurück wieder der Katalogpreis.
  const signature=state('premium','kompakt',380,[['glas',99]]);
  const ceramic=followCatalog(signature,{...signature,packageId:'keramik',lines:[{id:'neu',kind:'package',catalogId:'keramik',amountCents:0},signature.lines[1]]});
  assert.deepEqual(euros(ceramic),[899,0]);
  assert.deepEqual(euros(followCatalog({packageId:'keramik',classId:'kompakt',lines:ceramic},{packageId:'premium',classId:'kompakt',lines:[{id:'neu2',kind:'package',catalogId:'premium',amountCents:0},ceramic[1]]})),[380,99]);
  // Positionen ohne Katalogkennung, eigene Leistungen, Abholung und gerade ungültige Eingaben bleiben unberührt.
  const foreign={packageId:undefined,classId:'suv',lines:[{id:'package',kind:'package',amountCents:30900},{id:'extra-0',kind:'extra',amountCents:0},{id:'c',kind:'custom',amountCents:1250},{id:'pickup',kind:'pickup',amountCents:4000}]};
  assert.deepEqual(followCatalog(foreign,foreign),foreign.lines);
  const typing=state('basis','kompakt',170,[['dachhimmel',39]]);typing.lines[1].amountCents=null;
  assert.deepEqual(followCatalog(typing,typing).map(line=>line.amountCents),[17000,null]);
});
test('Kennungen des Konfigurators führen zu den Positionen dieses Katalogs',()=>{
  assert.deepEqual(['kleinwagen','kompakt','mittelklasse','van_transporter','suv','luxus','oldtimer',undefined].map(id=>catalogIdFor('classes',id)),['kompakt','kompakt','suv','transporter','suv',undefined,undefined,undefined]);
  assert.deepEqual(['classic','signature','ceramic','leasing','basis'].map(id=>catalogIdFor('packages',id)),['basis','premium','keramik',undefined,'basis']);
  assert.deepEqual(['tierhaare','geruch','dachhimmel','lederpflege','alcantara','felgen_ceramic','politur_dreistufig','polymer','ozon'].map(id=>catalogIdFor('extras',id)),['tierhaar','ozon','dachhimmel','leder','alcantara','felgen',undefined,undefined,'ozon']);
});
test('Konfigurator-Gesamtpreis: Mit einem weiteren Extra endet auch dieser Preis auf 9; ohne Preis entsteht keiner',()=>{
  const order=(amount,extraLines=[],base=309)=>({...state('basis','suv',amount,extraLines),baseCents:base*100});
  assert.deepEqual(euros(followCatalog(order(309),order(309,[['dachhimmel',39]]))),[310,39],'309 + 39 = 348 → 349');
  assert.deepEqual(euros(followCatalog(order(310,[['dachhimmel',39]]),order(310))),[309]);
  assert.deepEqual(euros(followCatalog(order(320),order(320,[['dachhimmel',39]]))),[320,39],'vom Betreiber geändert: bleibt');
  assert.deepEqual(euros(followCatalog(order(309),{...order(309),classId:'transporter'})),[309],'Klasse ändert den Konfigurator-Preis nicht');
  assert.deepEqual(euros(followCatalog(order(0,[],0),order(0,[['ozon',50]],0))),[0,50],'„Preis nach Prüfung“ bleibt offen');
});
test('Kundenportal: Schätzung ist genau der Preis, den das ergänzte Angebot im Preisformular bekommt',()=>{
  const offered=extras.filter(extra=>extra.requestable).map(({id,priceCents})=>({id,priceCents})),area=['alcantara','dachhimmel'];
  const wishes=[['alcantara','dachhimmel'],['alcantara'],['dachhimmel'],['ozon','tierhaar'],['dachhimmel','motor','alcantara','leder']];
  // Gebucht: nichts, Dachhimmel zum Katalogpreis, Dachhimmel von Hand; Paket auf Katalogpreis oder mit eigenem Betrag.
  for(const pack of packages)for(const klass of vehicleClasses)for(const booked of [[],[['dachhimmel',39]],[['dachhimmel',139]],[['alcantara',99]]])for(const own of [false,true]){
    const extrasCents=booked.reduce((sum,[,eur])=>sum+eur*100,0),packageCents=own?33333:packageLineCents(pack,klass,extrasCents);
    const before=state(pack.id,klass.id,packageCents/100,booked);before.lines.push({id:'pickup',kind:'pickup',amountCents:4000});
    const totalCents=before.lines.reduce((sum,line)=>sum+line.amountCents,0),unrounded=unroundedCents(before);
    assert.equal(unrounded===null,own,'nur Katalogpreise werden neu gerundet');
    const base={totalCents,areaCents:extrasCents,unroundedCents:unrounded,otherCents:4000};
    for(const wish of wishes){
      // Das Portal bietet weder Gebuchtes noch im Paket Enthaltenes an (availableExtras).
      const chosen=offered.filter(item=>wish.includes(item.id)&&!extraIncluded(pack.id,item.id)&&!booked.some(([id])=>id===item.id));
      const after=followCatalog(before,{...before,lines:[...before.lines,...chosen.map(item=>({id:'wunsch-'+item.id,kind:'extra',catalogId:item.id,amountCents:item.priceCents}))]});
      const estimate=extrasEstimate(chosen,base),label=[pack.id,klass.id,JSON.stringify(booked),own,wish].join(' ');
      assert.equal(estimate.totalCents,after.reduce((sum,line)=>sum+line.amountCents,0),label);
      assert.equal(estimate.extraCents,estimate.amounts.reduce((sum,value)=>sum+value,0),label);
      const areaTotal=after.filter(line=>area.includes(line.catalogId)).reduce((sum,line)=>sum+line.amountCents,0);
      if(!booked.length&&wish.length===2&&wish.includes('alcantara')&&wish.includes('dachhimmel'))assert.equal(areaTotal,9900,'Höchstbetrag 99 €');
    }
  }
  // Noch kein Angebot: nur der Aufpreis, kein Gesamtpreis. Schon angefragter Dachhimmel zählt mit seinem Betrag.
  assert.deepEqual(extrasEstimate([{id:'alcantara',priceCents:9900},{id:'dachhimmel',priceCents:3900}],{totalCents:null,areaCents:0,unroundedCents:null,otherCents:0}),{amounts:[9900,0],extraCents:9900,totalCents:null});
  assert.equal(extrasEstimate([{id:'alcantara',priceCents:9900}],{totalCents:null,areaCents:3900,unroundedCents:null,otherCents:0}).extraCents,6000);
});
