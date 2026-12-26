import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {manualCatalogSource} from '../src/catalog.mjs';
import {pricingHTML,mountPricing,readPricing} from '../dist/client/pricing.js';

test('price editor keeps High End extras included and reprices them explicitly when the package changes',t=>{
  const source=manualCatalogSource({packageId:'highend',classId:'kompakt',extraIds:[],delivery:'Kunde bringt'});
  const dom=new JSDOM('<!doctype html><body></body>');t.after(()=>dom.window.close());
  dom.window.document.body.innerHTML=pricingHTML({source,status:'Preise prüfen'});
  const form=dom.window.document.querySelector('#priceform');mountPricing(form);
  assert.match(form.querySelector('[data-package-guidance]').textContent,/Zustand und Zusätze sind im Preis enthalten/);assert.match(form.querySelector('[data-package-guidance]').textContent,/Lackkorrektur nach Messwerten/);
  form.querySelector('[data-price-extra]').value='glas';form.querySelector('[data-price-add-extra]').click();
  let row=form.querySelector('[data-id="extra-glas"]');assert.equal(row.querySelector('[data-line-price]').value,'0,00');assert.match(row.querySelector('[data-line-description]').value,/enthalten/);
  const select=form.querySelector('[data-price-package]');select.value='premium';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  row=form.querySelector('[data-id="extra-glas"]');assert.equal(row.querySelector('[data-line-price]').value,'60,00');assert.doesNotMatch(row.querySelector('[data-line-description]').value,/enthalten/);
  const result=readPricing(form);assert.equal(result.totalCents,43900,'379 + 60 wie auf der Webseite');assert.equal(result.lines.find(line=>line.kind==='package').amountCents,37900);
});

