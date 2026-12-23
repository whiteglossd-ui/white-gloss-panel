import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const width of [320,1440])test(`finance dashboard has one compact register, unique header actions and a scan sheet at ${width}px`,async t=>{
  const {page,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await page.route('**/api/finance/overview',route=>route.fulfill({json:{month:'2026-10',balance:545025,income:202000,
    expenses:45000,result:157000,autoLinked:3,trend:[{month:'2026-10',income:202000,expenses:45000}]}}));
  await page.goto(origin+'/#finance');
  const root=page.locator('#finance-workspace'),nav=root.getByRole('navigation',{name:'Finanzregister'});
  await root.getByText('5.450,25',{exact:false}).first().waitFor();
  assert.equal(await nav.getByRole('button').count(),4);
  assert.ok((await nav.boundingBox()).height<=48);
  assert.equal(await root.locator('.finance-choices').count(),0);
  assert.equal(await root.getByText('Alles erledigt – bereit für den Monatsabschluss').isVisible(),true);
  const actions=root.getByRole('region',{name:'Finanz-Schnellaktionen'}).getByRole('button');
  assert.equal(await actions.count(),2);
  const bounds=await actions.evaluateAll(buttons=>buttons.map(button=>{const box=button.getBoundingClientRect();return [Math.round(box.y),Math.round(box.width)];}));
  assert.equal(new Set(bounds.map(([y])=>y)).size,1);
  assert.ok(Math.max(...bounds.map(([,w])=>w))-Math.min(...bounds.map(([,w])=>w))<=1);
  const fit=await root.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,children:[...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>el.getBoundingClientRect().right+1&&!n.closest('.fz-tabs')).slice(0,10).map(n=>n.className)}));
  assert.ok(fit.scroll<=fit.width+1,JSON.stringify(fit));
  assert.equal(await root.locator('input[type=file]').count(),0);
  assert.equal(await root.getByRole('heading',{name:'Finanzen',exact:true}).count(),1);
  assert.equal(await root.getByText('Ergebnis',{exact:true}).count(),1);
  assert.equal(await root.getByText('Liquiditätsergebnis',{exact:true}).count(),0);
  await root.getByRole('button',{name:/Okt · Einnahmen/}).click();
  assert.match(await root.locator('.fz-trend-value').textContent(),/Einnahmen/);
  await root.getByRole('button',{name:'+ Beleg scannen',exact:true}).click();
  const sheet=root.getByRole('dialog',{name:'Beleg scannen',exact:true});
  await sheet.waitFor();assert.equal(await sheet.locator('input[type=file]').count(),2);
  if(width<500){const box=await sheet.boundingBox();assert.ok(box.y>0);assert.ok(Math.abs(box.y+box.height-900)<2);}
  await sheet.getByRole('button',{name:'Scan schließen',exact:true}).click();await sheet.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
});

for(const width of [390,1440])test(`finance receipt has one full-width primary action and an inline refresh at ${width}px`,async t=>{
  const {page,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await page.route('**/api/accounting?*',route=>route.fulfill({json:{documents:[
    {id:'e3daae61-1f54-4f13-981d-1cd9bfa385cb',folder:'review',filename:'Unterlagen.pdf',mime:'application/pdf',receivedAt:'2026-10-10',
      aiReview:{status:'READY',kind:'invoice',partner:'Beispiel GmbH',amountMinor:10299,currency:'EUR'}}
  ]}}));
  await page.goto(origin+'/#finance-receipts');
  const card=page.locator('.fz-receipt'),primary=card.getByRole('button',{name:'Beleg in Qonto suchen',exact:true});
  await primary.waitFor();
  assert.equal(await card.locator('.primary').count(),1);
  assert.ok(await primary.evaluate(button=>button.clientWidth>=button.parentElement.clientWidth-30));
  const filters=page.getByRole('group',{name:'Belege filtern'});
  assert.equal(await filters.getByRole('button',{name:'Belege aktualisieren',exact:true}).count(),1);
  await primary.click();
  await page.getByRole('button',{name:/102,99.*Betragsfilter aufheben/}).waitFor();
  assert.deepEqual(errors,[]);
});

test('single receipt check preserves the neighbouring card and offers incoming-invoice intake',async t=>{
  const {page,errors}=await browserFixture(t,{viewport:{width:390,height:900}});
  const id='e3daae61-1f54-4f13-981d-1cd9bfa385cb',second='feb2c742-80ac-4003-98b4-191fb76080ab';
  let checks=0,loads=0;
  await page.route('**/api/accounting?*',route=>{
    loads++;
    return route.fulfill({json:{documents:[id,second].map(id=>({id,folder:'review',filename:'Unterlagen.pdf',mime:'application/pdf',receivedAt:'2026-10-10'}))}});
  });
  await page.route('**/api/finance/receipt-status',route=>route.fulfill({json:{active:true,mailboxes:2,lastRun:'2026-12-09T10:00:00Z'}}));
  await page.route('**/api/finance/receipt-check',async route=>{
    checks++;
    assert.deepEqual(route.request().postDataJSON(),{documentId:id});
    await route.fulfill({json:{review:{status:'READY',kind:'invoice',partner:'OpenAI Ireland Limited',documentDate:'2026-12-09',amountMinor:10299,currency:'EUR',incomingInvoice:true},matches:[]}});
  });
  await page.goto(origin+'/#finance-receipts');
  const card=page.locator(`[data-receipt-id="${id}"]`),neighbour=page.locator(`[data-receipt-id="${second}"]`);
  await neighbour.evaluate(el=>el.dataset.unchanged='true');
  await card.getByRole('button',{name:'KI prüfen',exact:true}).click();
  await card.getByRole('button',{name:'Als Eingangsrechnung übernehmen',exact:true}).waitFor();
  assert.equal(await neighbour.getAttribute('data-unchanged'),'true');
  assert.equal(loads,1);
  assert.equal(checks,1);
  assert.match(await page.locator('.fz-receipt-status').textContent(),/E-Mail \(2 Postfächer\)/);
  assert.ok(await page.locator('.fz-receipt-status').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'der Stand ist ganz lesbar');
  assert.deepEqual(errors,[]);
});

test('authority triage sends the exact receipt ID and shows one failure message',async t=>{
  const {page}=await browserFixture(t,{viewport:{width:390,height:900}});
  const id='e3daae61-1f54-4f13-981d-1cd9bfa385cb';
  await page.route('**/api/accounting?*',route=>route.fulfill({json:{documents:[{id,folder:'review',filename:'Bescheid.pdf',mime:'application/pdf',receivedAt:'2026-12-09'}]}}));
  await page.route('**/api/finance/triage',route=>{
    assert.deepEqual(route.request().postDataJSON(),{documentId:id,authorityConfirmed:true});
    return route.fulfill({status:422,json:{error:'Prüfsumme fehlt'}});
  });
  await page.goto(origin+'/#finance-receipts');
  await page.getByRole('button',{name:'In Cloud › Behörden verschieben',exact:true}).click();
  await page.getByText('Prüfsumme fehlt',{exact:true}).waitFor();
  assert.equal(await page.getByText('Prüfsumme fehlt',{exact:true}).count(),1);
});
