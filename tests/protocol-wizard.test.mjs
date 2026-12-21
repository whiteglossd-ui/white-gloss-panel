// Etappe 3 · Übergabeprotokoll als Schritt-Assistent.
// Reine Formular-Tests in jsdom: kein Server, nur synthetische Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import * as pf from '../dist/client/protocol-form.js';
import * as catalog from '../dist/client/catalog.mjs';

const order={id:'order-1',version:3,wg:'WG-TEST',source:{name:'TEST · Erika Muster',plate:'FDS-WG 1',vehicle:'TEST · VW Golf'}};
const origin='https://panel.example.invalid/';

function mount({kind='intake',protocol={},staffDraft=false,replacement=false,orderId=order.id,store={}}={}){
  const html=pf.protocolFormHTML({kind,protocol,order:{...order,id:orderId},company:{},staffDraft,replacement,id:replacement?'replacementform':'protocolform',submitLabel:'Speichern',signLabel:staffDraft?'':'Anzeigen & unterschreiben',remoteLabel:staffDraft?'':'Kunde nicht vor Ort'});
  const dom=new JSDOM('<body>'+html+'</body>',{url:origin}),w=dom.window;
  for(const [key,value] of Object.entries(store))w.localStorage.setItem(key,value);
  const form=w.document.querySelector('form');pf.mountProtocolForm(form);
  const stored=()=>{const all={};for(let i=0;i<w.localStorage.length;i++){const key=w.localStorage.key(i);all[key]=w.localStorage.getItem(key);}return all;};
  const fire=(element,type='input')=>element.dispatchEvent(new w.Event(type,{bubbles:true}));
  const click=element=>element.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
  const visible=()=>[...form.querySelectorAll('[data-step]')].filter(step=>!step.hidden).map(step=>step.dataset.step);
  return {dom,w,form,stored,fire,click,visible};
}

test('Assistent: fünf Schritte, nur der aktuelle ist offen, Fortschritt nennt den Schritt',()=>{
  const {form,visible}=mount();
  assert.equal(form.querySelectorAll('[data-step]').length,5);
  assert.deepEqual(visible(),['1']);
  assert.equal(form.querySelectorAll('details[open]').length,0,'keine gleichzeitig offenen Abschnitte mehr');
  const progress=[...form.querySelectorAll('[data-progress-step]')];
  assert.equal(progress.length,5);
  assert.equal(form.querySelectorAll('[data-progress-step][aria-current="step"]').length,1);
  assert.equal(progress[0].getAttribute('aria-current'),'step');
  assert.match(form.querySelector('[data-progress-label]').textContent,/Schritt 1 von 5/);
});

test('Assistent: Weiter und Zurück wechseln genau einen Schritt, Abschlussknöpfe stehen nur im letzten Schritt',()=>{
  const {form,visible,click}=mount();
  const next=form.querySelector('[data-step-next]'),prev=form.querySelector('[data-step-prev]');
  assert.ok(next&&prev,'Weiter und Zurück fehlen');
  assert.equal(form.querySelector('[data-submit="save"]').closest('[data-step]').dataset.step,'5');
  assert.equal(form.querySelector('[data-submit="sign"]').closest('[data-step]').dataset.step,'5');
  assert.equal(form.querySelector('[data-submit="remote"]').closest('[data-step]').dataset.step,'5');
  click(next);assert.deepEqual(visible(),['2']);
  assert.match(form.querySelector('[data-progress-label]').textContent,/Schritt 2 von 5/);
  click(prev);assert.deepEqual(visible(),['1']);
  for(let i=0;i<4;i++)click(next);
  assert.deepEqual(visible(),['5']);
  assert.ok(next.hidden||next.disabled,'im letzten Schritt gibt es kein Weiter');
  click(next);assert.deepEqual(visible(),['5']);
});

test('Werkstattentwurf nutzt denselben Assistenten ohne Unterschriftsknöpfe',()=>{
  const {form,visible}=mount({staffDraft:true});
  assert.equal(form.querySelectorAll('[data-step]').length,5);assert.deepEqual(visible(),['1']);
  assert.equal(form.querySelector('[data-submit="sign"]'),null);assert.equal(form.querySelector('[data-submit="remote"]'),null);
  assert.ok(form.querySelector('[data-submit="save"]'));
});

