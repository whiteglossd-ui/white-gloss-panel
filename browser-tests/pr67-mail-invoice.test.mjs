import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {browserFixture,origin,owner} from './harness.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {getOrder} from '../src/worker.mjs';

for(const width of [390,1440])test(`mail smart tabs and account badge at ${width}px`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;
  await p.goto(origin+'/#mailbox');
  await p.locator('.cc-head h1').waitFor();
  const accounts=await p.evaluate(async addresses=>{
    const ids=[];
    for(const [index,email] of addresses.entries()){
      const response=await fetch('/api/mailbox/settings',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({create:index>0,email,username:email,imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true,password:'synthetic-fixture'})});
      if(!response.ok)throw Error(await response.text());
      ids.push((await response.json()).accountId);
    }
    return ids;
  },[owner,'second@example.invalid']);
  let uid=0;
  const syntheticMail=async(subject,accountId,newsletter=false)=>{
    const mime=Buffer.from(['From: Sender <sender@example.invalid>','To: '+owner,'Subject: '+subject,
      'Message-ID: <'+randomUUID()+'@example.invalid>',...(newsletter?['List-Unsubscribe: <mailto:leave@example.invalid>']:[]),'','Testinhalt'].join('\r\n'));
    return ingestMessage(f.env,mime,{folder:'INBOX',uid:++uid,uidValidity:'smart-fixture'},{accountId,notify:false});
  };
  await syntheticMail('Anfrage zur Reinigung',accounts[0]);await syntheticMail('Termin neu abstimmen',accounts[1]);
  await syntheticMail('Rechnung November',accounts[1]);await syntheticMail('Termin Newsletter',accounts[0],true);
  await p.reload();
  const tabs=p.getByRole('group',{name:'Smart-Tabs'}),rows=p.locator('[data-region="items"] [data-mail-open]');
  await tabs.getByRole('button',{name:/^Aktion\b/}).waitFor();
  assert.equal(await tabs.getByRole('button',{name:'Alle',exact:true}).getAttribute('aria-pressed'),'true','Postfach öffnet zuerst alle E-Mails');
  assert.equal(await tabs.getByRole('button',{name:/^Aktion\b/}).getAttribute('aria-pressed'),'false');
  await tabs.getByRole('button',{name:/^Aktion\b/}).click();
  await p.waitForFunction(()=>[...document.querySelectorAll('[data-mail-smart="action"]')].some(node=>node.getAttribute('aria-pressed')==='true'));
  assert.equal(new Set(await tabs.getByRole('button').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().top)))).size,1);
  await rows.filter({hasText:'Termin neu abstimmen'}).waitFor();
  assert.equal(await rows.count(),2);
  assert.match(await rows.filter({hasText:'Termin neu abstimmen'}).innerText(),/second/);
  const dock=p.locator(width===390?'.post-tabs [data-mail-count]':'.sidebar [data-mail-count]');
  assert.equal(await dock.textContent(),'4');
  if(width<1400)await p.locator('[data-cc-rail]').click();
  await p.locator('.cc-rail [data-mail-account="'+accounts[1]+'"]').click();
  await p.waitForFunction(()=>document.querySelectorAll('[data-region="items"] [data-mail-open]').length===1);
  assert.match(await rows.first().innerText(),/Termin neu abstimmen/);
  assert.equal(await dock.textContent(),'4','main navigation counts all accounts');
  await rows.first().click();
  const sender=p.locator('[data-quick-sender]');
  await sender.waitFor();
  assert.equal(await sender.inputValue(),String(accounts[1]));
  await sender.selectOption(String(accounts[0]));
  assert.equal(await sender.inputValue(),String(accounts[0]));
  await p.getByRole('button',{name:'Erledigt',exact:true}).click();
  await p.waitForFunction(()=>[...document.querySelectorAll('[data-mail-count]')].every(node=>node.textContent==='3'));
  await p.waitForFunction(()=>document.querySelectorAll('[data-region="items"] [data-mail-open]').length===0);
  assert.equal(await rows.count(),0,'completed message leaves action list without loading the page');
  if(width===390)await p.getByRole('button',{name:'Zurück zur Liste',exact:true}).click();
  await tabs.getByRole('button',{name:'Belege'}).click();await rows.filter({hasText:'Rechnung November'}).waitFor();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(f.errors,[]);
});

for(const width of [390,1440])test(`operator edits quantity, VAT and terms without issuing an invoice at ${width}px`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;
  const order=await f.seedOrder({status:'Erledigt'});
  await p.goto(origin+'/#auftrag='+order.id);await p.locator('#order-tab-payment').click();
  await p.locator('[data-click="invoiceDraft"]').click();
  const form=p.locator('#invoiceDraftform');await form.locator('[data-invoice-add]').click();
  const added=form.locator('[data-invoice-draft-line]').last();
  await added.locator('[data-draft-title]').fill('Ozonbehandlung');
  await added.locator('[data-draft-description]').fill('Nach Absprache nach Reinigung');
  await added.locator('[data-draft-quantity]').fill('2');
  await added.locator('[data-draft-amount]').fill('65,00');
  await added.locator('[data-draft-adjustment]').fill('-5,00');
  await added.locator('[data-draft-vat]').selectOption('1900');
  await added.locator('[data-invoice-move="up"]').click();
  await form.locator('[name="paymentTermDays"]').fill('14');
  await form.locator('[name="invoiceNote"]').fill('Nach Absprache');
  await form.locator('[name="reason"]').fill('Zusatzleistung nach Reinigung vereinbart');
  assert.match(await form.locator('[data-invoice-draft-total]').textContent(),/Netto.*MwSt.*561,25/);
  assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await form.getByRole('button',{name:'Entwurf speichern'}).click();await form.waitFor({state:'hidden'});
  const saved=await getOrder(f.env,order.id);
  assert.equal(saved.invoiceDraft.totalCents,56125);assert.equal(saved.invoiceDraft.lines[0].title,'Ozonbehandlung');
  assert.equal(saved.invoiceDraft.terms.paymentTermDays,14);assert.deepEqual(saved.offer,order.offer);
  assert.equal(saved.invoice,undefined);assert.deepEqual(f.errors,[]);
});
