import test from 'node:test';
import assert from 'node:assert/strict';
import {PanelDatabase} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const origin='https://panel.example.invalid',owner='owner@example.invalid';
async function fixture(t){
 const env={PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest(owner),CONFIG_KEY:Buffer.alloc(32,9).toString('base64'),DB:new PanelDatabase(':memory:'),BUCKET:{},ASSETS:{fetch:async()=>new Response('fixture')}};
 const app=await createApplication(env),raw='c'.repeat(64);
 t.after(()=>env.DB.close());
 t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected external call');});
 await env.DB.prepare('INSERT INTO auth_sessions VALUES(?,?,?,?)').bind(digest(raw),owner,Date.now()+600000,Date.now()).run();
 const call=async input=>{
  const response=await app.fetch(new Request(origin+'/api/website-catalog',{method:input?'POST':'GET',headers:{origin,cookie:'__Host-wg-session='+raw,'Content-Type':'application/json'},body:input?JSON.stringify(input):undefined}));
  return {status:response.status,body:await response.json()};
 };
 return {env,call};
}
async function assertUnchanged(f,before){
 assert.deepEqual((await f.call()).body,before);
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,0);
}
test('service, page and settings references normalize ordinary file spaces and preserve safe query escapes',async t=>{
 const f=await fixture(t),catalog=(await f.call()).body,service=catalog.services.find(item=>item.catalogId==='basis');
 const image='/images/BMW M3.jpg',normalized='/images/BMW%20M3.jpg',link='https://example.invalid/search?next=%2Fdetails%2Fcar';
 const serviceResult=await f.call({action:'publish',id:service.id,version:service.version,content:{...service.draft,previewImage:image,socialImage:image,gallery:[{src:image,alt:'Synthetic vehicle'}],internalLinks:[link]}});
 assert.equal(serviceResult.status,200);
 const publicService=serviceResult.body.snapshot.services.find(item=>item.id===service.id);
 assert.equal(publicService.previewImage,normalized);assert.equal(publicService.socialImage,normalized);
 assert.equal(publicService.gallery[0].src,normalized);assert.deepEqual(publicService.internalLinks,[link]);
 const page=serviceResult.body.catalog.pages[0];
 const pageResult=await f.call({action:'publish-page',id:page.id,version:page.version,slug:page.slug,content:{...page.draft,images:[{src:image,alt:'Synthetic vehicle'}],beforeAfter:[{before:image,after:'/images/after wash.jpg',alt:'Synthetic comparison'}],links:[link],socialImage:image}});
 assert.equal(pageResult.status,200);
 const publicPage=pageResult.body.snapshot.pages.find(item=>item.id===page.id);
 assert.equal(publicPage.images[0].src,normalized);assert.equal(publicPage.beforeAfter[0].before,normalized);
 assert.equal(publicPage.beforeAfter[0].after,'/images/after%20wash.jpg');assert.deepEqual(publicPage.links,[link]);
 const settings=pageResult.body.catalog.settings;
 const settingsResult=await f.call({action:'publish-settings',version:settings.version,content:{...settings.draft,logo:image,website:link}});
 assert.equal(settingsResult.status,200);assert.equal(settingsResult.body.snapshot.settings.logo,normalized);
 assert.equal(settingsResult.body.snapshot.settings.website,link);
});
test('unsafe service references are rejected before draft, version or immutable publication changes',async t=>{
 for(const value of ['//example.invalid/image.jpg','https://user:pass@example.invalid/image.jpg','/images/../private.jpg','/images/%252e%252e/private.jpg','/images/a%2Fb.jpg','/images/a\\b.jpg','/images/car\u0000.jpg','\t/images/car.jpg']){
  await t.test(JSON.stringify(value),async t=>{
   const f=await fixture(t),before=(await f.call()).body,service=before.services.find(item=>item.catalogId==='basis');
   const result=await f.call({action:'publish',id:service.id,version:service.version,content:{...service.draft,previewImage:value}});
   assert.equal(result.status,400);assert.match(result.body.error,/Vorschaubild/);await assertUnchanged(f,before);
  });
 }
});
test('links, comparison images and settings validate the raw reference instead of trimming unsafe controls',async t=>{
 for(const kind of ['service-link','page-link','before-image','settings-logo']){
  await t.test(kind,async t=>{
   const f=await fixture(t),before=(await f.call()).body,service=before.services[0],page=before.pages[0],settings=before.settings;
   const input=kind==='service-link'?{action:'publish',id:service.id,version:service.version,content:{...service.draft,internalLinks:['//example.invalid/path']}}:
    kind==='settings-logo'?{action:'publish-settings',version:settings.version,content:{...settings.draft,logo:'/images/car.jpg\r'}}:
    {action:'publish-page',id:page.id,version:page.version,slug:page.slug,content:{...page.draft,...(kind==='page-link'?{links:['https://user@example.invalid/path']}:{beforeAfter:[{before:'/images/before.jpg\n',after:'/images/after.jpg',alt:'Synthetic'}]})}};
   assert.equal((await f.call(input)).status,400);await assertUnchanged(f,before);
  });
 }
});
test('control characters fail clearly in text fields while ordinary multiline text stays editable',async t=>{
 for(const kind of ['service','page','settings']){
  await t.test(kind,async t=>{
   const f=await fixture(t),before=(await f.call()).body,service=before.services[0],page=before.pages[0],settings=before.settings;
   const input=kind==='service'?{action:'publish',id:service.id,version:service.version,content:{...service.draft,summary:'Synthetic\u0001control'}}:
    kind==='page'?{action:'publish-page',id:page.id,version:page.version,slug:page.slug,content:{...page.draft,body:'Synthetic\u007fcontrol'}}:
    {action:'publish-settings',version:settings.version,content:{...settings.draft,description:'Synthetic\u0000control'}};
   const result=await f.call(input);assert.equal(result.status,400);assert.match(result.body.error,/Steuerzeichen/);await assertUnchanged(f,before);
  });
 }
 const f=await fixture(t),catalog=(await f.call()).body,service=catalog.services[0];
 const result=await f.call({action:'save-draft',id:service.id,version:service.version,content:{...service.draft,description:'First line\nSecond\tcolumn\r\nThird line'}});
 assert.equal(result.status,200);assert.equal(result.body.catalog.services.find(item=>item.id===service.id).draft.description,'First line\nSecond\tcolumn\r\nThird line');
});
test('custom service ordering accepts zero, rejects invalid bounds and duplicates the maximum safely',async t=>{
 for(const sortOrder of [-1,1000001,1.5,'12']){
  await t.test(String(sortOrder),async t=>{
   const f=await fixture(t),before=(await f.call()).body;
   const result=await f.call({action:'create',sortOrder,content:{name:'Synthetic service',priceCents:100,slug:'synthetic-service'}});
   assert.equal(result.status,400);assert.match(result.body.error,/Sortierung/);await assertUnchanged(f,before);
  });
 }
 const f=await fixture(t),zero=await f.call({action:'create',sortOrder:0,content:{name:'Synthetic zero',priceCents:100}});
 assert.equal(zero.status,200);assert.equal(zero.body.catalog.services.find(item=>item.id===zero.body.id).sortOrder,0);
 const max=await f.call({action:'create',sortOrder:1000000,content:{name:'Synthetic maximum',priceCents:100}});
 assert.equal(max.status,200);
 const copy=await f.call({action:'duplicate',id:max.body.id,version:1});
 assert.equal(copy.status,200);assert.equal(copy.body.catalog.services.find(item=>item.id===copy.body.id).sortOrder,1000000);
});
test('publication preflight catches old invalid values without freezing a bad revision and permits corrected replacement',async t=>{
 const f=await fixture(t),catalog=(await f.call()).body,service=catalog.services.find(item=>item.catalogId==='basis');
 const invalid={...service.published,previewImage:'https://user:pass@example.invalid/old.jpg'};
 await f.env.DB.prepare('UPDATE website_services SET published=? WHERE id=?').bind(JSON.stringify(invalid),service.id).run();
 const saved=await f.call({action:'save-draft',id:service.id,version:service.version,content:{...service.draft,summary:'Preserved editable correction',previewImage:'/images/fixed.jpg'}});
 assert.equal(saved.status,200);const before=saved.body.catalog;
 const rejected=await f.call({action:'publish-site'});
 assert.equal(rejected.status,400);assert.match(rejected.body.error,/Vorschaubild/);await assertUnchanged(f,before);
 const current=before.services.find(item=>item.id===service.id);
 const corrected=await f.call({action:'publish',id:current.id,version:current.version,content:current.draft});
 assert.equal(corrected.status,200);assert.equal(corrected.body.snapshot.services.find(item=>item.id===service.id).previewImage,'/images/fixed.jpg');
 assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,1);
});
test('a valid individual change stays locally prepared while legacy text or order blocks transfer',async t=>{
 for(const invalidKind of ['text','order']){
  await t.test(invalidKind,async t=>{
   const f=await fixture(t),catalog=(await f.call()).body,bad=catalog.services.find(item=>item.catalogId==='basis'),other=catalog.services.find(item=>item.catalogId==='premium');
   if(invalidKind==='text')await f.env.DB.prepare('UPDATE website_services SET published=? WHERE id=?').bind(JSON.stringify({...bad.published,summary:'Bad\u0001legacy'}),bad.id).run();
   else await f.env.DB.prepare('UPDATE website_services SET sort_order=-1 WHERE id=?').bind(bad.id).run();
   const before=(await f.call()).body;
   const result=await f.call({action:'publish',id:other.id,version:other.version,content:{...other.draft,summary:'Locally prepared only'}});
   assert.equal(result.status,200);assert.equal(result.body.preparation.blocked,true);
   assert.equal(result.body.catalog.services.find(item=>item.id===other.id).published.summary,'Locally prepared only');
   assert.equal(result.body.catalog.revision,before.revision);
   assert.equal((await f.env.DB.prepare('SELECT count(*) AS n FROM website_publications').first()).n,0);
   assert.equal(result.body.publication,undefined);
  });
 }
});