test('„Routine abhaken“ setzt nur Wasser und Strom',()=>{
  const {form,click}=mount();
  const box=name=>form.elements['check-'+name],button=form.querySelector('[data-check-all]');
  assert.match(button.textContent,/Routine abhaken/);
  click(button);
  assert.equal(box('waterAvailable').checked,true);assert.equal(box('powerAvailable').checked,true);
  for(const name of ['valuablesRemoved','damageKnown','warningLights'])assert.equal(box(name).checked,false,name+' darf nie mit abgehakt werden');
  assert.match(button.textContent,/zurücksetzen/);
  box('damageKnown').checked=true;box('damageKnown').dispatchEvent(new form.ownerDocument.defaultView.Event('change',{bubbles:true}));
  click(button);
  assert.equal(box('waterAvailable').checked,false);assert.equal(box('powerAvailable').checked,false);assert.equal(box('damageKnown').checked,true,'Zurücksetzen lässt bewusste Haken stehen');
});

test('Rückgabeprotokoll: „Arbeiten abgeschlossen“ bleibt von der Routine-Taste unberührt',()=>{
  const {form,click}=mount({kind:'return'});
  click(form.querySelector('[data-check-all]'));
  assert.equal(form.elements.workComplete.checked,false);
  for(const name of ['valuablesRemoved','damageKnown','warningLights'])assert.equal(form.elements['check-'+name].checked,false);
});

test('nichts vorbelegt: Verschmutzung und Zustandspunkte starten leer, auch mit Auftragsdaten',()=>{
  for(const kind of ['intake','return']){
    const {form}=mount({kind});
    assert.equal(form.elements.soilingInside.value,'');assert.equal(form.elements.soilingOutside.value,'');
    for(const [key] of catalog.intakeChecks)assert.equal(form.elements['check-'+key].checked,false,key);
    assert.equal(form.elements.condition.value,'');
  }
});

test('protocolGaps nennt fehlende Pflichtpunkte mit Schritt und Feld',()=>{
  assert.equal(typeof catalog.protocolGaps,'function','protocolGaps fehlt');
  const gaps=catalog.protocolGaps({});
  assert.deepEqual(gaps.map(g=>g.field).sort(),['check-damageKnown','check-valuablesRemoved','soilingInside','soilingOutside']);
  assert.ok(gaps.every(g=>g.step===2&&g.message.length>10));
  const full={soilingInside:'2',soilingOutside:3,checklist:{valuablesRemoved:true,damageKnown:true}};
  assert.deepEqual(catalog.protocolGaps(full),[]);
  assert.deepEqual(catalog.protocolGaps({...full,soilingInside:null}).map(g=>g.field),['soilingInside']);
  assert.deepEqual(catalog.protocolGaps({...full,soilingOutside:''}).map(g=>g.field),['soilingOutside']);
  assert.deepEqual(catalog.protocolGaps({...full,checklist:{valuablesRemoved:true,damageKnown:false}}).map(g=>g.field),['check-damageKnown']);
});

test('Kunde nicht vor Ort: Verschmutzung und Wertsachen bleiben Pflicht, „Vorschäden besprochen“ wird nicht erzwungen',()=>{
  const gaps=catalog.protocolGaps({customerAbsent:true}).map(g=>g.field).sort();
  assert.deepEqual(gaps,['check-valuablesRemoved','soilingInside','soilingOutside']);
  assert.deepEqual(catalog.protocolGaps({customerAbsent:true,soilingInside:1,soilingOutside:1,checklist:{valuablesRemoved:true}}),[]);
});

