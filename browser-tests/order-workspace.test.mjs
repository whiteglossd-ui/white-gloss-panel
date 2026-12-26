// Uses the existing isolated GitHub runner; never starts a local website server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const colorScheme of ['dark','light'])for(const width of [320,390,768,1440]){
  test(`order workspace ${colorScheme} ${width}px`,async t=>{
    const f=await browserFixture(t,{viewport:{width,height:width===390?844:900},colorScheme}),{page}=f;
    const order=await f.seedOrder({pending:{offer:{createdAt:new Date().toISOString(),content:{lines:[],totalCents:43625}}},workflow:{intake:{state:'skipped',reason:'Kunde nicht vor Ort',at:new Date().toISOString()}},source:{name:'Erika Muster',phone:'+49 170 0000000',email:'customer@example.invalid',address:'Teststraße 1',city:'Horb',vehicle:'Mercedes-Benz C-Klasse',plate:'FDS-WG 1',desiredDate:'2035-10-14',timeWindow:'Vormittags'}});
    const dialogs=[];page.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.dismiss();});
    await page.goto(origin+'/#auftrag='+order.id);await page.locator('.order-tabs').waitFor();
    assert.doesNotMatch(await page.locator('#content').innerText(),/\b\d{4}-\d{2}-\d{2}\b/);
    assert.equal(await page.locator('[role="tablist"]').count(),1);
    assert.equal(await page.locator('.order-tabs [role="tab"]').count(),5);
    assert.equal(await page.locator('.card:has(>.order-next) .primary:visible').count(),1);
    // Die vorhandenen Kontaktkanäle bleiben gemeinsam im Auftragskopf.
    const contact=await page.locator('.order-contact a').evaluateAll(links=>links.map(a=>{const r=a.getBoundingClientRect();return {href:a.getAttribute('href').split(/[:?]/)[0],w:r.width,h:r.height,inside:r.left>=0&&r.right<=innerWidth+.5&&a.scrollWidth<=a.clientWidth+1};}));
    assert.deepEqual(contact.map(c=>c.href),['#mailbox','tel']);
    assert.ok(contact.every(c=>c.inside&&c.h>=40&&(width>760||c.w>=44)),'contact links are reachable: '+JSON.stringify(contact));
    if(width<=760){const bar=await page.locator('.order-commandbar>.button,.order-more>summary').evaluateAll(nodes=>nodes.map(n=>({h:Math.round(n.getBoundingClientRect().height),fits:n.scrollWidth<=n.clientWidth+1})));assert.ok(bar.every(b=>b.h<=50&&b.fits),'back and more stay on one line: '+JSON.stringify(bar));}
    const chat=page.locator('[data-order-communication-open]');
    await chat.waitFor();
    assert.ok(await chat.evaluate(button=>{
      const b=button.getBoundingClientRect(),card=button.closest('.order-communication').getBoundingClientRect();
      return b.left>=card.left&&b.right<=card.right+0.5&&b.top>=card.top&&b.bottom<=card.bottom+0.5;
    }));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
    const quick=page.locator('.panel-tools>summary');
    assert.ok(await quick.evaluate(el=>['none','normal','""'].includes(getComputedStyle(el,'::after').content)&&!el.textContent.includes('>')));
    assert.equal(await page.locator('.guided-workflow').count(),0);
    assert.match(await page.locator('.order-overview').textContent(),/Terminvorschlag · unbestätigt/);
    assert.match(await page.locator('#order-tab-intake').textContent(),/Kein Protokoll.*Übersprungen/);
    assert.match(await page.locator('#order-tab-price').textContent(),/Unterschrift offen/);
    for(const area of ['source','price','intake','return','payment','notes']){
      if(area==='return')await page.locator('.protocol-switch [data-tab="return"]').click();
      const button=page.locator('#order-tab-'+area);await button.click();
      assert.equal(await button.getAttribute('aria-selected'),'true',area+' must open without changes');
      assert.deepEqual(dialogs,[],'untouched forms must not ask to discard changes');
      await page.locator('#order-panel-'+area).waitFor();
      // Handy: jede Beschriftung, jeder Hinweis, Abschnittstitel und jede aufklappbare Zeile in jedem der sechs Bereiche ist lesbar.
      if(width<=760){const small=await page.locator('#order-panel-'+area).evaluate(panel=>{const found=[],check=(selector,min)=>{for(const el of panel.querySelectorAll(selector)){if(!el.getClientRects().length)continue;const size=parseFloat(getComputedStyle(el).fontSize);if(size<min)found.push(selector+' '+size+'px: '+el.textContent.trim().slice(0,40));}};check('label',15);check('.hint',13);check('.sectiontitle',17);check('details>summary',16);return found;});assert.deepEqual(small,[],area+': form text is readable on phones');}
      const box=await button.boundingBox();assert.ok(box.height===44&&box.width>=48);
      if(area==='price'){
        const total=await page.locator('[data-price-total]').evaluate(el=>{const r=el.getBoundingClientRect(),card=el.closest('.catalog-total').getBoundingClientRect(),c=getComputedStyle(el),range=document.createRange();range.selectNodeContents(el);const text=range.getBoundingClientRect();return {font:c.fontFamily,size:parseFloat(c.fontSize),weight:c.fontWeight,left:text.left,right:text.right,cardLeft:card.left,cardRight:card.right,width:r.width,scroll:el.scrollWidth,client:el.clientWidth};});
        t.diagnostic('order total '+colorScheme+' '+width+' '+JSON.stringify(total));
        assert.ok(/^['"]?Barlow['"]?(?:,|$)/.test(total.font)&&total.weight==='700'&&total.size===(width<=760?14:15),'the complete total remains readable in the UI text font');
        assert.ok(total.left>=total.cardLeft&&total.right<=total.cardRight&&total.scroll<=total.client+1,'the full total fits within its card');
      }
      const overflow=await page.evaluate(()=>({page:document.documentElement.scrollWidth,viewport:innerWidth,offenders:[...document.querySelectorAll('.content *')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&(r.left<0||r.right>innerWidth+.5);}).slice(0,12).map(el=>({tag:el.tagName,class:el.className,text:el.textContent.trim().slice(0,50),width:el.getBoundingClientRect().width}))}));
      if(overflow.page>overflow.viewport)t.diagnostic('order overflow '+area+' '+JSON.stringify(overflow));
      assert.ok(overflow.page<=overflow.viewport,'no page overflow: '+area);
    }
    await page.locator('#order-tab-source').click();await page.locator('#order-tab-source').focus();await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#order-tab-price').evaluate(el=>el===document.activeElement),true);
    assert.equal(await page.locator('.pending h3').textContent(),'Angebot · wartet auf Kundenunterschrift');
    assert.equal(await page.locator('.topbar .panel-tools>summary').isVisible(),true);
    assert.ok(await page.locator('.order-tabs').evaluate(el=>el.clientHeight<=44&&getComputedStyle(el).overflowX==='auto'),'tabs form a single scrollable rail');
    await f.screenshot(`order-workspace-${colorScheme}-${width}`);
    const photo=page.locator('#bookingphotoform input[type=file]');
    await photo.setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('synthetic fixture')});
    await page.locator('#order-tab-intake').click();
    assert.equal(await page.locator('#order-tab-price').getAttribute('aria-selected'),'true','selected photos must remain protected');
    assert.equal(dialogs.length,1);assert.match(dialogs[0],/ungespeicherte/);
    await photo.setInputFiles([]);dialogs.length=0;
    await page.locator('#order-tab-intake').click();await page.locator('.protocol-switch [data-tab="return"]').click();await f.screenshot(`order-return-${colorScheme}-${width}`);
    assert.deepEqual(dialogs,[]);
    assert.deepEqual(f.errors,[]);
  });
}

