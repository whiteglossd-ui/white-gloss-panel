import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

for(const width of [320,1440])test(`cockpit has one Today hub, compact stage navigation and global quick actions at ${width}px`,async t=>{
  const {page,seedOrder,errors}=await browserFixture(t,{viewport:{width,height:900}});
  await seedOrder({status:'In Arbeit'});
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  await page.route('**/api/day-planner?*',route=>route.fulfill({json:{entries:[
    {id:'event',day:today,kind:'event',title:'Besprechung',start:'10:00'}
  ],tasks:[{id:'task',day:today,title:'Unterlagen prüfen',start:'11:00'}],undated:0}}));
  let alerts=[{id:7,label:'Hostinger',at:today,amount:1900,currency:'EUR'},{id:8,label:'Google',at:today,amount:900,currency:'EUR'}];
  await page.route('**/api/finance/radar',route=>route.fulfill({json:{alerts,review:0,missing:0}}));
  await page.route('**/api/finance/alerts/review',route=>{
    const {ids}=route.request().postDataJSON();alerts=alerts.filter(item=>!ids.includes(item.id));
    return route.fulfill({json:{ok:true}});
  });
  await page.goto(origin+'/#overview');
  const top=page.locator('.topbar .panel-tools'),work=page.locator('#overview-work');
  await top.waitFor();
  assert.equal(await top.count(),1);
  await top.locator('summary').click();
  assert.deepEqual(await top.getByRole('button').allTextContents(),['Neue Anfrage / Auftrag','Notiz / Aufgabe','Beleg scannen','Aufgaben ansehen','Mit Mira sprechen']);
  await top.locator('summary').click();
  assert.equal(await page.locator('.panel-quick-actions,#overview-briefing').count(),0);
  await work.getByRole('button',{name:/Besprechung/}).waitFor();await work.getByRole('button',{name:/Unterlagen prüfen/}).waitFor();
  assert.ok(await page.locator('#cockpit-open-count').isVisible());
  const inset=await page.locator('.cockpit-kpi').evaluateAll(cards=>cards.map(card=>Math.abs(card.firstElementChild.getBoundingClientRect().left-card.lastElementChild.getBoundingClientRect().left)));
  assert.ok(inset.every(value=>value<1));

  assert.equal(await page.getByRole('heading',{name:'Jetzt dran',exact:true}).count(),1);
  const bank=work.locator('.cockpit-bank-alerts');
  await bank.getByText('2 abgelehnte Zahlungen',{exact:true}).click();
  await bank.getByText('Hostinger',{exact:true}).waitFor();
  await bank.getByRole('button',{name:'Erledigt',exact:true}).first().click();
  await bank.getByText('1 abgelehnte Zahlung',{exact:true}).waitFor();
  await bank.getByRole('button',{name:'Alle erledigt',exact:true}).click();
  await bank.waitFor({state:'detached'});
  const header=page.locator('#action-center > .card-title');
  assert.ok(await header.evaluate(el=>{const title=el.querySelector('h2'),menu=el.querySelector('.context-actions');if(!title||!menu)return false;const a=title.getBoundingClientRect(),b=menu.getBoundingClientRect();return b.x>a.x&&Math.abs((a.y+a.height/2)-(b.y+b.height/2))<8;}));
  const pipeline=page.getByRole('navigation',{name:'Aufträge nach Stand'});
  // Liste statt Kästchenreihe: jeder Stand hat seine eigene Zeile.
  assert.equal(new Set(await pipeline.locator('a').evaluateAll(nodes=>nodes.map(el=>Math.round(el.getBoundingClientRect().top)))).size,await pipeline.locator('a').count());
  const fit=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
    culprits:[...document.querySelectorAll('.cockpit-shell *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1&&!el.closest('.cockpit-kpis,.cockpit-pipeline')).slice(0,8).map(el=>el.className)}));
  assert.ok(fit.scroll<=fit.width+1,JSON.stringify(fit));
  assert.equal(await page.locator('#today-proposals[open]').count(),0);
  await page.locator('#today-proposals summary').click();
  await page.locator('[data-mira-log-open]').last().click();
  await page.locator('dialog[open] [data-mira-log][open]').waitFor();
  await page.locator('[data-ki-close]').click();
  for(const hash of ['finance','orders','inbox','mailbox']){
    await page.goto(origin+'/#'+hash);
    await page.locator('.topbar .panel-tools').waitFor();
    assert.equal(await page.locator('#content .section-back,.topbar .mail-back').count(),0);
  }
  assert.deepEqual(errors,[]);
});
