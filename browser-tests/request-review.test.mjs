import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const width of [390,1440])test(`the overview links the missing request information to the price step at ${width}px`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:900}});
  await f.seedOrder({status:'Preise prüfen'});
  await f.page.goto(origin+'/#overview');
  const next=f.page.locator('.action-center').getByRole('button',{name:/Fahrzeugfotos nachfragen/});
  await next.waitFor();
  assert.equal(await f.page.locator('.overview-shell [data-action-kind="price-check"]').count(),1);
  await next.click();
  const review=f.page.locator('#request-review');
  assert.equal(await review.evaluate(el=>el.open),false);await review.locator('summary').click();
  await review.getByText('Fahrzeugfotos nachfragen',{exact:true}).waitFor();
  assert.ok(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(f.requests.some(request=>request.path.startsWith('/api/request-review')&&request.method==='POST'),false);
  assert.deepEqual(f.errors,[]);
});
