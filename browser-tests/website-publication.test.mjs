// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Real Panel routes, authentication and database. Only the Hub transport is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {browserFixture} from './harness.mjs';
import {protect,setting} from '../src/worker.mjs';
import {readWebsiteCatalog} from '../src/website-catalog.mjs';

const hubSecret='synthetic-website-browser-hub-secret-at-least-32-characters';
const hash=body=>createHash('sha256').update(body).digest('hex');

async function syntheticHub(t,f){
  await setting(f.env,'hubKey',await protect(f.env,hubSecret));
  await setting(f.env,'hubVerified',true);
  const calls=[];let succeeds=false,receipt;
  t.mock.method(globalThis,'fetch',async(url,options={})=>{
    assert.equal(url,'https://white-gloss.de/api/panel-catalog','no other provider request is allowed');
    assert.equal(new Headers(options.headers).get('Authorization'),'Bearer '+hubSecret);
    calls.push({method:options.method,body:options.body});
    if(options.method==='POST'){
      assert.equal(new Headers(options.headers).get('X-White-Gloss-Snapshot'),createHmac('sha256',hubSecret).update(options.body).digest('hex'));
      if(!succeeds)return Response.json({ok:false},{status:503});
      const snapshot=JSON.parse(options.body);
      receipt={ok:true,protocol:'white-gloss-catalog/v1',ready:true,status:'ready',revision:snapshot.revision,hash:hash(options.body),publishedAt:snapshot.publishedAt,active:false};
      return Response.json(receipt);
    }
    assert.equal(options.method,'GET');assert.ok(receipt,'readback follows the stored synthetic receipt');
    return Response.json(receipt);
  });
  return {calls,succeed(){succeeds=true;}};
}

function crashBeforeHashOnce(t,env){
  const prepare=env.DB.prepare.bind(env.DB);let crash=true;
  t.mock.method(env.DB,'prepare',query=>{
    const statement=prepare(query);
    if(query.startsWith('UPDATE website_publications SET snapshot_hash=')){
      const run=statement.run.bind(statement);
      statement.run=async()=>{if(crash){crash=false;throw Error('synthetic interruption before hash persistence');}return run();};
    }
    return statement;
  });
}

async function mutation(page,button,action){
  const response=page.waitForResponse(result=>new URL(result.url()).pathname==='/api/website-catalog'&&result.request().method()==='POST'&&result.request().postDataJSON()?.action===action);
  await button.click();return response;
}

async function usableLayout(page,selectors){
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'website editor has no horizontal overflow');
  const width=page.viewportSize().width;
  for(const selector of selectors){
    const box=await page.locator(selector).boundingBox();
    assert.ok(box&&box.height>=44&&box.x>=-1&&box.x+box.width<=width+1,selector+' has a usable target within the viewport width');
  }
}

