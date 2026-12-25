import test from 'node:test';
import assert from 'node:assert/strict';
import {openPage,scenarios} from './datenkern-hilfe.mjs';

// Lars, 24.12.2026: Pakete, Express, Empfehlungen, Regeln und gespiegelte Vorschau im echten Browser. Übernehmen veröffentlicht nie.
for(const scenario of scenarios.filter(item=>item.full))test(`Konfigurator: Vorschau, Empfehlungen, Express · Betreiber · ${scenario.name}`,async t=>{
  const {f,page,idle,click,fits,clean,seen}=await openPage(t,scenario);
  const shot=async(name,options)=>f.screenshot(`datenkern-konfigurator-${name}-${scenario.name}`,options);
  await click('[data-section="konfigurator"]');
  assert.deepEqual(await page.locator('#datenkern details[data-area]').evaluateAll(nodes=>nodes.map(node=>node.dataset.area)),['empfehlungen','regeln','modelle','ohnepreis','ziele','abschnitte','fragen']);
  const ergebnis=page.locator('#datenkern [data-auto-ergebnis]'),waehlen=async(name,value)=>{await page.locator(`#datenkern [data-auto="${name}"]`).selectOption(value);await idle();};
  // Kontrollpreise aus der Matrix: Kompakt leicht, danach SUV stark.
  assert.match((await ergebnis.innerText()).replace(/\s+/g,' '),/Classic.*169 €.*Signature.*379 €.*Ceramic.*599 €.*High End.*1\.199 €/);
  assert.match(await ergebnis.innerText(),/Deine Pakete werden anhand deines Zustandes berechnet/);
  await fits('Konfigurator Vorschau');await shot('vorschau');
  await waehlen('klasse','mittelklasse');for(const feld of ['innen','aussen','lack','tierhaare','geruch','dachhimmel'])await waehlen(feld,'stark');
  assert.match((await ergebnis.innerText()).replace(/\s+/g,' '),/Classic.*619 €.*Signature.*839 €.*Ceramic.*1\.149 €.*High End.*1\.499 €/);
  await fits('Konfigurator Vorschau SUV stark');await shot('vorschau-suv-stark');
  assert.doesNotMatch(await page.locator('#datenkern').innerText(),/\d+\s*(?:Std|Stunden|Minuten|Tage)\b/,'keine Zeiten');
  await click('[data-area="empfehlungen"] > summary');await fits('Empfehlungen');await shot('empfehlungen');
  await click('[data-entry="dk_empfehlungen:leasing"]');
  const form=page.locator('#datenkern form[data-form="editor"]');await form.waitFor();
  assert.equal(await form.locator('[name="feld-paket"]').inputValue(),'signature');
  await fits('Leasing-Empfehlung');await shot('leasing-empfehlung');
  await click('[data-action="editor-zurueck"]');
  // Fahrzeugliste: Lars sucht ein Modell oder legt eines nur mit Marke, Modell und Größe an.
  await click('[data-area="modelle"] > summary');await fits('Fahrzeugliste');
  await page.locator('#datenkern [data-ed-suche="modelle"]').fill('golf');await page.locator('#datenkern [data-entry="dk_fahrzeuge:volkswagen-golf"]').waitFor();await fits('Fahrzeugliste Suche');await shot('fahrzeugliste-suche');
  await click('[data-entry="dk_fahrzeuge:volkswagen-golf"]');await form.waitFor();await fits('Fahrzeug Golf');await shot('fahrzeug-golf');await click('[data-action="editor-zurueck"]');
  await click('[data-area="modelle"] [data-action="editor-neu"]');
  const neu=page.locator('#datenkern form[data-form="neu"]');await neu.waitFor();
  await neu.locator('[name="marke"]').fill('VW');await neu.locator('[name="modell"]').fill('Testbus');await neu.locator('[name="aufbau"]').selectOption('van');
  await fits('Neues Fahrzeug');await shot('fahrzeug-neu');await neu.locator('button[type="submit"]').click();await idle();
  assert.ok(seen.some(entry=>entry.method==='POST'&&entry.path==='/api/datenkern/eintraege/dk_fahrzeuge'));
  await page.locator('#datenkern [data-ed-suche="modelle"]').fill('testbus');await page.locator('#datenkern [data-entry="dk_fahrzeuge:vw-testbus"]').waitFor();await shot('fahrzeuge');
  await click('[data-area="ohnepreis"] > summary');await fits('Kein Festpreis');await shot('kein-festpreis');
  await click('[data-section="bearbeiten"]');await click('[data-matrix] > summary');
  assert.match((await page.locator('#datenkern [data-matrix]').innerText()).replace(/\s+/g,' '),/169 €.*379 €.*599 €.*1\.199 €/);await fits('Alle Paketpreise');await shot('preisuebersicht');
  await click('[data-area="express"] > summary');await fits('Express');await shot('express');
  await click('[data-entry="dk_express:komplett"]');await form.waitFor();await fits('Express komplett');await shot('express-komplett');
  await form.locator('[name="preis-0"]').fill('89');await form.locator('button[type="submit"]').click();await idle();
  await page.locator('#datenkern [data-status]').filter({hasText:'Live erst nach Veröffentlichen'}).waitFor();
  assert.ok(seen.some(entry=>entry.method==='PATCH'&&entry.path==='/api/datenkern/eintraege/dk_express/komplett'));
  assert.ok(!seen.some(entry=>entry.path==='/api/datenkern/veroeffentlichen'),'Übernehmen veröffentlicht nicht');
  await click('[data-action="editor-zurueck"]');await click('[data-area="pakete"] > summary');await click('[data-entry="dk_packages:high_end"]');
  await form.waitFor();await fits('Paket High End');await shot('paket-high-end');
  await clean();
});
