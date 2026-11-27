import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,customer} from './harness.mjs';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
// The prominent inquiry conversation precedes the jump navigation in the document.
// Other destinations follow it. Both layouts must expose the complete heading without
// overlap from the sticky header/navigation; testing only "below nav" rejects the first layout.
function anchorPosition({href,report=false}){
 const el=document.querySelector(href),navigation=document.querySelector('.portal-jump'),heading=el.querySelector('h2,h3')??el;
 const box=el.getBoundingClientRect(),nav=navigation.getBoundingClientRect(),title=heading.getBoundingClientRect(),header=document.querySelector('.portal-top').getBoundingClientRect();
 const navigationFollows=Boolean(el.compareDocumentPosition(navigation)&Node.DOCUMENT_POSITION_FOLLOWING);
 const separated=navigationFollows?box.bottom+8<=nav.top:box.top>=nav.bottom+8;
 const visible=box.top>=header.bottom+8&&title.top>=header.bottom+8&&title.bottom<=innerHeight;
 const hit=document.elementFromPoint((title.left+title.right)/2,(title.top+title.bottom)/2),unobscured=Boolean(hit&&heading.contains(hit));
 const arrived=separated&&visible&&unobscured;
 return report?{arrived,top:box.top,bottom:box.bottom,titleTop:title.top,titleBottom:title.bottom,headerBottom:header.bottom,navTop:nav.top,navBottom:nav.bottom,navigationFollows,unobscured,viewport:innerHeight,margin:parseFloat(getComputedStyle(el).scrollMarginTop)}:arrived;
}
for(const colorScheme of ['dark','light'])for(const width of [390,768,1440])for(const role of ['customer','owner'])test(`FLOW003 ${role} ${colorScheme} ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:1000},colorScheme,...role==='customer'?{identity:customer}:{}}),{page}=f,o=await f.seedOrder();
 const id=randomUUID();await f.env.DB.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?,?)').bind(id,o.id,'gallery','image/png','synthetic',png.length,new Date().toISOString()).run();await f.env.DB.prepare('INSERT INTO order_media(asset_id,order_id,stage,shared,role,name,description) VALUES(?,?,?,?,?,?,?)').bind(id,o.id,'intake',1,'customer','Synthetisches Testbild','Aufnahme bei der Annahme').run();f.files.set(id,{body:png,httpMetadata:{contentType:'image/png'}});
 await page.goto(origin+(role==='customer'?'/kunde':'/#auftrag='+o.id));
 if(role==='owner'){
  await page.locator('#order-tab-price').click();await page.locator('[name=durationHours]').fill('3,5');assert.equal(await page.locator('#appointmentform [name=duration]').inputValue(),'210');assert.match(await page.locator('[data-hours-preview]').textContent(),/Ende:/);await page.locator('[name=durationHours]').fill('3');await page.locator('#order-tab-notes').click();
 }else{
  await page.locator('[data-form=handover-preference]').waitFor();await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.locator('.portal-jump').evaluate(el=>el.scrollWidth<=el.clientWidth),'all customer destinations fit');assert.equal(await page.locator('a[href="#vehicle-gallery"]').count(),1);
  const roles=await page.evaluate(()=>{const style=el=>{const c=getComputedStyle(el),box=el.getBoundingClientRect();return {font:c.fontFamily,size:parseFloat(c.fontSize),weight:c.fontWeight,case:c.textTransform,width:el.clientWidth,scroll:el.scrollWidth,height:box.height,left:box.left,right:box.right};};return {links:[...document.querySelectorAll('.portal-jump a')].map(style),amounts:[...document.querySelectorAll('.portal-lines tbody td:last-child')].map(style),totals:[...document.querySelectorAll('.portal-lines tfoot td')].map(style)};});
  t.diagnostic('portal type roles '+colorScheme+' '+width+' '+JSON.stringify(roles));
  const textFont = /^['"]?Barlow['"]?(?:,|$)/;
  assert.ok(roles.links.length===6&&roles.links.every(link=>textFont.test(link.font)&&link.size===12&&link.weight==='500'&&link.case==='none'&&link.height>=44&&link.scroll<=link.width+1&&link.left>=0&&link.right<=width+.5),'all six portal destinations preserve navigation typography and touch targets');
  assert.ok(roles.amounts.length>0&&roles.amounts.every(amount=>textFont.test(amount.font)&&amount.weight==='400'&&amount.size===14),'line amounts keep their compact text styling');
  assert.ok(roles.totals.length>0&&roles.totals.every(total=>textFont.test(total.font)&&total.weight==='700'&&total.size===15),'offer and invoice totals keep the bold table role');
  await page.waitForFunction(()=>{const portal=document.querySelector('.portal'),top=document.querySelector('.portal-top').getBoundingClientRect().height,jump=document.querySelector('.portal-jump').getBoundingClientRect().height;return parseFloat(getComputedStyle(portal).getPropertyValue('--portal-scroll-offset'))===Math.ceil(top+jump+16);});
  const destinations=await page.locator('.portal-jump a').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),writes=f.requests.filter(request=>request.method==='POST').length;
  for(const href of destinations){
    assert.equal(await page.locator(href).count(),1,'anchor target exists: '+href);
    await page.locator('.portal-jump a[href="'+href+'"]').click();
    const arrived=await page.waitForFunction(anchorPosition,{href},{timeout:5000}).then(()=>true,()=>false);
    const target=await page.evaluate(anchorPosition,{href,report:true});
    t.diagnostic('portal anchor '+width+' '+href.split('-')[0]+' '+JSON.stringify(target));
    assert.ok(arrived&&target.arrived,'the complete destination heading is visible and unobscured, with navigation safely before or after its section: '+href);
  }
  assert.equal(f.requests.filter(request=>request.method==='POST').length,writes,'anchor navigation only reads existing content');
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