test('Abschluss ist gesperrt: Meldung am fehlenden Schritt, Sprung dorthin, Feld markiert',async()=>{
  const {form,visible,click}=mount();
  for(let i=0;i<4;i++)click(form.querySelector('[data-step-next]'));
  assert.deepEqual(visible(),['5']);
  assert.equal(pf.protocolGuard(form,{remote:false}),false);
  assert.deepEqual(visible(),['2'],'springt zum Schritt mit der Lücke');
  const alert=form.querySelector('[data-step="2"] [data-step-alert]');
  assert.ok(alert&&!alert.hidden,'Meldung fehlt im Schritt 2');
  assert.match(alert.textContent,/Verschmutzung innen/);assert.match(alert.textContent,/Wertsachen/);assert.match(alert.textContent,/Vorschäden/);
  assert.equal(form.elements.soilingInside.getAttribute('aria-invalid'),'true');
  assert.equal(form.querySelector('[data-progress-step="2"]').dataset.incomplete,'true');
  form.elements.soilingInside.value='2';form.elements.soilingOutside.value='3';
  form.elements['check-valuablesRemoved'].checked=true;form.elements['check-damageKnown'].checked=true;
  assert.equal(pf.protocolGuard(form,{remote:false}),true);
  assert.ok(alert.hidden,'Meldung verschwindet, sobald alles erledigt ist');
  assert.equal(form.elements.soilingInside.getAttribute('aria-invalid'),null);
});

test('Entwurf übersteht Neuladen: Eingaben, Haken, Schäden, Lackwerte und Schritt kommen zurück',()=>{
  const first=mount();
  const {form,fire,click}=first;
  form.elements.mileage.value='45123';fire(form.elements.mileage);
  form.elements.soilingInside.value='3';fire(form.elements.soilingInside,'change');
  form.elements['check-damageKnown'].checked=true;fire(form.elements['check-damageKnown'],'change');
  form.elements.condition.value='Kratzer an der Fahrertür';fire(form.elements.condition);
  click(form.querySelector('[data-damage-add]'));
  const row=form.querySelector('[data-damage-row]');row.querySelector('[data-damage-kind]').value='Kratzer';row.querySelector('[data-damage-size]').value='3 cm';fire(row.querySelector('[data-damage-size]'));
  click(form.querySelector('[data-paint-add]'));
  const paint=form.querySelector('[data-paint-row]');paint.querySelector('[data-paint-panel]').value='Dach';paint.querySelectorAll('[data-paint-value]')[0].value='112';fire(paint.querySelectorAll('[data-paint-value]')[0]);
  click(form.querySelector('[data-step-next]'));click(form.querySelector('[data-step-next]'));
  const keys=Object.keys(first.stored()).filter(key=>key.startsWith('wg-protocol-draft'));
  assert.equal(keys.length,1,'genau ein Entwurf im Browser-Speicher');
  assert.doesNotMatch(first.stored()[keys[0]],/authorizationText|handoverAuthorizationHash/,'Serverstand wird nicht im Entwurf eingefroren');

  const second=mount({store:first.stored()});
  const again=second.form;
  assert.equal(again.elements.mileage.value,'45123');assert.equal(again.elements.soilingInside.value,'3');
  assert.equal(again.elements['check-damageKnown'].checked,true);assert.equal(again.elements['check-valuablesRemoved'].checked,false);
  assert.equal(again.elements.condition.value,'Kratzer an der Fahrertür');
  assert.equal(again.querySelectorAll('[data-damage-row]').length,1);
  assert.equal(again.querySelector('[data-damage-kind]').value,'Kratzer');assert.equal(again.querySelector('[data-damage-size]').value,'3 cm');
  assert.equal(again.querySelector('[data-paint-panel]').value,'Dach');assert.equal(again.querySelectorAll('[data-paint-value]')[0].value,'112');
  assert.deepEqual(second.visible(),['3'],'derselbe Schritt wie vor dem Neuladen');
  const notice=again.querySelector('[data-draft-notice]');assert.ok(notice&&!notice.hidden,'Hinweis auf wiederhergestellten Entwurf fehlt');
  assert.match(notice.textContent,/Entwurf/);assert.match(notice.textContent,/Fotos/);assert.doesNotMatch(notice.textContent,/geändert/,'gleicher Auftragsstand: keine Warnung');
});

