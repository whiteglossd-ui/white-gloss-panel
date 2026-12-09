import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,owner,customer} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {protect} from '../src/worker.mjs';

for(const width of [390,1440])for(const colorScheme of ['dark','light'])test(`UX005 explicit mail confirmation ${width} ${colorScheme}`,async t=>{
 const f=await browserFixture(t,{viewport:{width,height:900},colorScheme}),{page,env}=f,o=await f.seedOrder(),at=new Date().toISOString(),sent=[];
 env.MAILBOX_ADAPTERS={sendMail:async(_config,message)=>{sent.push(message);return {accepted:[message.to],rejected:[],messageId:'synthetic'};}};
 await env.DB.prepare('INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,smtp_verified_at,updated_at) VALUES(1,?,?,?,?,?,?,?,?,?,?,?,?)').bind(owner,'Synthetic','imap.example.invalid',993,1,'smtp.example.invalid',465,1,owner,await protect(env,'synthetic-password'),at,at).run();
 await page.goto(origin+'/#mailbox');await page.locator('.cc-head h1').waitFor();
    if(!await page.locator('.cc-rail [data-cc-section="home"]').isVisible())await page.locator('[data-cc-rail]').click();
    await page.locator('.cc-rail [data-cc-section="home"]').click();await page.locator('.cc-kpi').first().waitFor();
 if(!await page.locator('[data-mail-compose]').isVisible())await page.locator('[data-cc-rail]').click();await page.locator('[data-mail-compose]').click();
 await page.locator('#mailbox-compose [name=to]').fill(customer);await page.locator('#mailbox-compose [name=orderId]').selectOption(o.id);await page.locator('#mailbox-compose [name=subject]').fill('Synthetic appointment reply');await page.locator('[data-compose-editor]').fill('This is a synthetic fixture.');
 await page.locator('#mailbox-compose button[type=submit]').click();const confirmation=page.getByRole('alertdialog',{name:'Versand bestätigen'});await confirmation.waitFor();
 const preview=await confirmation.textContent();assert.ok(preview.includes(customer)&&preview.includes(o.wg)&&preview.includes('Erika Muster')&&preview.includes('E-Mail')&&preview.includes('Anhänge: Keine'));assert.equal(sent.length,0);await f.screenshot(`UX005-mail-${width}-${colorScheme}-confirm`);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('#mailbox-compose [name=subject]').fill('Changed synthetic subject');await page.locator('[data-compose-send-confirmed]').click();await page.locator('[data-mailbox-message]').filter({hasText:'Die Nachricht wurde geändert'}).waitFor();assert.equal(sent.length,0);assert.ok((await confirmation.textContent()).includes('Changed synthetic subject'));
 await page.locator('[data-compose-send-confirmed]').click();await page.locator('#mailbox-compose').waitFor({state:'detached'});assert.equal(sent.length,1);assert.equal(sent[0].subject,'Changed synthetic subject');assert.equal((await env.DB.prepare('SELECT order_id FROM mail_order_links').first()).order_id,o.id);assert.deepEqual(f.errors,[]);
});

for(const width of [390,1440])test(`inline email reply stays in the conversation at ${width}px`,async t=>{
  const {env,page,errors}=await browserFixture(t,{viewport:{width,height:900}});
  const sent=[],at=new Date().toISOString();
  env.MAILBOX_ADAPTERS={sendMail:async(_config,message)=>{sent.push(message);return {accepted:[customer],rejected:[],messageId:'reply@example.invalid'};}};
  await env.DB.prepare('INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,smtp_verified_at,updated_at) VALUES(1,?,?,?,?,?,?,?,?,?,?,?,?)').bind(owner,'Synthetic','imap.example.invalid',993,1,'smtp.example.invalid',465,1,owner,await protect(env,'synthetic-password'),at,at).run();
  const raw=Buffer.from(['From: '+customer,'To: '+owner,'Subject: Terminfrage','Message-ID: <incoming@example.invalid>','Content-Type: text/plain; charset=utf-8','','Wann passt die Abholung?'].join('\r\n'));
  await ingestMessage(env,raw,{folder:'INBOX',uid:1,uidValidity:'browser'});
  const incoming=await env.DB.prepare("SELECT id FROM mail_messages WHERE subject='Terminfrage'").first();
  await page.goto(origin+'/#mail='+incoming.id);
  const reply=page.locator('[data-quick-text]');
  await page.locator('[data-jump-reply]').click();
  assert.ok(await reply.evaluate(el=>el===document.activeElement));
  await reply.fill('Am Freitag um zehn.');
  await page.waitForFunction(()=>document.querySelector('[data-draft-status]')?.textContent==='Entwurf gespeichert');
  await page.reload();await reply.waitFor();assert.equal(await reply.inputValue(),'Am Freitag um zehn.');
  await reply.fill('Am Freitag um zehn. Viele Grüße!');
  await page.reload();await reply.waitFor();assert.equal(await reply.inputValue(),'Am Freitag um zehn. Viele Grüße!');
  await reply.press('Control+Enter');
  const review=page.getByRole('alertdialog',{name:'Versand bestätigen'});
  await review.waitFor();assert.match(await review.textContent(),/Am Freitag um zehn/);assert.equal(sent.length,0);
  await page.locator('[data-compose-send-confirmed]').click();
  await page.waitForFunction(()=>!document.querySelector('#mailbox-compose')&&document.querySelector('[data-quick-text]')?.value==='');
  assert.equal(sent.length,1);assert.match(sent[0].text,/Viele Grüße/);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM mail_drafts WHERE reply_to=?').bind(incoming.id).first()).n,0);
  assert.ok(await page.locator('.cc-reader').getByRole('heading',{name:'Terminfrage',exact:true}).isVisible());
  assert.deepEqual(errors,[]);
});

for(const width of [390,1440])test(`Word attachment opens in the email reader without downloading at ${width}px`,async t=>{
  const {env,page,errors}=await browserFixture(t,{viewport:{width,height:900}});
  const {default:Zip}=await import('jszip'),zip=new Zip();
  zip.file('[Content_Types].xml','<Types/>');
  zip.file('word/document.xml','<document><p><t>Abnahme Werkstatt</t></p></document>');
  const data=await zip.generateAsync({type:'base64'}),format='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const raw=Buffer.from(['From: '+customer,'To: '+owner,'Subject: Dokument','MIME-Version: 1.0','Content-Type: multipart/mixed; boundary="wg"','','--wg','Content-Type: text/plain','','Anlage','--wg','Content-Type: '+format+'; name="Beispiel.docx"','Content-Disposition: attachment; filename="Beispiel.docx"','Content-Transfer-Encoding: base64','',data,'--wg--',''].join('\r\n'));
  const mail=await ingestMessage(env,raw,{folder:'INBOX',uid:2,uidValidity:'browser'});
  let downloads=0;page.on('download',()=>downloads++);
  await page.goto(origin+'/#mail='+mail.id);await page.locator('[data-mail-receipt-open]').first().click();
  const dlg=page.getByRole('dialog',{name:'Dokumentvorschau'});
  await dlg.locator('pre').waitFor();assert.equal(await dlg.locator('pre').textContent(),'Abnahme Werkstatt');
  assert.ok(await dlg.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));assert.equal(downloads,0);
  await dlg.getByRole('button',{name:'Vorschau schließen'}).click();assert.deepEqual(errors,[]);
});
