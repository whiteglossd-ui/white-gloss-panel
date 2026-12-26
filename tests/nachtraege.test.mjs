import test from 'node:test';
import assert from 'node:assert/strict';
import {transition,amendmentHistory} from '../src/domain.mjs';

const now='2026-12-26T10:00:00.000Z';
const line={id:'p',kind:'package',title:'Paket',description:'',amountCents:30000};
const order={status:'In Arbeit',source:{},offer:{lines:[line],totalCents:30000,pickupCents:0},acceptance:{at:now,signature:'s'}};
const photo='a'.repeat(8)+'-'+'b'.repeat(27);
const amend=(over,from=order)=>transition(from,'amendOffer',{description:'Test',photos:[photo],approval:'onsite',quote:{lines:[{...line,amountCents:35000}]},...over},now);

test('Nachtrag: Fotos sind nur beim Befund Pflicht, ohne Grund zählt Werkstatt-Check',()=>{
  assert.throws(()=>amend({photos:[]}),/Fotos/);
  assert.throws(()=>amend({photos:[],category:'uebergabe'}),/Fotos/);
  assert.equal(amend({photos:[],category:'wunsch'}).pending.offer.content.amendment.category,'wunsch');
  assert.throws(()=>amend({category:'fantasie'}),/Grund/);
});

test('Nachtrag: ohne Aufpreis darf der Betrieb allein übernehmen, mit Aufpreis nie',()=>{
  assert.throws(()=>amend({approval:'owner'}),/schriftlichen Bestätigung/);
  const lower=amend({approval:'owner',quote:{lines:[{...line,amountCents:25000}]}});
  assert.equal(lower.offer.totalCents,25000);
  assert.deepEqual(amendmentHistory(lower).map(row=>[row.state,row.deltaCents]),[['uebernommen',-5000]]);
});

test('Nachtragsverlauf zeigt offen, verworfen und unterschrieben',()=>{
  const first=amend({});
  const second=transition(first,'amendOffer',{description:'Neu',photos:[photo],approval:'portal',quote:{lines:[{...line,amountCents:36000}]}},'2026-12-26T11:00:00.000Z');
  assert.deepEqual(amendmentHistory(second).map(row=>row.state),['offen','verworfen']);
  assert.equal(second.offer.totalCents,30000,'ohne Unterschrift bleibt der alte Preis vereinbart');
  const signed=transition(second,'signReplacement',{kind:'offer',signature:'kunde',inPerson:true,snapshotHash:'x',paymentObligation:true},'2026-12-26T12:00:00.000Z');
  assert.deepEqual(amendmentHistory(signed).map(row=>row.state),['unterschrieben','verworfen']);
  assert.equal(signed.offer.totalCents,36000);
});