const scenarios=[
  {browserName:'chromium',viewport:{width:1440,height:900},interrupted:false},
  {browserName:'firefox',viewport:{width:390,height:844},interrupted:true},
  {browserName:'webkit',viewport:{width:390,height:844},interrupted:true}
];
for(const scenario of scenarios)test(`website drafts and confirmed inactive delivery on ${scenario.browserName}`,async t=>{
  const f=await browserFixture(t,scenario),{page,env}=f,hub=await syntheticHub(t,f),confirmations=[];
  page.on('dialog',async dialog=>{confirmations.push(dialog.message());await dialog.accept();});
  await page.goto(f.origin+'/#website');await page.locator('.altbestand > summary').click();await page.locator('#website-catalog .website-publication').waitFor();
  const initial=await readWebsiteCatalog(env),service=initial.services.find(item=>item.catalogId==='basis');assert.ok(service);
  const open=()=>page.locator(`[data-open="service"][data-id="${service.id}"]`).click();
  await open();
  const summary='Synthetischer gespeicherter Browserentwurf · '+scenario.browserName;
  await page.locator('[data-editor="service"] [data-field="summary"]').fill(summary);
  const saved=await mutation(page,page.locator('[data-save]'),'save-draft');assert.equal(saved.status(),200);
  await page.locator('#toast').filter({hasText:'Entwurf gespeichert.'}).waitFor();
  const stored=(await readWebsiteCatalog(env)).services.find(item=>item.id===service.id);
  assert.equal(stored.draft.summary,summary);assert.equal(stored.published.summary,service.published.summary);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM website_publications').first()).n,0);assert.equal(hub.calls.length,0,'saving a draft never contacts the Hub');
  await page.reload();await page.locator('.altbestand > summary').click();await page.locator('#website-catalog .website-publication').waitFor();await open();
  assert.equal(await page.locator('[data-field="summary"]').inputValue(),summary,'draft survives navigation and a fresh API read');
  await usableLayout(page,['[data-save]','[data-publish]','[data-preview]']);

  // On mobile, simulate an actual interruption after the atomic snapshot commit.
  // The real immutable-hash trigger stays enabled; no existing hash is rewritten.
  if(scenario.interrupted)crashBeforeHashOnce(t,env);
  const first=await mutation(page,page.locator('[data-publish]'),'publish');
  assert.equal(first.status(),scenario.interrupted?500:200);
  if(scenario.interrupted)await page.locator('[data-website-error]:not([hidden])').waitFor();
  else await page.locator('[data-publication-state="failed"]').waitFor();
  const frozen=await env.DB.prepare('SELECT revision,payload,snapshot_hash,state FROM website_publications').first();assert.ok(frozen);
  assert.equal(JSON.parse(frozen.payload).services.find(item=>item.id===service.id).summary,summary);
  assert.equal(frozen.state,scenario.interrupted?'pending':'failed');
  assert.equal(frozen.snapshot_hash,scenario.interrupted?null:hash(frozen.payload));
  assert.equal(hub.calls.length,scenario.interrupted?0:1);
  await page.reload();await page.locator(`[data-publication-state="${frozen.state}"] [data-retry-publish]`).waitFor();
  const current=await readWebsiteCatalog(env);assert.equal(current.publication.revision,frozen.revision);assert.equal(current.publication.hash,frozen.snapshot_hash);
  await page.locator('.website-publication-details>summary').click();
  assert.equal((await page.locator('.website-publication-details dd').first().textContent()).trim(),String(frozen.revision),'the revision submitted by retry is the visible revision');
  await usableLayout(page,['[data-retry-publish]','[data-refresh]','.website-publication-details>summary']);

  hub.succeed();const retried=await mutation(page,page.locator('[data-retry-publish]'),'retry-publish');assert.equal(retried.status(),200);
  assert.deepEqual(retried.request().postDataJSON(),{action:'retry-publish',revision:frozen.revision});
  await page.locator('[data-publication-state="delivered"]').waitFor();
  assert.equal(await page.locator('.website-publication-badge').textContent(),'Übertragen, noch nicht aktiv');
  assert.match(await page.locator('.website-publication-message').textContent(),/Aktivierung der Website-Inhalte folgt nach Übernahme des vollständigen Bestands/);
  assert.equal(await page.locator('.website-publication-details').getAttribute('open'),null,'technical details are collapsed by default');
  assert.equal(await page.locator('[data-retry-publish]').count(),0);
  const delivered=(await readWebsiteCatalog(env)).publication;
  assert.equal(delivered.state,'delivered');assert.equal(delivered.active,false);assert.equal(delivered.revision,frozen.revision);assert.equal(delivered.hash,hash(frozen.payload));
  assert.equal(hub.calls.filter(call=>call.method==='POST').at(-1).body,frozen.payload,'retry sends the exact durable bytes');
  assert.deepEqual(hub.calls.map(call=>call.method),scenario.interrupted?['POST','GET']:['POST','POST','GET']);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM website_publications').first()).n,1,'retry creates no replacement revision');
  assert.ok(confirmations.some(message=>/öffentliche Website bleibt.*unverändert/.test(message)));
  assert.ok(confirmations.some(message=>/Dieselbe Katalogfassung erneut übertragen/.test(message)));
  await usableLayout(page,['[data-publish-site]','[data-refresh]','.website-publication-details>summary']);
  await f.screenshot('website-publication-'+scenario.browserName);
  assert.deepEqual(f.errors,[]);
});