function editor(t,order){
  const dom=new JSDOM('<!doctype html><body></body>');t.after(()=>dom.window.close());
  dom.window.document.body.innerHTML=pricingHTML({status:'Preise prüfen',...order});
  const form=dom.window.document.querySelector('#priceform');mountPricing(form);
  const change=(element,value)=>{element.value=value;element.dispatchEvent(new dom.window.Event('input',{bubbles:true}));element.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  const add=id=>{form.querySelector('[data-price-extra]').value=id;form.querySelector('[data-price-add-extra]').click();};
  const amounts=()=>Object.fromEntries(readPricing(form).lines.map(line=>[line.catalogId??line.id,line.amountCents/100]));
  return {form,change,add,amounts,remove:id=>form.querySelector(`[data-catalog-id="${id}"] [data-price-remove]`).click(),total:()=>readPricing(form).totalCents/100,
    price:id=>form.querySelector(`[data-catalog-id="${id}"] [data-line-price]`),row:id=>form.querySelector(`[data-catalog-id="${id}"]`),error:()=>form.querySelector('#form-error').textContent};
}
const classic=(classId='kompakt',extraIds=[])=>({source:manualCatalogSource({packageId:'basis',classId,extraIds,delivery:'Kunde bringt'})});

test('V10: Classic + Dachhimmel ergibt im Preisformular 249 € und nach dem Entfernen wieder 169 €',t=>{
  const f=editor(t,classic());assert.equal(f.total(),169);
  f.add('dachhimmel');assert.deepEqual(f.amounts(),{basis:169,dachhimmel:80});assert.equal(f.total(),249);
  assert.match(f.form.querySelector('[data-price-total]').textContent,/249,00/);
  f.remove('dachhimmel');assert.deepEqual(f.amounts(),{basis:169});
  // Klasse gewechselt: 209 + 80 = 289, ohne Extra 209.
  f.add('dachhimmel');f.change(f.form.querySelector('[data-price-class]'),'suv');assert.equal(f.total(),289);
  f.remove('dachhimmel');assert.equal(f.total(),209);
});

test('V10: Alcantara und Dachhimmel zählen im Preisformular nur einmal, mit Begründung an der Zeile',t=>{
  const f=editor(t,classic());f.add('dachhimmel');f.add('alcantara');
  assert.deepEqual(f.amounts(),{basis:169,dachhimmel:0,alcantara:100});assert.equal(f.total(),269);
  assert.match(f.row('dachhimmel').querySelector('[data-line-description]').value,/nur einmal berechnet/);
  f.remove('alcantara');assert.deepEqual(f.amounts(),{basis:169,dachhimmel:80});
  assert.doesNotMatch(f.row('dachhimmel').querySelector('[data-line-description]').value,/nur einmal berechnet/);
});

test('eigene Beträge bleiben im Preisformular stehen, auch nach Extras und Klassenwechsel',t=>{
  const f=editor(t,classic());f.change(f.price('basis'),'200,00');f.add('dachhimmel');f.change(f.form.querySelector('[data-price-class]'),'transporter');
  assert.deepEqual(f.amounts(),{basis:200,dachhimmel:80});
  // Extra von Hand geändert: 169 + 45 = 214 → 219. Der eigene Extrapreis bleibt danach stehen.
  const g=editor(t,classic());g.add('dachhimmel');g.change(g.price('dachhimmel'),'45,00');assert.deepEqual(g.amounts(),{basis:174,dachhimmel:45});
  g.add('ozon');assert.deepEqual(g.amounts(),{basis:174,dachhimmel:45,ozon:50},'169 + 45 + 50 = 264 → 269, Gleichstand nach oben');
});

test('Öffnen allein ändert keinen gespeicherten Preis',t=>{
  const lines=[{id:'package',kind:'package',catalogId:'basis',title:'White-Gloss Classic',description:'',amountCents:14900},{id:'extra-dachhimmel',kind:'extra',catalogId:'dachhimmel',title:'Dachhimmelreinigung',description:'',amountCents:4900}];
  const f=editor(t,{...classic(),assessment:{lines,condition:'',discountCents:0,totalCents:19800,pickupCents:0,pricesReviewed:true}});
  assert.deepEqual(f.amounts(),{basis:149,dachhimmel:49});assert.equal(f.form.dataset.dirty,undefined);
  f.add('ozon');assert.deepEqual(f.amounts(),{basis:149,dachhimmel:49,ozon:50},'alter Paketpreis gilt als von Hand gesetzt');
});

test('Anfrage aus dem Konfigurator: Fahrzeugklasse ist vorgewählt, der Gesamtpreis bleibt; Portal-Extras nicht doppelt',t=>{
  const source={requestKind:'konfigurator',package:'White-Gloss Classic',vehicleClass:'Mittelklasse, Limousine, SUV, Cabrio',extras:[],amountCents:30900,raw:{class_id:'mittelklasse',package_id:'classic'}};
  const f=editor(t,{source});assert.equal(f.form.querySelector('[data-price-class]').value,'suv');assert.equal(f.total(),309);
  f.add('dachhimmel');assert.equal(f.total(),389,'309 + 80');f.change(f.form.querySelector('[data-price-class]'),'transporter');assert.equal(f.total(),389);f.remove('dachhimmel');assert.equal(f.total(),309);
  // Ausdrücklich ein Paket gewählt: Ab dann gilt der Katalogpreis der eingestellten Klasse (379 × 1,55 = 587,45 → 589).
  f.change(f.form.querySelector('[data-price-package]'),'premium');assert.equal(f.total(),589);
  const portal=editor(t,{...classic(),assessment:{lines:[{id:'package',kind:'package',catalogId:'basis',title:'White-Gloss Classic',description:'',amountCents:16900},{id:'portal-ozon-ab12cd34',kind:'extra',catalogId:'ozon',title:'Geruchsbehandlung mit Ozon',description:'Vom Kunden im Portal gewünscht',amountCents:5000}],condition:'',discountCents:0,totalCents:21900,pickupCents:0,pricesReviewed:false}});
  portal.add('ozon');assert.match(portal.error(),/bereits vorhanden/);assert.equal(portal.total(),219);
});

test('Abholung nach Entfernung: „Preis offen“ im Preisformular, bis ein Betrag oder „Abholung kostenlos“ gewählt ist',t=>{
  const away=()=>editor(t,{source:manualCatalogSource({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Abholung',citySlug:'calw'})});
  const pickup=form=>form.querySelector('[data-kind="pickup"]'),state=f=>readPricing(f.form).lines.find(line=>line.kind==='pickup');
  const f=away(),note=f.form.querySelector('[data-pickup-open]');
  assert.equal(note.hidden,false);assert.match(note.textContent,/Abholpreis ist noch offen/);
  assert.equal(pickup(f.form).querySelector('[data-price-value]').textContent,'Preis offen');assert.equal(f.form.querySelector('[data-price-pickup]').textContent,'Preis offen');assert.equal(state(f).priceOpen,true);
  f.change(pickup(f.form).querySelector('[data-line-price]'),'45,00');
  assert.equal(note.hidden,true);assert.equal(state(f).priceOpen,undefined);assert.equal(f.total(),214);assert.match(f.form.querySelector('[data-price-pickup]').textContent,/45,00/);
  // Betrag wieder gelöscht: noch immer keine Entscheidung.
  f.change(pickup(f.form).querySelector('[data-line-price]'),'');assert.equal(note.hidden,false);assert.equal(state(f).priceOpen,true);
  const g=away();g.form.elements.pricesReviewed.checked=true;g.form.querySelector('[data-pickup-free]').click();
  assert.equal(g.form.querySelector('[data-pickup-open]').hidden,true);assert.equal(state(g).priceOpen,undefined);assert.equal(state(g).amountCents,0);
  assert.equal(pickup(g.form).querySelector('[data-price-value]').textContent,'Kostenlos');assert.equal(g.form.querySelector('[data-price-pickup]').textContent,'Kostenlos');assert.equal(g.form.dataset.dirty,'true');assert.equal(g.form.elements.pricesReviewed.checked,false);
  // Gespeicherter Entwurf zeigt den offenen Preis wieder an.
  const lines=[{id:'pickup',kind:'pickup',title:'Abholung und Rückbringung',description:'',amountCents:0,priceOpen:true}];
  const h=editor(t,{source:{},assessment:{lines,condition:'',discountCents:0,totalCents:0,pickupCents:0,pricesReviewed:false}});assert.equal(h.form.querySelector('[data-pickup-open]').hidden,false);
});

test('Entfernte Abholzeile bleibt „Preis offen“; „Abholung kostenlos“ setzt sie wieder ein',t=>{
  const f=editor(t,{source:manualCatalogSource({packageId:'basis',classId:'kompakt',extraIds:[],delivery:'Abholung',citySlug:'calw'})});
  const note=f.form.querySelector('[data-pickup-open]');f.form.querySelector('[data-kind="pickup"] [data-price-remove]').click();
  assert.equal(note.hidden,false);assert.equal(f.form.querySelector('[data-price-pickup]').textContent,'Preis offen');
  f.form.querySelector('[data-pickup-free]').click();assert.equal(note.hidden,true);
  const line=readPricing(f.form).lines.find(item=>item.kind==='pickup');assert.equal(line.amountCents,0);assert.equal(line.priceOpen,undefined);assert.equal(f.total(),169);
});

test('Entwurf ohne Einzelpositionen zeigt die fehlende Abholzeile offen an',t=>{
  const draft=(citySlug,pickupCents=0,packageId='basis')=>editor(t,{source:manualCatalogSource({packageId,classId:'kompakt',extraIds:[],delivery:'Abholung',citySlug}),assessment:{condition:'',services:'Classic mit Abholung',totalCents:16900+pickupCents,pickupCents}});
  const away=draft('calw');assert.equal(away.form.querySelector('[data-pickup-open]').hidden,false);assert.equal(readPricing(away.form).lines.find(line=>line.kind==='pickup').priceOpen,true);
  const near=draft('sulz-am-neckar',0,'premium');assert.equal(near.form.querySelector('[data-pickup-open]').hidden,true);assert.equal(near.form.querySelector('[data-kind="pickup"]'),null);
  const priced=draft('calw',4500);assert.equal(priced.form.querySelector('[data-pickup-open]').hidden,true);assert.equal(priced.total(),214);
});

test('Abholung von Hand hinzugefügt: Preis offen, außer der Ort ist kostenlos',t=>{
  for(const [city,open] of [['Calw',true],['Horb am Neckar',false],['',true]]){
    const f=editor(t,{source:{...classic().source,city}});assert.equal(f.form.querySelector('[data-pickup-open]').hidden,true);
    f.form.querySelector('[data-price-add-pickup]').click();
    assert.equal(f.form.querySelector('[data-pickup-open]').hidden,!open,city);assert.equal(readPricing(f.form).lines.find(line=>line.kind==='pickup').priceOpen===true,open,city);
    f.form.querySelector('[data-kind="pickup"] [data-price-remove]').click();assert.equal(f.form.querySelector('[data-pickup-open]').hidden,true);
  }
});
