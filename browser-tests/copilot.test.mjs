// Neuer Copilot im echten Browser: Open WebUI als iframe im Panel-Rahmen.
// Die externe Copilot-Seite wird synthetisch ersetzt, keine Kundendaten.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';

for(const {name,...scenario} of [
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
])test('Copilot '+name,async t=>{
  const f=await browserFixture(t,scenario),{page}=f;
  await page.route('https://copilot.white-gloss.de/**',route=>route.fulfill({
    status:200,
    contentType:'text/html; charset=utf-8',
    body:'<!doctype html><html lang="de"><body><h1>Test-Copilot</h1></body></html>'
  }));
  await page.goto(f.origin+'/copilot');
  const rahmen=page.locator('#cp-iframe');
  await rahmen.waitFor();
  assert.equal(await rahmen.getAttribute('src'),'https://copilot.white-gloss.de/?model=white-gloss-copilot');
  assert.equal(await rahmen.getAttribute('allow'),'microphone; clipboard-write; fullscreen');
  await page.frameLocator('#cp-iframe').getByRole('heading',{name:'Test-Copilot'}).waitFor();
  await page.waitForFunction(()=>document.querySelector('#cp-status')?.hidden===true);
  assert.equal(await page.locator('#cp-hinweis').isHidden(),true);
  assert.equal(await page.getByRole('link',{name:'Vollbild öffnen'}).getAttribute('href'),'https://copilot.white-gloss.de/?model=white-gloss-copilot');
  assert.ok(await page.locator('.wg-kopf').isVisible(),'Panel-Kopf bleibt');
  if(scenario.mobile)assert.ok(await page.locator('.dk-leiste').isVisible(),'Handy-Leiste bleibt');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'kein waagerechtes Scrollen');
  const klein=await page.locator('.cp-werkzeug a,.dk-leiste a').evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length&&node.getBoundingClientRect().height<43.5).map(node=>node.textContent));
  assert.deepEqual(klein,[],'Tippflächen mindestens 44 px');
  await f.screenshot('copilot-rahmen-'+name);
  assert.deepEqual(f.errors,[]);
});

const seite=body=>({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="de"><body>'+body+'</body></html>'});
test('Copilot: hängende Datei löst keine falsche Warnung aus',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true}),{page}=f;
  await page.route('https://copilot.white-gloss.de/**',route=>route.request().url().endsWith('/haengt.png')?undefined:route.fulfill(seite('<h1>Test-Copilot</h1><img src="/haengt.png" alt="">')));
  await page.clock.install();
  await page.goto(f.origin+'/copilot',{waitUntil:'domcontentloaded'});
  await page.frameLocator('#cp-iframe').getByRole('heading',{name:'Test-Copilot'}).waitFor();
  await page.clock.fastForward(12_500);
  await page.waitForFunction(()=>document.querySelector('#cp-status')?.hidden===true);
  assert.equal(await page.locator('#cp-hinweis').isHidden(),true);
});

test('Copilot: ohne Antwort bleibt die Warnung mit Hinweis',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:844},mobile:true}),{page}=f;
  await page.route('https://copilot.white-gloss.de/**',()=>undefined);
  await page.clock.install();
  await page.goto(f.origin+'/copilot',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#cp-status')?.textContent==='Copilot wird geladen …');
  await page.clock.fastForward(12_500);
  await page.getByText('Copilot lädt noch oder ist nicht erreichbar.').waitFor();
  assert.equal(await page.locator('#cp-hinweis').isVisible(),true);
});
