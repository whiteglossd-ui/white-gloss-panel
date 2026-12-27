import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAssessment,assessmentSeed,pickupPriceOpen,pickupOpenNote} from '../src/assessment.mjs';
import {manualCatalogSource} from '../src/catalog.mjs';
import {transition,normalizeSource} from '../src/domain.mjs';
const input=()=>({pricesReviewed:true,condition:'Fotos geprüft',lines:[{id:'package',kind:'package',title:'Paket',description:'Lack prüfen',amountCents:30000},{id:'extra-ozon',kind:'extra',title:'Ozon',amountCents:6000},{id:'pickup',kind:'pickup',title:'Abholung',amountCents:5000}]});
test('server sums reviewed package, extras and pickup exactly in cents',()=>{const a=normalizeAssessment(input());assert.equal(a.totalCents,41000);assert.equal(a.pickupCents,5000);assert.match(a.services,/Ozon/);assert.match(a.services,/Lack prüfen/);});
test('forged totals, duplicate identifiers, double pickup and missing review fail',()=>{for(const bad of [{totalCents:1},{pickupCents:0},{lines:[...input().lines,input().lines[0]]},{lines:[...input().lines,{id:'pickup2',kind:'pickup',title:'Zweite Abholung',amountCents:1}]},{lines:[{id:'x',kind:'custom',title:'x'.repeat(181),amountCents:100}]},{lines:[{id:'x',kind:'extra',title:'Extra',amountCents:1.1}]},{lines:[{id:'x',kind:'extra',title:'Extra',amountCents:100000000},{id:'y',kind:'custom',title:'Extra',amountCents:1}]}])assert.throws(()=>normalizeAssessment({...input(),...bad}));});
test('manual source prices seed the same full price breakdown',()=>{const source=manualCatalogSource({packageId:'premium',classId:'suv',extraIds:['tierhaar'],delivery:'Abholung',citySlug:'calw'});const seed=assessmentSeed(source);assert.equal(seed.reconciliationRequired,false);const checked=normalizeAssessment({...seed,pricesReviewed:true});assert.equal(checked.totalCents,source.amountCents);assert.equal(checked.pickupCents,source.pickupCents);});
test('website bookings keep package and extra prices apart, also when the pickup is still priced by distance',()=>{
  const booking={id:2,package_id:'premium',class_id:'suv',extra_ids:['glas','tierhaar'],amount_cents:58900,pickup_cost_cents:0,pickup_requested:true};
  for(const [city_slug,pickup] of [['nagold',true],['baiersbronn',true],['lossburg',true],['','']]){
    const seed=assessmentSeed(normalizeSource({...booking,city_slug,pickup_requested:Boolean(pickup)}));
    assert.equal(seed.reconciliationRequired,false,city_slug);
    assert.deepEqual(seed.lines.filter(line=>line.kind!=='pickup').map(line=>[line.catalogId,line.amountCents]),[['premium',46900],['glas',6000],['tierhaar',6000]],city_slug);
    assert.equal(seed.lines.reduce((sum,line)=>sum+line.amountCents,0),58900);
  }
});
test('historical total is preserved when catalogue prices differ',()=>{const raw={id:1,package_id:'basis',class_id:'suv',extra_ids:['ozon'],amount_cents:43000,pickup_cost_cents:5000,city_slug:'nagold'};const source=normalizeSource(raw),copy=structuredClone(source);const seed=assessmentSeed(source);assert.equal(seed.reconciliationRequired,true);assert.equal(seed.lines.reduce((sum,line)=>sum+line.amountCents,0),43000);assert.deepEqual(source,copy);});
test('confirmed breakdown cannot be overwritten or changed by input references',()=>{const source={amountCents:100,pickupCents:0};const draft=transition({status:'Preise prüfen',source},'price',input());const confirmed=transition(draft,'confirm',{});draft.assessment.lines[0].amountCents=1;assert.equal(confirmed.offer.lines[0].amountCents,30000);assert.equal(confirmed.offer.totalCents,41000);const accepted={...confirmed,status:'Angenommen',acceptance:{at:'x',signature:'s'}};assert.equal(transition(accepted,'price',{...input(),lines:input().lines.slice(0,1)}).offer.totalCents,41000);});
test('empty price lists and unchecked review are saved without required fields',()=>{const a=normalizeAssessment({lines:[]});assert.equal(a.totalCents,0);assert.equal(a.pricesReviewed,false);assert.equal(normalizeAssessment({lines:[{id:'x',kind:'custom',title:'',amountCents:100}]}).lines[0].title,'Leistung');});

