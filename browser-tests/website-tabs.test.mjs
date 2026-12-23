// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Etappe 0: Beweis für den Website-Reiter-Fehler. Der Befund (public/app.js globaler [data-tab]-Handler)
// wurde bisher nur im Code gelesen; dieser Test zeigt, ob und wie er im echten Browser auftritt.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';

const tabs=[['leistungen','Leistungen'],['seiten','Seiten'],['medien','Medien'],['kontakt','Kontakt'],['seo','SEO']];

const scenarios=[
  {browserName:'chromium',viewport:{width:1440,height:900}},
  {browserName:'chromium',viewport:{width:390,height:844},mobile:true},
  {browserName:'webkit',viewport:{width:390,height:844},mobile:true}
];
for(const scenario of scenarios)test(`alle fünf Website-Reiter bleiben nach dem Klick aktiv · ${scenario.browserName} ${scenario.viewport.width}px`,async t=>{
  const f=await browserFixture(t,scenario),{page,errors}=f;
  await page.goto(f.origin+'/#website');
  await page.locator('.altbestand > summary').click();await page.locator('#website-catalog .website-publication').waitFor();
  const active=async()=>page.evaluate(()=>[...document.querySelectorAll('#website-catalog [data-tab]')].filter(button=>button.classList.contains('primary')||button.getAttribute('aria-selected')==='true'||button.getAttribute('aria-current')==='page').map(button=>button.dataset.tab));
  assert.deepEqual(await active(),['leistungen'],'Startreiter ist Leistungen');
  for(const [id,label] of tabs){
    const button=page.locator(`#website-catalog [data-tab="${id}"]`);
    assert.equal(await button.count(),1,`Reiter ${label} ist genau einmal vorhanden`);
    await button.click();
    // Der globale Klick-Handler rendert das Panel neu; ihm Zeit geben, einen aktiven Reiter zu überschreiben.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(400);
    assert.deepEqual(await active(),[id],`Reiter ${label} bleibt nach dem Klick der aktive Reiter`);
    assert.ok(await page.locator('#website-catalog').isVisible(),'Website-Bereich bleibt sichtbar');
  }
  assert.deepEqual(errors,[]);
});
