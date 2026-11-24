// Real native browsers only on the existing Linux CI runner. The application,
// authorization and private file storage are real; every receipt is synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {browserFixture,origin} from './harness.mjs';

const matrix=[['chromium',1440],['chromium',390],['chromium',320],['firefox',390],['webkit',390]];
async function fit(page,selector,label){
 const result=await page.locator(selector).evaluate(element=>{const r=element.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth};});
 assert.ok(result.left>=-1&&result.right<=result.width+1&&result.top>=-1&&result.bottom<=result.height+1,label+' fits viewport: '+JSON.stringify(result));
 assert.ok(result.documentWidth<=result.width+1,label+' has no horizontal page overflow');
}
async function seedReceipt(page){
 // Generate a clearly labelled synthetic image, then use the actual protected
 // upload endpoint. This is test data, not a replacement UI or mocked screenshot.
 return page.evaluate(async()=>{
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=760;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,640,760);ctx.fillStyle='#171717';ctx.font='bold 26px sans-serif';ctx.fillText('SYNTHETISCHER TESTBELEG',40,70);ctx.font='20px sans-serif';
  for(const [line,y] of [['Nur fuer die Browserpruefung',115],['Keine echte Rechnung',150],['Testlieferant',230],['Belegnummer: TEST-001',270],['Datum: 16.11.2026',310],['Testposition',390],['Gesamt: 12,34 EUR',450],['Keine Buchung oder Zahlung',550]])ctx.fillText(line,40,y);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  // Send the PNG as bytes: WebKit does not expose a Blob body to the intercepting
  // CI fixture, so the protected endpoint would receive an empty upload.
  const response=await fetch('/api/accounting/document?name=Testbeleg.png',{method:'POST',headers:{'Content-Type':'image/png'},body:await blob.arrayBuffer()});
  if(!response.ok)throw Error(await response.text());return response.json();
 });
}

for(const [browserName,width] of matrix)test(`assistenz receipt preview and analysis close remain usable ${browserName} ${width}`,async t=>{
 const f=await browserFixture(t,{browserName,viewport:{width,height:900}}),p=f.page,tag=browserName+'-'+width;p.setDefaultTimeout(10000);
 await p.goto(origin+'/#finance-receipts');await p.locator('.accounting-inbox').waitFor();
 const document=await seedReceipt(p);await p.locator('[data-accounting-refresh]').click();
 const card=p.locator(`[data-receipt-id="${document.id}"]`),opener=card.locator('[data-receipt-open]');await opener.waitFor();
 await opener.click();const preview=p.locator('dialog.receipt-preview');await preview.waitFor();
 await preview.locator('[data-receipt-image]').waitFor();
 await p.waitForFunction(()=>{const image=document.querySelector('[data-receipt-image]');return image?.complete&&image.naturalWidth>0;});
 await fit(p,'dialog.receipt-preview','receipt preview');
 assert.equal(await preview.locator('[data-receipt-download]').getAttribute('href'),'/api/accounting/document/'+document.id,'download keeps the protected original');
 await f.screenshot('assistenz-beleg-'+tag,{fullPage:false});
 if(browserName==='chromium'&&width===320)await p.screenshot({path:'test-results/review-assistenz-receipt-320.jpg',type:'jpeg',quality:68,fullPage:false});
 await p.keyboard.press('Escape');await preview.waitFor({state:'detached'});
 assert.equal(await opener.isEnabled(),true);assert.equal(await opener.evaluate(button=>button===document.activeElement),true,'closing returns keyboard focus to the original action');
 await opener.click();await preview.waitFor();await preview.locator('[data-receipt-close]').first().click();await preview.waitFor({state:'detached'});
 assert.equal(f.context.pages().length,1,'receipt preview does not strand the user in a new tab');

 const analyze=card.locator('[data-assistant-start]');await analyze.click();const consent=p.locator('dialog.assistant-confirm');await consent.waitFor();
 await p.keyboard.press('Escape');await consent.waitFor({state:'detached'});await analyze.waitFor({state:'visible'});
 assert.equal(await analyze.isEnabled(),true,'Escape settles analysis and releases its action');
 await analyze.click();await consent.waitFor();await consent.locator('[data-assistant-cancel]').first().click();await consent.waitFor({state:'detached'});
 assert.equal(await analyze.isEnabled(),true,'analysis can be opened and cancelled again');
 assert.equal(f.requests.some(request=>request.path==='/api/assistant/analyze'),false,'closing without confirmation never uploads the receipt to an AI provider');
 await p.locator('[data-accounting-refresh]').click();await p.getByText('Beleg-Inbox aktualisiert.',{exact:true}).waitFor();
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_documents').first()).n,1,'closing and refreshing preserve the single original');
 assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM accounting_classifications').first()).n,0,'a preview creates no accounting classification');
 if(browserName==='chromium'&&width===390){
  const pdf=await PDFDocument.create();pdf.addPage([420,595]).drawText('SYNTHETISCHER TESTBELEG',{x:40,y:500,size:20});
  const bytes=Array.from(await pdf.save());
  const pdfReceipt=await p.evaluate(async data=>{const response=await fetch('/api/accounting/document?name=Testbeleg.pdf',{method:'POST',headers:{'Content-Type':'application/pdf'},body:Uint8Array.from(data)});if(!response.ok)throw Error(await response.text());return response.json();},bytes);
  await p.locator('[data-accounting-refresh]').click();
  await p.locator(`[data-receipt-id="${pdfReceipt.id}"] [data-receipt-open]`).click();
  const pdfPreview=p.locator('dialog.receipt-preview');await pdfPreview.locator('canvas[aria-label="PDF-Seite"]').waitFor();
  await p.waitForFunction(()=>{const canvas=document.querySelector('dialog.receipt-preview canvas[aria-label="PDF-Seite"]');return canvas?.width>100&&canvas?.height>100&&!document.querySelector('dialog.receipt-preview [data-receipt-status]')?.textContent;});
  assert.equal(await pdfPreview.locator('iframe').count(),0,'PDF rendering does not depend on the browser PDF plugin');
  await pdfPreview.locator('[data-receipt-close]').first().click();
 }
 assert.deepEqual(f.errors,[]);
});
