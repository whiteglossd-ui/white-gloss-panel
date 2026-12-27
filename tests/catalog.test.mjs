import test from 'node:test';
import assert from 'node:assert/strict';
import {pickupForPackage,GARANTIE_HIGH_END,catalogQuote,manualCatalogSource,packageLineCents,extraAmounts,followCatalog,extrasEstimate,unroundedCents,extraIncluded,catalogIdFor,pickupLabel,packages,extras,vehicleClasses,findVehicleClass,cities} from '../src/catalog.mjs';
import {roundToNine} from '../src/price-engine-v10.mjs';
const selection=(data={})=>({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Kunde bringt',...data});
const total=data=>catalogQuote(selection(data)).totalCents/100;
test('V10: Paketpreise je Fahrzeugklasse wie auf der Webseite, ganze Euro mit Endziffer 9',()=>{
  const prices=Object.fromEntries(packages.map(pack=>[pack.id,vehicleClasses.map(klass=>total({packageId:pack.id,classId:klass.id}))]));
  assert.deepEqual(prices,{basis:[169,209,259],premium:[379,469,589],keramik:[599,749,929],highend:[1199,1499,1859]});
});
test('V10: Rundung im Katalog ist genau roundToNine der Preis-Engine',()=>{
  const probe=(cents,extrasCents)=>packageLineCents({id:'probe',priceCents:cents},{factorPercent:100},extrasCents)+extrasCents;
  for(let cents=1;cents<=200000;cents+=7)assert.equal(probe(cents,0),roundToNine(cents)*100,String(cents));
  // Gleichstand (…4,00) geht nach oben, kleinster Preis ist 9 €.
  for(const cents of [1,899,900,1399,1400,1401,17399,17400,17401,89900,90400])assert.equal(probe(cents,0),roundToNine(cents)*100,String(cents));
  // Erst der Paketpreis auf 9, dann die Extras; ist deren Summe kein runder Zehner, gleicht die Paketzeile aus.
  for(const pack of packages)for(const klass of vehicleClasses)for(const extrasCents of [0,3000,3900,10000,24800]){
    const base=roundToNine(Math.round(pack.priceCents*klass.factorPercent/100))*100;
    assert.equal(packageLineCents(pack,klass,extrasCents)+extrasCents,roundToNine(base+extrasCents)*100,[pack.id,klass.id,extrasCents].join(' '));
  }
});
test('V10: Extras ohne Größenfaktor, die Rundung liegt auf der Paketzeile',()=>{
  const q=catalogQuote(selection({classId:'suv',extraIds:['ozon','tierhaar'],packageId:'premium',delivery:'Abholung',citySlug:'freudenstadt'}));
  assert.deepEqual(q.extras.map(e=>[e.id,e.amountCents]),[['ozon',5000],['tierhaar',6000]]);
  assert.equal(q.extrasCents,11000);assert.equal(q.packageCents,46900);assert.equal(q.totalCents,57900);
  assert.equal(q.packageCents+q.extrasCents+q.pickupCents,q.totalCents);
  const signature=catalogQuote(selection({packageId:'premium',classId:'suv',extraIds:['glas']}));
  assert.equal(signature.packageCents,46900);assert.equal(signature.totalCents,52900,'469 + 60');
});
test('V10: Alcantara und Dachhimmel zählen nur einmal, der höhere Betrag gilt',()=>{
  const q=catalogQuote(selection({extraIds:['dachhimmel','alcantara']}));
  assert.deepEqual(q.extras.map(e=>[e.id,e.amountCents]),[['dachhimmel',0],['alcantara',10000]]);assert.equal(q.extrasCents,10000);
  assert.deepEqual([...extraAmounts(['alcantara','dachhimmel'],{dachhimmel:14000})],[['alcantara',0],['dachhimmel',14000]]);
  assert.deepEqual([...extraAmounts(['dachhimmel'])],[['dachhimmel',8000]]);
});
test('Extras kosten so viel wie auf der Webseite',()=>{
  assert.deepEqual(Object.fromEntries(extras.map(e=>[e.id,e.priceCents/100])),{felgen:120,ozon:50,motor:100,leder:150,alcantara:100,dachhimmel:80,kunststoff:40,'leder-farbe':100,scheinwerfer:99,glas:60,'keramik-ultra':699,cabrio:180,'cabrio-reinigung':100,tierhaar:60,'leder-repair':140,'stoff-loch':120});
});
test('Extras, die ein Paket schon enthält, werden nie doppelt berechnet',()=>{
  const ids=['glas','leder','ozon','ozon','tierhaar','dachhimmel'],data={extraIds:ids,delivery:'Abholung',citySlug:'lossburg'};
  const highend=catalogQuote(selection({packageId:'highend',...data}));
  assert.equal(highend.totalCents,119900);assert.equal(highend.pickupIncluded,true);assert.deepEqual(highend.extras,[]);
  // Lars, 24.12.2026: Glasversiegelung und Lederpflege sind bei Ceramic nicht enthalten.
  assert.equal(catalogQuote(selection({packageId:'keramik',...data})).totalCents,(599+60+150+50+60+80)*100);
  assert.equal(extraIncluded('premium','kunststoff'),true);
});
test('Hol- und Bringservice ab Signature: 18 Orte kostenlos, alle anderen nach Entfernung; Classic wird gebracht',()=>{
  assert.deepEqual(cities.filter(city=>city.freePickup).map(city=>city.slug).sort(),['alpirsbach','bad-rippoldsau-schapbach','baiersbronn','dornstetten','empfingen','eutingen-im-gaeu','freudenstadt','glatten','groembach','horb-am-neckar','lossburg','pfalzgrafenweiler','schopfloch','seewald','sulz-am-neckar','voehringen','waldachtal','woernersberg']);
  assert.equal(cities.length,30);
  assert.deepEqual(packages.filter(pack=>pickupForPackage(pack.id)).map(pack=>pack.id),['premium','keramik','highend']);
  assert.equal(pickupForPackage('basis',{holBring:['basis']}),true,'kommt aus der veröffentlichten Fassung');
  for(const pack of packages)for(const city of cities){
    const free=city.freePickup===true&&pack.id!=='basis';
    const q=catalogQuote(selection({packageId:pack.id,delivery:'Abholung',citySlug:city.slug})),label=pack.id+' '+city.slug;
    assert.equal(q.pickupIncluded,free,label);assert.equal(q.pickupOnRequest,!free,label);
    assert.equal(q.pickupCents,free?0:null,label);assert.equal(q.totalCents,free?pack.priceCents:null,label);
    assert.equal(q.city,city.name);assert.equal(q.distanceKm,city.km);
  }
  assert.equal(pickupLabel(cities.find(city=>city.slug==='lossburg')),'Loßburg · kostenlos');
  assert.equal(pickupLabel(cities.find(city=>city.slug==='calw')),'Calw · Preis nach Entfernung (40 km)');
  assert.equal(pickupLabel(cities.find(city=>city.slug==='baiersbronn')),'Baiersbronn · kostenlos');
});
test('Garantie High End: Wortlaut im Katalog gleich dem Startwert des Angebots',async()=>{
  const {ANGEBOT_V10}=await import('../src/konfigurator-angebot.mjs');
  assert.equal(ANGEBOT_V10.pakete.find(item=>item.id==='high_end').garantie,GARANTIE_HIGH_END);
  assert.deepEqual(ANGEBOT_V10.pakete.filter(item=>item.garantie).map(item=>item.id),['high_end']);
});
test('eine Kilometerzahl allein ergibt keinen Preis; der eigene Abholpreis kommt vom Betreiber',()=>{
  for(const km of [0,3,10,50,80])assert.equal(catalogQuote(selection({delivery:'Abholung',pickupKm:km})).totalCents,null,String(km));
  const onRequest=manualCatalogSource(selection({delivery:'Abholung',pickupKm:50.1}));assert.equal(onRequest.pickupOnRequest,true);assert.equal(onRequest.pickupCents,0);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',pickupKm:''})).pickupOnRequest,true);assert.throws(()=>manualCatalogSource(selection({delivery:'Abholung',pickupKm:-1})),/Abholentfernung/);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',pickupKm:80,customPickupCents:9500})).amountCents,26400);
  assert.equal(manualCatalogSource(selection({delivery:'Abholung',citySlug:'nagold',customPickupCents:6000})).amountCents,22900);
  assert.equal(manualCatalogSource(selection({packageId:'premium',delivery:'Abholung',citySlug:'sulz-am-neckar',customPickupCents:6000})).amountCents,37900,'kostenloser Ort bleibt kostenlos');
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
  const before=state('basis','kompakt',169),after=state('basis','kompakt',169,[['dachhimmel',80]]);
  const lines=followCatalog(before,after);
  assert.deepEqual(euros(lines),[169,80]);assert.equal(sum(lines),249,'169 + 80');
  // Trägt Lars einen Betrag ein, der kein runder Zehner ist, endet die Summe trotzdem auf 9.
  assert.deepEqual(euros(followCatalog(before,state('basis','kompakt',169,[['dachhimmel',0]]),{dachhimmel:3500})),[174,35]);
  // Hin und zurück: ohne das Extra gilt wieder der Paketpreis.
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',169,[['dachhimmel',80]]),state('basis','kompakt',169))),[169]);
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
  const roof=state('basis','kompakt',169,[['dachhimmel',80]]);
  const both=followCatalog(roof,state('basis','kompakt',169,[['dachhimmel',80],['alcantara',100]]));
  assert.deepEqual(euros(both),[169,0,100]);assert.equal(sum(both),269);
  assert.deepEqual(euros(followCatalog({...roof,lines:both},{...roof,lines:both.filter(line=>line.catalogId!=='alcantara')})),[169,80]);
  // Ein von Hand gesetzter Betrag bleibt; das neue Extra zählt nur noch mit dem Unterschied zum höheren Betrag.
  const strong=state('basis','kompakt',169,[['dachhimmel',140]]);
  assert.deepEqual(euros(followCatalog(strong,state('basis','kompakt',169,[['dachhimmel',140],['alcantara',100]]))).slice(1),[140,0]);
  const light=state('basis','kompakt',169,[['dachhimmel',45]]);
  assert.deepEqual(euros(followCatalog(light,state('basis','kompakt',169,[['dachhimmel',45],['alcantara',100]]))).slice(1),[45,55]);
});
test('von Hand gesetzte Beträge überschreibt das Formular nie; Klasse und Paket wirken nur auf Katalogpreise',()=>{
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',200),state('basis','kompakt',200,[['dachhimmel',80]]))),[200,80],'Paketpreis von Hand');
  // Extra von Hand auf 45 € geändert: Das Paket stand auf Katalogpreis und rundet neu, 169 + 45 = 214 → 219.
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',169,[['dachhimmel',80]]),state('basis','kompakt',169,[['dachhimmel',45]]))),[174,45]);
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',169,[['dachhimmel',80]]),state('basis','suv',169,[['dachhimmel',80]]))),[209,80]);
  assert.deepEqual(euros(followCatalog(state('basis','kompakt',200),state('basis','suv',200))),[200]);
  // High End enthält die Scheibenversiegelung: beim Wechsel 0 €, beim Wechsel zurück wieder der Katalogpreis.
  const signature=state('premium','kompakt',379,[['glas',60]]);
  const highend=followCatalog(signature,{...signature,packageId:'highend',lines:[{id:'neu',kind:'package',catalogId:'highend',amountCents:0},signature.lines[1]]});
  assert.deepEqual(euros(highend),[1199,0]);
  assert.deepEqual(euros(followCatalog({packageId:'highend',classId:'kompakt',lines:highend},{packageId:'premium',classId:'kompakt',lines:[{id:'neu2',kind:'package',catalogId:'premium',amountCents:0},highend[1]]})),[379,60]);
  // Positionen ohne Katalogkennung, eigene Leistungen, Abholung und gerade ungültige Eingaben bleiben unberührt.
  const foreign={packageId:undefined,classId:'suv',lines:[{id:'package',kind:'package',amountCents:30900},{id:'extra-0',kind:'extra',amountCents:0},{id:'c',kind:'custom',amountCents:1250},{id:'pickup',kind:'pickup',amountCents:4000}]};
  assert.deepEqual(followCatalog(foreign,foreign),foreign.lines);
  const typing=state('basis','kompakt',169,[['dachhimmel',80]]);typing.lines[1].amountCents=null;
  assert.deepEqual(followCatalog(typing,typing).map(line=>line.amountCents),[16900,null]);
});
test('Klassennamen: genau „Kompakt“, „SUV-Limousine“ und „Van-Transporter“; Aufträge mit altem Namen finden ihre Klasse weiter',()=>{
  assert.deepEqual(vehicleClasses.map(item=>item.label),['Kompakt','SUV-Limousine','Van-Transporter']);
  const namen={kompakt:['kompakt','Kompakt','Kompaktklasse','Kleinwagen'],suv:['suv','SUV-Limousine','SUV / Limousine','Mittelklasse, Limousine, SUV, Cabrio'],transporter:['transporter','Van-Transporter','Transporter','Van, Transporter']};
  for(const [id,liste] of Object.entries(namen))for(const name of liste)assert.equal(findVehicleClass(name)?.id,id,name);
  for(const fremd of ['','Luxus','Oldtimer',undefined,null,1])assert.equal(findVehicleClass(fremd),undefined,String(fremd));
});
test('Kennungen des Konfigurators führen zu den Positionen dieses Katalogs',()=>{
  assert.deepEqual(['kleinwagen','kompakt','mittelklasse','van_transporter','suv','luxus','oldtimer',undefined].map(id=>catalogIdFor('classes',id)),['kompakt','kompakt','suv','transporter','suv',undefined,undefined,undefined]);
  assert.deepEqual(['classic','signature','ceramic','high_end','leasing','basis'].map(id=>catalogIdFor('packages',id)),['basis','premium','keramik','highend',undefined,'basis']);
  assert.deepEqual(['tierhaare','geruch','dachhimmel','lederpflege','alcantara','felgen_ceramic','politur_dreistufig','polymer','ozon'].map(id=>catalogIdFor('extras',id)),['tierhaar','ozon','dachhimmel','leder','alcantara','felgen',undefined,undefined,'ozon']);
});
test('Konfigurator-Gesamtpreis: Mit einem weiteren Extra endet auch dieser Preis auf 9; ohne Preis entsteht keiner',()=>{
  const order=(amount,extraLines=[],base=309)=>({...state('basis','suv',amount,extraLines),baseCents:base*100});
  assert.deepEqual(euros(followCatalog(order(309),order(309,[['dachhimmel',80]]))),[309,80]);
  assert.deepEqual(euros(followCatalog(order(309,[['dachhimmel',80]]),order(309))),[309]);
  assert.deepEqual(euros(followCatalog(order(320),order(320,[['dachhimmel',80]]))),[320,80],'vom Betreiber geändert: bleibt');
  assert.deepEqual(euros(followCatalog(order(309),{...order(309),classId:'transporter'})),[309],'Klasse ändert den Konfigurator-Preis nicht');
  assert.deepEqual(euros(followCatalog(order(0,[],0),order(0,[['ozon',50]],0))),[0,50],'„Preis nach Prüfung“ bleibt offen');
});
test('Kundenportal: Schätzung ist genau der Preis, den das ergänzte Angebot im Preisformular bekommt',()=>{
  const offered=extras.filter(extra=>extra.requestable).map(({id,priceCents})=>({id,priceCents})),area=['alcantara','dachhimmel'];
  const wishes=[['alcantara','dachhimmel'],['alcantara'],['dachhimmel'],['ozon','tierhaar'],['dachhimmel','motor','alcantara','leder']];
  // Gebucht: nichts, Dachhimmel zum Katalogpreis, Dachhimmel von Hand; Paket auf Katalogpreis oder mit eigenem Betrag.
  for(const pack of packages)for(const klass of vehicleClasses)for(const booked of [[],[['dachhimmel',80]],[['dachhimmel',140]],[['alcantara',100]]])for(const own of [false,true]){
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
      if(!booked.length&&wish.length===2&&wish.includes('alcantara')&&wish.includes('dachhimmel'))assert.equal(areaTotal,extraIncluded(pack.id,'alcantara')?0:10000,'nur der höhere Betrag');
    }
  }
  // Noch kein Angebot: nur der Aufpreis, kein Gesamtpreis. Schon angefragter Dachhimmel zählt mit seinem Betrag.
  assert.deepEqual(extrasEstimate([{id:'alcantara',priceCents:10000},{id:'dachhimmel',priceCents:8000}],{totalCents:null,areaCents:0,unroundedCents:null,otherCents:0}),{amounts:[10000,0],extraCents:10000,totalCents:null});
  assert.equal(extrasEstimate([{id:'alcantara',priceCents:10000}],{totalCents:null,areaCents:8000,unroundedCents:null,otherCents:0}).extraCents,2000);
});
