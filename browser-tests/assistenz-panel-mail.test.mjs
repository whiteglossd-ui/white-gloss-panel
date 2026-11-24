// The new folders are views over the actual mailbox API, not moved/copied mail.
// Only the genuine Linux CI browser runner may execute this suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';

const cases=[['invoices','Rechnung TEST-101'],['receipts','Quittung TEST-102'],['inquiries','Anfrage zur Fahrzeugaufbereitung'],['appointments','Termin fuer Freitag'],['suppliers','Bestellung Testreiniger'],['other','Persoenliche Nachricht']];
async function rail(page){if(!(await page.locator('.cc').evaluate(element=>element.classList.contains('cc-rail-open')))&&await page.locator('[data-cc-rail]').isVisible())await page.locator('[data-cc-rail]').click();}
async function expand(page,name){const group=page.locator(`.cc-rail [data-cc-group="${name}"]`);if(!(await group.evaluate(element=>element.open)))await group.locator('summary').click();}
async function message(env,subject,uid,folder='INBOX'){
 const raw=Buffer.from(`From: Testkontakt <kontakt@example.invalid>\r\nTo: ${owner}\r\nSubject: ${subject}\r\nMessage-ID: <${randomUUID()}@example.invalid>\r\nDate: Mon, 16 Nov 2026 09:00:00 +0100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSynthetische Nachricht fuer die Browserpruefung.\r\n`);
 await ingestMessage(env,raw,{folder,uid,uidValidity:'assistenz-mail'});
}
const storedMail=env=>env.DB.prepare('SELECT m.id,m.folder,m.subject,s.read_at,s.work_folder FROM mail_messages m LEFT JOIN mail_message_state s ON s.message_id=m.id ORDER BY m.id').all();
for(const width of [1440,390,320])test(`assistenz separate mail categories preserve inbox and read state ${width}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
 for(const [index,[,subject]] of cases.entries())await message(f.env,subject,index+1);
 await message(f.env,'Rechnung im Spam',90,'Spam');await message(f.env,'Rechnung im Papierkorb',91,'Trash');
 const before=(await storedMail(f.env)).results;
 await p.goto(origin+'/#inbox');await p.locator('.unified-inbox-item').nth(5).waitFor();
 const unifiedBefore=await p.locator('.unified-inbox-item').evaluateAll(links=>links.map(link=>({href:link.getAttribute('href'),text:link.textContent})).sort((a,b)=>a.href.localeCompare(b.href)));
 assert.equal(unifiedBefore.length,6,'the regular shared inbox contains every original inbox message');
 await p.goto(origin+'/#mailbox');await p.locator('.cc-head h1').waitFor();
 await rail(p);await p.locator('.cc-rail [data-mail-folder="INBOX"]').click();await p.locator('.cc-row[data-mail-open]').nth(5).waitFor();
 const originalIds=await p.locator('.cc-row[data-mail-open]').evaluateAll(rows=>rows.map(row=>row.dataset.mailOpen).sort());
 assert.equal(originalIds.length,6);
 for(const [category,subject] of cases){
  await rail(p);await expand(p,'categories');const entry=p.locator(`.cc-rail [data-mail-category="${category}"]`);await entry.scrollIntoViewIfNeeded();await entry.click();
  await p.locator('.cc-row[data-mail-open]',{hasText:subject}).waitFor();
  assert.equal(await p.locator('.cc-row[data-mail-open]').count(),1,category+' only contains its matching message');
  assert.equal(await p.locator('.cc-row.unread').count(),1,'view selection does not mark the matching message read');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),category+' fits '+width+'px');
  if(category==='invoices'){
   await f.screenshot('assistenz-mailordner-'+width,{fullPage:false});
   if(width===320||width===1440)await p.screenshot({path:'test-results/review-assistenz-mail-'+width+'.jpg',type:'jpeg',quality:68,fullPage:false});
  }
 }
 await rail(p);await p.locator('.cc-rail [data-mail-folder="INBOX"]').click();await p.locator('.cc-row[data-mail-open]').nth(5).waitFor();
 assert.deepEqual(await p.locator('.cc-row[data-mail-open]').evaluateAll(rows=>rows.map(row=>row.dataset.mailOpen).sort()),originalIds,'returning to INBOX retains the same original messages');
 assert.deepEqual((await storedMail(f.env)).results,before,'category browsing must not mutate original folders, work folders or read state');
 await p.goto(origin+'/#inbox');await p.locator('.unified-inbox-item').nth(5).waitFor();
 assert.deepEqual(await p.locator('.unified-inbox-item').evaluateAll(links=>links.map(link=>({href:link.getAttribute('href'),text:link.textContent})).sort((a,b)=>a.href.localeCompare(b.href))),unifiedBefore,'the normal unified inbox remains unchanged');
 assert.deepEqual(f.errors,[]);
});
