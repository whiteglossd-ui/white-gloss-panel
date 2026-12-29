import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {browserFixture,origin,owner} from './harness.mjs';
import {digest} from '../server/auth.mjs';
import {ingestMessage} from '../server/mailbox.mjs';
import {classifyPendingMail} from '../server/mail-ai.mjs';
import {prepareSupplierDrafts} from '../server/supplier-drafts.mjs';
import {protect,setting} from '../src/worker.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jz1sAAAAASUVORK5CYII=','base64');

for(const width of [390,1440])test(`workshop day opens assigned protocols and status without financial access at ${width}px`,async t=>{
  const f=await browserFixture(t,{identity:null,viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
  const member=randomUUID(),token=randomBytes(32).toString('hex');
  await f.env.DB.prepare('INSERT INTO team_accounts(id,email,enabled,permissions) VALUES(?,?,1,?)').bind(member,'staff@example.invalid',JSON.stringify(['orders.read','orders.note','appointments.read','workshop.operate'])).run();
  await f.env.DB.prepare('INSERT INTO team_sessions VALUES(?,?,1,?)').bind(digest(token),member,Date.now()+3600000).run();
  const order=await f.seedOrder({status:'In Arbeit',workshop:{assignedTo:member}}),other=await f.seedOrder({status:'In Arbeit'});
  await f.context.addCookies([{name:'__Host-wg-team',value:token,url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  const redirect=await f.app.fetch(new Request(origin+'/vor-ort',{headers:{cookie:'__Host-wg-team='+token}}));
  assert.equal(redirect.status,303);
  const target=new URL(redirect.headers.get('location'),origin);assert.equal(target.pathname,'/mitarbeiter');
  // Playwright's intercepted redirects fall through to DNS on the fake host.
  await p.goto(target.href);await p.getByRole('heading',{name:'Mein Tag'}).waitFor();
  assert.equal(await p.getByRole('heading',{name:other.wg,exact:true}).count(),0);
  assert.equal(await p.getByRole('button',{name:'Bankkonto',exact:true}).count(),0);
  await p.getByRole('button',{name:'Checkliste',exact:true}).click();
  await p.locator('.quick-checklist').waitFor();
  await p.locator('[name="check-damageKnown"]').check();
  await p.getByRole('button',{name:'Internen Entwurf speichern'}).click();await p.getByText('Entwurf gespeichert.',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Rückgabeprotokoll',exact:true}).click();
  await p.locator('[name="openPoints"]').fill('Endkontrolle');
  await p.getByRole('button',{name:'Internen Entwurf speichern'}).click();await p.getByText('Entwurf gespeichert.',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Schadensfotos',exact:true}).click();
  await p.locator('[name="photos"]').setInputFiles({name:'Test.png',mimeType:'image/png',buffer:png});
  await p.getByRole('button',{name:'Foto speichern',exact:true}).click();await p.locator('.workshop-photos img').waitFor();
  await p.getByRole('button',{name:'Status',exact:true}).click();
  await p.getByRole('button',{name:'Fertig zur Endkontrolle',exact:true}).click();await p.getByText('Werkstattstatus gespeichert.',{exact:true}).waitFor();
  await p.getByRole('group',{name:'Werkstattfunktionen'}).getByRole('button',{name:'Mischrechner',exact:true}).click();
  assert.match(await p.locator('[data-shop-content]').textContent(),/Mischverhältnis|Mischrechner/);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(await p.evaluate(async id=>Promise.all(['/api/state','/api/mailbox','/api/team-work/bank','/api/order/'+id].map(path=>fetch(path).then(r=>r.status))),order.id),[401,401,403,401]);
  assert.deepEqual(f.errors,[]);
});

for(const width of [390,1440])test(`Cloud PDF and image previews and fixed Mira header at ${width}px`,async t=>{
  const f=await browserFixture(t,{viewport:{width,height:900}}),p=f.page;p.setDefaultTimeout(10000);
  await p.goto(origin+'/#cloud-folder=belege');
  const doc=await PDFDocument.create();doc.addPage().drawText('Belegtest');
  const files=[{name:'Lauf1-Beleg.pdf',mime:'application/pdf',bytes:[...await doc.save()]},{name:'Lauf1-Foto.png',mime:'image/png',bytes:[...png]}];
  for(const file of files)await p.evaluate(async({name,mime,bytes})=>{
    const response=await fetch('/api/cloud/upload/belege',{method:'POST',headers:{'Content-Type':mime,'X-File-Name':encodeURIComponent(name)},body:new Uint8Array(bytes)});
    if(!response.ok)throw Error(await response.text());
  },file);
  await p.reload();
  await p.getByLabel('Sortierung',{exact:true}).selectOption('size');
  for(const {name,mime} of files){
    const row=p.locator('.cloud-row',{hasText:name});await row.locator('[data-cloud-preview-index]').click();
    const modal=p.getByRole('dialog',{name:'Dokumentvorschau'});
    if(mime==='application/pdf'){await modal.getByLabel('PDF-Seite').waitFor();await p.waitForFunction(()=>document.querySelector('.receipt-preview [data-receipt-status]')?.textContent==='');}
    else await p.waitForFunction(()=>document.querySelector('[data-receipt-image]')?.naturalWidth>0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await modal.getByRole('button',{name:'Vorschau schließen'}).click();
  }
  await p.getByRole('tab',{name:'Fotos',exact:true}).click();
  await p.locator('[data-cloud-tab="photos"][aria-selected="true"]').waitFor();
  await p.getByRole('tab',{name:'Dateien',exact:true}).click();
  await p.locator('[data-cloud-tab="folders"][aria-selected="true"]').waitFor();
  const mira=p.getByRole('button',{name:'Mira-Chat öffnen',exact:true});assert.equal(await mira.count(),1);
  assert.ok(await mira.evaluate(el=>Boolean(el.closest('.topbar'))));
  assert.equal(await p.locator('.topbar .panel-tools [data-ki-live-button]').count(),1,'Live-Gespräch steht im Menü „Neu“');
  assert.deepEqual(f.errors,[]);
});

test('settings connect a second Gmail inbox and reuse opted-in classification with synthetic Google',async t=>{
  const f=await browserFixture(t),p=f.page;p.setDefaultTimeout(10000);
  f.env.GOOGLE_CLIENT_ID='synthetic-oauth-client.apps.googleusercontent.com';f.env.GOOGLE_CLIENT_SECRET='synthetic-oauth-secret';
  f.env.ASSISTANT_ADAPTERS={async check(){},async analyze(){
    return {status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({category:'invoices',confidence:1,reason:'Synthetische Prüfung'})}]}]};
  }};
  const gmail='synthetic.mailbox@gmail.com',id='abc123def456',mail=Buffer.from('From: Werkstatt <mail@example.invalid>\r\nTo: '+gmail+'\r\nSubject: Gmail Pruefmail 4711\r\nMessage-ID: <gmail-fixture@example.invalid>\r\n\r\nSynthetische Rechnung');
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,params)=>{
    const target=new URL(String(url));calls.push(target.pathname);
    if(target.origin==='https://oauth2.googleapis.com')return Response.json({access_token:'synthetic-access',refresh_token:'synthetic-refresh',scope:'https://mail.google.com/'});
    if(target.pathname.endsWith('/profile'))return Response.json({emailAddress:gmail,historyId:'1200'});
    if(target.pathname.endsWith('/messages'))return Response.json({messages:[{id}]});
    if(target.pathname.endsWith('/history'))return Response.json({historyId:'1201',history:[{messagesAdded:[{message:{id}}]}]});
    if(target.pathname.endsWith('/messages/'+id))return Response.json({id,labelIds:['INBOX'],raw:mail.toString('base64url'),sizeEstimate:mail.length});
    throw Error('Unexpected mocked provider request: '+target.pathname+' '+params?.method);
  });
  let resolveOAuth;
  const oauthStarted=new Promise(resolve=>{resolveOAuth=resolve;});
  await p.route('https://accounts.google.com/**',async route=>{
    const target=new URL(route.request().url());
    await route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic Google consent</title>'});
    resolveOAuth(target);
  });
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){window.copiedGmailUri=value;}}}));
  await p.goto(origin+'/#settings-postfach');
  await p.getByRole('button',{name:'Weiterleitungs-URI kopieren',exact:true}).click();
  const redirectUri=await p.getByLabel('Gmail-Weiterleitungs-URI',{exact:true}).inputValue();
  assert.equal(redirectUri,origin+'/auth/mailbox/callback');
  assert.equal(await p.evaluate(()=>window.copiedGmailUri),redirectUri);
  async function call(path,body){return p.evaluate(async({path,body})=>{
    const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    if(!response.ok)throw Error(await response.text());return response.json();
  },{path,body});}
  assert.equal(await p.getByLabel('Kalender-Weiterleitungs-URI',{exact:true}).inputValue(),origin+'/auth/calendar/callback');
  await p.getByText('Google-Webclient für Gmail und Kalender einrichten',{exact:true}).click();
  await p.getByLabel('Client-ID',{exact:true}).fill('123-browser.apps.googleusercontent.com');
  await p.getByLabel('Client-Secret',{exact:true}).fill('synthetic-browser-secret');
  await Promise.all([p.waitForResponse(r=>r.url().endsWith('/api/mailbox/oauth-client')&&r.status()===200),
    p.getByRole('button',{name:'Für neue Verbindungen speichern'}).click()]);
  const existing=await call('/api/mailbox/settings' ,{email:owner,username:owner,imapHost:'imap.example.invalid',imapPort:993,imapSecure:true,smtpHost:'smtp.example.invalid',smtpPort:465,smtpSecure:true,password:'synthetic-existing-mailbox'});
  await ingestMessage(f.env,Buffer.from('From: Kunde <sample@example.invalid>\r\nTo: '+owner+'\r\nSubject: Bisheriges Postfach\r\n\r\nSynthetische Anfrage.'),{uid:1,uidValidity:'imap'},{accountId:existing.accountId,notify:false});
  await f.env.DB.prepare("INSERT INTO settings(key,value) VALUES('calendarId',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify('synthetic-calendar')).run();
  const cookie=(await f.context.cookies(origin)).find(entry=>entry.name==='__Host-wg-session');
  await Promise.all([p.waitForURL(url=>url.origin==='https://accounts.google.com',{waitUntil:'load'}),
    p.getByRole('button',{name:'Privates Gmail-Konto verbinden',exact:true}).click()]);
  const target=await oauthStarted;assert.equal(target.searchParams.get('code_challenge_method'),'S256');
  assert.equal(target.searchParams.get('prompt'),'select_account consent');
  assert.equal(target.searchParams.get('access_type'),'offline');
  assert.equal(target.searchParams.get('client_id'),'123-browser.apps.googleusercontent.com');
  assert.equal(target.searchParams.has('login_hint'),false);
  assert.equal(target.searchParams.get('redirect_uri'),redirectUri);
  const callback=new URL(target.searchParams.get('redirect_uri'));callback.searchParams.set('state',target.searchParams.get('state'));callback.searchParams.set('code','synthetic-code');
  const result=await f.app.fetch(new Request(callback,{headers:{cookie:cookie.name+'='+cookie.value}}));
  assert.equal(result.status,303,await result.clone().text());
  const destination=result.headers.get('location');assert.equal(new URL(destination).hash,'#postfach-einstellungen');
  await p.goto(destination);
  const accounts=(await call('/api/mailbox')).accounts,g=accounts.find(a=>a.email===gmail);
  assert.equal(accounts.length,2);assert.equal(g.gmailHistory,true);assert.equal(g.privateMode,true);
  const blocked=await p.evaluate(async accountId=>{
    const response=await fetch('/api/mailbox/automation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accountId,aiSort:true,receiptScan:true,privateMode:false})});
    return response.status;
  },g.id);
  assert.equal(blocked,409);
  await call('/api/mailbox/check',{accountId:g.id,kind:'imap'});
  assert.equal((await call('/api/mailbox/sync',{accountId:g.id})).imported,1);
  assert.equal((await call('/api/mailbox/sync',{accountId:g.id})).imported,0);
  await call('/api/assistant/settings',{apiKey:'synthetic-ai-key',model:'synthetic-text',dataApproved:true});
  await call('/api/assistant/check',{});
  assert.equal((await classifyPendingMail(f.env)).done,1);
  const mailView=await call('/api/mailbox?folder=all&accountId='+g.id);
  assert.deepEqual(mailView.messages.map(message=>message.subject),['Gmail Pruefmail 4711']);
  assert.equal(mailView.accounts.find(account=>account.id===g.id).privateMode,true);
  assert.ok(calls.some(path=>path.endsWith('/history')));
  assert.equal((await f.env.DB.prepare("SELECT value FROM settings WHERE key='calendarId'").first()).value,JSON.stringify('synthetic-calendar'));
  assert.deepEqual(f.errors,[]);
});

