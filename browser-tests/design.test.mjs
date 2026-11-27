// White Gloss Panel in Dunkel und Hell, auf Smartphone und Desktop. Nur auf dem Linux-GitHub-Runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,customer} from './harness.mjs';

const pages = [
  {name: 'panel', path: '/', area: 'operator'},
  {name: 'vor-ort', path: '/vor-ort', area: 'field'},
  {name: 'buchhaltung', path: '/buchhaltung?month=2026-09', area: 'operator'},
  {name: 'kunde', path: '/kunde', area: 'customer', identity: customer},
  {name: 'kanzlei', path: '/kanzlei', area: 'advisor'}
];
const background = {dark: 'rgb(5, 6, 10)', light: 'rgb(242, 243, 245)'};
const primaryInk = {dark: 'rgb(20, 23, 27)', light: 'rgb(246, 247, 249)'};
const viewports = [{width: 390, height: 844}, {width: 1366, height: 800}];

for (const scheme of ['dark', 'light']) for (const viewport of viewports) for (const spec of pages) {
  test(`design ${spec.name} ${scheme} ${viewport.width}px`, async t => {
    const f = await browserFixture(t, {viewport, colorScheme: scheme, ...(spec.identity ? {identity: spec.identity} : {})}), {page} = f;
    await page.goto(origin + spec.path);
    await page.waitForLoadState('networkidle');
    if (spec.name === 'panel') await page.locator('#action-center-title').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const typography=await page.evaluate(()=>({body:getComputedStyle(document.body).fontFamily,loaded:[...document.fonts].filter(font=>font.status==='loaded').map(font=>font.family.replace(/["']/g,''))}));
    assert.match(typography.body,/^['"]?Barlow['"]?,/,'Barlow is the first choice for UI text');
    assert.ok(typography.loaded.includes('Barlow'),'the local Barlow text font loads');
    assert.ok(typography.loaded.every(font=>font==='Barlow'||font==='WG Display'),'only the two local White Gloss font families load');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.area), spec.area, 'data-area');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor), background[scheme], 'page background token');
    const result = await page.evaluate(() => {
      const parse = c => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ground = el => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.9) return c; } return parse(getComputedStyle(document.documentElement).backgroundColor); };
      const bad = [];
      for (const el of document.querySelectorAll('h1,h2,h3,p,label,button,a,td,th,small')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || !el.textContent.trim()) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.opacity === '0') continue;
        const fg = parse(style.color), bg = ground(el), [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
        const ratio = (hi + 0.05) / (lo + 0.05);
        if (ratio < 3) bad.push(`${el.tagName.toLowerCase()}.${el.className} "${el.textContent.trim().slice(0, 24)}" ${ratio.toFixed(2)}`);
      }
      const heading = document.querySelector('#action-center-title');
      let dashboard;
      if (heading) {
        const button = getComputedStyle(document.querySelector('.action-center .card-title .primary'));
        const card = getComputedStyle(document.querySelector('.overview-orders'));
        const stops = [...button.backgroundImage.matchAll(/rgba?\([^)]*\)/g)].map(m => lum(parse(m[0])));
        const ink = lum(parse(button.color));
        dashboard = {
          headingFont: getComputedStyle(heading).fontFamily,
          cardRadius: card.borderTopLeftRadius,
          buttonRadius: button.borderTopLeftRadius,
          buttonInk: button.color,
          gradient: button.backgroundImage.startsWith('linear-gradient('),
          stopContrast: stops.map(stop => (Math.max(stop, ink) + 0.05) / (Math.min(stop, ink) + 0.05))
        };
      }
      return {bad: bad.slice(0, 12), overflow: document.documentElement.scrollWidth > innerWidth, dashboard};
    });
    assert.deepEqual(result.bad, [], 'readable text on its background');
    assert.equal(result.overflow, false, 'no horizontal overflow');
    if (spec.name === 'panel') {
      const {dashboard} = result;
      assert.match(dashboard.headingFont, /^['"]?WG Display['"]?,/);
      assert.ok(typography.loaded.includes('WG Display'), 'the local display face loads for the dashboard heading');
      assert.deepEqual([dashboard.cardRadius, dashboard.buttonRadius], ['14px', '14px']);
      assert.equal(dashboard.buttonInk, primaryInk[scheme]);
      assert.ok(dashboard.gradient && dashboard.stopContrast.length >= 2, 'the primary action uses a gradient');
      assert.ok(dashboard.stopContrast.every(ratio => ratio >= 4.5), 'the primary action remains readable across its gradient');
    }
    await f.screenshot(`design-${spec.name}-${scheme}-${viewport.width}`);
    assert.deepEqual(f.errors, []);
  });
}

for(const colorScheme of ['dark','light'])for(const width of [320,1440])test(`Widerruf ${colorScheme} ${width}px und Druckansicht`,async t=>{
  const f=await browserFixture(t,{identity:customer,colorScheme,viewport:{width,height:850}}),{page,context,app}=f;
  await f.seedOrder();
  await page.goto(origin+'/api/portal/widerruf');
  await page.getByRole('heading',{name:'Vertrag widerrufen'}).waitFor();
  assert.equal(await page.locator('link[href="/withdrawal.css"]').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const button=page.getByRole('button',{name:'Weiter zur Prüfung'});
  assert.ok((await button.boundingBox()).height>=44);
  await button.focus();assert.equal(await button.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  await page.getByLabel('Ihr Name').fill('Erika Muster');
  await page.getByRole('button',{name:'Weiter zur Prüfung'}).click();
  const body=await page.locator('form[action$="/bestaetigen"]').evaluate(form=>new URLSearchParams(new FormData(form)).toString());
  const cookie=(await context.cookies(origin)).find(entry=>entry.name==='__Host-wg-session');
  const response=await app.fetch(new Request(origin+'/api/portal/widerruf/bestaetigen',{method:'POST',headers:{origin,'content-type':'application/x-www-form-urlencoded',cookie:'__Host-wg-session='+cookie.value},body}));
  assert.equal(response.status,303);
  await page.goto(new URL(response.headers.get('location'),origin).href);
  await page.getByRole('heading',{name:'Widerruf eingegangen'}).waitFor();
  await page.emulateMedia({media:'print'});
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('main')).color),'rgb(20, 24, 29)');
  await f.screenshot(`withdrawal-${colorScheme}-${width}`);
  assert.deepEqual(f.errors,[]);
});
