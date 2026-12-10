import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,owner,customer} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {setting} from '../src/worker.mjs';
import {seedBankReview} from '../tests/office-workflow-fixture.mjs';

for(const width of [390,1440]){
  const options={viewport:{width,height:width===390?844:900},mobile:width<600};
  test(`bank review at ${width}px compares both receipts and assigns the selected one`,async t=>{
    const {env,page,errors}=await browserFixture(t,options),ids=await seedBankReview(env);
    await setting(env,'qontoOrganizationId','org');
    await setting(env,'qontoAccounts',[{iban:'DE-fixture'}]);
    await page.goto(origin+'/#finance-bank');
    const tabs=page.getByRole('navigation',{name:'Finanzregister'}).getByRole('button');
    await tabs.first().waitFor();
    assert.deepEqual((await tabs.allTextContents()).map(text=>text.trim()),['Übersicht','Umsätze','Belege','Rechnungen']);
    assert.equal(await page.locator('.finance-choices').count(),0);
    assert.equal(await page.getByText('Ansicht laden',{exact:true}).count(),0);
    await page.getByRole('button',{name:/Werkstattbedarf/}).click();
    const card=page.locator(width<600?'dialog[data-finance-sheet][open]':'[data-finance-side]:visible');await card.waitFor();
    assert.match(await card.textContent(),/Pflegemittel A/);assert.match(await card.textContent(),/Pflegemittel B/);
    assert.equal(await card.locator('[data-finance-close] svg path').count(),1);
    assert.equal(await card.locator('select[name=documentId]').count(),0);
    await card.locator('[data-pick-receipt]').click();
    const picker=page.getByRole('dialog',{name:'Beleg auswählen'});
    await picker.getByRole('searchbox').fill('Pflegemittel B');
    const receipt=picker.getByRole('button',{name:/Pflegemittel B.*119,00.*18.9.2026.*Panel/});
    const bounds=await receipt.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('dialog').getBoundingClientRect();return r.left>=p.left&&r.right<=p.right+1;});
    assert.ok(bounds);await receipt.click();
    assert.equal(await card.locator('[name=documentId]').inputValue(),ids[1]);
    const choose=card.locator('[data-finance-ledger-match="'+ids[1]+'"]:not([data-finance-attach])');await choose.scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const box=await card.boundingBox();if(width<600){assert.ok(box.y>0);assert.ok((await choose.boundingBox()).height>=48);}else assert.ok(box.x>width/3);
    await choose.click();await page.locator('[data-finance-status]').filter({hasText:'Beleg verknüpft.'}).waitFor();
    assert.equal(await card.locator('[data-finance-ledger-match]').count(),0);
    assert.equal((await env.DB.prepare('SELECT document_id FROM accounting_bank_classifications').first()).document_id,ids[1]);
    assert.deepEqual(errors,[]);
  });

  test(`Mira accepts a spoken interruption and links email and WhatsApp callbacks at ${width}px`,async t=>{
    const {env,page,errors}=await browserFixture(t,options);
    const mail=await ingestMessage(env,Buffer.from(['From: '+customer,'To: '+owner,'Subject: Abholung','Message-ID: <callback@example.invalid>','','Bitte um Rückruf'].join('\r\n')),{folder:'INBOX',uid:1,uidValidity:'callback'});
    const ids=[randomUUID(),randomUUID()],phone='491700000111';
    for(const [i,id] of ids.entries()){
      const at=new Date(Date.now()-(2-i)*60000).toISOString();
      await env.DB.prepare(`INSERT INTO whatsapp_messages(id,provider_message_id,synthetic,conversation_key,sender_phone,sender_key,profile_name,message_type,body,sent_at,received_at,phone_number_id)
        VALUES(?,?,0,?,?,?,'Testkunde','text',?,?,?,'100')`).bind(id,'wamid.'+id,phone,phone,phone,'Bitte zurückrufen '+i,at,at).run();
    }
    const speakerTexts=[];
    await page.route('**/api/ki-assistent/speech',async route=>{
      const {text,confirmed}=route.request().postDataJSON();assert.equal(confirmed,true);speakerTexts.push(text);
      await route.fulfill({contentType:'audio/mpeg',body:Buffer.from([0,1])});
    });
    await page.addInitScript(()=>{
      Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(){window.testDeviceVoiceUsed=true;}}});
      Object.defineProperty(window,'AudioWorkletNode',{configurable:true,value:undefined});
      Object.defineProperty(window,'AudioContext',{configurable:true,value:class{
        state='running';
        async resume(){}
        async close(){this.state='closed';}
        async decodeAudioData(bytes){return bytes;}
        createBufferSource(){return {connect(){},start(){window.testProviderPlays=(window.testProviderPlays||0)+1;},stop(){
          window.testCancellations=(window.testCancellations||0)+1;this.onended?.();
        }};}
      }});
      window.SpeechRecognition=class{
        start(){window.testMic=this;window.testMicStarts=(window.testMicStarts||0)+1;}
        abort(){this.aborted=true;if(window.testMic===this)window.testMic=null;this.onend?.();}
        stop(){this.onend?.();}
      };
    });
    for(const [prefix,id,column] of [['mail',mail.id,'message_id'],['whatsapp-message',ids[0],'whatsapp_message_id']]){
      await page.goto(origin+'/#'+prefix+'='+id);
      if(prefix==='mail')await page.locator('[data-quick-form="'+id+'"]').waitFor();
      else await page.locator('[data-wa-message="'+id+'"][data-wa-selected]').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.getByRole('button',{name:'Mira-Chat öffnen',exact:true}).click();
      const mira=page.getByRole('dialog',{name:'Mira',exact:true});
      await mira.waitFor();
      const bounds=await mira.boundingBox();
      assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1);
      assert.equal(await mira.locator('[data-mira-log]').evaluate(el=>el.open),false);
      assert.equal(await mira.locator('[data-dot-pilot]').count(),0);
      assert.equal(await mira.locator('[data-ki-input]').isVisible(),true);
      const previousStart=await page.evaluate(()=>window.testMicStarts||0);
      await page.locator('[data-ki-talk]').click();
      await page.waitForFunction(previous=>window.testMicStarts>previous&&window.testMic?.continuous&&!window.testMic.aborted&&window.testProviderPlays>0,previousStart);
      assert.match(speakerTexts.at(-1),/Mira/);
      const before=await page.evaluate(()=>window.testCancellations||0);
      await page.evaluate(()=>window.testMic.onresult({results:[{0:{transcript:'Hey ich bin Mira'},isFinal:false}]}));
      assert.equal(await page.evaluate(()=>window.testCancellations||0),before);
      await page.evaluate(()=>window.testMic.onresult({results:[{0:{transcript:'Erinnere mich morgen um neun an den Rückruf'},isFinal:true}]}));
      await mira.locator('.mira-approval-card').getByRole('button',{name:'Ausführen',exact:true}).click();
      try{await page.locator('[data-ki-caption]').filter({hasText:'eingetragen'}).waitFor({timeout:15000});}
      catch(cause){throw Error(prefix+' · '+(await page.locator('[data-ki-status]').allTextContents()).join(' '),{cause});}
      assert.ok(await page.evaluate(()=>window.testCancellations)>before);
      assert.equal(await page.evaluate(()=>Boolean(window.testDeviceVoiceUsed)),false);
      const task=await env.DB.prepare('SELECT * FROM mail_tasks WHERE '+column+'=?').bind(id).first();
      assert.equal(task.task_type,'call');assert.equal(task.due_time,'09:00');assert.equal(task.remind,1);
      await page.locator('[data-ki-close]').click();
      await page.goto(origin+'/#tasks');const source=page.locator('a[href="/#'+prefix+'='+id+'"]').filter({hasText:'Nachricht öffnen'});
      await source.click();
      if(prefix==='mail')await page.locator('[data-quick-form="'+id+'"]').waitFor();
      else await page.locator('[data-wa-message="'+id+'"][data-wa-selected]').waitFor();
    }
    assert.deepEqual(errors,[]);
  });
}
