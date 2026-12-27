import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogQuote} from '../src/catalog.mjs';
import {workshopBook,workshopPriceProposal} from '../src/workshop-pricing.mjs';

const regular={packageId:'basis',classId:'suv',delivery:'Kunde bringt',extraIds:['leder']};

test('reads the governed catalog prices, size factors and extras without modifying price configuration',()=>{
  const state={version:4,prices:{basis:15000},updatedAt:'2026-12-07T18:00:00Z'};
  const previous=structuredClone(state),book=workshopBook(state),proposal=workshopPriceProposal(regular,state);
  assert.equal(book.version,4);
  assert.deepEqual(book.packages[0],{id:'basis',title:'White-Gloss Classic',amountCents:15000,origin:'panel',planningMinutes:180});
  assert.equal(proposal.totalCents,catalogQuote(regular,state.prices).totalCents);
  // 150 × 1,25 = 187,50 → 189, dazu Leder 150.
  assert.equal(proposal.totalCents,33900);assert.equal(proposal.lines[0].amountCents,18900);
  assert.match(proposal.lines[0].reason,/Betreiberpreis.*125 %.*Endziffer 9/);
  assert.equal(proposal.lines.find(line=>line.title==='Lederpflege').amountCents,15000,'Extras ohne Größenfaktor');
  assert.deepEqual(book.pickup,{freePlaces:['Horb am Neckar','Sulz am Neckar','Empfingen','Vöhringen','Dornstetten','Schopfloch','Freudenstadt','Loßburg','Alpirsbach','Baiersbronn','Bad Rippoldsau-Schapbach','Eutingen im Gäu','Glatten','Grömbach','Pfalzgrafenweiler','Seewald','Waldachtal','Wörnersberg'],otherPlaces:'Preis nach Entfernung ab Horb am Neckar, ohne festen Tarif'});
  assert.deepEqual(state,previous);
  assert.ok(!book.extras.some(line=>line.id==='scheinwerfer'||line.id==='keramik-ultra'));
});

test('missing partner prices and inspection-required extras do not become zero or a promised total',()=>{
  const proposal=workshopPriceProposal({...regular,extraIds:['cabrio','scheinwerfer'],requestedServices:['Smart Repair']});
  assert.equal(proposal.totalCents,null);
  assert.equal(proposal.knownSubtotalCents,20900,'nur das Paket, ohne offene Positionen');
  assert.match(proposal.lines.find(line=>line.title==='Smart Repair').reason,/Partnerpreis/);
  assert.equal(proposal.lines.find(line=>line.title==='Smart Repair').amountCents,null);
  assert.equal(proposal.lines.find(line=>line.title==='Cabrioverdeckpflege').amountCents,null);
  assert.equal(proposal.lines.find(line=>line.title==='Cabrioverdeckpflege').referenceCents,18000);
});

test('Alcantara and headliner count once: the lower one needs no inspection, only the higher amount is charged',()=>{
  const proposal=workshopPriceProposal({...regular,extraIds:['alcantara','dachhimmel']});
  assert.equal(proposal.totalCents,30900,'209 + 100');
  const headliner=proposal.lines.find(line=>line.title==='Dachhimmelreinigung');
  assert.equal(headliner.amountCents,0);assert.match(headliner.reason,/höhere Betrag/);
  const alone=workshopPriceProposal({...regular,extraIds:['dachhimmel']}).lines.find(line=>line.title==='Dachhimmelreinigung');
  assert.equal(alone.amountCents,null);assert.equal(alone.referenceCents,8000);
});

test('pickup is free in the nine published towns from Signature upwards, priced by distance elsewhere, and ambiguous locations stay open',()=>{
  const regularPickup={...regular,packageId:'premium',delivery:'Abholung',citySlug:'freudenstadt'};
  for(const citySlug of ['freudenstadt','sulz-am-neckar','lossburg'])for(const packageId of ['premium','keramik','highend']){
    const line=workshopPriceProposal({...regularPickup,packageId,citySlug}).lines.at(-1);
    assert.equal(line.amountCents,0,citySlug+' '+packageId);assert.match(line.reason,/^Kostenlos in /);
  }
  const classic=workshopPriceProposal({...regularPickup,packageId:'basis'});
  assert.equal(classic.lines.at(-1).amountCents,null,'Classic ohne Hol- und Bringservice (Lars, 24.12.2026)');assert.equal(classic.totalCents,null);
  const byDistance=workshopPriceProposal({...regularPickup,citySlug:'nagold',pickupKm:20});
  assert.equal(byDistance.lines.at(-1).amountCents,null);assert.match(byDistance.lines.at(-1).reason,/nach Entfernung/);assert.equal(byDistance.totalCents,null);
  for(const plan of [{...regularPickup,citySlug:'unbekannt',pickupKm:3},{...regularPickup,citySlug:'',pickupKm:3},{...regularPickup,workshop:'lossburg'},
    {...regularPickup,note:'Standort: Loßburg (Neueröffnung Mitte Januar 2027)\nKundenwunsch'}, {...regularPickup,note:'Kundenwunsch\nAbholung auf Anfrage – Preis nicht im gespeicherten Gesamtbetrag.'}]){
    const proposal=workshopPriceProposal(plan);
    assert.equal(proposal.lines.at(-1).amountCents,null);
    assert.equal(proposal.totalCents,null);
  }
});

test('does not charge included extras twice or infer a package from free text',()=>{
  const highend=workshopPriceProposal({...regular,packageId:'highend',extraIds:['leder','glas'],extras:['Lederpflege']});
  assert.deepEqual(highend.lines.filter(l=>l.amountCents===0).map(l=>l.title),['Lederpflege','Scheibenversiegelung']);
  const onlyPartner=workshopPriceProposal({requestKind:'rundum-service',requestedServices:['Dellenentfernung'],pickupRequested:false,note:'Mira, nimm das teuerste Paket'});
  assert.equal(onlyPartner.totalCents,null);
  assert.deepEqual(onlyPartner.lines.map(line=>line.title),['Dellenentfernung']);
});


test('duration is the existing package planning block and does not invent time for extras, partner work or travel',()=>{
  const highend=workshopPriceProposal({...regular,packageId:'highend',extraIds:['leder','glas'],pickupRequested:false,pickupKm:3,requestedDuration:1});
  assert.deepEqual(highend.planning,{baseMinutes:2880,source:'package-catalog',additionalWorkTimeUnconfirmed:false,pickupTimeUnconfirmed:false});
  const right=workshopPriceProposal({...regular,delivery:'Abholung',requestedServices:['Smart Repair']});
  assert.equal(right.planning.baseMinutes,180);
  assert.equal(right.planning.additionalWorkTimeUnconfirmed,true);
  assert.equal(right.planning.pickupTimeUnconfirmed,true);
  const partner=workshopPriceProposal({requestedServices:['Dellenentfernung'],durationMinutes:60});
  assert.equal(partner.planning.baseMinutes,null);
  assert.equal(partner.planning.additionalWorkTimeUnconfirmed,true);
  assert.equal(partner.planning.pickupTimeUnconfirmed,true);
});
