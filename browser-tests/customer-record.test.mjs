import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,customer} from './harness.mjs';
import {saveCustomer} from '../src/customers.mjs';

for(const width of [320,390,768,1440])for(const colorScheme of ['dark','light'])test(`UX005 customer dossier ${width} ${colorScheme}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900},colorScheme}),{env,page}=f;
 const c=await saveCustomer(env,{customer:{name:'Erika Muster',email:customer,phone:'000000000'}}),a=await f.seedOrder(),b=await f.seedOrder();
 for(const o of [a,b])await env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id) VALUES(?,?)').bind(o.id,c.id).run();
 const at=new Date().toISOString(),thread=randomUUID();await env.DB.prepare('INSERT INTO chat_threads(id,order_id,created_at,last_at) VALUES(?,?,?,?)').bind(thread,a.id,at,at).run();
 await env.DB.prepare("INSERT INTO chat_messages(thread_id,sender,body,client_id,created_at) VALUES(?,'customer','Passt auch ein anderer Termin?',?,?)").bind(thread,randomUUID(),at).run();
 await env.DB.prepare("INSERT INTO portal_requests(id,order_id,kind,data,created_at) VALUES(?,?,'termin','{}',?)").bind(randomUUID(),a.id,at).run();
 await page.goto(origin+'/#customers');await page.locator(`[data-customer="${c.id}"]`).first().click();await page.getByRole('region',{name:'Zentrale Kundenakte',exact:true}).waitFor();
 assert.match(await page.locator('.record-heading').innerText(),/2 Aufträge/);
 assert.doesNotMatch(await page.locator('.customer-record').innerText(),/Ansicht: bis zu/);
 assert.ok(await page.locator('.record-documents').first().evaluate(el=>getComputedStyle(el).flexWrap==='nowrap'));
 assert.equal(await page.locator('.record-order').count(),2);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.ok(await page.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth),'no modal overflow');await f.screenshot(`UX005-${width}-${colorScheme}-dossier`);
 const select=page.locator('[data-record-filter]');await select.scrollIntoViewIfNeeded();await select.selectOption(b.id);assert.equal(await page.locator('[data-record-message]:visible').count(),0);await select.selectOption(a.id);assert.equal(await page.locator('[data-record-message]:visible').count(),1);await f.screenshot(`UX005-${width}-${colorScheme}-communications`);
 if(width===390||width===1440){
   const intake=page.locator(`.record-order [data-order="${a.id}"][data-order-tab="intake"]`);
   await intake.click();await page.locator('#order-panel-intake').waitFor();
   if(width===390)await page.goBack();else await page.locator('.order-commandbar [data-click="back"]').first().click();
   await page.locator('#modal[open] .customer-record').waitFor();
   assert.match(await page.locator('#modal h2').first().textContent(),/Erika Muster/);
   await page.locator('#modal [data-compose-contact]').first().click();
   const recipient=page.locator('#mailbox-compose [name=to]');await recipient.waitFor();
   assert.equal(await recipient.inputValue(),customer);
 }
 assert.equal((await env.DB.prepare('SELECT owner_read_id FROM chat_threads').first()).owner_read_id,0);assert.deepEqual(f.errors,[]);
});

test('Kundenakte und Auftrag zeigen Zieladresse und erlauben einen bewussten erneuten Versand',async t=>{
 const f=await browserFixture(t),{env,page}=f;
 const {setting,protect}=await import('../src/worker.mjs');
 for(const [key,value] of Object.entries({standaloneAuth:true,sender:'anfrage@white-gloss.de',emailVerified:true,sendApproved:true,resendKey:await protect(env,'synthetic-only')}))await setting(env,key,value);
 const c=await saveCustomer(env,{customer:{name:'Testkunde',email:customer}}),o=await f.seedOrder();
 await env.DB.prepare('INSERT INTO customer_orders(order_id,customer_id) VALUES(?,?)').bind(o.id,c.id).run();
 const mails=[];t.mock.method(globalThis,'fetch',async(address,options)=>{assert.equal(address,'https://api.resend.com/emails');mails.push(JSON.parse(options.body));return Response.json({id:'synthetic-'+mails.length});});
 await page.goto(origin+'/#customers');await page.locator('[data-customer="'+c.id+'"]').first().click();
 const button=page.getByRole('button',{name:'Neuen Zugangslink senden',exact:true});await button.waitFor();
 assert.ok((await button.locator('..').innerText()).includes(customer));
 const wait=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/portal-admin/invite');
 const first=wait();await button.evaluate(el=>{el.click();el.click();});assert.equal((await first).status(),200);
 const next=wait();await button.click();assert.equal((await next).status(),200);assert.equal(mails.length,2);
 await page.locator('.record-order [data-order-tab="source"]').first().click();
 await page.locator('.portal-access summary').click();await button.waitFor();assert.ok((await button.locator('..').innerText()).includes(customer));
 const orderMail=wait();await button.click();assert.equal((await orderMail).status(),200);assert.equal(mails.length,3);assert.ok(mails[2].text.includes(o.wg));
});
