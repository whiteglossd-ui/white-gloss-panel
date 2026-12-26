// KI-Vorprüfung im Auftrag: nur eine kurze Zusammenfassung mit Status, Quelle und Freigabe (Gesamtauftrag vom 26.12.2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {protokoll} from '../server/ki-zentrale-speicher.mjs';
import {requestReviewHTML} from '../dist/client/request-review.js';
import {auftrag,fixture} from './ki-zentrale-hilfe.mjs';

test('Zusammenfassung: nichts, Panel, n8n, freigegeben und verworfen',async t=>{
  const f=await fixture(t),o=await auftrag(f.env),pfad='/api/request-review?order='+o.id,lies=async()=>f.ok(await f.get(pfad,f.owner));
  assert.equal((await lies()).vorpruefung,null);
  const pass=await f.ok(await f.post('/api/ki-zentrale/entwurf/erstellen',f.owner,{auftrag:o.id,art:'antwort'})),[entwurf]=pass.entwuerfe;
  let {vorpruefung}=await lies();
  assert.equal(vorpruefung.quelle,'panel');assert.deepEqual(vorpruefung.entwurf,{text:entwurf.text,quelle:entwurf.quelle,status:'entwurf'});assert.ok(Date.parse(vorpruefung.zeit));
  // Erst die Protokollzeile von n8n für genau diesen Auftrag belegt, dass n8n die Arbeit gemacht hat.
  await protokoll(f.env,'n8n','anfrage_zusammenfassen','fremder-auftrag').run();assert.equal((await lies()).vorpruefung.quelle,'panel');
  await protokoll(f.env,'n8n','anfrage_zusammenfassen',o.id).run();assert.equal((await lies()).vorpruefung.quelle,'n8n');
  await f.ok(await f.post('/api/ki-zentrale/entwurf/entscheiden',f.owner,{id:entwurf.id,text:entwurf.text,status:'freigegeben',version:entwurf.version}));
  ({vorpruefung}=await lies());assert.equal(vorpruefung.entwurf.status,'freigegeben');
  assert.equal((await f.get(pfad,f.customer)).status,403,'Kunden sehen die Vorprüfung nie');
});
test('Verworfene Entwürfe erscheinen nicht; fällt die KI-Zentrale aus, bleibt die Prüfliste nutzbar',async t=>{
  const f=await fixture(t),o=await auftrag(f.env),pfad='/api/request-review?order='+o.id;
  const [entwurf]=(await f.ok(await f.post('/api/ki-zentrale/entwurf/erstellen',f.owner,{auftrag:o.id,art:'antwort'}))).entwuerfe;
  await f.ok(await f.post('/api/ki-zentrale/entwurf/entscheiden',f.owner,{id:entwurf.id,text:entwurf.text,status:'verworfen',version:entwurf.version}));
  const {vorpruefung}=await f.ok(await f.get(pfad,f.owner));assert.equal(vorpruefung?.entwurf??null,null);
  await f.env.DB.prepare('ALTER TABLE kz_entwuerfe RENAME TO weg').run();
  const stand=await f.ok(await f.get(pfad,f.owner));assert.equal(stand.vorpruefung,null);assert.ok(Array.isArray(stand.checklist.missing));
});
test('Anzeige: Status, Quelle, Freigabe und wenige Stichwörter, ein Entwurf statt zwei',()=>{
  const daten={checklist:{missing:['Foto fehlt'],photoCount:1,localDraft:'Lokaler Text'},photos:['p1'],catalog:[{id:'signature',name:'Signature',priceCents:37900}],review:null,
    vorpruefung:{quelle:'n8n',zeit:'2026-12-26T00:30:00Z',einschaetzung:{ergebnis:'begutachtung',grund:'Wert über 100.000 €'},entwurf:{text:'Entwurf aus <n8n>',quelle:'ki',status:'entwurf'}}};
  const html=requestReviewHTML(daten,null,'auftrag-1');
  assert.match(html,/<dt>Status<\/dt><dd>Erledigt am 26\.12\.2026, 01:30 Uhr<\/dd>/);assert.match(html,/<dt>Quelle<\/dt><dd>n8n, automatisch<\/dd>/);assert.match(html,/<dt>Freigabe<\/dt><dd>Antwort wartet auf deine Freigabe<a class="review-link" href="\/ki-zentrale#pass=auftrag-1">/);
  assert.match(html,/Persönliche Begutachtung<small>Wert über 100\.000 €/);assert.match(html,/Entwurf aus &lt;n8n&gt;/);assert.doesNotMatch(html,/Lokaler Text/);assert.equal((html.match(/data-review-draft/g)??[]).length,1);
  assert.match(html,/data-file-preview="image\/jpeg"/);assert.match(html,/loading="lazy"/);
  const mitKi=requestReviewHTML({...daten,review:{packageId:'signature',observations:['Kratzer an der Haube'],uncertainties:['Lackdicke'],missing:['Foto fehlt.'],draft:'KI-Entwurf',createdAt:'2026-12-26T01:00:00Z'}});
  assert.match(mitKi,/n8n, automatisch · KI-Anbieter, von dir gestartet/);assert.match(mitKi,/Auf den Fotos sichtbar/);assert.match(mitKi,/Selbst genauer prüfen/);assert.match(mitKi,/KI-Entwurf/);assert.doesNotMatch(mitKi,/Entwurf aus/);assert.equal((mitKi.match(/Foto fehlt/g)??[]).length,1);
  assert.match(requestReviewHTML({...daten,vorpruefung:null}),/Prüfliste ohne KI/);
});
