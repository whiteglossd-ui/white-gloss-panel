// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Bildbeleg für Etappe 0 bis 2: Start, Glocke, Postfach, Auftrag, Website-Reiter und Papierkorb mit
// synthetischen Daten, jeweils Handy (390) und Desktop (1366), dunkel und hell. Die Bilder landen im
// Artefakt panel-browser-evidence. Geprüft werden außerdem Tippziele (44 px) und die Lage nach dem Reiterwechsel.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';
import {seedMixed} from '../tests/panel-counts-seed.mjs';

const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark'},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];
const settle=async page=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(500);};
const tall=async(page,selector,label)=>{
  for(const box of await page.locator(selector).evaluateAll(nodes=>nodes.filter(node=>node.getClientRects().length).map(node=>{const rect=node.getBoundingClientRect();return {h:rect.height,w:rect.width,text:(node.textContent||'').trim().slice(0,30)};})))
    assert.ok(box.h>=43.5,`${label} „${box.text}“ ist mindestens 44 px hoch (gemessen ${box.h})`);
};

for(const scenario of scenarios)test(`Bildbeleg Etappe 0 bis 2 · ${scenario.name}`,async t=>{
  const f=await browserFixture(t,scenario),{page}=f;
  await seedMixed(f.env,f.seedOrder);
  await f.seedOrder({status:'Angebot offen',trash:{deletedAt:'2026-12-18T09:30:00.000Z',reason:'Doppelt angelegt'}});

  // Start mit allen sechs Quellen
  await page.goto(f.origin+'/');await page.locator('#today-groups [data-today-count]').first().waitFor();
  await page.waitForFunction(()=>[...document.querySelectorAll('#today-groups [data-today-count]')].every(node=>/^\d+$/.test(node.textContent.trim())));
  await settle(page);await tall(page,'#today-groups .today-group','Heute-Gruppe');
  await f.screenshot('etappe-start-'+scenario.name);

  // Glocke offen
  await page.locator('.panel-notifications summary').click();
  await page.locator('.panel-notifications section a[data-notification-group]').first().waitFor();
  await settle(page);await tall(page,'.panel-notifications section a','Glocken-Zeile');await tall(page,'.panel-notifications section button','Glocken-Knopf');
  await f.screenshot('etappe-glocke-'+scenario.name,{fullPage:false});
  await page.keyboard.press('Escape');

  // Postfach
  await page.goto(f.origin+'/#mailbox');await settle(page);
  await f.screenshot('etappe-postfach-'+scenario.name);

  // Auftrag: Reiterwechsel bringt den Inhalt ins Bild, auch hinter dem festen Kopf
  const order=await f.seedOrder();
  await page.goto(f.origin+'/#auftrag='+order.id);await page.locator('#order-tab-price').waitFor();
  assert.match(await page.locator('.detail-header').textContent(),/Reinigung & Politur/,'Paket aus dem Angebot im Auftragskopf');
  await page.locator('#order-tab-price').click();
  await page.locator('#order-panel-price').waitFor();await settle(page);
  const geometry=await page.evaluate(()=>{
    const panel=document.querySelector('#order-panel-price').getBoundingClientRect(),bar=document.querySelector('.workspace .topbar,.topbar')?.getBoundingClientRect();
    return {top:panel.top,viewport:innerHeight,barBottom:bar?.bottom??0};
  });
  t.diagnostic('Lage nach Reiterwechsel: '+JSON.stringify(geometry));
  assert.ok(geometry.top>=geometry.barBottom-1,'Inhalt liegt nicht hinter dem festen Kopf');
  assert.ok(geometry.top<geometry.viewport*0.6,'Inhalt beginnt im oberen Teil des Bildschirms');
  await f.screenshot('etappe-auftrag-'+scenario.name,{fullPage:false});

  // Website-Reiter bleiben aktiv
  await page.goto(f.origin+'/#website');await page.locator('.altbestand > summary').click();await page.locator('#website-catalog .website-publication').waitFor();
  await page.locator('#website-catalog [data-tab="seiten"]').click();await settle(page);
  assert.equal(await page.locator('#website-catalog .website-toolbar [data-tab].primary').getAttribute('data-tab'),'seiten');
  await f.screenshot('etappe-website-seiten-'+scenario.name);

  // Papierkorb mit Wiederherstellen je Zeile
  await page.goto(f.origin+'/#trash');await page.locator('.trash-table').waitFor();await settle(page);
  await tall(page,'.trash-table button','Papierkorb-Knopf');
  assert.match(await page.locator('.trash-table tbody tr').first().textContent(),/Doppelt angelegt/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Papierkorb ohne waagerechtes Scrollen der Seite');
  await f.screenshot('etappe-papierkorb-'+scenario.name);
  assert.deepEqual(f.errors,[]);
});