// Codex-Befund: 0 € ist bei Abholung nach Entfernung nur ein Platzhalter. Erst der Betrieb legt den Preis fest oder erlässt ihn.
const pickupOf=seed=>seed.lines.find(line=>line.kind==='pickup');
test('Abholung nach Entfernung steht als „Preis offen“ im Entwurf, in den kostenlosen Orten nicht',()=>{
  const booking={id:2,package_id:'premium',class_id:'suv',extra_ids:['glas','tierhaar'],amount_cents:58900,pickup_cost_cents:0,pickup_requested:true};
  const seed=changes=>assessmentSeed(normalizeSource({...booking,...changes}));
  for(const city_slug of ['nagold','calw','','unbekannt'])assert.equal(pickupPriceOpen(seed({city_slug})),true,city_slug);
  for(const city_slug of ['lossburg','horb-am-neckar','alpirsbach','baiersbronn','glatten'])assert.equal(pickupPriceOpen(seed({city_slug})),false,city_slug);
  // Schon mit Preis angefragt oder gar keine Abholung: nichts offen.
  assert.equal(pickupPriceOpen(seed({city_slug:'nagold',amount_cents:63900,pickup_cost_cents:4000})),false);
  assert.equal(pickupOf(seed({city_slug:'',pickup_requested:false})),undefined);
  // Ältere Webseiten-Anfragen nennen den offenen Preis nur im Hinweis.
  assert.equal(pickupPriceOpen(seed({city_slug:'lossburg',note:'Abholung gewünscht\nAbholung auf Anfrage – Preis nicht im gespeicherten Gesamtbetrag.'})),true);
});
test('Abholwunsch ohne Katalogpaket bekommt eine offene Abholzeile; Konfigurator nur ohne kostenlosen Ort',()=>{
  const rundum=normalizeSource({id:3,intake_version:1,request_kind:'rundum-service',package_id:'rundum-service',requested_services:['Smart Repair'],pickup_requested:true,address:'Teststraße 1',total_cents:0});
  assert.deepEqual(pickupOf(assessmentSeed(rundum)),{id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description:'Teststraße 1',amountCents:0,priceOpen:true});
  assert.equal(pickupOf(assessmentSeed(normalizeSource({...rundum.raw,pickup_requested:false}))),undefined);
  const konfigurator=city_slug=>assessmentSeed(normalizeSource({id:4,intake_version:1,request_kind:'konfigurator',package_id:'classic',class_id:'kompakt',extra_ids:[],total_cents:16900,pickup_cents:0,pickup_requested:true,city_slug}));
  assert.equal(pickupPriceOpen(konfigurator('')),true);assert.equal(pickupPriceOpen(konfigurator('sulz-am-neckar')),false);
  // Von Hand angelegt: ohne Betrag offen, mit 0 € ausdrücklich kostenlos, mit Betrag fest.
  const manual=custom=>assessmentSeed(manualCatalogSource({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Abholung',citySlug:'calw',...custom}));
  assert.equal(pickupPriceOpen(manual({})),true);assert.equal(pickupPriceOpen(manual({customPickupCents:0})),false);assert.equal(pickupPriceOpen(manual({customPickupCents:4500})),false);
});
test('„Preis offen“ bleibt beim Speichern erhalten und verschwindet mit einem Betrag; nur an der Abholzeile',()=>{
  const lines=(amountCents,changes={})=>({lines:[{id:'p',kind:'package',title:'Paket',amountCents:16900,priceOpen:true},{id:'pickup',kind:'pickup',title:'Abholung',amountCents,priceOpen:true,...changes}]});
  const open=normalizeAssessment(lines(0));assert.equal(open.lines[1].priceOpen,true);assert.equal(open.lines[0].priceOpen,undefined);assert.equal(pickupPriceOpen(open),true);
  assert.equal(normalizeAssessment(lines(4000)).lines[1].priceOpen,undefined);assert.equal(pickupPriceOpen(normalizeAssessment(lines(0,{priceOpen:false}))),false);
  assert.equal(pickupPriceOpen(null),false);assert.equal(pickupPriceOpen({services:'Alt'}),false);
});
test('Mit offenem Abholpreis geht kein Angebot an den Kunden, mit Betrag oder Verzicht schon',()=>{
  const source={amountCents:16900,pickupCents:0},base={status:'Preise prüfen',source},now='2026-12-22T10:00:00.000Z';
  const lines=(amountCents,priceOpen)=>[{id:'package',kind:'package',title:'Paket',amountCents:16900},{id:'pickup',kind:'pickup',title:'Abholung',amountCents,...(priceOpen?{priceOpen:true}:{})}];
  const blocked=run=>assert.throws(run,error=>error.status===409&&error.message===pickupOpenNote);
  const draft=transition(base,'price',{lines:lines(0,true)},now);assert.equal(pickupPriceOpen(draft.assessment),true,'Entwurf speichern bleibt möglich');
  blocked(()=>transition(draft,'confirm',{},now));
  blocked(()=>transition(draft,'onsiteAccept',{signature:'s'},now));
  const priced=transition(transition(draft,'price',{lines:lines(4500)},now),'confirm',{},now);assert.equal(priced.offer.totalCents,21400);
  const free=transition(transition(draft,'price',{lines:lines(0)},now),'confirm',{},now);assert.equal(free.offer.totalCents,16900);
  // Offenes Angebot liegt schon beim Kunden: Es darf nicht nachträglich „Preis offen“ enthalten.
  blocked(()=>transition(free,'price',{lines:lines(0,true)},now));
  // Unterschrieben: Entwurf bleibt speicherbar, Ersatzangebot und Nachtrag brauchen den Abholpreis.
  const signed={...free,status:'Angenommen',acceptance:{at:now,signature:'s'}},edited=transition(signed,'price',{lines:lines(0,true)},now);
  assert.equal(edited.offer.totalCents,16900);blocked(()=>transition(edited,'replacement',{kind:'offer'},now));
  blocked(()=>transition(signed,'amendOffer',{description:'Mehr Aufwand',photos:['a'.repeat(8)+'-'+'b'.repeat(27)],approval:'portal',quote:{lines:lines(0,true)}},now));
});
// Codex-Befund zu PR #125: Die Abholzeile zu entfernen klärt den gewünschten Abholpreis nicht.
test('Entfernte Abholzeile: Angebot bleibt gesperrt, bis Preis, Verzicht oder „Kunde bringt“ feststeht',()=>{
  const now='2026-12-22T10:00:00.000Z',far=manualCatalogSource({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Abholung',citySlug:'calw'});
  const line={id:'package',kind:'package',title:'Paket',amountCents:16900},pickup={id:'pickup',kind:'pickup',title:'Abholung',amountCents:0};
  const draft=(source,lines=[line])=>transition({status:'Preise prüfen',source},'price',{lines},now);
  const blocked=run=>assert.throws(run,error=>error.status===409&&error.message===pickupOpenNote);
  blocked(()=>transition(draft(far),'confirm',{},now));blocked(()=>transition(draft(far),'onsiteAccept',{signature:'s'},now));
  assert.equal(transition(draft(far,[line,pickup]),'confirm',{},now).status,'Angebot offen','ausdrücklich kostenlos');
  // Der Betrieb legt beim Termin fest, dass der Kunde das Fahrzeug bringt.
  const appointment=manualDelivery=>transition(draft(far),'appointment',{start:'2026-12-28T09:00:00.000Z',delivery:'Kunde bringt',...(manualDelivery?{manualDelivery}:{})},now);
  assert.equal(transition(appointment(true),'confirm',{},now).status,'Angebot offen');blocked(()=>transition(appointment(false),'confirm',{},now));
  // Kostenloser Ort oder keine Abholung gewünscht: nichts offen.
  for(const selection of [{packageId:'premium',delivery:'Abholung',citySlug:'sulz-am-neckar'},{packageId:'basis',delivery:'Kunde bringt'}])
    assert.equal(transition(draft(manualCatalogSource({classId:'kompakt',extraIds:[],...selection})),'confirm',{},now).status,'Angebot offen');
  // Angebot ohne Abholzeile liegt dem Kunden schon vor: weiter änderbar (auch Extras im Kundenportal).
  const sent={status:'Angebot offen',source:far,offer:{lines:[line],totalCents:16900,pickupCents:0,createdAt:now,expiresAt:now}};
  assert.equal(transition(sent,'price',{lines:[{...line,amountCents:17900}]},now).offer.totalCents,17900);
  blocked(()=>transition({...sent,offer:{...sent.offer,lines:[line,{...pickup,amountCents:4500}]}},'price',{lines:[line]},now));
  // Schon angenommenes Angebot ohne Abholzeile: Nachtrag bleibt möglich.
  const accepted={status:'Angenommen',source:far,offer:{lines:[line],totalCents:16900,pickupCents:0},acceptance:{at:now,signature:'s'}};
  const amend=order=>transition(order,'amendOffer',{description:'Mehr Aufwand',photos:['a'.repeat(8)+'-'+'b'.repeat(27)],approval:'onsite',quote:{lines:[{...line,amountCents:19900}]}},now);
  assert.equal(amend(accepted).pending.offer.content.totalCents,19900);
  // Mehrkosten nie ohne schriftliche Bestätigung des Kunden.
  assert.throws(()=>transition(accepted,'amendOffer',{description:'Mehr Aufwand',photos:['a'.repeat(8)+'-'+'b'.repeat(27)],approval:'owner',quote:{lines:[{...line,amountCents:19900}]}},now),/schriftlichen Bestätigung/);
  blocked(()=>amend({...accepted,offer:{lines:[line,{...pickup,amountCents:4500}],totalCents:21400,pickupCents:4500}}));
});
