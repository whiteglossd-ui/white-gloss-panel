// Native invoice action against the real protected application. The only
// provider boundary is a controlled Resend response; no message leaves CI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {browserFixture,origin,customer} from './harness.mjs';
import {setting,protect,getOrder} from '../src/worker.mjs';

for(const width of [1440,390,320])test(`assistenz invoice review action guards repeated clicks ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
 const invoice={provider:'qonto',id:'synthetic-review-invoice',number:'TEST-RG-001',status:'paid',mode:'paid',issueDate:'2026-11-16',totalCents:11900,openCents:0};
 const order=await f.seedOrder({status:'Erledigt',source:{name:'Synthetischer Testkunde',email:customer,vehicle:'Testfahrzeug',reviewConsent:true},completedAt:'2026-11-16T10:00:00Z',invoice});
 for(const [key,value] of Object.entries({emailVerified:true,sendApproved:true,sender:'White Gloss <sender@example.invalid>',reviewUrl:'https://example.invalid/review',resendKey:await protect(f.env,'synthetic-review-key')}))await setting(f.env,key,value);
 let release,started;const waiting=new Promise(resolve=>release=resolve),providerStarted=new Promise(resolve=>started=resolve),sent=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(String(url),'https://api.resend.com/emails');assert.equal(options.method,'POST');assert.equal(options.redirect,'manual');
  const body=JSON.parse(options.body);assert.deepEqual(body.to,[customer]);assert.match(body.text,/https:\/\/example.invalid\/review/);
  sent.push(options.headers['Idempotency-Key']);started();await waiting;return Response.json({id:'synthetic-review-provider-id'});
 });
 // Prevent a pending fixture response from holding teardown if an assertion fails.
 t.after(()=>release());
 await p.goto(origin+'/#auftrag='+order.id);await p.locator('#order-tab-payment').click();
 const button=p.locator('[data-click="reviewMail"]');await button.waitFor();
 assert.equal(sent.length,0,'displaying an invoice never sends a review request');
 await button.scrollIntoViewIfNeeded();assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'review action fits viewport');
 await mkdir('test-results',{recursive:true});await p.screenshot({path:'test-results/assistenz-bewertungslink-'+width+'.png',fullPage:false});
 if(width===320)await p.screenshot({path:'test-results/review-assistenz-review-320.jpg',type:'jpeg',quality:68,fullPage:false});
 try{
  await button.dblclick();await providerStarted;await p.waitForFunction(()=>document.querySelector('[data-click="reviewMail"]')?.disabled===true);
  assert.equal(sent.length,1,'a native double click reaches the provider once');
 }finally{release();}
 await button.waitFor({state:'detached'});
 await p.locator('[aria-label="Bewertungslink"]').getByText(/Versanddienst angenommen/).waitFor();
 assert.equal(f.requests.filter(request=>request.path==='/api/action'&&request.method==='POST').length,1);
 assert.equal(sent.length,1);assert.equal(sent[0],'wg-'+order.id+'-review');
 assert.deepEqual((await getOrder(f.env,order.id)).invoice,invoice,'review action does not modify the existing invoice');
 assert.equal((await f.env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE order_id=? AND kind='review'").bind(order.id).first()).n,1);
 assert.match(await p.locator('[aria-label="Bewertungslink"]').textContent(),/Zustellung.*nicht bestätigt|keine Zustellbestätigung/i,'provider acceptance is not presented as delivery');
 assert.deepEqual(f.errors,[]);
});