for(const viewport of [{width:390,height:844},{width:1440,height:900}])test('Manuelle Phase und Nachtrag '+viewport.width,async t=>{
  const f=await browserFixture(t,{viewport}),{page}=f;
  const order=await f.seedOrder({acceptance:{at:'2030-01-01T10:00:00Z',signature:'fixture-signature'}});
  await page.goto(origin+'/#auftrag='+order.id);
  await page.locator('.order-more summary').click();await page.locator('[data-click=editOrderStatus]').click();
  await page.locator('#statusform select').selectOption('In Arbeit');await page.locator('#statusform button[type=submit]').click();
  await page.locator('#order-tab-price').click();await page.locator('[data-price-edit]').first().click();
  await page.locator('dialog[open] [data-line-price]').fill('500,00');await page.locator('[data-price-apply]:visible').click();
  await page.locator('[data-click=amendOffer]').click();
  const form=page.locator('#amendOfferForm');await form.locator('textarea').fill('Zusatzaufwand nach Prüfung');
  await form.locator('input[type=file]').setInputFiles({name:'befund.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64')});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  for(const button of await form.locator('button').all())assert.ok(await button.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=el.parentElement.getBoundingClientRect().right+1));
  // Mehrkosten: kein Weg ohne schriftliche Bestätigung des Kunden.
  assert.equal(await form.locator('[value=owner]').count(),0);
  await form.locator('[value=portal]').click();await form.waitFor({state:'hidden'});
  const data=JSON.parse((await f.env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(order.id).first()).data);
  assert.equal(data.status,'In Arbeit');assert.notEqual(data.offer.totalCents,50000);assert.equal(data.pending.offer.content.totalCents,50000);assert.equal(data.pending.offer.content.amendment.photos.length,1);
});