test('finalized invoice opens a separate supplement and a protected correction',async t=>{
  const f=await browserFixture(t,{viewport:{width:390,height:900}}),p=f.page;p.setDefaultTimeout(10000);
  const number='WG-000123';
  const order=await f.seedOrder({status:'Erledigt',invoice:{id:randomUUID(),provider:'qonto',number,status:'unpaid',mode:'invoice',
    issueDate:'2026-10-12',dueDate:'2026-10-19',totalCents:43625}});
  await p.goto(origin+'/#auftrag='+order.id);await p.locator('#order-tab-payment').click();
  await p.getByRole('button',{name:'Nachtragsrechnung für Zusatzleistungen',exact:true}).click();
  const form=p.locator('#invoiceDraftform');await form.waitFor();
  assert.equal(await form.locator('[data-invoice-draft-line]').count(),0);
  const catalog=form.locator('[data-invoice-catalog]');await catalog.selectOption({index:1});
  await form.getByRole('button',{name:'Auswahl hinzufügen',exact:true}).click();
  assert.equal(await form.locator('[data-invoice-draft-line]').count(),1);
  await form.getByRole('button',{name:'Eigene Position mit Preis hinzufügen',exact:true}).click();
  const newLine=form.locator('[data-invoice-draft-line]').last();
  await newLine.locator('[data-draft-title]').fill('Ozonbehandlung');
  await newLine.locator('[data-draft-amount]').fill('65,00');
  assert.match(await form.locator('[data-invoice-draft-total]').textContent(),/Rechnungsbetrag/);
  await p.locator('#modal').evaluate(dialog=>dialog.close());
  await p.getByRole('button',{name:'Storno & korrigierte Rechnung',exact:true}).click();
  const correction=p.locator('#correction-invoice-form');
  await correction.getByLabel('Ursprüngliche Rechnungsnummer bestätigen').waitFor();
  assert.match(await correction.textContent(),/Original bleibt erhalten/);
  assert.equal(f.requests.filter(r=>r.path.startsWith('/api/order-invoices/')&&r.method==='POST').length,0);
  assert.deepEqual(f.errors,[]);
});

