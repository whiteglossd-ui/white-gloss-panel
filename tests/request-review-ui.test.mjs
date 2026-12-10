import test from 'node:test';
import assert from 'node:assert/strict';
import {requestReviewHTML} from '../public/request-review.js';
import {buildActionCenter} from '../public/action-center.mjs';
import {receiptExceptionReasons} from '../public/accounting.js';
import {bankMatchExceptions} from '../server/bank-accounting.mjs';

test('request review renders safe draft, current catalogue price label and deep link to price tab',()=>{
  const html=requestReviewHTML({checklist:{missing:['Foto fehlt'],photoCount:1},photos:['x/y'],catalog:[{id:'p',name:'Signature',priceCents:34900}],
    review:{packageId:'p',missing:['Foto fehlt'],photosAnalyzed:1,draft:'<script>Entwurf</script>',createdAt:'2026-12-02T09:00:00Z'}});
  assert.match(html,/\/api\/asset\/x%2Fy/);
  assert.match(html,/Katalogpreis, kein Angebot/);
  assert.match(html,/&lt;script&gt;Entwurf/);
  assert.equal((html.match(/Foto fehlt/g)??[]).length,1);
  const {items}=buildActionCenter([{id:'xyz',wg:'WG-X',status:'Preise prüfen'}],new Date(),{reviews:[{orderId:'xyz',next:'Foto fehlt',draftReady:true}]});
  assert.deepEqual(items.map(row=>[row.orderId,row.tab,row.detail]),[['xyz','price','Foto fehlt · Entwurf liegt vor']]);
});
test('receipt exceptions explain missing values and distinguish both kinds of ambiguous bank match',()=>{
  assert.deepEqual(receiptExceptionReasons({folder:'review',aiReview:{status:'REVIEW',amountMinor:null,documentDate:'',partner:'Firma X'}}),['Bruttobetrag nicht eindeutig erkannt','Belegdatum fehlt oder ist nicht lesbar']);
  const a={id:'a'},b={id:'b'},c={id:'c'};
  const issues=bankMatchExceptions([{matches:[a,b]},{matches:[a]},{matches:[c]}]);
  assert.equal(issues.get('a'),'Mehrere passende Qonto-Abbuchungen');
  assert.equal(issues.get('b'),'Mehrere Belege passen zur gleichen Qonto-Abbuchung');
  assert.equal(issues.has('c'),false);
});

test('Gespeicherte Hintergrundprüfung öffnet direkt einen bearbeitbaren Chatentwurf',async t=>{
  const {JSDOM}=await import('jsdom');
  const {mountRequestReview}=await import('../public/request-review.js');
  const dom=new JSDOM('<section><div data-review-output></div><p role="status"></p></section>');
  t.after(()=>dom.window.close());
  const root=dom.window.document.querySelector('section');
  let draft;
  await mountRequestReview(root,{order:{id:'xyz'},synthetic:false,useDraft:value=>{draft=value;return true;},api:async()=>({
    checklist:{missing:[],photoCount:0},photos:[],catalog:[],review:{photosAnalyzed:0,draft:'Noch ein Foto bitte.',createdAt:'2026-12-02T09:00:00Z'}
  })});
  root.querySelector('[data-review-chat]').click();
  assert.equal(draft,'Noch ein Foto bitte.');
});

test('local reply uses only missing fields, not private or user-injected text',async()=>{
  const {localRequestReview}=await import('../server/request-review.mjs');
  const incomplete=localRequestReview({note:'PRIVATE_TEXT',email:'private@example.invalid'},0);
  assert.match(incomplete.localDraft,/Welches Fahrzeugmodell/);
  assert.match(incomplete.localDraft,/ein bis zwei Nahaufnahmen/);
  assert.doesNotMatch(incomplete.localDraft,/PRIVATE_TEXT|@|Was möchtest du am Fahrzeug machen lassen/);
  assert.equal(localRequestReview({vehicle:'Testwagen',extraIds:['test-extra']},2).localDraft,'');
  const html=requestReviewHTML({checklist:incomplete,photos:[],catalog:[],review:null});
  assert.match(html,/Keine Übertragung an einen KI-Anbieter/);
  assert.match(html,/Antwortentwurf · nicht gesendet/);
});

test('Anfragevorprüfung zeigt den lokalen Entwurf und überträgt beim Öffnen keine Daten',async t=>{
  const {JSDOM}=await import('jsdom');
  const {mountRequestReview}=await import('../public/request-review.js');
  const dom=new JSDOM('<section><div data-review-output></div><p role="status"></p></section>');
  t.after(()=>dom.window.close());
  const root=dom.window.document.querySelector('section');
  await mountRequestReview(root,{order:{id:'xyz'},synthetic:false,api:async(path,payload)=>{
    assert.equal(payload,undefined);
    return {checklist:{missing:[],photoCount:0,localDraft:'Hallo, Fotos bitte.'},photos:[],catalog:[],provider:{ready:true}};
  }});
  assert.equal(root.querySelector('textarea').value,'Hallo, Fotos bitte.');
  assert.match(root.querySelector('[role=status]').textContent,/automatische Vorprüfung/);
  assert.equal(root.querySelector('input[type=checkbox]'),null);
});

test('Abholposition synchronisiert einen unbestätigten Terminentwurf einschließlich Adresse',async()=>{
  const {transition}=await import('../src/domain.mjs');
  const source={address:'Teststraße 2'},appointment={start:'2030-01-03T08:00:00Z',duration:90,delivery:'Kunde bringt',location:''};
  const priced=transition({source,appointment,status:'Preise prüfen'},'price',{lines:[{id:'p',kind:'pickup',amountCents:0,title:'Abholung & Rückbringung'}]});
  assert.equal(priced.appointment.delivery,'Abholung');assert.equal(priced.appointment.location,source.address);
  const saved=transition(priced,'appointment',{start:'2030-01-03T09:00:00Z',duration:90,delivery:'Kunde bringt'});
  assert.equal(saved.appointment.delivery,'Abholung');assert.equal(saved.appointment.location,source.address);
});
