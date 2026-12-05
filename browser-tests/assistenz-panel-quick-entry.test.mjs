// Real panel controls and persistence in the existing isolated CI fixture.
// Keyboard input simulates a finished dictation transcript; no microphone or
// physical-device speech-recognition claim is made by these browser checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin} from './harness.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6ypcAAAAASUVORK5CYII=','base64');
async function modalFits(page){
 const box=await page.locator('dialog.quick-entry').boundingBox(),size=page.viewportSize();
 assert.ok(box.x>=-1&&box.y>=-1&&box.x+box.width<=size.width+1&&box.y+box.height<=size.height+1,'quick-entry dialog fits the viewport');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page has no horizontal overflow');
}
for(const width of [1440,390,320])test(`assistenz quick entry and camera shortcut persist only reviewed input ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
 await p.goto(origin);await p.locator('[data-click="quickEntry"]').waitFor();
 await p.locator('[data-click="quickEntry"]').click();const dialog=p.locator('dialog.quick-entry');await dialog.waitFor();
 await dialog.locator('[data-quick-input] [name="command"]').fill('Erinnerung am 17.11.2035 um 09:30 Kunde zurückrufen');
 await dialog.locator('[data-quick-input] [type="submit"]').click();const preview=dialog.locator('[data-quick-preview]');await preview.waitFor({state:'visible'});
 assert.equal(await preview.locator('[name="kind"]').inputValue(),'task');assert.equal(await preview.locator('[name="type"]').inputValue(),'call');assert.equal(await preview.locator('[name="due"]').inputValue(),'2035-11-17');assert.equal(await preview.locator('[name="time"]').inputValue(),'09:30');
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_tasks').first()).n,0,'creating a preview does not create a task');
 await preview.locator('[name="title"]').fill('Kunde wegen Felgen zurückrufen');await modalFits(p);
 await f.screenshot('assistenz-schnelleingabe-'+width,{fullPage:false});
 if(width===320||width===1440)await p.screenshot({path:'test-results/review-assistenz-quickentry-'+width+'.jpg',type:'jpeg',quality:68,fullPage:false});
 await preview.locator('[data-quick-save]').click();await dialog.waitFor({state:'detached'});
 const tasks=(await f.env.DB.prepare('SELECT title,task_type,due_date,due_time,remind FROM mail_tasks').all()).results.map(row=>({...row}));
 assert.deepEqual(tasks,[{title:'Kunde wegen Felgen zurückrufen',task_type:'call',due_date:'2035-11-17',due_time:'09:30',remind:1}],'the reviewed correction and date persist through the actual API');
 assert.equal(f.requests.filter(request=>request.path==='/api/mailbox/task'&&request.method==='POST').length,1);
 await p.locator('.panel-tools summary').click();await p.locator('[data-click="quickEntry"]').click();await dialog.waitFor();
 await dialog.locator('[data-quick-input] [name="command"]').fill('Vielleicht irgendwann den Kunden anrufen');await dialog.locator('[data-quick-input] [type="submit"]').click();
 assert.equal(await dialog.locator('[data-quick-preview] [name="kind"]').inputValue(),'note','unclear text is not silently converted to a dated task');
 await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_notes').first()).n,0,'cancelled input creates no note');
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM mail_tasks').first()).n,1);
 assert.equal(f.requests.some(request=>request.path==='/api/assistant/analyze'),false,'local entry has no external AI request');

 await p.locator('.panel-tools summary').click();
 const capture=p.locator('[data-click="receiptCapture"]');await capture.scrollIntoViewIfNeeded();
 const chooserPromise=p.waitForEvent('filechooser');await capture.click();const chooser=await chooserPromise;
 assert.equal(await chooser.element().getAttribute('capture'),'environment','the shortcut requests the native rear-camera chooser');
 assert.equal(await chooser.element().getAttribute('accept'),'image/jpeg,image/png,image/webp');
 await chooser.setFiles({name:'Kamera-Testbeleg.png',mimeType:'image/png',buffer:png});
 await p.locator('.accounting-document',{hasText:'Kamera-Testbeleg.png'}).waitFor();
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,1);
 assert.equal(f.requests.filter(request=>request.path==='/api/accounting/document'&&request.method==='POST').length,1,'one chosen file creates one upload');
 assert.equal(f.context.pages().length,1,'capture returns to the receipt list in the panel');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'receipt list fits mobile and desktop');
 await f.screenshot('assistenz-kamera-'+width,{fullPage:false});
 if(width===320)await p.screenshot({path:'test-results/review-assistenz-camera-320.jpg',type:'jpeg',quality:68,fullPage:false});
 assert.deepEqual(f.errors,[]);
});
