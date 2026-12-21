// Etappe 3 · Abnahmebilder und Messungen für Schritt-Assistent und Vor-Ort-Preisprüfung.
// Nur synthetische Daten. Die Bilder landen in test-results/ und im Artefakt panel-browser-evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin} from './harness.mjs';

const viewports=[{width:390,height:844,mobile:true},{width:1366,height:768},{width:1440,height:900}];
const overflow=page=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
const visibleSteps=form=>form.locator('[data-step]:visible').evaluateAll(steps=>steps.map(step=>step.dataset.step));

for(const colorScheme of ['dark','light'])for(const {width,height,mobile} of viewports){
  test(`protocol wizard evidence ${colorScheme} ${width}px`,async t=>{
    const f=await browserFixture(t,{viewport:{width,height},colorScheme,mobile:mobile===true}),{page}=f;
    const order=await f.seedOrder(),prepared=[];
    page.on('request',request=>{if(request.url().includes('/api/protocol/prepare'))prepared.push(request.url());});
    await page.goto(origin+'/#auftrag='+order.id);await page.locator('#order-tab-intake').click();await page.locator('#protocolform').waitFor();
    const form=page.locator('#protocolform');
    const shot=async name=>{await mkdir('test-results',{recursive:true});await form.screenshot({path:`test-results/${name}-${colorScheme}-${width}.png`});};

    // Schritt 1: nur ein Schritt offen, Fortschritt sichtbar, nichts vorbelegt.
    assert.deepEqual(await visibleSteps(form),['1']);
    assert.match(await form.locator('[data-progress-label]').textContent(),/Schritt 1 von 5/);
    assert.ok(await overflow(page)<=0,'Schritt 1 ohne waagerechten Überlauf');
    const targets=await form.locator('[data-progress-step] button,.protocol-nav button:visible').evaluateAll(buttons=>buttons.map(button=>({height:button.getBoundingClientRect().height,width:button.getBoundingClientRect().width,font:parseFloat(getComputedStyle(button).fontSize),clipped:button.scrollWidth>button.clientWidth+1})));
    t.diagnostic('wizard targets '+colorScheme+' '+width+' '+JSON.stringify(targets));
    assert.ok(targets.every(target=>target.height>=44&&target.width>=44),'Tippziele mindestens 44 px');
    assert.ok(targets.every(target=>target.font>=12),'Schrift mindestens 12 px');assert.ok(targets.every(target=>!target.clipped),'Beschriftungen werden nicht abgeschnitten');
    const wrapped=await form.locator('.protocol-progress-name').evaluateAll(names=>names.filter(name=>{const range=document.createRange();range.selectNodeContents(name);return range.getClientRects().length>1;}).map(name=>name.textContent));
    assert.deepEqual(wrapped,[],'Beschriftungen der Fortschrittsleiste brechen nicht mitten im Wort um');
    await shot('protocol-wizard-schritt1');

    // Schritt 2: „Routine abhaken“ berührt nur Wasser und Strom; nichts anderes ist vorausgewählt.
    await form.locator('[data-step-next]').click();assert.deepEqual(await visibleSteps(form),['2']);
    assert.equal(await form.locator('[name=soilingInside]').inputValue(),'');assert.equal(await form.locator('[name=soilingOutside]').inputValue(),'');
    await form.locator('[data-check-all]').click();
    const checked=await form.evaluate(element=>Object.fromEntries(['valuablesRemoved','warningLights','damageKnown','waterAvailable','powerAvailable'].map(key=>[key,element.elements['check-'+key].checked])));
    assert.deepEqual(checked,{valuablesRemoved:false,warningLights:false,damageKnown:false,waterAvailable:true,powerAvailable:true});

    // Unterschreiben ohne Pflichtpunkte: Sprung zu Schritt 2, Meldung dort, kein Serveraufruf.
    await form.locator('[data-step-goto="5"]').click();assert.deepEqual(await visibleSteps(form),['5']);await shot('protocol-wizard-abschluss');
    await form.locator('[data-submit="sign"]').click();
    const alert=form.locator('[data-step="2"] [data-step-alert]');await alert.waitFor();
    assert.deepEqual(await visibleSteps(form),['2']);assert.match(await alert.textContent(),/Verschmutzung innen.*Wertsachen.*Vorschäden/s);
    assert.equal(prepared.length,0,'ohne Pflichtpunkte wird nichts vorbereitet');
    assert.equal(await form.locator('[data-progress-step="2"]').getAttribute('data-incomplete'),'true');
    await shot('protocol-wizard-pflichtmeldung');

    // Pflichtpunkte bewusst setzen: Meldung verschwindet, Unterschriftsdialog öffnet.
    await form.locator('[name=soilingInside]').selectOption('2');await form.locator('[name=soilingOutside]').selectOption('3');
    await form.locator('[name="check-valuablesRemoved"]').check();await form.locator('[name="check-damageKnown"]').check();
    await alert.waitFor({state:'hidden'});
    await form.locator('[data-step-goto="5"]').click();await form.locator('[data-submit="sign"]').click();
    await page.locator('#signatureform').waitFor();assert.equal(prepared.length,1);
    // Das Schließen des Unterschriftsdialogs fragt nach („ungespeicherte Änderungen“); der Test bestätigt das ausdrücklich und wartet, bis der Dialog zu ist.
    const confirmations=[];page.on('dialog',async dialog=>{confirmations.push(dialog.message());await dialog.accept();});
    await page.locator('#modal [data-click="close"]').click();await page.locator('#modal').waitFor({state:'hidden'});

    // Entwurf übersteht Neuladen.
    await form.locator('[data-step-goto="1"]').click();await form.locator('[name=mileage]').fill('45123');
    await page.reload();await page.locator('#order-tab-intake').click();await form.waitFor();
    assert.equal(await form.locator('[name=mileage]').inputValue(),'45123');assert.equal(await form.locator('[name=soilingInside]').inputValue(),'2');
    await form.locator('[data-draft-notice]').waitFor();assert.match(await form.locator('[data-draft-notice]').textContent(),/Entwurf/);
    const notice=await form.locator('[data-draft-notice],[data-draft-notice] button').evaluateAll(items=>items.map(item=>({height:item.getBoundingClientRect().height,font:parseFloat(getComputedStyle(item).fontSize),button:item.tagName==='BUTTON'})));
    assert.ok(notice.every(item=>item.font>=12),'Entwurfshinweis: Schrift mindestens 12 px');assert.ok(notice.filter(item=>item.button).every(item=>item.height>=44),'Entwurfshinweis: Knopf mindestens 44 px');
    await shot('protocol-wizard-entwurf');
    for(let step=1;step<=5;step++){await form.locator(`[data-step-goto="${step}"]`).click();assert.ok(await overflow(page)<=0,'Schritt '+step+' ohne waagerechten Überlauf');}
    assert.deepEqual(f.errors,[]);
  });

  test(`vor-ort price review evidence ${colorScheme} ${width}px`,async t=>{
    const f=await browserFixture(t,{viewport:{width,height},colorScheme,mobile:mobile===true}),{page}=f;
    await page.goto(origin+'/vor-ort#buchung');
    await page.locator('#c-new [name="name"]').fill('Preis Test');await page.locator('#c-new [type="submit"]').click();await page.locator('#v-new').waitFor();await page.locator('#v-new [type="submit"]').click();await page.locator('#s-form').waitFor();await page.locator('#s-form [type="submit"]').click();await page.locator('#a-form').waitFor();
    const box=page.locator('#a-form [name=pricesReviewed]');
    assert.equal(await box.isChecked(),false,'Preisprüfung ist nicht vorbelegt');
    const label=await page.locator('.vo-prices-check').boundingBox();assert.ok(label.height>=44,'Tippziel mindestens 44 px');
    assert.ok(await overflow(page)<=0,'Annahme ohne waagerechten Überlauf');
    await f.screenshot(`vor-ort-preispruefung-${colorScheme}-${width}`);
    await page.locator('#a-form [type="submit"]').click();
    await page.locator('#a-error').waitFor();assert.match(await page.locator('#a-error').textContent(),/Preise/);
    assert.equal(await page.locator('.vo-prices-check').getAttribute('data-invalid'),'true','der fehlende Haken wird markiert');
    assert.ok(await box.evaluate(element=>{const rect=element.getBoundingClientRect();return rect.top>=0&&rect.bottom<=innerHeight;}),'der fehlende Haken liegt nach der Meldung im sichtbaren Bereich');
    assert.equal(await box.evaluate(element=>document.activeElement===element),true,'der fehlende Haken hat den Fokus');
    assert.equal(await page.locator('#a-form').count(),1,'ohne Haken wird nichts gespeichert');
    await f.screenshot(`vor-ort-preispruefung-fehlt-${colorScheme}-${width}`);
    assert.deepEqual(f.errors,[]);
  });
}
