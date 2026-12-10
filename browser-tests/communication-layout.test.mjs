import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';

for(const viewport of [{width:390,height:844},{width:768,height:1024},{width:1440,height:900},{width:1920,height:1080}]){
  test('Postfach, Mira und Kontext bleiben getrennt bei '+viewport.width,async t=>{
    const {page,env}=await browserFixture(t,{viewport});
    await env.DB.prepare("INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,updated_at) VALUES(1,?,'Test','imap.invalid',993,1,'smtp.invalid',465,1,?,'',?)").bind(owner,owner,new Date().toISOString()).run();
    const message=await ingestMessage(env,Buffer.from('From: Microsoft <microsoft-noreply@microsoft.com>\r\nTo: '+owner+'\r\nSubject: Kontoinformation\r\n\r\nAutomatische Systemnachricht.'),{uid:1,uidValidity:'layout'});
    await page.goto(origin+'/#mailbox');
    const tabs=page.locator('.cc-smart-register');await tabs.waitFor();
    assert.equal(await tabs.getByRole('button').count(),4);
    for(const id of ['all','customers','finance','action']){
      const tab=tabs.locator('[data-mail-smart="'+id+'"]');
      if(await tab.count()){await tab.click();await page.waitForFunction(id=>document.querySelector('[data-mail-smart="'+id+'"]')?.getAttribute('aria-pressed')==='true',id);}
    }
    for(const order of ['oldest','unread','newest'])await page.locator('[data-mail-sort]').selectOption(order);
    const acct=page.locator('.cc-head [data-mail-account]');
    {
      const a=await acct.boundingBox(),b=await tabs.boundingBox();assert.ok(a.y+a.height<=b.y);
    }
    await page.getByRole('button',{name:'Mira-Chat öffnen'}).filter({visible:true}).first().click();
    const context=page.locator('.ki-context'),audio=page.locator('.ki-head .ki-speak');
    assert.equal(await context.innerText(),'E-Mail');
    const pill=await context.boundingBox(),toggle=await audio.boundingBox();
    assert.ok(pill.width>0&&pill.x+pill.width<=toggle.x+1);assert.ok(await context.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.locator('[data-ki-close]').click();
    await page.goto(origin+'/#mail='+message.id);
    await page.getByText('Absender unterstützt keine Antworten').waitFor();
    assert.equal(await page.locator('[data-quick-form], [data-mail-intake]').count(),0);
    for(const route of ['overview','orders','customers','finance','documents','inbox','mailbox']){
      await page.goto(origin+'/#'+route);await page.locator('.workspace[data-screen="'+route+'"]').waitFor();
      assert.equal(await page.locator('.section-back:visible').count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route);
    }
  });
}