test('operator can find a missing bank receipt and inspect a supplier draft before approval',async t=>{
  const f=await browserFixture(t),p=f.page;p.setDefaultTimeout(10000);
  const iban='DE89370400440532013000',org=randomUUID(),id=randomUUID(),amount=14900;
  const at=new Date().toISOString(),day=at.slice(0,10),due=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  f.env.QONTO_SUPPLIER_INTAKE_ENABLED='true';
  for(const [key,value] of Object.entries({qontoLogin:'synthetic-login',qontoKey:await protect(f.env,'synthetic-key'),
    qontoVerified:true,qontoOrganizationId:org,qontoAccounts:[{iban,name:'Hauptkonto',main:true}]}))await setting(f.env,key,value);
  await f.env.DB.prepare(`INSERT INTO accounting_bank_revisions(organization_id,account_iban,provider_id,sha256,status,side,
    amount_minor,currency,label,reference,settled_at,provider_updated_at,raw_json,received_at)
    VALUES(?,?,?,'bank-fixture','completed','debit',?,'EUR','Reinigungsfirma','B-149',?,?,'{}',?)`)
    .bind(org,iban,randomUUID(),amount,at,at,at).run();
  const pdf=await PDFDocument.create();pdf.addPage().drawText('Beleg der Reinigungsfirma');
  const bytes=await pdf.save(),sha=createHash('sha256').update(bytes).digest('hex');
  await f.env.BUCKET.put(id,bytes,{httpMetadata:{contentType:'application/pdf'}});
  await f.env.DB.prepare(`INSERT INTO cloud_files(id,synthetic,folder_id,name,mime,size,sha256,created_at,updated_at)
    VALUES(?,0,'belege','Reinigungsfirma 149,00 Rechnung.pdf','application/pdf',?,?,?,?)`).bind(id,bytes.length,sha,at,at).run();
  await p.route('**/api/finance/overview',route=>route.fulfill({json:{month:day.slice(0,7),balance:80000,income:0,expenses:amount,result:-amount,trend:[],autoLinked:0}}));
  await p.goto(origin+'/#finance');
  await p.getByRole('button',{name:'Beleg-Jäger',exact:true}).click();
  await p.locator('[data-finance-status]').filter({hasText:'1 neue Belege gefunden.'}).waitFor();
  const doc=(await f.env.DB.prepare('SELECT document_id FROM receipt_hunter_imports WHERE source_id=?').bind(id).first()).document_id;
  // This separately reviewed invoice has no confirmed debit and needs operator approval.
  const data={kind:'invoice',ready:true,currency:'EUR',confidence:.99,invoiceNumber:'INV-4711',partner:'Reinigungsfirma',
    amountMinor:23900,iban,dueDate:due,documentDate:day,reference:'Referenz 4711'};
  await f.env.DB.prepare("INSERT INTO accounting_ai_reviews(document_id,status,attempted_at,result_json) VALUES(?,'READY',?,?)").bind(doc,at,JSON.stringify(data)).run();
  assert.equal((await prepareSupplierDrafts(f.env)).prepared,1);
  await p.goto(origin+'/#finance-receipts');
  await p.getByRole('button',{name:'Als Lieferantenbeleg übernehmen',exact:true}).click();
  const form=p.locator('[data-finance-supplier-form]:visible');
  assert.equal(await form.getByLabel('Rechnungsnummer').inputValue(),'INV-4711');
  assert.match(await form.textContent(),/Offene Lieferantenrechnung.*Referenz 4711/s);
  assert.equal(await form.getByRole('checkbox').isChecked(),false);
  assert.equal((await f.env.DB.prepare('SELECT COUNT(*) n FROM qonto_supplier_intake').first()).n,0);
  assert.deepEqual(f.errors,[]);
});
