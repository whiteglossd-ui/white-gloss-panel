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

test('request review UI waits for confirmation and updates only the internal preview',async t=>{
  const {JSDOM}=await import('jsdom');
  const {mountRequestReview}=await import('../public/request-review.js');
  const fixture=new JSDOM('<section id="review"><div data-review-output></div><form hidden><p data-review-provider></p><input type="checkbox" name="confirmed" required><button>Prüfen</button></form><p role="status"></p></section>');
  t.after(()=>fixture.window.close());
  const root=fixture.window.document.getElementById('review'),calls=[];
  await mountRequestReview(root,{order:{id:'xyz'},synthetic:false,api:async(path,payload)=>{
    calls.push({path,payload});
    if(!payload)return {checklist:{missing:['Foto fehlt'],photoCount:0},photos:[],catalog:[],provider:{id:'gemini',revision:'v1',label:'Google / Gemini',ready:true,
      photoLimits:{maxPhotos:4,maxBytesPerPhoto:14000000,maxTotalBytes:14000000}}};
    return {review:{photosAnalyzed:0,draft:'Noch ein Foto bitte.',createdAt:'2026-12-02T09:00:00Z'}};
  }});
  const form=root.querySelector('form');
  assert.equal(form.hidden,false);
  assert.match(form.textContent,/Google \/ Gemini/);
  assert.match(form.textContent,/gewählter Zusatzleistungen.*bis zu 4 Fahrzeugfotos aus der Anfrage/);
  assert.match(form.textContent,/14 MB pro Foto und 14 MB insgesamt/);
  assert.equal(calls.length,1);
  form.elements.confirmed.checked=true;
  form.dispatchEvent(new fixture.window.Event('submit',{bubbles:true,cancelable:true}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[1].payload,{confirmed:true,provider:'gemini',revision:'v1'});
  assert.equal(root.querySelector('textarea').value,'Noch ein Foto bitte.');
  assert.match(root.querySelector('[role=status]').textContent,/Nichts wurde versendet/);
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

test('editable local draft is populated without provider; a later confirmed AI review does not discard edits',async t=>{
  const {JSDOM}=await import('jsdom');
  const {mountRequestReview}=await import('../public/request-review.js');
  const dom=new JSDOM('<section><div data-review-output></div><form><p data-review-provider></p><input type="checkbox" name="confirmed"><button>Prüfen</button></form><p role="status"></p></section>');
  t.after(()=>dom.window.close());
  const root=dom.window.document.querySelector('section'),calls=[];
  await mountRequestReview(root,{order:{id:'xyz'},synthetic:false,api:async(path,payload)=>{
    calls.push({path,payload});
    if(!payload)return {checklist:{missing:['Foto fehlt'],photoCount:0,localDraft:'Hallo, Fotos bitte.'},photos:[],catalog:[],provider:{id:'gemini',revision:'v1',label:'Google / Gemini',ready:true,photoLimits:{maxPhotos:4,maxBytesPerPhoto:1000000,maxTotalBytes:1000000}}};
    return {review:{draft:'KI-Text',photosAnalyzed:0,createdAt:'2026-12-01T10:00:00Z'}};
  }});
  assert.equal(calls.length,1);
  assert.equal(root.querySelector('textarea').value,'Hallo, Fotos bitte.');
  root.querySelector('textarea').value='Eigener Entwurf.';
  const form=root.querySelector('form');
  for(let i=0;i<2;i++){
    form.elements.confirmed.checked=true;
    form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(root.querySelector('textarea').value,'Eigener Entwurf.');
    assert.match(root.querySelector('[role=status]').textContent,/Entwurf ist erhalten/);
  }
  assert.equal(calls.length,3);
  assert.ok(calls.every(call=>call.path.startsWith('request-review?')));
});

test('Abholposition synchronisiert einen unbestätigten Terminentwurf einschließlich Adresse',async()=>{
  const {transition}=await import('../src/domain.mjs');
  const source={address:'Teststraße 2'},appointment={start:'2030-01-03T08:00:00Z',duration:90,delivery:'Kunde bringt',location:''};
  const priced=transition({source,appointment,status:'Preise prüfen'},'price',{lines:[{id:'p',kind:'pickup',amountCents:0,title:'Abholung & Rückbringung'}]});
  assert.equal(priced.appointment.delivery,'Abholung');assert.equal(priced.appointment.location,source.address);
  const saved=transition(priced,'appointment',{start:'2030-01-03T09:00:00Z',duration:90,delivery:'Kunde bringt'});
  assert.equal(saved.appointment.delivery,'Abholung');assert.equal(saved.appointment.location,source.address);
});
