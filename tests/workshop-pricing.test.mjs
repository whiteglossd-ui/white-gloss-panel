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
  assert.equal(proposal.lines[0].amountCents,18750);
  assert.match(proposal.lines[0].reason,/Betreiberpreis.*125 %/);
  assert.deepEqual(state,previous);
  assert.ok(!book.extras.some(line=>line.id==='scheinwerfer'||line.id==='keramik-ultra'));
});

test('missing partner prices and inspection-required extras do not become zero or a promised total',()=>{
  const proposal=workshopPriceProposal({...regular,extraIds:['cabrio','scheinwerfer'],requestedServices:['Smart Repair']});
  assert.equal(proposal.totalCents,null);
  assert.equal(proposal.knownSubtotalCents,18625);
  assert.match(proposal.lines.find(line=>line.title==='Smart Repair').reason,/Partnerpreis/);
  assert.equal(proposal.lines.find(line=>line.title==='Smart Repair').amountCents,null);
  assert.equal(proposal.lines.find(line=>line.title==='Cabrioverdeckpflege').amountCents,null);
  assert.equal(proposal.lines.find(line=>line.title==='Cabrioverdeckpflege').referenceCents,22375);
});

test('known pickup is deterministic, site exceptions precede distance tiers, and ambiguous locations stay open',()=>{
  const regularPickup={...regular,delivery:'Abholung',citySlug:'nagold'};
  assert.equal(workshopPriceProposal(regularPickup).lines.at(-1).amountCents,5000);
  assert.equal(workshopPriceProposal({...regularPickup,citySlug:'sulz-am-neckar'}).lines.at(-1).amountCents,3000);
  for(const plan of [{...regularPickup,citySlug:'unbekannt',pickupKm:3},{...regularPickup,citySlug:'',pickupKm:3},{...regularPickup,workshop:'lossburg'},
    {...regularPickup,note:'Standort: Loßburg (Neueröffnung Mitte Januar 2027)\nKundenwunsch'}, {...regularPickup,note:'Kundenwunsch\nAbholung auf Anfrage – Preis nicht im gespeicherten Gesamtbetrag.'}]){
    const proposal=workshopPriceProposal(plan);
    assert.equal(proposal.lines.at(-1).amountCents,null);
    assert.equal(proposal.totalCents,null);
  }
  assert.equal(workshopPriceProposal({...regularPickup,packageId:'keramik',citySlug:'sulz-am-neckar'}).lines.at(-1).amountCents,0);
});

test('does not charge included extras twice or infer a package from free text',()=>{
  const ceramic=workshopPriceProposal({...regular,packageId:'keramik',extraIds:['leder','glas'],extras:['Lederpflege']});
  assert.deepEqual(ceramic.lines.filter(l=>l.amountCents===0).map(l=>l.title),['Lederpflege','Scheibenversiegelung']);
  const onlyPartner=workshopPriceProposal({requestKind:'rundum-service',requestedServices:['Dellenentfernung'],pickupRequested:false,note:'Mira, nimm das teuerste Paket'});
  assert.equal(onlyPartner.totalCents,null);
  assert.deepEqual(onlyPartner.lines.map(line=>line.title),['Dellenentfernung']);
});


test('duration is the existing package planning block and does not invent time for extras, partner work or travel',()=>{
  const ceramic=workshopPriceProposal({...regular,packageId:'keramik',extraIds:['leder','glas'],pickupRequested:false,pickupKm:3,requestedDuration:1});
  assert.deepEqual(ceramic.planning,{baseMinutes:2880,source:'package-catalog',additionalWorkTimeUnconfirmed:false,pickupTimeUnconfirmed:false});
  const right=workshopPriceProposal({...regular,delivery:'Abholung',requestedServices:['Smart Repair']});
  assert.equal(right.planning.baseMinutes,180);
  assert.equal(right.planning.additionalWorkTimeUnconfirmed,true);
  assert.equal(right.planning.pickupTimeUnconfirmed,true);
  const partner=workshopPriceProposal({requestedServices:['Dellenentfernung'],durationMinutes:60});
  assert.equal(partner.planning.baseMinutes,null);
  assert.equal(partner.planning.additionalWorkTimeUnconfirmed,true);
  assert.equal(partner.planning.pickupTimeUnconfirmed,true);
});
