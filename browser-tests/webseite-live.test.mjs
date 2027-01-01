import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import jpeg from 'jpeg-js';
import {browserFixture,origin} from './harness.mjs';
const shot=async(box,name)=>{await mkdir('test-results',{recursive:true});await box.screenshot({path:'test-results/'+name+'.png'});};
for(const [browserName,width,height] of [['webkit',390,844],['chromium',390,844],['firefox',1366,900]])test(`Preise für die Webseite veröffentlichen auf ${browserName} ${width}`,async t=>{
 const f=await browserFixture(t,{browserName,viewport:{width,height}}),{page}=f,name=`webseite-preise-${browserName}-${width}`;
 await page.goto(origin+'/#services');const box=page.locator('#webseite-live');
 await box.getByText('Webseite und Panel haben dieselben Preise.',{exact:false}).waitFor();
 const publish=box.getByRole('button',{name:'Auf der Webseite veröffentlichen'});assert.equal(await publish.isDisabled(),true);
 await box.getByText('Preise der Lederreparatur, die nur').click();await box.getByLabel('Riss oder offene Naht in €').fill('169');await box.getByLabel('Riss oder offene Naht in €').press('Tab');
 await box.getByText('1 Preis wird auf der Webseite geändert').waitFor();
 await box.getByLabel('Lenkrad-Leder in €').fill('189');await box.getByLabel('Lenkrad-Leder in €').press('Tab');
 await box.getByText('2 Preise werden auf der Webseite geändert').waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
 await shot(box,name+'-vorher');
 await publish.click();await box.getByText('Die Webseite übernimmt die Preise',{exact:false}).waitFor();
 await page.reload();await box.getByText('Webseite und Panel haben dieselben Preise.',{exact:false}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
 await shot(box,name+'-veroeffentlicht');
 assert.deepEqual(f.errors,[]);
});

/** Querformat mit hellem Verlauf und dunklem Balken links: Ausschnitt und Abdunkelung sind im Bild erkennbar. */
function testfoto(width=1800,height=1000){
 const data=Buffer.alloc(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4,shade=x<300?40:120+Math.round(120*x/width);data[at]=shade;data[at+1]=shade;data[at+2]=Math.min(255,shade+15);data[at+3]=255;}
 return {name:'foto.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpeg.encode({width,height,data},85).data)};
}
for(const [browserName,width,height] of [['webkit',390,844],['chromium',1366,900],['firefox',1366,900]])test(`Fotos der Webseite austauschen auf ${browserName} ${width}`,async t=>{
 const f=await browserFixture(t,{browserName,viewport:{width,height}}),{page}=f,name=`webseite-fotos-${browserName}-${width}`;
 await page.goto(origin+'/#website');const box=page.locator('#webseite-fotos');
 await box.getByText('Die Webseite zeigt ihre ursprünglichen Fotos.').waitFor();
 await shot(box,name+'-uebersicht');
 await box.locator('[data-bereich="Leistungen und Ratgeber"] > summary').click();
 const card=box.locator('[data-platz="start-computer"]'),publish=box.getByRole('button',{name:'Fotos veröffentlichen'});assert.equal(await publish.isDisabled(),true);
 await card.locator('[data-datei]').setInputFiles(testfoto());
 await card.getByText('Neu, noch nicht veröffentlicht').waitFor();
 const slider=card.locator('[data-fokus]');await slider.waitFor();
 await page.waitForFunction(()=>document.querySelector('[data-platz="start-computer"] img').style.filter.startsWith('brightness('));
 await slider.focus();await slider.press('ArrowRight');await slider.press('Tab');
 await page.waitForFunction(()=>document.querySelector('[data-platz="start-computer"] img').style.objectPosition==='51% 50%');
 await publish.click();await box.getByText('Bitte kurz beschreiben',{exact:false}).waitFor();
 await card.getByLabel('Was ist zu sehen?').fill('Testfoto nach der Politur');await card.getByLabel('Was ist zu sehen?').press('Tab');
 await page.waitForFunction(()=>document.querySelector('[data-platz="start-computer"] img').alt==='Testfoto nach der Politur');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
 await shot(box,name+'-entwurf');await shot(card,name+'-karte');
 await publish.click();await card.getByText('Dein Foto ist auf der Webseite').waitFor();
 await page.reload();await box.locator('[data-bereich="Leistungen und Ratgeber"] > summary').click();await card.getByText('Dein Foto ist auf der Webseite').waitFor();
 const row=f.env.DB.sql.prepare('SELECT inhalt FROM webseite_fassungen').get();assert.deepEqual(JSON.parse(row.inhalt).fotos['start-computer'].fokus,[51,50]);
 await card.getByRole('button',{name:'Ursprüngliches Foto'}).click();await card.getByText('noch nicht veröffentlicht',{exact:false}).waitFor();
 assert.deepEqual(f.errors,[]);
});
