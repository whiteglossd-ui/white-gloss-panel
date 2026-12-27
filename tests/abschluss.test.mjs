import test from 'node:test';
import assert from 'node:assert/strict';
import {abschlussOffen} from '../src/order-billing.mjs';

const fertig=(extra={})=>({status:'Erledigt',completedAt:'2026-12-02T15:00:00Z',acceptance:{at:'2026-12-01T09:00:00Z'},
  intake:{customerSignature:'kunde'},return:{customerSignature:'kunde',workComplete:true,openPoints:''},...extra});
const ids=order=>abschlussOffen(order).map(point=>point.id);

test('Ein vollständig belegter Auftrag hat keine offenen Punkte',()=>assert.deepEqual(ids(fertig()),[]));

test('Fehlende und nicht unterschriebene Belege werden einzeln genannt',()=>{
  assert.deepEqual(ids({status:'In Arbeit'}),['annahme','intake','return','status']);
  assert.deepEqual(ids(fertig({intake:{savedAt:'2026-12-01T10:00:00Z'}})),['intake']);
  assert.deepEqual(ids(fertig({intake:{operatorSignature:'betrieb'}})),[]);
});

test('Offene Unterschriften, Nachtrag, offene Punkte und nicht abgeschlossene Arbeiten zählen',()=>{
  assert.deepEqual(ids(fertig({pending:{offer:{},return:{}}})),['nachtrag','return']);
  assert.deepEqual(ids(fertig({return:{customerSignature:'kunde',workComplete:false,openPoints:'Felge hinten nachpolieren'}})),['arbeiten','punkte']);
  assert.match(abschlussOffen(fertig({return:{customerSignature:'kunde',openPoints:'Felge hinten'}}))[0].text,/Felge hinten/);
  assert.deepEqual(ids(fertig({return:{customerSignature:'kunde',openPoints:'Keine.'}})),[]);
});
