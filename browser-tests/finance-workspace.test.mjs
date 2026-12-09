import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const width of [320,1440])test(`finance dashboard has one compact register, four balanced actions and a scan sheet at ${width}px`,async t=>{
  const {page,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await page.route('**/api/finance/overview',route=>route.fulfill({json:{month:'2026-10',balance:545025,income:202000,
    expenses:45000,result:157000,autoLinked:3,trend:[{date:'2026-10-12',income:202000,expenses:45000}]}}));
  await page.goto(origin+'/#finance');
  const root=page.locator('#finance-workspace'),nav=root.getByRole('navigation',{name:'Finanzregister'});
  await root.getByText('5.450,25',{exact:false}).first().waitFor();
  assert.equal(await nav.getByRole('button').count(),4);
  assert.ok((await nav.boundingBox()).height<=48);
  assert.equal(await root.locator('.finance-choices').count(),0);
  assert.equal(await root.getByText('Alles erledigt – bereit für den Monatsabschluss').isVisible(),true);
  const actions=root.getByRole('region',{name:'Finanz-Schnellaktionen'}).getByRole('button');
  assert.equal(await actions.count(),4);
  const bounds=await actions.evaluateAll(buttons=>buttons.map(button=>{const box=button.getBoundingClientRect();return [Math.round(box.y),Math.round(box.width)];}));
  assert.equal(new Set(bounds.map(([y])=>y)).size,width<500?2:1);
  assert.ok(Math.max(...bounds.map(([,w])=>w))-Math.min(...bounds.map(([,w])=>w))<=1);
  assert.ok(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await root.locator('input[type=file]').count(),0);
  await root.getByRole('button',{name:'+ Beleg scannen',exact:true}).click();
  const sheet=root.getByRole('dialog',{name:'Beleg scannen',exact:true});
  await sheet.waitFor();assert.equal(await sheet.locator('input[type=file]').count(),2);
  if(width<500){const box=await sheet.boundingBox();assert.ok(box.y>0);assert.ok(Math.abs(box.y+box.height-900)<2);}
  await sheet.getByRole('button',{name:'Scan schließen',exact:true}).click();await sheet.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
});
