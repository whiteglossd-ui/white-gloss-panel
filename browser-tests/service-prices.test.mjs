import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';
for(const browserName of ['chromium','webkit','firefox'])test(`service prices remain editable and durable on ${browserName}`,async t=>{
 const f=await browserFixture(t,{browserName,viewport:{width:390,height:844}}),{page}=f;
 await page.goto(origin+'/#services');await page.locator('#services-form').waitFor();
 assert.equal(await page.locator('[data-service-price="keramik-ultra"]').count(),0);
 assert.equal(await page.getByText('Zusätzliche Keramikschichten',{exact:true}).count(),0);
 const input=page.locator('[data-service-price="ozon"]');assert.equal(await input.inputValue(),'99,00');
 await input.fill('89,00');await page.locator('#services-form [type="submit"]').click();await page.getByText('Dienstleistungspreise gespeichert.',{exact:true}).waitFor();
 await page.reload();await page.locator('#services-form').waitFor();assert.equal(await input.inputValue(),'89,00');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
 await f.screenshot('dienstleistungen-'+browserName);
 await page.goto(origin+'/#prices');await page.locator('#price-quick').waitFor();assert.match(await page.locator('#price-quick').textContent(),/89,00/);
 await page.goto(origin+'/#services');await page.locator('[data-service-reset="ozon"]').click();await page.locator('#services-form [type="submit"]').click();await page.getByText('Dienstleistungspreise gespeichert.',{exact:true}).waitFor();assert.equal(await input.inputValue(),'99,00');
 assert.deepEqual(f.errors,[]);
});
