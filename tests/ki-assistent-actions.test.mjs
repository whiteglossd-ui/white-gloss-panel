import test from 'node:test';
import assert from 'node:assert/strict';
import {localKiAction} from '../public/ki-assistent-actions.js';

test('clearly internal task commands are parsed locally in Berlin and never turn into appointments',()=>{
  const now=new Date('2026-12-03T23:30:00Z');
  assert.deepEqual(localKiAction('Trag mir für Freitag eine Aufgabe ein: Stühle reinigen',{now}),{
    kind:'task',command:'Aufgabe: am 2026-12-04 Stühle reinigen'
  });
  assert.equal(localKiAction('Aufgabe: morgen Material bestellen',{now}).kind,'task');
  assert.equal(localKiAction('Erinnerung morgen um 9 Uhr Kunde zurückrufen',{now}).kind,'task');
  assert.equal(localKiAction('Trag Müller für Freitag einen Termin ein',{now}),null);
  assert.equal(localKiAction('Schreib Müller eine Nachricht zur Aufgabe',{now}),null);
});
test('offer commands are routed to a local preview; a send request is never mistaken for a draft',()=>{
  assert.deepEqual(localKiAction('Mach aus der Anfrage einen Angebotsentwurf'),{kind:'offer',query:''});
  assert.deepEqual(localKiAction('Angebotsentwurf für WG-000321'),{kind:'offer',query:'WG-000321'});
  assert.equal(localKiAction('Sende das Angebot an Müller'),null);
});