test('Entwurf wird nach Speichern entfernt und gilt nur für denselben Auftrag und dieselbe Protokollart',()=>{
  const first=mount();
  first.form.elements.mileage.value='999';first.fire(first.form.elements.mileage);
  const store=first.stored();assert.equal(Object.keys(store).filter(key=>key.startsWith('wg-protocol-draft')).length,1);
  assert.equal(mount({kind:'return',store}).form.elements.mileage.value,'','Rückgabe teilt keinen Entwurf mit der Annahme');
  assert.equal(mount({orderId:'order-2',store}).form.elements.mileage.value,'','anderer Auftrag');
  assert.equal(mount({replacement:true,store}).form.elements.mileage.value,'','Ersatzprotokoll hat einen eigenen Entwurf');
  assert.equal(mount({staffDraft:true,store}).form.elements.mileage.value,'','Werkstattentwurf hat einen eigenen Entwurf');
  pf.clearProtocolDraft(first.form);
  assert.deepEqual(Object.keys(first.stored()).filter(key=>key.startsWith('wg-protocol-draft')),[]);
  assert.equal(mount({store:first.stored()}).form.elements.mileage.value,'');
});

test('kaputter Entwurf im Speicher stört das Formular nicht',()=>{
  const bad=mount({store:{'wg-protocol-draft:v1:panel:intake:neu:order-1':'{kein json'}});
  assert.equal(bad.form.elements.mileage.value,'');assert.deepEqual(bad.visible(),['1']);
});

test('ein Entwurf nach sieben Tagen verfällt und wird entfernt',()=>{
  const key='wg-protocol-draft:v1:panel:intake:neu:order-1',draft=days=>JSON.stringify({v:1,savedAt:new Date(Date.now()-days*86400000).toISOString(),step:3,fields:{mileage:'777'},checks:{},damages:[],paint:[]});
  const fresh=mount({store:{[key]:draft(6)}});assert.equal(fresh.form.elements.mileage.value,'777');assert.deepEqual(fresh.visible(),['3']);
  const old=mount({store:{[key]:draft(8)}});assert.equal(old.form.elements.mileage.value,'');assert.deepEqual(old.visible(),['1']);
  assert.equal(old.w.localStorage.getItem(key),null,'verfallener Entwurf wird gelöscht');
});

test('langer Text im Entwurf wird beim Wiederherstellen nicht gekürzt',()=>{
  const first=mount(),text='Kratzer '.repeat(500);
  first.form.elements.condition.value=text;first.fire(first.form.elements.condition);
  assert.equal(text.length,4000);
  assert.equal(mount({store:first.stored()}).form.elements.condition.value,text);
});

test('ungültiges Feld in einem versteckten Schritt öffnet diesen Schritt statt still zu blockieren',()=>{
  const {form,visible,click}=mount();
  form.elements.fuel.value='33';
  for(let i=0;i<4;i++)click(form.querySelector('[data-step-next]'));
  assert.deepEqual(visible(),['5']);
  form.requestSubmit(form.querySelector('[data-submit="save"]'));
  assert.deepEqual(visible(),['1'],'Schritt mit dem ungültigen Feld wird geöffnet');
});

test('Entwurf eines älteren Auftragsstands warnt, dass der Auftrag seitdem geändert wurde',()=>{
  const key='wg-protocol-draft:v1:panel:intake:neu:order-1';
  const draft=version=>JSON.stringify({v:1,savedAt:new Date().toISOString(),version,step:1,fields:{mileage:'555'},checks:{},damages:[],paint:[]});
  const older=mount({store:{[key]:draft('2')}});
  assert.equal(older.form.elements.mileage.value,'555');assert.match(older.form.querySelector('[data-draft-notice]').textContent,/Auftrag wurde seit diesem Entwurf geändert/);
  const same=mount({store:{[key]:draft('3')}});assert.doesNotMatch(same.form.querySelector('[data-draft-notice]').textContent,/geändert/);
});

test('beim Öffnen werden verfallene Entwürfe anderer Aufträge aufgeräumt',()=>{
  const old=days=>JSON.stringify({v:1,savedAt:new Date(Date.now()-days*86400000).toISOString(),step:1,fields:{},checks:{},damages:[],paint:[]});
  const other='wg-protocol-draft:v1:panel:return:neu:order-9',fresh='wg-protocol-draft:v1:panel:return:neu:order-8',broken='wg-protocol-draft:v1:panel:intake:neu:order-7';
  const m=mount({store:{[other]:old(30),[fresh]:old(1),[broken]:'{kaputt'}});
  assert.equal(m.w.localStorage.getItem(other),null);assert.equal(m.w.localStorage.getItem(broken),null);assert.notEqual(m.w.localStorage.getItem(fresh),null,'frischer Entwurf bleibt');
});
