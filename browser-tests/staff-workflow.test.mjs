import test from 'node:test';
import assert from 'node:assert/strict';
import {browserFixture,owner} from './harness.mjs';
import {randomBytes} from 'node:crypto';
import {derive} from '../server/password-auth.mjs';
import {protect,setting} from '../src/worker.mjs';
import {deliverWorkflowMail} from '../server/workflow-mail.mjs';

test('admin grants order notes; employee enrolls and records a note over HTTPS',async t=>{
  const f=await browserFixture(t,{httpsTransport:true,identity:null,viewport:{width:390,height:844}}),{page,context}=f;
  const order=await f.seedOrder(),email='staff@example.invalid',password='Ein eigener Mitarbeiter-Testsatz';
  const adminPassword='Eigener Betreiberzugang im Test',salt=randomBytes(32).toString('hex');
  f.env.DB.sql.prepare('INSERT INTO auth_passwords VALUES(?,?,?,?,?)').run(f.env.OWNER_EMAIL_SHA256,salt,(await derive(adminPassword,salt)).toString('hex'),'test',Date.now());
  await page.goto(f.origin+'/auth/login');await page.getByLabel('E-Mail-Adresse').fill(owner);await page.getByLabel('Passwort',{exact:true}).fill(adminPassword);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();await page.waitForURL(f.origin+'/');
  await page.goto(f.origin+'/#settings-rechte');
  await page.getByText('Mitarbeiter und Rechte',{exact:true}).click();
  await page.getByText('Mitarbeiter hinzufügen',{exact:true}).click();
  await page.locator('#team-settings').getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Auftragsnotizen hinzufügen').check();
  assert.ok(await page.getByLabel('Aufträge ansehen').isChecked());
  await page.getByRole('button',{name:'Zugang erstellen'}).click();
  const link=page.getByLabel(/Einmaliger Einrichtungslink/);await link.waitFor();const url=await link.inputValue();
  await context.clearCookies();await page.goto(url);await page.getByLabel('E-Mail-Adresse').fill(email);
  await page.getByLabel('Neues Passwort').fill(password);await page.getByRole('button',{name:'Zugang einrichten'}).click();
  await page.getByRole('heading',{name:order.wg,exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Kundenkontakte'}).count(),0);
  await page.getByText('Notiz hinzufügen',{exact:true}).click();await page.getByLabel('Auftragsnotiz',{exact:true}).fill('Übergabe vorbereitet.');
  await page.getByRole('button',{name:'Notiz speichern'}).click();await page.getByText('Notiz gespeichert.',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.getByRole('button',{name:'Abmelden'}).click();await page.getByRole('button',{name:'Anmelden'}).waitFor();
  await page.getByLabel('E-Mail-Adresse').fill(email);await page.getByLabel('Passwort',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Anmelden'}).click();await page.getByRole('heading',{name:order.wg}).waitFor();
  assert.deepEqual(f.errors,[]);
});
test('operator saves status notifications, opens mailbox connections and returns to settings',async t=>{
  const f=await browserFixture(t),{env,page}=f,order=await f.seedOrder();
  for(const [key,value] of Object.entries({sender:'qa@example.invalid',emailVerified:true,sendApproved:true,resendKey:await protect(env,'synthetic-key')}))await setting(env,key,value);
  await page.goto(f.origin+'/#settings');await page.getByRole('navigation',{name:'Einstellungsbereiche'}).getByRole('link',{name:'Verbindungen'}).click();await page.getByRole('navigation',{name:'Verbindungen',exact:true}).getByRole('link',{name:'Postfach'}).click();
  const checkbox=page.getByLabel('Erledigt',{exact:true});await checkbox.check();await page.getByRole('button',{name:'Benachrichtigungen speichern'}).click();
  await page.getByText('Benachrichtigungen gespeichert.',{exact:true}).waitFor();await page.reload();await checkbox.waitFor();assert.ok(await checkbox.isChecked());
  const messages=[];t.mock.method(globalThis,'fetch',async(url,params)=>{assert.equal(url,'https://api.resend.com/emails');messages.push(JSON.parse(params.body));return Response.json({id:'synthetic-provider-id'});});
  env.DB.sql.prepare("UPDATE orders SET status='Erledigt',version=version+1 WHERE id=?").run(order.id);await deliverWorkflowMail(env);
  assert.equal(messages.length,1);assert.deepEqual(messages[0].to,[owner]);assert.match(messages[0].text,/Erledigt/);
  await page.getByRole('link',{name:'Postfachverbindungen verwalten'}).click();await page.getByRole('dialog',{name:'Verbindung & Versandprotokoll'}).waitFor();
  await page.getByRole('link',{name:'Zurück zu den Postfach-Einstellungen'}).click();await checkbox.waitFor();
  assert.deepEqual(f.errors,[]);
});

test('mobile settings opens a single integration and keeps secondary inbox controls out of the way',async t=>{
  const f=await browserFixture(t,{viewport:{width:360,height:800}}),page=f.page;
  await page.goto(f.origin+'/#settings');
  const directory=page.getByRole('navigation',{name:'Einstellungsbereiche'});
  await directory.getByRole('link',{name:'KI',exact:true}).waitFor();
  assert.ok((await directory.getByRole('link').allTextContents()).every(name=>/^\S+$/.test(name)));
  assert.equal(await page.locator('#settingsform').count(),0);
  assert.deepEqual(await page.locator('#content h1').allTextContents(),['Einstellungen']);
  assert.equal(await page.locator('#content .section-back').count(),1);
  assert.deepEqual(await directory.getByRole('link').allTextContents(),['Verbindungen','KI','Team','Rechtliches','Abläufe','Konto','Hilfe']);
  for(const [name,labels] of [['Verbindungen',['Status','Postfach','WhatsApp','Kalender','Website','Resend','Qonto']],['Team',['Mitarbeiter','Steuerberater']],['Rechtliches',['Vertragstexte','AGB','Widerruf','Datenschutz','Impressum']]]){
    await directory.getByRole('link',{name,exact:true}).click();
    const submenu=page.getByRole('navigation',{name,exact:true});await submenu.waitFor();assert.deepEqual(await submenu.getByRole('link').allTextContents(),labels);
    await page.locator('.settings-back').click();await directory.waitFor();
  }
  await directory.getByRole('link',{name:'KI',exact:true}).click();
  const assistant=page.getByRole('navigation',{name:'KI',exact:true});
  await assistant.waitFor();assert.deepEqual(await assistant.getByRole('link').allTextContents(),['Anbieter','Sprache','Hermes','Dokumentzuordnung']);
  await assistant.getByRole('link',{name:'Dokumentzuordnung'}).click();
  await page.locator('#organization-settings [data-org-toggle]').waitFor();
  await page.locator('.settings-back').click();await assistant.getByRole('link',{name:'Anbieter',exact:true}).click();
  await page.locator('#assistant-settings-form').waitFor();
  assert.equal(await page.locator('#content .section-back').count(),0);
  assert.equal(await page.locator('#content .settings-back').count(),1);
  assert.equal(await page.locator('#whatsapp-settings-form').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.getByRole('link',{name:'‹ Zurück'}).click();await assistant.waitFor();await page.locator('.settings-back').click();await directory.waitFor();
  await page.goto(f.origin+'/#inbox');await page.locator('.inbox-tools summary').waitFor();
  assert.equal(await page.locator('[data-unified-refresh]').isVisible(),false);
  await page.locator('.inbox-tools summary').click();assert.ok(await page.locator('[data-unified-refresh]').isVisible());
});
