// Betreiberhinweis zur kontaktlosen Übergabe: Vorab-Unterschrift des Kunden vorhanden, alt oder fehlend.
import test from 'node:test';
import assert from 'node:assert/strict';
import {protocolFormHTML} from '../dist/client/protocol-form.js';

const plan={mode:'contactless',keyMethod:'deposit',keyLocation:'Briefkasten',signature:'sig',at:'2026-12-26T09:00:00Z',snapshotHash:'a'.repeat(64)};
const form=(handover,options={})=>protocolFormHTML({kind:'intake',order:{wg:'WG-1',source:{name:'Erika'},handover:{intake:handover}},company:{},remoteLabel:'Kundenunterschrift anfordern',...options});
test('warning appears without a prior signature and for old signatures without the new confirmation',()=>{
  assert.match(form(undefined),/Keine Vorab-Unterschrift des Kunden/);
  const old=form(plan);
  assert.match(old,/Vorab-Unterschrift ohne die neue Bestätigung/);assert.match(old,/Briefkasten/);assert.match(old,/data-submit="remote"[^>]*>Kundenunterschrift anfordern</);
});
test('a valid prior signature shows only the stored details and lets the operator finish alone',()=>{
  const html=form({...plan,operatorOnlyProtocol:true});
  assert.doesNotMatch(html,/Vorab-Unterschrift ohne|Keine Vorab-Unterschrift/);assert.match(html,/vorab digital unterschrieben/);assert.match(html,/Schlüssel an einem vereinbarten Ort hinterlegen/);assert.match(html,/Briefkasten/);
  assert.doesNotMatch(html,/name="keyLocation"|name="authorizationText"/,'the customer has already settled this');assert.match(html,/data-submit="remote"[^>]*>Selbst unterschreiben und abschließen</);
});
test('the section stays hidden for a personal handover and is missing without the remote way',()=>{
  assert.match(form(undefined),/data-when="kontaktlos" hidden/);assert.match(form({...plan,operatorOnlyProtocol:true}),/data-when="kontaktlos"><summary>Kontaktlose Übergabe/);
  assert.doesNotMatch(form(undefined,{remoteLabel:''}),/Kontaktlose Übergabe/);
});
