import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

test('same-origin brand stylesheet and WOFF2 fonts load before authentication without exposing private files',async t=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:new StaticAssets(resolve('public'))};
  t.after(()=>env.DB.close());const app=await createApplication(env);
  for(const path of ['/brand.css','/barlow-latin.woff2','/barlow-latin-medium.woff2','/barlow-latin-semibold.woff2','/wg-display-light.woff2','/wg-display-regular.woff2']){
    const response=await app.fetch(new Request(env.PANEL_ORIGIN+path));assert.equal(response.status,200,path);
    assert.equal(response.headers.get('content-type'),path.endsWith('.woff2')?'font/woff2':'text/css; charset=utf-8');
    const bytes=Buffer.from(await response.arrayBuffer());assert.ok(bytes.length>1000);
    if(path.endsWith('.woff2'))assert.equal(bytes.subarray(0,4).toString(),'wOF2');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  }
  for(const path of ['/syne-variable.woff2','/plus-jakarta-sans-variable.woff2'])assert.equal((await app.fetch(new Request(env.PANEL_ORIGIN+path))).status,404,'website fonts are not served by the panel');
  const login=await app.fetch(new Request(env.PANEL_ORIGIN+'/auth/login'));assert.match(await login.text(),/href="\/brand\.css"/);
  assert.equal((await app.fetch(new Request(env.PANEL_ORIGIN+'/private.woff2'))).status,404);
  assert.equal((await app.fetch(new Request(env.PANEL_ORIGIN+'/environment.key'))).status,303);
  assert.equal((await app.fetch(new Request(env.PANEL_ORIGIN+'/api/state'))).status,401);
});

test('Oberflächen-Dateien werden per ETag geprüft (304 ohne Datei), HTML und API bleiben no-store',async t=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:new StaticAssets(resolve('public'))};
  t.after(()=>env.DB.close());const app=await createApplication(env);
  const first=await app.fetch(new Request(env.PANEL_ORIGIN+'/surface.css'));
  assert.equal(first.status,200);assert.equal(first.headers.get('cache-control'),'no-cache');
  const tag=first.headers.get('etag');assert.match(tag,/^"[A-Za-z0-9_-]{22}"$/);
  assert.equal(first.headers.get('x-content-type-options'),'nosniff');assert.match(first.headers.get('content-security-policy')??'',/default-src 'self'/);
  const same=await app.fetch(new Request(env.PANEL_ORIGIN+'/surface.css',{headers:{'If-None-Match':tag}}));
  assert.equal(same.status,304);assert.equal((await same.arrayBuffer()).byteLength,0);assert.equal(same.headers.get('etag'),tag);assert.equal(same.headers.get('cache-control'),'no-cache');
  const other=await app.fetch(new Request(env.PANEL_ORIGIN+'/surface.css',{headers:{'If-None-Match':'"anderer-stand"'}}));
  assert.equal(other.status,200);
  const html=await app.fetch(new Request(env.PANEL_ORIGIN+'/'));assert.equal(html.headers.get('cache-control'),'no-store');assert.equal(html.headers.has('etag'),false);
  assert.equal((await app.fetch(new Request(env.PANEL_ORIGIN+'/api/state'))).headers.get('cache-control'),'no-store');
});
