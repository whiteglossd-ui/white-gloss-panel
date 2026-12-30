import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';

for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  test('Postfach, Mira und Kontext bleiben getrennt bei '+viewport.width,async t=>{
    const {page,env}=await browserFixture(t,{viewport});
    await env.DB.prepare("INSERT INTO mailbox_accounts(id,email,display_name,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,username,password,updated_at) VALUES(1,?,'Test','imap.invalid',993,1,'smtp.invalid',465,1,?,'',?)").bind(owner,owner,new Date().toISOString()).run();
    const message=await ingestMessage(env,Buffer.from('From: Microsoft <microsoft-noreply@microsoft.com>\r\nTo: '+owner+'\r\nSubject: Kontoinformation\r\n\r\nAutomatische Systemnachricht.'),{uid:1,uidValidity:'layout'});
    await page.goto(origin+'/#mailbox');
    const tabs=page.locator('.cc-smart-register');await tabs.waitFor();
    assert.equal(await tabs.getByRole('button').count(),4);
    if(viewport.width<1400)await page.locator('[data-cc-rail]').click();
    const acct=page.locator('.cc-rail [data-mail-all]');
    await acct.waitFor();
    {
      const a=await acct.boundingBox(),b=await tabs.boundingBox();assert.ok(a&&b);
    }
    if(viewport.width<1400)await page.locator('[data-cc-rail-close]').click();
    await page.getByRole('button',{name:'Mira-Chat öffnen'}).filter({visible:true}).first().click();
    const context=page.locator('.ki-identity'),audio=page.locator('.ki-head .ki-speak');
    assert.equal(await context.getAttribute('title'),'E-Mail');
    assert.match(await context.innerText(),/Bereit/);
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

for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  test('Namen, Filter und Auftragsliste bleiben vollständig sichtbar bei '+viewport.width,async t=>{
    const f=await browserFixture(t,{viewport}),{page,env}=f,now=new Date().toISOString();
    await f.seedOrder({source:{name:'Autohaus Beispiel GmbH',email:'kunde@example.invalid',vehicle:'Mercedes-Benz S-Klasse',plate:'FDS-WG 333',packageId:'premium',classId:'suv'}});
    for(const [phone,name] of [['491510000001',''],['491510000002','Muster Coating Kundenservice']])await env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
      VALUES(?,?,0,?,?,?,?,'text','Hier das Angebot, 50 ml reichen für etwa drei Fahrzeuge.',?,?,'100')`).bind('layout-'+phone,'wamid.layout-'+phone,phone,phone,phone,name,now,now).run();
    const complete=selector=>page.locator(selector).evaluate(element=>element.scrollWidth<=element.clientWidth+1);
    const separated=()=>page.locator('.unified-inbox-item').evaluateAll(items=>items.length===2&&items.every(item=>{
      const avatar=item.querySelector('.unified-avatar').getBoundingClientRect(),text=item.querySelector('.unified-inbox-main').getBoundingClientRect();
      return !text.width||avatar.right<=text.left+1&&text.right<=item.getBoundingClientRect().right+1;
    }));
    await page.goto(origin+'/#inbox');await page.locator('.unified-inbox-item').nth(1).waitFor();
    assert.ok(await separated(),'Kreis verdeckt keinen Namen');assert.ok(await complete('.communication-segments'),'Nachrichtenfilter vollständig');
    await page.goto(origin+'/#whatsapp=491510000002');await page.locator('.wa-chat').waitFor();
    assert.ok(await separated(),'Kreis verdeckt auch neben dem Gespräch keinen Namen');
    await page.goto(origin+'/#mailbox');await page.locator('.cc-smart-register').waitFor();assert.ok(await complete('.cc-smart-register'),'E-Mail-Filter vollständig');
    await page.goto(origin+'/#orders');const name=page.locator('.order-name').first();await name.waitFor();
    assert.ok(await name.evaluate(element=>element.getBoundingClientRect().height<80),'Kundenname steht nicht senkrecht');
  });
}
