import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,origin,customer} from './harness.mjs';
import {stageMiraApproval} from '../server/ai/approvals.mjs';

async function auditFixture(t,options){
  const f=await browserFixture(t,options),{page,errors,requests}=f;
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  f.audit=async name=>{
    const report=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const clipped=[...document.querySelectorAll('button,[role=tab],summary')].filter(el=>{
        if(!el.getClientRects().length||!el.clientWidth)return false;
        const style=getComputedStyle(el);
        return (el.scrollWidth>el.clientWidth+1&&['hidden','clip'].includes(style.overflowX))||
          (el.scrollHeight>el.clientHeight+1&&['hidden','clip'].includes(style.overflowY));
      }).map(el=>el.id||el.className||el.innerText.slice(0,40));
      return {overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),clipped};
    });
    assert.deepEqual(report,{overflow:0,clipped:[]},name+' '+JSON.stringify(report));
    assert.deepEqual(requests.filter(r=>r.status===403||r.status>=500),[]);
    assert.deepEqual(errors,[]);
  };
  return f;
}

for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  test('Panel und Freigabe mit Rücknahme '+viewport.width,async t=>{
    const f=await auditFixture(t,{viewport}),{page,env,audit}=f;
    const order=await f.seedOrder();
    const session=(await env.DB.prepare('SELECT hash FROM auth_sessions LIMIT 1').first()).hash;
    for(const title of ['Unterlagen prüfen','Termin prüfen'])
      await stageMiraApproval(env,session,false,'task.draft.save',{title},null,title);
    await page.goto(origin+'/#overview');
    const mira=page.locator('#today-proposals');
    await mira.locator('summary').filter({hasText:'2 zu bestätigen'}).waitFor();
    assert.equal(await mira.getAttribute('open'),null);
    await mira.locator('summary').click();
    await audit('Start mit Mira');
    await page.screenshot({path:'test-results/mira-freigaben-'+viewport.width+'.jpg',quality:78});
    await mira.getByText('✓ Bestätigen',{exact:true}).first().click();
    await mira.getByText(/✓ Bestätigt/).waitFor();
    await mira.locator('summary').filter({hasText:'1 zu bestätigen · 1 erledigt'}).waitFor();
    await mira.getByText('✕ Verwerfen',{exact:true}).click();
    await mira.locator('summary').filter({hasText:'Alles erledigt (1 im Hintergrund)'}).waitFor();
    await mira.getByText('Rückgängig',{exact:true}).click();
    await mira.locator('summary').filter({hasText:'Alles erledigt (0 im Hintergrund)'}).waitFor();
    await page.locator('.panel-notifications summary').click();
    await page.locator('.panel-notifications a').nth(4).waitFor();
    await audit('Hinweise');
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Mira-Chat öffnen'}).filter({visible:true}).first().click();
    const drawer=page.locator('.ki-dialog[open]');await drawer.waitFor();
    const box=await drawer.boundingBox();
    assert.ok(viewport.width===390?box.height<=viewport.height*.65+.1:box.width<=380,JSON.stringify(box));
    assert.ok(await drawer.locator('[data-ki-example]').count()<=3);
    await audit('Mira');
    await page.screenshot({path:'test-results/mira-kompakt-'+viewport.width+'.jpg',quality:78});
    await drawer.locator('[data-ki-close]').click();
    for(const route of ['inbox','mailbox','orders','customers','calendar','finance','documents','settings']){
      await page.goto(origin+'/#'+route);
      await page.locator('.workspace[data-screen="'+route+'"]').waitFor();
      await audit(route);
    }
    await page.goto(origin+'/#auftrag='+order.id);
    for(const key of ['source','price','intake','return','payment','notes']){
      if(key==='return')await page.locator('.protocol-switch [data-tab="return"]').click();
      await page.locator('#order-tab-'+key).click();
      await page.locator('#order-panel-'+key).waitFor();
      if(key==='intake'){
        // Schritt-Assistent: fünf Schritte, jeder wird einzeln geöffnet und auf Überlauf und abgeschnittene Knöpfe geprüft.
        assert.equal(await page.locator('.protocol-form:visible [data-progress-step] button').count(),5);
        for(let step=1;step<=5;step++){await page.locator('.protocol-form:visible [data-step-goto="'+step+'"]').click();await audit('Auftrag intake · Schritt '+step);}
      }
      await audit('Auftrag '+key);
    }
  });
  test('Parallele Google-Konten und Terminkalender '+viewport.width,async t=>{
    const {page,audit}=await auditFixture(t,{viewport});
    const accounts=['privat@gmail.com','team@example.invalid'].map((email,i)=>({subject:'account-'+i,email}));
    await page.route('**/api/calendar-sources',route=>route.fulfill({json:{connection:{accounts},sources:[]}}));
    await page.route('**/api/calendar-sources/available',route=>{
      assert.equal(route.request().postDataJSON().all,true);
      return route.fulfill({json:{items:accounts.map(({subject,email})=>({account:email,subject,providerId:'team',name:'Team',writable:true}))}});
    });
    await page.goto(origin+'/#settings-kalender');
    const list=page.locator('[data-calendar-add] select[name=providerId]');
    await list.waitFor();
    assert.deepEqual((await list.locator('option').allTextContents()).slice(1),accounts.map(a=>a.email+' · Team'));
    await list.selectOption({index:2});
    assert.ok(await page.locator('[data-calendar-work]').isEnabled());
    await audit('Kalenderkonten');
    let saved;
    await page.route('**/api/calendar-sources/work-calendar',route=>{
      saved=route.request().postDataJSON();return route.fulfill({json:{ok:true}});
    });
    await page.locator('[data-calendar-work]').click();
    await page.locator('[data-calendar-message]').filter({hasText:'Arbeitskalender gespeichert'}).waitFor();
    assert.deepEqual(saved,{subject:'account-1',calendarId:'team'});
    await audit('Terminkalender');
  });
  test('Kundenportal und Wunschtag '+viewport.width,async t=>{
    const f=await auditFixture(t,{viewport,identity:customer}),{page,audit}=f;
    const order=await f.seedOrder();
    await page.goto(origin+'/kunde#'+order.id);
    await page.locator('.portal-hero').waitFor();
    await page.locator('[data-portal-install]').waitFor();
    await page.evaluate(()=>{
      const event=new Event('beforeinstallprompt',{cancelable:true});
      event.prompt=async()=>{window.promptCount=(window.promptCount||0)+1;};
      event.userChoice=Promise.resolve({outcome:'accepted'});
      window.dispatchEvent(event);
    });
    await page.locator('[data-install-portal]').click();
    assert.equal(await page.evaluate(()=>window.promptCount),1);
    await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
    assert.equal(await page.locator('[data-portal-install]').count(),0);
    const keys=await page.locator('[data-portal-tab]').evaluateAll(els=>els.map(el=>el.dataset.portalTab));
    assert.ok(keys.length>1);
    for(const key of keys){
      await page.locator('[data-portal-tab="'+key+'"]').click();
      await audit('Portal '+key);
    }
    await page.goto(origin+'/book');
    await page.locator('#service').selectOption('svc:basis');
    assert.equal(await page.locator('input[type=time]').count(),0);
    assert.equal(await page.locator('#day').getAttribute('min'),new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date()));
    await audit('Buchung');
  });
}
