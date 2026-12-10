import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';
for(const colorScheme of ['dark','light'])for(const width of [320,390,768,1024,1440]){
 test(`order evidence ${colorScheme} ${width}px`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:1000},colorScheme}),{page}=f;
  const order=await f.seedOrder({intake:{savedAt:'2026-11-01T10:00:00Z',customerSignature:'synthetic-signature',photos:[]},pending:{intake:{createdAt:'2026-11-02T10:00:00Z',content:{photos:[]}}},workflow:{intake:{state:'skipped',reason:'Separat dokumentierter Schritt',at:'2026-11-01T10:00:00Z'}}});
  const writes=[];page.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});
  await page.goto(origin+'/#auftrag='+order.id);await page.locator('#order-tab-notes').click();
  assert.equal(await page.locator('[data-evidence-document]').count(),4);assert.equal(await page.locator('[role=tab]').count(),5);
  assert.match(await page.locator('[data-evidence-document=intake]').textContent(),/Vom Kunden unterschrieben.*Offene Fassung.*Übersprungen/s);
  await page.locator('[data-order-media=stored] summary').click();await page.getByText('Keine gespeicherten Medien vorhanden.').waitFor();
  assert.deepEqual(writes,[],'opening evidence must not write');
  const overflow=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth,tabs:[...document.querySelectorAll('.order-tabs button')].map(el=>({text:el.querySelector('strong').textContent,width:el.clientWidth,scroll:el.scrollWidth})),offenders:[...document.querySelectorAll('.content *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.left<0||r.right>innerWidth+.5);}).slice(0,12).map(el=>({tag:el.tagName,class:el.className,text:el.textContent.trim().slice(0,50),width:el.getBoundingClientRect().width}))}));
  t.diagnostic('order evidence geometry '+colorScheme+' '+width+' '+JSON.stringify(overflow));
  assert.ok(overflow.page<=overflow.viewport,'evidence causes no horizontal page overflow');
  assert.ok(overflow.tabs.every(tab=>tab.scroll<=tab.width+1),'every order area label wraps inside its target');
  for(const button of await page.locator('.order-evidence button').all()){const box=await button.boundingBox();assert.ok(box.height>=44&&box.width>=44);}
  await page.locator('.workspace').evaluate(el=>{el.scrollTop=0;});await f.screenshot(`order-evidence-${colorScheme}-${width}`);
  await page.locator('[data-evidence-document=return]').scrollIntoViewIfNeeded();assert.match(await page.locator('[data-evidence-document=return]').textContent(),/Datum: Nicht hinterlegt/);await f.screenshot(`order-evidence-documents-${colorScheme}-${width}`);
  await page.locator('#noteform').scrollIntoViewIfNeeded();await f.screenshot(`order-evidence-communication-${colorScheme}-${width}`);
  if(width===1440){await page.evaluate(()=>{document.body.style.zoom='2';});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'200% CSS zoom reflow');await f.screenshot(`order-evidence-${colorScheme}-zoom200`);await page.evaluate(()=>{document.body.style.zoom='';});}
  await page.locator('#noteform textarea').fill('Ungespeichert');let dialogs=0;page.on('dialog',async d=>{dialogs++;await d.dismiss();});
  await page.locator('[data-evidence-document=return] button').click();assert.equal(dialogs,1);assert.equal(await page.locator('#noteform textarea').inputValue(),'Ungespeichert');
  await page.locator('#noteform textarea').fill('');await page.locator('[data-evidence-document=return] button').click();await page.locator('#protocolform').waitFor();
  assert.deepEqual(f.errors,[]);
 });
}

for(const viewport of [{width:390,height:844},{width:768,height:1024},{width:1440,height:900},{width:1920,height:1080}])test('Anfrage und Finanznavigation '+viewport.width,async t=>{
  const f=await browserFixture(t,{viewport}),{page}=f;
  const source={name:'Erika Muster',email:'synthetic@example.invalid',note:'Bitte nur den Innenraum.',packageId:'basis',desiredDate:'2035-10-15',timeWindow:'09:00 bis 11:00',pickupRequested:true,address:'Teststraße 1'};
  const order=await f.seedOrder({source,status:'Preise prüfen',appointment:null,acceptance:null,offer:null});
  for(const hash of ['overview','orders','customers','calendar','mailbox','inbox','finance','documents','settings','auftrag='+order.id]){
    await page.goto(origin+'/#'+hash);
    await page.locator('#content').waitFor();
    assert.ok(await page.locator('#search').isVisible(),hash+' zeigt die Suche');
    assert.equal(await page.locator('[data-theme-toggle]:visible').count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),hash+' passt in den Viewport');
    const boxes=await page.locator('#content').evaluate(root=>{
      const errors=[];
      for(const el of root.querySelectorAll('button,[role=tab],a.button')){
        const box=el.getBoundingClientRect();
        if(!box.width||!box.height||box.bottom<0||box.top>innerHeight)continue;
        const card=el.closest('.card,.fz-card,.fz-receipt,.cloud-row');
        if(el.scrollWidth>el.clientWidth+1||(card&&box.right>card.getBoundingClientRect().right+1))
          errors.push({label:el.getAttribute('aria-label')||el.textContent.trim().slice(0,40),width:el.clientWidth,scroll:el.scrollWidth});
      }
      return errors;
    });
    assert.deepEqual(boxes,[],hash+' · Bedienelemente');

  }
  await page.locator('.inquiry-wish').waitFor();
  assert.ok((await page.locator('.inquiry-wish').innerText()).includes(source.note));
  const controls=page.locator('.tabs.order-tabs button,[data-order-communication-open]:visible');
  for(const control of await controls.all()){
    assert.ok(await control.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=el.parentElement.getBoundingClientRect().right+1));
  }
  await page.locator('#order-tab-price').click();await page.locator('[data-price-line]').first().waitFor();
  assert.equal(await page.locator('[data-line-title]:visible').count(),0);
  await page.locator('[data-click=appointmentWish]').click();
  assert.equal(await page.locator('[name=start]').inputValue(),'2035-10-15T09:00');
  assert.equal(await page.locator('#appointmentform [name=delivery]').inputValue(),'Abholung');
});
