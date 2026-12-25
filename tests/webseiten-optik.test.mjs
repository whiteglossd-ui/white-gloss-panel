// Panel und Webseite sehen zusammengehörig aus (Lars, 25.12.2026): Chrome-Knöpfe, echtes Logo, Foto, Navigation unten, Klartext.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';
import {PanelDatabase,StaticAssets} from '../server/storage.mjs';
import {createApplication} from '../server/application.mjs';
import {digest} from '../server/auth.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const surface=read('public/surface.css'),tokens=read('public/tokens.css'),dk=read('src/datenkern-ui.css'),kz=read('public/ki-zentrale.css');

test('Hauptknöpfe tragen den gemessenen Chrome-Verlauf der Webseite, Schrift bleibt ohne Verlauf',()=>{
  const web=JSON.parse(read('design/white-gloss-tokens.json')).tokens;
  assert.equal(web['button-bg'].value,'linear-gradient(rgb(251, 251, 252), rgb(207, 210, 216))');
  assert.equal(tokens.split('--primary-fill:linear-gradient(180deg,#fbfbfc,#cfd2d8) #dfe1e5').length-1,3,'dunkel, hell nach Gerät, hell gewählt');
  assert.equal(web['button-radius'].value,'14px');assert.match(tokens,/--radius-btn:14px/);
  for(const css of [surface,dk,kz])assert.doesNotMatch(css,/background-clip:\s*text/,'kein Chrome auf Schrift');
});

for(const file of ['ki-zentrale.html','webseite-preise.html'])test(file+': Logo, Foto, Rückweg und Leiste unten mit denselben Zielen',()=>{
  const html=read('public/'+file);
  assert.match(html,/<header class="wg-kopf">.*src="\/wg-logo-auto\.webp".*Zurück zum Panel.*<\/header>/s);
  const leiste=html.slice(html.indexOf('<nav class="dk-leiste"'));
  assert.deepEqual([...leiste.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/','/#calendar','/#orders','/#mailbox','/'+file.replace('.html','')]);
  assert.equal(leiste.split('aria-current="page"').length-1,1);
  assert.doesNotMatch(html,/style="|<script>/,'strenge CSP');
});

test('Texte der eigenen Seiten sind mindestens 14 px groß, leere Fotos zeigen kein Muster',()=>{
  for(const css of [dk,kz])for(const [,size] of css.matchAll(/font-size:(\d+)px/g))assert.ok(Number(size)>=14,size+'px');
  assert.doesNotMatch(dk,/repeating-linear-gradient/);
});

test('Verlauf und Protokoll nennen Klartext statt Kennungen',()=>{
  const ui=read('src/datenkern-ui.mjs');
  assert.doesNotMatch(ui,/· \$\{esc\((?:item|entry)\.entity_id\)\}/);
  assert.ok(!ui.includes('wirkt live erst bei offenem V10-Gate'));
});

test('Logo, Schriften und Fotos darf der Browser einen Tag behalten, alles andere nie; das Logo steht schon vor der Anmeldung',async t=>{
  assert.ok(statSync(new URL('../public/wg-logo-auto.webp',import.meta.url)).size<100*1024);
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:new StaticAssets(resolve('public'))};
  t.after(()=>env.DB.close());const app=await createApplication(env),get=path=>app.fetch(new Request(env.PANEL_ORIGIN+path));
  for(const path of ['/wg-logo-auto.webp','/wg-logo-mark.png','/barlow-latin.woff2']){const r=await get(path);assert.equal(r.status,200,path);assert.equal(r.headers.get('cache-control'),'private, max-age=86400',path);}
  assert.equal((await get('/wg-logo-auto.webp')).headers.get('content-type'),'image/webp');
  for(const path of ['/surface.css','/app.js','/auth/login','/webseite-foto-keramik.webp','/panel-kopf.webp'])assert.equal((await get(path)).headers.get('cache-control'),'no-store',path);
});

test('Kein zweiter Buchungsweg: /book führt zum Konfigurator, die alte Schnittstelle ist zu',async t=>{
  const env={PANEL_ORIGIN:'https://panel.example.invalid',OWNER_EMAIL_SHA256:digest('owner@example.invalid'),CONFIG_KEY:Buffer.alloc(32,8).toString('base64'),DB:new PanelDatabase(':memory:'),ASSETS:new StaticAssets(resolve('public'))};
  t.after(()=>env.DB.close());const app=await createApplication(env),ask=(path,method='GET')=>app.fetch(new Request(env.PANEL_ORIGIN+path,{method,headers:method==='POST'?{origin:env.PANEL_ORIGIN,'content-type':'application/json'}:{},body:method==='POST'?'{}':undefined}));
  for(const path of ['/book','/book?folgeauftrag=alt']){const r=await ask(path);assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://white-gloss.de/konfigurator');}
  for(const [path,method] of [['/api/book','POST'],['/api/book/catalog','GET'],['/api/book/slots?service=svc:basis','GET']])assert.equal((await ask(path,method)).status,410,path);
  assert.equal(env.DB.sql.prepare('SELECT count(*) n FROM orders').get().n,0);
  assert.match(read('public/kunde.js'),/href="https:\/\/white-gloss\.de\/konfigurator">Nächsten Termin anfragen/);
  assert.ok(!read('public/kunde.js').includes('"/book'));
});

test('Hauptknöpfe in Anmeldung, Angebot und Kundenportal sind derselbe Chrome-Knopf',()=>{
  for(const [file,selector] of [['public/brand.css','button.primary,a.button.primary'],['public/kunde.css','.portal-page a.button.primary']]){
    const css=read(file),rule=css.slice(css.indexOf(selector));assert.match(rule.slice(0,rule.indexOf('}')),/background:var\(--primary-fill\)/,file);
  }
});
