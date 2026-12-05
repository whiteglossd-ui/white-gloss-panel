import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';

const origin='https://panel.example.invalid';
const filename='White-Gloss-Panel-Android-Test-0.4.1.apk';
const path='/android/releases/'+filename;
const dist=fileURLToPath(new URL('../dist/client/',import.meta.url));

async function fixture(t,assets=new StaticAssets(dist)){
  const db=new PanelDatabase(':memory:');t.after(()=>db.close());
  const app=await createApplication({PANEL_ORIGIN:origin,OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,2).toString('base64'),DB:db,BUCKET:{},ASSETS:assets});
  return (name,method='GET',headers)=>app.fetch(new Request(new URL(name,origin),{method,headers}));
}

test('anonymous updater gets the current version and exact build of the signed APK',async t=>{
  const request=await fixture(t);
  const manifest=await request('/android/version.json');
  assert.equal(manifest.status,200);
  assert.match(manifest.headers.get('content-type'),/^application\/json\b/);
  assert.equal(manifest.headers.get('cache-control'),'no-store');
  assert.equal(manifest.headers.has('set-cookie'),false);
  const version=await manifest.json();
  assert.deepEqual(version,{versionCode:2,apkUrl:origin+path});
  const apk=await request(version.apkUrl);
  assert.equal(apk.status,200);
  assert.equal(apk.headers.get('content-type'),'application/vnd.android.package-archive');
  assert.equal(apk.headers.get('content-disposition'),`attachment; filename="${filename}"`);
  assert.equal(apk.headers.get('x-content-type-options'),'nosniff');
  assert.equal(apk.headers.has('set-cookie'),false);
  const bytes=Buffer.from(await apk.arrayBuffer());
  assert.equal(bytes.length,49517);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'dff6835d47e7aae55f64265212ed4c8d07c0970108aa219b6d7bb88e97e71517');
});

test('release endpoints support HEAD and reject write methods without reading credentials',async t=>{
  const assets=new StaticAssets(dist),calls=[];
  const request=await fixture(t,{fetch(asset){calls.push(asset);return assets.fetch(asset);}});
  for(const name of ['/android/version.json',path]){
    const head=await request(name,'HEAD',{cookie:'synthetic=test'});
    assert.equal(head.status,200);
    assert.equal(await head.text(),'');
    const denied=await request(name,'POST');
    assert.equal(denied.status,405);
    assert.equal(denied.headers.get('allow'),'GET, HEAD');
  }
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,origin+'/'+filename);
  assert.equal(calls[0].headers.has('cookie'),false);
});

test('unknown files, mismatched hosts and missing APKs do not get public access',async t=>{
  const request=await fixture(t,{fetch:async()=>new Response('missing asset',{status:404})});
  assert.equal((await request(path)).status,404);
  assert.equal((await request('https://other.example.invalid/android/version.json')).status,400);
  for(const name of ['/', '/android/unknown.json','/android/releases/index.html','/android/releases/'+filename+'.bak','/'+filename]){
    const response=await request(name);
    assert.equal(response.status,303);
    assert.equal(response.headers.get('location'),origin+'/auth/login');
  }
  assert.equal((await request('/api/panel/changes')).status,401);
});
