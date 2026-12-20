// Genuine Linux GitHub browser job only; browserFixture enforces that boundary.
// Bildbeleg für das Original-Logo: Anmeldeseite, Seitenleiste, Vor-Ort-App und alle App-Symbole mit synthetischen
// Daten (Handy 390 und Desktop 1366, dunkel und hell). Die Bilder landen im Artefakt panel-browser-evidence.
// Geprüft wird nicht nur das Aussehen, sondern auch: Die Dateien laden, haben die erwartete Größe und der Grund kommt aus dem Token.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture} from './harness.mjs';

const scenarios=[
  {name:'390-dunkel',viewport:{width:390,height:844},mobile:true,colorScheme:'dark'},
  {name:'390-hell',viewport:{width:390,height:844},mobile:true,colorScheme:'light'},
  {name:'1366-dunkel',viewport:{width:1366,height:800},colorScheme:'dark'},
  {name:'1366-hell',viewport:{width:1366,height:800},colorScheme:'light'}
];
const settle=async page=>{await page.waitForLoadState('networkidle');await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(400);};
const decoded=(page,src)=>page.evaluate(path=>new Promise(resolve=>{const image=new Image();image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);image.onerror=()=>resolve(null);image.src=path;}),src);
const box=(page,selector)=>page.locator(selector).first().evaluate(node=>{const rect=node.getBoundingClientRect(),style=getComputedStyle(node);return {width:rect.width,height:rect.height,image:style.backgroundImage,ground:style.backgroundColor,overflow:document.documentElement.scrollWidth>innerWidth};});

for(const scenario of scenarios)test(`Bildbeleg Logo · Anmeldeseite · ${scenario.name}`,async t=>{
  const f=await browserFixture(t,scenario),{page}=f;
  await page.goto(f.origin+'/auth/login');await page.locator('.appoff>.brandmark').waitFor();await settle(page);
  const logo=await box(page,'.appoff>.brandmark');
  assert.match(logo.image,/wg-logo-auto\.png/,'volles Logo auf der Anmeldeseite');
  assert.equal(logo.ground,'rgb(8, 9, 13)','Grund aus dem Token --logo-ground');
  assert.ok(Math.abs(logo.height-115)<0.5&&logo.width<=240.5&&logo.width>=200,`Logo-Kasten ${logo.width}×${logo.height}`);
  assert.equal(logo.overflow,false,'kein seitliches Scrollen');
  assert.deepEqual(await decoded(page,'/wg-logo-auto.png'),[1000,478],'Logo-Datei lädt und ist 1000 × 478');
  assert.deepEqual(f.errors,[],'keine Konsolenfehler');
  await f.screenshot('logo-anmeldung-'+scenario.name,{fullPage:false});
});

for(const scenario of scenarios.filter(item=>!item.mobile))test(`Bildbeleg Logo · Seitenleiste · ${scenario.name}`,async t=>{
  const f=await browserFixture(t,scenario),{page}=f;
  await page.goto(f.origin+'/');await page.locator('.sidebar .brand .brandmark').waitFor();await settle(page);
  const logo=await box(page,'.sidebar .brand .brandmark');
  assert.match(logo.image,/wg-logo-auto\.png/);assert.equal(logo.ground,'rgb(8, 9, 13)');assert.equal(logo.height,91,'ganze Pixelhöhe');
  await f.screenshot('logo-seitenleiste-'+scenario.name,{fullPage:false});
});

for(const scenario of scenarios.filter(item=>item.mobile))test(`Bildbeleg Logo · Vor-Ort-App · ${scenario.name}`,async t=>{
  const f=await browserFixture(t,scenario),{page}=f;
  await page.goto(f.origin+'/vor-ort');await page.locator('.vo-top .brandmark').waitFor();await settle(page);
  const mark=await box(page,'.vo-top .brandmark');
  assert.match(mark.image,/wg-logo-mark\.png/,'kleine Marke in der Kopfzeile');assert.equal(mark.width,mark.height,'quadratisch');assert.ok(mark.width>=36&&mark.width<=64,`Marke ist ${mark.width} px groß`);
  assert.deepEqual(await decoded(page,'/wg-logo-mark.png'),[192,192]);
  await f.screenshot('logo-vor-ort-'+scenario.name,{fullPage:false});
});

test('Bildbeleg Logo · App-Symbole laden in der in den Manifesten genannten Größe',async t=>{
  const f=await browserFixture(t,{viewport:{width:1100,height:700},colorScheme:'dark'}),{page}=f;
  await page.goto(f.origin+'/');await settle(page);
  const links=await page.evaluate(()=>[...document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]')].map(link=>link.getAttribute('href')));
  assert.ok(links.length>=1,'Seite verweist auf ein Symbol: '+links.join(','));
  const sizes=new Map();
  for(const manifest of ['/manifest.webmanifest','/panel.webmanifest','/kunde.webmanifest']){
    const response=await f.app.fetch(new Request(f.origin+manifest,{headers:{cookie:''}}));assert.equal(response.status,200,manifest);
    for(const icon of (await response.json()).icons)sizes.set(icon.src,icon.sizes);
  }
  sizes.set('/apple-touch-icon.png','180x180');
  for(const [src,declared] of sizes)assert.deepEqual((await decoded(page,src))?.join('x'),declared,src+' lädt in der Größe '+declared);
  // Übersichtsblatt: dieselben Dateien, wie sie auf dem Startbildschirm erscheinen (die Browser runden die Ecken selbst).
  await page.evaluate(list=>{
    document.body.innerHTML='<main style="font:14px sans-serif;color:#ddd;background:#2a2b30;min-height:100vh;padding:24px;display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start">'+list.map(([src,note])=>`<figure style="margin:0"><img src="${src}" style="display:block;width:${src.includes('192')?192:src.includes('180')?180:256}px;border-radius:${src.includes('maskable')?'50%':'0'}"><figcaption style="margin-top:8px">${src}<br>${note}</figcaption></figure>`).join('')+'</main>';
  },[['/icon-512.png','Standard'],['/icon-maskable-512.png','maskierbar, hier als Kreis'],['/apple-touch-icon.png','iPhone und iPad'],['/icon-192.png','Favicon und Android'],['/wg-logo-mark.png','kleine Marke']]);
  await page.waitForFunction(()=>[...document.images].every(image=>image.complete&&image.naturalWidth>0));
  await f.screenshot('logo-app-symbole',{fullPage:false});
});
