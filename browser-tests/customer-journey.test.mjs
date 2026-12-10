import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,customer} from './harness.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
// Every customer area opens as a tab. Its first heading must be visible and not hidden
// behind the sticky header after the switch.
function panelPosition({id,report=false}){
 const panel=document.querySelector('[data-portal-panel="'+id+'"]'),heading=panel?.querySelector('h2,h3'),header=document.querySelector('.portal-top').getBoundingClientRect();
 if(!panel||panel.hidden||!heading)return report?{arrived:false,hidden:panel?.hidden??null}:false;
 const rail=document.querySelector('.portal-progress')?.getBoundingClientRect().height??0;
 const title=heading.getBoundingClientRect();
 if(title.top<header.bottom+rail+8||title.bottom>innerHeight)heading.scrollIntoView({block:'center',behavior:'instant'});
 const box=heading.getBoundingClientRect(),hit=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2),unobscured=Boolean(hit&&heading.contains(hit));
 const others=[...document.querySelectorAll('[data-portal-panel]')].filter(other=>other!==panel&&!other.hidden).length;
 const arrived=unobscured&&others===0&&box.top>=header.bottom+rail&&box.bottom<=innerHeight;
 return report?{arrived,top:box.top,bottom:box.bottom,headerBottom:header.bottom,others,unobscured,viewport:innerHeight}:arrived;
}
for(const colorScheme of ['dark','light'])for(const [width,height] of [[390,844],[768,1024],[1440,900],[1920,1080]])for(const role of ['customer','owner'])test(`FLOW003 ${role} ${colorScheme} ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height},colorScheme,...role==='customer'?{identity:customer}:{}}),{page}=f,o=await f.seedOrder();
 const id=randomUUID();await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(id,o.id,'gallery','image/png','synthetic',png.length,new Date().toISOString()).run();await f.env.DB.prepare('INSERT INTO order_media(asset_id,order_id,stage,shared,role,name,description) VALUES(?,?,?,?,?,?,?)').bind(id,o.id,'intake',1,'customer','Synthetisches Testbild','Aufnahme bei der Annahme').run();f.files.set(id,{body:png,httpMetadata:{contentType:'image/png'}});
 await page.goto(origin+(role==='customer'?'/kunde':'/#auftrag='+o.id));
 if(role==='owner'){
  await page.locator('#order-tab-price').click();await page.locator('[name=durationHours]').fill('3,5');assert.equal(await page.locator('#appointmentform [name=duration]').inputValue(),'210');assert.match(await page.locator('[data-hours-preview]').textContent(),/Ende:/);await page.locator('[name=durationHours]').fill('3');await page.locator('#order-tab-notes').click();
 }else{
  await page.locator('.portal-tabs').waitFor();await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.locator('.portal-tabs').evaluate(el=>el.scrollWidth<=el.clientWidth),'all customer areas fit without horizontal scrolling');assert.equal(await page.locator('#vehicle-gallery').count(),1);
  await page.locator('[data-portal-tab="dokumente"]').click();
  const roles=await page.evaluate(()=>{const style=el=>{const c=getComputedStyle(el),box=el.getBoundingClientRect();return {font:c.fontFamily,size:parseFloat(c.fontSize),weight:c.fontWeight,case:c.textTransform,width:el.clientWidth,scroll:el.scrollWidth,height:box.height,left:box.left,right:box.right};};return {tabs:[...document.querySelectorAll('.portal-tabs [role="tab"]')].map(style),amounts:[...document.querySelectorAll('.portal-lines tbody td:last-child')].filter(el=>el.getClientRects().length).map(style),totals:[...document.querySelectorAll('.portal-lines tfoot td')].filter(el=>el.getClientRects().length).map(style)};});
  t.diagnostic('portal type roles '+colorScheme+' '+width+' '+JSON.stringify(roles));
  const textFont = /^['"]?Barlow['"]?(?:,|$)/;
  assert.ok(roles.tabs.length===3&&roles.tabs.every(tab=>textFont.test(tab.font)&&tab.case==='none'&&tab.height>=44&&tab.scroll<=tab.width+1&&tab.left>=0&&tab.right<=width+.5),'all three portal areas keep the text font and touch targets inside the viewport');
  assert.ok(roles.amounts.length>0&&roles.amounts.every(amount=>textFont.test(amount.font)&&amount.weight==='400'&&amount.size===14),'line amounts keep their compact text styling');
  assert.ok(roles.totals.length>0&&roles.totals.every(total=>textFont.test(total.font)&&total.weight==='700'&&total.size===15),'offer and invoice totals keep the bold table role');
  await page.waitForFunction(()=>{const portal=document.querySelector('.portal'),top=document.querySelector('.portal-top').getBoundingClientRect().height;return parseFloat(getComputedStyle(portal).getPropertyValue('--portal-scroll-offset'))===Math.ceil(top+(document.querySelector('.portal-progress')?.getBoundingClientRect().height??0)+16);});
  const areas=await page.locator('.portal-tabs [role="tab"]').evaluateAll(tabs=>tabs.map(tab=>tab.dataset.portalTab)),writes=f.requests.filter(request=>request.method==='POST').length;
  assert.deepEqual(areas,['termin','dokumente','profil']);
  for(const id of areas){
    await page.locator('[data-portal-tab="'+id+'"]').click();
    assert.equal(await page.locator('[data-portal-tab="'+id+'"]').getAttribute('aria-selected'),'true');
    const arrived=await page.waitForFunction(panelPosition,{id},{timeout:5000}).then(()=>true,()=>false);
    const target=await page.evaluate(panelPosition,{id,report:true});
    t.diagnostic('portal area '+width+' '+id+' '+JSON.stringify(target));
    assert.ok(arrived&&target.arrived,'the area opens alone and its heading is visible and unobscured: '+id);
  }
  await page.locator('[data-portal-tab="dokumente"]').click();await page.locator('[data-form=handover-preference]').waitFor();
  assert.equal(f.requests.filter(request=>request.method==='POST').length,writes,'switching areas only reads existing content');
 }
 await page.locator('.gallery-photo').waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal page overflow');
 const before=f.requests.filter(r=>r.method==='POST').length;await f.screenshot(`flow003-${role}-${colorScheme}-${width}`);assert.equal(f.requests.filter(r=>r.method==='POST').length,before,'viewing gallery triggers no writes');
 await page.locator('[data-order-gallery] h3').first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await page.screenshot({path:`test-results/flow003-upload-${role}-${colorScheme}-${width}.png`});
 await page.locator('.gallery-photo img').evaluate(img=>{img.scrollIntoView({block:'center',behavior:'instant'});return img.decode();});await page.screenshot({path:`test-results/flow003-gallery-${role}-${colorScheme}-${width}.png`});
 for(const button of await page.locator('[data-order-gallery] button').all()){if(await button.isVisible()){const b=await button.boundingBox();assert.ok(b.height>=44,'gallery touch target');}}
 if(role==='customer'){
  await page.locator('[name=photos]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:png});await page.locator('[data-gallery-upload] button[type=submit]').click();await page.locator('.gallery-photo').nth(1).waitFor();
  assert.equal(await page.locator('[data-gallery-edit]').count(),0);
 }
 assert.deepEqual(f.errors,[]);
});
